import React, { useState } from 'react';
import { Store, ShieldCheck, MapPin, Phone, Plus, ArrowLeft, Upload } from 'lucide-react';
import { CATEGORIES, REGIONS, type Lang, getCategoryLabel, getRegionLabel } from '../shared/constants';
import type { Listing, Shop, User } from '../types';
import { apiRequest, uploadImages } from '../lib/api';
import { t } from '../i18n/translations';
import { ListingCard } from './ListingCard';

interface ShopsViewProps {
  lang: Lang;
  shops: Shop[];
  currentUser: User | null;
  onRequireAuth: () => void;
  onOpenShop: (shopId: number) => void;
  onShopCreated: (shop: Shop) => void;
}

export const ShopsView: React.FC<ShopsViewProps> = ({
  lang,
  shops,
  currentUser,
  onRequireAuth,
  onOpenShop,
  onShopCreated,
}) => {
  const [regionFilter, setRegionFilter] = useState('all');
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('cars');
  const [region, setRegion] = useState(currentUser?.region || 'bishkek');
  const [phone, setPhone] = useState(currentUser?.phone || '');
  const [whatsapp, setWhatsapp] = useState(currentUser?.whatsapp || '');
  const [bannerUrl, setBannerUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const filtered = shops.filter((s) => regionFilter === 'all' || s.region === regionFilter);

  async function handleBannerUpload(e: React.ChangeEvent<HTMLInputElement>) {
    if (!e.target.files?.length) return;
    try {
      const urls = await uploadImages(e.target.files);
      if (urls[0]) setBannerUrl(urls[0]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки');
    }
  }

  async function handleCreateShop(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const res = await apiRequest<{ shop: Shop }>('/api/shops', {
        method: 'POST',
        body: JSON.stringify({
          name,
          description,
          category,
          region,
          phone,
          whatsapp,
          banner_url: bannerUrl,
        }),
      });
      setShowCreate(false);
      setName('');
      setDescription('');
      setBannerUrl('');
      onShopCreated(res.shop);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка создания магазина');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="rounded-2xl navy-gradient text-white p-6 sm:p-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-balance">{t(lang, 'shopsTitle')}</h1>
          <p className="text-slate-300 text-sm sm:text-base">{t(lang, 'shopsSubtitle')}</p>
        </div>
        <button
          type="button"
          onClick={() => {
            if (!currentUser) {
              onRequireAuth();
              return;
            }
            setShowCreate((v) => !v);
          }}
          className="px-5 py-3 rounded-xl gold-gradient text-[#0B1426] font-bold text-sm inline-flex items-center gap-2 whitespace-nowrap shrink-0 hover:brightness-95"
        >
          <Plus className="w-4 h-4" />
          <span>{t(lang, 'createShopBtn')}</span>
        </button>
      </div>

      {showCreate && currentUser && (
        <form onSubmit={handleCreateShop} className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
          <h2 className="text-lg font-bold text-[#0B1426]">{t(lang, 'createShopBtn')}</h2>
          {error && <div className="p-3 rounded-xl bg-red-50 text-red-700 text-sm">{error}</div>}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Название магазина</label>
              <input
                type="text"
                required
                minLength={3}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">{t(lang, 'categoryField')}</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
              >
                {CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c[lang]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">{t(lang, 'regionLabel')}</label>
              <select
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
              >
                {REGIONS.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r[lang]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">{t(lang, 'descriptionField')}</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">{t(lang, 'phoneLabel')}</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">{t(lang, 'whatsappLabel')}</label>
              <input
                type="text"
                value={whatsapp}
                onChange={(e) => setWhatsapp(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 cursor-pointer text-sm font-medium text-[#0B1426] hover:bg-slate-50 w-full justify-center">
                <Upload className="w-4 h-4 text-[#B58E22]" />
                <span>{bannerUrl ? 'Обложка загружена' : 'Обложка магазина'}</span>
                <input type="file" accept="image/*" onChange={handleBannerUpload} className="sr-only" />
              </label>
            </div>
          </div>

          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="px-4 py-2 rounded-xl border border-slate-300 text-sm"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl gold-gradient text-[#0B1426] font-bold text-sm"
            >
              {saving ? '...' : t(lang, 'createShopBtn')}
            </button>
          </div>
        </form>
      )}

      {/* Region filter */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setRegionFilter('all')}
          className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 ${
            regionFilter === 'all' ? 'bg-[#0B1426] text-white' : 'bg-white border border-slate-200 text-slate-600'
          }`}
        >
          {t(lang, 'allRegions')}
        </button>
        {REGIONS.map((r) => (
          <button
            key={r.id}
            type="button"
            onClick={() => setRegionFilter(r.id)}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 ${
              regionFilter === r.id ? 'bg-[#0B1426] text-white' : 'bg-white border border-slate-200 text-slate-600'
            }`}
          >
            {r[lang]}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {filtered.map((shop) => (
          <div
            key={shop.id}
            onClick={() => onOpenShop(shop.id)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onOpenShop(shop.id);
            }}
            className="group cursor-pointer rounded-2xl bg-white border border-slate-200 overflow-hidden hover:shadow-lg transition-all flex flex-col"
          >
            <div className="aspect-[16/9] navy-gradient relative overflow-hidden">
              {shop.banner_url ? (
                <img
                  src={shop.banner_url}
                  alt={shop.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-[#E5C158]">
                  <Store className="w-10 h-10" />
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
              <div className="absolute bottom-3 left-4 right-4 flex items-center justify-between text-white">
                <h3 className="text-lg font-bold truncate">{shop.name}</h3>
                {shop.is_verified ? <ShieldCheck className="w-5 h-5 text-[#E5C158] shrink-0" /> : null}
              </div>
            </div>

            <div className="p-5 flex-1 flex flex-col justify-between gap-3">
              <p className="text-sm text-slate-600 line-clamp-2">{shop.description || t(lang, 'openShopPrompt')}</p>
              <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                <span>
                  {getRegionLabel(shop.region, lang)} · {getCategoryLabel(shop.category, lang)}
                </span>
                <span className="font-mono font-semibold text-[#0B1426] tabular-nums">
                  {shop.listings_count ?? 0} {t(lang, 'listingsCountLabel')}
                </span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

interface ShopDetailViewProps {
  lang: Lang;
  shop: Shop;
  listings: Listing[];
  favoriteIds: number[];
  onBack: () => void;
  onToggleFavorite: (id: number) => void;
  onOpenListing: (id: number) => void;
}

export const ShopDetailView: React.FC<ShopDetailViewProps> = ({
  lang,
  shop,
  listings,
  favoriteIds,
  onBack,
  onToggleFavorite,
  onOpenListing,
}) => {
  const cleanWa = (shop.whatsapp || shop.phone || '').replace(/\D/g, '');
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-[#0B1426]"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>{t(lang, 'navShops')}</span>
      </button>

      <div className="rounded-2xl overflow-hidden bg-white border border-slate-200">
        <div className="h-52 sm:h-64 navy-gradient relative">
          {shop.banner_url && (
            <img src={shop.banner_url} alt={shop.name} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#070E1C]/90 via-[#070E1C]/35 to-transparent" />
          <div className="absolute bottom-6 left-6 right-6 text-white flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-display text-2xl sm:text-3xl font-bold">{shop.name}</h1>
                {shop.is_verified ? <ShieldCheck className="w-5 h-5 text-[#E5C158]" /> : null}
              </div>
              <p className="text-xs text-slate-300 mt-1 flex items-center gap-2">
                <MapPin className="w-3.5 h-3.5" />
                <span>
                  {getRegionLabel(shop.region, lang)} · {getCategoryLabel(shop.category, lang)}
                </span>
              </p>
            </div>
            <div className="flex items-center gap-2.5">
              {shop.phone && (
                <a
                  href={`tel:${shop.phone.replace(/[^+\d]/g, '')}`}
                  className="px-4 py-2 rounded-xl bg-white text-[#0B1426] font-semibold text-xs inline-flex items-center gap-1.5"
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span>{shop.phone}</span>
                </a>
              )}
              {cleanWa && (
                <a
                  href={`https://wa.me/${cleanWa}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2 rounded-xl gold-gradient text-[#0B1426] font-bold text-xs"
                >
                  WhatsApp
                </a>
              )}
            </div>
          </div>
        </div>
        {shop.description && <p className="p-6 text-sm text-slate-700 leading-relaxed">{shop.description}</p>}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
        {listings.map((item) => (
          <ListingCard
            key={item.id}
            listing={item}
            lang={lang}
            isFavorited={favoriteIds.includes(item.id)}
            onToggleFavorite={onToggleFavorite}
            onOpen={onOpenListing}
          />
        ))}
      </div>
    </div>
  );
};
