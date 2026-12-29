import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
test("payment RPC denies missing key, locks leases and makes confirmation idempotent", async () => {
  const db = new PGlite();
  await db.exec(
    "create role anon;create role authenticated;" +
      readFileSync(
        "../supabase/migrations/202612290001_payment_links.sql",
        "utf8",
      ),
  );
  await db.exec(
    readFileSync(
      "../supabase/migrations/202612290002_payment_boundary.sql",
      "utf8",
    ),
  );
  const run = (op, p = {}) =>
    db.query("select public.arc_payment($1,$2::jsonb) as result", [
      op,
      JSON.stringify({ slug: "abc", wallet: "A", ...p }),
    ]);
  await assert.rejects(run("list"), /access denied/);
  await db.exec(
    `insert into arc_private.credentials(digest) values(encode(sha256('test'::bytea),'hex'));set role anon; set request.headers='{"x-arc-key":"test"}'`,
  );
  await assert.rejects(
    db.query("select * from arc_private.payment_links"),
    /permission denied/,
  );
  await run("create", {
    terms: { expiry: Math.floor(Date.now() / 1000) + 500 },
    signature: "test",
  });
  await run("reserve", { wallet: "B", lease: "one" });
  await assert.rejects(run("reserve", { wallet: "C", lease: "two" }), /busy/);
  await assert.rejects(run("revoke"), /busy/);
  await run("confirm", { tx: "tx", deal: "1" });
  await run("confirm", { tx: "tx", deal: "1" });
  await assert.rejects(run("confirm", { tx: "other", deal: "2" }), /duplicate/);
  await assert.rejects(run("reserve"), /closed/);
  await run("nonce", { token: "n" });
  await run("login", { nonce: "n", token: "s" });
  await assert.rejects(
    run("login", { nonce: "n", token: "s2" }),
    /invalid nonce/,
  );
  await run("create", {
    slug: "closed",
    terms: { expiry: 1 },
    signature: "test",
  });
  await assert.rejects(run("reserve", { slug: "closed" }), /closed/);
  await run("create", {
    slug: "rev",
    terms: { expiry: 2000000000 },
    signature: "test",
  });
  await assert.rejects(run("revoke", { slug: "rev", wallet: "B" }), /busy/);
  await run("revoke", { slug: "rev" });
  await assert.rejects(run("reserve", { slug: "rev" }), /closed/);
  await db.close();
});
