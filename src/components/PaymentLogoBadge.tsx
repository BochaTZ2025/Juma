import React, { useEffect, useState } from 'react';
import { CreditCard, Smartphone } from 'lucide-react';
import { getPaymentLogoUrl } from '../domain/businessLogic';

export const PaymentLogoBadge: React.FC<{
  provider: string;
  label?: string;
  size?: 'xs' | 'sm' | 'md';
  showLabel?: boolean;
  className?: string;
}> = ({ provider, label, size = 'sm', showLabel = false, className = '' }) => {
  const logoUrl = getPaymentLogoUrl(provider);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [logoUrl]);

  const boxDims =
    size === 'md'
      ? 'h-8 w-12 rounded-lg p-1'
      : size === 'xs'
        ? 'h-4 w-6 rounded p-0.5'
        : 'h-6 w-9 rounded-md p-0.5';
  const isCard = /card|master|visa|bank/i.test(provider);

  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 ${className}`}>
      {logoUrl && !failed ? (
        <span
          className={`inline-flex ${boxDims} shrink-0 items-center justify-center overflow-hidden bg-white shadow-xs`}
        >
          <img
            src={logoUrl}
            alt={label || provider}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className="h-full w-full object-contain"
          />
        </span>
      ) : (
        <span
          className={`inline-flex ${boxDims} shrink-0 items-center justify-center bg-[var(--wp-surface-variant)] text-[var(--wp-gold)]`}
        >
          {isCard ? <CreditCard className="h-3.5 w-3.5" /> : <Smartphone className="h-3.5 w-3.5" />}
        </span>
      )}
      {showLabel && <span className="truncate font-bold">{label || provider}</span>}
    </span>
  );
};
