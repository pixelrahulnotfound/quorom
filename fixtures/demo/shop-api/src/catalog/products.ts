export interface Product {
  id: string;
  name: string;
  price: number;
}

const products: Product[] = [
  { id: 'sku-1', name: 'Demo mug', price: 1200 },
  { id: 'sku-2', name: 'Demo shirt', price: 2400 },
];

export function listProducts(): Product[] {
  return products;
}
