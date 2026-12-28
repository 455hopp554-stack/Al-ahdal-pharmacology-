import React, { useEffect, useRef, useState } from 'react';
import { Pill } from 'lucide-react';
import {
  acquireBlobObjectUrl,
  observeLazyElement,
  releaseBlobObjectUrl,
} from '../utils/blobUrlCache';
import { getOrCreateThumbnailBlob } from '../utils/thumbnailCache';

interface BlobImageProps {
  blob?: Blob | null;
  previewUrl?: string;
  /** Optional stable image ID enabling cached display thumbnails without touching the original Blob. */
  thumbnailKey?: string;
  /** Optional maximum pixel side for display thumbnail (cards/lists ONLY — never zoom/lightbox). */
  maxThumbSize?: number;
  alt: string;
  className?: string;
  fallbackLabel?: string;
  lazy?: boolean;
  hideFallback?: boolean;
  onImageError?: () => void;
}

const BlobImageInner: React.FC<BlobImageProps> = ({
  blob,
  previewUrl,
  thumbnailKey,
  maxThumbSize,
  alt,
  className = 'w-full h-full object-cover',
  fallbackLabel,
  lazy = false,
  hideFallback = false,
  onImageError,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [inView, setInView] = useState(!lazy);
  const [url, setUrl] = useState<string | null>(previewUrl || null);
  const [failed, setFailed] = useState(false);
  const [triedDataUrlFallback, setTriedDataUrlFallback] = useState(false);
  const onImageErrorRef = useRef(onImageError);
  onImageErrorRef.current = onImageError;

  useEffect(() => {
    if (!lazy || inView) return;
    const node = containerRef.current;
    if (!node) {
      setInView(true);
      return;
    }
    return observeLazyElement(node, () => {
      setInView(true);
    });
  }, [lazy, inView]);

  useEffect(() => {
    setTriedDataUrlFallback(false);
    if (previewUrl) {
      setUrl(previewUrl);
      setFailed(false);
      return;
    }
    if (!blob || !inView) {
      setUrl(null);
      setFailed(false);
      return;
    }

    let cancelled = false;
    let acquiredBlob: Blob | null = null;

    const mountBlob = (targetBlob: Blob) => {
      if (cancelled) return;
      acquiredBlob = targetBlob;
      const objectUrl = acquireBlobObjectUrl(targetBlob);
      setUrl(objectUrl);
      setFailed(false);
    };

    if (thumbnailKey && maxThumbSize && maxThumbSize > 0) {
      void getOrCreateThumbnailBlob(thumbnailKey, blob, maxThumbSize)
        .then((thumb) => {
          mountBlob(thumb);
        })
        .catch(() => {
          mountBlob(blob);
        });
    } else {
      mountBlob(blob);
    }

    return () => {
      cancelled = true;
      if (acquiredBlob) {
        releaseBlobObjectUrl(acquiredBlob);
        acquiredBlob = null;
      }
    };
  }, [blob, previewUrl, thumbnailKey, maxThumbSize, inView]);

  const handleImgError = () => {
    if (blob && !triedDataUrlFallback && typeof FileReader !== 'undefined') {
      setTriedDataUrlFallback(true);
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string' && reader.result.startsWith('data:image/')) {
          setUrl(reader.result);
          setFailed(false);
        } else {
          setFailed(true);
          onImageErrorRef.current?.();
        }
      };
      reader.onerror = () => {
        setFailed(true);
        onImageErrorRef.current?.();
      };
      reader.readAsDataURL(blob);
      return;
    }
    setFailed(true);
    onImageErrorRef.current?.();
  };

  if (lazy && !inView && blob) {
    return (
      <div
        ref={containerRef}
        className="w-full h-full"
        aria-hidden="true"
      />
    );
  }

  if (!url || failed) {
    if (hideFallback) {
      return null;
    }
    return (
      <div
        ref={containerRef}
        className="w-full h-full flex flex-col items-center justify-center bg-slate-100 dark:bg-slate-800/70 text-slate-400 dark:text-slate-500 p-3 select-none"
      >
        <Pill className="w-7 h-7 stroke-[1.5] text-sky-600/50 dark:text-sky-400/50" />
        {fallbackLabel && (
          <span className="mt-1.5 text-[11px] font-medium text-center line-clamp-1 text-slate-500 dark:text-slate-400">
            {fallbackLabel}
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      src={url}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      className={className}
      onError={handleImgError}
    />
  );
};

export const BlobImage = React.memo(BlobImageInner);
