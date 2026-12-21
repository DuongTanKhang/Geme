export function marketingRatios(input: { spend: number; spendComplete: boolean; paidOrders: number; paidRevenue: number }) {
  const { spend, spendComplete, paidOrders, paidRevenue } = input;
  return {
    cpa: spendComplete && paidOrders > 0 ? Math.round(spend / paidOrders) : null,
    roas: spendComplete && spend > 0 ? paidRevenue / spend : null,
  };
}

export function clickThroughRate(clicks: number | null, impressions: number | null) {
  return clicks != null && impressions != null && impressions > 0 ? clicks / impressions : null;
}
