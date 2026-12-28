# World presence server

A Cloudflare Worker with one Durable Object, the room (`WorldRoom`, named `world`): the one shared world everyone
joins, up to 200 travelers. Visitors open a WebSocket at `/v1/world`; the room passes every visitor's state and chat
on to the others in the same realm and keeps per-realm headcounts. The only things stored are today's list of who
came in and the owner's subscribed browsers, for the join mails and notifications below. Protocol: `src/app/world/net/protocol.ts`.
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
- **Join mails:** when someone joins from the live site, the room mails the owner their name through Cloudflare Email
  Service (the `EMAIL` send_email binding). Joins within a minute share one mail, each visitor counts once a day, and
  there are at most 40 mails a day. The sender is `NOTIFY_FROM` (an address on the Email Routing domain), the origins
  that count are `NOTIFY_ORIGINS` (both in wrangler.jsonc), and the recipient is the `NOTIFY_TO` secret: put a verified
  Email Routing destination address in the `world-server` environment's `NOTIFY_TO` secret and the deploy sets it on
  the worker. Without it nothing is sent.
- **Join notifications:** the same joins, told at once as a browser notification (Web Push, `src/push.ts`), at most 100 a
  day. Put a random key of 16 characters or more in the `world-server` environment's `PUSH_KEY` secret and deploy, then
  open `https://7gates.cihataykas.com/notify` in each browser that should be told, enter the key and allow
  notifications. The page need not stay open, but the browser must be running. The VAPID key pair is made by the room
  itself and kept in its storage. Locally, put `PUSH_KEY=...` in `worker/.dev.vars`.
