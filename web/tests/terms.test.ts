import test from "node:test";
import assert from "node:assert/strict";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { decodeFunctionData, zeroAddress } from "viem";
import { TOKENS } from "../src/config/contracts";
import { escrowAbi } from "../src/config/abi";
import {
  termsSchema,
  typed,
  validLink,
  totalOf,
  feeOf,
  eligible,
  calldata,
} from "../src/lib/payment-links/terms";
const who = () => privateKeyToAccount(generatePrivateKey());
const seller = who(),
  payer = who(),
  arb = who();
const terms = termsSchema.parse({
  title: "Thiết kế",
  reference: "f".repeat(32),
  freelancer: seller.address,
  client: payer.address,
  token: TOKENS[0].address,
  arbiter: arb.address,
  fee: 100,
  description: "Mobile",
  category: 0,
  level: 1,
  skills: "UX",
  expiry: 2000000000,
  delivery: 86400,
  review: 600,
  milestones: [
    { description: "Sketch", amount: "199" },
    { description: "UI", amount: "299" },
  ],
});
test("fees round down separately at six decimals", () => {
  assert.equal(totalOf(terms), 498n);
  assert.equal(feeOf(terms), 3n);
});
test("signed fields bind order, currency, client, reference, expiry and payout", async () => {
  const signature = await seller.signTypedData(typed(terms));
  const link = {
    terms,
    signature,
    slug: terms.reference,
    deal: null,
    tx: null,
    revoked: false,
  };
  assert.ok(await validLink(link));
  for (const patch of [
    { milestones: [...terms.milestones].reverse() },
    { token: TOKENS[1].address },
    { client: null },
    { fee: 0 },
    { expiry: terms.expiry + 1 },
    { arbiter: who().address },
    { freelancer: who().address },
  ]) {
    assert.equal(
      await validLink({ ...link, terms: { ...terms, ...patch } }),
      false,
    );
  }
  assert.equal(await validLink({ ...link, slug: "a".repeat(32) }), false);
});
test("wallet eligibility and exact call", () => {
  assert.equal(eligible(terms, payer.address), true);
  assert.equal(eligible(terms, who().address), false);
  assert.equal(eligible({ ...terms, client: null }, seller.address), false);
  const decoded = decodeFunctionData({ abi: escrowAbi, data: calldata(terms) });
  assert.equal(decoded.functionName, "createDeal");
  assert.equal(decoded.args?.[0], seller.address);
  assert.match(String(decoded.args?.[6]), /ArcDeal ref: f{32}$/);
});
test("reject malformed or oversized terms", () => {
  for (const patch of [
    { client: zeroAddress },
    { delivery: 299 },
    { review: 3000000 },
    { description: "ế".repeat(1500) },
    { milestones: [] },
    { milestones: Array(21).fill(terms.milestones[0]) },
    { milestones: [{ description: "UI", amount: "0" }] },
  ]) {
    assert.equal(termsSchema.safeParse({ ...terms, ...patch }).success, false);
  }
});
