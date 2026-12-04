import crypto from 'node:crypto';
import type { CsvAnalysis, CsvColumnInfo, DocumentRecord, SheetPreviewData } from '../shared/types.ts';
import {
  buildSampleXlsxBuffer,
  extractPdfTextFromBase64,
  extractXlsxFromBase64,
} from './documentSamples.ts';

function detectDelimiter(sampleLines: string[]): { delimiter: string; label: string } {
  const candidates = [
    { d: ',', label: 'Comma (,)' },
    { d: ';', label: 'Semicolon (;)' },
    { d: '\t', label: 'Tab (\\t)' },
    { d: '|', label: 'Pipe (|)' },
  ];

  let best = candidates[0];
  let bestScore = -1;

  for (const cand of candidates) {
    const counts = sampleLines.map((line) => parseCsvLine(line, cand.d).length);
    const first = counts[0] ?? 1;
    if (first <= 1) continue;
    const consistent = counts.filter((c) => c === first).length;
    const score = consistent * 10 + first;
    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }

  return { delimiter: best.d, label: best.label };
}

export function parseCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function inferColumnType(values: string[]): CsvColumnInfo['inferredType'] {
  const nonEmpty = values.filter((v) => v !== '' && v.toLowerCase() !== 'null' && v.toLowerCase() !== 'na');
  if (nonEmpty.length === 0) return 'string';

  if (nonEmpty.every((v) => /^(true|false|yes|no)$/i.test(v))) {
    return 'boolean';
  }
  if (nonEmpty.every((v) => /^-?\d+(\.\d+)?$/.test(v.replace(/,/g, '')))) {
    return 'number';
  }
  if (nonEmpty.every((v) => /^\d{4}-\d{2}-\d{2}/.test(v) || (!Number.isNaN(Date.parse(v)) && /[-/]/.test(v)))) {
    return 'date';
  }
  return 'string';
}

export function analyzeCsvContent(rawContent: string): CsvAnalysis {
  const hasBom = rawContent.charCodeAt(0) === 0xfeff;
  const normalized = (hasBom ? rawContent.slice(1) : rawContent).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalized.split('\n').filter((l) => l.trim().length > 0);

  if (lines.length === 0) {
    return {
      delimiter: ',',
      delimiterLabel: 'Comma (,)',
      encoding: hasBom ? 'UTF-8 with BOM' : 'UTF-8',
      hasBom,
      headers: [],
      columns: [],
      rowCount: 0,
      malformedRows: [],
      previewRows: [],
    };
  }

  const { delimiter, label } = detectDelimiter(lines.slice(0, 10));
  const headers = parseCsvLine(lines[0], delimiter);
  const dataLines = lines.slice(1);
  const parsedRows: string[][] = [];
  const malformedRows: CsvAnalysis['malformedRows'] = [];

  dataLines.forEach((line, idx) => {
    const cols = parseCsvLine(line, delimiter);
    if (cols.length !== headers.length) {
      malformedRows.push({
        rowNumber: idx + 2,
        expectedCols: headers.length,
        actualCols: cols.length,
        raw: line.slice(0, 140),
      });
    }
    parsedRows.push(cols);
  });

  const columns: CsvColumnInfo[] = headers.map((header, colIdx) => {
    const colVals = parsedRows.map((r) => r[colIdx] ?? '');
    const nullCount = colVals.filter((v) => v === '').length;
    return {
      name: header || `Column_${colIdx + 1}`,
      inferredType: inferColumnType(colVals.slice(0, 100)),
      nullCount,
      sampleValues: colVals.slice(0, 3),
    };
  });

  return {
    delimiter,
    delimiterLabel: label,
    encoding: hasBom ? 'UTF-8 with BOM' : 'UTF-8',
    hasBom,
    headers,
    columns,
    rowCount: parsedRows.length,
    malformedRows,
    previewRows: parsedRows.slice(0, 500),
  };
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Generates a non-destructive Excel-compatible SpreadsheetML (.xls) workbook
 * containing the primary data worksheet plus a Schema & Validation Diagnostics worksheet.
 */
export function convertCsvToSpreadsheetXml(filename: string, analysis: CsvAnalysis, rawContent: string): string {
  const normalized = rawContent.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalized.split('\n').filter((l) => l.trim().length > 0);
  const rows = lines.map((l) => parseCsvLine(l, analysis.delimiter));

  const dataRowsXml = rows
    .map((cols, rIdx) => {
      const cells = cols
        .map((val, cIdx) => {
          const isNumeric = rIdx > 0 && analysis.columns[cIdx]?.inferredType === 'number' && /^-?\d+(\.\d+)?$/.test(val);
          const type = isNumeric ? 'Number' : 'String';
          return `<Cell><Data ss:Type="${type}">${escapeXml(val)}</Data></Cell>`;
        })
        .join('');
      return `<Row>${cells}</Row>`;
    })
    .join('\n');

  const schemaRowsXml = [
    '<Row><Cell><Data ss:Type="String">Column</Data></Cell><Cell><Data ss:Type="String">Inferred Type</Data></Cell><Cell><Data ss:Type="String">Empty Cells</Data></Cell></Row>',
    ...analysis.columns.map(
      (c) =>
        `<Row><Cell><Data ss:Type="String">${escapeXml(c.name)}</Data></Cell><Cell><Data ss:Type="String">${escapeXml(c.inferredType)}</Data></Cell><Cell><Data ss:Type="Number">${c.nullCount}</Data></Cell></Row>`,
    ),
  ].join('\n');

  return `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Worksheet ss:Name="Imported Data">
  <Table>
   ${dataRowsXml}
  </Table>
 </Worksheet>
 <Worksheet ss:Name="Schema Diagnostics">
  <Table>
   <Row><Cell><Data ss:Type="String">Source File</Data></Cell><Cell><Data ss:Type="String">${escapeXml(filename)}</Data></Cell></Row>
   <Row><Cell><Data ss:Type="String">Detected Delimiter</Data></Cell><Cell><Data ss:Type="String">${escapeXml(analysis.delimiterLabel)}</Data></Cell></Row>
   <Row><Cell><Data ss:Type="String">Malformed Rows</Data></Cell><Cell><Data ss:Type="Number">${analysis.malformedRows.length}</Data></Cell></Row>
   ${schemaRowsXml}
  </Table>
 </Worksheet>
</Workbook>`;
}

export function processUploadedDocument(input: {
  filename: string;
  mimeType: string;
  content: string;
  fileDataBase64?: string;
  nodeId: string;
}): { record: DocumentRecord; csvAnalysis?: CsvAnalysis; summaryText: string } {
  const ext = input.filename.split('.').pop()?.toLowerCase() ?? 'txt';
  const cleanBase64 = input.fileDataBase64
    ? input.fileDataBase64.replace(/^data:[^;]+;base64,/, '')
    : undefined;
  const sizeBytes = cleanBase64
    ? Buffer.from(cleanBase64, 'base64').length
    : Buffer.byteLength(input.content, 'utf8');
  const createdAt = new Date().toISOString();

  if (ext === 'csv' || ext === 'tsv') {
    const csvAnalysis = analyzeCsvContent(input.content);
    const sheetPreview: SheetPreviewData[] = [
      {
        name: input.filename,
        rows: csvAnalysis.headers.length > 0 ? [csvAnalysis.headers, ...csvAnalysis.previewRows] : [],
      },
    ];
    const summaryText = [
      `# ${input.filename}`,
      '',
      `Imported CSV (${sizeBytes} bytes, ${csvAnalysis.encoding})`,
      `Delimiter: ${csvAnalysis.delimiterLabel} · Rows: ${csvAnalysis.rowCount} · Columns: ${csvAnalysis.headers.length}`,
      csvAnalysis.malformedRows.length > 0
        ? `Validation Warning: ${csvAnalysis.malformedRows.length} malformed row(s) detected and preserved without truncation.`
        : 'Validation: All rows match header column count.',
      '',
      'Columns: ' + csvAnalysis.columns.map((c) => `${c.name} (${c.inferredType})`).join(', '),
    ].join('\n');

    return {
      csvAnalysis,
      summaryText,
      record: {
        id: 'doc_' + crypto.randomUUID().slice(0, 8),
        nodeId: input.nodeId,
        filename: input.filename,
        format: ext.toUpperCase(),
        mimeType: input.mimeType || 'text/csv',
        sizeBytes,
        encoding: csvAnalysis.encoding,
        delimiter: csvAnalysis.delimiterLabel,
        rowCount: csvAnalysis.rowCount,
        columnSchema: csvAnalysis.columns,
        malformedCount: csvAnalysis.malformedRows.length,
        rawPreview: input.content.slice(0, 32000),
        extractedText: summaryText,
        sheetPreview,
        hasBinaryFile: true,
        fileDataBase64: cleanBase64 ?? Buffer.from(input.content, 'utf8').toString('base64'),
        conversionHistory: [],
        createdAt,
      },
    };
  }

  if (ext === 'xlsx') {
    const extracted = cleanBase64 ? extractXlsxFromBase64(cleanBase64) : { sheets: [], extractedText: '' };
    const totalRows = extracted.sheets.reduce((sum, s) => sum + Math.max(0, s.rows.length - 1), 0);
    const extractedText =
      extracted.extractedText ||
      input.content.trim() ||
      `Spreadsheet workbook "${input.filename}" (${sizeBytes} bytes) stored in local vault.`;
    const summaryText = [
      `# ${input.filename}`,
      '',
      `Excel Workbook (.xlsx) · ${extracted.sheets.length} sheet(s) · ${totalRows} data row(s) · ${sizeBytes} bytes`,
      '',
      extractedText.slice(0, 3200),
    ].join('\n');

    return {
      summaryText,
      record: {
        id: 'doc_' + crypto.randomUUID().slice(0, 8),
        nodeId: input.nodeId,
        filename: input.filename,
        format: 'XLSX',
        mimeType:
          input.mimeType || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        sizeBytes,
        encoding: 'Binary OOXML',
        delimiter: null,
        rowCount: totalRows || null,
        columnSchema: null,
        malformedCount: 0,
        rawPreview: extractedText.slice(0, 2000),
        extractedText: extractedText.slice(0, 8000),
        sheetPreview: extracted.sheets,
        hasBinaryFile: Boolean(cleanBase64),
        fileDataBase64: cleanBase64 ?? null,
        conversionHistory: [],
        createdAt,
      },
    };
  }

  if (ext === 'pdf') {
    const pdfText = cleanBase64 ? extractPdfTextFromBase64(cleanBase64) : '';
    const extractedText =
      pdfText ||
      input.content.trim() ||
      `PDF document "${input.filename}" (${sizeBytes} bytes) archived in local vault.`;
    const summaryText = [
      `# ${input.filename}`,
      '',
      `PDF Document · ${sizeBytes} bytes`,
      '',
      extractedText.slice(0, 3400),
    ].join('\n');

    return {
      summaryText,
      record: {
        id: 'doc_' + crypto.randomUUID().slice(0, 8),
        nodeId: input.nodeId,
        filename: input.filename,
        format: 'PDF',
        mimeType: input.mimeType || 'application/pdf',
        sizeBytes,
        encoding: 'Binary PDF',
        delimiter: null,
        rowCount: null,
        columnSchema: null,
        malformedCount: 0,
        rawPreview: extractedText.slice(0, 2000),
        extractedText: extractedText.slice(0, 8000),
        sheetPreview: null,
        hasBinaryFile: Boolean(cleanBase64),
        fileDataBase64: cleanBase64 ?? null,
        conversionHistory: [],
        createdAt,
      },
    };
  }

  let extractedText = input.content;
  if (ext === 'html' || ext === 'htm') {
    extractedText = input.content
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  } else if (ext === 'json') {
    try {
      const parsed = JSON.parse(input.content);
      extractedText = JSON.stringify(parsed, null, 2);
    } catch {
      extractedText = input.content;
    }
  } else if (ext === 'docx' || ext === 'pptx' || ext === 'epub') {
    extractedText =
      input.content.trim().length > 0
        ? `[${ext.toUpperCase()} Text Stream]\n${input.content.slice(0, 6000)}`
        : `Binary ${ext.toUpperCase()} artifact (${sizeBytes} bytes) stored in local vault.`;
  }

  return {
    summaryText: extractedText.slice(0, 4000),
    record: {
      id: 'doc_' + crypto.randomUUID().slice(0, 8),
      nodeId: input.nodeId,
      filename: input.filename,
      format: ext.toUpperCase(),
      mimeType: input.mimeType || 'text/plain',
      sizeBytes,
      encoding: 'UTF-8',
      delimiter: null,
      rowCount: null,
      columnSchema: null,
      malformedCount: 0,
      rawPreview: input.content.slice(0, 2000),
      extractedText: extractedText.slice(0, 8000),
      sheetPreview: null,
      hasBinaryFile: Boolean(cleanBase64),
      fileDataBase64: cleanBase64 ?? null,
      conversionHistory: [],
      createdAt,
    },
  };
}

export function serializeRowsToCsv(rows: string[][], delimiter = ','): string {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const val = String(cell ?? '');
          if (val.includes('"') || val.includes('\n') || val.includes('\r') || val.includes(delimiter)) {
            return `"${val.replace(/"/g, '""')}"`;
          }
          return val;
        })
        .join(delimiter),
    )
    .join('\n');
}

export function rebuildDocumentFromSheets(
  doc: DocumentRecord,
  rawSheets: SheetPreviewData[],
): { updated: DocumentRecord; summaryText: string } {
  const fmt = doc.format.toUpperCase();
  if (fmt !== 'CSV' && fmt !== 'TSV' && fmt !== 'XLSX') {
    throw new Error(`Inline table editing is supported for CSV, TSV, and XLSX files (received ${fmt}).`);
  }

  const sanitizedSheets: SheetPreviewData[] = (rawSheets.length > 0 ? rawSheets : [{ name: 'Sheet1', rows: [['Column 1'], ['']] }]).map(
    (s, idx) => ({
      name: (s.name || `Sheet ${idx + 1}`).trim() || `Sheet ${idx + 1}`,
      rows: (s.rows || []).map((r) => (r || []).map((c) => String(c ?? ''))),
    }),
  );

  const editedAt = new Date().toISOString();
  const nextHistory = [
    ...doc.conversionHistory,
    {
      targetFormat: fmt,
      exportedAt: editedAt,
      note: 'Edited cells/rows inline inside DOT MIND Table Editor',
    },
  ];

  if (fmt === 'CSV' || fmt === 'TSV') {
    let delimiter = fmt === 'TSV' ? '\t' : ',';
    if (doc.delimiter?.includes('Semicolon')) delimiter = ';';
    else if (doc.delimiter?.includes('Tab')) delimiter = '\t';
    else if (doc.delimiter?.includes('Pipe')) delimiter = '|';

    const primaryRows = sanitizedSheets[0]?.rows ?? [];
    const csvContent = serializeRowsToCsv(primaryRows, delimiter);
    const analysis = analyzeCsvContent(csvContent);
    const sizeBytes = Buffer.byteLength(csvContent, 'utf8');
    const summaryText = [
      `# ${doc.filename}`,
      '',
      `Edited ${fmt} (${sizeBytes} bytes, ${analysis.encoding})`,
      `Delimiter: ${analysis.delimiterLabel} · Rows: ${analysis.rowCount} · Columns: ${analysis.headers.length}`,
      analysis.malformedRows.length > 0
        ? `Validation Warning: ${analysis.malformedRows.length} malformed row(s) detected.`
        : 'Validation: All rows match header column count.',
      '',
      'Columns: ' + analysis.columns.map((c) => `${c.name} (${c.inferredType})`).join(', '),
    ].join('\n');

    return {
      summaryText,
      updated: {
        ...doc,
        sizeBytes,
        encoding: analysis.encoding,
        delimiter: analysis.delimiterLabel,
        rowCount: analysis.rowCount,
        columnSchema: analysis.columns,
        malformedCount: analysis.malformedRows.length,
        rawPreview: csvContent.slice(0, 32000),
        extractedText: summaryText,
        sheetPreview: [
          {
            name: sanitizedSheets[0]?.name || doc.filename,
            rows: analysis.headers.length > 0 ? [analysis.headers, ...analysis.previewRows] : primaryRows,
          },
        ],
        hasBinaryFile: true,
        fileDataBase64: Buffer.from(csvContent, 'utf8').toString('base64'),
        conversionHistory: nextHistory,
      },
    };
  }

  // XLSX binary OOXML rebuild
  const xlsxBuf = buildSampleXlsxBuffer(sanitizedSheets);
  const base64 = xlsxBuf.toString('base64');
  const extracted = extractXlsxFromBase64(base64);
  const totalRows = sanitizedSheets.reduce((sum, s) => sum + Math.max(0, s.rows.length - 1), 0);
  const extractedText =
    extracted.extractedText ||
    `Excel Workbook (.xlsx) · ${sanitizedSheets.length} sheet(s) · ${totalRows} data row(s)`;
  const summaryText = [
    `# ${doc.filename}`,
    '',
    `Excel Workbook (.xlsx) · ${sanitizedSheets.length} sheet(s) · ${totalRows} data row(s) · ${xlsxBuf.length} bytes`,
    '',
    extractedText.slice(0, 3200),
  ].join('\n');

  return {
    summaryText,
    updated: {
      ...doc,
      sizeBytes: xlsxBuf.length,
      encoding: 'Binary OOXML',
      delimiter: null,
      rowCount: totalRows,
      columnSchema: null,
      malformedCount: 0,
      rawPreview: extractedText.slice(0, 2000),
      extractedText: extractedText.slice(0, 8000),
      sheetPreview: sanitizedSheets,
      hasBinaryFile: true,
      fileDataBase64: base64,
      conversionHistory: nextHistory,
    },
  };
}

