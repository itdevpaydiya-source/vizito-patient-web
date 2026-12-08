import { useEffect, useState } from "react";
import apiClient from "./index";

/** Vizito platform fee on online payments + late-cancel window, from the server (GET /wallet/policy). */
export interface WalletPolicy { platform_fee: number; late_cancel_hours: number; free_rebook_days: number }
let cached: Promise<WalletPolicy> | null = null;
export const walletPolicy = () =>
  (cached ??= apiClient.get("/wallet/policy").then((r) => ({ platform_fee: Number(r.data?.platform_fee ?? 0), late_cancel_hours: Number(r.data?.late_cancel_hours ?? 2), free_rebook_days: Number(r.data?.free_rebook_days ?? 7) }))
    .catch((e) => { cached = null; throw e; }));

/** Fee for this patient at one business. waived = free rebook (a refunded booking of the same type within the window). */
export interface FeeQuote { fee: number; waived: boolean; validUntil: string | null }

/**
 * null while loading or if the fee could not be read (checkout must then not take payment).
 * With kind (APPOINTMENT = any doctor/hospital/home visit, LAB) the server checks the free rebook
 * the booking API applies the same rule, so the amount shown is the amount charged.
 */
export function usePlatformFeeQuote(kind?: "APPOINTMENT" | "LAB" | "HOME_CARE" | "BLOODBANK" | null): FeeQuote | null {
  const [q, setQ] = useState<FeeQuote | null>(null);
  useEffect(() => {
    let alive = true;
    setQ(null);
    const flat = () => walletPolicy().then((p) => ({ fee: p.platform_fee, waived: false, validUntil: null }));
    const load = kind
      ? apiClient.get("/wallet/me/fee", { params: { kind } })
          .then((r) => ({ fee: Number(r.data?.platform_fee ?? 0), waived: !!r.data?.waived, validUntil: r.data?.waiver?.valid_until ?? null }))
          .catch(flat) // not signed in yet etc.: the standard fee
      : flat();
    load.then((v) => alive && setQ(v)).catch(() => alive && setQ(null));
    return () => { alive = false; };
  }, [kind]);
  return q;
}

export function usePlatformFee(kind?: "APPOINTMENT" | "LAB" | null): number | null {
  return usePlatformFeeQuote(kind)?.fee ?? null;
}

/** Pharmacy order checkout fee (vizito-catalogue): 0 with a free rebook (a pharmacy order cancelled in time, within the window). */
export function useOrderFeeQuote(orderId: string | null | undefined): FeeQuote | null {
  const [q, setQ] = useState<FeeQuote | null>(null);
  useEffect(() => {
    let alive = true;
    setQ(null);
    if (!orderId) return;
    apiClient.get(`/orders/${orderId}/payment/fee`)
      .then((r) => ({ fee: Number(r.data?.platform_fee ?? 0), waived: !!r.data?.waived, validUntil: r.data?.waiver?.valid_until ?? null }))
      .catch(() => walletPolicy().then((p) => ({ fee: p.platform_fee, waived: false, validUntil: null })))
      .then((v) => alive && setQ(v)).catch(() => alive && setQ(null));
    return () => { alive = false; };
  }, [orderId]);
  return q;
}
