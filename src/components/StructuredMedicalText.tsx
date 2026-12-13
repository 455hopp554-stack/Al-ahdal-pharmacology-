import React from 'react';

interface StructuredMedicalTextProps {
  text: string;
  dir?: 'rtl' | 'ltr';
  className?: string;
}

function renderInlineBold(line: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const boldRegex = /\*\*([^*]+)\*\*/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let keyCounter = 0;

  while ((match = boldRegex.exec(line)) !== null) {
    if (match.index > lastIdx) {
      nodes.push(line.slice(lastIdx, match.index));
    }
    nodes.push(
      <strong
        key={`b_${keyCounter++}`}
        className="font-bold text-slate-900 dark:text-white"
      >
        {match[1]}
      </strong>
    );
    lastIdx = match.index + match[0].length;
  }

  if (lastIdx < line.length) {
    nodes.push(line.slice(lastIdx));
  }
  return nodes.length > 0 ? nodes : [line];
}

export const StructuredMedicalText: React.FC<StructuredMedicalTextProps> = ({
  text,
  dir = 'rtl',
  className = '',
}) => {
  const normalized = (text || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) return null;

  const lines = normalized.split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Markdown headings: #, ##, ###
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const titleText = headingMatch[2].trim();
      blocks.push(
        <div
          key={`h_${blockKey++}`}
          className={`font-bold text-indigo-900 dark:text-indigo-200 ${
            level <= 2 ? 'text-[13px] pt-1.5' : 'text-[12px] pt-1'
          } border-b border-indigo-100/80 dark:border-indigo-900/50 pb-0.5`}
        >
          {renderInlineBold(titleText)}
        </div>
      );
      i++;
      continue;
    }

    // Numbered list group: 1. ... / 1) ...
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: Array<{ num: string; content: string }> = [];
      while (i < lines.length) {
        const cur = lines[i].trim();
        const m = /^(\d+)[.)]\s+(.+)$/.exec(cur);
        if (!m) break;
        items.push({ num: m[1], content: m[2] });
        i++;
      }
      blocks.push(
        <ol key={`ol_${blockKey++}`} className="space-y-1.5 list-none m-0 p-0">
          {items.map((item, idx) => (
            <li key={idx} className="flex items-start gap-2 leading-relaxed">
              <span className="inline-flex items-center justify-center min-w-[1.35rem] h-5 px-1 rounded-md bg-indigo-100 dark:bg-indigo-900/60 text-indigo-800 dark:text-indigo-200 text-[10px] font-bold shrink-0 mt-0.5">
                {item.num}
              </span>
              <span className="flex-1">{renderInlineBold(item.content)}</span>
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Bullet list group: - ... / * ... / • ...
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length) {
        const cur = lines[i].trim();
        const m = /^[-*•]\s+(.+)$/.exec(cur);
        if (!m) break;
        items.push(m[1]);
        i++;
      }
      blocks.push(
        <ul key={`ul_${blockKey++}`} className="space-y-1 list-none m-0 p-0">
          {items.map((item, idx) => (
            <li key={idx} className="flex items-start gap-2 leading-relaxed">
              <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 dark:bg-indigo-400 shrink-0 mt-2" />
              <span className="flex-1">{renderInlineBold(item)}</span>
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Regular paragraph (group contiguous non-list, non-heading lines)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i].trim();
      if (
        !cur ||
        /^(#{1,4})\s+/.test(cur) ||
        /^\d+[.)]\s+/.test(cur) ||
        /^[-*•]\s+/.test(cur)
      ) {
        break;
      }
      paraLines.push(cur);
      i++;
    }
    blocks.push(
      <p key={`p_${blockKey++}`} className="leading-relaxed m-0">
        {paraLines.map((pl, idx) => (
          <React.Fragment key={idx}>
            {idx > 0 && <br />}
            {renderInlineBold(pl)}
          </React.Fragment>
        ))}
      </p>
    );
  }

  return (
    <div dir={dir} className={`space-y-2 ${className}`}>
      {blocks}
    </div>
  );
};
