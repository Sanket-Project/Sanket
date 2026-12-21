import type { SizeCell, StyleBlock } from '@/api/buyingSheet';
import { bySize } from './matrixColumns';

export interface SoldOutSize { style: StyleBlock; tier: 'winning' | 'moderate'; colour: string; size: string; cell: SizeCell }

/** Sizes with no stock that are still selling, across Winning and Moderate, most sold first. */
export function soldOutSizes(winning: StyleBlock[], moderate: StyleBlock[]): SoldOutSize[] {
  const tiers: [StyleBlock[], SoldOutSize['tier']][] = [[winning, 'winning'], [moderate, 'moderate']];
  return tiers
    .flatMap(([styles, tier]) => styles.flatMap(style => style.colours.flatMap(colour => Object.entries(colour.cells)
      .filter(([, cell]) => cell.broken === 'red')
      .map(([size, cell]) => ({ style, tier, colour: colour.colour, size, cell })))))
    .sort((a, b) => b.cell.sold - a.cell.sold || a.style.name.localeCompare(b.style.name)
      || a.colour.localeCompare(b.colour) || bySize(a.size, b.size));
}
