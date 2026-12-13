import React from 'react';

interface BarcodeCartIconProps {
  className?: string;
}

/**
 * Custom vector icon combining a shopping basket/cart with scannable barcode bars
 * for the independent "تسجيل المبيعات وقت الطوارئ" feature.
 */
export const BarcodeCartIcon: React.FC<BarcodeCartIconProps> = ({
  className = 'w-6 h-6',
}) => {
  return (
    <svg
      viewBox="0 0 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Shopping Cart Basket */}
      <path
        d="M2.5 4.5H5.8L7.9 15.8C8.1 16.9 9.1 17.7 10.2 17.7H21.2C22.3 17.7 23.2 17 23.5 15.9L25.3 8.8H6.6"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Cart Wheels */}
      <circle cx="10.5" cy="22.2" r="1.8" stroke="currentColor" strokeWidth="1.9" />
      <circle cx="20.5" cy="22.2" r="1.8" stroke="currentColor" strokeWidth="1.9" />
      {/* Barcode Bars Inside Basket */}
      <path
        d="M10.4 11V15.1M12.9 11V15.1M15.1 11V15.1M17.8 11V15.1M20.3 11V15.1M22 11V15.1"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
      />
    </svg>
  );
};
