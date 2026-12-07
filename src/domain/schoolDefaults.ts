import type { SchoolCapability, SchoolSummary } from '@/api/types';
import { normalizeLocale } from '@/i18n';

export const DEFAULT_SCHOOLS: SchoolSummary[] = [
  {
    id: 'hnit',
    name: {
      'zh-cn': '湖南工学院',
      en: 'Hunan Institute of Technology',
      fr: 'Institut de technologie du Hunan',
      ru: 'Хунаньский технологический институт',
      es: 'Instituto de Tecnología de Hunan',
      ar: 'معهد هونان للتكنولوجيا',
    },
    loginType: 'password',
    requiresCaptcha: false,
    capabilities: [
      'profile',
      'terms',
      'schedule',
      'grades',
      'social_grades',
      'exams',
      'training_plan',
      'teaching_progress',
      'academic_warnings',
      'textbooks',
      'classrooms',
    ],
  },
  {
    id: 'hynu',
    name: {
      'zh-cn': '衡阳师范学院',
      en: 'Hengyang Normal University',
      fr: 'Université normale de Hengyang',
      ru: 'Хэнъянский педагогический университет',
      es: 'Universidad Normal de Hengyang',
      ar: 'جامعة هنغيانغ للمعلمين',
    },
    loginType: 'password',
    requiresCaptcha: false,
    capabilities: [
      'profile',
      'terms',
      'schedule',
      'grades',
      'social_grades',
      'exams',
      'training_plan',
      'teaching_progress',
      'academic_warnings',
      'textbooks',
      'classrooms',
    ],
  },
  {
    id: 'usc',
    name: {
      'zh-cn': '南华大学',
      en: 'University of South China',
      fr: 'Université de Chine du Sud',
      ru: 'Университет Южного Китая',
      es: 'Universidad del Sur de China',
      ar: 'جامعة جنوب الصين',
    },
    loginType: 'password_captcha',
    requiresCaptcha: true,
    weekStartDay: 7,
    capabilities: [
      'profile',
      'terms',
      'schedule',
      'grades',
      'social_grades',
      'exams',
      'training_plan',
      'teaching_progress',
      'academic_warnings',
      'textbooks',
      'classrooms',
    ],
  },
];

export function resolveSchoolName(
  school: SchoolSummary | undefined | null,
  locale: string,
  fallbackId = ''
): string {
  if (!school) return fallbackId;
  const normalized = normalizeLocale(locale);
  const direct = school.name?.[normalized] || school.name?.[locale];
  if (direct) return direct;
  if (normalized !== 'zh-cn') {
    return school.name?.en || school.name?.['zh-cn'] || school.id || fallbackId;
  }
  return school.name?.['zh-cn'] || school.name?.en || school.id || fallbackId;
}

export function schoolHasCapability(
  school: SchoolSummary | undefined | null,
  capability: SchoolCapability
): boolean {
  if (!school || !Array.isArray(school.capabilities)) return true;
  return school.capabilities.includes(capability);
}
