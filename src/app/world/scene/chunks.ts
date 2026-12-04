import * as THREE from 'three';
import type { AlphaMap } from './materials';

// Cuts a sprite's quad into square pieces of `size` texels, skipping empty ones, for chunkMaterial to drop in.
// Vertices stay in planeGeometry's unit quad (-0.5..0.5, y up) with matching UVs, so the mesh is scaled like any
// sprite and, once whole, looks exactly like one. Each piece carries its center and a seed: sideways and vertical
// scatter, a spare (-1..1) and start order (0..1). `flip` matches a material mirrored through its UVs.
export function chunkGeometry(alpha: AlphaMap, size: number, flip = false) {
  const { width: W, height: H, data } = alpha;
  const pos: number[] = [];
  const uv: number[] = [];
  const center: number[] = [];
  const seed: number[] = [];
  const index: number[] = [];
  let n = 0;
  for (let y0 = 0; y0 < H; y0 += size) {
    for (let x0 = 0; x0 < W; x0 += size) {
      const x1 = Math.min(W, x0 + size);
      const y1 = Math.min(H, y0 + size);
      if (!solid(data, W, flip ? W - x1 : x0, flip ? W - x0 : x1, y0, y1)) continue;
      const u0 = x0 / W;
      const u1 = x1 / W;
      const v0 = 1 - y1 / H;
      const v1 = 1 - y0 / H;
      const cx = (u0 + u1) / 2 - 0.5;
      const cy = (v0 + v1) / 2 - 0.5;
      // Lower pieces set off first, so the sprite builds up from its base.
      const order = Math.min(1, 0.62 * (cy + 0.5) + 0.38 * Math.random());
      const s = [Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1, order];
      for (const [u, v] of [
        [u0, v0],
        [u1, v0],
        [u1, v1],
        [u0, v1],
      ]) {
        pos.push(u - 0.5, v - 0.5, 0);
        uv.push(u, v);
        center.push(cx, cy);
        seed.push(...s);
      }
      index.push(n, n + 1, n + 2, n, n + 2, n + 3);
      n += 4;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aCenter', new THREE.Float32BufferAttribute(center, 2));
  g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 4));
  g.setIndex(index);
  return g;
}

function solid(data: Uint8ClampedArray, W: number, x0: number, x1: number, y0: number, y1: number) {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (data[(y * W + x) * 4 + 3] > 12) return true;
  return false;
}

