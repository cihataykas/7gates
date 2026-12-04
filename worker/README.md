# World presence server

A Cloudflare Worker with one Durable Object, the room (`WorldRoom`, named `world`): the one shared world everyone
joins, up to 200 travelers. Visitors open a WebSocket at `/v1/world`; the room passes every visitor's state and chat
on to the others in the same realm and keeps per-realm headcounts. Nothing is stored. Protocol: `src/app/world/net/protocol.ts`.
Based on zengarden-pvp (beatthemaster/pvp-worker), without WebRTC: walking and talking need no peer-to-peer link.

## Local development

1. `npm --prefix worker install`
2. `npm run world:server` (wrangler dev on port 8787) next to `npm run dev`.
   `.env.development` points the site at it (`NEXT_PUBLIC_WORLD_SERVER`). Two tabs are two travelers.

Checks: `npm --prefix worker run typecheck` and `npm --prefix worker test`.

## Production

Lives at `https://world.cihataykas.com` (a custom domain on the cihataykas.com Cloudflare zone).

- **Checks:** the `World server` workflow (`.github/workflows/world-server.yml`) runs typecheck and tests on every pull
  request that touches the worker or the protocol.
- **Deploy:** by hand only: Actions → World server → Run workflow, tick "deploy". It checks, runs `wrangler deploy` with
  the repository's `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets, then waits for `/v1/health`. The token
  needs Workers Scripts (edit) on the account and Workers Routes + DNS (edit) on the cihataykas.com zone, since the
  first deploy creates the custom domain.
- **Turning it on in the site:** once the worker answers, set `NEXT_PUBLIC_WORLD_SERVER=https://world.cihataykas.com`
  for production in Vercel and redeploy the site. Without it the world stays single-player.
- `ALLOWED_ORIGINS` (wrangler.jsonc) lists the origins that may connect: cihataykas.com, www and local dev.
