import React from 'react';
import { MARK_PATH, MARK_VIEWBOX, WORDMARK_PATH, WORDMARK_VIEWBOX } from './brandPaths';

interface BrandLogoProps {
  variant?: 'light' | 'dark';
  size?: 'sm' | 'md';
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ variant = 'dark', size = 'md' }) => {
  const color = variant === 'light' ? 'text-white' : 'text-[#0B1426]';
  const markHeight = size === 'sm' ? 'h-8' : 'h-9';
  const wordHeight = size === 'sm' ? 'h-[15px]' : 'h-[17px]';

  return (
    <span
      className={`inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none ${color}`}
      role="img"
      aria-label="DRUZHBA"
    >
      <svg viewBox={MARK_VIEWBOX} xmlns="http://www.w3.org/2000/svg" className={`${markHeight} w-auto shrink-0`} aria-hidden="true">
        <path d={MARK_PATH} fill="currentColor" fillRule="evenodd" />
      </svg>
      <svg viewBox={WORDMARK_VIEWBOX} xmlns="http://www.w3.org/2000/svg" className={`${wordHeight} w-auto shrink-0`} aria-hidden="true">
        <path d={WORDMARK_PATH} fill="currentColor" fillRule="evenodd" />
      </svg>
    </span>
  );
};
