"use client";
import { categoryName, levelName } from "@/lib/listing";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAccount, useReadContract, usePublicClient } from "wagmi";
import { type Hex } from "viem";
import { erc20Abi, escrowAbi } from "@/config/abi";
import { appChain, explorerAddress, explorerTx } from "@/config/chains";
import { deployment, tokenInfo } from "@/config/contracts";
import { period } from "@/lib/format";
import { useLang } from "@/lib/i18n";
import { useTx } from "@/lib/useTx";
import { validLink, units, eligible, totalOf, feeOf, dealArgs, type RequestLink } from "@/lib/payment-links/terms";
import { Card, Button, TxStatus, buttonBase, buttonStyles } from "../ui";
import { WalletButton } from "../WalletButton";
import { api, randomId, usePolicy, useSession, useTask, useText } from "./client";
import { Share } from "./Share";

export function Checkout({ slug }: { slug: string }) {
  const tr = useText(),
    { lang } = useLang(),
    { address } = useAccount();
  const result = useQuery({
    queryKey: ["payment-link", slug],
    queryFn: async () => {
      const link = await api<RequestLink>("read", { slug });
      if (link.slug !== slug || !(await validLink(link))) throw Error("INVALID");
      return { ...link, expired: Date.now() >= link.terms.expiry * 1000 };
    },
    retry: 1,
    refetchInterval: 20000,
  });
  if (result.isPending) return <p>{tr("Verifying request…", "Đang xác minh yêu cầu…")}</p>;
  if (result.isError)
    return (
      <Card>
        <p role="alert">
          {tr("This link is unavailable or could not be verified.", "Link không tồn tại hoặc chưa xác minh được.")}
        </p>
        <Button variant="ghost" onClick={() => result.refetch()}>
          {tr("Retry", "Thử lại")}
        </Button>
      </Card>
    );
  const link = result.data,
    t = link.terms,
    token = tokenInfo(t.token)!,
    total = totalOf(t),
    cost = feeOf(t);
  const owner = address?.toLowerCase() === t.freelancer.toLowerCase();
  return (
    <div className="space-y-5">
      <div className="guilloche border border-green/30 rounded-md p-5 sm:p-7">
        <div className="flex flex-wrap justify-between text-xs text-green-deep font-bold uppercase tracking-wider gap-2">
          <span>ArcDeal · {tr("Payment request", "Yêu cầu thanh toán")}</span>
          <span>{appChain.name}</span>
        </div>
        <h1 className="mt-6 text-2xl font-bold tracking-tight break-words">{t.title}</h1>
        <p className="figures text-3xl sm:text-4xl font-bold mt-2 break-all">
          {units(total)} {token.symbol}
        </p>
        <div className="mt-5 border-t border-dashed border-green/50 pt-4 space-y-2 text-sm">
          <p className="break-all">
            {tr("Recipient · signed", "Ví nhận · đã ký")}
            <br />
            <a href={explorerAddress(t.freelancer)} target="_blank" rel="noreferrer" className="figures underline">
              {t.freelancer}
            </a>
          </p>
          {t.client && (
            <p className="break-all">
              {tr("Client", "Khách hàng")} · {t.client}
            </p>
          )}
          <p>
            {tr("Expires", "Hết hạn")} · {new Date(t.expiry * 1000).toLocaleString()}
          </p>
        </div>
      </div>
      {owner && !link.deal && !link.revoked && !link.expired && <Share slug={slug} />}
      <Card className="space-y-4">
        <p className="text-sm font-semibold text-green-deep break-words">
          {categoryName(t.category, lang)} · {levelName(t.level, lang)}
          {t.skills && " · " + t.skills}
        </p>
        {t.description && <p className="whitespace-pre-wrap break-words text-sm">{t.description}</p>}
        <h2 className="font-bold">{tr("Milestones", "Các mốc")}</h2>
        {t.milestones.map((m, i) => (
          <div key={i} className="flex flex-wrap justify-between border-b border-dashed border-rule pb-3 gap-2">
            <span className="break-all">
              {i + 1}. {m.description}
            </span>
            <strong className="figures break-all">
              {units(BigInt(m.amount))} {token.symbol}
            </strong>
          </div>
        ))}
        <p className="text-sm">
          {tr("Delivery after acceptance", "Giao sau khi nhận deal")} · {period(t.delivery, lang)}
          <br />
          {tr("Review per milestone", "Duyệt mỗi mốc")} · {period(t.review, lang)}
        </p>
        <p className="text-sm">
          {tr("Fee", "Phí")} {t.fee / 100}% · {units(cost)} {token.symbol}
          <br />
          {tr("Freelancer receives if all approved", "Freelancer nhận nếu duyệt hết")} · {units(total - cost)} {token.symbol}
        </p>
        <p className="text-xs break-all">
          {tr("Arbiter", "Trọng tài")} · {t.arbiter}
        </p>
        <a className="text-sm underline" target="_blank" rel="noreferrer" href={explorerAddress(deployment!.escrow)}>
          {tr("Escrow contract", "Hợp đồng ký quỹ")}
        </a>
      </Card>
      {link.deal ? (
        <DealStatus id={link.deal} />
      ) : owner ? (
        <Card>
          {link.revoked
            ? tr("Revoked", "Đã thu hồi")
            : link.expired
              ? tr("Expired", "Đã hết hạn")
              : tr(
                  "Waiting for your client. Accept the funded deal before starting work.",
                  "Đang chờ khách hàng ký quỹ. Hãy nhận deal trước khi làm việc.",
                )}{" "}
          <Link href="/payment-links" className="underline">
            {tr("My links", "Link của tôi")}
          </Link>
        </Card>
      ) : (
        <Funding key={slug + address} link={link} />
      )}
    </div>
  );
}
function DealStatus({ id }: { id: string }) {
  const tr = useText();
  const { data } = useReadContract({
    address: deployment!.escrow,
    abi: escrowAbi,
    functionName: "getDeal",
    args: [BigInt(id)],
    chainId: appChain.id,
    query: { refetchInterval: 20000 },
  });
  return (
    <Card className="space-y-3">
      <p>
        {data
          ? [
              tr("Funded · awaiting acceptance", "Đã ký quỹ · chờ nhận deal"),
              tr("Active", "Đang thực hiện"),
              tr("Completed", "Hoàn thành"),
              tr("Cancelled", "Đã huỷ"),
            ][data.status]
          : tr("Deal created", "Đã tạo deal")}
      </p>
      <Link className={buttonBase + " " + buttonStyles.primary} href={"/deals/" + id}>
        {tr("View deal", "Xem deal")} #{id}
      </Link>
    </Card>
  );
}
function Funding({ link }: { link: RequestLink & { expired: boolean } }) {
  const router = useRouter();
  const { slug, terms: t } = link;
  const tr = useText(),
    { address, chainId } = useAccount(),
    policy = usePolicy(),
    login = useSession(),
    task = useTask(),
    tx = useTx();
  const rpc = usePublicClient({ chainId: appChain.id });
  const total = totalOf(t),
    escrow = deployment!.escrow;
  const key = "arcdeal.pending." + slug + "." + address;
  const [pending, setPending] = useState(() => localStorage.getItem(key) ?? "");
  const [recovery, setRecovery] = useState("");
  const [accepted, setAccepted] = useState(false);
  const opts = {
    address: t.token,
    abi: erc20Abi,
    chainId: appChain.id,
    query: { enabled: !!address },
  };
  const balance = useReadContract({
    ...opts,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
  });
  const allowance = useReadContract({
    ...opts,
    functionName: "allowance",
    args: address ? [address, escrow] : undefined,
  });
  const needs = (allowance.data ?? 0n) < total;
  const confirm = async (hash: string) => {
    await login();
    const result = await api<{ deal: string }>("confirm", { slug, tx: hash });
    localStorage.removeItem(key);
    router.push("/deals/" + result.deal);
  };
  async function fund() {
    if (!address || !rpc) return;
    if (localStorage.getItem(key)) {
      setPending(localStorage.getItem(key)!);
      return;
    }
    await login();
    const lease = randomId();
    await api("reserve", { slug, lease });
    let broadcast = false;
    try {
      const opts = { address: escrow, abi: escrowAbi } as const;
      const [fee, arbiter] = await Promise.all([
        rpc.readContract({ ...opts, functionName: "feeBps" }),
        rpc.readContract({ ...opts, functionName: "defaultArbiter" }),
      ]);
      if (fee !== t.fee || arbiter.toLowerCase() !== t.arbiter.toLowerCase() || Date.now() >= t.expiry * 1000)
        throw Error("INVALID");
      if (localStorage.getItem(key)) throw Error("busy");
      const hash = await tx.send(
        tr("Funding", "Đang ký quỹ"),
        {
          ...opts,
          account: address,
          chainId: appChain.id,
          functionName: "createDeal",
          args: dealArgs(t),
        },
        {
          askFirst: true,
          onSubmitted: (h) => {
            broadcast = true;
            setPending(h);
            localStorage.setItem(key, h);
          },
        },
      );
      if (hash) await confirm(hash);
    } finally {
      if (!broadcast) await api("release", { slug, lease }).catch(() => {});
    }
  }
  const unavailable =
    policy.failed ||
    policy.paused !== false ||
    policy.fee !== t.fee ||
    policy.arbiter?.toLowerCase() !== t.arbiter.toLowerCase();
  const locked = task.busy || !!tx.pending;
  return (
    <Card className="space-y-4">
      {pending ? (
        <>
          <p>
            {tr("Check the submitted transaction. Do not pay again.", "Kiểm tra giao dịch đã gửi. Không thanh toán lại.")}
          </p>
          <a className="block underline break-all text-xs" href={explorerTx(pending)}>
            {pending}
          </a>
          <Button
            disabled={locked}
            onClick={() =>
              task.run(async () => {
                const receipt = await rpc!.getTransactionReceipt({
                  hash: pending as Hex,
                });
                if (receipt.status === "reverted") {
                  localStorage.removeItem(key);
                  setPending("");
                  return;
                }
                await confirm(pending);
              })
            }
          >
            {tr("Check transaction", "Kiểm tra giao dịch")}
          </Button>
        </>
      ) : link.revoked || link.expired ? (
        <p>{tr("This link has expired or been revoked.", "Link đã hết hạn hoặc bị thu hồi.")}</p>
      ) : !address || chainId !== appChain.id ? (
        <WalletButton />
      ) : !eligible(t, address) ? (
        <p>{tr("Switch to the designated client wallet.", "Hãy chuyển sang ví khách hàng được chỉ định.")}</p>
      ) : unavailable ? (
        <p>
          {tr(
            "Checkout paused or contract terms unavailable or changed. Check with the freelancer.",
            "Tạm dừng ký quỹ. Chưa đọc được điều khoản hoặc điều khoản đã thay đổi. Liên hệ freelancer.",
          )}
        </p>
      ) : (
        <>
          <p className="text-sm">
            {tr("Balance", "Số dư")} · {balance.data === undefined ? "…" : units(balance.data)} {tokenInfo(t.token)?.symbol}
          </p>
          {balance.data !== undefined && balance.data < total && (
            <p>
              {tr("Short by", "Còn thiếu")} {units(total - balance.data)} {tokenInfo(t.token)?.symbol}
            </p>
          )}
          <label className="flex gap-2 items-start text-sm">
            <input className="mt-1" type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
            {tr(
              "I agree to lock the full amount. The terms are public. I can cancel before acceptance. The freelancer can claim submitted work after the review window.",
              "Tôi đồng ý khóa toàn bộ tiền và công khai điều khoản. Tôi có thể hủy trước khi freelancer nhận deal. Hết hạn duyệt, freelancer có thể tự nhận tiền cho mốc đã nộp.",
            )}
          </label>
          <Button
            disabled={
              locked || !accepted || balance.data === undefined || balance.data < total || allowance.data === undefined
            }
            busy={locked}
            onClick={() =>
              task.run(async () => {
                if (needs) {
                  await tx.send(tr("Approving", "Đang cấp quyền"), {
                    address: t.token,
                    abi: erc20Abi,
                    account: address,
                    chainId: appChain.id,
                    functionName: "approve",
                    args: [escrow, total],
                  });
                  await allowance.refetch();
                } else await fund();
              })
            }
          >
            {needs ? tr("Approve", "Cấp quyền") : tr("Fund escrow", "Ký quỹ")} {units(total)} {tokenInfo(t.token)?.symbol}
          </Button>
          <p className="text-xs text-ink-3">
            {tr(
              "Approval alone does not fund the deal. Keep USDC for network gas.",
              "Cấp quyền chưa chuyển tiền. Cần giữ USDC để trả phí mạng.",
            )}
          </p>
        </>
      )}
      {address && chainId === appChain.id && eligible(t, address) && (
        <details className="border-t border-rule pt-3 text-sm">
          <summary className="cursor-pointer text-green-deep font-semibold">
            {tr("Already funded? Recover a deal", "Đã ký quỹ? Khôi phục deal")}
          </summary>
          <p className="my-2">
            {tr(
              "Paste the transaction hash for creating this deal, not the token approval. This only checks the chain.",
              "Dán mã giao dịch tạo deal. Không dùng mã cấp quyền token. Bước này chỉ kiểm tra trên chuỗi.",
            )}
          </p>
          <input
            className="w-full border border-rule-strong rounded-md p-2 my-2"
            placeholder="0x…"
            aria-label={tr("Transaction hash", "Mã giao dịch")}
            value={recovery}
            onChange={(e) => setRecovery(e.target.value.trim())}
          />
          <Button
            variant="ghost"
            busy={locked}
            disabled={!/^0x[a-fA-F0-9]{64}$/.test(recovery)}
            onClick={() => task.run(() => confirm(recovery))}
          >
            {tr("Verify transaction", "Xác minh giao dịch")}
          </Button>
        </details>
      )}
      <TxStatus pending={tx.pending} error={tx.error} />
      {task.error && <p role="alert">{task.error}</p>}
    </Card>
  );
}
