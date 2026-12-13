import React, { useEffect, useState } from 'react';
import { Pill } from 'lucide-react';

interface BlobImageProps {
  blob?: Blob | null;
  previewUrl?: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
}

export const BlobImage: React.FC<BlobImageProps> = ({
  blob,
  previewUrl,
  alt,
  className = 'w-full h-full object-cover',
  fallbackLabel,
}) => {
  const [url, setUrl] = useState<string | null>(previewUrl || null);
  const [failed, setFailed] = useState(false);
  const [triedDataUrlFallback, setTriedDataUrlFallback] = useState(false);

  useEffect(() => {
    setTriedDataUrlFallback(false);
    if (previewUrl) {
      setUrl(previewUrl);
      setFailed(false);
      return;
    }
    if (!blob) {
      setUrl(null);
      setFailed(false);
      return;
    }
    const objectUrl = URL.createObjectURL(blob);
    setUrl(objectUrl);
    setFailed(false);
    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [blob, previewUrl]);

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
        }
      };
      reader.onerror = () => setFailed(true);
      reader.readAsDataURL(blob);
      return;
    }
    setFailed(true);
  };

  if (!url || failed) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-slate-100 dark:bg-slate-800/70 text-slate-400 dark:text-slate-500 p-3 select-none">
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
      referrerPolicy="no-referrer"
      className={className}
      onError={handleImgError}
    />
  );
};
