export interface RefundResult {
  ok: boolean;
  providerId: string;
}

export const gateway = {
  async refund(orderId: string, amount: number): Promise<RefundResult> {
    if (amount <= 0) throw new Error('amount must be positive');
    return { ok: true, providerId: `re_${orderId}` };
  },
};
