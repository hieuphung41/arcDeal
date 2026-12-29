"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAccount } from "wagmi";
import { appChain } from "@/config/chains";
import { tokenInfo } from "@/config/contracts";
import { Button, Card, buttonBase, buttonStyles } from "@/components/ui";
import { WalletButton } from "@/components/WalletButton";
import {
  api,
  useSession,
  useText,
  useTask,
} from "@/components/payment-links/client";

import { totalOf, units, type RequestLink } from "@/lib/payment-links/terms";

export default function Links() {
  const { address, chainId } = useAccount();
  const tr = useText();
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h1 className="text-3xl font-bold tracking-tight">
          {tr("Payment links", "Link thanh toán")}
        </h1>
        <Link
          className={buttonBase + " " + buttonStyles.primary}
          href="/payment-links/new"
        >
          + {tr("Create link", "Tạo link")}
        </Link>
      </div>
      <section className="guilloche border border-green/30 rounded-md p-6 space-y-3">
        <p className="figures text-xs tracking-widest uppercase text-green-deep">
          ArcDeal · {appChain.name}
        </p>
        <h2 className="text-2xl font-bold max-w-xl">
          {tr(
            "Send your client a deal ready to fund.",
            "Gửi khách hàng một deal sẵn sàng ký quỹ.",
          )}
        </h2>
        <p className="text-sm max-w-xl">
          {tr(
            "Set milestones and sign for free. Your client funds the escrow. Accept the deal before starting work.",
            "Chia mốc và ký miễn phí. Khách hàng khóa tiền trong hợp đồng. Bạn nhận deal trước khi bắt đầu làm.",
          )}
        </p>
      </section>
      {!address || chainId !== appChain.id ? (
        <WalletButton />
      ) : (
        <Manager key={address} address={address} />
      )}
    </div>
  );
}
function Manager({ address }: { address: string }) {
  const [now,setNow]=useState(0);
  const [links, setLinks] = useState<RequestLink[]>();
  const task = useTask(),
    login = useSession(),
    tr = useText(),
    router = useRouter();
  const load = async () => {
    await login();
    setNow(Date.now());
    setLinks(await api<RequestLink[]>("list"));
  };
  return (
    <section className="space-y-4">
      <div className="flex gap-3 flex-wrap">
        <Button variant="ghost" busy={task.busy} onClick={() => task.run(load)}>
          {links
            ? tr("Refresh", "Cập nhật")
            : tr("View my links", "Xem link của tôi")}
        </Button>
        <Link
          className={buttonBase + " " + buttonStyles.ghost}
          href="/payment-links/new?draft=1"
        >
          {tr("Open local draft", "Mở nháp trên máy")}
        </Link>
      </div>
      {task.error && <p role="alert">{task.error}</p>}
      {links?.length === 0 && (
        <p>{tr("No payment links yet.", "Bạn chưa tạo link nào.")}</p>
      )}
      {links?.map((l) => {
        const t = l.terms,
          expired = t.expiry * 1000 < now;
        return (
          <Card key={l.slug} className="space-y-3">
            <div className="flex flex-wrap justify-between gap-2">
              <Link
                href={"/pay/" + l.slug}
                className="text-lg font-bold break-all underline underline-offset-4"
              >
                {t.title}
              </Link>
              <span className="figures font-bold">
                {units(totalOf(t))} {tokenInfo(t.token)?.symbol}
              </span>
            </div>
            <p className="text-sm text-green-deep">
              {l.deal
                ? tr("Linked to deal", "Đã tạo deal") + " #" + l.deal
                : l.revoked
                  ? tr("Revoked", "Đã thu hồi")
                  : expired
                    ? tr("Expired", "Hết hạn")
                    : tr("Awaiting funding", "Chờ ký quỹ")}{" "}
              · {new Date(t.expiry * 1000).toLocaleString()}
            </p>
            <div className="flex flex-wrap gap-2">
              <Link
                className={buttonBase + " " + buttonStyles.primary}
                href={l.deal ? "/deals/" + l.deal : "/pay/" + l.slug}
              >
                {l.deal
                  ? tr("View deal", "Xem deal")
                  : tr("View & share", "Xem và chia sẻ")}
              </Link>
              <Button
                variant="ghost"
                onClick={() => {
                  sessionStorage.setItem(
                    "arc-copy-" + address,
                    JSON.stringify({ ...t, client: t.client ?? "" }),
                  );
                  router.push("/payment-links/new?copy=1");
                }}
              >
                {tr("Duplicate", "Nhân bản")}
              </Button>
              {!l.deal && !l.revoked && !expired && (
                <Button
                  variant="danger"
                  disabled={task.busy}
                  onClick={() => {
                    if (
                      confirm(
                        tr(
                          "Revoke this link? This cannot cancel an on-chain transaction.",
                          "Thu hồi link? Thao tác này không hủy giao dịch trên chuỗi.",
                        ),
                      )
                    )
                      task.run(async () => {
                        await login();
                        await api("revoke", { slug: l.slug });
                        await load();
                      });
                  }}
                >
                  {tr("Revoke", "Thu hồi")}
                </Button>
              )}
            </div>
          </Card>
        );
      })}
    </section>
  );
}
