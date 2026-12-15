'use client';

import { usePathname } from 'next/navigation';
import { peekStore } from '@/lib/peek';
import { storeColors } from '@/lib/store-theme';

/**
 * A store's page before the store has arrived: its cover, then its items.
 * Opened from a card, it is already in the store's colour, with a place on
 * the cover where the store's logo lands (lib/peek.ts). The boxes sit where
 * the real page puts them (StorePage), so nothing jumps when it takes over.
 */
export function StoreSkeleton() {
  const look = peekStore(usePathname());
  const theme = look?.color ? storeColors(look.color) : null;
  const page = theme?.darkBg ?? 'transparent';
  const box = theme ? theme.midBg : 'var(--border-glass)';
  return (
    <div
      className="store-skeleton min-h-screen lg:rounded-[40px]"
      style={{ backgroundColor: page }}
      aria-busy="true"
    >
      <style>{`
        .store-skeleton { padding: 24px 24px 104px; }
        @media (min-width: 1024px) { .store-skeleton { padding: 40px; } }
      `}</style>
      <div
        className="relative w-full overflow-hidden rounded-[24px] lg:rounded-[30px]"
        style={{ height: '55vh', minHeight: '420px', background: box }}
      >
        {theme && (
          <div
            className="absolute inset-0"
            style={{ background: `linear-gradient(to bottom, transparent 20%, ${page}cc 60%, ${page} 85%)` }}
          />
        )}
        <div className="absolute inset-0 flex flex-col items-center justify-end" style={{ paddingBottom: '48px' }}>
          {look?.logo && (
            <div
              data-store-logo-spot="placeholder"
              className="w-full max-w-[400px]"
              style={{ height: 'clamp(60px, 15vw, 120px)' }}
            />
          )}
          <div className="animate-pulse" style={{ marginTop: '24px', width: '150px', height: '18px', borderRadius: '9px', background: box }} />
          <div className="flex animate-pulse" style={{ marginTop: '40px', gap: '12px' }}>
            {[1, 2].map((i) => (
              <div key={i} style={{ width: '104px', height: '38px', borderRadius: '19px', background: box }} />
            ))}
          </div>
        </div>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 animate-pulse" style={{ marginTop: '48px' }}>
        {[1, 2, 3, 4].map((i) => (
          <div key={i} style={{ aspectRatio: '214 / 264', borderRadius: '16px', background: box }} />
        ))}
      </div>
    </div>
  );
}
