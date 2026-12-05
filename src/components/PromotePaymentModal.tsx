import React, { useEffect, useState } from 'react';
import { X, Crown, CheckCircle2, CreditCard, QrCode, Clock } from 'lucide-react';
import { TARIFFS, type Lang, type TariffDef } from '../shared/constants';
import type { PaymentGatewayConfig } from '../types';
import { apiRequest } from '../lib/api';
import { t } from '../i18n/translations';

interface PromotePaymentModalProps {
  lang: Lang;
  targetType: 'listing' | 'ad_banner' | 'shop';
  targetId: number;
  targetTitle: string;
  initialPlanId?: string;
  onClose: () => void;
  onSuccess: () => void;
  onOpenQrPay: (targetType: 'listing' | 'ad_banner' | 'shop', targetId: number, planId: string) => void;
}

export const PromotePaymentModal: React.FC<PromotePaymentModalProps> = ({
  lang,
  targetType,
  targetId,
  targetTitle,
  initialPlanId,
  onClose,
  onSuccess,
  onOpenQrPay,
}) => {
  const [tariffs, setTariffs] = useState<TariffDef[]>(
    TARIFFS.filter((tf) => {
      if (targetType === 'ad_banner') return tf.targetType === 'ad_banner';
      if (targetType === 'shop') return tf.targetType === 'shop_pro';
      return tf.targetType.startsWith('listing_');
    })
  );
  const [selectedPlan, setSelectedPlan] = useState<TariffDef | null>(
    tariffs.find((tf) => tf.id === initialPlanId) || tariffs.find((tf) => tf.priceKgs > 0) || tariffs[0] || null
  );
  const [stripeEnabled, setStripeEnabled] = useState(false);
  const [qrConfigured, setQrConfigured] = useState(false);
  const [method, setMethod] = useState<'qr' | 'stripe'>('qr');
  const [pendingInfo, setPendingInfo] = useState<{
    paymentId: number;
    referenceCode: string;
    amountKgs: number;
    qrSvg?: string;
    qrGatewayConfigured: boolean;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    apiRequest<PaymentGatewayConfig>('/api/v1/payments/config')
      .then((res) => {
        setStripeEnabled(res.stripeEnabled);
        setQrConfigured(res.qrGatewayConfigured);
        if (res.stripeEnabled) setMethod('stripe');
        const filtered = res.tariffs.filter((tf) => {
          if (targetType === 'ad_banner') return tf.targetType === 'ad_banner';
          if (targetType === 'shop') return tf.targetType === 'shop_pro';
          return tf.targetType.startsWith('listing_');
        });
        if (filtered.length > 0) {
          setTariffs(filtered);
          const preferred =
            filtered.find((tf) => tf.id === initialPlanId) ||
            filtered.find((tf) => tf.priceKgs > 0) ||
            filtered[0];
          setSelectedPlan(preferred);
        }
      })
      .catch(() => {});
  }, [targetType, initialPlanId]);

  async function handleStartCheckout() {
    if (!selectedPlan) return;
    if (selectedPlan.priceKgs > 0 && method === 'qr') {
      onOpenQrPay(targetType, targetId, selectedPlan.id);
      return;
    }

    setError('');
    setLoading(true);
    try {
      const res = await apiRequest<{
        paymentId: number;
        mode: 'stripe_redirect' | 'qr_awaiting_gateway' | 'qr_ready' | 'free_activated';
        checkoutUrl?: string;
        referenceCode?: string;
        amountKgs?: number;
        qrSvg?: string;
        qrGatewayConfigured?: boolean;
      }>('/api/v1/payments/checkout', {
        method: 'POST',
        body: JSON.stringify({
          planId: selectedPlan.id,
          targetId,
          paymentMethod: selectedPlan.priceKgs === 0 ? 'free' : method,
        }),
      });

      if (res.mode === 'free_activated') {
        setDone(true);
        setTimeout(() => onSuccess(), 800);
        return;
      }

      if (res.mode === 'stripe_redirect' && res.checkoutUrl) {
        window.location.assign(res.checkoutUrl);
        return;
      }

      setPendingInfo({
        paymentId: res.paymentId,
        referenceCode: res.referenceCode || `DRZ-${res.paymentId}`,
        amountKgs: res.amountKgs || selectedPlan.priceKgs,
        qrSvg: res.qrSvg,
        qrGatewayConfigured: Boolean(res.qrGatewayConfigured),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка оформления оплаты');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-[#070E1C]/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-xl shadow-2xl overflow-hidden my-auto max-h-[92vh] flex flex-col">
        <div className="px-6 py-4 navy-gradient text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Crown className="w-5 h-5 text-[#E5C158]" />
            <h2 className="text-lg font-bold">{t(lang, 'paymentTitle')}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-white/10"
            aria-label="Закрыть"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto">
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
            <p className="text-xs text-slate-500 mb-0.5">{t(lang, 'paymentSubtitle')}</p>
            <p className="text-sm font-bold text-[#0B1426] truncate">{targetTitle}</p>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
              {error}
            </div>
          )}

          {done ? (
            <div className="py-8 text-center space-y-3">
              <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto" />
              <p className="text-lg font-bold text-[#0B1426]">Услуга активирована!</p>
            </div>
          ) : !pendingInfo ? (
            <>
              <div className="space-y-2.5">
                {tariffs.map((tf) => {
                  const active = selectedPlan?.id === tf.id;
                  return (
                    <button
                      key={tf.id}
                      type="button"
                      onClick={() => setSelectedPlan(tf)}
                      className={`w-full text-left p-4 rounded-xl border transition-all ${
                        active ? 'border-[#D4AF37] bg-[#D4AF37]/10' : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-4">
                        <span className="font-bold text-sm text-[#0B1426]">
                          {lang === 'ky' ? tf.kyTitle : tf.ruTitle}
                        </span>
                        <span className="font-mono font-bold text-base text-[#0B1426] tabular-nums shrink-0">
                          {tf.priceKgs === 0 ? 'Бесплатно' : `${tf.priceKgs} сом`}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 mt-1">{lang === 'ky' ? tf.kyDesc : tf.ruDesc}</p>
                    </button>
                  );
                })}
              </div>

              {selectedPlan && selectedPlan.priceKgs > 0 && (
                <div>
                  <p className="text-xs font-semibold text-slate-600 mb-2">Способ оплаты</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setMethod('qr')}
                      className={`p-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 ${
                        method === 'qr' ? 'border-[#0B1426] bg-[#0B1426] text-white' : 'border-slate-200 text-slate-700'
                      }`}
                    >
                      <QrCode className="w-4 h-4" />
                      <span>QR-оплата {qrConfigured ? '' : '(шлюз)'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setMethod('stripe')}
                      disabled={!stripeEnabled}
                      className={`p-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-50 ${
                        method === 'stripe' ? 'border-[#0B1426] bg-[#0B1426] text-white' : 'border-slate-200 text-slate-700'
                      }`}
                    >
                      <CreditCard className="w-4 h-4" />
                      <span>{stripeEnabled ? 'Картой (Stripe)' : 'Карта (не подключена)'}</span>
                    </button>
                  </div>
                </div>
              )}

              {selectedPlan && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleStartCheckout}
                  className="w-full min-h-[46px] rounded-xl gold-gradient text-[#0B1426] font-bold text-sm hover:brightness-95"
                >
                  {loading
                    ? '...'
                    : selectedPlan.priceKgs === 0
                      ? 'Опубликовать бесплатно'
                      : `${t(lang, 'payNowBtn')} · ${selectedPlan.priceKgs} сом`}
                </button>
              )}
            </>
          ) : (
            <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 text-center space-y-3">
              <Clock className="w-9 h-9 text-[#B58E22] mx-auto" />
              <p className="text-sm font-bold text-[#0B1426]">
                Заказ {pendingInfo.referenceCode} на {pendingInfo.amountKgs} сом ожидает подтверждения оплаты
              </p>
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2 rounded-xl bg-[#0B1426] text-white text-xs font-bold"
              >
                Закрыть
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
