'use client';

import { usePathname } from 'next/navigation';
import { peekImage } from '@/lib/peek';

const bar = { background: 'var(--border-glass)' };

/**
 * The product page before its product has arrived. Same boxes in the same
 * places as the real page, so nothing moves when it takes over, and the
 * picture from the card that was pressed is already showing.
 */
export function ProductSkeleton() {
  const image = peekImage(usePathname());
  return (
    <div className="flex flex-col" style={{ padding: '8px 0 48px', gap: '32px' }} aria-busy="true">
      <div style={{ width: '40px', height: '40px', borderRadius: '12px', border: '1px solid var(--border-glass)' }} />
      <div
        className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-10 w-full"
        style={{ maxWidth: '1200px', margin: '0 auto' }}
      >
        <div
          data-hero
          className={image ? undefined : 'animate-pulse'}
          style={{
            aspectRatio: '3 / 4',
            borderRadius: '20px',
            background: image ? `#F5F5F5 url("${image}") center / cover` : 'var(--border-glass)',
          }}
        />
        <div className="flex flex-col animate-pulse" style={{ gap: '20px' }}>
          <div className="rounded" style={{ ...bar, width: '110px', height: '16px' }} />
          <div className="rounded" style={{ ...bar, width: '130px', height: '20px', marginTop: '10px', marginBottom: '10px' }} />
          <div className="rounded" style={{ ...bar, width: '190px', height: '19px' }} />
          <div className="rounded" style={{ ...bar, width: '250px', height: '19px' }} />
          <div className="rounded" style={{ ...bar, width: '130px', height: '30px' }} />
          <div className="flex" style={{ gap: '8px' }}>
            {[1, 2, 3, 4].map((i) => (
              <div key={i} style={{ ...bar, width: '42px', height: '42px', borderRadius: '10px' }} />
            ))}
          </div>
          <div style={{ ...bar, height: '48px', borderRadius: '14px' }} />
        </div>
      </div>
    </div>
  );
}
