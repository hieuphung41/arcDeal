"use client";
import { useAccount, useSignMessage, useReadContract } from "wagmi";
import { useState } from "react";
import { appChain } from "@/config/chains";
import { escrowAbi } from "@/config/abi";
import { deployment } from "@/config/contracts";
import { useLang } from "@/lib/i18n";

export function useText() {
  const { lang } = useLang();
  return (en: string, vi: string) => (lang === "vi" ? vi : en);
}
export const randomId = () => crypto.randomUUID().replaceAll("-", "");
export async function api<T = boolean>(op: string, p: object = {}): Promise<T> {
  const response = await fetch("/api/payment-links", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ op, ...p }),
    cache: "no-store",
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error);
  return result;
}
export function useSession() {
  const { address } = useAccount();
  const { signMessageAsync } = useSignMessage();
  return async () => {
    if (!address) throw Error("AUTH");
    const { wallet } = await api<{ wallet: string | null }>("session");
    if (wallet === address.toLowerCase()) return;
    const { message } = await api<{ message: string }>("nonce", {
      wallet: address,
    });
    const signature = await signMessageAsync({ message, account: address });
    await api("login", { message, signature });
  };
}
export function useTask() {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const tr = useText();
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      const code = e instanceof Error ? e.message : "";
      const messages: Record<string, string> = {
        MISSING: tr("Link not found.", "Không tìm thấy liên kết."),
        AUTH: tr("Please sign in again.", "Hãy xác thực ví lại."),
        busy: tr(
          "Checkout in progress. Retry in 10 minutes.",
          "Đang có phiên thanh toán. Thử lại sau 10 phút.",
        ),
        closed: tr(
          "Link closed. Refresh the page.",
          "Link đã đóng. Hãy tải lại trang.",
        ),
        duplicate: tr(
          "A different deal was already linked. Check your deals.",
          "Link đã có deal khác. Kiểm tra danh sách deal.",
        ),
        MISMATCH: tr(
          "Terms differ. Check the transaction before continuing.",
          "Điều khoản không khớp. Kiểm tra giao dịch trước khi tiếp tục.",
        ),
        INVALID: tr(
          "Check the terms, wallet and signature.",
          "Kiểm tra điều khoản, ví và chữ ký.",
        ),
        CONFIG: tr(
          "Payment links are not configured here.",
          "Môi trường này chưa cấu hình Payment Link.",
        ),
        LIMIT: tr(
          "Too many requests. Retry in one minute.",
          "Vui lòng thử lại sau một phút.",
        ),
      };
      setError(
        messages[code] ??
          (/reject|denied/i.test(code)
            ? tr("Signature declined.", "Đã từ chối ký.")
            : tr(
                "Could not verify. Check your connection and retry.",
                "Chưa xác minh được. Kiểm tra kết nối và thử lại.",
              )),
      );
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run };
}
export function usePolicy() {
  const options = {
    address: deployment?.escrow,
    abi: escrowAbi,
    chainId: appChain.id,
    query: { enabled: !!deployment, refetchInterval: 30000 },
  };
  const fee = useReadContract({ ...options, functionName: "feeBps" });
  const arb = useReadContract({ ...options, functionName: "defaultArbiter" });
  const paused = useReadContract({ ...options, functionName: "paused" });
  return {
    fee: fee.data,
    arbiter: arb.data,
    paused: paused.data,
    failed: fee.isError || arb.isError || paused.isError,
  };
}
