import React, { useCallback, useMemo } from 'react';
import { parseRichText } from '../utils/richText';
import { isRichHtmlContent, sanitizeRichHtml } from '../utils/richHtmlSanitizer';
import { openInlineImagesLightbox, type LightboxImageItem } from '../utils/drugLightboxBridge';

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
 *   alignment, links, colors, highlights, tables, and inline images.
 * - Clicking any inline image opens it in the full-screen Lightbox with zoom/pinch/pan.
 */
export const FormattedText: React.FC<FormattedTextProps> = ({
  text,
  className = '',
  fallback = '',
}) => {
  const raw = text || '';
  const isHtml = useMemo(() => isRichHtmlContent(raw), [raw]);
  const sanitizedHtml = useMemo(() => (isHtml ? sanitizeRichHtml(raw) : ''), [isHtml, raw]);

  const handleContainerClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    // Never intercept interactive links or surrounding action buttons
    if (target.closest('button, a')) return;
    if (target.tagName !== 'IMG') return;

    const clickedImg = target as HTMLImageElement;
    const container = e.currentTarget;
    const allImgs = Array.from(container.querySelectorAll('img'));
    if (allImgs.length === 0) return;

    const items: LightboxImageItem[] = allImgs.map((imgEl, idx) => {
      const fig = imgEl.closest('figure');
      const figcaptionText = fig?.querySelector('figcaption')?.textContent?.trim() || '';
      const altText = imgEl.getAttribute('alt')?.trim() || '';
      const origImageId = imgEl.getAttribute('data-rt-orig-id')?.trim() || undefined;
      const wAttr = parseInt(imgEl.getAttribute('data-rt-w') || '', 10);
      const hAttr = parseInt(imgEl.getAttribute('data-rt-h') || '', 10);
      return {
        id: origImageId || `inline-img-${idx}`,
        src: imgEl.getAttribute('src') || '',
        origImageId,
        naturalWidth: Number.isFinite(wAttr) && wAttr > 0 ? wAttr : undefined,
        naturalHeight: Number.isFinite(hAttr) && hAttr > 0 ? hAttr : undefined,
        title: figcaptionText || altText || 'صورة داخل المحتوى',
        caption: figcaptionText,
      };
    });

    const clickedIndex = Math.max(0, allImgs.indexOf(clickedImg));
    e.stopPropagation();
    openInlineImagesLightbox(items, clickedIndex);
  }, []);

  if (!raw.trim()) {
    return fallback ? <span className={className}>{fallback}</span> : null;
  }

  if (isHtml) {
    return (
      <div
        onClick={handleContainerClick}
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
