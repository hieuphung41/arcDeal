import { Suspense } from "react";
import { Checkout } from "@/components/payment-links/Checkout";
export const metadata = {
  title: "Payment request · ArcDeal",
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};
async function Request({ params }: { params: Promise<{ slug: string }> }) {
  return <Checkout slug={(await params).slug} />;
}
export default function Page({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <div className="mx-auto max-w-2xl">
      <Suspense fallback={<p>ArcDeal…</p>}>
        <Request params={params} />
      </Suspense>
    </div>
  );
}
