/** Pure admin revenue/MRR filters — sandbox and demo never count as live revenue. */

export function isCountableMrrSubscription(row: {
  is_demo?: boolean | null;
  is_sandbox?: boolean | null;
}): boolean {
  if (row.is_demo === true) return false;
  if (row.is_sandbox === true) return false;
  return true;
}

export function isCountableRevenuePayment(row: {
  is_demo?: boolean | null;
  is_sandbox?: boolean | null;
  raw_payload?: { is_sandbox?: boolean; environment?: string } | null;
}): boolean {
  if (row.is_demo === true) return false;
  if (row.is_sandbox === true) return false;
  if (row.raw_payload?.is_sandbox === true) return false;
  if (row.raw_payload?.environment === "sandbox") return false;
  return true;
}
