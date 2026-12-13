import React from 'react';
import {
  Activity,
  Baby,
  Bone,
  Brain,
  Droplets,
  Eye,
  FlaskConical,
  FolderTree,
  HeartPulse,
  Pill,
  ShieldPlus,
  Stethoscope,
  Syringe,
  Thermometer,
} from 'lucide-react';

export type CategoryIconId =
  | 'folder'
  | 'pill'
  | 'heart'
  | 'brain'
  | 'stethoscope'
  | 'syringe'
  | 'activity'
  | 'eye'
  | 'thermometer'
  | 'shield'
  | 'droplets'
  | 'flask'
  | 'bone'
  | 'baby';

export const CATEGORY_ICON_OPTIONS: Array<{
  id: CategoryIconId;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'folder', label: 'عام', Icon: FolderTree },
  { id: 'pill', label: 'أدوية وأقراص', Icon: Pill },
  { id: 'heart', label: 'القلب والأوعية', Icon: HeartPulse },
  { id: 'brain', label: 'الأعصاب', Icon: Brain },
  { id: 'stethoscope', label: 'الباطنية والتنفسي', Icon: Stethoscope },
  { id: 'syringe', label: 'حقن ومضادات', Icon: Syringe },
  { id: 'activity', label: 'الطوارئ والعناية', Icon: Activity },
  { id: 'eye', label: 'العيون', Icon: Eye },
  { id: 'thermometer', label: 'الحمى والعدوى', Icon: Thermometer },
  { id: 'shield', label: 'المناعة والوقاية', Icon: ShieldPlus },
  { id: 'droplets', label: 'السوائل والقطرات', Icon: Droplets },
  { id: 'flask', label: 'التركيبات والمختبر', Icon: FlaskConical },
  { id: 'bone', label: 'العظام والمفاصل', Icon: Bone },
  { id: 'baby', label: 'الأطفال', Icon: Baby },
];

export const CategoryIcon: React.FC<{
  name?: string;
  className?: string;
}> = ({ name, className = 'w-5 h-5' }) => {
  const found = CATEGORY_ICON_OPTIONS.find((item) => item.id === name);
  const IconComp = found ? found.Icon : FolderTree;
  return <IconComp className={className} />;
};
