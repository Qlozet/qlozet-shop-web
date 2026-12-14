'use client';

import { thumb } from '@/lib/thumb';
import React, { useRef } from 'react';
import { type StyleOption } from '@/data/studio-options';
import { useLongPress, PreviewCard } from './PreviewCard';
import { useCurrency } from '@/context/CurrencyContext';

interface StyleOptionButtonProps {
  option: StyleOption;
  isSelected: boolean;
  onSelect: (id: string) => void;
  /**
   * Whether this option's cost is real money the customer will pay.
   * True when customising a catalogue product (the figure is the vendor's
   * own price for that option). False in the bespoke studio, where the
   * tailor's quote sets the price and any number here would be a promise
   * nothing can honour — see StylesPanel.
   */
  showPrice?: boolean;
}

export const StyleOptionButton: React.FC<StyleOptionButtonProps> = ({
  option,
  isSelected,
  onSelect,
  showPrice = false,
}) => {
  const { fmt: fmtMoney } = useCurrency();
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const { showPreview, handlers, wasLongPress } = useLongPress();

  const handleClick = () => {
    if (wasLongPress()) return;
    onSelect(option.id);
  };

  return (
    <>
      <button
        ref={btnRef}
        onClick={handleClick}
        {...handlers}
        className="flex items-center transition-all hover:shadow-md w-full"
        style={{
          padding: '8px 12px',
          borderRadius: '16px',
          border: isSelected ? '1px solid var(--brand-fill)' : '1px solid transparent',
          background: isSelected ? 'var(--bg-surface-elevated)' : 'var(--bg-surface-elevated)',
          cursor: 'pointer',
          gap: '12px',
          height: '56px',
        }}
      >
        {/* Thumbnail */}
        <div
          className="flex items-center justify-center shadow-sm overflow-hidden"
          style={{ width: '40px', height: '40px', borderRadius: '12px', flexShrink: 0, background: 'var(--bg-surface-elevated)' }}
        >
          {option.imageUrl ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={thumb(option.imageUrl, 160)}
              alt={option.label}
              style={{ objectFit: 'cover', width: '100%', height: '100%' }}
              loading="lazy"
            />
          ) : (
            <span style={{ fontSize: '24px' }}>{option.emoji}</span>
          )}
        </div>

        {/* Text */}
        <div className="flex-1 text-left flex flex-col justify-center" style={{ overflow: 'hidden', minWidth: 0 }}>
          <p style={{
            fontSize: '11px', fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.3,
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>
            {option.label}
          </p>
          {showPrice && option.extraCost !== undefined && (
            <p style={{ fontSize: '10px', fontWeight: 700, color: option.extraCost > 0 ? 'var(--text-primary)' : '#059669', marginTop: '2px' }}>
              {option.extraCost > 0 ? `+${fmtMoney(option.extraCost)}` : 'Included'}
            </p>
          )}
        </div>

        {/* Radio */}
        <div
          className="flex items-center justify-center"
          style={{
            width: '18px', height: '18px', borderRadius: '50%', flexShrink: 0,
            border: isSelected ? '1.5px solid var(--brand-fill)' : 'none',
            background: isSelected ? 'transparent' : 'var(--border-glass)',
          }}
        >
          {isSelected && (
            <div style={{ width: '10px', height: '10px', borderRadius: '50%', background: 'var(--brand-fill)' }} />
          )}
        </div>
      </button>

      {showPreview && (option.imageUrl || option.description || option.tags) && (
        <PreviewCard
          info={{
            label: option.label,
            imageUrl: option.imageUrl,
            description: option.description,
            tags: option.tags,
            // Omitted when prices aren't real — PreviewCard hides the line
            // entirely rather than rendering a figure nothing commits to.
            extraCost: showPrice ? option.extraCost : undefined,
          }}
          anchorRef={btnRef}
        />
      )}
    </>
  );
};
