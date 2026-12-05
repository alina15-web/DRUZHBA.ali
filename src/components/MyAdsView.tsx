import React, { useEffect, useState } from 'react';
import {
  Plus,
  Eye,
  MousePointerClick,
  Crown,
  QrCode,
  Pencil,
  Trash2,
  Megaphone,
  Upload,
  Instagram,
  Globe,
  AlertTriangle,
} from 'lucide-react';
import { REGIONS, type CategoryDef, type Lang, getCategoryLabel, getRegionLabel } from '../shared/constants';
import type { AdBanner, Listing, User } from '../types';
import { apiRequest, formatDateShort, formatPrice, uploadImages } from '../lib/api';
import { t } from '../i18n/translations';

interface MyAdsViewProps {
  lang: Lang;
  user: User;
  categories: CategoryDef[];
  refreshKey: number;
  onCreateListing: () => void;
  onOpenListing: (id: number) => void;
  onEditListing: (listing: Listing) => void;
  onDeleteListing: (id: number) => Promise<void>;
  onPromoteListing: (listing: Listing) => void;
  onPromoteAd: (ad: AdBanner) => void;
  onOpenQrPay: (targetType: 'listing' | 'ad_banner', targetId: number, planId?: string) => void;
}

function getStatusText(status: Listing['status']): { label: string; cls: string } {
  switch (status) {
    case 'active':
      return { label: 'Активна', cls: 'text-emerald-700' };
    case 'pending_payment':
      return { label: 'Ожидает оплаты', cls: 'text-amber-700' };
    case 'disabled':
      return { label: 'Отключена модератором', cls: 'text-red-700' };
    case 'moderation':
      return { label: 'На проверке', cls: 'text-amber-700' };
    default:
      return { label: 'В архиве', cls: 'text-slate-500' };
  }
}

export const MyAdsView: React.FC<MyAdsViewProps> = ({
  lang,
  user,
  categories,
  refreshKey,
  onCreateListing,
  onOpenListing,
  onEditListing,
  onDeleteListing,
  onPromoteListing,
  onPromoteAd,
  onOpenQrPay,
}) => {
  const [subTab, setSubTab] = useState<'listings' | 'banners'>('listings');
  const [myListings, setMyListings] = useState<Listing[]>([]);
  const [myBanners, setMyBanners] = useState<AdBanner[]>([]);
  const [loading, setLoading] = useState(true);

  // Banner creation form
  const [companyName, setCompanyName] = useState(user.name);
  const [adTitle, setAdTitle] = useState('');
  const [adSubtitle, setAdSubtitle] = useState('');
  const [adImage, setAdImage] = useState('');
  const [adTarget, setAdTarget] = useState('https://');
  const [adPlacement, setAdPlacement] = useState('catalog_ribbon');
  const [adRegion, setAdRegion] = useState('all');
  const [bannerError, setBannerError] = useState('');
  const [uploadingBanner, setUploadingBanner] = useState(false);

  async function loadMyAds() {
    setLoading(true);
    try {
      const [lRes, bRes] = await Promise.all([
        apiRequest<{ listings: Listing[] }>('/api/v1/listings?mine=1'),
        apiRequest<{ ads: AdBanner[] }>('/api/v1/ads/mine'),
      ]);
      setMyListings(lRes.listings);
      setMyBanners(bRes.ads);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadMyAds().catch(() => {});
  }, [user.id, refreshKey]);

  async function handleBannerUpload(e: React.ChangeEvent<HTMLInputElement>) {
    if (!e.target.files?.length) return;
    setUploadingBanner(true);
    try {
      const urls = await uploadImages(e.target.files);
      if (urls[0]) setAdImage(urls[0]);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Ошибка загрузки баннера');
    } finally {
      setUploadingBanner(false);
    }
  }

  async function handleCreateBanner(e: React.FormEvent) {
    e.preventDefault();
    setBannerError('');
    try {
      const res = await apiRequest<{ ad: AdBanner }>('/api/v1/ads', {
        method: 'POST',
        body: JSON.stringify({
          company_name: companyName,
          title: adTitle,
          subtitle: adSubtitle,
          image_url: adImage,
          target_url: adTarget.trim() === 'https://' ? '#catalog' : adTarget,
          placement: adPlacement,
          region: adRegion,
        }),
      });
      setAdTitle('');
      setAdSubtitle('');
      setAdImage('');
      await loadMyAds();
      onPromoteAd(res.ad);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Ошибка создания баннера');
    }
  }

  async function handleDeleteBanner(id: number) {
    await apiRequest(`/api/v1/ads/${id}`, { method: 'DELETE' });
    await loadMyAds();
  }

  const activeCount = myListings.filter((l) => l.status === 'active').length;
  const totalViews = myListings.reduce((sum, l) => sum + Number(l.views || 0), 0);
  const totalClicks =
    myListings.reduce((sum, l) => sum + Number(l.clicks || 0), 0) +
    myBanners.reduce((sum, b) => sum + Number(b.clicks || 0), 0);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="rounded-2xl navy-gradient text-white p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl sm:text-3xl font-bold">{t(lang, 'myAdsTitle')}</h1>
          <p className="text-sm text-slate-300 max-w-2xl">{t(lang, 'myAdsSubtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onCreateListing}
            className="px-5 py-2.5 rounded-xl gold-gradient text-[#0B1426] font-bold text-xs sm:text-sm inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>{t(lang, 'publishTitle')}</span>
          </button>
        </div>
      </div>

      {/* Advertiser KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs text-slate-500">Всего рекламных объявлений</p>
          <p className="font-mono text-2xl font-bold text-[#0B1426] tabular-nums mt-1">{myListings.length}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs text-slate-500">Активно сейчас</p>
          <p className="font-mono text-2xl font-bold text-emerald-700 tabular-nums mt-1">{activeCount}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs text-slate-500 flex items-center gap-1">
            <Eye className="w-3.5 h-3.5 text-[#B58E22]" />
            <span>Просмотры</span>
          </p>
          <p className="font-mono text-2xl font-bold text-[#0B1426] tabular-nums mt-1">{totalViews}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs text-slate-500 flex items-center gap-1">
            <MousePointerClick className="w-3.5 h-3.5 text-[#B58E22]" />
            <span>Переходы и контакты</span>
          </p>
          <p className="font-mono text-2xl font-bold text-[#0B1426] tabular-nums mt-1">{totalClicks}</p>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setSubTab('listings')}
          className={`px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap ${
            subTab === 'listings' ? 'bg-[#0B1426] text-white' : 'bg-white border border-slate-200 text-slate-700'
          }`}
        >
          {t(lang, 'myListings')} ({myListings.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('banners')}
          className={`px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap ${
            subTab === 'banners' ? 'bg-[#0B1426] text-white' : 'bg-white border border-slate-200 text-slate-700'
          }`}
        >
          {t(lang, 'myBanners')} ({myBanners.length})
        </button>
      </div>

      {subTab === 'listings' && (
        <div className="space-y-4">
          {loading ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
              Загрузка вашей рекламы...
            </div>
          ) : myListings.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-3">
              <p className="text-slate-600 text-sm">
                У вас пока нет личной рекламы. Создайте объявление с фото, текстом, контактами и ссылкой на Instagram или сайт.
              </p>
              <button
                type="button"
                onClick={onCreateListing}
                className="px-5 py-2.5 rounded-xl gold-gradient text-[#0B1426] font-bold text-sm"
              >
                {t(lang, 'publishTitle')}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {myListings.map((item) => {
                const st = getStatusText(item.status);
                return (
                  <div
                    key={item.id}
                    className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="flex gap-4">
                      <div className="w-24 h-24 rounded-xl bg-slate-100 overflow-hidden shrink-0">
                        {item.images?.[0] ? (
                          <img
                            src={item.images[0]}
                            alt={item.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-xs text-slate-400">
                            Без фото
                          </div>
                        )}
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className={`font-bold ${st.cls}`}>{st.label}</span>
                          {item.expires_at && (
                            <span className="text-slate-400">до {formatDateShort(item.expires_at)}</span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenListing(item.id)}
                          className="text-left font-bold text-base text-[#0B1426] hover:underline line-clamp-1"
                        >
                          {item.title}
                        </button>
                        <p className="font-mono text-sm font-bold text-[#9A7411] tabular-nums">
                          {formatPrice(item.price, item.currency, t(lang, 'negotiable'))}
                        </p>
                        <p className="text-xs text-slate-500">
                          {getCategoryLabel(item.category, lang, categories)} · {getRegionLabel(item.region, lang)}
                        </p>
                        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 pt-1 tabular-nums">
                          <span className="inline-flex items-center gap-1">
                            <Eye className="w-3.5 h-3.5 text-[#B58E22]" />
                            {item.views} {t(lang, 'viewsLabel')}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <MousePointerClick className="w-3.5 h-3.5 text-[#B58E22]" />
                            {item.clicks || 0} {t(lang, 'clicksLabel')}
                          </span>
                          {item.instagram_url && <Instagram className="w-3.5 h-3.5 text-slate-400" />}
                          {item.website_url && <Globe className="w-3.5 h-3.5 text-slate-400" />}
                        </div>
                      </div>
                    </div>

                    {item.status === 'disabled' && item.moderation_note && (
                      <div className="p-2.5 rounded-lg bg-red-50 text-red-700 text-xs flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>{item.moderation_note}</span>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100">
                      {item.status !== 'disabled' && (
                        <>
                          <button
                            type="button"
                            onClick={() => onPromoteListing(item)}
                            className="px-3 py-2 rounded-xl gold-gradient text-[#0B1426] text-xs font-bold inline-flex items-center gap-1"
                          >
                            <Crown className="w-3.5 h-3.5" />
                            <span>{item.status === 'pending_payment' ? 'Оплатить запуск' : t(lang, 'promoteListing')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenQrPay('listing', item.id)}
                            className="px-3 py-2 rounded-xl bg-[#0B1426] text-white text-xs font-semibold inline-flex items-center gap-1"
                          >
                            <QrCode className="w-3.5 h-3.5 text-[#E5C158]" />
                            <span>{t(lang, 'payQrBtn')}</span>
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => onEditListing(item)}
                        className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium inline-flex items-center gap-1"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>{t(lang, 'editListing')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await onDeleteListing(item.id);
                          await loadMyAds();
                        }}
                        className="px-3 py-2 rounded-xl border border-red-200 text-red-700 text-xs font-medium inline-flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{t(lang, 'deleteListing')}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {subTab === 'banners' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form onSubmit={handleCreateBanner} className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Megaphone className="w-5 h-5 text-[#B58E22]" />
              <h2 className="text-lg font-bold text-[#0B1426]">{t(lang, 'createAdBannerBtn')}</h2>
            </div>
            {bannerError && <div className="p-3 rounded-xl bg-red-50 text-red-700 text-sm">{bannerError}</div>}

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Бренд / Компания</label>
              <input
                type="text"
                required
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Заголовок баннера</label>
              <input
                type="text"
                required
                minLength={5}
                value={adTitle}
                onChange={(e) => setAdTitle(e.target.value)}
                placeholder="Скидки до 30% в новом филиале!"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Рекламный текст</label>
              <input
                type="text"
                value={adSubtitle}
                onChange={(e) => setAdSubtitle(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Место показа</label>
                <select
                  value={adPlacement}
                  onChange={(e) => setAdPlacement(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  <option value="catalog_ribbon">Лента каталога</option>
                  <option value="hero_partner">Партнёрский блок</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Регион</label>
                <select
                  value={adRegion}
                  onChange={(e) => setAdRegion(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  <option value="all">{t(lang, 'allRegions')}</option>
                  {REGIONS.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r[lang]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Ссылка перехода (сайт / Instagram)</label>
              <input
                type="text"
                value={adTarget}
                onChange={(e) => setAdTarget(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <label className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-dashed border-slate-300 cursor-pointer text-sm font-medium bg-slate-50">
              <Upload className="w-4 h-4 text-[#B58E22]" />
              <span>{uploadingBanner ? 'Загрузка...' : adImage ? 'Баннер загружен' : 'Загрузить изображение баннера'}</span>
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleBannerUpload} className="sr-only" />
            </label>

            <button type="submit" className="w-full py-2.5 rounded-xl gold-gradient text-[#0B1426] font-bold text-sm">
              Создать баннер и перейти к оплате
            </button>
          </form>

          <div className="lg:col-span-7 space-y-4">
            {myBanners.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
                Вы ещё не создавали рекламных баннеров. Загрузите баннер слева — после оплаты он автоматически запустится на сайте.
              </div>
            ) : (
              myBanners.map((ad) => (
                <div key={ad.id} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold text-[#9A7411]">{ad.company_name}</p>
                      <h3 className="font-bold text-[#0B1426]">{ad.title}</h3>
                      {ad.subtitle && <p className="text-xs text-slate-600 mt-0.5">{ad.subtitle}</p>}
                    </div>
                    <span className="text-xs font-bold text-slate-700 shrink-0">
                      {ad.is_active ? 'Активен' : ad.status === 'disabled' ? 'Отключён' : 'Ожидает оплаты'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 text-xs text-slate-500">
                    <span className="tabular-nums">
                      Переходов: {ad.clicks} {ad.paid_until ? `· до ${formatDateShort(ad.paid_until)}` : ''}
                    </span>
                    <div className="flex items-center gap-2">
                      {ad.status !== 'disabled' && (
                        <>
                          <button
                            type="button"
                            onClick={() => onPromoteAd(ad)}
                            className="px-3 py-1.5 rounded-lg gold-gradient text-[#0B1426] font-bold"
                          >
                            Оплатить
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenQrPay('ad_banner', ad.id, 'banner_30')}
                            className="px-3 py-1.5 rounded-lg bg-[#0B1426] text-white font-semibold"
                          >
                            QR-оплата
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteBanner(ad.id)}
                        className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg"
                        aria-label="Удалить баннер"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
