import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { Lang } from '../shared/constants';
import { t } from '../i18n/translations';

export const PWAInstallButton: React.FC<{ lang: Lang; variant?: 'hero' | 'footer' }> = ({
  lang,
  variant = 'hero',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={
          variant === 'hero'
            ? 'inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl glass-navy border border-[#D4AF37]/50 text-[#E5C158] hover:bg-white/10 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors'
            : 'inline-flex items-center gap-1.5 text-xs font-semibold text-[#E5C158] hover:underline whitespace-nowrap shrink-0'
        }
      >
        <Download className="w-3.5 h-3.5" />
        <span>{t(lang, 'installAppBtn')}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={
            variant === 'hero'
              ? 'inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl glass-navy border border-white/20 text-slate-200 hover:text-white text-xs font-semibold whitespace-nowrap shrink-0'
              : 'inline-flex items-center gap-1.5 text-xs font-semibold text-[#E5C158] hover:underline whitespace-nowrap shrink-0'
          }
        >
          <Smartphone className="w-3.5 h-3.5" />
          <span>{t(lang, 'installAppBtn')}</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl text-[#0B1426] space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold">Установить DRUZHBA на iPhone / iPad</h3>
                <button type="button" onClick={() => setShowIOSGuide(false)} className="p-1 text-slate-500">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-sm text-slate-600 leading-relaxed">
                1. Нажмите кнопку <strong>Поделиться</strong> в нижней панели Safari.
                <br />
                2. Выберите <strong>На экран «Домой»</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full py-2.5 rounded-xl bg-[#0B1426] text-white text-sm font-semibold"
              >
                Понятно
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
