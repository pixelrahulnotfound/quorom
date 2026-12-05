import { listProducts, type Product } from './products.js';

export function searchProducts(term: string): Product[] {
  const needle = term.trim().toLowerCase();
  if (needle.length === 0) return [];
  return listProducts().filter((product) => product.name.toLowerCase().includes(needle));
}
