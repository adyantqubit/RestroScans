/** GST percent for a bill line. Prefer the restaurant's configured rate.
 *  Back-calculating from rounded tax paisa shows 2.49 instead of 2.50,
 *  and rounding that result to an integer shows 2.00.
 */
export function taxRateLabel(configured, amount, base) {
  const rate = Number(configured);
  if (Number.isFinite(rate) && rate > 0) return rate.toFixed(2);
  const taxable = Number(base);
  const tax = Number(amount);
  if (!taxable) return "0.00";
  return ((tax / taxable) * 100).toFixed(2);
}
