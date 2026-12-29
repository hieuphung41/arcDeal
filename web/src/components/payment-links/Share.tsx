"use client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button, buttonBase, buttonStyles, Card } from "../ui";
import { useText } from "./client";
export function Share({ slug }: { slug: string }) {
  const tr = useText(),
    [copied, setCopied] = useState(false);
  const url = window.location.origin + "/pay/" + slug;
  const qr = useQuery({
    queryKey: ["qr", url],
    queryFn: async () =>
      (await import("qrcode")).toDataURL(url, {
        width: 420,
        margin: 3,
        color: { dark: "#12392f" },
      }),
  });
  return (
    <Card className="flex flex-wrap items-center gap-4">
      {qr.data && (
        <a
          href={qr.data}
          download="ArcDeal.png"
          className="text-xs text-green-deep text-center font-semibold"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img alt="QR" width={124} height={124} src={qr.data} />
          {tr("Download QR", "Tải mã QR")}
        </a>
      )}
      <div className="flex-1 min-w-48 space-y-3">
        <h2 className="font-bold">{tr("Share this link", "Chia sẻ link")}</h2>
        <p className="text-sm break-all">{url}</p>
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={async () => {
              await navigator.clipboard.writeText(url);
              setCopied(true);
            }}
          >
            {copied ? tr("Copied", "Đã sao chép") : tr("Copy link", "Sao chép")}
          </Button>
          <a
            className={buttonBase + " " + buttonStyles.ghost}
            href={"mailto:?subject=ArcDeal&body=" + encodeURIComponent(url)}
          >
            Email
          </a>
          <a
            className={buttonBase + " " + buttonStyles.ghost}
            target="_blank"
            rel="noreferrer"
            href={"https://t.me/share/url?url=" + encodeURIComponent(url)}
          >
            Telegram
          </a>
        </div>
      </div>
    </Card>
  );
}
