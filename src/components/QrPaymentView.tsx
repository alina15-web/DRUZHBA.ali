import React, { useEffect, useState } from 'react';
import { QrCode, CheckCircle2, Clock, ShieldCheck, ArrowLeft, CreditCard } from 'lucide-react';
import type { Lang, TariffDef } from '../shared/constants';
import type { AdBanner, Listing, PaymentGatewayConfig, PaymentRecord, Shop, User } from '../types';
import { apiRequest } from '../lib/api';
import { t } from '../i18n/translations';
import { ReceiptModal } from './ReceiptModal';

interface QrPaymentViewProps {
  lang: Lang;
  user: User;
  shops: Shop[];
  initialSelection?: {
    targetType?: 'listing' | 'ad_banner' | 'shop';
    targetId?: number;
    planId?: string;
  } | null;
  onBack: () => void;
  onPaymentConfirmed: () => void;
}

export const QrPaymentView: React.FC<QrPaymentViewProps> = ({
  lang,
  user,
  shops,
  initialSelection,
  onBack,
  onPaymentConfirmed,
}) => {
  const [config, setConfig] = useState<PaymentGatewayConfig | null>(null);
  const [myListings, setMyListings] = useState<Listing[]>([]);
  const [myBanners, setMyBanners] = useState<AdBanner[]>([]);
  const [selectedTariffId, setSelectedTariffId] = useState<string>(initialSelection?.planId || '');
  const [selectedTargetId, setSelectedTargetId] = useState<number>(initialSelection?.targetId || 0);

  const [order, setOrder] = useState<{
    payment: PaymentRecord;
    qrGatewayConfigured: boolean;
    qrProviderName: string;
    qrSvg?: string;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [receiptOpen, setReceiptOpen] = useState(false);

  const myShops = shops.filter((s) => s.owner_id === user.id);

  useEffect(() => {
    Promise.all([
      apiRequest<PaymentGatewayConfig>('/api/v1/payments/config'),
      apiRequest<{ listings: Listing[] }>('/api/v1/listings?mine=1'),
      apiRequest<{ ads: AdBanner[] }>('/api/v1/ads/mine'),
    ])
      .then(([cfg, lRes, bRes]) => {
        const paidTariffs = cfg.tariffs.filter((tf) => tf.priceKgs > 0);
        setConfig({ ...cfg, tariffs: paidTariffs });
        setMyListings(lRes.listings);
        setMyBanners(bRes.ads);

        if (initialSelection?.planId && paidTariffs.some((tf) => tf.id === initialSelection.planId)) {
          setSelectedTariffId(initialSelection.planId);
        } else if (initialSelection?.targetType === 'ad_banner') {
          const bannerTariff = paidTariffs.find((tf) => tf.targetType === 'ad_banner');
          if (bannerTariff) setSelectedTariffId(bannerTariff.id);
        } else if (initialSelection?.targetType === 'shop') {
          const shopTariff = paidTariffs.find((tf) => tf.targetType === 'shop_pro');
          if (shopTariff) setSelectedTariffId(shopTariff.id);
        } else if (paidTariffs[0]) {
          setSelectedTariffId(paidTariffs[0].id);
        }
      })
      .catch(() => {});
  }, [initialSelection?.planId, initialSelection?.targetType]);

  const activeTariff: TariffDef | undefined = config?.tariffs.find((tf) => tf.id === selectedTariffId);

  const availableTargets: Array<{ id: number; label: string }> = (() => {
    if (!activeTariff) return [];
    if (activeTariff.targetType === 'ad_banner') {
      return myBanners.map((b) => ({ id: b.id, label: `${b.company_name} — ${b.title}` }));
    }
    if (activeTariff.targetType === 'shop_pro') {
      return myShops.map((s) => ({ id: s.id, label: s.name }));
    }
    return myListings
      .filter((l) => l.status !== 'disabled')
      .map((l) => ({ id: l.id, label: l.title }));
  })();

  useEffect(() => {
    if (availableTargets.length === 0) {
      setSelectedTargetId(0);
    } else if (!availableTargets.some((tItem) => tItem.id === selectedTargetId)) {
      setSelectedTargetId(availableTargets[0].id);
    }
  }, [selectedTariffId, myListings.length, myBanners.length, myShops.length]);

  // Poll order status when awaiting real payment system webhook confirmation
  useEffect(() => {
    if (!order || order.payment.status === 'paid') return;
    const timer = setInterval(async () => {
      try {
        const res = await apiRequest<{ payment: PaymentRecord; qrGatewayConfigured: boolean; qrSvg?: string }>(
          `/api/v1/payments/${order.payment.id}/status`
        );
        if (res.payment.status === 'paid') {
          setOrder((prev) => (prev ? { ...prev, payment: res.payment } : prev));
          onPaymentConfirmed();
        }
      } catch {
        // Silent retry
      }
    }, 3500);
    return () => clearInterval(timer);
  }, [order?.payment.id, order?.payment.status, onPaymentConfirmed]);

  async function handleCreateQrOrder(method: 'qr' | 'stripe') {
    if (!activeTariff || !selectedTargetId) {
      setError('Сначала создайте рекламное объявление, баннер или бизнес-страницу.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest<{
        paymentId: number;
        mode: 'stripe_redirect' | 'qr_awaiting_gateway' | 'qr_ready' | 'free_activated';
        checkoutUrl?: string;
        qrGatewayConfigured?: boolean;
        qrProviderName?: string;
        qrSvg?: string;
        payment?: PaymentRecord;
      }>('/api/v1/payments/checkout', {
        method: 'POST',
        body: JSON.stringify({
          planId: activeTariff.id,
          targetId: selectedTargetId,
          paymentMethod: method,
        }),
      });

      if (res.mode === 'stripe_redirect' && res.checkoutUrl) {
        window.location.assign(res.checkoutUrl);
        return;
      }

      if (res.payment) {
        setOrder({
          payment: res.payment,
          qrGatewayConfigured: Boolean(res.qrGatewayConfigured),
          qrProviderName: res.qrProviderName || config?.qrProviderName || 'QR-платёжная система',
          qrSvg: res.qrSvg,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка оформления оплаты');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-[#0B1426] min-h-[40px]"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Назад в раздел рекламы</span>
      </button>

      <div className="rounded-2xl navy-gradient text-white p-6 sm:p-8 flex items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl sm:text-3xl font-bold flex items-center gap-2.5">
            <QrCode className="w-7 h-7 text-[#E5C158]" />
            <span>{t(lang, 'qrSectionTitle')}</span>
          </h1>
          <p className="text-sm text-slate-300 max-w-2xl">{t(lang, 'qrSectionSubtitle')}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Service + Target Selection */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-6 space-y-5">
          {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div>}

          <div>
            <h2 className="text-sm font-bold text-[#0B1426] mb-3">1. Выберите услугу и срок размещения</h2>
            <div className="space-y-2.5">
              {(config?.tariffs || []).map((tf) => {
                const active = tf.id === selectedTariffId;
                return (
                  <button
                    key={tf.id}
                    type="button"
                    onClick={() => {
                      setSelectedTariffId(tf.id);
                      setOrder(null);
                    }}
                    className={`w-full text-left p-4 rounded-xl border transition-all ${
                      active ? 'border-[#D4AF37] bg-[#D4AF37]/10' : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-4">
                      <span className="font-bold text-sm text-[#0B1426]">
                        {lang === 'ky' ? tf.kyTitle : tf.ruTitle}
                      </span>
                      <span className="font-mono font-bold text-base text-[#0B1426] tabular-nums shrink-0">
                        {tf.priceKgs} сом
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 mt-1">{lang === 'ky' ? tf.kyDesc : tf.ruDesc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-sm font-bold text-[#0B1426] mb-2">
              2. Выберите объект рекламы для активации
            </label>
            {availableTargets.length === 0 ? (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
                Нет подходящих объявлений/баннеров/бизнес-страниц для выбранного тарифа. Создайте объект в разделе «Моя реклама».
              </div>
            ) : (
              <select
                value={selectedTargetId}
                onChange={(e) => {
                  setSelectedTargetId(Number(e.target.value));
                  setOrder(null);
                }}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
              >
                {availableTargets.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            )}
          </div>

          {activeTariff && (
            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs text-slate-500">Сумма к оплате</p>
                <p className="font-mono text-2xl font-bold text-[#0B1426] tabular-nums">
                  {activeTariff.priceKgs} сом
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                {config?.stripeEnabled && (
                  <button
                    type="button"
                    disabled={loading || !selectedTargetId}
                    onClick={() => handleCreateQrOrder('stripe')}
                    className="px-4 py-2.5 rounded-xl bg-[#0B1426] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <CreditCard className="w-4 h-4 text-[#E5C158]" />
                    <span>Картой (Stripe)</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={loading || !selectedTargetId}
                  onClick={() => handleCreateQrOrder('qr')}
                  className="px-6 py-2.5 rounded-xl gold-gradient text-[#0B1426] text-sm font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <QrCode className="w-4 h-4" />
                  <span>{loading ? '...' : 'Оплатить по QR'}</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right: Genuine QR Terminal or Unconfigured Gateway Slot */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-6 space-y-5">
          {!order ? (
            <div className="py-8 text-center space-y-3">
              <div className="w-16 h-16 rounded-2xl bg-slate-100 mx-auto flex items-center justify-center text-[#0B1426]">
                <QrCode className="w-8 h-8 text-[#B58E22]" />
              </div>
              <h3 className="text-base font-bold text-[#0B1426]">Слот для QR-оплаты</h3>
              <p className="text-xs text-slate-600 leading-relaxed max-w-sm mx-auto">
                Выберите услугу слева и нажмите «Оплатить по QR». После подтверждения платежа платёжной системой услуга автоматически активируется на вашем аккаунте.
              </p>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
                Статус шлюза:{' '}
                <strong className="text-[#0B1426]">
                  {config?.qrGatewayConfigured
                    ? `Подключён (${config.qrProviderName})`
                    : 'Ожидает подключения реквизитов платёжной системы'}
                </strong>
              </div>
            </div>
          ) : order.payment.status === 'paid' ? (
            <div className="py-6 text-center space-y-4">
              <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto" />
              <div className="space-y-1">
                <h3 className="text-lg font-bold text-[#0B1426]">Платёж подтверждён!</h3>
                <p className="text-xs text-slate-600">
                  Услуга активирована автоматически. Чек № {order.payment.receipt_number} сохранён в вашем кабинете.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReceiptOpen(true)}
                className="px-5 py-2.5 rounded-xl bg-[#0B1426] text-white text-xs font-bold"
              >
                Открыть электронный чек
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="p-4 rounded-xl navy-gradient text-white space-y-1.5">
                <div className="flex items-center justify-between text-xs text-slate-300">
                  <span>Заказ № {order.payment.id}</span>
                  <span className="font-mono">{order.payment.provider_session_id}</span>
                </div>
                <p className="font-mono text-2xl font-bold text-[#E5C158] tabular-nums">
                  {order.payment.amount_kgs} сом
                </p>
                <p className="text-xs text-slate-300 truncate">{order.payment.tariff_title}</p>
              </div>

              {order.qrGatewayConfigured && order.qrSvg ? (
                <div className="text-center space-y-3 py-2">
                  <div className="inline-block p-3 rounded-2xl border border-slate-200 bg-white shadow-xs">
                    <img
                      src={`data:image/svg+xml;utf8,${encodeURIComponent(order.qrSvg)}`}
                      alt="Персональный QR-код для оплаты"
                      className="w-52 h-52 mx-auto"
                    />
                  </div>
                  <p className="text-xs font-semibold text-[#0B1426] flex items-center justify-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    <span>Отсканируйте в банковском приложении ({order.qrProviderName})</span>
                  </p>
                  <p className="text-xs text-slate-500">
                    Система автоматически отслеживает подтверждение платежа. После зачисления реклама запустится без ожидания администратора.
                  </p>
                </div>
              ) : (
                <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 space-y-3 text-center">
                  <Clock className="w-8 h-8 text-[#B58E22] mx-auto" />
                  <h3 className="text-sm font-bold text-[#0B1426]">
                    QR-платёжная система ещё не подключена
                  </h3>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Заказ <strong>{order.payment.provider_session_id}</strong> на сумму{' '}
                    <strong>{order.payment.amount_kgs} сом</strong> сохранён в статусе ожидания.
                    Персональный QR-код появится в этом окне сразу после подключения реквизитов платёжной системы владельцем сайта.
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Услуга не активируется до реального подтверждения оплаты платёжной системой.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {receiptOpen && order && (
        <ReceiptModal payment={order.payment} user={user} onClose={() => setReceiptOpen(false)} />
      )}
    </div>
  );
};
