export const CATEGORY_DESC_PREVIEW_LIMIT = 2000;
/**
 * Safe per-chunk UTF-8 byte ceiling strictly below Firestore security rule `data.size() <= 650000`
 * (and well under Firestore's 1 MiB document limit), even when text contains Arabic or 4-byte emojis.
 */
export const CATEGORY_DESC_CHUNK_BYTE_LIMIT = 580000;
export const CATEGORY_DESC_CHUNK_CHAR_LIMIT = 300000;
export const MAX_TEXT_CHUNK_COUNT = 40;

const utf8Encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

export function getUtf8ByteLength(text: string): number {
  if (!text) return 0;
  if (utf8Encoder) {
    return utf8Encoder.encode(text).byteLength;
  }
  // Safe fallback for environments without TextEncoder
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code <= 0x7f) {
      bytes += 1;
    } else if (code <= 0x7ff) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i++;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

/**
 * Splits text into lossless chunks guaranteeing every chunk stays <= `maxChunkBytes` UTF-8 bytes
 * without ever cutting a UTF-16 surrogate pair (e.g., emojis) in half.
 */
export function splitTextIntoSyncChunks(
  fullText: string,
  maxChunkBytes = CATEGORY_DESC_CHUNK_BYTE_LIMIT
): string[] {
  if (!fullText) return [];
  const safeLimit = Math.max(16, Math.min(maxChunkBytes, CATEGORY_DESC_CHUNK_BYTE_LIMIT));
  const chunks: string[] = [];
  let current = '';
  let currentBytes = 0;

  let i = 0;
  while (i < fullText.length) {
    const codePoint = fullText.codePointAt(i)!;
    const charLen = codePoint > 0xffff ? 2 : 1;
    const charStr = fullText.slice(i, i + charLen);
    const charBytes =
      codePoint <= 0x7f ? 1 : codePoint <= 0x7ff ? 2 : codePoint <= 0xffff ? 3 : 4;

    if (currentBytes + charBytes > safeLimit && current.length > 0) {
      chunks.push(current);
      current = charStr;
      currentBytes = charBytes;
    } else {
      current += charStr;
      currentBytes += charBytes;
    }
    i += charLen;
  }

  if (current.length > 0) {
    chunks.push(current);
  }

  if (chunks.length > MAX_TEXT_CHUNK_COUNT) {
    throw new Error(
      'حجم وصف التصنيف يتجاوز الحد الأقصى المسموح به للمزامنة السحابية (بحد أقصى 40 جزءاً).'
    );
  }
  return chunks;
}

export function joinTextFromSyncChunks(chunks: string[]): string {
  return chunks.join('');
}

export function getCategoryDescPreview(fullText: string): string {
  if (!fullText) return '';
  return fullText.length <= CATEGORY_DESC_PREVIEW_LIMIT
    ? fullText
    : fullText.slice(0, CATEGORY_DESC_PREVIEW_LIMIT);
}
