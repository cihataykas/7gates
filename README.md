# 7 Gates

**[7gates.cihataykas.com](https://7gates.cihataykas.com)** · a pixel-art world of particles, with seven idle gates
between realities.

Every scene is a painting sampled into square motes, one per pixel block, and animated per layer in a vertex shader.
Frames render to a low-resolution target, are snapped to each world's own palette with an ordered dither and scaled up
nearest-neighbour, so nothing is ever smooth.

## Where things are

| | |
|---|---|
| `src/app/world/scene/particle-world.ts` | Paintings to motes; each layer's motion in the vertex shader (sea, lava, trees, scenery past a train). |
| `src/app/world/scene/pixel-pipeline.tsx` | The low-resolution frame, palette snapping with ordered dither, nearest-neighbour upscale. |
| `src/app/world/scene/quantum-field.ts` | The quantum plane: one `Points` object placed by its vertex shader (floor of atoms, orbits, the portal). |
| `src/app/world/scene/sage.ts` | The sage in superposition: three copies of every pixel that collapse into one when observed. |
| `src/app/world/scene/materials.ts` | Sprites that build themselves from falling grains; wind, water, glow and sunlit effects. |
| `src/app/world/scene/worlds/` | The seven worlds behind the gates. |
| `src/app/world/audio/` | Every sound, synthesized with Web Audio (there are no audio files). |
| `worker/` | The presence server: a Cloudflare Worker with a Durable Object room, over WebSockets. |
| `tools/world/` | The art pipeline: paintings to layers, sprite sheets and palettes (Python, Pillow, NumPy). |

Three.js, React Three Fiber, Next.js (static export), hand-written GLSL. Built with Claude Code.

## Running it

```bash
npm install
npm run dev
```

To meet other travelers locally, run the presence server next to it (`.env.development` points the page at it):

```bash
npm --prefix worker install
npm run world:server
```

## Deploying

The live site is deployed by its owner. `.github/workflows/deploy.yml` builds every push and pull request; it deploys
`main` (Cloudflare Worker `seven-gates`, `wrangler.jsonc`) only where the repository has the `CLOUDFLARE_API_TOKEN` and
`CLOUDFLARE_ACCOUNT_ID` secrets, so a fork can deploy its own copy by adding them (and its own domain). The presence
server deploys by hand with `.github/workflows/world-server.yml`; it mails the owner when someone joins only if the
optional `NOTIFY_TO` secret is set (see `worker/README.md`).

## License

The code is under the [MIT License](LICENSE). The artwork and media are **not**: they are all rights reserved, see
[LICENSE-ASSETS](LICENSE-ASSETS).
