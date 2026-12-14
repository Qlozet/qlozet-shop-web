const block = { background: 'var(--bg-surface-elevated)' };

/** Product cards that haven't arrived yet. */
export function ProductGridSkeleton() {
  return (
    <div className="grid grid-cols-2 lg:grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3 lg:gap-5">
      {Array.from({ length: 10 }).map((_, i) => (
        <div key={i} className="flex flex-col animate-pulse" style={{ gap: '10px' }}>
          <div style={{ ...block, aspectRatio: '214/264', borderRadius: '16px' }} />
          <div style={{ ...block, height: '11px', width: '55%', borderRadius: '6px' }} />
          <div style={{ ...block, height: '13px', width: '75%', borderRadius: '6px' }} />
        </div>
      ))}
    </div>
  );
}

/** Rows of product cards, one row per type, as category pages show them. */
export function ProductRowsSkeleton() {
  return (
    <div className="flex flex-col animate-pulse" style={{ gap: '32px' }}>
      {[1, 2].map((i) => (
        <div key={i} className="flex flex-col" style={{ gap: '16px' }}>
          <div className="h-4 w-40 bg-[var(--bg-surface-elevated)] rounded" />
          <div className="flex overflow-x-auto hide-scrollbar" style={{ gap: '16px' }}>
            {[1, 2, 3, 4].map((j) => (
              <div key={j} className="flex-shrink-0 flex flex-col" style={{ width: '240px', gap: '12px' }}>
                <div className="rounded-[16px] bg-[var(--bg-surface-elevated)]" style={{ width: '240px', height: '320px' }} />
                <div className="h-4 w-3/4 bg-[var(--bg-surface-elevated)] rounded" />
                <div className="h-3 w-1/2 bg-[var(--bg-surface-elevated)] rounded" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** A page of products (a collection, a list) on its way. */
export function ListSkeleton({ children = <ProductGridSkeleton /> }: { children?: React.ReactNode }) {
  return (
    <div className="flex flex-col w-full" style={{ gap: '28px' }} aria-busy="true">
      <div className="flex lg:justify-center">
        <div className="animate-pulse" style={{ ...block, height: '30px', width: '180px', borderRadius: '8px' }} />
      </div>
      {children}
    </div>
  );
}

/** A category page on its way. */
export function CategorySkeleton() {
  return (
    <ListSkeleton>
      <ProductRowsSkeleton />
    </ListSkeleton>
  );
}
