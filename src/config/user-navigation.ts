export interface CoreNavItem {
  id: 'find' | 'packages' | 'bus';
  label: string;
  labelAr: string;
  path: string;
  description: string;
  descriptionAr: string;
  accent: 'cyan' | 'gold';
}

export const CORE_NAV_ITEMS: CoreNavItem[] = [
  {
    id: 'find',
    label: 'Rides',
    labelAr: 'المشاوير',
    path: '/find-ride',
    description: 'Find a shared ride or offer available seats',
    descriptionAr: 'ابحث عن مشوار مشترك أو اعرض المقاعد المتاحة',
    accent: 'cyan',
  },
  {
    id: 'packages',
    label: 'Packages',
    labelAr: 'الطرود',
    path: '/packages',
    description: 'Send, carry, or track a package',
    descriptionAr: 'أرسل طرداً أو انقله أو تتبّع مساره',
    accent: 'gold',
  },
  {
    id: 'bus',
    label: 'Buses',
    labelAr: 'الحافلات',
    path: '/bus',
    description: 'Find and book scheduled bus journeys',
    descriptionAr: 'ابحث عن رحلات الحافلات المجدولة واحجزها',
    accent: 'cyan',
  },
];
