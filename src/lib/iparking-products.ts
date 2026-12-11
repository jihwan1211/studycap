export type FreeProduct = {key: string; minutes: number};

export const FREE_PRODUCTS: readonly FreeProduct[] = [
  {key: "AAT60F_1", minutes: 60},
  {key: "AAT30F_1", minutes: 30},
  {key: "AAT10F_1", minutes: 10},
];

export const FREE_PRODUCT_KEYS: ReadonlySet<string> = new Set(FREE_PRODUCTS.map(product => product.key));

export type ProductCount = {key: string; count: number};

export function decomposeMinutes(minutes: number, stock?: Readonly<Record<string, number>>): ProductCount[] | null {
  if (!Number.isInteger(minutes) || minutes <= 0 || minutes % 10 !== 0) throw new Error(`10분 단위의 양수만 나눌 수 있습니다: ${minutes}`);
  let remaining = minutes;
  const result: ProductCount[] = [];
  for (const product of FREE_PRODUCTS) {
    const available = stock ? stock[product.key] ?? 0 : Number.MAX_SAFE_INTEGER;
    if (!Number.isSafeInteger(available) || available <= 0) continue;
    const count = Math.min(Math.floor(remaining / product.minutes), available);
    if (count > 0) result.push({key: product.key, count});
    remaining -= count * product.minutes;
  }
  return remaining === 0 ? result : null;
}
