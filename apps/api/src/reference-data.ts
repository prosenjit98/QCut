/**
 * Pilot reference data (Kolkata): city, zones, areas, service templates and feedback tags. Used by the dev demo seed
 * (prisma/seed.ts, which also adds demo accounts) and by the production-safe bootstrap (src/cli/bootstrap.ts, which
 * only inserts what is missing). Admins can edit all of it later in the admin web (Reference data, Zones).
 */
import type { SalonType } from '@qcut/shared';

export const KOLKATA = { name: 'Kolkata', nameBn: 'কলকাতা', centerLat: 22.5726, centerLng: 88.3639, radiusKm: 30 };

export const ZONES = [
  { code: 'SOUTH_KOLKATA', name: 'South Kolkata', enabled: true },
  { code: 'SALT_LAKE_NEW_TOWN', name: 'Salt Lake / New Town', enabled: true },
  { code: 'SHYAMBAZAR_HATIBAGAN', name: 'Shyambazar / Hatibagan', enabled: true },
  { code: 'HOWRAH', name: 'Howrah (not live yet)', enabled: false },
];

export const AREAS: { key: string; zone: string; name: string; nameBn: string; pinCode: string; lat: number; lng: number }[] = [
  { key: 'gariahat', zone: 'SOUTH_KOLKATA', name: 'Gariahat', nameBn: 'গড়িয়াহাট', pinCode: '700019', lat: 22.5186, lng: 88.3657 },
  { key: 'jadavpur', zone: 'SOUTH_KOLKATA', name: 'Jadavpur', nameBn: 'যাদবপুর', pinCode: '700032', lat: 22.4993, lng: 88.3714 },
  { key: 'tollygunge', zone: 'SOUTH_KOLKATA', name: 'Tollygunge', nameBn: 'টালিগঞ্জ', pinCode: '700033', lat: 22.4981, lng: 88.3461 },
  { key: 'kalighat', zone: 'SOUTH_KOLKATA', name: 'Kalighat', nameBn: 'কালীঘাট', pinCode: '700026', lat: 22.5205, lng: 88.3463 },
  { key: 'behala', zone: 'SOUTH_KOLKATA', name: 'Behala', nameBn: 'বেহালা', pinCode: '700034', lat: 22.4986, lng: 88.3103 },
  { key: 'saltlake5', zone: 'SALT_LAKE_NEW_TOWN', name: 'Salt Lake Sector V', nameBn: 'সল্টলেক সেক্টর ৫', pinCode: '700091', lat: 22.5765, lng: 88.4317 },
  { key: 'saltlake1', zone: 'SALT_LAKE_NEW_TOWN', name: 'Salt Lake Sector I', nameBn: 'সল্টলেক সেক্টর ১', pinCode: '700064', lat: 22.5867, lng: 88.4075 },
  { key: 'newtown', zone: 'SALT_LAKE_NEW_TOWN', name: 'New Town Action Area I', nameBn: 'নিউ টাউন', pinCode: '700156', lat: 22.5806, lng: 88.4641 },
  { key: 'baguiati', zone: 'SALT_LAKE_NEW_TOWN', name: 'Baguiati', nameBn: 'বাগুইআটি', pinCode: '700059', lat: 22.6146, lng: 88.4283 },
  { key: 'shyambazar', zone: 'SHYAMBAZAR_HATIBAGAN', name: 'Shyambazar', nameBn: 'শ্যামবাজার', pinCode: '700004', lat: 22.6011, lng: 88.3727 },
  { key: 'hatibagan', zone: 'SHYAMBAZAR_HATIBAGAN', name: 'Hatibagan', nameBn: 'হাতিবাগান', pinCode: '700004', lat: 22.5955, lng: 88.3712 },
  { key: 'baghbazar', zone: 'SHYAMBAZAR_HATIBAGAN', name: 'Baghbazar', nameBn: 'বাগবাজার', pinCode: '700003', lat: 22.6043, lng: 88.3665 },
  { key: 'shobhabazar', zone: 'SHYAMBAZAR_HATIBAGAN', name: 'Shobhabazar', nameBn: 'শোভাবাজার', pinCode: '700005', lat: 22.5963, lng: 88.3641 },
  { key: 'howrah', zone: 'HOWRAH', name: 'Howrah Maidan', nameBn: 'হাওড়া ময়দান', pinCode: '711101', lat: 22.5852, lng: 88.3274 },
];

export const TEMPLATES: Record<SalonType, { code: string; name: string; nameBn: string; nameHi: string; durationMin: number; queueable?: boolean }[]> = {
  MALE: [
    { code: 'haircut', name: 'Haircut', nameBn: 'চুল কাটা', nameHi: 'बाल कटवाना', durationMin: 20 },
    { code: 'shave', name: 'Shave', nameBn: 'দাড়ি কামানো', nameHi: 'शेव', durationMin: 15 },
    { code: 'haircut_shave', name: 'Haircut + shave', nameBn: 'চুল কাটা + দাড়ি', nameHi: 'बाल + शेव', durationMin: 35 },
    { code: 'kids_haircut', name: 'Kids haircut', nameBn: 'বাচ্চাদের চুল কাটা', nameHi: 'बच्चों के बाल', durationMin: 15 },
    { code: 'beard_trim', name: 'Beard trim', nameBn: 'দাড়ি ছাঁটা', nameHi: 'दाढ़ी ट्रिम', durationMin: 10 },
    { code: 'hair_colour', name: 'Hair colour', nameBn: 'চুলে রং', nameHi: 'हेयर कलर', durationMin: 45, queueable: false },
  ],
  FEMALE: [
    { code: 'threading', name: 'Threading', nameBn: 'থ্রেডিং', nameHi: 'थ्रेडिंग', durationMin: 10 },
    { code: 'haircut', name: 'Haircut', nameBn: 'চুল কাটা', nameHi: 'बाल कटवाना', durationMin: 35 },
    { code: 'waxing', name: 'Waxing', nameBn: 'ওয়াক্সিং', nameHi: 'वैक्सिंग', durationMin: 25 },
    { code: 'cleanup', name: 'Clean-up', nameBn: 'ক্লিন-আপ', nameHi: 'क्लीन-अप', durationMin: 30 },
    { code: 'facial', name: 'Facial', nameBn: 'ফেসিয়াল', nameHi: 'फेशियल', durationMin: 50 },
    { code: 'mehendi', name: 'Mehendi', nameBn: 'মেহেন্দি', nameHi: 'मेहंदी', durationMin: 30 },
    { code: 'bridal_makeup', name: 'Bridal make-up', nameBn: 'ব্রাইডাল মেক-আপ', nameHi: 'ब्राइडल मेकअप', durationMin: 120, queueable: false },
  ],
  UNISEX: [
    { code: 'haircut', name: 'Haircut', nameBn: 'চুল কাটা', nameHi: 'बाल कटवाना', durationMin: 25 },
    { code: 'beard_trim', name: 'Beard trim', nameBn: 'দাড়ি ছাঁটা', nameHi: 'दाढ़ी ट्रिम', durationMin: 10 },
    { code: 'threading', name: 'Threading', nameBn: 'থ্রেডিং', nameHi: 'थ्रेडिंग', durationMin: 10 },
    { code: 'hair_spa', name: 'Hair spa', nameBn: 'হেয়ার স্পা', nameHi: 'हेयर स्पा', durationMin: 45 },
  ],
};

export const TAGS: { code: string; salonType: SalonType | null; label: string; labelBn: string; labelHi: string }[] = [
  { code: 'on_time', salonType: null, label: 'Called on time', labelBn: 'সময়মতো ডাক', labelHi: 'समय पर बुलाया' },
  { code: 'friendly', salonType: null, label: 'Friendly', labelBn: 'বন্ধুত্বপূর্ণ', labelHi: 'दोस्ताना' },
  { code: 'clean', salonType: null, label: 'Clean', labelBn: 'পরিষ্কার', labelHi: 'साफ़-सुथरा' },
  { code: 'value', salonType: null, label: 'Good value', labelBn: 'দাম ঠিক', labelHi: 'पैसा वसूल' },
  { code: 'long_wait', salonType: null, label: 'Long wait', labelBn: 'অনেক অপেক্ষা', labelHi: 'लंबा इंतज़ार' },
  { code: 'rushed', salonType: null, label: 'Felt rushed', labelBn: 'তাড়াহুড়ো', labelHi: 'जल्दबाज़ी' },
  { code: 'great_cut', salonType: 'MALE', label: 'Great cut', labelBn: 'দারুণ কাট', labelHi: 'बढ़िया कट' },
  { code: 'gentle_threading', salonType: 'FEMALE', label: 'Gentle threading', labelBn: 'আরামদায়ক থ্রেডিং', labelHi: 'आराम से थ्रेडिंग' },
  { code: 'great_style', salonType: 'UNISEX', label: 'Great style', labelBn: 'দারুণ স্টাইল', labelHi: 'बढ़िया स्टाइल' },
];
