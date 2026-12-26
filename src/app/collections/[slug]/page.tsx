'use client';

import { useEffect } from 'react';
import { useParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useRemembered } from '@/lib/remembered';
import { ProductListPage } from '@/components/ProductListPage';
import type { ApiProduct } from '@/lib/api-types';

/**
 * A platform collection's product list. Fetches
 * GET /collections/platform/{slug} which returns { collection, products }.
 */
export default function CollectionPage() {
  const params = useParams();
  const slug = Array.isArray(params?.slug) ? params.slug[0] : (params?.slug as string | undefined);

  // Remembered per collection, like the data hooks: Back shows the list at
  // once (so a product's picture can fly home into its card) while a fresh
  // copy loads quietly.
  type Shown = { title: string; subtitle?: string; products: ApiProduct[]; loaded: boolean };
  const [shown, setShown] = useRemembered<Shown>(`collection:${slug ?? ''}`, {
    title: 'Collection',
    products: [],
    loaded: false,
  });
  const { title, subtitle, products } = shown;
  const loading = !shown.loaded;

  useEffect(() => {
    if (!slug) return;
    let alive = true;
    api
      .get(`/collections/platform/${slug}`, { params: { limit: 40 } })
      .then((res) => {
        if (!alive) return;
        const body = res.data?.data ?? res.data;
        const collection = body?.collection ?? body;
        const prods = body?.products?.data ?? body?.products ?? collection?.products ?? [];
        setShown({
          title: collection?.title || collection?.name || 'Collection',
          subtitle: collection?.description || undefined,
          products: Array.isArray(prods) ? prods : [],
          loaded: true,
        });
      })
      .catch(() => {
        if (alive) setShown((prev) => ({ ...prev, products: prev.loaded ? prev.products : [], loaded: true }));
      });
    return () => {
      alive = false;
    };
  }, [slug, setShown]);

  return (
    <ProductListPage
      title={title}
      subtitle={loading ? undefined : subtitle ?? `${products.length} item${products.length === 1 ? '' : 's'}`}
      products={products}
      loading={loading}
      emptyText="No products in this collection yet."
    />
  );
}
