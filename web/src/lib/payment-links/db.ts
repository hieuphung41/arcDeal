import { createClient } from "@supabase/supabase-js";
export async function db<T = boolean>(
  op: string,
  p: Record<string, unknown>,
): Promise<T> {
  const {
    ARC_SUPABASE_URL: url,
    ARC_SUPABASE_PUBLISHABLE_KEY: key,
    ARC_DB_KEY: secret,
  } = process.env;
  if (!url || !key || !secret) throw Error("CONFIG");
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      headers: { "x-arc-key": secret },
      fetch: (url, options) => fetch(url, { ...options, cache: "no-store" }),
    },
  });
  const { data, error } = await client.rpc("arc_payment", { op, p });
  if (error)
    throw Error(
      ["busy", "closed", "duplicate", "invalid nonce"].includes(error.message)
        ? error.message
        : "DATABASE",
    );
  return data as T;
}
