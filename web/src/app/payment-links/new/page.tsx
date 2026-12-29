"use client";
import { Suspense } from "react";
import Link from "next/link";
import { useAccount } from "wagmi";
import { useSearchParams } from "next/navigation";
import { NewDealForm } from "@/components/NewDealForm";
import { useText } from "@/components/payment-links/client";
import { draftKey } from "@/components/payment-links/Publish";
import { WalletButton } from "@/components/WalletButton";
function Editor() {
  const tr = useText(),
    params = useSearchParams(),
    { address } = useAccount();
  const restore = params.has("draft") || params.has("copy");
  if (restore && !address) return <WalletButton />;
  const data =
    restore && address && typeof window !== "undefined"
      ? params.has("copy")
        ? sessionStorage.getItem("arc-copy-" + address)
        : localStorage.getItem(draftKey(address))
      : null;
  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <Link
        href="/payment-links"
        className="text-green-deep text-sm font-semibold"
      >
        ← {tr("Payment links", "Link thanh toán")}
      </Link>
      <h1 className="font-bold tracking-tight text-3xl">
        {tr("Create a payment link", "Tạo link thanh toán")}
      </h1>
      <p className="text-ink-2">
        {tr(
          "You are the freelancer. Your client will review these milestones and fund the full amount.",
          "Bạn là freelancer. Khách hàng sẽ xem các mốc và ký quỹ toàn bộ ngân sách.",
        )}
      </p>
      {restore && !data && (
        <p>
          {tr("No draft found for this wallet.", "Ví này chưa có bản nháp.")}
        </p>
      )}
      <NewDealForm
        key={restore ? String(address) : "new"}
        request
        initial={data ? JSON.parse(data) : undefined}
      />
    </div>
  );
}
export default function Page() {
  return (
    <Suspense>
      <Editor />
    </Suspense>
  );
}
