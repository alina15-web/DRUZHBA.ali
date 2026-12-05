import React from 'react';

interface BrandLogoProps {
  variant?: 'light' | 'dark';
  size?: 'sm' | 'md';
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ variant = 'dark', size = 'md' }) => {
  const textColor = variant === 'light' ? 'text-white' : 'text-[#0B1426]';
  const dim = size === 'sm' ? 'h-8 w-8' : 'h-9 w-9';

  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none">
      <svg
        viewBox="0 0 44 44"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`${dim} shrink-0`}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="druzhbaGold" x1="6" y1="6" x2="38" y2="38" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#F3DA83" />
            <stop offset="50%" stopColor="#D4AF37" />
            <stop offset="100%" stopColor="#A98217" />
          </linearGradient>
          <linearGradient id="druzhbaNavy" x1="4" y1="4" x2="40" y2="40" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#172A4D" />
            <stop offset="100%" stopColor="#0B1426" />
          </linearGradient>
        </defs>
        <rect x="2" y="2" width="40" height="40" rx="11" fill="url(#druzhbaNavy)" stroke="url(#druzhbaGold)" strokeWidth="1.6" />
        <path
          d="M9.5 20.5L15.2 14.8C16.1 13.9 17.5 13.8 18.6 14.5L22.2 16.8L25.6 14.4C26.7 13.7 28.1 13.8 29 14.7L34.5 20.2"
          stroke="url(#druzhbaGold)"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M12.5 23.2L17.4 28.1C18.3 29 19.8 29 20.7 28.1L22 26.8L23.5 28.3C24.4 29.2 25.9 29.2 26.8 28.3L31.5 23.6"
          stroke="#E2E8F0"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M17.5 21.8L20.8 18.5C21.6 17.7 22.9 17.7 23.7 18.5L26.5 21.3"
          stroke="url(#druzhbaGold)"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M19.5 25.2L21.2 23.5M22.5 25.2L24.2 23.5" stroke="url(#druzhbaGold)" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
      <span className={`font-display text-xl font-bold tracking-tight ${textColor}`}>
        DRUZHBA
      </span>
    </span>
  );
};
