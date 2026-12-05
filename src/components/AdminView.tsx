import React, { useEffect, useState } from 'react';
import {
  Shield,
  Users,
  Package,
  Store,
  Crown,
  Ban,
  CheckCircle2,
  Trash2,
  LogOut,
  Flag,
  FolderKanban,
  Eye,
  Sliders,
  QrCode,
  AlertTriangle,
  ExternalLink,
  X,
} from 'lucide-react';
import { REGIONS, type Lang, type TariffDef, getRegionLabel } from '../shared/constants';
import type { AdminOverview, Listing } from '../types';
import { apiRequest, formatDateShort, formatPrice, setMemoryAdminToken } from '../lib/api';
import { t } from '../i18n/translations';

interface AdminViewProps {
  lang: Lang;
  onAdminChanged: (isAdmin: boolean) => void;
  onDataMutated: () => void;
}

export const AdminView: React.FC<AdminViewProps> = ({ lang, onAdminChanged, onDataMutated }) => {
  const [status, setStatus] = useState<{ isAdmin: boolean; needsBootstrap: boolean } | null>(null);
  const [passcode, setPasscode] = useState('');
  const [error, setError] = useState('');
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [tab, setTab] = useState<
    'listings' | 'tariffs' | 'payments' | 'ads' | 'users' | 'shops' | 'categories' | 'reports'
  >('listings');

  // Listings filter & inspection
  const [listingFilter, setListingFilter] = useState<'all' | 'active' | 'pending_payment' | 'moderation' | 'disabled'>('all');
  const [listingQuery, setListingQuery] = useState('');
  const [inspectingListing, setInspectingListing] = useState<Listing | null>(null);
  const [violationNote, setViolationNote] = useState('');

  // Tariffs inline edit state
  const [tariffEdits, setTariffEdits] = useState<Record<string, { priceKgs: number; days: number; ruTitle: string; isActive: number }>>({});
  const [tariffSavedId, setTariffSavedId] = useState('');

  // Payments filter & manual admin bank verification
  const [paymentFilter, setPaymentFilter] = useState<'all' | 'paid' | 'pending'>('all');
  const [bankRefMap, setBankRefMap] = useState<Record<number, string>>({});

  // QR settings form
  const [qrProviderName, setQrProviderName] = useState('');
  const [qrMerchantId, setQrMerchantId] = useState('');
  const [qrPayloadTemplate, setQrPayloadTemplate] = useState('');
  const [gatewayMsg, setGatewayMsg] = useState('');

  // New official ad form
  const [adCompany, setAdCompany] = useState('');
  const [adTitle, setAdTitle] = useState('');
  const [adSubtitle, setAdSubtitle] = useState('');
  const [adPlacement, setAdPlacement] = useState('catalog_ribbon');
  const [adRegion, setAdRegion] = useState('all');

  // New category form
  const [catId, setCatId] = useState('');
  const [catRu, setCatRu] = useState('');
  const [catKy, setCatKy] = useState('');

  async function refreshStatus() {
    const s = await apiRequest<{ isAdmin: boolean; needsBootstrap: boolean }>('/api/v1/admin/status');
    setStatus(s);
    onAdminChanged(s.isAdmin);
    if (s.isAdmin) {
      const data = await apiRequest<AdminOverview>('/api/v1/admin/overview');
      setOverview(data);

      const editMap: Record<string, { priceKgs: number; days: number; ruTitle: string; isActive: number }> = {};
      data.tariffs.forEach((tf) => {
        editMap[tf.id] = {
          priceKgs: tf.priceKgs,
          days: tf.days,
          ruTitle: tf.ruTitle,
          isActive: tf.isActive ?? 1,
        };
      });
      setTariffEdits(editMap);
      setQrProviderName(data.gatewayConfig.qrProviderName);
      setQrMerchantId(data.gatewayConfig.qrMerchantId);
      setQrPayloadTemplate(data.gatewayConfig.qrPayloadTemplate || '');
    }
  }

  useEffect(() => {
    refreshStatus().catch(() => {});
  }, []);

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const endpoint = status?.needsBootstrap ? '/api/v1/admin/bootstrap' : '/api/v1/admin/login';
      const res = await apiRequest<{ ok: boolean; adminToken?: string }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ passcode }),
      });
      if (res.adminToken) setMemoryAdminToken(res.adminToken);
      setPasscode('');
      await refreshStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка входа');
    }
  }

  async function handleLogoutAdmin() {
    await apiRequest('/api/v1/admin/logout', { method: 'POST' });
    setMemoryAdminToken('');
    setOverview(null);
    await refreshStatus();
  }

  async function toggleUserBan(userId: number, currentBanned: number, role: string) {
    await apiRequest(`/api/v1/admin/users/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify({ is_banned: currentBanned ? 0 : 1, role }),
    });
    await refreshStatus();
    onDataMutated();
  }

  async function updateListingAdmin(
    id: number,
    patch: Partial<{ status: string; moderation_note: string; is_vip: number; is_highlighted: number; is_home_featured: number }>
  ) {
    await apiRequest(`/api/v1/admin/listings/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    await refreshStatus();
    onDataMutated();
  }

  async function deleteListing(id: number) {
    await apiRequest(`/api/v1/admin/listings/${id}`, { method: 'DELETE' });
    await refreshStatus();
    onDataMutated();
  }

  async function handleSaveTariff(tf: TariffDef) {
    const draft = tariffEdits[tf.id];
    if (!draft) return;
    await apiRequest(`/api/v1/admin/tariffs/${tf.id}`, {
      method: 'PATCH',
      body: JSON.stringify(draft),
    });
    setTariffSavedId(tf.id);
    setTimeout(() => setTariffSavedId(''), 2000);
    await refreshStatus();
    onDataMutated();
  }

  async function handleAdminVerifyPayment(paymentId: number) {
    const txRef = (bankRefMap[paymentId] || '').trim();
    if (txRef.length < 3) return;
    await apiRequest(`/api/v1/admin/payments/${paymentId}/verify`, {
      method: 'POST',
      body: JSON.stringify({ txRef }),
    });
    await refreshStatus();
    onDataMutated();
  }

  async function handleSaveGatewaySettings(e: React.FormEvent) {
    e.preventDefault();
    await apiRequest('/api/v1/admin/payment-settings', {
      method: 'PATCH',
      body: JSON.stringify({ qrProviderName, qrMerchantId, qrPayloadTemplate }),
    });
    setGatewayMsg('Настройки QR-шлюза сохранены');
    setTimeout(() => setGatewayMsg(''), 2500);
    await refreshStatus();
  }

  async function toggleShopVerified(id: number, current: number) {
    await apiRequest(`/api/v1/admin/shops/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ is_verified: current ? 0 : 1 }),
    });
    await refreshStatus();
    onDataMutated();
  }

  async function updateAdAdmin(id: number, patch: { status?: string; placement?: string }) {
    await apiRequest(`/api/v1/admin/ads/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    await refreshStatus();
    onDataMutated();
  }

  async function deleteAd(id: number) {
    await apiRequest(`/api/v1/admin/ads/${id}`, { method: 'DELETE' });
    await refreshStatus();
    onDataMutated();
  }

  async function handleCreateAdminAd(e: React.FormEvent) {
    e.preventDefault();
    await apiRequest('/api/v1/admin/ads', {
      method: 'POST',
      body: JSON.stringify({
        company_name: adCompany,
        title: adTitle,
        subtitle: adSubtitle,
        placement: adPlacement,
        region: adRegion,
      }),
    });
    setAdCompany('');
    setAdTitle('');
    setAdSubtitle('');
    await refreshStatus();
    onDataMutated();
  }

  async function handleCreateCategory(e: React.FormEvent) {
    e.preventDefault();
    await apiRequest('/api/v1/admin/categories', {
      method: 'POST',
      body: JSON.stringify({ id: catId, ru: catRu, ky: catKy || catRu }),
    });
    setCatId('');
    setCatRu('');
    setCatKy('');
    await refreshStatus();
    onDataMutated();
  }

  async function toggleCategoryActive(id: string, current: number) {
    await apiRequest(`/api/v1/admin/categories/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ is_active: current ? 0 : 1 }),
    });
    await refreshStatus();
    onDataMutated();
  }

  async function resolveReport(id: number, statusVal: 'resolved' | 'dismissed') {
    await apiRequest(`/api/v1/admin/reports/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: statusVal }),
    });
    await refreshStatus();
  }

  if (!status) {
    return <div className="max-w-md mx-auto py-16 text-center text-slate-500">Загрузка...</div>;
  }

  if (!status.isAdmin) {
    return (
      <div className="max-w-md mx-auto px-4 py-16">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-lg overflow-hidden">
          <div className="p-6 navy-gradient text-white flex items-center gap-3">
            <Shield className="w-6 h-6 text-[#E5C158]" />
            <h1 className="text-lg font-bold">
              {status.needsBootstrap ? t(lang, 'adminClaimTitle') : t(lang, 'adminLoginTitle')}
            </h1>
          </div>
          <form onSubmit={handleAuthSubmit} className="p-6 space-y-4">
            {status.needsBootstrap && (
              <p className="text-xs text-slate-600 leading-relaxed">{t(lang, 'adminClaimDesc')}</p>
            )}
            {error && <div className="p-3 rounded-xl bg-red-50 text-red-700 text-sm">{error}</div>}
            <input
              type="password"
              required
              minLength={6}
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              placeholder={t(lang, 'adminPassPlaceholder')}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
            />
            <button
              type="submit"
              className="w-full min-h-[44px] rounded-xl gold-gradient text-[#0B1426] font-bold text-sm"
            >
              {t(lang, 'adminEnterBtn')}
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (!overview) return null;

  const filteredListings = overview.listings.filter((item) => {
    if (listingFilter !== 'all' && item.status !== listingFilter) return false;
    if (listingQuery.trim()) {
      const q = listingQuery.toLowerCase();
      return (
        item.title.toLowerCase().includes(q) ||
        (item.seller_name || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const filteredPayments = overview.payments.filter((p) => {
    if (paymentFilter !== 'all' && p.status !== paymentFilter) return false;
    return true;
  });

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="rounded-2xl navy-gradient text-white p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Shield className="w-7 h-7 text-[#E5C158]" />
          <h1 className="font-display text-2xl font-bold">{t(lang, 'adminTitle')}</h1>
        </div>
        <button
          type="button"
          onClick={handleLogoutAdmin}
          className="px-4 py-2 rounded-xl border border-white/20 hover:bg-white/10 text-xs font-semibold inline-flex items-center gap-1.5"
        >
          <LogOut className="w-4 h-4" />
          <span>{t(lang, 'logoutBtn')}</span>
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        {[
          ['Рекламодатели', overview.stats.usersCount, Users],
          ['Вся реклама', overview.stats.listingsCount, Package],
          ['Компании', overview.stats.shopsCount, Store],
          ['Просмотры', overview.stats.totalViews, Eye],
          ['Жалобы', overview.stats.openReportsCount, Flag],
          ['Доход (сом)', overview.stats.revenueKgs, Crown],
        ].map(([label, val, Icon]) => {
          const IconComp = Icon as React.ComponentType<{ className?: string }>;
          return (
            <div key={String(label)} className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="flex items-center justify-between text-slate-500 text-xs mb-1">
                <span>{String(label)}</span>
                <IconComp className="w-4 h-4 text-[#B58E22]" />
              </div>
              <p className="font-mono text-2xl font-bold text-[#0B1426] tabular-nums">
                {new Intl.NumberFormat('ru-RU').format(Number(val))}
              </p>
            </div>
          );
        })}
      </div>

      {/* Navigation Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {(
          [
            ['listings', 'Реклама и модерация'],
            ['tariffs', 'Тарифы и цены'],
            ['payments', `Платежи и доходы (${overview.stats.paidPaymentsCount})`],
            ['ads', 'Рекламные места и баннеры'],
            ['users', 'Пользователи'],
            ['shops', 'Компании'],
            ['categories', 'Категории'],
            ['reports', `Жалобы (${overview.stats.openReportsCount})`],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 ${
              tab === k ? 'bg-[#0B1426] text-white' : 'bg-white border border-slate-200 text-slate-700'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'listings' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['all', 'Все'],
                  ['active', 'Активные'],
                  ['pending_payment', 'Ожидают оплаты'],
                  ['moderation', 'На проверке'],
                  ['disabled', 'Отключённые (нарушение)'],
                ] as const
              ).map(([stKey, stLabel]) => (
                <button
                  key={stKey}
                  type="button"
                  onClick={() => setListingFilter(stKey)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                    listingFilter === stKey ? 'bg-[#0B1426] text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {stLabel}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={listingQuery}
              onChange={(e) => setListingQuery(e.target.value)}
              placeholder="Поиск по названию или автору..."
              className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs w-64"
            />
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="py-3 px-4">ID</th>
                  <th className="py-3 px-4">Реклама</th>
                  <th className="py-3 px-4">Автор</th>
                  <th className="py-3 px-4">Цена</th>
                  <th className="py-3 px-4">Статус / Места</th>
                  <th className="py-3 px-4">Управление</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredListings.map((item) => (
                  <tr key={item.id}>
                    <td className="py-3 px-4 font-mono tabular-nums">#{item.id}</td>
                    <td className="py-3 px-4 max-w-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setInspectingListing(item);
                          setViolationNote(item.moderation_note || 'Нарушение правил платформы DRUZHBA');
                        }}
                        className="font-semibold text-[#0B1426] hover:underline text-left truncate block max-w-[230px]"
                      >
                        {item.title}
                      </button>
                      <span className="text-xs text-slate-400 tabular-nums">
                        {item.views} просм. · {item.clicks || 0} перех.
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">{item.seller_name}</td>
                    <td className="py-3 px-4 font-mono tabular-nums">{formatPrice(item.price, item.currency)}</td>
                    <td className="py-3 px-4 text-xs">
                      <span className={item.status === 'disabled' ? 'text-red-700 font-bold' : 'font-medium'}>
                        {item.status}
                      </span>
                      {item.is_vip ? ' · VIP' : ''}
                      {item.is_home_featured ? ' · Главная' : ''}
                    </td>
                    <td className="py-3 px-4 flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setInspectingListing(item);
                          setViolationNote(item.moderation_note || 'Нарушение правил платформы DRUZHBA');
                        }}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-medium"
                      >
                        Проверить
                      </button>
                      <button
                        type="button"
                        onClick={() => updateListingAdmin(item.id, { is_vip: item.is_vip ? 0 : 1 })}
                        className="px-2.5 py-1 rounded-lg bg-[#D4AF37]/15 text-[#0B1426] text-xs font-semibold"
                      >
                        {item.is_vip ? 'Снять VIP' : 'VIP'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateListingAdmin(item.id, { is_home_featured: item.is_home_featured ? 0 : 1 })
                        }
                        className="px-2.5 py-1 rounded-lg bg-slate-100 text-[#0B1426] text-xs font-semibold"
                      >
                        {item.is_home_featured ? 'С главной' : 'На главную'}
                      </button>
                      {item.status !== 'disabled' ? (
                        <button
                          type="button"
                          onClick={() =>
                            updateListingAdmin(item.id, {
                              status: 'disabled',
                              moderation_note: 'Отключено администратором за нарушение правил',
                            })
                          }
                          className="px-2.5 py-1 rounded-lg bg-red-50 text-red-700 text-xs font-semibold"
                        >
                          Отключить
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => updateListingAdmin(item.id, { status: 'active', moderation_note: '' })}
                          className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-semibold"
                        >
                          Включить
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => deleteListing(item.id)}
                        className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg"
                        aria-label="Удалить"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'tariffs' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-5">
          <div className="flex items-center gap-2">
            <Sliders className="w-5 h-5 text-[#B58E22]" />
            <h2 className="text-lg font-bold text-[#0B1426]">Управление тарифами и стоимостью размещения</h2>
          </div>
          <div className="space-y-3">
            {overview.tariffs.map((tf) => {
              const draft = tariffEdits[tf.id] || {
                priceKgs: tf.priceKgs,
                days: tf.days,
                ruTitle: tf.ruTitle,
                isActive: tf.isActive ?? 1,
              };
              return (
                <div
                  key={tf.id}
                  className="p-4 rounded-xl border border-slate-200 grid grid-cols-1 lg:grid-cols-12 gap-3 items-center"
                >
                  <div className="lg:col-span-4">
                    <p className="text-xs font-mono text-slate-400">{tf.id} · {tf.targetType}</p>
                    <input
                      type="text"
                      value={draft.ruTitle}
                      onChange={(e) =>
                        setTariffEdits((prev) => ({ ...prev, [tf.id]: { ...draft, ruTitle: e.target.value } }))
                      }
                      className="w-full mt-1 px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-semibold"
                    />
                  </div>
                  <div className="lg:col-span-2">
                    <label className="block text-[11px] text-slate-500 mb-0.5">Цена (сом)</label>
                    <input
                      type="number"
                      min={0}
                      value={draft.priceKgs}
                      onChange={(e) =>
                        setTariffEdits((prev) => ({
                          ...prev,
                          [tf.id]: { ...draft, priceKgs: Number(e.target.value) },
                        }))
                      }
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
                    />
                  </div>
                  <div className="lg:col-span-2">
                    <label className="block text-[11px] text-slate-500 mb-0.5">Срок (дней)</label>
                    <input
                      type="number"
                      min={1}
                      value={draft.days}
                      onChange={(e) =>
                        setTariffEdits((prev) => ({ ...prev, [tf.id]: { ...draft, days: Number(e.target.value) } }))
                      }
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
                    />
                  </div>
                  <div className="lg:col-span-2 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setTariffEdits((prev) => ({
                          ...prev,
                          [tf.id]: { ...draft, isActive: draft.isActive ? 0 : 1 },
                        }))
                      }
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                        draft.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {draft.isActive ? 'Включён' : 'Отключён'}
                    </button>
                  </div>
                  <div className="lg:col-span-2 flex justify-end">
                    <button
                      type="button"
                      onClick={() => handleSaveTariff(tf)}
                      className="px-4 py-2 rounded-xl gold-gradient text-[#0B1426] font-bold text-xs"
                    >
                      {tariffSavedId === tf.id ? 'Сохранено' : 'Сохранить'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'payments' && (
        <div className="space-y-6">
          {/* Revenue Analytics */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-5">
              <p className="text-xs text-slate-500">Общий доход от рекламы</p>
              <p className="font-mono text-2xl font-bold text-[#0B1426] tabular-nums mt-1">
                {new Intl.NumberFormat('ru-RU').format(overview.stats.revenueKgs)} сом
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-5">
              <p className="text-xs text-slate-500">Успешных платежей</p>
              <p className="font-mono text-2xl font-bold text-emerald-700 tabular-nums mt-1">
                {overview.stats.paidPaymentsCount}
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-5">
              <p className="text-xs text-slate-500">Ожидают оплаты</p>
              <p className="font-mono text-2xl font-bold text-amber-700 tabular-nums mt-1">
                {overview.stats.pendingPaymentsCount}
              </p>
            </div>
          </div>

          {overview.revenueByPlan.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <h3 className="text-sm font-bold text-[#0B1426]">Доходы по тарифам</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {overview.revenueByPlan.map((rp) => (
                  <div key={rp.plan_id} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                    <p className="text-xs font-semibold text-[#0B1426] truncate">{rp.tariff_title}</p>
                    <p className="font-mono text-lg font-bold text-[#9A7411] tabular-nums mt-1">
                      {new Intl.NumberFormat('ru-RU').format(rp.total_kgs)} сом
                    </p>
                    <p className="text-[11px] text-slate-500 tabular-nums">{rp.orders} оплат</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Gateway & QR Integration Panel */}
          <form onSubmit={handleSaveGatewaySettings} className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-bold text-[#0B1426] flex items-center gap-2">
                <QrCode className="w-5 h-5 text-[#B58E22]" />
                <span>Настройка платёжных шлюзов и QR-оплаты</span>
              </h3>
              <div className="flex items-center gap-3 text-xs">
                <span className={overview.gatewayConfig.stripeEnabled ? 'text-emerald-700 font-semibold' : 'text-slate-500'}>
                  Stripe: {overview.gatewayConfig.stripeEnabled ? 'Подключён' : 'Не задан STRIPE_SECRET_KEY'}
                </span>
                <span aria-hidden="true">·</span>
                <span className={overview.gatewayConfig.qrGatewayConfigured ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                  QR-шлюз: {overview.gatewayConfig.qrGatewayConfigured ? 'Активен' : 'Ожидает реквизиты'}
                </span>
              </div>
            </div>
            {gatewayMsg && <div className="p-3 rounded-xl bg-emerald-50 text-emerald-700 text-xs font-semibold">{gatewayMsg}</div>}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Провайдер QR</label>
                <input
                  type="text"
                  value={qrProviderName}
                  onChange={(e) => setQrProviderName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">ID мерчанта (QR_MERCHANT_ID)</label>
                <input
                  type="text"
                  value={qrMerchantId}
                  onChange={(e) => setQrMerchantId(e.target.value)}
                  placeholder="Будет задан при подключении"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Шаблон QR-строки</label>
                <input
                  type="text"
                  value={qrPayloadTemplate}
                  onChange={(e) => setQrPayloadTemplate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-xs text-slate-500">
                Webhook для автоподтверждения QR-оплаты: <code className="font-mono text-[#0B1426]">{overview.gatewayConfig.qrWebhookEndpoint}</code> (требуется <code className="font-mono">QR_PROVIDER_WEBHOOK_SECRET</code>).
              </p>
              <button type="submit" className="px-4 py-2 rounded-xl bg-[#0B1426] text-white text-xs font-semibold">
                Сохранить реквизиты QR
              </button>
            </div>
          </form>

          {/* Payments Table */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <div className="p-4 border-b border-slate-200 flex items-center gap-2">
              {(['all', 'paid', 'pending'] as const).map((pf) => (
                <button
                  key={pf}
                  type="button"
                  onClick={() => setPaymentFilter(pf)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                    paymentFilter === pf ? 'bg-[#0B1426] text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {pf === 'all' ? 'Все платежи' : pf === 'paid' ? 'Оплаченные' : 'Ожидают подтверждения'}
                </button>
              ))}
            </div>
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="py-3 px-4">Заказ / Чек</th>
                  <th className="py-3 px-4">Пользователь</th>
                  <th className="py-3 px-4">Услуга</th>
                  <th className="py-3 px-4">Сумма</th>
                  <th className="py-3 px-4">Статус</th>
                  <th className="py-3 px-4">Дата</th>
                  <th className="py-3 px-4">Сверка банка</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPayments.map((p) => (
                  <tr key={p.id}>
                    <td className="py-3 px-4 font-mono text-xs tabular-nums">
                      {p.receipt_number || p.provider_session_id || `#${p.id}`}
                    </td>
                    <td className="py-3 px-4 text-xs">{p.user_name} ({p.user_email})</td>
                    <td className="py-3 px-4 text-xs">{p.tariff_title || p.plan_id}</td>
                    <td className="py-3 px-4 font-mono tabular-nums font-semibold">{p.amount_kgs} сом</td>
                    <td className="py-3 px-4 text-xs font-semibold">
                      <span className={p.status === 'paid' ? 'text-emerald-700' : 'text-amber-700'}>
                        {p.status === 'paid' ? 'Оплачено' : 'Ожидает'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500">{formatDateShort(p.paid_at || p.created_at)}</td>
                    <td className="py-3 px-4">
                      {p.status === 'pending' ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            placeholder="№ транзакции"
                            value={bankRefMap[p.id] || ''}
                            onChange={(e) => setBankRefMap((prev) => ({ ...prev, [p.id]: e.target.value }))}
                            className="w-28 px-2 py-1 rounded-lg border border-slate-300 text-xs font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => handleAdminVerifyPayment(p.id)}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                          >
                            Подтвердить
                          </button>
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">{p.verification_source || 'verified'}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'ads' && (
        <div className="space-y-6">
          <form onSubmit={handleCreateAdminAd} className="bg-white rounded-2xl border border-slate-200 p-5 grid grid-cols-1 sm:grid-cols-6 gap-3 items-end">
            <input
              type="text"
              required
              placeholder="Компания"
              value={adCompany}
              onChange={(e) => setAdCompany(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <input
              type="text"
              required
              placeholder="Заголовок баннера"
              value={adTitle}
              onChange={(e) => setAdTitle(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <input
              type="text"
              placeholder="Подзаголовок"
              value={adSubtitle}
              onChange={(e) => setAdSubtitle(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <select
              value={adPlacement}
              onChange={(e) => setAdPlacement(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
            >
              <option value="catalog_ribbon">Лента каталога</option>
              <option value="hero_partner">Партнёрский блок</option>
              <option value="sidebar_spotlight">Боковой блок</option>
            </select>
            <select
              value={adRegion}
              onChange={(e) => setAdRegion(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
            >
              <option value="all">{t(lang, 'allRegions')}</option>
              {REGIONS.map((r) => (
                <option key={r.id} value={r.id}>
                  {r[lang]}
                </option>
              ))}
            </select>
            <button type="submit" className="px-4 py-2 rounded-xl gold-gradient text-[#0B1426] font-bold text-sm">
              Добавить баннер
            </button>
          </form>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="py-3 px-4">Компания</th>
                  <th className="py-3 px-4">Заголовок</th>
                  <th className="py-3 px-4">Место</th>
                  <th className="py-3 px-4">Клики</th>
                  <th className="py-3 px-4">Статус</th>
                  <th className="py-3 px-4">Действия</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {overview.ads.map((ad) => (
                  <tr key={ad.id}>
                    <td className="py-3 px-4 font-semibold">{ad.company_name}</td>
                    <td className="py-3 px-4">{ad.title}</td>
                    <td className="py-3 px-4 text-xs">
                      <select
                        value={ad.placement}
                        onChange={(e) => updateAdAdmin(ad.id, { placement: e.target.value })}
                        className="px-2 py-1 rounded-lg border border-slate-200 text-xs bg-white"
                      >
                        <option value="hero_partner">Партнёрский блок</option>
                        <option value="catalog_ribbon">Лента каталога</option>
                        <option value="sidebar_spotlight">Боковой блок</option>
                      </select>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums">{ad.clicks}</td>
                    <td className="py-3 px-4 text-xs font-semibold">
                      {ad.is_active ? 'Активен' : ad.status === 'disabled' ? 'Отключён' : 'Ожидает оплаты'}
                    </td>
                    <td className="py-3 px-4 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => updateAdAdmin(ad.id, { status: ad.is_active ? 'disabled' : 'active' })}
                        className="px-3 py-1 rounded-lg border border-slate-200 text-xs font-medium"
                      >
                        {ad.is_active ? 'Отключить' : 'Активировать'}
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteAd(ad.id)}
                        className="p-1.5 text-red-600 rounded-lg hover:bg-red-50"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'users' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th className="py-3 px-4">ID</th>
                <th className="py-3 px-4">Имя</th>
                <th className="py-3 px-4">Email</th>
                <th className="py-3 px-4">Регион</th>
                <th className="py-3 px-4">Статус</th>
                <th className="py-3 px-4">Действия</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {overview.users.map((u) => (
                <tr key={u.id}>
                  <td className="py-3 px-4 font-mono tabular-nums">#{u.id}</td>
                  <td className="py-3 px-4 font-semibold">{u.name}</td>
                  <td className="py-3 px-4 text-xs text-slate-600">{u.email}</td>
                  <td className="py-3 px-4 text-xs">{getRegionLabel(u.region, lang)}</td>
                  <td className="py-3 px-4 text-xs font-semibold">
                    {u.is_banned ? 'Заблокирован' : 'Активен'}
                  </td>
                  <td className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => toggleUserBan(u.id, u.is_banned, u.role)}
                      className="px-3 py-1 rounded-lg border border-slate-200 text-xs font-medium inline-flex items-center gap-1"
                    >
                      {u.is_banned ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> : <Ban className="w-3.5 h-3.5 text-red-600" />}
                      <span>{u.is_banned ? 'Разблокировать' : 'Заблокировать'}</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'shops' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th className="py-3 px-4">Компания</th>
                <th className="py-3 px-4">Владелец</th>
                <th className="py-3 px-4">Регион</th>
                <th className="py-3 px-4">Верификация</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {overview.shops.map((s) => (
                <tr key={s.id}>
                  <td className="py-3 px-4 font-semibold">{s.name}</td>
                  <td className="py-3 px-4 text-xs">{s.owner_name}</td>
                  <td className="py-3 px-4 text-xs">{getRegionLabel(s.region, lang)}</td>
                  <td className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => toggleShopVerified(s.id, s.is_verified)}
                      className="px-3 py-1 rounded-lg bg-[#D4AF37]/15 text-xs font-semibold"
                    >
                      {s.is_verified ? 'Верифицирован' : 'Подтвердить'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'categories' && (
        <div className="space-y-6">
          <form onSubmit={handleCreateCategory} className="bg-white rounded-2xl border border-slate-200 p-5 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
            <input
              type="text"
              required
              placeholder="Код (например, beauty)"
              value={catId}
              onChange={(e) => setCatId(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono"
            />
            <input
              type="text"
              required
              placeholder="Название (RU)"
              value={catRu}
              onChange={(e) => setCatRu(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <input
              type="text"
              placeholder="Аталышы (KY)"
              value={catKy}
              onChange={(e) => setCatKy(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <button type="submit" className="px-4 py-2 rounded-xl gold-gradient text-[#0B1426] font-bold text-sm inline-flex items-center justify-center gap-1.5">
              <FolderKanban className="w-4 h-4" />
              <span>Добавить категорию</span>
            </button>
          </form>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="py-3 px-4">Код</th>
                  <th className="py-3 px-4">Русский</th>
                  <th className="py-3 px-4">Кыргызча</th>
                  <th className="py-3 px-4">Статус</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {overview.categories.map((c) => (
                  <tr key={c.id}>
                    <td className="py-3 px-4 font-mono text-xs">{c.id}</td>
                    <td className="py-3 px-4 font-medium">{c.ru}</td>
                    <td className="py-3 px-4">{c.ky}</td>
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => toggleCategoryActive(c.id, c.is_active)}
                        className="px-3 py-1 rounded-lg border border-slate-200 text-xs font-semibold"
                      >
                        {c.is_active ? 'Активна' : 'Скрыта'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'reports' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th className="py-3 px-4">Объявление</th>
                <th className="py-3 px-4">Причина</th>
                <th className="py-3 px-4">Автор жалобы</th>
                <th className="py-3 px-4">Статус</th>
                <th className="py-3 px-4">Действия</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {overview.reports.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-500 text-xs">
                    Открытых жалоб нет.
                  </td>
                </tr>
              ) : (
                overview.reports.map((r) => (
                  <tr key={r.id}>
                    <td className="py-3 px-4 font-semibold">{r.listing_title}</td>
                    <td className="py-3 px-4 text-xs">
                      <p className="font-medium">{r.reason}</p>
                      {r.details && <p className="text-slate-500">{r.details}</p>}
                    </td>
                    <td className="py-3 px-4 text-xs">{r.reporter_name || 'Пользователь'}</td>
                    <td className="py-3 px-4 text-xs font-semibold">{r.status}</td>
                    <td className="py-3 px-4 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => resolveReport(r.id, 'resolved')}
                        className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 text-xs font-semibold"
                      >
                        Решено
                      </button>
                      <button
                        type="button"
                        onClick={() => resolveReport(r.id, 'dismissed')}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs"
                      >
                        Отклонить
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Material Inspection & Violation Disablement Modal */}
      {inspectingListing && (
        <div className="fixed inset-0 z-50 bg-[#070E1C]/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-xl shadow-2xl overflow-hidden my-auto max-h-[92vh] flex flex-col">
            <div className="px-6 py-4 navy-gradient text-white flex items-center justify-between">
              <h2 className="text-base font-bold">Проверка рекламных материалов #{inspectingListing.id}</h2>
              <button
                type="button"
                onClick={() => setInspectingListing(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4 overflow-y-auto">
              <div>
                <h3 className="font-bold text-lg text-[#0B1426]">{inspectingListing.title}</h3>
                <p className="text-xs text-slate-500 mt-1">
                  Автор: {inspectingListing.seller_name} · Статус: {inspectingListing.status}
                </p>
              </div>
              <p className="text-sm text-slate-700 whitespace-pre-line">{inspectingListing.description}</p>
              {inspectingListing.images?.length > 0 && (
                <div className="grid grid-cols-3 gap-2">
                  {inspectingListing.images.map((url, idx) => (
                    <img key={idx} src={url} alt="" className="rounded-lg aspect-[4/3] object-cover border border-slate-200" />
                  ))}
                </div>
              )}
              {(inspectingListing.instagram_url || inspectingListing.website_url) && (
                <div className="flex flex-wrap gap-3 text-xs">
                  {inspectingListing.instagram_url && (
                    <span className="inline-flex items-center gap-1 text-[#0B1426]">
                      <ExternalLink className="w-3.5 h-3.5" />
                      Instagram: {inspectingListing.instagram_url}
                    </span>
                  )}
                  {inspectingListing.website_url && (
                    <span className="inline-flex items-center gap-1 text-[#0B1426]">
                      <ExternalLink className="w-3.5 h-3.5" />
                      Сайт: {inspectingListing.website_url}
                    </span>
                  )}
                </div>
              )}

              <div className="pt-3 border-t border-slate-200 space-y-2.5">
                <label className="block text-xs font-semibold text-slate-600">
                  Причина отключения (если найдено нарушение)
                </label>
                <input
                  type="text"
                  value={violationNote}
                  onChange={(e) => setViolationNote(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={async () => {
                      await updateListingAdmin(inspectingListing.id, { status: 'active', moderation_note: '' });
                      setInspectingListing(null);
                    }}
                    className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold"
                  >
                    Одобрить и активировать
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await updateListingAdmin(inspectingListing.id, {
                        status: 'disabled',
                        moderation_note: violationNote || 'Нарушение правил платформы DRUZHBA',
                      });
                      setInspectingListing(null);
                    }}
                    className="px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>Отключить рекламу нарушителя</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
