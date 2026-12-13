import React, { useMemo } from 'react';
import { parseRichText } from '../utils/richText';
import { isRichHtmlContent, sanitizeRichHtml } from '../utils/richHtmlSanitizer';

interface FormattedTextProps {
  text?: string | null;
  className?: string;
  fallback?: string;
}

/**
 * Renders stored rich text cleanly and XSS-safely:
 * - Legacy `[b]`, `[c=...]`, `[h=...]` markup renders with pure React JSX nodes.
 * - Word-style HTML markup is sanitized strictly via DOMPurify + CSS/URL allowlists
 *   and displayed inside `.rt-rich-content` preserving dark mode, headings, lists,
 *   alignment, links, colors, highlights, and tables.
 */
export const FormattedText: React.FC<FormattedTextProps> = ({
  text,
  className = '',
  fallback = '',
}) => {
  const raw = text || '';
  const isHtml = useMemo(() => isRichHtmlContent(raw), [raw]);
  const sanitizedHtml = useMemo(() => (isHtml ? sanitizeRichHtml(raw) : ''), [isHtml, raw]);

  if (!raw.trim()) {
    return fallback ? <span className={className}>{fallback}</span> : null;
  }

  if (isHtml) {
    return (
      <div
        className={`rt-rich-content break-words ${className}`.trim()}
        dangerouslySetInnerHTML={{ __html: sanitizedHtml }}
      />
    );
  }

  const segments = parseRichText(raw);
  if (segments.length === 0) {
    return fallback ? <span className={className}>{fallback}</span> : null;
  }

  return (
    <span className={`whitespace-pre-line ${className}`.trim()}>
      {segments.map((seg, idx) => {
        const hasFormat = Boolean(seg.bold || seg.color || seg.highlight);
        if (!hasFormat) {
          return <React.Fragment key={idx}>{seg.text}</React.Fragment>;
        }
        return (
          <span
            key={idx}
            data-rt-b={seg.bold ? '1' : undefined}
            data-rt-c={seg.color || undefined}
            data-rt-h={seg.highlight || undefined}
          >
            {seg.text}
          </span>
        );
      })}
    </span>
  );
};
