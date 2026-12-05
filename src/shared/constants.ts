export type Lang = 'ru' | 'ky';

export interface CategoryDef {
  id: string;
  ru: string;
  ky: string;
  icon: string;
  sort_order?: number;
  is_active?: number;
}

export interface RegionDef {
  id: string;
  ru: string;
  ky: string;
}

export type TariffTargetType =
  | 'listing_free'
  | 'listing_publish'
  | 'listing_highlight'
  | 'listing_top'
  | 'listing_vip'
  | 'listing_home_slot'
  | 'ad_banner'
  | 'shop_pro';

export interface TariffDef {
  id: string;
  targetType: TariffTargetType;
  days: number;
  priceKgs: number;
  ruTitle: string;
  kyTitle: string;
  ruDesc: string;
  kyDesc: string;
  isActive?: number;
  sortOrder?: number;
}

export const CATEGORIES: CategoryDef[] = [
  { id: 'cars', ru: 'Авто и транспорт', ky: 'Автоунаа жана транспорт', icon: 'Car' },
  { id: 'real_estate', ru: 'Недвижимость', ky: 'Кыймылсыз мүлк', icon: 'Building2' },
  { id: 'services', ru: 'Услуги и бизнес', ky: 'Кызматтар жана бизнес', icon: 'Wrench' },
  { id: 'electronics', ru: 'Электроника и IT', ky: 'Электроника жана IT', icon: 'Smartphone' },
  { id: 'jobs', ru: 'Вакансии и работа', ky: 'Жумуш жана вакансиялар', icon: 'Briefcase' },
  { id: 'livestock', ru: 'Скот и фермерство', ky: 'Мал-жандыктар', icon: 'PawPrint' },
  { id: 'construction', ru: 'Строительство и ремонт', ky: 'Курулуш жана оңдоо', icon: 'HardHat' },
  { id: 'furniture', ru: 'Мебель и интерьер', ky: 'Эмерек жана интерьер', icon: 'Armchair' },
  { id: 'clothing', ru: 'Мода и одежда', ky: 'Мода жана кийим-кече', icon: 'Shirt' },
  { id: 'agriculture', ru: 'Сельское хозяйство', ky: 'Айыл чарбасы', icon: 'Wheat' },
  { id: 'kids', ru: 'Детский мир', ky: 'Балдар дүйнөсү', icon: 'Baby' },
  { id: 'food', ru: 'Продукты и бренды', ky: 'Азык-түлүк жана бренддер', icon: 'ShoppingBasket' },
];

export const REGIONS: RegionDef[] = [
  { id: 'bishkek', ru: 'г. Бишкек', ky: 'Бишкек ш.' },
  { id: 'osh_city', ru: 'г. Ош', ky: 'Ош ш.' },
  { id: 'chui', ru: 'Чуйская область', ky: 'Чүй облусу' },
  { id: 'issyk_kul', ru: 'Иссык-Кульская область', ky: 'Ысык-Көл облусу' },
  { id: 'osh', ru: 'Ошская область', ky: 'Ош облусу' },
  { id: 'jalal_abad', ru: 'Джалал-Абадская область', ky: 'Жалал-Абад облусу' },
  { id: 'batken', ru: 'Баткенская область', ky: 'Баткен облусу' },
  { id: 'naryn', ru: 'Нарынская область', ky: 'Нарын облусу' },
  { id: 'talas', ru: 'Таласская область', ky: 'Талас облусу' },
];

export const TARIFFS: TariffDef[] = [
  {
    id: 'free',
    targetType: 'listing_free',
    days: 14,
    priceKgs: 0,
    ruTitle: 'Бесплатная публикация · 14 дней',
    kyTitle: 'Акысыз жарыялоо · 14 күн',
    ruDesc: 'Стандартное размещение личной рекламы в общем каталоге DRUZHBA на 14 дней.',
    kyDesc: 'DRUZHBA жалпы каталогуна жеке жарнаманы 14 күнгө акысыз жайгаштыруу.',
    isActive: 1,
    sortOrder: 1,
  },
  {
    id: 'post_30',
    targetType: 'listing_publish',
    days: 30,
    priceKgs: 150,
    ruTitle: 'Размещение рекламы · 30 дней',
    kyTitle: 'Жарнама жайгаштыруу · 30 күн',
    ruDesc: 'Полный месяц показа рекламного объявления в каталоге и поиске DRUZHBA.',
    kyDesc: 'DRUZHBA каталогунда жана издөөсүндө 30 күн бою толук көрсөтүү.',
    isActive: 1,
    sortOrder: 2,
  },
  {
    id: 'highlight_7',
    targetType: 'listing_highlight',
    days: 7,
    priceKgs: 190,
    ruTitle: 'Выделение карточки · 7 дней',
    kyTitle: 'Карточканы бөлүп көрсөтүү · 7 күн',
    ruDesc: 'Яркое премиальное золотое оформление карточки, заметное среди конкурентов.',
    kyDesc: 'Атаандаштардын арасынан өзгөчөлөнүп турган алтын түстүү премиум алкак.',
    isActive: 1,
    sortOrder: 3,
  },
  {
    id: 'top_7',
    targetType: 'listing_top',
    days: 7,
    priceKgs: 290,
    ruTitle: 'Платное поднятие вверх · 7 дней',
    kyTitle: 'Жогору көтөрүү · 7 күн',
    ruDesc: 'Моментальный подъём объявления в верхнюю часть ленты и приоритет в выдаче.',
    kyDesc: 'Жарыяны тизменин эң жогору жагына чыгаруу жана издөөдө артыкчылык берүү.',
    isActive: 1,
    sortOrder: 4,
  },
  {
    id: 'vip_7',
    targetType: 'listing_vip',
    days: 7,
    priceKgs: 450,
    ruTitle: 'VIP-реклама · 7 дней',
    kyTitle: 'VIP-жарнама · 7 күн',
    ruDesc: 'Закрепление в элитном VIP-блоке, золотой статус и максимальный охват аудитории.',
    kyDesc: 'Элиталык VIP-блокто бекитүү, алтын макам жана максималдуу аудитория камтуусу.',
    isActive: 1,
    sortOrder: 5,
  },
  {
    id: 'vip_30',
    targetType: 'listing_vip',
    days: 30,
    priceKgs: 1400,
    ruTitle: 'VIP-реклама Максимум · 30 дней',
    kyTitle: 'VIP-жарнама Максимум · 30 күн',
    ruDesc: 'Месяц непрерывного VIP-размещения по всему Кыргызстану.',
    kyDesc: 'Бүткүл Кыргызстан боюнча бир ай бою үзгүлтүксүз VIP-жайгаштыруу.',
    isActive: 1,
    sortOrder: 6,
  },
  {
    id: 'home_slot_14',
    targetType: 'listing_home_slot',
    days: 14,
    priceKgs: 2500,
    ruTitle: 'Платное место на главной странице · 14 дней',
    kyTitle: 'Башкы беттеги акылуу орун · 14 күн',
    ruDesc: 'Размещение в витрине «Рекомендуемые предложения» на главной странице DRUZHBA.',
    kyDesc: 'DRUZHBA башкы бетиндеги «Сунушталган жарнамалар» витринасында жайгаштыруу.',
    isActive: 1,
    sortOrder: 7,
  },
  {
    id: 'banner_30',
    targetType: 'ad_banner',
    days: 30,
    priceKgs: 4500,
    ruTitle: 'Рекламный баннер · 30 дней',
    kyTitle: 'Жарнама баннери · 30 күн',
    ruDesc: 'Большой брендированный баннер компании на главной странице и в категориях.',
    kyDesc: 'Башкы бетте жана категорияларда компаниянын чоң фирмалык баннери.',
    isActive: 1,
    sortOrder: 8,
  },
  {
    id: 'business_pro_30',
    targetType: 'shop_pro',
    days: 30,
    priceKgs: 3200,
    ruTitle: 'Бизнес-тариф PRO · 30 дней',
    kyTitle: 'Бизнес-тариф PRO · 30 күн',
    ruDesc: 'Верификация страницы бизнеса, выход в «Популярные рекламодатели и компании» и приоритет.',
    kyDesc: 'Бизнес баракчасын тастыктоо, «Популярдуу жарнамачылар» блогуна чыгуу жана артыкчылык.',
    isActive: 1,
    sortOrder: 9,
  },
];

export function getCategoryLabel(id: string, lang: Lang, customCategories?: CategoryDef[]): string {
  const list = customCategories && customCategories.length > 0 ? customCategories : CATEGORIES;
  const found = list.find((c) => c.id === id);
  return found ? found[lang] : id;
}

export function getRegionLabel(id: string, lang: Lang): string {
  const found = REGIONS.find((r) => r.id === id);
  return found ? found[lang] : id;
}
