import React, { useEffect, useState } from 'react';
import {
  Store,
  LogOut,
  Shield,
  Eye,
  MousePointerClick,
  Bell,
  FileText,
  QrCode,
  Megaphone,
} from 'lucide-react';
import { REGIONS, type Lang, getRegionLabel } from '../shared/constants';
import type { Listing, NotificationItem, PaymentRecord, Shop, User } from '../types';
import { apiRequest, formatDateShort, formatPrice } from '../lib/api';
import { t } from '../i18n/translations';
import { ReceiptModal } from './ReceiptModal';

interface AccountViewProps {
  lang: Lang;
  user: User;
  shops: Shop[];
  onUserUpdated: (user: User) => void;
  onLogout: () => void;
  onOpenMyAds: () => void;
  onOpenQrPay: () => void;
  onOpenFavorites: () => void;
  onPromoteShop: (shop: Shop) => void;
  onOpenShop: (shopId: number) => void;
  onOpenAdmin: () => void;
}

export const AccountView: React.FC<AccountViewProps> = ({
  lang,
  user,
  shops,
  onUserUpdated,
  onLogout,
  onOpenMyAds,
  onOpenQrPay,
  onOpenFavorites,
  onPromoteShop,
  onOpenShop,
  onOpenAdmin,
}) => {
  const [tab, setTab] = useState<'payments' | 'notifications' | 'shops' | 'profile'>('payments');
  const [myListings, setMyListings] = useState<Listing[]>([]);
  const [myPayments, setMyPayments] = useState<PaymentRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [selectedReceipt, setSelectedReceipt] = useState<PaymentRecord | null>(null);

  const [name, setName] = useState(user.name);
  const [phone, setPhone] = useState(user.phone);
  const [whatsapp, setWhatsapp] = useState(user.whatsapp);
  const [region, setRegion] = useState(user.region);
  const [profileMsg, setProfileMsg] = useState('');

  const myShops = shops.filter((s) => s.owner_id === user.id);
  const totalViews = myListings.reduce((acc, item) => acc + Number(item.views || 0), 0);
  const totalClicks = myListings.reduce((acc, item) => acc + Number(item.clicks || 0), 0);

  async function loadAccountData() {
    const [lRes, pRes, nRes] = await Promise.all([
      apiRequest<{ listings: Listing[] }>('/api/v1/listings?mine=1'),
      apiRequest<{ payments: PaymentRecord[] }>('/api/v1/payments/my'),
      apiRequest<{ notifications: NotificationItem[]; unreadCount: number }>('/api/v1/notifications'),
    ]);
    setMyListings(lRes.listings);
    setMyPayments(pRes.payments);
    setNotifications(nRes.notifications);
    setUnreadCount(nRes.unreadCount);
  }

  useEffect(() => {
    loadAccountData().catch(() => {});
  }, [user.id]);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    const res = await apiRequest<{ user: User }>('/api/v1/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify({ name, phone, whatsapp, region, avatar_url: user.avatar_url }),
    });
    onUserUpdated(res.user);
    setProfileMsg('Профиль обновлён');
  }

  async function handleMarkNotificationsRead() {
    await apiRequest('/api/v1/notifications/read-all', { method: 'POST' });
    setUnreadCount(0);
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="rounded-2xl navy-gradient text-white p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold">{user.name}</h1>
          <p className="text-sm text-slate-300 mt-1">
            {user.is_guest ? user.phone : user.email} · {getRegionLabel(user.region, lang)}
          </p>
          {Boolean(user.is_guest) && (
            <p className="text-xs text-slate-400 mt-2 max-w-md">
              Вы разместили рекламу без регистрации. Ваши объявления привязаны к этому браузеру.
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenMyAds}
            className="px-4 py-2 rounded-xl gold-gradient text-[#0B1426] text-xs font-bold inline-flex items-center gap-1.5"
          >
            <Megaphone className="w-4 h-4" />
            <span>{t(lang, 'navMyAds')}</span>
          </button>
          <button
            type="button"
            onClick={onOpenQrPay}
            className="px-4 py-2 rounded-xl border border-[#D4AF37]/50 text-[#E5C158] hover:bg-white/10 text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <QrCode className="w-4 h-4" />
            <span>{t(lang, 'payQrBtn')}</span>
          </button>
          <button
            type="button"
            onClick={onOpenFavorites}
            className="px-4 py-2 rounded-xl border border-white/20 hover:bg-white/10 text-xs font-semibold"
          >
            {t(lang, 'navFavorites')}
          </button>
          <button
            type="button"
            onClick={onOpenAdmin}
            className="px-4 py-2 rounded-xl border border-white/20 hover:bg-white/10 text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Shield className="w-4 h-4 text-[#E5C158]" />
            <span>{t(lang, 'adminPanelLink')}</span>
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="px-4 py-2 rounded-xl border border-white/20 hover:bg-white/10 text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <LogOut className="w-4 h-4" />
            <span>{t(lang, 'logoutBtn')}</span>
          </button>
        </div>
      </div>

      {/* Advertiser Statistics Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs text-slate-500">Моя реклама</p>
          <p className="font-mono text-2xl font-bold text-[#0B1426] tabular-nums mt-1">{myListings.length}</p>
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
            <span>Переходы</span>
          </p>
          <p className="font-mono text-2xl font-bold text-[#0B1426] tabular-nums mt-1">{totalClicks}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs text-slate-500">Платежей</p>
          <p className="font-mono text-2xl font-bold text-[#0B1426] tabular-nums mt-1">{myPayments.length}</p>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {(
          [
            ['payments', t(lang, 'myPayments')],
            ['notifications', `${t(lang, 'myNotifications')}${unreadCount > 0 ? ` (${unreadCount})` : ''}`],
            ['shops', t(lang, 'myShops')],
            ['profile', t(lang, 'profileSettings')],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              tab === key ? 'bg-[#0B1426] text-white' : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'payments' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th className="py-3 px-4">Заказ / Чек</th>
                <th className="py-3 px-4">Услуга</th>
                <th className="py-3 px-4">Объект</th>
                <th className="py-3 px-4">Сумма</th>
                <th className="py-3 px-4">Статус</th>
                <th className="py-3 px-4">Дата</th>
                <th className="py-3 px-4">Электронный чек</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {myPayments.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-xs text-slate-500">
                    Платежей пока нет. После оплаты рекламы здесь появятся история и электронные чеки.
                  </td>
                </tr>
              ) : (
                myPayments.map((p) => (
                  <tr key={p.id}>
                    <td className="py-3 px-4 font-mono text-xs tabular-nums">
                      {p.receipt_number || p.provider_session_id || `#${p.id}`}
                    </td>
                    <td className="py-3 px-4 font-medium text-xs">{p.tariff_title || p.plan_id}</td>
                    <td className="py-3 px-4 text-xs text-slate-600 max-w-[200px] truncate">{p.target_title || `#${p.target_id}`}</td>
                    <td className="py-3 px-4 font-mono tabular-nums font-semibold">
                      {formatPrice(p.amount_kgs, 'KGS', '0 сом')}
                    </td>
                    <td className="py-3 px-4 text-xs font-semibold">
                      <span className={p.status === 'paid' ? 'text-emerald-700' : 'text-amber-700'}>
                        {p.status === 'paid' ? 'Оплачено' : 'Ожидает оплаты'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500 tabular-nums">{formatDateShort(p.paid_at || p.created_at)}</td>
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => setSelectedReceipt(p)}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <FileText className="w-3.5 h-3.5 text-[#B58E22]" />
                        <span>Чек</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'notifications' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-[#0B1426] flex items-center gap-2">
              <Bell className="w-5 h-5 text-[#B58E22]" />
              <span>{t(lang, 'myNotifications')}</span>
            </h2>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkNotificationsRead}
                className="text-xs font-semibold text-[#0B1426] underline"
              >
                Отметить всё прочитанным
              </button>
            )}
          </div>
          {notifications.length === 0 ? (
            <p className="text-sm text-slate-500">Пока нет уведомлений.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {notifications.map((n) => (
                <div key={n.id} className={`py-3 ${n.is_read ? 'opacity-75' : ''}`}>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-bold text-[#0B1426]">{n.title}</p>
                    <span className="text-xs text-slate-400">{formatDateShort(n.created_at)}</span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1">{n.body}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'shops' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {myShops.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-8 text-sm text-slate-500 md:col-span-2">
              {t(lang, 'openShopPrompt')} Перейдите во вкладку «{t(lang, 'navShops')}», чтобы создать страницу бизнеса.
            </div>
          ) : (
            myShops.map((shop) => (
              <div key={shop.id} className="bg-white rounded-2xl border border-slate-200 p-5 flex items-center justify-between gap-4">
                <div>
                  <h3 className="font-bold text-[#0B1426]">{shop.name}</h3>
                  <p className="text-xs text-slate-500 mt-1">
                    {getRegionLabel(shop.region, lang)} · {shop.is_verified ? 'PRO Верифицирован' : 'Базовый тариф'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onPromoteShop(shop)}
                    className="px-3 py-2 rounded-xl bg-[#D4AF37]/15 text-[#0B1426] text-xs font-semibold"
                  >
                    PRO
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenShop(shop.id)}
                    className="px-4 py-2 rounded-xl bg-[#0B1426] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Store className="w-4 h-4 text-[#E5C158]" />
                    <span>{t(lang, 'goToShop')}</span>
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'profile' && (
        <form onSubmit={handleSaveProfile} className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4 max-w-xl">
          {profileMsg && <div className="p-3 rounded-xl bg-emerald-50 text-emerald-700 text-sm">{profileMsg}</div>}
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">{t(lang, 'nameLabel')}</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
          <button type="submit" className="px-6 py-2.5 rounded-xl gold-gradient text-[#0B1426] font-bold text-sm">
            {t(lang, 'saveProfile')}
          </button>
        </form>
      )}

      {selectedReceipt && (
        <ReceiptModal payment={selectedReceipt} user={user} onClose={() => setSelectedReceipt(null)} />
      )}
    </div>
  );
};
