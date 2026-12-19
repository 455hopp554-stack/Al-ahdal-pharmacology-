export const CATEGORY_DESC_PREVIEW_LIMIT = 2000;
export const CATEGORY_DESC_CHUNK_CHAR_LIMIT = 300000;
export const MAX_TEXT_CHUNK_COUNT = 40;

export function splitTextIntoSyncChunks(
  fullText: string,
  chunkCharLimit = CATEGORY_DESC_CHUNK_CHAR_LIMIT
): string[] {
  if (!fullText) return [];
  const chunks: string[] = [];
  for (let i = 0; i < fullText.length; i += chunkCharLimit) {
    chunks.push(fullText.slice(i, i + chunkCharLimit));
  }
  if (chunks.length > MAX_TEXT_CHUNK_COUNT) {
    throw new Error('حجم وصف التصنيف يتجاوز الحد الأقصى المسموح به للمزامنة السحابية.');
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
