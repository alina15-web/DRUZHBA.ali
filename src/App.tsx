import React, { useCallback, useEffect, useState } from 'react';
import {
  Search,
  MapPin,
  SlidersHorizontal,
  Menu,
  X,
  ArrowRight,
  Crown,
  Heart,
  Home,
  Building2,
  PlusSquare,
  MessageCircle,
  User as UserIcon,
  ShieldCheck,
  Eye,
  Megaphone,
  QrCode,
} from 'lucide-react';
import { motion } from 'motion/react';
import { CATEGORIES, REGIONS, type CategoryDef, type Lang, getRegionLabel } from './shared/constants';
import type { ActiveView, AdBanner, Advertiser, Listing, Shop, User } from './types';
import { apiRequest, getMemoryToken, setMemoryToken } from './lib/api';
import { t } from './i18n/translations';
import { BrandLogo } from './components/BrandLogo';
import { CategoryIcon } from './components/CategoryVisual';
import { ListingCard } from './components/ListingCard';
import { ListingDetailView } from './components/ListingDetailView';
import { ListingFormModal } from './components/ListingFormModal';
import { AuthModal } from './components/AuthModal';
import { PromotePaymentModal } from './components/PromotePaymentModal';
import { ShopsView, ShopDetailView } from './components/ShopsView';
import { ChatView } from './components/ChatView';
import { AccountView } from './components/AccountView';
import { AdminView } from './components/AdminView';
import { MyAdsView } from './components/MyAdsView';
import { QrPaymentView } from './components/QrPaymentView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';

const HERO_IMAGE = '/src/assets/images/hero_kyrgyzstan_mountains_1796377807967.jpg';

export default function App() {
  const [lang, setLang] = useState<Lang>('ru');
  const [view, setView] = useState<ActiveView>('home');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [postAuthTarget, setPostAuthTarget] = useState<ActiveView | null>(null);

  // Platform Data
  const [categories, setCategories] = useState<CategoryDef[]>(CATEGORIES);
  const [listings, setListings] = useState<Listing[]>([]);
  const [loadingListings, setLoadingListings] = useState(true);
  const [shops, setShops] = useState<Shop[]>([]);
  const [advertisers, setAdvertisers] = useState<Advertiser[]>([]);
  const [ads, setAds] = useState<AdBanner[]>([]);
  const [favoriteIds, setFavoriteIds] = useState<number[]>([]);
  const [favoriteListings, setFavoriteListings] = useState<Listing[]>([]);
  const [myAdsRefreshKey, setMyAdsRefreshKey] = useState(0);

  // Filter state
  const [searchQ, setSearchQ] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedRegion, setSelectedRegion] = useState('all');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [vipOnly, setVipOnly] = useState(false);
  const [sortBy, setSortBy] = useState('newest');

  // Detail & Modal state
  const [activeListing, setActiveListing] = useState<Listing | null>(null);
  const [activeShopData, setActiveShopData] = useState<{ shop: Shop; listings: Listing[] } | null>(null);
  const [activeChatId, setActiveChatId] = useState<number | null>(null);

  const [listingModalOpen, setListingModalOpen] = useState(false);
  const [editingListing, setEditingListing] = useState<Listing | null>(null);

  const [promoteTarget, setPromoteTarget] = useState<{
    type: 'listing' | 'ad_banner' | 'shop';
    id: number;
    title: string;
    initialPlanId?: string;
  } | null>(null);

  const [qrSelection, setQrSelection] = useState<{
    targetType?: 'listing' | 'ad_banner' | 'shop';
    targetId?: number;
    planId?: string;
  } | null>(null);

  const [toast, setToast] = useState<string | null>(null);

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  }

  const fetchListings = useCallback(async () => {
    setLoadingListings(true);
    try {
      const params = new URLSearchParams();
      if (searchQ.trim()) params.set('q', searchQ.trim());
      if (selectedCategory !== 'all') params.set('category', selectedCategory);
      if (selectedRegion !== 'all') params.set('region', selectedRegion);
      if (minPrice) params.set('minPrice', minPrice);
      if (maxPrice) params.set('maxPrice', maxPrice);
      if (vipOnly) params.set('vipOnly', '1');
      if (sortBy) params.set('sort', sortBy);

      const res = await apiRequest<{ listings: Listing[] }>(`/api/v1/listings?${params.toString()}`);
      setListings(res.listings);
    } finally {
      setLoadingListings(false);
    }
  }, [searchQ, selectedCategory, selectedRegion, minPrice, maxPrice, vipOnly, sortBy]);

  const fetchPlatformCollections = useCallback(async () => {
    const [catRes, shopsRes, advRes, adsRes] = await Promise.all([
      apiRequest<{ categories: CategoryDef[] }>('/api/v1/categories'),
      apiRequest<{ shops: Shop[] }>('/api/v1/shops'),
      apiRequest<{ advertisers: Advertiser[] }>('/api/v1/advertisers'),
      apiRequest<{ ads: AdBanner[] }>(
        `/api/v1/ads${selectedRegion !== 'all' ? `?region=${encodeURIComponent(selectedRegion)}` : ''}`
      ),
    ]);
    if (catRes.categories?.length) setCategories(catRes.categories);
    setShops(shopsRes.shops);
    setAdvertisers(advRes.advertisers);
    setAds(adsRes.ads);
  }, [selectedRegion]);

  const fetchFavorites = useCallback(async () => {
    try {
      const res = await apiRequest<{ listings: Listing[]; ids: number[] }>('/api/v1/favorites');
      setFavoriteIds(res.ids);
      setFavoriteListings(res.listings);
    } catch {
      setFavoriteIds([]);
      setFavoriteListings([]);
    }
  }, []);

  useEffect(() => {
    apiRequest<{ user: User | null }>('/api/v1/auth/me')
      .then((res) => {
        if (res.user) {
          setCurrentUser(res.user);
          fetchFavorites();
        }
      })
      .catch(() => {});

    apiRequest<{ isAdmin: boolean }>('/api/v1/admin/status')
      .then((res) => setIsAdmin(res.isAdmin))
      .catch(() => {});

    const urlParams = new URLSearchParams(window.location.search);
    const stripeSessionId = urlParams.get('stripe_session_id');
    if (stripeSessionId) {
      apiRequest<{ paid: boolean }>(`/api/v1/payments/verify-stripe?session_id=${encodeURIComponent(stripeSessionId)}`)
        .then((res) => {
          if (res.paid) {
            showToast('Оплата подтверждена! Реклама автоматически запущена.');
            setMyAdsRefreshKey((k) => k + 1);
            fetchListings();
            fetchPlatformCollections();
          }
        })
        .catch(() => {})
        .finally(() => {
          window.history.replaceState({}, '', window.location.pathname);
        });
    }
  }, [fetchFavorites, fetchListings, fetchPlatformCollections]);

  useEffect(() => {
    fetchListings().catch(() => {});
  }, [fetchListings]);

  useEffect(() => {
    fetchPlatformCollections().catch(() => {});
  }, [fetchPlatformCollections]);

  // Global WebSocket listener for automatic payment confirmation & notifications
  useEffect(() => {
    if (!currentUser) return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const token = getMemoryToken();
    const wsUrl = `${proto}//${window.location.host}/ws${token ? `?token=${encodeURIComponent(token)}` : ''}`;
    let socket: WebSocket | null = null;
    try {
      socket = new WebSocket(wsUrl);
      socket.onmessage = (ev) => {
        try {
          const data = JSON.parse(String(ev.data)) as { type?: string; receiptNumber?: string };
          if (data.type === 'payment:confirmed') {
            showToast(`Оплата подтверждена (${data.receiptNumber || ''})! Услуга активирована.`);
            setMyAdsRefreshKey((k) => k + 1);
            fetchListings();
            fetchPlatformCollections();
          }
        } catch {
          // ignore non-json
        }
      };
    } catch {
      // ignore ws init failure
    }
    return () => {
      socket?.close();
    };
  }, [currentUser?.id, fetchListings, fetchPlatformCollections]);

  async function handleOpenListing(id: number) {
    try {
      const res = await apiRequest<{ listing: Listing }>(`/api/v1/listings/${id}`);
      setActiveListing(res.listing);
      setView('listing_detail');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось открыть рекламу');
    }
  }

  async function handleOpenShop(shopId: number) {
    try {
      const res = await apiRequest<{ shop: Shop; listings: Listing[] }>(`/api/v1/shops/${shopId}`);
      setActiveShopData(res);
      setView('shop_detail');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Страница бизнеса не найдена');
    }
  }

  async function handleToggleFavorite(listingId: number) {
    if (!currentUser) {
      setAuthModalOpen(true);
      return;
    }
    try {
      const res = await apiRequest<{ favorited: boolean }>(`/api/v1/favorites/${listingId}`, {
        method: 'POST',
      });
      if (res.favorited) {
        setFavoriteIds((prev) => [...new Set([...prev, listingId])]);
      } else {
        setFavoriteIds((prev) => prev.filter((id) => id !== listingId));
      }
      fetchFavorites();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Ошибка');
    }
  }

  async function handleStartChat(listingId: number) {
    if (!currentUser) {
      setAuthModalOpen(true);
      return;
    }
    try {
      const res = await apiRequest<{ conversation: { id: number } }>('/api/v1/chats/start', {
        method: 'POST',
        body: JSON.stringify({ listingId }),
      });
      setActiveChatId(res.conversation.id);
      setView('chat');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Ошибка открытия чата');
    }
  }

  async function handleDeleteListing(listingId: number) {
    try {
      await apiRequest(`/api/v1/listings/${listingId}`, { method: 'DELETE' });
      showToast('Реклама удалена');
      await fetchListings();
      setMyAdsRefreshKey((k) => k + 1);
      if (view === 'listing_detail') setView('home');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Ошибка удаления');
    }
  }

  async function handleLogout() {
    await apiRequest('/api/v1/auth/logout', { method: 'POST' });
    setMemoryToken('');
    setCurrentUser(null);
    setFavoriteIds([]);
    setFavoriteListings([]);
    setView('home');
  }

  function openPostAdFlow() {
    if (!currentUser) {
      setPostAuthTarget('my_ads');
      setAuthModalOpen(true);
      return;
    }
    setEditingListing(null);
    setListingModalOpen(true);
  }

  function openQrPayPage(
    targetType?: 'listing' | 'ad_banner' | 'shop',
    targetId?: number,
    planId?: string
  ) {
    if (!currentUser) {
      setPostAuthTarget('qr_pay');
      setAuthModalOpen(true);
      return;
    }
    setPromoteTarget(null);
    setQrSelection({ targetType, targetId, planId });
    setView('qr_pay');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function navigateTo(target: ActiveView) {
    setMobileMenuOpen(false);
    if (
      (target === 'my_ads' || target === 'qr_pay' || target === 'favorites' || target === 'chat' || target === 'account') &&
      !currentUser
    ) {
      setPostAuthTarget(target);
      setAuthModalOpen(true);
      return;
    }
    setView(target);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  const vipListings = listings.filter((l) => l.is_vip);
  const recommendedListings = listings.filter((l) => l.is_home_featured || l.is_highlighted);

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F8FB] text-[#0B1426] pb-16 md:pb-0">
      {/* Top Bar Contract: 3 exact zones */}
      <header className="sticky top-0 z-40 h-14 md:h-16 bg-white/95 backdrop-blur-md border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => navigateTo('home')}
            className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] rounded-lg whitespace-nowrap shrink-0"
          >
            <BrandLogo variant="dark" size="sm" />
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => navigateTo('home')}
              className={`whitespace-nowrap shrink-0 hover:text-[#0B1426] transition-colors ${
                view === 'home' ? 'text-[#0B1426] font-semibold' : ''
              }`}
            >
              {t(lang, 'navCatalog')}
            </button>
            <button
              type="button"
              onClick={() => navigateTo('my_ads')}
              className={`whitespace-nowrap shrink-0 hover:text-[#0B1426] transition-colors ${
                view === 'my_ads' ? 'text-[#0B1426] font-semibold' : ''
              }`}
            >
              {t(lang, 'navMyAds')}
            </button>
            <button
              type="button"
              onClick={() => navigateTo('shops')}
              className={`whitespace-nowrap shrink-0 hover:text-[#0B1426] transition-colors ${
                view === 'shops' || view === 'shop_detail' ? 'text-[#0B1426] font-semibold' : ''
              }`}
            >
              {t(lang, 'navShops')}
            </button>
            <button
              type="button"
              onClick={() => navigateTo('chat')}
              className={`whitespace-nowrap shrink-0 hover:text-[#0B1426] transition-colors ${
                view === 'chat' ? 'text-[#0B1426] font-semibold' : ''
              }`}
            >
              {t(lang, 'navMessages')}
            </button>
            <button
              type="button"
              onClick={() => navigateTo('account')}
              className={`whitespace-nowrap shrink-0 hover:text-[#0B1426] transition-colors ${
                view === 'account' ? 'text-[#0B1426] font-semibold' : ''
              }`}
            >
              {currentUser ? t(lang, 'navAccount') : t(lang, 'navLogin')}
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={openPostAdFlow}
              className="hidden sm:inline-flex items-center justify-center px-4 py-2 rounded-xl gold-gradient text-[#0B1426] text-xs font-bold whitespace-nowrap shrink-0 hover:brightness-95 transition-all shadow-xs"
            >
              {t(lang, 'postAd')}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="md:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-200 text-[#0B1426]"
              aria-label="Меню"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden bg-white border-b border-slate-200 px-4 py-4 space-y-2 shadow-xl">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <span className="text-xs font-semibold text-slate-500">Тил / Язык</span>
              <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
                <button
                  type="button"
                  onClick={() => setLang('ru')}
                  className={`px-3 py-1 rounded-md text-xs font-bold ${
                    lang === 'ru' ? 'bg-[#0B1426] text-white' : 'text-slate-600'
                  }`}
                >
                  Русский
                </button>
                <button
                  type="button"
                  onClick={() => setLang('ky')}
                  className={`px-3 py-1 rounded-md text-xs font-bold ${
                    lang === 'ky' ? 'bg-[#0B1426] text-white' : 'text-slate-600'
                  }`}
                >
                  Кыргызча
                </button>
              </div>
            </div>
            {(
              [
                ['home', t(lang, 'navCatalog')],
                ['my_ads', t(lang, 'navMyAds')],
                ['qr_pay', t(lang, 'payQrBtn')],
                ['shops', t(lang, 'navShops')],
                ['favorites', t(lang, 'navFavorites')],
                ['chat', t(lang, 'navMessages')],
                ['account', currentUser ? t(lang, 'navAccount') : t(lang, 'navLogin')],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => navigateTo(k)}
                className="w-full text-left px-3 py-2.5 rounded-xl text-sm font-semibold text-[#0B1426] hover:bg-slate-50"
              >
                {label}
              </button>
            ))}
            <div className="pt-1 flex items-center justify-between gap-2">
              <PWAInstallButton lang={lang} />
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  openPostAdFlow();
                }}
                className="flex-1 py-2.5 rounded-xl gold-gradient text-[#0B1426] font-bold text-sm"
              >
                {t(lang, 'postAd')}
              </button>
            </div>
          </div>
        )}
      </header>

      <main className="flex-1">
        {view === 'home' && (
          <>
            {/* 1. Large Flagship Advertising Hero Banner + Search */}
            <section className="relative overflow-hidden bg-[#070E1C] text-white">
              <img
                src={HERO_IMAGE}
                alt="DRUZHBA — Премиальная рекламная платформа Кыргызстана"
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover object-center"
              />
              <div className="absolute inset-0 bg-gradient-to-b from-[#070E1C]/90 via-[#0B1426]/70 to-[#070E1C]/95" />

              <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 pt-7 pb-12 sm:pt-10 sm:pb-16">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-7">
                  <p className="text-xs sm:text-sm font-semibold text-[#E5C158] tracking-wide">
                    {t(lang, 'slogan')}
                  </p>
                  <div className="flex items-center gap-2.5">
                    <PWAInstallButton lang={lang} variant="hero" />
                    <div className="inline-flex items-center rounded-xl glass-navy border border-white/15 p-1">
                      <button
                        type="button"
                        onClick={() => setLang('ru')}
                        className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors ${
                          lang === 'ru' ? 'gold-gradient text-[#0B1426]' : 'text-slate-200 hover:text-white'
                        }`}
                      >
                        РУС
                      </button>
                      <button
                        type="button"
                        onClick={() => setLang('ky')}
                        className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors ${
                          lang === 'ky' ? 'gold-gradient text-[#0B1426]' : 'text-slate-200 hover:text-white'
                        }`}
                      >
                        КЫР
                      </button>
                    </div>
                  </div>
                </div>

                <motion.div
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.35 }}
                  className="max-w-3xl space-y-3 mb-8"
                >
                  <h1 className="font-display text-3xl sm:text-5xl lg:text-[52px] font-bold leading-[1.1] text-white text-balance">
                    {t(lang, 'heroTitle')}
                  </h1>
                  <p className="text-sm sm:text-base text-slate-200/90 max-w-2xl leading-relaxed">
                    {t(lang, 'heroSubtitle')}
                  </p>
                </motion.div>

                {/* Glassmorphism Ad Search Bar */}
                <div className="glass-light rounded-2xl p-3 sm:p-4 shadow-2xl border border-white/40 text-[#0B1426]">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      fetchListings();
                      document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth' });
                    }}
                    className="grid grid-cols-1 md:grid-cols-12 gap-2.5"
                  >
                    <div className="md:col-span-5 relative flex items-center">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
                      <input
                        type="text"
                        value={searchQ}
                        onChange={(e) => setSearchQ(e.target.value)}
                        placeholder={t(lang, 'searchPlaceholder')}
                        className="w-full min-h-[46px] pl-10 pr-3.5 rounded-xl bg-white border border-slate-200 text-sm focus:outline-none focus:border-[#0B1426]"
                      />
                    </div>

                    <div className="md:col-span-3">
                      <select
                        value={selectedCategory}
                        onChange={(e) => setSelectedCategory(e.target.value)}
                        aria-label={t(lang, 'categoryField')}
                        className="w-full min-h-[46px] px-3.5 rounded-xl bg-white border border-slate-200 text-sm font-medium focus:outline-none focus:border-[#0B1426]"
                      >
                        <option value="all">{t(lang, 'allCategories')}</option>
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c[lang]}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="md:col-span-2 relative flex items-center">
                      <MapPin className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />
                      <select
                        value={selectedRegion}
                        onChange={(e) => setSelectedRegion(e.target.value)}
                        aria-label={t(lang, 'regionLabel')}
                        className="w-full min-h-[46px] pl-9 pr-3 rounded-xl bg-white border border-slate-200 text-sm font-medium focus:outline-none focus:border-[#0B1426]"
                      >
                        <option value="all">{t(lang, 'allRegions')}</option>
                        {REGIONS.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r[lang]}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="md:col-span-2 flex gap-2">
                      <button
                        type="submit"
                        className="flex-1 min-h-[46px] px-4 rounded-xl bg-[#0B1426] hover:bg-[#172B4D] text-white font-bold text-sm transition-colors whitespace-nowrap"
                      >
                        {t(lang, 'searchBtn')}
                      </button>
                    </div>
                  </form>

                  <div className="mt-3 pt-3 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                      <span>г. Бишкек · г. Ош · 7 областей КР</span>
                      <span aria-hidden="true">·</span>
                      <button
                        type="button"
                        onClick={() => navigateTo('my_ads')}
                        className="font-semibold text-[#0B1426] hover:underline inline-flex items-center gap-1"
                      >
                        <Megaphone className="w-3.5 h-3.5 text-[#B58E22]" />
                        <span>{t(lang, 'navMyAds')}</span>
                      </button>
                      <span aria-hidden="true">·</span>
                      <button
                        type="button"
                        onClick={() => openQrPayPage()}
                        className="font-semibold text-[#0B1426] hover:underline inline-flex items-center gap-1"
                      >
                        <QrCode className="w-3.5 h-3.5 text-[#B58E22]" />
                        <span>{t(lang, 'payQrBtn')}</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={openPostAdFlow}
                      className="px-4 py-2 rounded-xl gold-gradient text-[#0B1426] font-bold text-xs sm:text-sm hover:brightness-95 transition-all whitespace-nowrap shrink-0"
                    >
                      {t(lang, 'postAd')}
                    </button>
                  </div>
                </div>
              </div>
            </section>

            {/* 2. Categories + VIP-реклама + Рекомендуемые предложения */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-10 space-y-10">
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
                {categories.map((cat) => {
                  const active = selectedCategory === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        setSelectedCategory(active ? 'all' : cat.id);
                        document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth' });
                      }}
                      className={`p-3.5 rounded-xl border text-left transition-all flex items-center gap-3 min-h-[54px] ${
                        active
                          ? 'bg-[#0B1426] border-[#0B1426] text-white shadow-md'
                          : 'bg-white border-slate-200 text-[#0B1426] hover:border-[#D4AF37]'
                      }`}
                    >
                      <span
                        className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                          active ? 'bg-[#D4AF37] text-[#0B1426]' : 'bg-slate-100 text-[#172B4D]'
                        }`}
                      >
                        <CategoryIcon icon={cat.icon} className="w-4 h-4" />
                      </span>
                      <span className="text-xs font-semibold leading-tight line-clamp-2">{cat[lang]}</span>
                    </button>
                  );
                })}
              </div>

              {(vipListings.length > 0 || recommendedListings.length > 0) &&
                !searchQ &&
                selectedCategory === 'all' &&
                !vipOnly && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <h2 className="font-display text-2xl font-bold text-[#0B1426] flex items-center gap-2">
                        <Crown className="w-5 h-5 text-[#B58E22]" />
                        <span>
                          {t(lang, 'vipSection')} · {t(lang, 'recommendedSection')}
                        </span>
                      </h2>
                      <button
                        type="button"
                        onClick={openPostAdFlow}
                        className="text-xs font-semibold text-[#9A7411] hover:underline"
                      >
                        {t(lang, 'postAd')}
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                      {(recommendedListings.length > 0 ? recommendedListings : vipListings)
                        .slice(0, 3)
                        .map((item) => (
                          <ListingCard
                            key={`vip-${item.id}`}
                            listing={item}
                            lang={lang}
                            categories={categories}
                            isFavorited={favoriteIds.includes(item.id)}
                            onToggleFavorite={handleToggleFavorite}
                            onOpen={handleOpenListing}
                          />
                        ))}
                    </div>
                  </div>
                )}
            </section>

            {/* 3. Новые рекламные объявления */}
            <section id="catalog" className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-6">
              <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="inline-flex items-center gap-1.5 text-sm font-bold text-[#0B1426]">
                    <SlidersHorizontal className="w-4 h-4 text-[#B58E22]" />
                    <span>{t(lang, 'catalogSection')}</span>
                  </div>

                  <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setVipOnly(false)}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                        !vipOnly ? 'bg-white text-[#0B1426] shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      {t(lang, 'allResults')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setVipOnly(true)}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1 transition-colors ${
                        vipOnly ? 'bg-[#0B1426] text-[#E5C158] shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      <Crown className="w-3.5 h-3.5" />
                      <span>{t(lang, 'vipOnly')}</span>
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <input
                    type="number"
                    min={0}
                    value={minPrice}
                    onChange={(e) => setMinPrice(e.target.value)}
                    placeholder={t(lang, 'priceFrom')}
                    className="w-32 px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono tabular-nums"
                  />
                  <input
                    type="number"
                    min={0}
                    value={maxPrice}
                    onChange={(e) => setMaxPrice(e.target.value)}
                    placeholder={t(lang, 'priceTo')}
                    className="w-28 px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono tabular-nums"
                  />
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value)}
                    className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
                  >
                    <option value="newest">{t(lang, 'sortNewest')}</option>
                    <option value="price_asc">{t(lang, 'sortPriceAsc')}</option>
                    <option value="price_desc">{t(lang, 'sortPriceDesc')}</option>
                    <option value="popular">{t(lang, 'sortPopular')}</option>
                  </select>
                  {(searchQ || selectedCategory !== 'all' || selectedRegion !== 'all' || minPrice || maxPrice || vipOnly) && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQ('');
                        setSelectedCategory('all');
                        setSelectedRegion('all');
                        setMinPrice('');
                        setMaxPrice('');
                        setVipOnly(false);
                      }}
                      className="px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:text-[#0B1426] underline"
                    >
                      {t(lang, 'resetFilters')}
                    </button>
                  )}
                </div>
              </div>

              {loadingListings ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <div key={n} className="rounded-xl bg-white border border-slate-200 h-80 animate-pulse" />
                  ))}
                </div>
              ) : listings.length === 0 ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-3">
                  <p className="text-slate-600 font-medium">{t(lang, 'emptyListings')}</p>
                  <button
                    type="button"
                    onClick={openPostAdFlow}
                    className="px-5 py-2.5 rounded-xl gold-gradient text-[#0B1426] font-bold text-sm"
                  >
                    {t(lang, 'postAd')}
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                  {listings.map((item) => (
                    <ListingCard
                      key={item.id}
                      listing={item}
                      lang={lang}
                      categories={categories}
                      isFavorited={favoriteIds.includes(item.id)}
                      onToggleFavorite={handleToggleFavorite}
                      onOpen={handleOpenListing}
                    />
                  ))}
                </div>
              )}
            </section>

            {/* 4. Популярные рекламодатели и компании + Спонсорский баннер */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 pb-12 space-y-10">
              {(shops.length > 0 || advertisers.length > 0) && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                  <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
                    <div className="flex items-center justify-between">
                      <h2 className="font-display text-xl font-bold text-[#0B1426]">
                        {t(lang, 'companiesSection')}
                      </h2>
                      <button
                        type="button"
                        onClick={() => navigateTo('shops')}
                        className="text-xs font-semibold text-[#9A7411] hover:underline"
                      >
                        {t(lang, 'navShops')} →
                      </button>
                    </div>
                    <div className="divide-y divide-slate-100">
                      {shops.slice(0, 4).map((shop) => (
                        <button
                          key={shop.id}
                          type="button"
                          onClick={() => handleOpenShop(shop.id)}
                          className="w-full py-3 flex items-center justify-between gap-4 text-left hover:bg-slate-50 px-2 rounded-xl transition-colors"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-[#0B1426] flex items-center gap-1.5 truncate">
                              <span>{shop.name}</span>
                              {shop.is_verified ? <ShieldCheck className="w-4 h-4 text-[#B58E22] shrink-0" /> : null}
                            </p>
                            <p className="text-xs text-slate-500 truncate">
                              {getRegionLabel(shop.region, lang)} · {shop.listings_count ?? 0}{' '}
                              {t(lang, 'listingsCountLabel')}
                            </p>
                          </div>
                          <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
                    <h2 className="font-display text-xl font-bold text-[#0B1426]">
                      {t(lang, 'advertisersSection')}
                    </h2>
                    <div className="divide-y divide-slate-100">
                      {advertisers.slice(0, 4).map((adv) => (
                        <div key={adv.id} className="py-3 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-[#0B1426] truncate">{adv.name}</p>
                            <p className="text-xs text-slate-500">
                              {getRegionLabel(adv.region, lang)} · {adv.ads_count} {t(lang, 'listingsCountLabel')}
                            </p>
                          </div>
                          <span className="font-mono text-xs font-semibold text-[#0B1426] inline-flex items-center gap-1 tabular-nums shrink-0">
                            <Eye className="w-3.5 h-3.5 text-[#B58E22]" />
                            {adv.total_views}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {ads.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-slate-500">{t(lang, 'adBannerSectionLabel')}</p>
                    <button
                      type="button"
                      onClick={() => navigateTo('my_ads')}
                      className="text-xs font-semibold text-[#9A7411] hover:underline"
                    >
                      {t(lang, 'createAdBannerBtn')}
                    </button>
                  </div>
                  {ads.slice(0, 1).map((ad) => (
                    <div
                      key={ad.id}
                      onClick={() => {
                        apiRequest(`/api/v1/ads/${ad.id}/click`, { method: 'POST' }).catch(() => {});
                        if (ad.target_url === '#shops') navigateTo('shops');
                      }}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && ad.target_url === '#shops') navigateTo('shops');
                      }}
                      className="group cursor-pointer rounded-2xl overflow-hidden navy-gradient text-white relative min-h-[200px] flex items-center border border-[#D4AF37]/35"
                    >
                      {ad.image_url && (
                        <img
                          src={ad.image_url}
                          alt={ad.company_name}
                          referrerPolicy="no-referrer"
                          className="absolute inset-0 w-full h-full object-cover opacity-45 group-hover:scale-[1.02] transition-transform duration-300"
                        />
                      )}
                      <div className="absolute inset-0 bg-gradient-to-r from-[#070E1C]/95 via-[#0B1426]/80 to-transparent" />
                      <div className="relative z-10 p-6 sm:p-10 max-w-2xl space-y-2">
                        <p className="text-xs font-bold text-[#E5C158]">
                          {ad.company_name} · {ad.region === 'all' ? t(lang, 'allRegions') : getRegionLabel(ad.region, lang)}
                        </p>
                        <h3 className="font-display text-2xl sm:text-3xl font-bold text-balance">{ad.title}</h3>
                        {ad.subtitle && <p className="text-sm text-slate-300">{ad.subtitle}</p>}
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#E5C158] pt-2">
                          <span>Подробнее</span>
                          <ArrowRight className="w-4 h-4" />
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}

        {view === 'my_ads' && currentUser && (
          <MyAdsView
            lang={lang}
            user={currentUser}
            categories={categories}
            refreshKey={myAdsRefreshKey}
            onCreateListing={openPostAdFlow}
            onOpenListing={handleOpenListing}
            onEditListing={(item) => {
              setEditingListing(item);
              setListingModalOpen(true);
            }}
            onDeleteListing={handleDeleteListing}
            onPromoteListing={(item) => setPromoteTarget({ type: 'listing', id: item.id, title: item.title })}
            onPromoteAd={(ad) =>
              setPromoteTarget({
                type: 'ad_banner',
                id: ad.id,
                title: `${ad.company_name} — ${ad.title}`,
                initialPlanId: 'banner_30',
              })
            }
            onOpenQrPay={openQrPayPage}
          />
        )}

        {view === 'qr_pay' && currentUser && (
          <QrPaymentView
            lang={lang}
            user={currentUser}
            shops={shops}
            initialSelection={qrSelection}
            onBack={() => setView('my_ads')}
            onPaymentConfirmed={() => {
              setMyAdsRefreshKey((k) => k + 1);
              fetchListings();
              fetchPlatformCollections();
              showToast('Оплата подтверждена! Реклама активирована автоматически.');
            }}
          />
        )}

        {view === 'listing_detail' && activeListing && (
          <ListingDetailView
            listing={activeListing}
            lang={lang}
            categories={categories}
            currentUser={currentUser}
            isAdmin={isAdmin}
            isFavorited={favoriteIds.includes(activeListing.id)}
            onBack={() => setView('home')}
            onToggleFavorite={handleToggleFavorite}
            onStartChat={handleStartChat}
            onOpenShop={handleOpenShop}
            onEdit={(item) => {
              setEditingListing(item);
              setListingModalOpen(true);
            }}
            onDelete={handleDeleteListing}
            onPromote={(item) => setPromoteTarget({ type: 'listing', id: item.id, title: item.title })}
            onRequireAuth={() => setAuthModalOpen(true)}
          />
        )}

        {view === 'shops' && (
          <ShopsView
            lang={lang}
            shops={shops}
            currentUser={currentUser}
            onRequireAuth={() => setAuthModalOpen(true)}
            onOpenShop={handleOpenShop}
            onShopCreated={(shop) => {
              setShops((prev) => [shop, ...prev]);
              showToast('Страница бизнеса создана!');
              handleOpenShop(shop.id);
            }}
          />
        )}

        {view === 'shop_detail' && activeShopData && (
          <ShopDetailView
            lang={lang}
            shop={activeShopData.shop}
            listings={activeShopData.listings}
            favoriteIds={favoriteIds}
            onBack={() => setView('shops')}
            onToggleFavorite={handleToggleFavorite}
            onOpenListing={handleOpenListing}
          />
        )}

        {view === 'favorites' && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-6">
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0B1426]">
              {t(lang, 'favoritesTitle')}
            </h1>
            {favoriteListings.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-3">
                <Heart className="w-10 h-10 text-slate-300 mx-auto" />
                <p className="text-sm text-slate-600">{t(lang, 'favoritesEmpty')}</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {favoriteListings.map((item) => (
                  <ListingCard
                    key={item.id}
                    listing={item}
                    lang={lang}
                    categories={categories}
                    isFavorited={true}
                    onToggleFavorite={handleToggleFavorite}
                    onOpen={handleOpenListing}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {view === 'chat' && currentUser && (
          <ChatView
            lang={lang}
            user={currentUser}
            initialConversationId={activeChatId}
            onSelectConversation={setActiveChatId}
          />
        )}

        {view === 'account' && currentUser && (
          <AccountView
            lang={lang}
            user={currentUser}
            shops={shops}
            onUserUpdated={setCurrentUser}
            onLogout={handleLogout}
            onOpenMyAds={() => navigateTo('my_ads')}
            onOpenQrPay={() => openQrPayPage()}
            onOpenFavorites={() => navigateTo('favorites')}
            onPromoteShop={(shop) =>
              setPromoteTarget({
                type: 'shop',
                id: shop.id,
                title: `${shop.name} · Бизнес PRO`,
                initialPlanId: 'business_pro_30',
              })
            }
            onOpenShop={handleOpenShop}
            onOpenAdmin={() => setView('admin')}
          />
        )}

        {view === 'admin' && (
          <AdminView
            lang={lang}
            onAdminChanged={setIsAdmin}
            onDataMutated={() => {
              fetchListings();
              fetchPlatformCollections();
              setMyAdsRefreshKey((k) => k + 1);
            }}
          />
        )}
      </main>

      {/* Footer */}
      <footer className="bg-[#070E1C] text-slate-300 border-t border-white/10 mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-2">
            <BrandLogo variant="light" />
            <p className="text-xs text-[#E5C158]">{t(lang, 'slogan')}</p>
            <p className="text-xs text-slate-400 max-w-md">{t(lang, 'footerRights')}</p>
          </div>

          <div className="flex flex-wrap items-center gap-6 text-xs font-medium">
            <PWAInstallButton lang={lang} variant="footer" />
            <button type="button" onClick={() => navigateTo('home')} className="hover:text-white">
              {t(lang, 'navCatalog')}
            </button>
            <button type="button" onClick={() => navigateTo('my_ads')} className="hover:text-white">
              {t(lang, 'navMyAds')}
            </button>
            <button type="button" onClick={() => openQrPayPage()} className="hover:text-white">
              {t(lang, 'payQrBtn')}
            </button>
            <button type="button" onClick={() => navigateTo('shops')} className="hover:text-white">
              {t(lang, 'navShops')}
            </button>
            <button
              type="button"
              onClick={() => {
                setView('admin');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="hover:text-[#E5C158]"
            >
              {t(lang, 'adminPanelLink')}
            </button>
            <div className="inline-flex items-center rounded-lg bg-white/10 p-0.5">
              <button
                type="button"
                onClick={() => setLang('ru')}
                className={`px-2.5 py-1 rounded-md font-bold ${
                  lang === 'ru' ? 'gold-gradient text-[#0B1426]' : 'text-slate-300'
                }`}
              >
                RU
              </button>
              <button
                type="button"
                onClick={() => setLang('ky')}
                className={`px-2.5 py-1 rounded-md font-bold ${
                  lang === 'ky' ? 'gold-gradient text-[#0B1426]' : 'text-slate-300'
                }`}
              >
                KY
              </button>
            </div>
          </div>
        </div>
      </footer>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Мобильная навигация"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 h-14 bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-5 items-center"
      >
        <button
          type="button"
          onClick={() => navigateTo('home')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
            view === 'home' ? 'text-[#0B1426]' : 'text-slate-500'
          }`}
        >
          <Home className="w-4 h-4" />
          <span>{t(lang, 'navCatalog')}</span>
        </button>
        <button
          type="button"
          onClick={() => navigateTo('my_ads')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
            view === 'my_ads' ? 'text-[#0B1426]' : 'text-slate-500'
          }`}
        >
          <Megaphone className="w-4 h-4" />
          <span>Моя рекл.</span>
        </button>
        <button
          type="button"
          onClick={openPostAdFlow}
          className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold text-[#9A7411]"
        >
          <PlusSquare className="w-5 h-5 text-[#D4AF37]" />
          <span>Подать</span>
        </button>
        <button
          type="button"
          onClick={() => navigateTo('shops')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
            view === 'shops' ? 'text-[#0B1426]' : 'text-slate-500'
          }`}
        >
          <Building2 className="w-4 h-4" />
          <span>{t(lang, 'navShops')}</span>
        </button>
        <button
          type="button"
          onClick={() => navigateTo('account')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
            view === 'account' ? 'text-[#0B1426]' : 'text-slate-500'
          }`}
        >
          <UserIcon className="w-4 h-4" />
          <span>{currentUser ? t(lang, 'navAccount') : t(lang, 'navLogin')}</span>
        </button>
      </nav>

      <OfflineIndicator />

      {toast && (
        <div className="fixed bottom-20 md:bottom-5 right-5 z-50 px-5 py-3 rounded-xl bg-[#0B1426] text-white text-sm font-medium shadow-2xl border border-[#D4AF37]/50">
          {toast}
        </div>
      )}

      {authModalOpen && (
        <AuthModal
          lang={lang}
          onClose={() => {
            setAuthModalOpen(false);
            setPostAuthTarget(null);
          }}
          onAuthenticated={(user) => {
            setCurrentUser(user);
            setAuthModalOpen(false);
            fetchFavorites();
            showToast(`Добро пожаловать в DRUZHBA, ${user.name}!`);
            if (postAuthTarget) {
              setView(postAuthTarget);
              setPostAuthTarget(null);
            }
          }}
        />
      )}

      {listingModalOpen && currentUser && (
        <ListingFormModal
          lang={lang}
          user={currentUser}
          shops={shops}
          categories={categories}
          initialListing={editingListing}
          onClose={() => {
            setListingModalOpen(false);
            setEditingListing(null);
          }}
          onSaved={(saved, paymentPrompt) => {
            setListingModalOpen(false);
            setEditingListing(null);
            setMyAdsRefreshKey((k) => k + 1);
            fetchListings();
            fetchPlatformCollections();
            if (activeListing && activeListing.id === saved.id) {
              handleOpenListing(saved.id);
            }
            if (paymentPrompt?.requiresPayment && paymentPrompt.selectedTariff) {
              setPromoteTarget({
                type: 'listing',
                id: saved.id,
                title: saved.title,
                initialPlanId: paymentPrompt.selectedTariff.id,
              });
              showToast('Реклама создана. Завершите оплату для запуска.');
            } else {
              showToast(editingListing ? 'Реклама обновлена!' : 'Реклама опубликована!');
            }
          }}
        />
      )}

      {promoteTarget && (
        <PromotePaymentModal
          lang={lang}
          targetType={promoteTarget.type}
          targetId={promoteTarget.id}
          targetTitle={promoteTarget.title}
          initialPlanId={promoteTarget.initialPlanId}
          onClose={() => setPromoteTarget(null)}
          onSuccess={() => {
            setPromoteTarget(null);
            setMyAdsRefreshKey((k) => k + 1);
            fetchListings();
            fetchPlatformCollections();
            if (activeListing) handleOpenListing(activeListing.id);
            showToast('Услуга DRUZHBA активирована!');
          }}
          onOpenQrPay={(type, id, planId) => openQrPayPage(type, id, planId)}
        />
      )}
    </div>
  );
}
