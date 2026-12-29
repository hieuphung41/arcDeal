# ArcDeal Payment Links

The freelancer uses /payment-links/new, signs in with SIWE, then signs an EIP-712 request. The signature is bound to the Arc chain ID, escrow address, terms, expiry and a random reference. No token approval is involved in publishing a request. The first dashboard visit requires wallet authentication. The dashboard shows the latest 100 requests. A single draft is saved per wallet and chain in browser storage.

A client opens /pay/{reference}, verifies the requested terms and funds a direct deal. A client address restriction is enforced by the application. The UI adds the reference to the on-chain description. All funded terms are public. Keep confidential files and links out of the form. The original ArcEscrow contract is unchanged. Funding creates an Open deal, which the freelancer still needs to accept. Before acceptance, either party may cancel.

## Setup and deployment

- Apply the SQL files in supabase/migrations in ascending order on a fresh Supabase project. The existing ArcDeal project already has both migrations.
- Set ARC_SUPABASE_URL, ARC_SUPABASE_PUBLISHABLE_KEY and ARC_DB_KEY in web/.env.local and the target server environment. Generate 32 random bytes encoded as hexadecimal for ARC_DB_KEY. Store only the SHA-256 hex digest of that exact UTF-8 string in arc_private.credentials.digest (one row with id=true). Do not use a NEXT_PUBLIC prefix. The public RPC is a security-invoker gateway to a function in the private schema. It requires an additional server credential. Direct table access is denied. RLS without user policies is intentional.
- Use independent credentials and databases for development and preview when running untrusted builds. The local Arc Testnet configuration and Vercel Production currently share the ArcDeal database. No Vercel Preview secrets are supplied.
- From web run npm ci, npm run test:links, npm run lint, npm run build. Run npm run dev for a local preview. For the existing manual production workflow run vercel --prod from web on the intended branch. No Solidity deployment is needed.
- Test a small USDC and EURC transaction on Arc Testnet before any public launch. Check a cancellation, a rejected signature, a reload while waiting for confirmation and a payout. Never use mainnet for this test.

## Recovery and restrictions

The client stores the transaction hash locally once broadcast. Reopen the link with the same wallet to verify the transaction. On a different browser use the recovery field and paste the creation transaction hash. The API checks the sender, target, exact calldata, receipt, event, arbiter and actual fee. Never submit another payment merely because the page timed out. A mismatch needs manual review via the deals dashboard and block explorer.

A 10-minute database lease coordinates browser checkouts. Expiration, recipient restrictions on the paying wallet and revocation are app-level controls. They cannot stop direct contract calls or transactions already in progress. This version supports ordinary EOA signatures and direct calls to escrow. It does not support smart-account signatures, relayers or batched calls. There is no unattended receipt indexer. Price and fee previews assume every milestone is released in full.

## Tests

npm run test:links runs offline with PGlite and ephemeral wallets. npm run test:links:local is an opt-in integration test with two throwaway accounts. It requires an isolated Supabase test project in web/.env.local and a fresh Hardhat chain at 127.0.0.1:8545 with the local contracts and addresses from the deployment manifest. It writes test rows. Do not point it at production. The contract test suite runs separately with npm test from contracts.
