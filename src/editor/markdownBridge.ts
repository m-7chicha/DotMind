import type { JSONContent } from '@tiptap/core';

export function isSafeLinkUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('#') || trimmed.startsWith('/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

export function isSafeImageSrc(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (/^data:image\/(png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

type TiptapMarkSpec = { type: string; attrs?: Record<string, unknown> };

function addInlineRuns(text: string, baseMarks: TiptapMarkSpec[] = []): JSONContent[] {
  if (!text) return [];
  const out: JSONContent[] = [];

  // Combined inline tokenizer: [[wikilink]], ![alt](img), [label](url), `code`, **bold**, ~~strike~~, *italic*, ==highlight==
  const tokenRegex =
    /(\[\[([^\]|#]+?)(?:\|([^\]]+?))?\]\]|!\[([^\]]*)\]\(([^)\s]+)\)|\[([^\]]+)\]\(([^)\s]+)\)|`([^`\n]+)`|\*\*([^*\n]+)\*\*|~~([^~\n]+)~~|==([^=\n]+)==|\*([^*\n]+)\*)/g;

  let lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = tokenRegex.exec(text)) !== null) {
    if (m.index > lastIndex) {
      const plain = text.slice(lastIndex, m.index);
      if (plain) {
        out.push(baseMarks.length > 0 ? { type: 'text', text: plain, marks: baseMarks } : { type: 'text', text: plain });
      }
    }

    if (m[2] !== undefined) {
      // [[Target]] or [[Target|Alias]]
      const targetTitle = m[2].trim();
      const displayLabel = (m[3] ?? m[2]).trim();
      if (displayLabel) {
        out.push({
          type: 'text',
          text: displayLabel,
          marks: [...baseMarks, { type: 'dotmindLink', attrs: { targetTitle } }],
        });
      }
    } else if (m[4] !== undefined && m[5] !== undefined) {
      // Inline image syntax inside paragraph -> convert cleanly or emit link text if unsafe
      const alt = m[4];
      const src = m[5];
      if (isSafeImageSrc(src)) {
        out.push({ type: 'image', attrs: { src, alt } });
      } else {
        out.push({ type: 'text', text: alt || src, marks: baseMarks });
      }
    } else if (m[6] !== undefined && m[7] !== undefined) {
      // [label](url)
      const label = m[6];
      const href = m[7];
      if (isSafeLinkUrl(href)) {
        out.push(
          ...addInlineRuns(label, [
            ...baseMarks,
            { type: 'link', attrs: { href, target: '_blank', rel: 'noopener noreferrer nofollow' } },
          ]),
        );
      } else {
        out.push({ type: 'text', text: label, marks: baseMarks });
      }
    } else if (m[8] !== undefined) {
      // `code`
      out.push({ type: 'text', text: m[8], marks: [...baseMarks, { type: 'code' }] });
    } else if (m[9] !== undefined) {
      // **bold**
      out.push(...addInlineRuns(m[9], [...baseMarks, { type: 'bold' }]));
    } else if (m[10] !== undefined) {
      // ~~strike~~
      out.push(...addInlineRuns(m[10], [...baseMarks, { type: 'strike' }]));
    } else if (m[11] !== undefined) {
      // ==highlight==
      out.push(...addInlineRuns(m[11], [...baseMarks, { type: 'highlight', attrs: { color: '#F59E0B55' } }]));
    } else if (m[12] !== undefined) {
      // *italic*
      out.push(...addInlineRuns(m[12], [...baseMarks, { type: 'italic' }]));
    }

    lastIndex = m.index + m[0].length;
  }

  if (lastIndex < text.length) {
    const tail = text.slice(lastIndex);
    if (tail) {
      out.push(baseMarks.length > 0 ? { type: 'text', text: tail, marks: baseMarks } : { type: 'text', text: tail });
    }
  }

  return out;
}

function paragraphFromLine(text: string): JSONContent {
  const inline = addInlineRuns(text);
  // Tiptap Paragraph cannot directly contain block Image nodes; split if standalone image
  if (inline.length === 1 && inline[0].type === 'image') {
    return inline[0];
  }
  const filtered = inline.filter((n) => n.type === 'text');
  return filtered.length > 0 ? { type: 'paragraph', content: filtered } : { type: 'paragraph' };
}

function parseTableCells(line: string): string[] {
  const trimmed = line.trim();
  const stripped = trimmed.replace(/^\|/, '').replace(/\|$/, '');
  return stripped.split('|').map((c) => c.trim());
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  const cells = parseTableCells(trimmed);
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

export function markdownToTiptapDoc(markdown: string): JSONContent {
  const lines = (markdown ?? '').replace(/\r\n/g, '\n').split('\n');
  const content: JSONContent[] = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    // 1. Fenced code block
    if (/^\s*```/.test(line)) {
      const lang = line.trim().slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      content.push({
        type: 'codeBlock',
        attrs: lang ? { language: lang } : undefined,
        content: codeLines.length > 0 ? [{ type: 'text', text: codeLines.join('\n') }] : undefined,
      });
      continue;
    }

    // 2. Empty line
    if (!line.trim()) {
      i++;
      continue;
    }

    // 3. Standalone image line ![alt](src)
    const imgMatch = line.trim().match(/^!\[([^\]]*)\]\(([^)\s]+)\)$/);
    if (imgMatch && isSafeImageSrc(imgMatch[2])) {
      content.push({
        type: 'image',
        attrs: { src: imgMatch[2], alt: imgMatch[1] || '' },
      });
      i++;
      continue;
    }

    // 4. Horizontal rule
    if (/^\s*(?:---+|===+|\*\*\*+)\s*$/.test(line)) {
      content.push({ type: 'horizontalRule' });
      i++;
      continue;
    }

    // 5. Headings # / ## / ###
    const hMatch = line.match(/^(#{1,3})\s+(.*)$/);
    if (hMatch) {
      const level = Math.min(3, hMatch[1].length) as 1 | 2 | 3;
      const inline = addInlineRuns(hMatch[2].trim()).filter((n) => n.type === 'text');
      content.push({
        type: 'heading',
        attrs: { level },
        content: inline.length > 0 ? inline : undefined,
      });
      i++;
      continue;
    }

    // 6. GFM Table
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparatorLine(lines[i + 1])
    ) {
      const headers = parseTableCells(line);
      const colCount = headers.length;
      const rows: JSONContent[] = [];

      rows.push({
        type: 'tableRow',
        content: headers.map((cell) => {
          const inline = addInlineRuns(cell).filter((n) => n.type === 'text');
          return {
            type: 'tableHeader',
            content: [{ type: 'paragraph', content: inline.length > 0 ? inline : undefined }],
          };
        }),
      });

      i += 2; // Skip header & separator
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
        const rawCells = parseTableCells(lines[i]);
        const normalized = Array.from({ length: colCount }, (_, idx) => rawCells[idx] ?? '');
        rows.push({
          type: 'tableRow',
          content: normalized.map((cell) => {
            const inline = addInlineRuns(cell).filter((n) => n.type === 'text');
            return {
              type: 'tableCell',
              content: [{ type: 'paragraph', content: inline.length > 0 ? inline : undefined }],
            };
          }),
        });
        i++;
      }

      content.push({ type: 'table', content: rows });
      continue;
    }

    // 7. Blockquote
    if (/^\s*>\s?/.test(line)) {
      const quoteParagraphs: JSONContent[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        const text = lines[i].replace(/^\s*>\s?/, '');
        const inline = addInlineRuns(text).filter((n) => n.type === 'text');
        quoteParagraphs.push({
          type: 'paragraph',
          content: inline.length > 0 ? inline : undefined,
        });
        i++;
      }
      content.push({ type: 'blockquote', content: quoteParagraphs });
      continue;
    }

    // 8. Interactive Task List (- [ ] / - [x])
    if (/^\s*[-*+]\s+\[[ xX]\]/.test(line)) {
      const items: JSONContent[] = [];
      while (i < lines.length && /^\s*[-*+]\s+\[[ xX]\]/.test(lines[i])) {
        const m = lines[i].match(/^\s*[-*+]\s+\[([ xX])\]\s*(.*)$/);
        const checked = Boolean(m && m[1].toLowerCase() === 'x');
        const text = m ? m[2] : '';
        const inline = addInlineRuns(text).filter((n) => n.type === 'text');
        items.push({
          type: 'taskItem',
          attrs: { checked },
          content: [{ type: 'paragraph', content: inline.length > 0 ? inline : undefined }],
        });
        i++;
      }
      content.push({ type: 'taskList', content: items });
      continue;
    }

    // 9. Bullet List
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: JSONContent[] = [];
      while (
        i < lines.length &&
        /^\s*[-*+]\s+/.test(lines[i]) &&
        !/^\s*[-*+]\s+\[[ xX]\]/.test(lines[i])
      ) {
        const text = lines[i].replace(/^\s*[-*+]\s+/, '');
        const inline = addInlineRuns(text).filter((n) => n.type === 'text');
        items.push({
          type: 'listItem',
          content: [{ type: 'paragraph', content: inline.length > 0 ? inline : undefined }],
        });
        i++;
      }
      content.push({ type: 'bulletList', content: items });
      continue;
    }

    // 10. Ordered List
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: JSONContent[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        const text = lines[i].replace(/^\s*\d+\.\s+/, '');
        const inline = addInlineRuns(text).filter((n) => n.type === 'text');
        items.push({
          type: 'listItem',
          content: [{ type: 'paragraph', content: inline.length > 0 ? inline : undefined }],
        });
        i++;
      }
      content.push({ type: 'orderedList', content: items });
      continue;
    }

    // 11. Paragraph line
    content.push(paragraphFromLine(line));
    i++;
  }

  return {
    type: 'doc',
    content: content.length > 0 ? content : [{ type: 'paragraph' }],
  };
}

function serializeInline(nodes: JSONContent[] | undefined): string {
  if (!nodes || nodes.length === 0) return '';
  return nodes
    .map((node) => {
      if (node.type === 'hardBreak') return '\n';
      if (node.type === 'image') {
        const src = String(node.attrs?.src ?? '');
        const alt = String(node.attrs?.alt ?? '');
        return src ? `![${alt}](${src})` : '';
      }
      if (node.type !== 'text') return serializeInline(node.content);

      let out = node.text ?? '';
      const marks = node.marks ?? [];
      const dotmindMark = marks.find((m) => m.type === 'dotmindLink');
      if (dotmindMark) {
        const targetTitle = String(dotmindMark.attrs?.targetTitle ?? out).trim();
        if (targetTitle && targetTitle.toLowerCase() !== out.trim().toLowerCase()) {
          return `[[${targetTitle}|${out.trim()}]]`;
        }
        return `[[${targetTitle || out.trim()}]]`;
      }

      if (marks.some((m) => m.type === 'code')) {
        out = `\`${out}\``;
      }
      if (marks.some((m) => m.type === 'bold')) {
        out = `**${out}**`;
      }
      if (marks.some((m) => m.type === 'italic')) {
        out = `*${out}*`;
      }
      if (marks.some((m) => m.type === 'strike')) {
        out = `~~${out}~~`;
      }
      if (marks.some((m) => m.type === 'highlight')) {
        out = `==${out}==`;
      }
      const linkMark = marks.find((m) => m.type === 'link');
      if (linkMark?.attrs?.href) {
        out = `[${out}](${String(linkMark.attrs.href)})`;
      }
      return out;
    })
    .join('');
}

function serializeBlocks(blocks: JSONContent[] | undefined, indent = ''): string[] {
  if (!blocks) return [];
  const lines: string[] = [];

  for (const node of blocks) {
    switch (node.type) {
      case 'heading': {
        const level = Math.min(3, Math.max(1, Number(node.attrs?.level ?? 1)));
        lines.push(`${'#'.repeat(level)} ${serializeInline(node.content)}`);
        lines.push('');
        break;
      }
      case 'paragraph': {
        lines.push(serializeInline(node.content));
        lines.push('');
        break;
      }
      case 'blockquote': {
        const inner = serializeBlocks(node.content);
        const nonTrailing = inner.filter((l, idx) => idx < inner.length - 1 || l !== '');
        for (const line of nonTrailing) {
          lines.push(line ? `> ${line}` : '>');
        }
        lines.push('');
        break;
      }
      case 'codeBlock': {
        const lang = node.attrs?.language ? String(node.attrs.language) : '';
        const code = (node.content ?? []).map((c) => c.text ?? '').join('');
        lines.push(`\`\`\`${lang}`);
        lines.push(code);
        lines.push('```');
        lines.push('');
        break;
      }
      case 'horizontalRule': {
        lines.push('---');
        lines.push('');
        break;
      }
      case 'image': {
        const src = String(node.attrs?.src ?? '');
        const alt = String(node.attrs?.alt ?? '');
        if (src) {
          lines.push(`![${alt}](${src})`);
          lines.push('');
        }
        break;
      }
      case 'taskList': {
        for (const item of node.content ?? []) {
          const checked = Boolean(item.attrs?.checked);
          const itemBlocks = item.content ?? [];
          const firstPara = itemBlocks.find((b) => b.type === 'paragraph');
          lines.push(`${indent}- [${checked ? 'x' : ' '}] ${serializeInline(firstPara?.content)}`);
          const nested = itemBlocks.filter(
            (b) => b.type === 'taskList' || b.type === 'bulletList' || b.type === 'orderedList',
          );
          if (nested.length > 0) {
            lines.push(...serializeBlocks(nested, `${indent}  `).filter(Boolean));
          }
        }
        if (!indent) lines.push('');
        break;
      }
      case 'bulletList': {
        for (const item of node.content ?? []) {
          const itemBlocks = item.content ?? [];
          const firstPara = itemBlocks.find((b) => b.type === 'paragraph');
          lines.push(`${indent}- ${serializeInline(firstPara?.content)}`);
          const nested = itemBlocks.filter(
            (b) => b.type === 'taskList' || b.type === 'bulletList' || b.type === 'orderedList',
          );
          if (nested.length > 0) {
            lines.push(...serializeBlocks(nested, `${indent}  `).filter(Boolean));
          }
        }
        if (!indent) lines.push('');
        break;
      }
      case 'orderedList': {
        let num = Number(node.attrs?.start ?? 1);
        for (const item of node.content ?? []) {
          const itemBlocks = item.content ?? [];
          const firstPara = itemBlocks.find((b) => b.type === 'paragraph');
          lines.push(`${indent}${num}. ${serializeInline(firstPara?.content)}`);
          num++;
          const nested = itemBlocks.filter(
            (b) => b.type === 'taskList' || b.type === 'bulletList' || b.type === 'orderedList',
          );
          if (nested.length > 0) {
            lines.push(...serializeBlocks(nested, `${indent}  `).filter(Boolean));
          }
        }
        if (!indent) lines.push('');
        break;
      }
      case 'table': {
        const rows = node.content ?? [];
        if (rows.length === 0) break;
        const matrix = rows.map((r) =>
          (r.content ?? []).map((cell) => {
            const cellText = (cell.content ?? [])
              .map((b) => serializeInline(b.content))
              .join(' ')
              .replace(/\|/g, '\\|')
              .replace(/\n+/g, ' ')
              .trim();
            return cellText || ' ';
          }),
        );
        const colCount = Math.max(...matrix.map((r) => r.length), 1);
        const padRow = (r: string[]) =>
          `| ${Array.from({ length: colCount }, (_, i) => r[i] ?? ' ').join(' | ')} |`;
        lines.push(padRow(matrix[0]));
        lines.push(`| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`);
        for (let r = 1; r < matrix.length; r++) {
          lines.push(padRow(matrix[r]));
        }
        lines.push('');
        break;
      }
      default: {
        if (node.content) {
          lines.push(...serializeBlocks(node.content, indent));
        }
        break;
      }
    }
  }

  return lines;
}

export function tiptapDocToMarkdown(doc: JSONContent | null | undefined): string {
  if (!doc || doc.type !== 'doc') return '';
  const raw = serializeBlocks(doc.content).join('\n');
  return raw.replace(/\n{3,}/g, '\n\n').trimEnd();
}

export function extractDocPlainText(doc: JSONContent | null | undefined): string {
  if (!doc) return '';
  const chunks: string[] = [];
  const walk = (node: JSONContent) => {
    if (node.type === 'text' && node.text) {
      chunks.push(node.text);
    }
    if (node.content) {
      for (const child of node.content) walk(child);
      if (
        node.type === 'paragraph' ||
        node.type === 'heading' ||
        node.type === 'listItem' ||
        node.type === 'taskItem' ||
        node.type === 'tableRow'
      ) {
        chunks.push(' ');
      }
    }
  };
  walk(doc);
  return chunks.join('').replace(/\s+/g, ' ').trim();
}
