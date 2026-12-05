// Prices are USD per 1M tokens. Confirm against the provider before launch.
export interface ModelPrice {
  inputPerMillion: number;
  outputPerMillion: number;
}

export const PRICING: Record<string, ModelPrice> = {
  'claude-sonnet-4-5': { inputPerMillion: 3, outputPerMillion: 15 },
  'claude-sonnet-5-5': { inputPerMillion: 3, outputPerMillion: 15 },
  'claude-haiku-4-5': { inputPerMillion: 1, outputPerMillion: 5 },
  'claude-haiku-5-5': { inputPerMillion: 1, outputPerMillion: 5 },
};

export const DEFAULT_PRICE: ModelPrice = { inputPerMillion: 3, outputPerMillion: 15 };

export function estimateUsd(model: string, tokensIn: number, tokensOut: number): number {
  const price = PRICING[model] ?? DEFAULT_PRICE;
  return (tokensIn / 1_000_000) * price.inputPerMillion + (tokensOut / 1_000_000) * price.outputPerMillion;
}

export function roundUsd(usd: number): number {
  return Math.round(usd * 10_000) / 10_000;
}
