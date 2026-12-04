import React from 'react';
import { ExternalLink } from 'lucide-react';
import type { KnowledgeNode } from '../shared/types.ts';

interface MarkdownRendererProps {
  content: string;
  allNodes: KnowledgeNode[];
  onOpenWikilink: (targetTitle: string) => void;
  onToggleCheckbox?: (lineIndex: number) => void;
}

function renderInline(
  text: string,
  allNodes: KnowledgeNode[],
  onOpenWikilink: (targetTitle: string) => void,
  keyPrefix: string,
): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // Matches [[wikilinks]], [label](https://...), `code`, **bold**, *italic*
  const pattern = /(\[\[[^\]]+\]\]|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `${keyPrefix}-${idx++}`;

    if (token.startsWith('[[')) {
      const inner = token.slice(2, -2);
      const [rawTarget, alias] = inner.split('|');
      const targetTitle = rawTarget.split('#')[0].trim();
      const display = (alias ?? rawTarget).trim();
      const exists = allNodes.some((n) => n.title.toLowerCase() === targetTitle.toLowerCase());
      nodes.push(
        <button
          key={key}
          type="button"
          onClick={() => onOpenWikilink(targetTitle)}
          title={exists ? `Open "${targetTitle}"` : `Create note "${targetTitle}"`}
          className={`inline font-medium underline underline-offset-2 transition-colors ${
            exists
              ? 'text-[#38BDF8] hover:text-[#7DD3FC] decoration-[#38BDF8]/60'
              : 'text-[#F59E0B] hover:text-[#FCD34D] decoration-dashed decoration-[#F59E0B]/70'
          }`}
        >
          {display}
        </button>,
      );
    } else if (token.startsWith('[')) {
      const linkMatch = token.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
      if (linkMatch) {
        nodes.push(
          <a
            key={key}
            href={linkMatch[2]}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 text-[#A78BFA] hover:underline"
          >
            <span>{linkMatch[1]}</span>
            <ExternalLink className="w-3 h-3 inline" />
          </a>,
        );
      } else {
        nodes.push(token);
      }
    } else if (token.startsWith('`')) {
      nodes.push(
        <code
          key={key}
          className="px-1.5 py-0.5 bg-[#1B1B1B] border border-[#2C2C2C] font-mono text-[12px] text-[#E5E5E5]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith('**')) {
      nodes.push(
        <strong key={key} className="font-semibold text-[#FFFFFF]">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('*')) {
      nodes.push(
        <em key={key} className="italic text-[#E5E5E5]">
          {token.slice(1, -1)}
        </em>,
      );
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function isTableRow(line: string): boolean {
  const t = line.trim();
  return t.startsWith('|') && t.includes('|', 1);
}

function isTableSeparator(line: string): boolean {
  return /^\|?(\s*:?-{2,}:?\s*\|)+\s*$/.test(line.trim());
}

function splitTableCells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

export function MarkdownRenderer({
  content,
  allNodes,
  onOpenWikilink,
  onToggleCheckbox,
}: MarkdownRendererProps) {
  const lines = content.split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Blank line
    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // Skip closing fence
      blocks.push(
        <div key={`code-${i}`} className="my-3 border border-[#2A2A2A] bg-[#0B0B0B]">
          {lang && (
            <div className="px-3 py-1 border-b border-[#222222] text-[10px] font-mono uppercase text-[#8A8A8A]">
              {lang}
            </div>
          )}
          <pre className="p-3 overflow-x-auto font-mono text-[12.5px] leading-relaxed text-[#E5E5E5]">
            {codeLines.join('\n')}
          </pre>
        </div>,
      );
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${i}`} className="my-4 border-[#2A2A2A]" />);
      i++;
      continue;
    }

    // Headings H1 - H4
    const hMatch = line.match(/^(#{1,4})\s+(.*)$/);
    if (hMatch) {
      const level = hMatch[1].length;
      const text = hMatch[2];
      const cls =
        level === 1
          ? 'text-xl font-display font-bold text-[#FFFFFF] mt-5 mb-2.5 pb-1.5 border-b border-[#242424]'
          : level === 2
            ? 'text-base font-display font-semibold text-[#F5F5F5] mt-5 mb-2'
            : level === 3
              ? 'text-sm font-semibold text-[#EAEAEA] mt-4 mb-1.5'
              : 'text-xs font-semibold uppercase tracking-wide text-[#BDBDBD] mt-3 mb-1';
      blocks.push(
        <div key={`h-${i}`} className={cls}>
          {renderInline(text, allNodes, onOpenWikilink, `h-${i}`)}
        </div>,
      );
      i++;
      continue;
    }

    // Markdown Table
    if (isTableRow(line) && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableCells(line);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && isTableRow(lines[i])) {
        bodyRows.push(splitTableCells(lines[i]));
        i++;
      }
      blocks.push(
        <div key={`tbl-${i}`} className="my-3 overflow-x-auto border border-[#2A2A2A]">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-[#161616] border-b border-[#2A2A2A] text-[#F5F5F5]">
              <tr>
                {headers.map((h, ci) => (
                  <th key={ci} className="px-3 py-2 font-semibold border-r border-[#242424] last:border-r-0">
                    {renderInline(h, allNodes, onOpenWikilink, `th-${i}-${ci}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#222222] text-[#D4D4D4]">
              {bodyRows.map((row, ri) => (
                <tr key={ri} className="hover:bg-[#141414]">
                  {headers.map((_, ci) => (
                    <td key={ci} className="px-3 py-2 border-r border-[#202020] last:border-r-0">
                      {renderInline(row[ci] ?? '', allNodes, onOpenWikilink, `td-${i}-${ri}-${ci}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push(
        <blockquote
          key={`bq-${i}`}
          className="my-3 pl-3.5 border-l-2 border-[#525252] text-[13.5px] italic text-[#BDBDBD] space-y-1"
        >
          {quoteLines.map((ql, qi) => (
            <p key={qi}>{renderInline(ql, allNodes, onOpenWikilink, `bq-${i}-${qi}`)}</p>
          ))}
        </blockquote>,
      );
      continue;
    }

    // Task checklist or unordered list
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: Array<{ lineIdx: number; checked: boolean | null; text: string }> = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        const raw = lines[i];
        const checkMatch = raw.match(/^\s*[-*+]\s+\[([ xX])\]\s*(.*)$/);
        if (checkMatch) {
          items.push({
            lineIdx: i,
            checked: checkMatch[1].toLowerCase() === 'x',
            text: checkMatch[2],
          });
        } else {
          items.push({
            lineIdx: i,
            checked: null,
            text: raw.replace(/^\s*[-*+]\s+/, ''),
          });
        }
        i++;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="my-2 space-y-1.5 text-[13.5px] text-[#D8D8D8]">
          {items.map((item) =>
            item.checked !== null ? (
              <li key={item.lineIdx} className="flex items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={item.checked}
                  onChange={() => onToggleCheckbox?.(item.lineIdx)}
                  className="mt-1 accent-[#F5F5F5] cursor-pointer"
                />
                <span className={item.checked ? 'line-through text-[#7A7A7A]' : ''}>
                  {renderInline(item.text, allNodes, onOpenWikilink, `chk-${item.lineIdx}`)}
                </span>
              </li>
            ) : (
              <li key={item.lineIdx} className="flex items-start gap-2 pl-1">
                <span className="text-[#737373] select-none">•</span>
                <span>{renderInline(item.text, allNodes, onOpenWikilink, `li-${item.lineIdx}`)}</span>
              </li>
            ),
          )}
        </ul>,
      );
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: Array<{ num: string; text: string; lineIdx: number }> = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        const m = lines[i].match(/^\s*(\d+)\.\s+(.*)$/);
        if (m) items.push({ num: m[1], text: m[2], lineIdx: i });
        i++;
      }
      blocks.push(
        <ol key={`ol-${i}`} className="my-2 space-y-1.5 text-[13.5px] text-[#D8D8D8]">
          {items.map((item) => (
            <li key={item.lineIdx} className="flex items-start gap-2 pl-1">
              <span className="font-mono text-xs text-[#8A8A8A] mt-0.5">{item.num}.</span>
              <span>{renderInline(item.text, allNodes, onOpenWikilink, `ol-${item.lineIdx}`)}</span>
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    // Paragraph (coalesce contiguous non-special lines)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^(#{1,4}\s+|```|>|[-*+]\s+|\d+\.\s+|(-{3,}|\*{3,}|_{3,})$)/.test(lines[i].trim()) &&
      !isTableRow(lines[i])
    ) {
      paraLines.push(lines[i]);
      i++;
    }
    blocks.push(
      <p key={`p-${i}`} className="my-2.5 text-[13.5px] leading-relaxed text-[#DCDCDC]">
        {renderInline(paraLines.join(' '), allNodes, onOpenWikilink, `p-${i}`)}
      </p>,
    );
  }

  return (
    <div className="max-w-3xl mx-auto select-text">
      {blocks.length > 0 ? (
        blocks
      ) : (
        <p className="text-xs text-[#666666] italic">Empty note. Switch to Edit or Split mode to start writing.</p>
      )}
    </div>
  );
}
