import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import type { SheetPreviewData } from '../shared/types.ts';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function escapePdfText(input: string): string {
  return input
    .replace(/[^\x20-\x7e]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

export interface PdfSection {
  heading: string;
  lines?: string[];
  table?: {
    headers: string[];
    rows: string[][];
    colWidths?: number[];
  };
}

/**
 * Builds a valid, standards-compliant single- or multi-page PDF 1.4 binary buffer
 * with exact xref byte offsets and optional repeating-header tables.
 */
export function buildSamplePdfBuffer(title: string, sections: PdfSection[]): Buffer {
  const pageStreams: string[][] = [[]];
  let currentCmds = pageStreams[0];
  let y = 742;

  const startNewPage = (continuedTitle?: string) => {
    pageStreams.push([]);
    currentCmds = pageStreams[pageStreams.length - 1];
    y = 742;
    if (continuedTitle) {
      currentCmds.push('BT /F2 11 Tf 1 0 0 1 54 ' + y + ' Tm (' + escapePdfText(continuedTitle) + ') Tj ET');
      y -= 18;
      currentCmds.push('0.5 w 0.75 0.75 0.75 RG 54 ' + (y + 6) + ' m 558 ' + (y + 6) + ' l S 0 0 0 RG');
      y -= 12;
    }
  };

  currentCmds.push('BT /F2 16 Tf 1 0 0 1 54 ' + y + ' Tm (' + escapePdfText(title) + ') Tj ET');
  y -= 24;
  currentCmds.push('0.85 w 0.65 0.65 0.65 RG 54 ' + (y + 8) + ' m 558 ' + (y + 8) + ' l S 0 0 0 RG');
  y -= 14;

  for (const section of sections) {
    if (y < 96) startNewPage(title + ' (continued)');
    currentCmds.push('BT /F2 11.5 Tf 1 0 0 1 54 ' + y + ' Tm (' + escapePdfText(section.heading) + ') Tj ET');
    y -= 17;

    if (section.lines) {
      for (const line of section.lines) {
        if (y < 68) startNewPage(section.heading + ' (continued)');
        currentCmds.push('BT /F1 9.5 Tf 1 0 0 1 60 ' + y + ' Tm (' + escapePdfText(line) + ') Tj ET');
        y -= 13.5;
      }
      y -= 8;
    }

    if (section.table && section.table.headers.length > 0) {
      const { headers, rows } = section.table;
      const totalWidth = 504;
      const defaultW = Math.floor(totalWidth / headers.length);
      const colWidths = section.table.colWidths ?? headers.map(() => defaultW);

      const drawRow = (cells: string[], bold: boolean) => {
        let x = 54;
        const font = bold ? '/F2' : '/F1';
        const size = bold ? 8.5 : 8;
        for (let c = 0; c < headers.length; c++) {
          const cellText = String(cells[c] ?? '').slice(0, 28);
          currentCmds.push(
            `BT ${font} ${size} Tf 1 0 0 1 ${x} ${y} Tm (${escapePdfText(cellText)}) Tj ET`,
          );
          x += colWidths[c] ?? defaultW;
        }
        y -= 13;
      };

      if (y < 90) startNewPage(section.heading);
      drawRow(headers, true);
      currentCmds.push('0.6 w 0.7 0.7 0.7 RG 54 ' + (y + 5) + ' m 558 ' + (y + 5) + ' l S 0 0 0 RG');
      y -= 4;

      for (const row of rows) {
        if (y < 64) {
          startNewPage(`${section.heading} (continued)`);
          drawRow(headers, true);
          currentCmds.push('0.6 w 0.7 0.7 0.7 RG 54 ' + (y + 5) + ' m 558 ' + (y + 5) + ' l S 0 0 0 RG');
          y -= 4;
        }
        drawRow(row, false);
      }
      y -= 10;
    }
  }

  const totalPages = pageStreams.length;
  pageStreams.forEach((cmds, idx) => {
    cmds.push(
      `BT /F1 8 Tf 1 0 0 1 54 34 Tm (${escapePdfText(
        `DOT MIND Local Vault PDF Artifact  |  Page ${idx + 1} of ${totalPages}`,
      )}) Tj ET`,
    );
  });

  // Object allocation:
  // 1: Catalog, 2: Pages, 3: Helvetica, 4: Helvetica-Bold
  // Then for each page i: (5 + i*2) Page dict, (6 + i*2) Contents stream
  const pageObjNums: number[] = [];
  const pageAndStreamObjects: string[] = [];

  for (let i = 0; i < totalPages; i++) {
    const pageObjNum = 5 + i * 2;
    const streamObjNum = 6 + i * 2;
    pageObjNums.push(pageObjNum);
    const streamBody = pageStreams[i].join('\n');
    pageAndStreamObjects.push(
      `${pageObjNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${streamObjNum} 0 R >>\nendobj\n`,
      `${streamObjNum} 0 obj\n<< /Length ${Buffer.byteLength(streamBody, 'latin1')} >>\nstream\n${streamBody}\nendstream\nendobj\n`,
    );
  }

  const kidsRef = pageObjNums.map((n) => `${n} 0 R`).join(' ');
  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    `2 0 obj\n<< /Type /Pages /Kids [${kidsRef}] /Count ${totalPages} >>\nendobj\n`,
    '3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
    ...pageAndStreamObjects,
  ];

  const header = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const chunks: Buffer[] = [Buffer.from(header, 'latin1')];
  let offset = chunks[0].length;
  const offsets: number[] = [0];

  for (const obj of objects) {
    offsets.push(offset);
    const buf = Buffer.from(obj, 'latin1');
    chunks.push(buf);
    offset += buf.length;
  }

  const xrefOffset = offset;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(Buffer.from(xref, 'latin1'));

  return Buffer.concat(chunks);
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function colIndexToLetter(index: number): string {
  let col = '';
  let n = index + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    col = String.fromCharCode(65 + rem) + col;
    n = Math.floor((n - 1) / 26);
  }
  return col;
}

function colLetterToIndex(letters: string): number {
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function createZipArchive(entries: Array<{ name: string; data: Buffer }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const uncompressedSize = entry.data.length;
    const compressed = zlib.deflateRawSync(entry.data);
    const crc = crc32(entry.data);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 flag
    localHeader.writeUInt16LE(8, 8); // DEFLATE
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(uncompressedSize, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(uncompressedSize, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

/**
 * Builds a real multi-sheet OOXML .xlsx ZIP workbook buffer.
 */
export function buildSampleXlsxBuffer(sheets: SheetPreviewData[]): Buffer {
  const safeSheets = sheets.length > 0 ? sheets : [{ name: 'Sheet1', rows: [['Empty']] }];
  const entries: Array<{ name: string; data: Buffer }> = [];

  const worksheetOverrides = safeSheets
    .map(
      (_, idx) =>
        `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join('');

  entries.push({
    name: '[Content_Types].xml',
    data: Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
        `<Default Extension="xml" ContentType="application/xml"/>` +
        `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
        `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
        worksheetOverrides +
        `</Types>`,
      'utf8',
    ),
  });

  entries.push({
    name: '_rels/.rels',
    data: Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
        `</Relationships>`,
      'utf8',
    ),
  });

  const sheetsXml = safeSheets
    .map(
      (s, idx) =>
        `<sheet name="${escapeXml(s.name.slice(0, 31))}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`,
    )
    .join('');

  entries.push({
    name: 'xl/workbook.xml',
    data: Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
        `<sheets>${sheetsXml}</sheets>` +
        `</workbook>`,
      'utf8',
    ),
  });

  const wbRels = safeSheets
    .map(
      (_, idx) =>
        `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`,
    )
    .join('');

  entries.push({
    name: 'xl/_rels/workbook.xml.rels',
    data: Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        wbRels +
        `<Relationship Id="rId${safeSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
        `</Relationships>`,
      'utf8',
    ),
  });

  entries.push({
    name: 'xl/styles.xml',
    data: Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
        `<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>` +
        `<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>` +
        `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
        `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
        `<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>` +
        `</styleSheet>`,
      'utf8',
    ),
  });

  safeSheets.forEach((sheet, idx) => {
    const rowsXml = sheet.rows
      .map((row, rIdx) => {
        const rowNum = rIdx + 1;
        const cellsXml = row
          .map((val, cIdx) => {
            const ref = `${colIndexToLetter(cIdx)}${rowNum}`;
            const trimmed = String(val ?? '');
            const styleAttr = rIdx === 0 ? ' s="1"' : '';
            if (rIdx > 0 && /^-?\d+(\.\d+)?$/.test(trimmed)) {
              return `<c r="${ref}" t="n"${styleAttr}><v>${trimmed}</v></c>`;
            }
            return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t>${escapeXml(trimmed)}</t></is></c>`;
          })
          .join('');
        return `<row r="${rowNum}">${cellsXml}</row>`;
      })
      .join('');

    entries.push({
      name: `xl/worksheets/sheet${idx + 1}.xml`,
      data: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
          `<sheetData>${rowsXml}</sheetData>` +
          `</worksheet>`,
        'utf8',
      ),
    });
  });

  return createZipArchive(entries);
}

function readZipEntries(buf: Buffer): Map<string, Buffer> {
  const map = new Map<string, Buffer>();
  // Locate End of Central Directory (PK\x05\x06) scanning from tail
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) return map;

  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  let pos = cdOffset;

  for (let i = 0; i < totalEntries && pos + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) break;
    const compression = buf.readUInt16LE(pos + 10);
    const compressedSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');
    pos += 46 + nameLen + extraLen + commentLen;

    if (localOffset + 30 <= buf.length && buf.readUInt32LE(localOffset) === 0x04034b50) {
      const lNameLen = buf.readUInt16LE(localOffset + 26);
      const lExtraLen = buf.readUInt16LE(localOffset + 28);
      const dataStart = localOffset + 30 + lNameLen + lExtraLen;
      const rawData = buf.subarray(dataStart, dataStart + compressedSize);
      try {
        const inflated = compression === 8 ? zlib.inflateRawSync(rawData) : rawData;
        map.set(name, inflated);
      } catch {
        // Ignore corrupt entry
      }
    }
  }
  return map;
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

export function extractXlsxFromBase64(base64: string): {
  sheets: SheetPreviewData[];
  extractedText: string;
} {
  try {
    const buf = Buffer.from(base64, 'base64');
    const entries = readZipEntries(buf);
    if (entries.size === 0) {
      return { sheets: [], extractedText: '' };
    }

    const sharedStrings: string[] = [];
    const ssXml = entries.get('xl/sharedStrings.xml')?.toString('utf8');
    if (ssXml) {
      const siMatches = ssXml.match(/<si>[\s\S]*?<\/si>/g) ?? [];
      for (const si of siMatches) {
        const tParts = Array.from(si.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)).map((m) =>
          decodeXmlEntities(m[1]),
        );
        sharedStrings.push(tParts.join(''));
      }
    }

    const sheetNames: string[] = [];
    const wbXml = entries.get('xl/workbook.xml')?.toString('utf8');
    if (wbXml) {
      for (const m of wbXml.matchAll(/<sheet[^>]*name="([^"]+)"/g)) {
        sheetNames.push(decodeXmlEntities(m[1]));
      }
    }

    const worksheetKeys = Array.from(entries.keys())
      .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
      .sort((a, b) => {
        const na = Number(a.match(/(\d+)/)?.[1] ?? 0);
        const nb = Number(b.match(/(\d+)/)?.[1] ?? 0);
        return na - nb;
      });

    const sheets: SheetPreviewData[] = [];
    const textLines: string[] = [];

    worksheetKeys.forEach((key, idx) => {
      const xml = entries.get(key)?.toString('utf8') ?? '';
      const rows: string[][] = [];
      for (const rowMatch of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
        const rowCells: string[] = [];
        for (const cellMatch of rowMatch[1].matchAll(/<c([^>]*)>([\s\S]*?)<\/c>/g)) {
          const attrs = cellMatch[1];
          const inner = cellMatch[2];
          const refMatch = attrs.match(/\br="([A-Z]+)\d+"/i);
          const colIdx = refMatch ? colLetterToIndex(refMatch[1].toUpperCase()) : rowCells.length;
          const typeMatch = attrs.match(/\bt="([^"]+)"/);
          const cellType = typeMatch ? typeMatch[1] : 'n';

          let value = '';
          if (cellType === 'inlineStr') {
            value = Array.from(inner.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g))
              .map((m) => decodeXmlEntities(m[1]))
              .join('');
          } else {
            const vMatch = inner.match(/<v>([\s\S]*?)<\/v>/);
            const rawVal = vMatch ? decodeXmlEntities(vMatch[1]) : '';
            if (cellType === 's') {
              value = sharedStrings[Number(rawVal)] ?? rawVal;
            } else {
              value = rawVal;
            }
          }
          while (rowCells.length < colIdx) rowCells.push('');
          rowCells[colIdx] = value;
        }
        if (rowCells.some((c) => c !== '')) {
          rows.push(rowCells);
        }
      }

      const name = sheetNames[idx] || `Sheet ${idx + 1}`;
      sheets.push({ name, rows: rows.slice(0, 500) });
      textLines.push(`## Sheet: ${name}`);
      for (const r of rows.slice(0, 40)) {
        textLines.push(r.join(' | '));
      }
      textLines.push('');
    });

    return { sheets, extractedText: textLines.join('\n').trim() };
  } catch {
    return { sheets: [], extractedText: '' };
  }
}

/**
 * Extracts readable text literals from PDF content streams (both uncompressed and FlateDecode).
 */
export function extractPdfTextFromBase64(base64: string): string {
  try {
    const buf = Buffer.from(base64, 'base64');
    const latin = buf.toString('latin1');
    const chunks: string[] = [];

    const streamRegex = /stream\r?\n([\s\S]*?)\r?\n?endstream/g;
    let match: RegExpExecArray | null;
    while ((match = streamRegex.exec(latin)) !== null) {
      let streamStr = match[1];
      const rawBuf = Buffer.from(streamStr, 'latin1');
      try {
        streamStr = zlib.inflateSync(rawBuf).toString('latin1');
      } catch {
        // Already uncompressed stream
      }

      for (const tj of streamStr.matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj/g)) {
        const clean = tj[1]
          .replace(/\\n/g, ' ')
          .replace(/\\([()\\])/g, '$1')
          .trim();
        if (clean) chunks.push(clean);
      }
      for (const tjArr of streamStr.matchAll(/\[([\s\S]*?)\]\s*TJ/g)) {
        const parts = Array.from(tjArr[1].matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)/g)).map((m) =>
          m[1].replace(/\\([()\\])/g, '$1'),
        );
        const joined = parts.join('').trim();
        if (joined) chunks.push(joined);
      }
    }

    return chunks.join('\n').slice(0, 24000);
  } catch {
    return '';
  }
}

export function createHeavySamplePayloads(): {
  csvFilename: string;
  csvContent: string;
  xlsxFilename: string;
  xlsxBuffer: Buffer;
  xlsxSheets: SheetPreviewData[];
  pdfFilename: string;
  pdfBuffer: Buffer;
} {
  const regions = ['prefrontal', 'parietal', 'temporal', 'occipital', 'cerebellum', 'limbic'];
  const queryTypes = [
    'FTS5 Prefix Lookup',
    '3-Hop Graph Walk',
    'CSR Neural Recall',
    'Causal Timeline Walk',
    'Hybrid Semantic Match',
  ];
  const relTypes = ['Supports', 'Depends on', 'Derived from', 'References', 'Similar to'];

  // 1. Heavy 104-row semicolon CSV (102 clean + 2 diagnostic malformed rows)
  const csvLines: string[] = [
    'run_id;query_type;region;corpus_nodes;latency_ms;recall_score;memory_mb;passed;recorded_at',
  ];
  for (let i = 1; i <= 102; i++) {
    const qType = queryTypes[(i - 1) % queryTypes.length];
    const region = regions[(i - 1) % regions.length];
    const corpus = 10000 + ((i * 7500) % 140000);
    const latency = (4.2 + ((i * 3.7) % 38)).toFixed(2);
    const recall = (0.86 + ((i * 0.009) % 0.13)).toFixed(3);
    const memMb = (18.4 + ((i * 1.9) % 64)).toFixed(1);
    const passed = i % 19 === 0 ? 'false' : 'true';
    const day = String(((i - 1) % 28) + 1).padStart(2, '0');
    const month = i <= 31 ? '09' : i <= 62 ? '10' : '11';
    const idStr = `run_${String(i).padStart(3, '0')}`;

    if (i === 38) {
      csvLines.push(
        `${idStr};${qType};${region};${corpus};unexpected_token;${recall};${memMb};${passed};2026-${month}-${day};extra_diagnostic_cell`,
      );
    } else if (i === 84) {
      csvLines.push(
        `${idStr};${qType};${region};${corpus};${latency};${recall};${memMb};${passed};2026-${month}-${day};trailing_delimiter_cell`,
      );
    } else {
      csvLines.push(
        `${idStr};${qType};${region};${corpus};${latency};${recall};${memMb};${passed};2026-${month}-${day}`,
      );
    }
  }
  const csvContent = csvLines.join('\n');

  // 2. Heavy 100-row multi-sheet XLSX workbook
  const benchRows: string[][] = [
    ['Trial #', 'Engine Mode', 'Region', 'Documents Indexed', 'P50 (ms)', 'P95 (ms)', 'Accuracy', 'Status'],
  ];
  for (let i = 1; i <= 100; i++) {
    const mode = i % 3 === 0 ? 'Hybrid FTS5+Graph' : i % 2 === 0 ? 'CSR Memory Walk' : 'SQLite WAL BM25';
    const region = regions[(i - 1) % regions.length];
    const docs = String(5000 + i * 1250);
    const p50 = (3.5 + ((i * 1.3) % 14)).toFixed(2);
    const p95 = (9.1 + ((i * 2.4) % 28)).toFixed(2);
    const acc = (0.88 + ((i * 0.007) % 0.11)).toFixed(3);
    const status = i % 17 === 0 ? 'Review' : 'Verified';
    benchRows.push([String(i), mode, region, docs, p50, p95, acc, status]);
  }

  const edgeRows: string[][] = [
    ['Edge ID', 'Source Region', 'Target Region', 'Relationship', 'Confidence', 'Provenance', 'Verified'],
  ];
  for (let i = 1; i <= 100; i++) {
    const srcReg = regions[(i - 1) % regions.length];
    const tgtReg = regions[(i + 2) % regions.length];
    const rel = relTypes[(i - 1) % relTypes.length];
    const conf = (0.72 + ((i * 0.011) % 0.28)).toFixed(2);
    const prov = i % 4 === 0 ? 'ai_suggested' : i % 3 === 0 ? 'wikilink' : 'manual';
    const ver = prov === 'ai_suggested' && i % 8 === 0 ? 'suggested' : 'verified';
    edgeRows.push([`edge_${String(i).padStart(3, '0')}`, srcReg, tgtReg, rel, conf, prov, ver]);
  }

  const summaryRows: string[][] = [
    ['Brain Region', 'Total Benchmarks', 'Avg P50 (ms)', 'Avg P95 (ms)', 'Primary Memory Dimension'],
    ['prefrontal', '17', '8.92', '19.40', 'Working'],
    ['parietal', '17', '9.45', '20.12', 'Semantic'],
    ['temporal', '17', '10.14', '21.88', 'Episodic'],
    ['occipital', '17', '8.31', '18.04', 'Semantic'],
    ['cerebellum', '16', '7.84', '16.95', 'Procedural'],
    ['limbic', '16', '9.67', '20.51', 'Associative'],
  ];

  const xlsxSheets: SheetPreviewData[] = [
    { name: 'Benchmarks (100 Rows)', rows: benchRows },
    { name: 'Edge Audit (100 Rows)', rows: edgeRows },
    { name: 'Region Summary', rows: summaryRows },
  ];
  const xlsxBuffer = buildSampleXlsxBuffer(xlsxSheets);

  // 3. Heavy Multi-Page PDF with 100-Row Data Appendix Table
  const pdfAppendixRows: string[][] = [];
  for (let i = 1; i <= 100; i++) {
    const region = regions[(i - 1) % regions.length];
    const qType = queryTypes[(i - 1) % queryTypes.length].slice(0, 20);
    const p50 = (4.1 + ((i * 1.4) % 16)).toFixed(1) + 'ms';
    const recall = (91.0 + ((i * 0.6) % 8.5)).toFixed(1) + '%';
    const state = i % 15 === 0 ? 'Flagged' : 'Verified';
    pdfAppendixRows.push([`#${String(i).padStart(3, '0')}`, region, qType, p50, recall, state]);
  }

  const pdfBuffer = buildSamplePdfBuffer('DOT MIND - Architecture & 100-Row Telemetry Report', [
    {
      heading: '1. Five-Dimensional Cognitive Memory Topology',
      lines: [
        'DOT MIND maps personal and team knowledge across five distinct memory dimensions:',
        'Semantic (concepts & research), Episodic (timelines & meetings), Procedural (tasks),',
        'Associative (insights & people), and Working (active decisions & project strategy).',
      ],
    },
    {
      heading: '2. Canonical Local Persistence (SQLite WAL + FTS5)',
      lines: [
        'All rich WYSIWYG documents, version snapshots, and typed relationships persist inside',
        'one portable SQLite database with BM25 FTS5 full-text search and lossless docJson AST.',
      ],
    },
    {
      heading: '3. Local Data Boundaries & Sandbox Isolation',
      lines: [
        'The local kernel binds to loopback and imported browser content is sanitized before display.',
        'The table below lists all 100 verification telemetry runs across six cortical regions.',
      ],
    },
    {
      heading: '4. Appendix - 100-Row Telemetry Verification Matrix',
      table: {
        headers: ['Run', 'Region', 'Operation', 'Latency', 'Recall', 'Status'],
        rows: pdfAppendixRows,
        colWidths: [48, 84, 152, 72, 72, 76],
      },
    },
  ]);

  return {
    csvFilename: 'dotmind_100row_benchmark_dataset.csv',
    csvContent,
    xlsxFilename: 'dotmind_100row_telemetry_workbook.xlsx',
    xlsxBuffer,
    xlsxSheets,
    pdfFilename: 'dotmind_100row_architecture_report.pdf',
    pdfBuffer,
  };
}

export function writeStandaloneSampleFiles(outputDir: string): string[] {
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }
  const payloads = createHeavySamplePayloads();
  const files: Array<{ name: string; content: string | Buffer }> = [
    { name: payloads.csvFilename, content: payloads.csvContent },
    { name: payloads.xlsxFilename, content: payloads.xlsxBuffer },
    { name: payloads.pdfFilename, content: payloads.pdfBuffer },
  ];
  const written: string[] = [];
  for (const f of files) {
    const target = path.join(outputDir, f.name);
    fs.writeFileSync(target, f.content);
    written.push(target);
  }
  return written;
}

