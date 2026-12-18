export interface CoreNavItem {
  id: string;
  label: string;
  labelAr: string;
  path: string;
  description: string;
  descriptionAr: string;
  accent: 'cyan' | 'gold';
}

// Keep primary navigation focused on the three services plus the user's trip activity.
// Offering a ride is a contextual action inside Rides, not a separate top-level destination.
export const CORE_NAV_ITEMS: CoreNavItem[] = [
  { id: 'find', label: 'Rides', labelAr: 'المشاوير', path: '/find-ride', description: 'Find a shared ride or offer available seats', descriptionAr: 'ابحث عن مشوار مشترك أو اعرض المقاعد المتاحة', accent: 'cyan' },
  { id: 'packages', label: 'Packages', labelAr: 'الطرود', path: '/packages', description: 'Send, carry, or track a package', descriptionAr: 'أرسل طرداً أو انقله أو تتبّع مساره', accent: 'gold' },
  { id: 'bus', label: 'Buses', labelAr: 'الحافلات', path: '/bus', description: 'Find and book scheduled bus journeys', descriptionAr: 'ابحث عن رحلات الحافلات المجدولة واحجزها', accent: 'cyan' },
  { id: 'trips', label: 'My Trips', labelAr: 'رحلاتي', path: '/my-trips', description: 'View your bookings and trip activity', descriptionAr: 'تابع حجوزاتك ونشاط رحلاتك', accent: 'gold' },