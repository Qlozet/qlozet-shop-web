'use client';

import React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { BadgeCheck, Star } from 'lucide-react';
import { storeHref } from '@/lib/store-link';
import type { ApiStylistStore } from '@/lib/api-types';

/**
 * The stores behind the stylist's picks, best pick's store first. Shown under
 * the products of the latest answer; nothing when the answer has none.
 */
export function StylistStores({ stores }: { stores: ApiStylistStore[] | undefined }) {
  if (!stores?.length) return null;
  return (
    <div className="animate-fade-in mx-auto w-full" style={{ maxWidth: '800px', marginTop: '20px' }}>
      <h3 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '12px' }}>
        {stores.length === 1 ? 'The store behind these picks' : 'Stores behind these picks'}
      </h3>
      <div className="flex overflow-x-auto hide-scrollbar" style={{ gap: '10px', scrollbarWidth: 'none', paddingBottom: '2px' }}>
        {stores.map((s) => (
          <StoreCard key={s.business_id} store={s} />
        ))}
      </div>
    </div>
  );
}

function StoreCard({ store }: { store: ApiStylistStore }) {
  const place = [store.city, store.state].filter(Boolean).join(', ');
  const picks = store.picks === 1 ? '1 of these picks' : `${store.picks} of these picks`;

  return (
    <Link
      href={storeHref({ slug: store.slug, _id: store.business_id })}
      className="flex-shrink-0 flex flex-col transition-opacity hover:opacity-90"
      style={{
        width: '232px',
        gap: '10px',
        padding: '14px',
        borderRadius: '16px',
        background: 'var(--bg-surface)',
        border: '1px solid var(--border-glass)',
        textDecoration: 'none',
      }}
    >
      <div className="flex items-center min-w-0" style={{ gap: '10px' }}>
        <div
          className="relative flex-shrink-0 flex items-center justify-center overflow-hidden"
          style={{ width: '44px', height: '44px', borderRadius: '12px', background: 'var(--bg-surface-elevated)' }}
        >
          {store.business_logo_url ? (
            <Image src={store.business_logo_url} alt="" fill className="object-cover" sizes="44px" />
          ) : (
            <span style={{ fontSize: '14px', fontWeight: 900, color: 'var(--text-primary)' }}>
              {store.business_name.slice(0, 2).toUpperCase()}
            </span>
          )}
        </div>
        <div className="flex flex-col min-w-0" style={{ gap: '2px' }}>
          <span
            className="flex items-center"
            style={{ gap: '4px', fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)', overflow: 'hidden', whiteSpace: 'nowrap' }}
          >
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{store.business_name}</span>
            {store.verified && (
              <BadgeCheck size={13} color="var(--text-primary)" style={{ flexShrink: 0 }} aria-label="Verified store" />
            )}
          </span>
          <span
            className="flex items-center"
            style={{ gap: '4px', fontSize: '11px', color: 'var(--text-muted)', overflow: 'hidden', whiteSpace: 'nowrap' }}
          >
            {store.total_ratings > 0 && (
              <>
                <Star size={11} fill="currentColor" style={{ flexShrink: 0 }} />
                <span>{store.average_rating.toFixed(1)}</span>
                {place && <span aria-hidden>·</span>}
              </>
            )}
            {place && <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{place}</span>}
          </span>
        </div>
      </div>
      <span style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
        {picks}
        {store.accepts_bespoke ? ' · Made to measure' : ''}
      </span>
    </Link>
  );
}
