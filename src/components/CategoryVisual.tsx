import React from 'react';
import {
  Car,
  Building2,
  PawPrint,
  Briefcase,
  Smartphone,
  Armchair,
  Shirt,
  Wrench,
  Wheat,
  HardHat,
  Baby,
  ShoppingBasket,
  Tag,
} from 'lucide-react';

export function CategoryIcon({ icon, className = 'w-4 h-4' }: { icon: string; className?: string }) {
  switch (icon) {
    case 'Car':
      return <Car className={className} />;
    case 'Building2':
      return <Building2 className={className} />;
    case 'PawPrint':
      return <PawPrint className={className} />;
    case 'Briefcase':
      return <Briefcase className={className} />;
    case 'Smartphone':
      return <Smartphone className={className} />;
    case 'Armchair':
      return <Armchair className={className} />;
    case 'Shirt':
      return <Shirt className={className} />;
    case 'Wrench':
      return <Wrench className={className} />;
    case 'Wheat':
      return <Wheat className={className} />;
    case 'HardHat':
      return <HardHat className={className} />;
    case 'Baby':
      return <Baby className={className} />;
    case 'ShoppingBasket':
      return <ShoppingBasket className={className} />;
    default:
      return <Tag className={className} />;
  }
}

export function ListingVisualFallback({
  categoryIcon,
  title,
  categoryLabel,
}: {
  categoryIcon: string;
  title: string;
  categoryLabel: string;
}) {
  return (
    <div className="w-full h-full navy-gradient flex flex-col items-center justify-center p-6 text-center relative overflow-hidden">
      <div className="absolute inset-0 opacity-20 bg-[radial-gradient(circle_at_75%_25%,#D4AF37_0%,transparent_55%)]" />
      <div className="relative z-10 w-12 h-12 rounded-xl border border-[#D4AF37]/40 bg-white/5 flex items-center justify-center text-[#E5C158] mb-3">
        <CategoryIcon icon={categoryIcon} className="w-6 h-6" />
      </div>
      <span className="relative z-10 text-xs font-medium text-[#CBD5E1] mb-1">{categoryLabel}</span>
      <p className="relative z-10 text-sm font-medium text-white/90 line-clamp-2 max-w-[22ch]">{title}</p>
    </div>
  );
}
