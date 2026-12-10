import React, { useMemo } from 'react';
import { ExternalLink, Copy, Check } from 'lucide-react';

interface RichMessageContentProps {
  content: string;
  role: 'user' | 'assistant';
  onLinkClick?: (url: string) => void;
}

// Parses inline markdown: bold, italic, code, links
function parseInlineFormatting(text: string): React.ReactNode[] {
  // Pattern matches:
  // 1. [text](url)
  // 2. https://... or http://...
  // 3. `inline code`
  // 4. **bold** or __bold__
  // 5. *italic* or _italic_
  const regex = /(!?\[([^\]]+)\]\((https?:\/\/[^\s)]+)\))|(https?:\/\/[^\s<>"{}|\\^`[\]]+)|(`([^`]+)`)|(\*\*([^*]+)\*\*|__([^_]+)__)|(\*([^*]+)\*|_([^_]+)_)/g;

  const elements: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    const matchIndex = match.index;

    // Push preceding text
    if (matchIndex > lastIndex) {
      elements.push(text.slice(lastIndex, matchIndex));
    }

    if (match[1]) {
      // Markdown link [text](url)
      const linkText = match[2];
      const linkUrl = match[3];
      elements.push(
        <a
          key={`link-${matchIndex}`}
          href={linkUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-0.5 text-burnt-orange hover:text-burnt-orange/80 underline underline-offset-2 font-medium"
        >
          <span>{linkText}</span>
          <ExternalLink className="w-3 h-3 inline-block ml-0.5 opacity-70" />
        </a>
      );
    } else if (match[4]) {
      // Raw URL
      const rawUrl = match[4];
      const displayUrl = rawUrl.replace(/^https?:\/\/(www\.)?/, '').slice(0, 42);
      elements.push(
        <a
          key={`rawurl-${matchIndex}`}
          href={rawUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-0.5 text-burnt-orange hover:text-burnt-orange/80 underline underline-offset-2 break-all font-medium"
        >
          <span>{displayUrl}{rawUrl.length > displayUrl.length ? '…' : ''}</span>
          <ExternalLink className="w-3 h-3 inline-block ml-0.5 opacity-70 flex-shrink-0" />
        </a>
      );
    } else if (match[5]) {
      // Inline code `code`
      const codeText = match[6];
      elements.push(
        <code
          key={`code-${matchIndex}`}
          className="px-1.5 py-0.5 text-xs font-mono rounded bg-charcoal/10 text-charcoal font-semibold border border-charcoal/10"
        >
          {codeText}
        </code>
      );
    } else if (match[7]) {
      // Bold **bold** or __bold__
      const boldText = match[8] || match[9];
      elements.push(
        <strong key={`bold-${matchIndex}`} className="font-semibold text-charcoal">
          {boldText}
        </strong>
      );
    } else if (match[10]) {
      // Italic *italic* or _italic_
      const italicText = match[11] || match[12];
      elements.push(
        <em key={`italic-${matchIndex}`} className="italic text-charcoal/90">
          {italicText}
        </em>
      );
    }

    lastIndex = regex.lastIndex;
  }

  // Push remaining text
  if (lastIndex < text.length) {
    elements.push(text.slice(lastIndex));
  }

  return elements.length > 0 ? elements : [text];
}

// Clean raw header markdown artifacts like "### **Summary**" -> "Summary"
function cleanHeaderText(raw: string): string {
  return raw
    .replace(/^#{1,6}\s*/, '')
    .replace(/^\*\*|\*\*$/g, '')
    .trim();
}

interface Block {
  type: 'h1' | 'h2' | 'h3' | 'h4' | 'paragraph' | 'bullet_list' | 'ordered_list' | 'quote' | 'code_block' | 'table';
  content: string;
  items?: string[];
  tableHeaders?: string[];
  tableRows?: string[][];
  language?: string;
}

function parseBlocks(markdown: string): Block[] {
  const lines = markdown.split(/\r?\n/);
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Code block ```
    if (trimmed.startsWith('```')) {
      const language = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length && lines[i].trim().startsWith('```')) {
        i++;
      }
      blocks.push({
        type: 'code_block',
        content: codeLines.join('\n'),
        language,
      });
      continue;
    }

    // Table detection: begins with | and contains |
    if (trimmed.startsWith('|') && trimmed.endsWith('|') && lines[i + 1]?.trim().startsWith('|')) {
      const tableHeaders = trimmed
        .split('|')
        .slice(1, -1)
        .map((c) => c.trim());
      i++; // separator row
      if (i < lines.length && /^[|\s-:]+$/.test(lines[i].trim())) {
        i++;
      }
      const tableRows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        const rowCells = lines[i]
          .trim()
          .split('|')
          .slice(1, -1)
          .map((c) => c.trim());
        tableRows.push(rowCells);
        i++;
      }
      blocks.push({
        type: 'table',
        content: '',
        tableHeaders,
        tableRows,
      });
      continue;
    }

    // Headings
    if (trimmed.startsWith('#### ')) {
      blocks.push({ type: 'h4', content: cleanHeaderText(trimmed) });
      i++;
      continue;
    }
    if (trimmed.startsWith('### ')) {
      blocks.push({ type: 'h3', content: cleanHeaderText(trimmed) });
      i++;
      continue;
    }
    if (trimmed.startsWith('## ')) {
      blocks.push({ type: 'h2', content: cleanHeaderText(trimmed) });
      i++;
      continue;
    }
    if (trimmed.startsWith('# ')) {
      blocks.push({ type: 'h1', content: cleanHeaderText(trimmed) });
      i++;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s*/, ''));
        i++;
      }
      blocks.push({
        type: 'quote',
        content: quoteLines.join('\n'),
      });
      continue;
    }

    // Bullet List (- or *)
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
        i++;
      }
      blocks.push({
        type: 'bullet_list',
        content: '',
        items,
      });
      continue;
    }

    // Ordered List (1. 2.)
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i++;
      }
      blocks.push({
        type: 'ordered_list',
        content: '',
        items,
      });
      continue;
    }

    // Regular Paragraph: aggregate consecutive text lines
    const paragraphLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith('```') &&
      !lines[i].trim().startsWith('#') &&
      !lines[i].trim().startsWith('>') &&
      !/^[-*•]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !(lines[i].trim().startsWith('|') && lines[i].trim().endsWith('|'))
    ) {
      paragraphLines.push(lines[i].trim());
      i++;
    }

    if (paragraphLines.length > 0) {
      blocks.push({
        type: 'paragraph',
        content: paragraphLines.join(' '),
      });
    }
  }

  return blocks;
}

export default function RichMessageContent({
  content,
  role,
}: RichMessageContentProps) {
  const isUser = role === 'user';

  const blocks = useMemo(() => {
    if (isUser) {
      // User messages remain natural text without complex layout restructuring
      return [{ type: 'paragraph' as const, content }];
    }
    return parseBlocks(content);
  }, [content, isUser]);

  const [copiedBlockIdx, setCopiedBlockIdx] = React.useState<number | null>(null);
  const [expandedBlockIdx, setExpandedBlockIdx] = React.useState<number | null>(null);

  if (isUser) {
    return (
      <div className="text-[14px] leading-relaxed whitespace-pre-wrap text-[#1D2432]">
        {content}
      </div>
    );
  }

  return (
    <div className="space-y-3.5 text-[14.5px] leading-[1.68] text-charcoal">
      {blocks.map((block, index) => {
        switch (block.type) {
          case 'h1':
            return (
              <h1
                key={index}
                className="text-lg font-bold text-charcoal tracking-tight pt-1 pb-0.5 border-b border-card-border"
              >
                {parseInlineFormatting(block.content)}
              </h1>
            );
          case 'h2':
            return (
              <h2
                key={index}
                className="text-base font-bold text-charcoal tracking-tight pt-1"
              >
                {parseInlineFormatting(block.content)}
              </h2>
            );
          case 'h3':
            return (
              <h3
                key={index}
                className="text-sm font-bold text-charcoal tracking-tight pt-0.5"
              >
                {parseInlineFormatting(block.content)}
              </h3>
            );
          case 'h4':
            return (
              <h4
                key={index}
                className="text-xs font-bold text-slate uppercase tracking-wider pt-0.5"
              >
                {parseInlineFormatting(block.content)}
              </h4>
            );
          case 'paragraph':
            return (
              <p key={index} className="text-[14.5px] leading-[1.68] text-charcoal/95">
                {parseInlineFormatting(block.content)}
              </p>
            );
          case 'bullet_list':
            return (
              <ul key={index} className="space-y-1.5 my-2 pl-1">
                {block.items?.map((item, itemIdx) => (
                  <li key={itemIdx} className="flex items-start gap-2.5 text-[14.5px] text-charcoal/95">
                    <span className="w-1.5 h-1.5 rounded-full bg-burnt-orange flex-shrink-0 mt-2.5" />
                    <span className="flex-1 leading-[1.65]">
                      {parseInlineFormatting(item)}
                    </span>
                  </li>
                ))}
              </ul>
            );
          case 'ordered_list':
            return (
              <ol key={index} className="space-y-1.5 my-2 pl-1">
                {block.items?.map((item, itemIdx) => (
                  <li key={itemIdx} className="flex items-start gap-2.5 text-[14.5px] text-charcoal/95">
                    <span className="w-5 h-5 rounded-full bg-cream-fill text-slate text-xs font-semibold flex items-center justify-center flex-shrink-0 mt-0.5 border border-card-border">
                      {itemIdx + 1}
                    </span>
                    <span className="flex-1 leading-[1.65]">
                      {parseInlineFormatting(item)}
                    </span>
                  </li>
                ))}
              </ol>
            );
          case 'quote':
            return (
              <blockquote
                key={index}
                className="rounded-2xl bg-[#FDF2E3] border border-[#F3DFC6] px-4 py-3 text-[14px] leading-relaxed text-charcoal/95 my-2.5"
              >
                {parseInlineFormatting(block.content)}
              </blockquote>
            );
          case 'code_block': {
            const lang = (block.language || '').toLowerCase();
            const isWritingBlock = !lang || lang === 'writing' || lang === 'draft' || lang === 'text' || lang === 'markdown' || lang === 'md';
            if (isWritingBlock) {
              const isExpanded = expandedBlockIdx === index;
              const isCopied = copiedBlockIdx === index;
              return (
                <div
                  key={index}
                  className="rounded-2xl bg-[#FDF2E3] border border-[#F3DFC6] px-4 py-3.5 my-2.5 space-y-2.5 shadow-[0_1px_3px_rgba(60,40,15,0.04)]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#FBE5CB] text-[#B8540D] text-xs font-semibold">
                      {lang === 'draft' ? 'Draft' : 'Writing'}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(block.content);
                          setCopiedBlockIdx(index);
                          setTimeout(() => setCopiedBlockIdx(null), 1800);
                        }}
                        title="Copy text"
                        className="p-1.5 rounded-lg text-charcoal/65 hover:text-charcoal hover:bg-black/5 transition-colors cursor-pointer"
                      >
                        {isCopied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => setExpandedBlockIdx(isExpanded ? null : index)}
                        title={isExpanded ? 'Collapse view' : 'Expand view'}
                        className="p-1.5 rounded-lg text-charcoal/65 hover:text-charcoal hover:bg-black/5 transition-colors cursor-pointer text-xs font-semibold"
                      >
                        {isExpanded ? '−' : '⤢'}
                      </button>
                    </div>
                  </div>
                  <div
                    className={`text-[14px] leading-[1.68] text-charcoal whitespace-pre-wrap ${
                      isExpanded ? '' : 'max-h-72 overflow-y-auto scrollbar-thin'
                    }`}
                  >
                    {parseInlineFormatting(block.content)}
                  </div>
                </div>
              );
            }
            return (
              <div
                key={index}
                className="rounded-xl overflow-hidden bg-charcoal text-white my-2 border border-charcoal/20"
              >
                {block.language && (
                  <div className="px-3.5 py-1.5 bg-black/30 text-[11px] font-mono text-slate-300 flex items-center justify-between border-b border-white/10">
                    <span>{block.language}</span>
                  </div>
                )}
                <pre className="p-3.5 text-xs font-mono overflow-x-auto text-emerald-300 leading-relaxed">
                  <code>{block.content}</code>
                </pre>
              </div>
            );
          }
          case 'table':
            return (
              <div
                key={index}
                className="overflow-x-auto my-3 border border-card-border rounded-xl"
              >
                <table className="w-full text-left text-xs border-collapse">
                  {block.tableHeaders && block.tableHeaders.length > 0 && (
                    <thead>
                      <tr className="bg-cream-fill border-b border-card-border">
                        {block.tableHeaders.map((head, hIdx) => (
                          <th
                            key={hIdx}
                            className="p-2.5 font-semibold text-charcoal"
                          >
                            {parseInlineFormatting(head)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                  )}
                  <tbody>
                    {block.tableRows?.map((row, rIdx) => (
                      <tr
                        key={rIdx}
                        className="border-b border-card-border/50 hover:bg-cream-fill/40 transition-colors"
                      >
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} className="p-2.5 text-charcoal/90">
                            {parseInlineFormatting(cell)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          default:
            return null;
        }
      })}
    </div>
  );
}
