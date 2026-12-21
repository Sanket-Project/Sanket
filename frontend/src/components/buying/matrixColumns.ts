import type { StyleBlock } from '@/api/buyingSheet';

const BASE_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
const LARGE_SIZES = ['3XL', '4XL', '5XL', '6XL', 'FREE'];

export const lockKey = (productId: string, colour: string) => `${productId}::${colour}`;

const ORDER = [...BASE_SIZES, ...LARGE_SIZES];
const rank = (size: string) => { const i = ORDER.indexOf(size); return i < 0 ? ORDER.length : i; };

export const bySize = (a: string, b: string) => rank(a) - rank(b) || a.localeCompare(b);

export function sizeColumns(styles: StyleBlock[]) {
  const extra = [...new Set(styles.flatMap(style => style.sizes))].filter(size => !BASE_SIZES.includes(size));
  return [...BASE_SIZES, ...extra.sort(bySize)];
}
