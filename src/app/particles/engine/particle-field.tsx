'use client';

import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { GPUComputationRenderer } from 'three/examples/jsm/misc/GPUComputationRenderer.js';
import type { FieldLook } from './look';
import { colorShader, positionShader, renderFragment, renderVertex, velocityShader } from './shaders';
import { renderScale } from './render-scale';
import { liveShape } from './live-shape';
import { shapeOffset } from './shape-offset';
import { useParticles } from './store';
import { buildTargets, type LiveTargets, type MediaSource } from './targets';

const SETTLE_MS = 1700;
const FAR = 1e5;

type Props = { size: number; halfFloat: boolean; reduced: boolean; look: FieldLook; renderOrder?: number };

function createSimulation(gl: THREE.WebGLRenderer, size: number, halfFloat: boolean, reduced: boolean) {
  const count = size * size;
  const gpu = new GPUComputationRenderer(size, size, gl);
  if (halfFloat) gpu.setDataType(THREE.HalfFloatType);

  const dataTexture = (data: Float32Array) => {
    const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.FloatType);
    t.needsUpdate = true;
    return t;
  };
  const p = new Float32Array(count * 4);
  const c = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const o = i * 4;
    p[o] = (Math.random() - 0.5) * window.innerWidth;
    p[o + 1] = (Math.random() - 0.5) * window.innerHeight;
    p[o + 3] = Math.random();
    c[o] = 0.55;
    c[o + 1] = 0.55;
    c[o + 2] = 1;
  }

  const pos0 = dataTexture(p);
  const vel0 = dataTexture(new Float32Array(count * 4));
  const col0 = dataTexture(c);
  const targetData = new Float32Array(count * 4);
  const targetColorData = new Float32Array(count * 4);
  const target = dataTexture(targetData);
  const targetColor = dataTexture(targetColorData);
  const placeholder = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  placeholder.needsUpdate = true;

  const posVar = gpu.addVariable('texturePosition', positionShader, pos0);
  const velVar = gpu.addVariable('textureVelocity', velocityShader, vel0);
  const colVar = gpu.addVariable('textureColor', colorShader, col0);
  gpu.setVariableDependencies(posVar, [posVar, velVar]);
  gpu.setVariableDependencies(velVar, [posVar, velVar]);
  gpu.setVariableDependencies(colVar, [colVar]);

  Object.assign(posVar.material.uniforms, {
    uStep: { value: 1 },
    uWrap: { value: 0 },
    uBounds: { value: new THREE.Vector2(FAR, FAR) },
    uTarget: { value: target },
  });
  Object.assign(velVar.material.uniforms, {
    uTime: { value: 0 },
    uStep: { value: 1 },
    // Critically damped (per 60 fps frame: damping = (1 - sqrt(spring))^2): particles ease into a shape without
    // overshooting it or ringing around it.
    uSpring: { value: reduced ? 0.2 : 0.055 },
    uDamping: { value: reduced ? 0.3 : 0.58 },
    // The old damping was 0.86; pushes are scaled by the ratio of the losses so they still reach as far.
    uDrive: { value: reduced ? 1 : 3 },
    uNoise: { value: reduced ? 0 : 0.05 },
    uBurst: { value: 0 },
    uMouse: { value: new THREE.Vector2(FAR, FAR) },
    uMouseVel: { value: new THREE.Vector2() },
    uMouseRadius: { value: 120 },
    uMouseForce: { value: reduced ? 0 : 2.2 },
    uAmbientSpring: { value: 1 },
    uAmbientNoise: { value: 3 },
    uGravity: { value: new THREE.Vector2() },
    uShapeOffset: { value: new THREE.Vector2() },
    uFollow: { value: 0 },
    uTarget: { value: target },
  });
  Object.assign(colVar.material.uniforms, {
    uTarget: { value: target },
    uTargetColor: { value: targetColor },
    uMedia: { value: placeholder },
    uMediaMix: { value: 0 },
    uMediaRect: { value: new THREE.Vector4(0, 0, 1, 1) },
    uLerp: { value: 0.06 },
  });

  const error = gpu.init();
  if (error) throw new Error(error);

  const geometry = new THREE.BufferGeometry();
  const ref = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    ref[i * 2] = ((i % size) + 0.5) / size;
    ref[i * 2 + 1] = (Math.floor(i / size) + 0.5) / size;
  }
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute('aRef', new THREE.BufferAttribute(ref, 2));

  const material = new THREE.ShaderMaterial({
    vertexShader: renderVertex,
    fragmentShader: renderFragment,
    uniforms: {
      uPos: { value: null },
      uCol: { value: null },
      uTarget: { value: target },
      uSize: { value: 1.8 },
      uFreeSize: { value: 1.8 },
      uDpr: { value: 1 },
      uSettle: { value: 0 },
      uSettleAlpha: { value: 0.3 },
      uTime: { value: 0 },
      uTwinkle: { value: 0 },
      uAmbientScale: { value: 1 },
      uShapeOffset: { value: new THREE.Vector2() },
    },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const dispose = () => {
    gpu.dispose();
    pos0.dispose();
    vel0.dispose();
    col0.dispose();
    target.dispose();
    targetColor.dispose();
    placeholder.dispose();
    geometry.dispose();
    material.dispose();
  };

  return { gpu, posVar, velVar, colVar, target, targetData, targetColor, targetColorData, placeholder, geometry, material, dispose };
}

type Simulation = ReturnType<typeof createSimulation>;

// Puts every shape particle exactly on its target (plus the current offset) with its target color and no velocity,
// by writing straight into both ping-pong buffers of the simulation.
function teleport(sim: Simulation, pos: Float32Array, col: Float32Array, size: number) {
  const count = size * size;
  const p = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const o = i * 4;
    // Shape particles land on their targets; the rest (invisible here) are scattered off to the side.
    const shape = pos[o + 3] > 0.5;
    p[o] = shape ? pos[o] + shapeOffset.x : pos[o];
    p[o + 1] = shape ? pos[o + 1] + shapeOffset.y : pos[o + 1];
    p[o + 3] = Math.random();
  }
  const write = (variable: Simulation['posVar'], data: Float32Array) => {
    const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.FloatType);
    tex.needsUpdate = true;
    for (const rt of variable.renderTargets) sim.gpu.renderTexture(tex, rt);
    tex.dispose();
  };
  write(sim.posVar, p);
  write(sim.velVar, new Float32Array(count * 4));
  write(sim.colVar, col);
}

export default function ParticleField({ size, halfFloat, reduced, look, renderOrder = 0 }: Props) {
  const gl = useThree((s) => s.gl);
  const sim = useMemo(() => createSimulation(gl, size, halfFloat, reduced), [gl, size, halfFloat, reduced]);
  const stage = useParticles((s) => s.stage);

  const mouse = useRef({ x: FAR, y: FAR, px: FAR, py: FAR, vx: 0, vy: 0 });
  const media = useRef<MediaSource | null>(null);
  const live = useRef<LiveTargets | null>(null);
  const burst = useRef(0);
  const pointSize = useRef(1.8);
  const freeSize = useRef(1.8);
  const builtVersion = useRef(-1);
  const lookRef = useRef(look);
  lookRef.current = look;

  useEffect(() => () => {
    media.current?.dispose();
    media.current = null;
    sim.dispose();
  }, [sim]);

  useEffect(() => {
    const m = mouse.current;
    const move = (e: PointerEvent) => {
      m.x = e.clientX - window.innerWidth / 2;
      m.y = window.innerHeight / 2 - e.clientY;
    };
    const leave = () => {
      m.x = FAR;
      m.y = FAR;
    };
    const up = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') leave();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('blur', leave);
    document.documentElement.addEventListener('pointerleave', leave);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('blur', leave);
      document.documentElement.removeEventListener('pointerleave', leave);
    };
  }, []);

  useEffect(() => {
    if (!stage) return;
    let cancelled = false;
    let timer: number | undefined;
    const { request } = useParticles.getState();
    const vp = { width: window.innerWidth, height: window.innerHeight };

    buildTargets(request, stage.el, vp, size, lookRef.current.palette)
      .then((built) => {
        if (cancelled) {
          built.media?.dispose();
          return;
        }
        sim.targetData.set(built.pos);
        sim.target.needsUpdate = true;
        sim.targetColorData.set(built.col);
        sim.targetColor.needsUpdate = true;
        live.current = built.live;
        if (request.kind === 'points' && request.teleport) teleport(sim, built.pos, built.col, size);

        media.current?.dispose();
        media.current = built.media;
        const cu = sim.colVar.material.uniforms;
        cu.uMedia.value = built.media?.texture ?? sim.placeholder;
        cu.uMediaMix.value = built.media ? 1 : 0;
        if (built.media) cu.uMediaRect.value.set(...built.media.rect);

        pointSize.current = built.pointSize;
        freeSize.current = built.freeSize;
        sim.material.uniforms.uSettleAlpha.value = built.crystallize && lookRef.current.crystallize ? 0.3 : 1;
        if (builtVersion.current !== stage.version) {
          builtVersion.current = stage.version;
          // A swirl as particles leave for a new shape; only a breath of it for live shapes, which re-form at once
          // (their following particles never swirl; a free part's do).
          burst.current = reduced ? 0 : built.swirl;
        }
        if (useParticles.getState().phase === 'forming') {
          timer = window.setTimeout(() => useParticles.getState().setPhase(stage.version, 'settled'), reduced ? 0 : SETTLE_MS);
        }
      })
      .catch((err) => console.error(err));

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [stage, sim, size, reduced]);

  useFrame((state, delta) => {
    const step = Math.min(delta, 1 / 20) * 60;
    const vu = sim.velVar.material.uniforms;
    const cu = sim.colVar.material.uniforms;
    const mu = sim.material.uniforms;

    vu.uTime.value += step / 60;
    vu.uStep.value = step;
    sim.posVar.material.uniforms.uStep.value = step;

    burst.current *= Math.pow(0.955, step);
    vu.uBurst.value = burst.current * 2.2;

    const m = mouse.current;
    const tracking = m.x < FAR && m.px < FAR;
    const vx = tracking ? (m.x - m.px) / step : 0;
    const vy = tracking ? (m.y - m.py) / step : 0;
    m.px = m.x;
    m.py = m.y;
    m.vx += (Math.max(-60, Math.min(60, vx)) - m.vx) * 0.3;
    m.vy += (Math.max(-60, Math.min(60, vy)) - m.vy) * 0.3;
    // Pointer is in screen space; particles live in world space, which a zoomed or panned camera shifts.
    const cam = state.camera as THREE.OrthographicCamera;
    const zoom = cam.zoom || 1;
    if (m.x < FAR) vu.uMouse.value.set(m.x / zoom + cam.position.x, m.y / zoom + cam.position.y);
    else vu.uMouse.value.set(FAR, FAR);
    vu.uMouseVel.value.set(m.vx, m.vy);

    const l = lookRef.current;
    const pu = sim.posVar.material.uniforms;
    vu.uAmbientSpring.value = l.ambientSpring;
    vu.uAmbientNoise.value = l.ambientNoise;
    vu.uGravity.value.set(reduced ? 0 : l.gravity[0], reduced ? 0 : l.gravity[1]);
    pu.uWrap.value = l.wrap ? 1 : 0;
    pu.uBounds.value.set(window.innerWidth / 2 + 24, window.innerHeight / 2 + 24);
    mu.uTime.value = vu.uTime.value;
    mu.uTwinkle.value = reduced ? 0 : l.twinkle;
    mu.uAmbientScale.value = l.ambientScale;
    vu.uShapeOffset.value.set(shapeOffset.x, shapeOffset.y);
    // A live shape moved its points: re-aim each particle at its point; they follow it closely (see uFollow).
    const shape = live.current;
    if (shape && liveShape.dirty) {
      const { points, used, jitter, map } = shape;
      const td = sim.targetData;
      for (let i = 0; i < used; i++) {
        const j = map[i] * 6;
        td[i * 4] = points[j] + jitter[i * 2];
        td[i * 4 + 1] = points[j + 1] + jitter[i * 2 + 1];
      }
      sim.target.needsUpdate = true;
      if (liveShape.colors) {
        const tc = sim.targetColorData;
        for (let i = 0; i < used; i++) {
          const j = map[i] * 6;
          tc[i * 4] = points[j + 2];
          tc[i * 4 + 1] = points[j + 3];
          tc[i * 4 + 2] = points[j + 4];
          tc[i * 4 + 3] = points[j + 5];
        }
        sim.targetColor.needsUpdate = true;
      }
      liveShape.dirty = false;
    }
    vu.uFollow.value = shape ? 1 - Math.pow(1 - liveShape.follow, step) : 0;
    vu.uMouseForce.value = reduced ? 0 : l.mouseForce;
    mu.uShapeOffset.value.set(shapeOffset.x, shapeOffset.y);
    const blending = l.blending === 'normal' ? THREE.NormalBlending : THREE.AdditiveBlending;
    if (sim.material.blending !== blending) {
      sim.material.blending = blending;
      sim.material.needsUpdate = true;
    }

    const lerp = cu.uMediaMix.value > 0.5 ? 0.35 : 0.07;
    cu.uLerp.value = 1 - Math.pow(1 - lerp, step);

    const settled = useParticles.getState().phase === 'settled' ? 1 : 0;
    mu.uSettle.value += (settled - mu.uSettle.value) * (1 - Math.pow(0.93, step));
    mu.uSize.value += (pointSize.current - mu.uSize.value) * (1 - Math.pow(0.9, step));
    mu.uFreeSize.value += (freeSize.current - mu.uFreeSize.value) * (1 - Math.pow(0.9, step));
    mu.uDpr.value = renderScale.value || state.viewport.dpr;

    sim.gpu.compute();
    mu.uPos.value = sim.gpu.getCurrentRenderTarget(sim.posVar).texture;
    mu.uCol.value = sim.gpu.getCurrentRenderTarget(sim.colVar).texture;
  });

  return <points geometry={sim.geometry} material={sim.material} frustumCulled={false} renderOrder={renderOrder} />;
}
