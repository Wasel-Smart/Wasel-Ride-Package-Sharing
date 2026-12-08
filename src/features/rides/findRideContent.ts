export const FIND_RIDE_PACKAGE_WEIGHTS = ['<1 kg', '1-3 kg', '3-5 kg', '5-10 kg'] as const;

export type FindRideStaticCopy = {
  activeBookings: (count: number) => string;
  viewMyTrips: string;
  tabRide: string;
  tabPackage: string;
  pageSub: string;
  pageAction: string;
  packageTitle: string;
  packageSent: string;
  packageHint: string;
  packageReset: string;
  packageFlow: Array<{ title: string; desc: string }>;
  notifyMe: string;
  noResultsIcon: string;
  packageIcon: string;
  inventoryErrorTitle: string;
  inventoryErrorDescription: string;
  retryInventory: string;
};

export function getFindRideStaticCopy(ar: boolean): FindRideStaticCopy {
  if (ar) {
    return {
      activeBookings: (count: number) => `الحجوزات النشطة قيد التنفيذ: ${count}`,
      viewMyTrips: 'عرض في رحلاتي',
      tabRide: 'دوّر على رحلة',
      tabPackage: 'ابعث طرد',
      pageSub: 'ابحث عن الرحلات بين المدن واحجز مقعدك عند توفر رحلة.',
      pageAction: 'اعرض رحلة',
      packageTitle: 'خدمة الطرود',
      packageSent: 'انبعث الطلب',
      packageHint: 'عم ندوّر على رحلة موثوقة رايحة ع',
      packageReset: 'ابعث طرد ثاني',
      packageFlow: [
        { title: 'المرسل', desc: 'اختار المسار والوزن وضيف ملاحظات الشحنة.' },
        { title: 'المطابقة', desc: 'منربط الطلب مع رحلة فعلية على نفس المسار.' },
        { title: 'الاستلام', desc: 'بيكمل التسليم على نفس الخط مع متابعة واضحة.' },
      ],
      notifyMe: 'خبّرني لمّا تفضى رحلة',
      noResultsIcon: 'ما في',
      packageIcon: 'طرد',
      inventoryErrorTitle: 'تعذّر تحميل الرحلات',
      inventoryErrorDescription: 'صار في مشكلة مؤقتة أثناء البحث. جرّب مرة ثانية.',
      retryInventory: 'إعادة المحاولة',
    };
  }

  return {
    activeBookings: (count: number) => `${count} active ${count === 1 ? 'booking' : 'bookings'} in progress`,
    viewMyTrips: 'View in My Trips',
    tabRide: 'Find a Ride',
    tabPackage: 'Send Package',
    pageSub: 'Search intercity routes and book when a ride is available.',
    pageAction: 'Offer a Ride',
    packageTitle: 'Package Delivery',
    packageSent: 'Package request sent',
    packageHint: 'We are matching your package to a trusted ride headed to',
    packageReset: 'Send another package',
    packageFlow: [
      { title: 'Sender', desc: 'Choose the route, weight, and note.' },
      { title: 'Matching', desc: 'We pair the request with a real intercity ride.' },
      { title: 'Receiver', desc: 'Delivery closes out on the same corridor.' },
    ],
    notifyMe: 'Notify me when a ride opens',
    noResultsIcon: 'Empty',
    packageIcon: 'Package',
    inventoryErrorTitle: 'Could not load rides',
    inventoryErrorDescription: 'There was a temporary problem searching. Please try again.',
    retryInventory: 'Try again',
  };
}
