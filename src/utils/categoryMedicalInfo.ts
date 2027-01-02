import type {
  CategoryMedicalInfo,
  CategoryMedicalInfoSection,
  CategoryMedicalInfoSectionKey,
} from '../types/pharmacology';
import { hasRichTextContent } from './richText';

export const CATEGORY_MEDICAL_INFO_SECTION_KEYS: readonly CategoryMedicalInfoSectionKey[] = [
  'symptoms',
  'causes',
  'diagnosis',
  'treatment',
  'investigations',
] as const;

export interface CategoryMedicalInfoMeta {
  key: CategoryMedicalInfoSectionKey;
  labelAr: string;
  labelEn: string;
  placeholder: string;
}

export const CATEGORY_MEDICAL_INFO_SECTIONS: readonly CategoryMedicalInfoMeta[] = [
  {
    key: 'symptoms',
    labelAr: 'الأعراض',
    labelEn: 'Symptoms',
    placeholder: 'أضف الأعراض والعلامات السريرية الموثّقة لهذا المرض (عربي أو إنجليزي، قوائم، جداول، أو صور طبية)...',
  },
  {
    key: 'causes',
    labelAr: 'الأسباب',
    labelEn: 'Causes',
    placeholder: 'أضف الأسباب وعوامل الخطورة الموثّقة لهذا المرض...',
  },
  {
    key: 'diagnosis',
    labelAr: 'التشخيص',
    labelEn: 'Diagnosis',
    placeholder: 'أضف معايير وطرق التشخيص والتشخيص التفريقي الموثّق...',
  },
  {
    key: 'treatment',
    labelAr: 'العلاج',
    labelEn: 'Treatment',
    placeholder: 'أضف الخطط العلاجية المعتمدة والجرعات والتنبيهات مع ذكر المصدر العلمي...',
  },
  {
    key: 'investigations',
    labelAr: 'التحاليل والفحوصات',
    labelEn: 'Investigations & Tests',
    placeholder: 'أضف التحاليل المخبرية والفحوصات التصويرية والتخطيطية المطلوبة...',
  },
] as const;

export function getMedicalInfoSectionMeta(
  key: CategoryMedicalInfoSectionKey
): CategoryMedicalInfoMeta {
  return (
    CATEGORY_MEDICAL_INFO_SECTIONS.find((s) => s.key === key) ||
    CATEGORY_MEDICAL_INFO_SECTIONS[0]
  );
}

export function isCategoryMedicalInfoSectionKey(
  value: unknown
): value is CategoryMedicalInfoSectionKey {
  return (
    typeof value === 'string' &&
    (CATEGORY_MEDICAL_INFO_SECTION_KEYS as readonly string[]).includes(value)
  );
}

export function hasMedicalInfoSectionContent(
  section?: CategoryMedicalInfoSection | null
): boolean {
  if (!section) return false;
  const hasBody = hasRichTextContent(section.content || '');
  const hasRefs = Boolean((section.references || '').trim());
  return hasBody || hasRefs;
}

export function countPopulatedMedicalInfoSections(
  info?: CategoryMedicalInfo | null
): number {
  if (!info || typeof info !== 'object') return 0;
  let count = 0;
  for (const key of CATEGORY_MEDICAL_INFO_SECTION_KEYS) {
    if (hasMedicalInfoSectionContent(info[key])) count++;
  }
  return count;
}

export function sanitizeCategoryMedicalInfo(raw: unknown): CategoryMedicalInfo | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const source = raw as Record<string, unknown>;
  const cleaned: CategoryMedicalInfo = {};
  let hasAny = false;

  for (const key of CATEGORY_MEDICAL_INFO_SECTION_KEYS) {
    const entry = source[key];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const obj = entry as Record<string, unknown>;
    const content = typeof obj.content === 'string' ? obj.content : '';
    const references = typeof obj.references === 'string' ? obj.references.trim() : '';
    const updatedAt = typeof obj.updatedAt === 'string' ? obj.updatedAt.trim() : '';

    if (!hasRichTextContent(content) && !references) continue;

    cleaned[key] = {
      content,
      ...(references ? { references } : {}),
      ...(updatedAt ? { updatedAt } : {}),
    };
    hasAny = true;
  }

  return hasAny ? cleaned : undefined;
}

export function serializeCategoryMedicalInfo(info?: CategoryMedicalInfo | null): string {
  const clean = sanitizeCategoryMedicalInfo(info);
  if (!clean) return '';
  try {
    return JSON.stringify(clean);
  } catch {
    return '';
  }
}

export function parseCategoryMedicalInfo(raw: unknown): CategoryMedicalInfo | undefined {
  if (!raw) return undefined;
  if (typeof raw === 'object') return sanitizeCategoryMedicalInfo(raw);
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = JSON.parse(trimmed);
    return sanitizeCategoryMedicalInfo(parsed);
  } catch {
    return undefined;
  }
}

/**
 * Pure helper to produce the next CategoryMedicalInfo object after updating one section.
 * Never mutates the previous object or touches any other section.
 */
export function applyMedicalInfoSectionUpdate(
  existing: CategoryMedicalInfo | undefined,
  sectionKey: CategoryMedicalInfoSectionKey,
  nextContent: string,
  nextReferences: string,
  nowIso: string
): CategoryMedicalInfo | undefined {
  const cleanExisting = sanitizeCategoryMedicalInfo(existing);
  const next: CategoryMedicalInfo = cleanExisting ? { ...cleanExisting } : {};
  const trimmedRefs = (nextReferences || '').trim();
  const hasContent = hasRichTextContent(nextContent || '');

  if (!hasContent && !trimmedRefs) {
    delete next[sectionKey];
  } else {
    next[sectionKey] = {
      content: hasContent ? nextContent : '',
      ...(trimmedRefs ? { references: trimmedRefs } : {}),
      updatedAt: nowIso,
    };
  }

  return Object.keys(next).length > 0 ? next : undefined;
}

export function formatMedicalInfoUpdatedAt(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return date.toLocaleDateString('ar-EG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return iso.slice(0, 10);
  }
}
