export interface SanitizedBrowserResult {
  sanitizedHtml: string;
  title: string;
  plainText: string;
  isSpaShell: boolean;
  metaSummary: {
    description?: string;
    author?: string;
    keywords?: string;
    jsonLdFacts: string[];
  };
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function decodeBasicEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function parseMetaTagContent(html: string, attrName: string, attrValue: string): string | undefined {
  const regex = new RegExp(
    `<meta[^>]*\\b${attrName}=["']${attrValue}["'][^>]*\\bcontent=["']([^"']*)["'][^>]*>|<meta[^>]*\\bcontent=["']([^"']*)["'][^>]*\\b${attrName}=["']${attrValue}["'][^>]*>`,
    'i',
  );
  const match = html.match(regex);
  const val = match?.[1] ?? match?.[2];
  return val ? decodeBasicEntities(val.replace(/\s+/g, ' ').trim()) : undefined;
}

function extractJsonLdFacts(html: string): string[] {
  const facts: string[] = [];
  const regex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;

  const collect = (obj: unknown, depth = 0) => {
    if (depth > 3 || obj == null) return;
    if (Array.isArray(obj)) {
      for (const item of obj.slice(0, 8)) collect(item, depth + 1);
      return;
    }
    if (typeof obj === 'object') {
      const record = obj as Record<string, unknown>;
      const priorityKeys = [
        '@type',
        'name',
        'headline',
        'jobTitle',
        'description',
        'worksFor',
        'knowsAbout',
        'url',
      ];
      for (const key of priorityKeys) {
        const val = record[key];
        if (typeof val === 'string' && val.trim()) {
          facts.push(`${key}: ${val.trim()}`);
        } else if (Array.isArray(val)) {
          const strs = val.filter((v): v is string => typeof v === 'string').slice(0, 8);
          if (strs.length > 0) facts.push(`${key}: ${strs.join(', ')}`);
        } else if (val && typeof val === 'object') {
          collect(val, depth + 1);
        }
      }
    }
  };

  while ((match = regex.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(match[1]);
      collect(parsed, 0);
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }
  return Array.from(new Set(facts)).slice(0, 14);
}

export function isResponseFrameable(headers: Headers): { frameable: boolean; reason?: string } {
  const xfo = (headers.get('x-frame-options') ?? '').trim().toUpperCase();
  if (xfo.includes('DENY') || xfo.includes('SAMEORIGIN')) {
    return {
      frameable: false,
      reason: `Remote server sets X-Frame-Options: ${xfo}`,
    };
  }

  const csp = headers.get('content-security-policy') ?? '';
  const faMatch = csp.match(/frame-ancestors\s+([^;]+)/i);
  if (faMatch) {
    const directive = faMatch[1].trim().toLowerCase();
    if (!directive.includes('*') && !directive.includes('http:')) {
      return {
        frameable: false,
        reason: `Remote CSP restricts frame-ancestors (${faMatch[1].trim()})`,
      };
    }
  }

  return { frameable: true };
}

export function sanitizeHtmlForSandbox(html: string, baseUrl?: string): SanitizedBrowserResult {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const ogTitle = parseMetaTagContent(html, 'property', 'og:title');
  const title =
    (titleMatch ? decodeBasicEntities(titleMatch[1].replace(/\s+/g, ' ').trim()) : '') ||
    ogTitle ||
    'Web Page';

  const description =
    parseMetaTagContent(html, 'name', 'description') ||
    parseMetaTagContent(html, 'property', 'og:description') ||
    parseMetaTagContent(html, 'name', 'twitter:description');
  const author = parseMetaTagContent(html, 'name', 'author');
  const keywords = parseMetaTagContent(html, 'name', 'keywords');
  const jsonLdFacts = extractJsonLdFacts(html);

  // Strip scripts, active embeds, inline event handlers (requiring whitespace before "on" so attributes like content="..." stay intact!), and unsafe schemes
  let sanitizedHtml = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe\b[\s\S]*?<\/iframe>/gi, '')
    .replace(/<object\b[\s\S]*?<\/object>/gi, '')
    .replace(/<embed\b[^>]*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(?:javascript|vbscript):/gi, 'blocked:');

  const bodyMatch = sanitizedHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  const bodySource = bodyMatch ? bodyMatch[1] : sanitizedHtml.replace(/<head\b[\s\S]*?<\/head>/gi, ' ');
  const visibleBodyText = decodeBasicEntities(
    bodySource
      .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  );

  const hasSpaMount =
    /<div[^>]+id=["'](?:root|app|__next)["'][^>]*>\s*<\/div>/i.test(sanitizedHtml) ||
    /<script[^>]+type=["']module["']/i.test(html);
  const isSpaShell = visibleBodyText.length < 140 && (hasSpaMount || visibleBodyText.length < 80);

  if (baseUrl) {
    try {
      const originHref = escapeHtml(new URL(baseUrl).origin + '/');
      const baseTag = `<base href="${originHref}" target="_blank">`;
      if (/<head[^>]*>/i.test(sanitizedHtml)) {
        sanitizedHtml = sanitizedHtml.replace(/<head[^>]*>/i, (m) => `${m}\n${baseTag}`);
      } else {
        sanitizedHtml = `${baseTag}\n${sanitizedHtml}`;
      }
    } catch {
      // Ignore invalid baseUrl
    }
  }

  const metaParts: string[] = [title];
  if (description) metaParts.push(description);
  if (author) metaParts.push(`Author: ${author}`);
  if (keywords) metaParts.push(`Keywords: ${keywords}`);
  if (jsonLdFacts.length > 0) metaParts.push(...jsonLdFacts);

  if (isSpaShell) {
    const factsHtml = jsonLdFacts
      .map((f) => `<li style="margin:4px 0;color:#d4d4d4;">${escapeHtml(f)}</li>`)
      .join('');
    const readerCard = `
      <div style="font-family:system-ui,-apple-system,sans-serif;background:#0a0a0a;color:#e5e5e5;min-height:100vh;padding:32px;box-sizing:border-box;">
        <div style="max-width:720px;margin:0 auto;border:1px solid #262626;background:#121212;padding:24px;">
          <div style="font-size:11px;font-family:monospace;color:#38bdf8;text-transform:uppercase;letter-spacing:0.08em;margin-bottom:8px;">
            Safe Reader · Client-Side App Metadata Snapshot
          </div>
          <h1 style="margin:0 0 12px 0;font-size:22px;color:#ffffff;">${escapeHtml(title)}</h1>
          ${
            description
              ? `<p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;color:#d4d4d4;">${escapeHtml(description)}</p>`
              : '<p style="margin:0 0 14px 0;font-size:13px;line-height:1.6;color:#a3a3a3;">This page renders dynamically via JavaScript. Switch to <strong>Live Web</strong> in the toolbar to interact with the live application.</p>'
          }
          ${author ? `<div style="font-size:12px;color:#9ca3af;margin-bottom:6px;">Author: <strong style="color:#f5f5f5;">${escapeHtml(author)}</strong></div>` : ''}
          ${keywords ? `<div style="font-size:12px;color:#9ca3af;margin-bottom:12px;">Keywords: ${escapeHtml(keywords)}</div>` : ''}
          ${
            factsHtml
              ? `<div style="margin-top:16px;padding-top:14px;border-top:1px solid #262626;">
                   <div style="font-size:11px;font-family:monospace;color:#10b981;margin-bottom:8px;">EXTRACTED STRUCTURED DATA (JSON-LD)</div>
                   <ul style="margin:0;padding-left:18px;font-size:13px;line-height:1.5;">${factsHtml}</ul>
                 </div>`
              : ''
          }
        </div>
      </div>
    `;
    if (/<body[^>]*>/i.test(sanitizedHtml)) {
      sanitizedHtml = sanitizedHtml.replace(/<body[^>]*>/i, (m) => `${m}\n${readerCard}`);
    } else {
      sanitizedHtml = `${sanitizedHtml}\n${readerCard}`;
    }
  }

  const plainText = isSpaShell
    ? metaParts.filter(Boolean).join('\n').trim()
    : `${metaParts[0]}\n${visibleBodyText}`.trim();

  return {
    sanitizedHtml,
    title,
    plainText,
    isSpaShell,
    metaSummary: {
      description,
      author,
      keywords,
      jsonLdFacts,
    },
  };
}
