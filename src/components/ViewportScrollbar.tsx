import React, { useEffect, useRef, useState } from 'react';

const EDGE_PADDING_PX = 2;
const MIN_THUMB_HEIGHT_PX = 44;

/**
 * Renders a crisp, draggable #075A9C vertical scrollbar on the far right viewport edge
 * specifically for touch/mobile devices (Android Chrome, Samsung Internet, iOS Safari)
 * whose native OS compositor ignores CSS scrollbar colors on the root document viewport.
 *
 * Desktop browsers (pointer: fine) keep their pure CSS ::-webkit-scrollbar / scrollbar-color
 * untouched, so there is never a duplicate scrollbar.
 */
export const ViewportScrollbar: React.FC = () => {
  const [isTouchViewport, setIsTouchViewport] = useState(false);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const thumbRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startY: number;
    startScrollTop: number;
    scrollableTrackPx: number;
    maxScroll: number;
  }>({
    active: false,
    pointerId: -1,
    startY: 0,
    startScrollTop: 0,
    scrollableTrackPx: 1,
    maxScroll: 0,
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(pointer: coarse) and (hover: none)');
    const sync = () => setIsTouchViewport(mq.matches);
    sync();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', sync);
      return () => mq.removeEventListener('change', sync);
    }
    mq.addListener(sync);
    return () => mq.removeListener(sync);
  }, []);

  useEffect(() => {
    if (!isTouchViewport || typeof window === 'undefined') return;

    let rafId: number | null = null;

    const updateGeometry = () => {
      rafId = null;
      const track = trackRef.current;
      const thumb = thumbRef.current;
      if (!track || !thumb) return;

      const doc = document.documentElement;
      const body = document.body;
      const scrollHeight = Math.max(doc.scrollHeight, body ? body.scrollHeight : 0);
      const clientHeight = window.innerHeight || doc.clientHeight;
      const maxScroll = Math.max(0, scrollHeight - clientHeight);

      if (maxScroll <= 4) {
        track.style.opacity = '0';
        track.style.pointerEvents = 'none';
        return;
      }

      const trackHeight = Math.max(0, clientHeight - EDGE_PADDING_PX * 2);
      const rawThumb = Math.round((clientHeight / scrollHeight) * trackHeight);
      const thumbHeight = Math.max(MIN_THUMB_HEIGHT_PX, Math.min(trackHeight, rawThumb));
      const scrollableTrackPx = Math.max(1, trackHeight - thumbHeight);
      const currentScroll = Math.max(
        0,
        Math.min(maxScroll, window.scrollY || doc.scrollTop || (body ? body.scrollTop : 0) || 0)
      );
      const thumbTop = EDGE_PADDING_PX + (currentScroll / maxScroll) * scrollableTrackPx;

      track.style.opacity = '1';
      track.style.pointerEvents = 'auto';
      thumb.style.height = `${thumbHeight}px`;
      thumb.style.transform = `translate3d(0, ${thumbTop}px, 0)`;

      if (dragStateRef.current.active) {
        dragStateRef.current.scrollableTrackPx = scrollableTrackPx;
        dragStateRef.current.maxScroll = maxScroll;
      }
    };

    const scheduleUpdate = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(updateGeometry);
    };

    updateGeometry();

    window.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('resize', scheduleUpdate, { passive: true });
    window.addEventListener('orientationchange', scheduleUpdate, { passive: true });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(scheduleUpdate);
      resizeObserver.observe(document.documentElement);
      if (document.body) resizeObserver.observe(document.body);
    }

    let mutationObserver: MutationObserver | null = null;
    if (typeof MutationObserver !== 'undefined' && document.body) {
      mutationObserver = new MutationObserver(scheduleUpdate);
      mutationObserver.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: false,
      });
    }

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('resize', scheduleUpdate);
      window.removeEventListener('orientationchange', scheduleUpdate);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
    };
  }, [isTouchViewport]);

  if (!isTouchViewport) return null;

  const getMetrics = () => {
    const doc = document.documentElement;
    const body = document.body;
    const scrollHeight = Math.max(doc.scrollHeight, body ? body.scrollHeight : 0);
    const clientHeight = window.innerHeight || doc.clientHeight;
    const maxScroll = Math.max(0, scrollHeight - clientHeight);
    const trackHeight = Math.max(0, clientHeight - EDGE_PADDING_PX * 2);
    const thumbHeight = Math.max(
      MIN_THUMB_HEIGHT_PX,
      Math.min(trackHeight, Math.round((clientHeight / Math.max(1, scrollHeight)) * trackHeight))
    );
    const scrollableTrackPx = Math.max(1, trackHeight - thumbHeight);
    const currentScroll = Math.max(
      0,
      Math.min(maxScroll, window.scrollY || doc.scrollTop || (body ? body.scrollTop : 0) || 0)
    );
    return { maxScroll, trackHeight, thumbHeight, scrollableTrackPx, currentScroll };
  };

  const handleThumbPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const { maxScroll, scrollableTrackPx, currentScroll } = getMetrics();
    if (maxScroll <= 0) return;

    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startY: e.clientY,
      startScrollTop: currentScroll,
      scrollableTrackPx,
      maxScroll,
    };

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore pointer capture errors on older browsers
    }

    if (thumbRef.current) {
      thumbRef.current.dataset.dragging = '1';
      thumbRef.current.style.backgroundColor = 'var(--pharma-scrollbar-thumb-active)';
    }
  };

  const handleThumbPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragStateRef.current;
    if (!state.active || state.pointerId !== e.pointerId) return;
    e.preventDefault();

    const deltaY = e.clientY - state.startY;
    const ratio = deltaY / state.scrollableTrackPx;
    const nextScrollTop = Math.max(0, Math.min(state.maxScroll, state.startScrollTop + ratio * state.maxScroll));
    window.scrollTo({ top: nextScrollTop, behavior: 'instant' as ScrollBehavior });
  };

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragStateRef.current;
    if (!state.active || state.pointerId !== e.pointerId) return;
    state.active = false;
    state.pointerId = -1;

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }

    if (thumbRef.current) {
      delete thumbRef.current.dataset.dragging;
      thumbRef.current.style.backgroundColor = 'var(--pharma-scrollbar-thumb)';
    }
  };

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.target === thumbRef.current) return;
    const { maxScroll, thumbHeight, scrollableTrackPx } = getMetrics();
    if (maxScroll <= 0) return;
    e.preventDefault();
    const targetTop = e.clientY - EDGE_PADDING_PX - thumbHeight / 2;
    const ratio = Math.max(0, Math.min(1, targetTop / scrollableTrackPx));
    window.scrollTo({ top: ratio * maxScroll, behavior: 'instant' as ScrollBehavior });
  };

  return (
    <div
      ref={trackRef}
      dir="ltr"
      aria-hidden="true"
      onPointerDown={handleTrackPointerDown}
      className="no-print fixed right-0 top-0 bottom-0 z-[45] w-[9px] select-none transition-opacity duration-150"
      style={{
        opacity: 0,
        pointerEvents: 'none',
        backgroundColor: 'var(--pharma-scrollbar-track)',
      }}
    >
      <div
        ref={thumbRef}
        onPointerDown={handleThumbPointerDown}
        onPointerMove={handleThumbPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        className="absolute right-[1.5px] top-0 w-[6px] rounded-full touch-none will-change-transform before:content-[''] before:absolute before:-inset-x-[6px] before:inset-y-0"
        style={{
          height: `${MIN_THUMB_HEIGHT_PX}px`,
          backgroundColor: 'var(--pharma-scrollbar-thumb)',
          transform: `translate3d(0, ${EDGE_PADDING_PX}px, 0)`,
        }}
      />
    </div>
  );
};
