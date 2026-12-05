import React, { useState } from 'react';
import { Heart, ShieldCheck, Video } from 'lucide-react';
import { CATEGORIES, type CategoryDef, type Lang, getCategoryLabel, getRegionLabel } from '../shared/constants';
import type { Listing } from '../types';
import { formatDateShort, formatPrice } from '../lib/api';
import { ListingVisualFallback } from './CategoryVisual';
import { t } from '../i18n/translations';

interface ListingCardProps {
  listing: Listing;
  lang: Lang;
  categories?: CategoryDef[];
  isFavorited: boolean;
  onToggleFavorite: (id: number) => void;
  onOpen: (id: number) => void;
}

export const ListingCard: React.FC<ListingCardProps> = ({
  listing,
  lang,
  categories,
  isFavorited,
  onToggleFavorite,
  onOpen,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const catList = categories && categories.length > 0 ? categories : CATEGORIES;
  const cat = catList.find((c) => c.id === listing.category);
  const primaryImg = listing.images?.[0];
  const showImage = Boolean(primaryImg) && !imgFailed;

  const isGoldFramed = Boolean(listing.is_vip || listing.is_highlighted);

  return (
    <article
      onClick={() => onOpen(listing.id)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen(listing.id);
        }
      }}
      className={`group cursor-pointer rounded-xl transition-all duration-150 hover:-translate-y-0.5 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] overflow-hidden flex flex-col ${
        listing.is_highlighted && !listing.is_vip
          ? 'bg-[#FFFDF5] border border-[#D4AF37]/70 shadow-[0_6px_20px_-12px_rgba(212,175,55,0.35)]'
          : isGoldFramed
            ? 'bg-white border border-[#D4AF37]/80 shadow-[0_6px_24px_-12px_rgba(212,175,55,0.45)]'
            : 'bg-white border border-slate-200/90 shadow-xs'
      }`}
    >
      {/* 4:3 Image Frame */}
      <div className="relative aspect-[4/3] w-full bg-[#0F1D36] overflow-hidden">
        {showImage ? (
          <img
            src={primaryImg}
            alt={listing.title}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <ListingVisualFallback
            categoryIcon={cat?.icon || 'Tag'}
            categoryLabel={getCategoryLabel(listing.category, lang, catList)}
            title={listing.title}
          />
        )}

        {showImage && (
          <div className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-black/45 to-transparent" />
        )}

        <div className="absolute inset-x-3 top-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {listing.is_vip ? (
              <span className="px-2.5 py-1 rounded-md text-[11px] font-bold tracking-wide text-[#0B1426] gold-gradient shadow-xs">
                {t(lang, 'vipLabel')}
              </span>
            ) : listing.is_promoted ? (
              <span className="px-2.5 py-1 rounded-md text-[11px] font-semibold text-white bg-[#0B1426]/80 backdrop-blur-xs">
                {t(lang, 'promotedLabel')}
              </span>
            ) : listing.is_highlighted ? (
              <span className="px-2.5 py-1 rounded-md text-[11px] font-semibold text-[#0B1426] bg-[#F3DA83]">
                {t(lang, 'highlightedLabel')}
              </span>
            ) : null}

            {listing.video_url ? (
              <span className="px-2 py-1 rounded-md text-[11px] font-semibold text-white bg-[#0B1426]/75 inline-flex items-center gap-1">
                <Video className="w-3 h-3 text-[#E5C158]" />
              </span>
            ) : null}
          </div>

          <button
            type="button"
            aria-label={t(lang, 'navFavorites')}
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavorite(listing.id);
            }}
            className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg backdrop-blur-md transition-colors ${
              isFavorited
                ? 'bg-[#D4AF37] text-[#0B1426]'
                : 'bg-[#0B1426]/65 text-white hover:bg-[#0B1426]/90'
            }`}
          >
            <Heart className={`w-4 h-4 ${isFavorited ? 'fill-current' : ''}`} />
          </button>
        </div>
      </div>

      {/* Card Body */}
      <div className="p-4 flex flex-col flex-1 justify-between gap-3">
        <div>
          <p className="font-mono text-base font-bold text-[#0B1426] tabular-nums mb-1">
            {formatPrice(listing.price, listing.currency, t(lang, 'negotiable'))}
          </p>
          <h3 className="text-[15px] font-semibold text-slate-900 leading-snug line-clamp-2 group-hover:text-[#172B4D]">
            {listing.title}
          </h3>
        </div>

        <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-xs text-slate-500">
          <span className="truncate">
            {getRegionLabel(listing.region, lang)} · {getCategoryLabel(listing.category, lang, catList)}
          </span>
          <span className="shrink-0 flex items-center gap-1 text-slate-400">
            {listing.shop_verified ? <ShieldCheck className="w-3.5 h-3.5 text-[#B58E22]" /> : null}
            <span>{formatDateShort(listing.created_at)}</span>
          </span>
        </div>
      </div>
    </article>
  );
};
