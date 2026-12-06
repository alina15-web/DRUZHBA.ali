import React, { useEffect, useState } from 'react';
import { X, Upload, Trash2, Video, Globe, Instagram, Calendar, User as UserIcon } from 'lucide-react';
import { CATEGORIES, REGIONS, TARIFFS, type CategoryDef, type Lang, type TariffDef } from '../shared/constants';
import type { Listing, Shop, User } from '../types';
import { apiRequest, createGuestSession, uploadImages, uploadVideo } from '../lib/api';
import { t } from '../i18n/translations';

interface ListingFormModalProps {
  lang: Lang;
  /** null when the visitor is not signed in: the form then posts as a guest */
  user: User | null;
  shops: Shop[];
  categories?: CategoryDef[];
  initialListing: Listing | null;
  onClose: () => void;
  /** Called once a guest profile has been created for this visitor */
  onGuestSession?: (user: User) => void;
  onSaved: (
    listing: Listing,
    paymentPrompt?: { requiresPayment: boolean; selectedTariff: TariffDef | null }
  ) => void;
}

export const ListingFormModal: React.FC<ListingFormModalProps> = ({
  lang,
  user,
  shops,
  categories,
  initialListing,
  onClose,
  onGuestSession,
  onSaved,
}) => {
  const catList = categories && categories.length > 0 ? categories : CATEGORIES;
  const [tariffs, setTariffs] = useState<TariffDef[]>(
    TARIFFS.filter((tf) => tf.targetType.startsWith('listing_'))
  );
  const [selectedPlanId, setSelectedPlanId] = useState<string>('free');

  const [title, setTitle] = useState(initialListing?.title || '');
  const [category, setCategory] = useState(initialListing?.category || catList[0]?.id || 'cars');
  const [region, setRegion] = useState(initialListing?.region || user?.region || 'bishkek');
  const [price, setPrice] = useState(initialListing ? String(initialListing.price) : '');
  const [currency, setCurrency] = useState<'KGS' | 'USD'>(initialListing?.currency || 'KGS');
  const [description, setDescription] = useState(initialListing?.description || '');
  const [phone, setPhone] = useState(initialListing?.phone || user?.phone || '');
  const [whatsapp, setWhatsapp] = useState(initialListing?.whatsapp || user?.whatsapp || '');
  // Visitors without an account (or with a guest profile) just give their name and contacts
  const isGuestMode = !user || Boolean(user.is_guest);
  const [contactName, setContactName] = useState(user?.is_guest ? user.name : '');
  const [sessionUser, setSessionUser] = useState<User | null>(user);
  const [instagramUrl, setInstagramUrl] = useState(initialListing?.instagram_url || '');
  const [websiteUrl, setWebsiteUrl] = useState(initialListing?.website_url || '');
  const [shopId, setShopId] = useState<string>(initialListing?.shop_id ? String(initialListing.shop_id) : '');
  const [images, setImages] = useState<string[]>(initialListing?.images || []);
  const [videoUrl, setVideoUrl] = useState<string>(initialListing?.video_url || '');
  const [uploading, setUploading] = useState(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const myShops = user ? shops.filter((s) => s.owner_id === user.id) : [];

  /** Guests get a profile on their first upload or on submit, so uploads and posting work without signing in. */
  async function ensureSession(): Promise<User> {
    if (sessionUser) return sessionUser;
    const created = await createGuestSession<User>({ name: contactName.trim(), phone: phone.trim(), whatsapp: whatsapp.trim(), region });
    setSessionUser(created);
    onGuestSession?.(created);
    return created;
  }

  useEffect(() => {
    apiRequest<{ tariffs: TariffDef[] }>('/api/v1/tariffs')
      .then((res) => {
        const eligible = res.tariffs.filter((tf) => tf.targetType.startsWith('listing_'));
        if (eligible.length > 0) {
          setTariffs(eligible);
          const freePlan = eligible.find((tf) => tf.priceKgs === 0);
          if (isGuestMode && freePlan) {
            // Guests publish instantly on the free plan
            setSelectedPlanId(freePlan.id);
          } else if (!eligible.some((tf) => tf.id === selectedPlanId)) {
            setSelectedPlanId(eligible[0].id);
          }
        }
      })
      .catch(() => {});
  }, []);

  const selectedPlan = tariffs.find((tf) => tf.id === selectedPlanId) || tariffs[0];

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    if (!e.target.files?.length) return;
    setError('');
    setUploading(true);
    try {
      await ensureSession();
      const uploaded = await uploadImages(e.target.files);
      setImages((prev) => [...prev, ...uploaded].slice(0, 6));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки фото');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  }

  async function handleVideoSelect(e: React.ChangeEvent<HTMLInputElement>) {
    if (!e.target.files?.[0]) return;
    setError('');
    setUploadingVideo(true);
    try {
      await ensureSession();
      const url = await uploadVideo(e.target.files[0]);
      setVideoUrl(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки видео');
    } finally {
      setUploadingVideo(false);
      e.target.value = '';
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (isGuestMode && !initialListing) {
      if (contactName.trim().length < 2) {
        setError('Укажите ваше имя');
        return;
      }
      if (phone.replace(/\D/g, '').length < 6) {
        setError('Укажите номер телефона, чтобы покупатели могли с вами связаться');
        return;
      }
    }
    setSaving(true);
    try {
      await ensureSession();
      const payload = {
        seller_name: isGuestMode ? contactName.trim() : undefined,
        title,
        category,
        region,
        price: Number(price) || 0,
        currency,
        description,
        phone,
        whatsapp,
        instagram_url: instagramUrl,
        website_url: websiteUrl,
        plan_id: selectedPlanId,
        shop_id: shopId ? Number(shopId) : null,
        images,
        video_url: videoUrl,
      };
      if (initialListing) {
        const res = await apiRequest<{ listing: Listing }>(`/api/v1/listings/${initialListing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        onSaved(res.listing);
      } else {
        const res = await apiRequest<{
          listing: Listing;
          requiresPayment: boolean;
          selectedTariff: TariffDef | null;
        }>('/api/v1/listings', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onSaved(res.listing, {
          requiresPayment: res.requiresPayment,
          selectedTariff: res.selectedTariff,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка сохранения');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-[#070E1C]/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl shadow-2xl my-auto max-h-[92vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 navy-gradient text-white flex items-center justify-between shrink-0">
          <h2 className="text-lg font-bold">
            {initialListing ? t(lang, 'editTitle') : t(lang, 'publishTitle')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-white/10"
            aria-label="Закрыть"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto">
          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
              {error}
            </div>
          )}

          {isGuestMode && !initialListing && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 space-y-3">
              <p className="text-sm text-[#0B1426]">
                Регистрация не нужна: укажите имя и телефон — объявление опубликуется сразу и бесплатно.
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5 flex items-center gap-1">
                  <UserIcon className="w-3.5 h-3.5 text-[#B58E22]" />
                  <span>Ваше имя</span>
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="Например: Айбек"
                  autoComplete="name"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:border-[#0B1426]"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">
              {t(lang, 'titleField')}
            </label>
            <input
              type="text"
              required
              minLength={3}
              maxLength={140}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Например: Строительство домов под ключ или Toyota Camry 2022"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#0B1426]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                {t(lang, 'categoryField')}
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
              >
                {catList.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c[lang]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                {t(lang, 'regionLabel')}
              </label>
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

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                {t(lang, 'priceField')}
              </label>
              <input
                type="number"
                min={0}
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="0 (по договорённости)"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                {t(lang, 'currencyField')}
              </label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as 'KGS' | 'USD')}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
              >
                <option value="KGS">KGS (сом)</option>
                <option value="USD">USD ($)</option>
              </select>
            </div>
          </div>

          {myShops.length > 0 && (
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                {t(lang, 'shopOptionalField')}
              </label>
              <select
                value={shopId}
                onChange={(e) => setShopId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
              >
                <option value="">{t(lang, 'noShopOption')}</option>
                {myShops.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">
              {t(lang, 'descriptionField')}
            </label>
            <textarea
              required
              minLength={10}
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Опишите ваше предложение, преимущества, акции и условия заказа..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#0B1426]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                {t(lang, 'phoneLabel')}
              </label>
              <input
                type="tel"
                required={isGuestMode}
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+996 555 000 000"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                {t(lang, 'whatsappLabel')}
              </label>
              <input
                type="text"
                value={whatsapp}
                onChange={(e) => setWhatsapp(e.target.value)}
                placeholder="996555000000"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5 flex items-center gap-1">
                <Instagram className="w-3.5 h-3.5 text-[#B58E22]" />
                <span>{t(lang, 'instagramField')}</span>
              </label>
              <input
                type="text"
                value={instagramUrl}
                onChange={(e) => setInstagramUrl(e.target.value)}
                placeholder="@druzhba.kg или https://instagram.com/..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5 flex items-center gap-1">
                <Globe className="w-3.5 h-3.5 text-[#B58E22]" />
                <span>{t(lang, 'websiteField')}</span>
              </label>
              <input
                type="text"
                value={websiteUrl}
                onChange={(e) => setWebsiteUrl(e.target.value)}
                placeholder="https://example.kg"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>
          </div>

          {!initialListing && !isGuestMode && (
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2.5">
              <label className="block text-xs font-bold text-[#0B1426] flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-[#B58E22]" />
                <span>{t(lang, 'durationPlanField')}</span>
              </label>
              <select
                value={selectedPlanId}
                onChange={(e) => setSelectedPlanId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-medium bg-white"
              >
                {tariffs.map((tf) => (
                  <option key={tf.id} value={tf.id}>
                    {lang === 'ky' ? tf.kyTitle : tf.ruTitle} —{' '}
                    {tf.priceKgs === 0 ? 'Бесплатно' : `${tf.priceKgs} сом`}
                  </option>
                ))}
              </select>
              {selectedPlan && (
                <p className="text-xs text-slate-600">
                  {lang === 'ky' ? selectedPlan.kyDesc : selectedPlan.ruDesc}{' '}
                  {selectedPlan.priceKgs > 0 && (
                    <span className="font-semibold text-[#0B1426]">
                      После создания откроется окно оплаты на {selectedPlan.priceKgs} сом.
                    </span>
                  )}
                </p>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-2">
                {t(lang, 'photosField')}
              </label>
              <label className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-dashed border-[#0B1426]/40 hover:border-[#D4AF37] cursor-pointer text-sm font-medium text-[#0B1426] bg-slate-50">
                <Upload className="w-4 h-4 text-[#B58E22]" />
                <span>{uploading ? 'Загрузка...' : t(lang, 'uploadPhotosBtn')}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  onChange={handleFileSelect}
                  className="sr-only"
                />
              </label>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-2">
                {t(lang, 'videoField')}
              </label>
              <label className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-dashed border-[#0B1426]/40 hover:border-[#D4AF37] cursor-pointer text-sm font-medium text-[#0B1426] bg-slate-50">
                <Video className="w-4 h-4 text-[#B58E22]" />
                <span>{uploadingVideo ? 'Загрузка...' : videoUrl ? 'Видео загружено' : t(lang, 'uploadVideoBtn')}</span>
                <input
                  type="file"
                  accept="video/mp4,video/webm"
                  onChange={handleVideoSelect}
                  className="sr-only"
                />
              </label>
            </div>
          </div>

          {images.length > 0 && (
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
              {images.map((url, idx) => (
                <div key={`${url}-${idx}`} className="relative aspect-square rounded-lg overflow-hidden border border-slate-200">
                  <img src={url} alt="" className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={() => setImages((prev) => prev.filter((_, i) => i !== idx))}
                    className="absolute top-1 right-1 w-6 h-6 rounded-md bg-black/70 text-white flex items-center justify-center"
                    aria-label="Удалить фото"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {videoUrl && (
            <div className="relative rounded-xl overflow-hidden border border-slate-200 bg-black">
              <video src={videoUrl} controls className="w-full max-h-48" />
              <button
                type="button"
                onClick={() => setVideoUrl('')}
                className="absolute top-2 right-2 px-2.5 py-1 rounded-lg bg-black/80 text-white text-xs"
              >
                Удалить видео
              </button>
            </div>
          )}

          <div className="pt-2 flex justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-medium text-slate-700"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={saving || uploading || uploadingVideo}
              className="px-6 py-2.5 rounded-xl gold-gradient text-[#0B1426] font-bold text-sm hover:brightness-95 disabled:opacity-60"
            >
              {saving
                ? '...'
                : initialListing
                  ? t(lang, 'saveChangesBtn')
                  : selectedPlan && selectedPlan.priceKgs > 0
                    ? `${t(lang, 'publishAndPayBtn')} · ${selectedPlan.priceKgs} сом`
                    : t(lang, 'publishBtn')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
