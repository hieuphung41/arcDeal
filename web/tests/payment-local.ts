// Integration test with fresh throwaway accounts. Local Hardhat only.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { POST } from "../src/app/api/payment-links/route";
import { NextRequest } from "next/server";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { http, createWalletClient, createPublicClient, parseAbi, parseEther, type Hex } from "viem";
import { appChain } from "../src/config/chains";
import { deployment } from "../src/config/contracts";
import { escrowAbi } from "../src/config/abi";
import { termsSchema, typed, dealArgs, validLink } from "../src/lib/payment-links/terms";
async function main() {
  assert.equal(appChain.id, 31337);
  const chain = appChain,
    transport = http("http://127.0.0.1:8545");
  const client = createPublicClient({ chain, transport });
  assert.equal(await client.getChainId(), 31337);
  const seller = privateKeyToAccount(generatePrivateKey()),
    buyer = privateKeyToAccount(generatePrivateKey());
  const w = createWalletClient({ chain, transport }),
    [owner] = await w.getAddresses();
  const slug = randomBytes(16).toString("hex");
  console.log("fixture", slug);
  const origin = "http://localhost:3000";
  let cookie = "";
  const call = async (op: string, data: object = {}, status = 200) => {
    const res = await POST(
      new NextRequest(origin + "/api/payment-links", {
        method: "POST",
        headers: { origin, cookie, "content-type": "application/json" },
        body: JSON.stringify({ op, slug, ...data }),
      }),
    );
    const result = await res.json();
    assert.equal(res.status, status, op + ": " + result?.error);
    if (res.headers.has("set-cookie")) cookie = res.headers.get("set-cookie")!.split(";")[0];
    return result;
  };
  async function auth(user: typeof seller) {
    const { message } = await call("nonce", { wallet: user.address });
    const signature = await user.signMessage({ message });
    await call("login", { message, signature });
    await call("login", { message, signature }, 401);
  }
  const address = deployment!.escrow,
    token = deployment!.tokens.USDC;
  const terms = termsSchema.parse({
    reference: slug,
    freelancer: seller.address,
    client: buyer.address,
    arbiter: owner,
    fee: 100,
    title: "Local integration test",
    description: "Kiểm thử",
    token,
    category: 0,
    level: 1,
    skills: "React",
    review: 86400,
    delivery: 604800,
    expiry: Math.floor(Date.now() / 1000) + 3600,
    milestones: [
      { description: "Design", amount: "1000001" },
      { description: "Build", amount: "2000000" },
    ],
  });
  await auth(seller);
  const signature = await seller.signTypedData(typed(terms));
  await call("create", { terms: { ...terms, title: "changed" }, signature }, 400);
  await call("create", { terms, signature });
  assert.equal(await validLink(await call("read")), true);
  assert.equal((await call("list")).length, 1);
  await call("reserve", { lease: slug }, 403);
  await auth(buyer);
  await call("reserve", { lease: slug });
  await call("reserve", { lease: randomBytes(16).toString("hex") }, 409);
  const wait = async (hash: Hex) => {
    assert.equal((await client.waitForTransactionReceipt({ hash })).status, "success");
    return hash;
  };
  await wait(await w.sendTransaction({ account: owner, to: buyer.address, value: parseEther("1") }));
  await wait(await w.sendTransaction({ account: owner, to: seller.address, value: parseEther("1") }));
  const stable = {
    address: token,
    abi: parseAbi(["function mint(address,uint256)", "function approve(address,uint256) returns (bool)"]),
  };
  await wait(await w.writeContract({ ...stable, account: owner, functionName: "mint", args: [buyer.address, 3000001n] }));
  const approval = await wait(
    await w.writeContract({ ...stable, account: buyer, functionName: "approve", args: [address, 3000001n] }),
  );
  await call("confirm", { tx: approval }, 400);
  const tx = await wait(
    await w.writeContract({ account: buyer, address, abi: escrowAbi, functionName: "createDeal", args: dealArgs(terms) }),
  );
  const { deal } = await call("confirm", { tx });
  assert.equal((await call("confirm", { tx })).deal, deal);
  assert.equal((await call("read")).deal, deal);
  await wait(
    await w.writeContract({ account: seller, address, abi: escrowAbi, functionName: "acceptDeal", args: [BigInt(deal)] }),
  );
  assert.equal(
    (await client.readContract({ address, abi: escrowAbi, functionName: "getDeal", args: [BigInt(deal)] })).status,
    1,
  );
  console.log("PASS: sign → reserve → approve → fund → reconcile twice → accept");
}
main().catch((e) => {
  console.error(e.message.slice(0, 500));
  process.exitCode = 1;
});
