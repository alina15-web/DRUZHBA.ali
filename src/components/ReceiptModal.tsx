import React from 'react';
import { X, CheckCircle2, Printer, Clock } from 'lucide-react';
import type { PaymentRecord, User } from '../types';
import { formatDateShort } from '../lib/api';
import { BrandLogo } from './BrandLogo';

interface ReceiptModalProps {
  payment: PaymentRecord;
  user: User;
  onClose: () => void;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({ payment, user, onClose }) => {
  const isPaid = payment.status === 'paid';
  const sourceLabel =
    payment.verification_source === 'stripe'
      ? 'Stripe (Visa / Mastercard)'
      : payment.verification_source === 'qr_webhook'
        ? 'QR-платёж (подтверждён системой)'
        : payment.verification_source === 'admin_verified'
          ? 'Подтверждено администратором'
          : payment.verification_source === 'free'
            ? 'Бесплатный тариф'
            : 'Ожидает подтверждения платежа';

  return (
    <div className="fixed inset-0 z-50 bg-[#070E1C]/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-md shadow-2xl overflow-hidden my-auto">
        <div className="px-6 py-4 navy-gradient text-white flex items-center justify-between">
          <BrandLogo variant="light" size="sm" />
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-white/10"
            aria-label="Закрыть"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="flex items-center gap-3 pb-4 border-b border-slate-100">
            {isPaid ? (
              <CheckCircle2 className="w-9 h-9 text-emerald-600 shrink-0" />
            ) : (
              <Clock className="w-9 h-9 text-amber-600 shrink-0" />
            )}
            <div>
              <p className="text-xs text-slate-500">Электронный чек DRUZHBA</p>
              <h2 className="text-lg font-bold text-[#0B1426]">
                {payment.receipt_number || payment.provider_session_id || `Заказ #${payment.id}`}
              </h2>
            </div>
          </div>

          <dl className="space-y-2.5 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500">Статус</dt>
              <dd className={`font-bold ${isPaid ? 'text-emerald-700' : 'text-amber-700'}`}>
                {isPaid ? 'Оплачено и активировано' : 'Ожидает оплаты'}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500">Плательщик</dt>
              <dd className="font-medium text-right text-[#0B1426]">{user.name}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500">Услуга</dt>
              <dd className="font-medium text-right text-[#0B1426]">{payment.tariff_title || payment.plan_id}</dd>
            </div>
            {payment.target_title && (
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Объект рекламы</dt>
                <dd className="font-medium text-right text-[#0B1426] max-w-[210px] truncate">{payment.target_title}</dd>
              </div>
            )}
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500">Срок действия</dt>
              <dd className="font-mono tabular-nums text-[#0B1426]">{payment.duration_days || 7} дней</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500">Способ / Проверка</dt>
              <dd className="text-right text-xs text-slate-700">{sourceLabel}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500">Дата</dt>
              <dd className="font-mono text-xs text-slate-700 tabular-nums">
                {formatDateShort(payment.paid_at || payment.created_at)}
              </dd>
            </div>
            <div className="flex justify-between gap-4 pt-3 border-t border-slate-200 text-base">
              <dt className="font-bold text-[#0B1426]">Итого оплачено</dt>
              <dd className="font-mono font-bold text-[#0B1426] tabular-nums">{payment.amount_kgs} сом</dd>
            </div>
          </dl>

          <div className="flex items-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="flex-1 min-h-[42px] px-4 rounded-xl border border-slate-300 hover:bg-slate-50 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
            >
              <Printer className="w-4 h-4" />
              <span>Распечатать чек</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex-1 min-h-[42px] px-4 rounded-xl bg-[#0B1426] text-white text-xs font-semibold"
            >
              Готово
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
