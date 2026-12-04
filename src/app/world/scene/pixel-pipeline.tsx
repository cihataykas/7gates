'use client';

import { useTexture } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { renderScale } from '../../particles/engine/render-scale';
import { genesis, genesisSince, GENESIS } from './genesis';
import { SEAM_FADE, seam, useRealm } from './realm-store';
import { PALETTE_SIZE } from './sprites.generated';
import { stepWind } from './wind';

const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// Extra colors the quantum plane needs on top of the miniature's own (cold violets and cyans the sunset lacks).
const EXTRA = [
  '#000000', '#05030c', '#0c0820', '#170f38', '#241654', '#3a2378', '#5b37a6', '#8a5ad6',
  '#0d2a3a', '#13506a', '#1f8aa8', '#4fd0e8', '#a8f2ff', '#e8fbff', '#ffe8a8', '#c99a3c',
];
// Room for a world's own colors after them (see pixelLook.colors).
const WORLD_COLORS = 40;
const EXTRA_SIZE = EXTRA.length + WORLD_COLORS;

// Shared with the realms: `extra` turns on the cold colors; `overlays` are scenes with their own cameras (the 3D
// book) drawn into the same low-resolution frame after the main scene, so they share its pixel grid and palette.
// `colors`: a world behind a gate adds its own (snow, lava, the sea in a storm), up to WORLD_COLORS of them.
// `cold: false`: a world without the quantum plane's cold colors (its snow stays white, not ice blue).
export const pixelLook = { extra: false, cold: true, colors: [] as string[] };
export const pixelOverlays = new Set<{ scene: THREE.Scene; camera: THREE.Camera }>();
// Scenes drawn after the pixel pass, straight to the screen at full resolution (the open book, so its text reads).
export const screenOverlays = new Set<{ scene: THREE.Scene; camera: THREE.Camera }>();

// Snaps the low-resolution frame to the miniature's own palette, with a light ordered dither so
// gradients (the sky) break into pixel-art bands instead of smooth ramps.
const fragmentShader = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tSnap;
uniform float uFade;
uniform sampler2D tPalette;
uniform sampler2D tExtra;
uniform float uExtra;
uniform float uExtraFrom; // the first extra color used (past the cold ones, for a world without them)
uniform float uVoid;
uniform vec2 uResolution;
uniform float uDither;
varying vec2 vUv;

float bayer(vec2 p) {
  int x = int(mod(p.x, 4.0));
  int y = int(mod(p.y, 4.0));
  int i = x + y * 4;
  int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return float(m[i]) / 16.0 - 0.47;
}

void main() {
  vec2 px = floor(vUv * uResolution);
  vec2 uv = (px + 0.5) / uResolution;
  vec3 c = texture2D(tScene, uv).rgb;
  // A seamless crossing: the last frame of the realm just left, fading out over the new one.
  if (uFade > 0.001) c = mix(c, texture2D(tSnap, uv).rgb, uFade);
  c += bayer(px) * uDither;
  vec3 best = c;
  float bestD = 1e9;
  for (int i = 0; i < ${PALETTE_SIZE}; i++) {
    vec3 p = texture2D(tPalette, vec2((float(i) + 0.5) / ${PALETTE_SIZE}.0, 0.5)).rgb;
    vec3 d = c - p;
    float dist = dot(d * d, vec3(0.3, 0.59, 0.11));
    if (dist < bestD) {
      bestD = dist;
      best = p;
    }
  }
  // Until the sky is lit the dark is the void, pitch black, not the palette's darkest navy.
  if (uVoid > 0.5) {
    vec3 p = texture2D(tExtra, vec2(0.5 / ${EXTRA_SIZE}.0, 0.5)).rgb;
    vec3 d = c - p;
    float dist = dot(d * d, vec3(0.3, 0.59, 0.11));
    if (dist < bestD) {
      bestD = dist;
      best = p;
    }
  }
  if (uExtra > 0.5) {
    for (int i = 0; i < ${EXTRA_SIZE}; i++) {
      if (float(i) < uExtraFrom) continue;
      vec3 p = texture2D(tExtra, vec2((float(i) + 0.5) / ${EXTRA_SIZE}.0, 0.5)).rgb;
      vec3 d = c - p;
      float dist = dot(d * d, vec3(0.3, 0.59, 0.11));
      if (dist < bestD) {
        bestD = dist;
        best = p;
      }
    }
  }
  gl_FragColor = vec4(best, 1.0);
}
`;

type Props = {
  // Target height of the virtual pixel canvas; each art pixel becomes an integer block of screen pixels.
  pixelHeight?: number;
  dither?: number;
};

// Takes over rendering: draws the scene into a small render target, then upscales it with nearest
// sampling and palette quantization, so every sprite, animation and particle shares one pixel grid.
export default function PixelPipeline({ pixelHeight = 450, dither = 0.03 }: Props) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const palette = useTexture('/world/palette.png');

  const block = Math.max(2, Math.round(size.height / pixelHeight));
  const width = Math.ceil(size.width / block);
  const height = Math.ceil(size.height / block);

  // Two frames: the one being drawn, and the one kept from the realm just left while a crossing fades it out.
  const targets = useMemo(
    () =>
      [0, 1].map(
        () =>
          new THREE.WebGLRenderTarget(1, 1, {
            minFilter: THREE.NearestFilter,
            magFilter: THREE.NearestFilter,
            // The 3D book overlay needs depth for its pages and covers.
            depthBuffer: true,
          }),
      ),
    [],
  );
  const swap = useMemo(() => ({ cur: 0, held: 0, frames: 0 }), []);

  const pass = useMemo(() => {
    const extra = new Uint8Array(EXTRA_SIZE * 4);
    // Unused world slots repeat the first color, so they never win on their own.
    [...EXTRA, ...Array(WORLD_COLORS).fill(EXTRA[0])].forEach((hex, i) => {
      const c = new THREE.Color(hex);
      extra.set([c.r * 255, c.g * 255, c.b * 255, 255], i * 4);
    });
    const extraTex = new THREE.DataTexture(extra, EXTRA_SIZE, 1, THREE.RGBAFormat);
    extraTex.needsUpdate = true;
    const material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        tScene: { value: targets[0].texture },
        tSnap: { value: targets[1].texture },
        uFade: { value: 0 },
        tPalette: { value: null },
        tExtra: { value: extraTex },
        uExtra: { value: 0 },
        uExtraFrom: { value: 0 },
        uVoid: { value: 0 },
        uResolution: { value: new THREE.Vector2(1, 1) },
        uDither: { value: dither },
      },
      depthTest: false,
      depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    // The quad ignores the camera, so never let a zoomed or panned camera frustum-cull it.
    quad.frustumCulled = false;
    const passScene = new THREE.Scene();
    passScene.add(quad);
    return { scene: passScene, material, quad, extraTex, colors: [] as string[] };
  }, [targets, dither]);

  useEffect(() => {
    palette.minFilter = THREE.NearestFilter;
    palette.magFilter = THREE.NearestFilter;
    palette.generateMipmaps = false;
    palette.needsUpdate = true;
    pass.material.uniforms.tPalette.value = palette;
    // Decode the extra colors exactly like the palette, so both compare in the same space.
    pass.extraTex.colorSpace = palette.colorSpace;
    pass.extraTex.needsUpdate = true;
  }, [palette, pass]);

  useEffect(() => {
    targets.forEach((t) => t.setSize(width, height));
    pass.material.uniforms.uResolution.value.set(width, height);
  }, [targets, pass, width, height]);

  useEffect(
    () => () => {
      renderScale.value = 0;
      targets.forEach((t) => t.dispose());
      pass.material.dispose();
      pass.quad.geometry.dispose();
      pass.extraTex.dispose();
    },
    [targets, pass],
  );

  useFrame((_, delta) => {
    stepWind(delta);
    renderScale.value = 1 / block;
    const target = targets[swap.cur];
    gl.setRenderTarget(target);
    gl.clear();
    gl.render(scene, camera);
    if (pixelOverlays.size) {
      const auto = gl.autoClear;
      gl.autoClear = false;
      pixelOverlays.forEach((o) => {
        gl.clearDepth();
        gl.render(o.scene, o.camera);
      });
      gl.autoClear = auto;
    }
    pass.material.uniforms.uExtra.value = pixelLook.extra ? 1 : 0;
    pass.material.uniforms.uExtraFrom.value = pixelLook.cold ? 0 : EXTRA.length;
    if (pixelLook.colors !== pass.colors) {
      pass.colors = pixelLook.colors;
      const data = pass.extraTex.image.data as Uint8Array;
      for (let i = 0; i < WORLD_COLORS; i++) {
        const c = new THREE.Color(pixelLook.colors[i] ?? EXTRA[0]);
        data.set([c.r * 255, c.g * 255, c.b * 255, 255], (EXTRA.length + i) * 4);
      }
      pass.extraTex.needsUpdate = true;
    }
    // The void stays pitch black through the bang and the gathering, until the sun's light has run across the sky.
    const since = genesisSince();
    const dark = genesis.mode === 'name' || genesis.mode === 'wait' || (since !== null && since < GENESIS.ignite + 2.2);
    pass.material.uniforms.uVoid.value = dark ? 1 : 0;
    pass.material.uniforms.tScene.value = target.texture;
    if (seam.take) {
      // Keep this frame; draw the next ones into the other target.
      seam.take = false;
      seam.hold = true;
      seam.fade = 1;
      pass.material.uniforms.tSnap.value = target.texture;
      swap.cur = 1 - swap.cur;
      swap.held = 0;
      swap.frames = 0;
    } else if (seam.hold) {
      // Wait for the new realm to draw itself (its textures may still be on their way), then let the old frame go.
      swap.held += delta;
      if (seam.ready || swap.held > 4) swap.frames++;
      if (swap.frames > 2) seam.fade = Math.max(0, seam.fade - delta / SEAM_FADE);
      if (seam.fade <= 0) {
        seam.hold = false;
        const { crossing, advance } = useRealm.getState();
        if (crossing?.tone === 'seamless') advance();
      }
    }
    const f = seam.hold ? seam.fade : 0;
    pass.material.uniforms.uFade.value = f * f * (3 - 2 * f);
    gl.setRenderTarget(null);
    gl.render(pass.scene, camera);
    if (screenOverlays.size) {
      const auto = gl.autoClear;
      gl.autoClear = false;
      screenOverlays.forEach((o) => {
        gl.clearDepth();
        gl.render(o.scene, o.camera);
      });
      gl.autoClear = auto;
    }
  }, 1);

  return null;
}
