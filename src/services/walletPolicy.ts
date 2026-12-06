import { useEffect, useState } from "react";
import apiClient from "./index";

/** Vizito platform fee on online payments + late-cancel window, from the server (GET /wallet/policy). */
export interface WalletPolicy { platform_fee: number; late_cancel_hours: number }
let cached: Promise<WalletPolicy> | null = null;
export const walletPolicy = () =>
  (cached ??= apiClient.get("/wallet/policy").then((r) => ({ platform_fee: Number(r.data?.platform_fee ?? 0), late_cancel_hours: Number(r.data?.late_cancel_hours ?? 2) }))
    .catch((e) => { cached = null; throw e; }));

/** null while loading or if the policy could not be read (checkout must then not take payment). */
export function usePlatformFee(): number | null {
  const [fee, setFee] = useState<number | null>(null);
  useEffect(() => { let alive = true; walletPolicy().then((p) => alive && setFee(p.platform_fee)).catch(() => alive && setFee(null)); return () => { alive = false; }; }, []);
  return fee;
}
