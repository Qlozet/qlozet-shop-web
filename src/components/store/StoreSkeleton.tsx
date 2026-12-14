/** A store's page before the store has arrived: its cover, then its items. */
export function StoreSkeleton() {
  const bar = { background: 'var(--border-glass)' };
  return (
    <div className="store-skeleton min-h-screen animate-pulse" aria-busy="true">
      <style>{`
        .store-skeleton { padding: 24px 24px 104px; }
        @media (min-width: 1024px) { .store-skeleton { padding: 40px; } }
      `}</style>
      <div className="w-full rounded-[24px] lg:rounded-[30px]" style={{ ...bar, height: '55vh', minHeight: '420px' }} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4" style={{ marginTop: '32px' }}>
        {[1, 2, 3, 4].map((i) => (
          <div key={i} style={{ ...bar, aspectRatio: '3 / 4', borderRadius: '16px' }} />
        ))}
      </div>
    </div>
  );
}
