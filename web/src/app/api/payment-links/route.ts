import { NextRequest, NextResponse } from "next/server";
import { createHash, randomBytes } from "node:crypto";
import { createPublicClient, http, fallback, getAddress, verifyMessage } from "viem";
import { createSiweMessage, parseSiweMessage } from "viem/siwe";
import { z } from "zod";
import { db } from "@/lib/payment-links/db";
import { termsSchema, validLink, calldata, created, eligible, type RequestLink } from "@/lib/payment-links/terms";
import { appChain } from "@/config/chains";
import { deployment } from "@/config/contracts";
import { escrowAbi } from "@/config/abi";

const hash = (v: string) => createHash("sha256").update(v).digest("hex");
const random = () => randomBytes(32).toString("hex");
const rpc = createPublicClient({
  chain: appChain,
  transport: fallback(appChain.rpcUrls.default.http.map((url) => http(url, { timeout: 7000, retryCount: 0 }))),
});
const hex = (length: number) =>
  z
    .string()
    .regex(new RegExp("^0x[a-fA-F0-9]{" + length + "}$"))
    .transform((x) => x as `0x${string}`);
const slugType = z.string().regex(/^[a-f0-9]{32}$/);
const json = (value: unknown, status = 200) =>
  NextResponse.json(value, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const fail = (error: string, status = 400) => json({ error }, status);
const cookie = "arc-link-session";
async function current(req: NextRequest) {
  const token = req.cookies.get(cookie)?.value;
  return token ? db<string | null>("session", { token: hash("session:" + token) }) : null;
}
export async function POST(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const host = req.headers.get("host") ?? url.host;
    const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
    const origin = (local ? url.protocol : "https:") + "//" + host;
    if (req.headers.get("origin") !== origin || !req.headers.get("content-type")?.startsWith("application/json"))
      return fail("ORIGIN", 403);
    if (!deployment) return fail("CONFIG", 503);
    if (Number(req.headers.get("content-length")) > 150000) return fail("SIZE", 413);
    const body = await req.text();
    if (body.length > 150000) return fail("SIZE", 413);
    const b = JSON.parse(body);
    const ip = req.headers.get("x-vercel-forwarded-for") ?? req.headers.get("x-real-ip") ?? "local";
    if ((await db<number>("limit", { key: hash(ip) })) > 120) return fail("LIMIT", 429);
    if (b.op === "nonce") {
      const address = getAddress(hex(40).parse(b.wallet));
      const message = createSiweMessage({
        address,
        domain: new URL(origin).host,
        uri: origin,
        version: "1",
        chainId: appChain.id,
        nonce: random(),
        statement: "Sign in to ArcDeal Payment Links. No transfer or token approval.",
        expirationTime: new Date(Date.now() + 300000),
      });
      await db("nonce", {
        wallet: address.toLowerCase(),
        token: hash("nonce:" + message),
      });
      return json({ message });
    }
    if (b.op === "login") {
      const message = z.string().max(1500).parse(b.message);
      const { address, uri } = parseSiweMessage(message);
      if (
        !address ||
        uri !== origin ||
        !(await verifyMessage({
          address,
          message,
          signature: hex(130).parse(b.signature),
        }))
      )
        return fail("AUTH", 401);
      const token = random();
      await db("login", {
        wallet: address.toLowerCase(),
        nonce: hash("nonce:" + message),
        token: hash("session:" + token),
      });
      const res = json({ ok: true });
      res.cookies.set(cookie, token, {
        httpOnly: true,
        secure: origin.startsWith("https:"),
        sameSite: "strict",
        path: "/api/payment-links",
        maxAge: 7200,
      });
      return res;
    }
    const wallet = await current(req);
    if (b.op === "session") return json({ wallet });
    if (b.op === "list") return wallet ? json(await db("list", { wallet })) : fail("AUTH", 401);
    const slug = slugType.parse(b.slug);
    if (b.op === "create") {
      const terms = termsSchema.parse(b.terms),
        signature = hex(130).parse(b.signature);
      if (wallet !== terms.freelancer.toLowerCase()) return fail("AUTH", 401);
      if (
        terms.expiry <= Date.now() / 1000 ||
        terms.expiry > Date.now() / 1000 + 31 * 86400 ||
        !(await validLink({
          terms,
          signature,
          slug,
          deal: null,
          tx: null,
          revoked: false,
        }))
      )
        return fail("INVALID");
      await db("create", { slug, wallet, terms, signature });
      return json({ slug });
    }
    const link = await db<RequestLink | null>("read", { slug });
    if (!link) return fail("MISSING", 404);
    if (b.op === "read") return json(link);
    if (!wallet) return fail("AUTH", 401);
    if (b.op === "revoke" && wallet === link.terms.freelancer.toLowerCase())
      return json(await db("revoke", { slug, wallet }));
    const t = link.terms;
    if (!eligible(t, wallet) || !(await validLink(link))) return fail("INVALID", 403);
    if (b.op === "reserve" || b.op === "release") {
      return json(await db(b.op, { slug, wallet, lease: slugType.parse(b.lease) }));
    }
    if (b.op === "confirm") {
      const tx = hex(64).parse(b.tx).toLowerCase() as `0x${string}`;
      const [transaction, receipt] = await Promise.all([
        rpc.getTransaction({ hash: tx }),
        rpc.getTransactionReceipt({ hash: tx }),
      ]);
      const event = created(receipt.logs);
      if (
        receipt.status !== "success" ||
        transaction.from.toLowerCase() !== wallet ||
        transaction.to?.toLowerCase() !== deployment.escrow.toLowerCase() ||
        transaction.input.toLowerCase() !== calldata(t).toLowerCase() ||
        !event ||
        event.client.toLowerCase() !== wallet
      )
        return fail("MISMATCH");
      const deal = await rpc.readContract({
        abi: escrowAbi,
        address: deployment.escrow,
        functionName: "getDeal",
        args: [event.dealId],
      });
      if (deal.feeBps !== t.fee || deal.arbiter.toLowerCase() !== t.arbiter.toLowerCase()) return fail("MISMATCH");
      await db("confirm", { slug, wallet, tx, deal: String(event.dealId) });
      return json({ deal: String(event.dealId) });
    }
    return fail("INVALID");
  } catch (e) {
    const code = e instanceof Error ? e.message : "";
    if (["busy", "closed", "duplicate"].includes(code)) return fail(code, 409);
    if (code === "invalid nonce") return fail("AUTH", 401);
    if (e instanceof z.ZodError || e instanceof SyntaxError) return fail("INVALID");
    return fail(["CONFIG", "DATABASE"].includes(code) ? code : "RETRY", 503);
  }
}
