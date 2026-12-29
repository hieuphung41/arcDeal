"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { api, useText } from "./client";
import { validLink, type RequestLink } from "@/lib/payment-links/terms";

export function RequestReference({ description, id }: { description: string; id: string }) {
  const slug = description.match(/(?:^|\n)ArcDeal ref: ([0-9a-f]{32})$/)?.[1];
  const tr = useText();
  const { data } = useQuery({
    queryKey: ["linked-request", slug, id],
    enabled: !!slug,
    retry: false,
    queryFn: async () => {
      const link = await api<RequestLink>("read", { slug });
      return link.slug === slug && link.deal === id && (await validLink(link));
    },
  });
  return data ? (
    <Link className="text-sm underline text-green-deep" href={"/pay/" + slug}>
      {tr("View signed payment request", "Xem yêu cầu thanh toán đã ký")}
    </Link>
  ) : null;
}
