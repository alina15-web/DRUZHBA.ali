import React, { useState } from 'react';
import {
  ArrowLeft,
  Phone,
  MessageCircle,
  Heart,
  Eye,
  MapPin,
  Store,
  ShieldCheck,
  Crown,
  Pencil,
  Trash2,
  Flag,
  Instagram,
  Globe,
} from 'lucide-react';
import { CATEGORIES, type CategoryDef, type Lang, getCategoryLabel, getRegionLabel } from '../shared/constants';
import type { Listing, User } from '../types';
import { apiRequest, formatDateShort, formatPrice } from '../lib/api';
import { ListingVisualFallback } from './CategoryVisual';
import { t } from '../i18n/translations';

interface ListingDetailViewProps {
  listing: Listing;
  lang: Lang;
  categories?: CategoryDef[];
  currentUser: User | null;
  isAdmin: boolean;
  isFavorited: boolean;
  onBack: () => void;
  onToggleFavorite: (id: number) => void;
  onStartChat: (listingId: number) => void;
  onOpenShop: (shopId: number) => void;
  onEdit: (listing: Listing) => void;
  onDelete: (listingId: number) => void;
  onPromote: (listing: Listing) => void;
  onRequireAuth: () => void;
}

function safeHref(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export const ListingDetailView: React.FC<ListingDetailViewProps> = ({
  listing,
  lang,
  categories,
  currentUser,
  isAdmin,
  isFavorited,
  onBack,
  onToggleFavorite,
  onStartChat,
  onOpenShop,
  onEdit,
  onDelete,
  onPromote,
  onRequireAuth,
}) => {
  const [activePhoto, setActivePhoto] = useState(0);
  const [imgFailed, setImgFailed] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('Недостоверная информация');
  const [reportDetails, setReportDetails] = useState('');
  const [reportSent, setReportSent] = useState(false);

  const catList = categories && categories.length > 0 ? categories : CATEGORIES;
  const cat = catList.find((c) => c.id === listing.category);
  const images = listing.images || [];
  const canManage = Boolean(currentUser && (currentUser.id === listing.user_id || isAdmin));
  const cleanWa = (listing.whatsapp || listing.phone || '').replace(/\D/g, '');
  const cleanTel = (listing.phone || '').replace(/[^+\d]/g, '');
  const safeIg = safeHref(listing.instagram_url);
  const safeSite = safeHref(listing.website_url);

  function trackClick() {
    apiRequest(`/api/v1/listings/${listing.id}/click`, { method: 'POST' }).catch(() => {});
  }

  async function handleSubmitReport(e: React.FormEvent) {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    await apiRequest('/api/v1/reports', {
      method: 'POST',
      body: JSON.stringify({
        listingId: listing.id,
        reason: reportReason,
        details: reportDetails,
      }),
    });
    setReportSent(true);
    setReportOpen(false);
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-[#0B1426] mb-6 min-h-[40px]"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>{t(lang, 'backToCatalog')}</span>
      </button>

      {listing.status !== 'active' && (
        <div className="mb-6 p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-bold">
              {listing.status === 'pending_payment'
                ? 'Реклама ожидает оплаты для публикации в каталоге'
                : listing.status === 'disabled'
                  ? 'Реклама отключена модератором'
                  : 'Реклама находится в архиве или на проверке'}
            </p>
            {listing.moderation_note && <p className="text-xs mt-0.5">{listing.moderation_note}</p>}
          </div>
          {listing.status === 'pending_payment' && canManage && (
            <button
              type="button"
              onClick={() => onPromote(listing)}
              className="px-4 py-2 rounded-xl gold-gradient text-[#0B1426] font-bold text-xs"
            >
              Оплатить и запустить
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-7 space-y-6">
          <div className="rounded-2xl overflow-hidden bg-[#0F1D36] border border-slate-200 aspect-[4/3] relative">
            {images[activePhoto] && !imgFailed ? (
              <img
                src={images[activePhoto]}
                alt={listing.title}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <ListingVisualFallback
                categoryIcon={cat?.icon || 'Tag'}
                categoryLabel={getCategoryLabel(listing.category, lang, catList)}
                title={listing.title}
              />
            )}

            {listing.is_vip ? (
              <span className="absolute top-4 left-4 px-3 py-1 rounded-md text-xs font-bold text-[#0B1426] gold-gradient">
                {t(lang, 'vipLabel')}
              </span>
            ) : null}
          </div>

          {images.length > 1 && (
            <div className="flex items-center gap-3 overflow-x-auto pb-1">
              {images.map((url, idx) => (
                <button
                  key={`${url}-${idx}`}
                  type="button"
                  onClick={() => {
                    setImgFailed(false);
                    setActivePhoto(idx);
                  }}
                  className={`w-20 h-16 rounded-lg overflow-hidden border-2 shrink-0 transition-colors ${
                    activePhoto === idx ? 'border-[#D4AF37]' : 'border-transparent opacity-75 hover:opacity-100'
                  }`}
                >
                  <img src={url} alt="" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}

          {listing.video_url && (
            <div className="rounded-2xl overflow-hidden border border-slate-200 bg-black">
              <video src={listing.video_url} controls className="w-full max-h-[380px]" />
            </div>
          )}

          <section className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-4">
            <h2 className="text-lg font-bold text-[#0B1426]">{t(lang, 'descriptionField')}</h2>
            <p className="text-slate-700 leading-relaxed whitespace-pre-line text-[15px]">
              {listing.description}
            </p>
          </section>
        </div>

        <aside className="lg:col-span-5 lg:sticky lg:top-24 space-y-5">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-5 shadow-xs">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="font-mono text-2xl sm:text-3xl font-bold text-[#0B1426] tabular-nums">
                  {formatPrice(listing.price, listing.currency, t(lang, 'negotiable'))}
                </p>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 mt-2">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" />
                    {getRegionLabel(listing.region, lang)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{getCategoryLabel(listing.category, lang, catList)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Eye className="w-3.5 h-3.5" />
                    {listing.views} {t(lang, 'viewsLabel')}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{formatDateShort(listing.created_at)}</span>
                  {listing.expires_at && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>до {formatDateShort(listing.expires_at)}</span>
                    </>
                  )}
                </div>
              </div>

              <button
                type="button"
                aria-label={t(lang, 'navFavorites')}
                onClick={() => onToggleFavorite(listing.id)}
                className={`min-h-[44px] min-w-[44px] rounded-xl border flex items-center justify-center transition-colors shrink-0 ${
                  isFavorited
                    ? 'bg-[#D4AF37]/15 border-[#D4AF37] text-[#9A7411]'
                    : 'border-slate-200 text-slate-500 hover:text-[#0B1426]'
                }`}
              >
                <Heart className={`w-5 h-5 ${isFavorited ? 'fill-current' : ''}`} />
              </button>
            </div>

            <h1 className="text-xl font-bold text-[#0B1426] leading-snug text-balance">
              {listing.title}
            </h1>

            <div className="space-y-2.5 pt-2">
              {cleanTel && (
                <a
                  href={`tel:${cleanTel}`}
                  onClick={trackClick}
                  className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#0B1426] hover:bg-[#172B4D] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
                >
                  <Phone className="w-4 h-4 text-[#E5C158]" />
                  <span>
                    {t(lang, 'callSeller')} · {listing.phone}
                  </span>
                </a>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                {cleanWa && (
                  <a
                    href={`https://wa.me/${cleanWa}?text=${encodeURIComponent(
                      `Здравствуйте! Пишу с платформы DRUZHBA по рекламе: ${listing.title}`
                    )}`}
                    onClick={trackClick}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] px-4 py-2.5 rounded-xl border border-emerald-600/30 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
                  >
                    <Phone className="w-4 h-4" />
                    <span>{t(lang, 'writeWhatsApp')}</span>
                  </a>
                )}

                <button
                  type="button"
                  onClick={() => {
                    trackClick();
                    onStartChat(listing.id);
                  }}
                  className={`min-h-[44px] px-4 py-2.5 rounded-xl gold-gradient hover:brightness-95 text-[#0B1426] font-bold text-sm flex items-center justify-center gap-2 transition-all ${
                    cleanWa ? '' : 'col-span-2'
                  }`}
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>{t(lang, 'internalChat')}</span>
                </button>
              </div>

              {(safeIg || safeSite) && (
                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  {safeIg && (
                    <a
                      href={safeIg}
                      onClick={trackClick}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 hover:border-[#D4AF37] text-[#0B1426] font-semibold text-xs flex items-center justify-center gap-1.5 ${
                        safeSite ? '' : 'col-span-2'
                      }`}
                    >
                      <Instagram className="w-4 h-4 text-[#B58E22]" />
                      <span>{t(lang, 'instagramBtn')}</span>
                    </a>
                  )}
                  {safeSite && (
                    <a
                      href={safeSite}
                      onClick={trackClick}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 hover:border-[#D4AF37] text-[#0B1426] font-semibold text-xs flex items-center justify-center gap-1.5 ${
                        safeIg ? '' : 'col-span-2'
                      }`}
                    >
                      <Globe className="w-4 h-4 text-[#B58E22]" />
                      <span>{t(lang, 'websiteBtn')}</span>
                    </a>
                  )}
                </div>
              )}
            </div>

            <div className="pt-4 border-t border-slate-100 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs text-slate-400">{t(lang, 'sellerInfo')}</p>
                  <p className="text-sm font-bold text-[#0B1426]">{listing.seller_name}</p>
                </div>
                {listing.shop_id && listing.shop_name && (
                  <button
                    type="button"
                    onClick={() => onOpenShop(listing.shop_id!)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#9A7411] hover:text-[#0B1426] py-2 px-3 rounded-lg bg-[#D4AF37]/10"
                  >
                    <Store className="w-3.5 h-3.5" />
                    <span>{listing.shop_name}</span>
                    {listing.shop_verified ? <ShieldCheck className="w-3.5 h-3.5" /> : null}
                  </button>
                )}
              </div>

              {!reportSent ? (
                <button
                  type="button"
                  onClick={() => setReportOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-red-600"
                >
                  <Flag className="w-3.5 h-3.5" />
                  <span>{t(lang, 'reportAd')}</span>
                </button>
              ) : (
                <p className="text-xs text-emerald-700 font-medium">Жалоба отправлена модераторам DRUZHBA.</p>
              )}

              {reportOpen && (
                <form onSubmit={handleSubmitReport} className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                  <select
                    value={reportReason}
                    onChange={(e) => setReportReason(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white"
                  >
                    <option value="Недостоверная информация">Недостоверная информация</option>
                    <option value="Мошенничество / спам">Мошенничество / спам</option>
                    <option value="Запрещённый контент">Запрещённый контент</option>
                  </select>
                  <textarea
                    rows={2}
                    value={reportDetails}
                    onChange={(e) => setReportDetails(e.target.value)}
                    placeholder="Комментарий для модератора..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                  />
                  <button type="submit" className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold">
                    Отправить жалобу
                  </button>
                </form>
              )}
            </div>

            {canManage && (
              <div className="pt-4 border-t border-slate-100 space-y-2.5">
                <button
                  type="button"
                  onClick={() => onPromote(listing)}
                  className="w-full min-h-[42px] px-4 py-2 rounded-xl border border-[#D4AF37] bg-[#D4AF37]/10 hover:bg-[#D4AF37]/20 text-[#0B1426] font-semibold text-sm flex items-center justify-center gap-2"
                >
                  <Crown className="w-4 h-4 text-[#B58E22]" />
                  <span>{t(lang, 'promoteListing')}</span>
                </button>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => onEdit(listing)}
                    className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 font-medium text-sm flex items-center justify-center gap-1.5"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>{t(lang, 'editListing')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(listing.id)}
                    className="min-h-[40px] px-3 py-2 rounded-xl border border-red-200 hover:bg-red-50 text-red-700 font-medium text-sm flex items-center justify-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t(lang, 'deleteListing')}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
