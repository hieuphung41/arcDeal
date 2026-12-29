"use client";
import { useState } from "react";
import { useAccount, useSignTypedData } from "wagmi";
import { useRouter } from "next/navigation";
import { zeroAddress } from "viem";
import { appChain } from "@/config/chains";
import { tokenInfo } from "@/config/contracts";
import {
  termsSchema,
  typed,
  units,
  type Terms,
} from "@/lib/payment-links/terms";
import { Button, Field, inputCls } from "../ui";
import { WalletButton } from "../WalletButton";
import {
  api,
  randomId,
  usePolicy,
  useSession,
  useTask,
  useText,
} from "./client";

export type Draft = Omit<
  Terms,
  "fee" | "arbiter" | "freelancer" | "expiry" | "reference" | "client"
> & { client: string };
export const draftKey = (address: string) =>
  "arcdeal.draft." + appChain.id + "." + address.toLowerCase();
export function Publish({
  draft,
  problems,
}: {
  draft: Draft;
  problems: string[];
}) {
  const [days, setDays] = useState(7),
    [saved, setSaved] = useState(false);
  const tr = useText(),
    login = useSession(),
    { address, chainId } = useAccount(),
    { signTypedDataAsync } = useSignTypedData(),
    { fee, arbiter, paused, failed } = usePolicy();
  const task = useTask(),
    router = useRouter();
  const total = draft.milestones.reduce((a, m) => a + BigInt(m.amount), 0n);
  const cost = draft.milestones.reduce(
    (a, m) => a + (BigInt(m.amount) * BigInt(fee ?? 0)) / 10000n,
    0n,
  );
  const symbol = tokenInfo(draft.token)?.symbol;
  const ready = fee !== undefined && arbiter && paused === false && !failed;
  const submit = () =>
    task.run(async () => {
      if (!address || !ready) return;
      const slug = randomId();
      const data = termsSchema.safeParse({
        ...draft,
        client: draft.client || null,
        reference: slug,
        freelancer: address,
        fee,
        arbiter: arbiter ?? zeroAddress,
        expiry: Math.floor(Date.now() / 1000) + days * 86400,
      });
      if (!data.success) throw Error("INVALID");
      await login();
      const signature = await signTypedDataAsync({
        ...typed(data.data),
        account: address,
      });
      await api("create", { slug, terms: data.data, signature });
      localStorage.removeItem(draftKey(address));
      router.push("/pay/" + slug);
    });
  return (
    <section className="guilloche rounded-md border border-green/30 p-5 space-y-4">
      <div className="flex justify-between items-end gap-3 flex-wrap">
        <div>
          <p className="text-xs font-semibold text-green-deep">
            {tr("Payment request", "Yêu cầu thanh toán")}
          </p>
          <p className="figures text-3xl font-bold break-all">
            {units(total)} {symbol}
          </p>
        </div>
        <Field label={tr("Link expires in", "Hiệu lực link")}>
          <select
            className={inputCls}
            value={days}
            onChange={(e) => setDays(+e.target.value)}
          >
            {[1, 3, 7, 14, 30].map((n) => (
              <option key={n} value={n}>
                {n} {tr(n === 1 ? "day" : "days", "ngày")}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="space-y-2 border-y border-green/30 py-3">
        {draft.milestones.map((m, i) => (
          <div className="flex justify-between gap-3 text-sm" key={i}>
            <span className="break-all">
              {i + 1}. {m.description || "…"}
            </span>
            <b className="figures">{units(BigInt(m.amount))}</b>
          </div>
        ))}
      </div>
      {ready ? (
        <>
          <p className="text-sm">
            {tr("Fee", "Phí")} {fee / 100}% · {units(cost)} {symbol} ·{" "}
            <strong>
              {tr("Estimated net", "Dự kiến nhận")} {units(total - cost)}{" "}
              {symbol}
            </strong>
          </p>
          <p className="break-all text-xs">
            {tr("Arbiter", "Trọng tài")} · {arbiter}
          </p>
        </>
      ) : (
        <p>{tr("Checking contract settings…", "Đang kiểm tra hợp đồng…")}</p>
      )}
      <p className="text-sm">
        {tr(
          "Sign in and sign these terms without gas. Anyone with the link can read them. Funded terms become public on Arc.",
          "Xác thực ví và ký điều khoản không mất gas. Ai có link cũng đọc được. Khi ký quỹ, điều khoản sẽ công khai trên Arc.",
        )}
      </p>
      {address && (
        <p className="text-xs break-all">
          {tr("Recipient", "Ví nhận")} · {address}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {!address || chainId !== appChain.id ? (
          <WalletButton />
        ) : (
          <>
            <Button
              disabled={!ready || !!problems.length}
              busy={task.busy}
              onClick={submit}
            >
              {tr("Sign & create link", "Ký và tạo link")}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                localStorage.setItem(draftKey(address), JSON.stringify(draft));
                setSaved(true);
              }}
            >
              {tr("Save draft on device", "Lưu nháp trên máy")}
            </Button>
          </>
        )}
      </div>
      {saved && (
        <p role="status">
          {tr(
            "Snapshot saved on this device.",
            "Đã lưu bản nháp tại thời điểm này.",
          )}
        </p>
      )}
      {problems.map((x) => (
        <p className="text-xs" key={x}>
          {x}
        </p>
      ))}
      {task.error && <p role="alert">{task.error}</p>}
    </section>
  );
}
