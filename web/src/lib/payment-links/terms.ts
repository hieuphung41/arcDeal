import { z } from "zod";
import {
  isAddress,
  zeroAddress,
  formatUnits,
  verifyTypedData,
  encodeFunctionData,
  parseEventLogs,
  type Hex,
  type Log,
} from "viem";
import { appChain } from "@/config/chains";
import { deployment, TOKENS } from "@/config/contracts";
import { escrowAbi } from "@/config/abi";

const wallet = z
  .string()
  .refine((v) => isAddress(v) && v !== zeroAddress)
  .transform((v) => v as Hex);
const bytes = (n: number) =>
  z
    .string()
    .refine(
      (v) => !v.includes("\0") && new TextEncoder().encode(v).length <= n,
    );
export const termsSchema = z
  .object({
    reference: z.string().regex(/^[a-f0-9]{32}$/),
    freelancer: wallet,
    client: wallet.nullable(),
    token: wallet.refine((v) => TOKENS.some((t) => t.address === v)),
    arbiter: wallet,
    fee: z.number().int().min(0).max(1000),
    title: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .refine((v) => !v.includes("\0")),
    description: bytes(3900),
    review: z.number().int().min(300).max(2592000),
    delivery: z.number().int().min(300).max(31536000),
    category: z.number().int().min(0).max(11),
    level: z.number().int().min(0).max(2),
    skills: bytes(300),
    expiry: z.number().int().positive().max(4102444800),
    milestones: z
      .array(
        z.object({
          description: bytes(4000).refine((v) => !!v.trim()),
          amount: z.string().regex(/^[1-9][0-9]{0,72}$/),
        }),
      )
      .min(1)
      .max(20),
  })
  .strict()
  .refine(
    (t) =>
      new Set([t.freelancer, t.client, t.arbiter].map((a) => a?.toLowerCase()))
        .size === 3,
  );
export type Terms = z.infer<typeof termsSchema>;
export type RequestLink = {
  slug: string;
  terms: Terms;
  signature: Hex;
  revoked: boolean;
  deal: string | null;
  tx: Hex | null;
};
export const units = (n: bigint) => formatUnits(n, 6);
export const totalOf = (t: Terms) =>
  t.milestones.reduce((a, m) => a + BigInt(m.amount), 0n);
export const feeOf = (t: Terms) =>
  t.milestones.reduce(
    (a, m) => a + (BigInt(m.amount) * BigInt(t.fee)) / 10000n,
    0n,
  );
export function typed(t: Terms) {
  return {
    domain: {
      name: "ArcDeal Payment Link",
      version: "1",
      chainId: appChain.id,
      verifyingContract: deployment!.escrow,
    },
    primaryType: "PaymentRequest",
    types: {
      PaymentRequest: [
        { name: "reference", type: "string" },
        { name: "freelancer", type: "address" },
        { name: "client", type: "address" },
        { name: "token", type: "address" },
        { name: "arbiter", type: "address" },
        { name: "fee", type: "uint16" },
        { name: "title", type: "string" },
        { name: "description", type: "string" },
        { name: "review", type: "uint64" },
        { name: "delivery", type: "uint64" },
        { name: "category", type: "uint8" },
        { name: "level", type: "uint8" },
        { name: "skills", type: "string" },
        { name: "expiry", type: "uint64" },
        { name: "milestones", type: "Milestone[]" },
        { name: "total", type: "uint256" },
      ],
      Milestone: [
        { name: "description", type: "string" },
        { name: "amount", type: "uint256" },
      ],
    },
    message: {
      ...t,
      client: t.client ?? zeroAddress,
      review: BigInt(t.review),
      delivery: BigInt(t.delivery),
      expiry: BigInt(t.expiry),
      total: totalOf(t),
      milestones: t.milestones.map((m) => ({ ...m, amount: BigInt(m.amount) })),
    },
  } as const;
}
export async function validLink(l: RequestLink) {
  const t = termsSchema.parse(l.terms);
  return (
    l.slug === t.reference &&
    verifyTypedData({
      ...typed(t),
      signature: l.signature,
      address: t.freelancer,
    })
  );
}
export function dealArgs(t: Terms) {
  return [
    t.freelancer,
    t.token,
    t.arbiter,
    BigInt(t.review),
    BigInt(t.delivery),
    t.title,
    [t.description, "ArcDeal ref: " + t.reference].filter(Boolean).join("\n\n"),
    t.milestones.map((m) => m.description),
    t.milestones.map((m) => BigInt(m.amount)),
    { category: t.category, level: t.level, skills: t.skills },
  ] as const;
}
export function calldata(t: Terms) {
  return encodeFunctionData({
    abi: escrowAbi,
    functionName: "createDeal",
    args: dealArgs(t),
  });
}
export function created(logs: Log[]) {
  return parseEventLogs({
    abi: escrowAbi,
    eventName: "DealCreated",
    logs: logs.filter(
      (l) => l.address.toLowerCase() === deployment!.escrow.toLowerCase(),
    ),
  })[0]?.args;
}
export function eligible(t: Terms, payer: string) {
  return (
    isAddress(payer) &&
    ![t.freelancer, t.arbiter].some(
      (a) => a.toLowerCase() === payer.toLowerCase(),
    ) &&
    (!t.client || t.client.toLowerCase() === payer.toLowerCase())
  );
}
