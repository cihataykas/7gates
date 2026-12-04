'use client';

import { page } from '../audio/sfx';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import {
  edgeCanvas,
  endpaperCanvas,
  fillerCanvas,
  layoutBook,
  leatherCanvas,
  leatherEdgeCanvas,
  paperCanvas,
  type Page,
} from './book-pages';
import { pixelOverlays, screenOverlays } from './pixel-pipeline';
import { useRealm } from './realm-store';

// The sage's book: a thick, old, leather-bound tome in 3D with its own perspective camera. Closed, it lies over
// his hands, turning slowly, drawn into the pixel frame like everything else. Opened, it spins up to the middle of
// the screen, falls open in the middle (the front board and half the book swing over as one), a flurry of old
// leaves riffles past, and it settles on the first of its written pages. While it is out of his hands it is drawn
// at full resolution over the frame, and its pages are laid out at about one texel per CSS pixel, so text reads.

// Where the closed book rests (screen units, centered, y up; `size` is its width) and whether the pointer is on it.
// While it lies open, `spread` says where the page-turn buttons beside it go (CSS px: the spread's half width and
// its center above the screen's) and which ways it can turn; `turn` turns a leaf (+1 on, -1 back).
export const bookUi = {
  anchor: { x: 0, y: 0, size: 60, time: 0 },
  hover: false,
  spread: { ready: false, halfW: 0, cy: 0, prev: false, next: false },
  turn: (dir: number) => void dir,
};

const PAGE_H = 1.36; // a page is 1 unit wide (spine to fore-edge)
const COVER = { w: 1.06, h: 1.44 };
const BOARD = 0.04; // thickness of a board
const EPS = 0.0042; // thickness of one leaf
const EPS_GLSL = EPS.toFixed(4);
const CHUNK = 34; // leaves that swing open with the front board (the book opens in the middle)
const RIFFLE = 18; // old leaves that riffle past before the written ones
const POST = 32; // leaves under the written ones (the rest of the book)
// A fairly close camera, so the open book's thickness shows in perspective at its edges.
const FOV = 30;
const CAM_Z = 7;
const VIEW_H = 2 * CAM_Z * Math.tan(((FOV / 2) * Math.PI) / 180); // world height visible at the book's depth
const FLY_TIME = 1.5;
const COVER_TIME = 0.95;
const TURN_SPEED = 0.85; // written leaves, per second
const RIFFLE_SPEED = TURN_SPEED; // the old leaves turn just as slowly, only closer behind each other
const CLOSE_SPEED = 3;
// Open, the book lies tilted back this far (radians), so the page blocks show their edges below the spread.
const OPEN_TILT = 0.46;
// How far the open book floats: its bob (share of the view's height) and its sway (radians) about each axis.
const FLOAT = { lift: 0.007, pitch: 0.035, yaw: 0.045, roll: 0.012 };
const INK_TIME = 2.4;
const DUST = 360;
const FILLERS = 4; // distinct textures shared by the riffling leaves
// Open, the leaves are bound into the spine: within GUTTER_W of it they curve down into the gutter, at the spine
// itself to (1 - GUTTER_D) of their height, and darken there.
const GUTTER_W = 0.13;
const SPINE_SEGMENTS = 18;
const SPINE_BULGE = 0.07; // how far the spine's curve stands out from the boards' edges while shut
const GUTTER_D = 0.8;
// Shared by every part that bends into the gutter: how far it does (0 shut, 1 lying open) and the pivot's world
// matrix, so the parts that are not the pivot's own children bend in its space too.
const gutterUniforms = {
  uGutter: { value: 0 },
  uPivot: { value: new THREE.Matrix4() },
  uPivotInv: { value: new THREE.Matrix4() },
};
// How far into the gutter a point `d` from the spine is drawn (0..1): along a quarter circle, so the leaves come out
// of the binding steeply and lie flat beyond it.
const gutterGlsl = /* glsl */ `
uniform float uGutter;
const float GUTTER_D = ${GUTTER_D.toFixed(2)};
float gutter(float d) {
  float t = 1.0 - clamp(d / ${GUTTER_W.toFixed(2)}, 0.0, 1.0);
  return (1.0 - sqrt(1.0 - t * t)) * uGutter;
}
`;

const sheetVertex = /* glsl */ `
uniform float uTurn;
uniform float uBend;
uniform float uZ;
varying vec2 vUv;
varying float vShade;
${gutterGlsl}

// The leaf bends along its width as it turns: each bit of it points a little further back than the bit before,
// so the fore-edge lags the spine. Integrating that direction gives the curl in closed form. Its root goes down
// into the gutter like the stack under it, so it always comes out of the binding.
void main() {
  vUv = uv;
  float x = position.x;
  float a = uTurn * 3.14159265;
  float b = -sin(uTurn * 3.14159265) * uBend;
  vec3 p = vec3(0.0, position.y, uZ);
  if (abs(b) < 0.001) {
    p.x = x * cos(a);
    p.z += x * sin(a);
  } else {
    p.x = (sin(a + b * x) - sin(a)) / b;
    p.z += (cos(a) - cos(a + b * x)) / b;
  }
  float g = gutter(x);
  p.z -= uZ * GUTTER_D * g;
  vShade = (0.62 + 0.38 * abs(cos(a + b * x))) * (1.0 - 0.4 * g);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

const sheetFragment = /* glsl */ `
uniform sampler2D uFrontPaper;
uniform sampler2D uFrontInk;
uniform sampler2D uBackPaper;
uniform sampler2D uBackInk;
uniform float uFrontLevel;
uniform float uBackLevel;
uniform float uFrontGhost;
uniform float uBackGhost;
uniform vec2 uTexSize;
varying vec2 vUv;
varying float vShade;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

void main() {
  bool front = gl_FrontFacing;
  // Seen from behind, the leaf is mirrored; flip back so its page reads the right way round.
  vec2 uv = front ? vUv : vec2(1.0 - vUv.x, vUv.y);
  vec3 paper = front ? texture2D(uFrontPaper, uv).rgb : texture2D(uBackPaper, uv).rgb;
  vec4 ink = front ? texture2D(uFrontInk, uv) : texture2D(uBackInk, uv);
  float k = front ? uFrontLevel : uBackLevel;
  float ghost = front ? uFrontGhost : uBackGhost;
  // Ink flows in from the top, ragged, cell by cell.
  float n = hash(floor(uv * uTexSize / 3.0));
  float front_ = (1.0 - uv.y) * 0.75 + n * 0.25;
  float shown = step(front_, k * 1.02);
  float wet = shown * (1.0 - smoothstep(0.0, 0.08, k * 1.02 - front_)) * step(k, 0.999);
  vec3 c = mix(paper, ink.rgb, ink.a * max(shown, ghost));
  c = mix(c, vec3(0.35, 0.15, 0.55), ink.a * wet * 0.6);
  gl_FragColor = vec4(c * vShade, 1.0);
}
`;

const dustVertex = /* glsl */ `
attribute float aLife;
attribute float aSize;
uniform float uPx;
varying float vLife;
void main() {
  vLife = aLife;
  gl_PointSize = max(1.0, aSize * uPx);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const dustFragment = /* glsl */ `
varying float vLife;
void main() {
  if (vLife <= 0.0) discard;
  gl_FragColor = vec4(mix(vec3(0.82, 0.7, 0.5), vec3(1.0, 0.95, 0.82), vLife), min(1.0, vLife * 1.4));
}
`;

function texture(c: HTMLCanvasElement) {
  const t = new THREE.CanvasTexture(c);
  t.minFilter = THREE.NearestFilter;
  t.magFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  return t;
}

const blank = (() => {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  return c;
})();

type Face = { paper: THREE.Texture; ink: THREE.Texture; page?: Page };
type Sheet = { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; turn: number; faces: [Face, Face]; riffle: boolean; puffed: boolean };

function makeSheet(front: Face, back: Face, riffle: boolean): Sheet {
  const mat = new THREE.ShaderMaterial({
    vertexShader: sheetVertex,
    fragmentShader: sheetFragment,
    uniforms: {
      uTurn: { value: 0 },
      uBend: { value: riffle ? 2.6 : 1.6 },
      uZ: { value: 0 },
      uGutter: gutterUniforms.uGutter,
      uFrontPaper: { value: front.paper },
      uFrontInk: { value: front.ink },
      uBackPaper: { value: back.paper },
      uBackInk: { value: back.ink },
      // How much of each side's ink has flowed in, and the faint ghost an unwritten page shows.
      uFrontLevel: { value: 1 },
      uBackLevel: { value: 1 },
      uFrontGhost: { value: 0 },
      uBackGhost: { value: 0 },
      uTexSize: { value: new THREE.Vector2(256, 256) },
    },
    side: THREE.DoubleSide,
  });
  const geo = new THREE.PlaneGeometry(1, PAGE_H, 96, 1);
  geo.translate(0.5, 0, 0);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return { mesh, mat, turn: 0, faces: [front, back], riffle, puffed: false };
}

function setLevels(sheet: Sheet) {
  const u = sheet.mat.uniforms;
  const [f, b] = sheet.faces;
  const level = (face: Face) => (!face.page ? 1 : face.page.state === 'written' ? 1 : 0);
  const ghost = (face: Face) => (face.page?.state === 'dry' ? 0.13 : 0);
  u.uFrontLevel.value = level(f);
  u.uBackLevel.value = level(b);
  u.uFrontGhost.value = ghost(f);
  u.uBackGhost.value = ghost(b);
}

// A box with one material per face, in BoxGeometry's order: +x, -x, +y, -y, +z, -z.
function box(faces: THREE.Material[], segments = 1) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1, segments, 1, 1), faces);
  m.frustumCulled = false;
  return m;
}
// Unlit and unconverted, like the leaves, so the book's colors are the same in the pixel frame and over it.
const basicVertex = /* glsl */ `
varying vec2 vUv;
varying float vShade;
void main() {
  vUv = uv;
  vShade = 1.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const basicFragment = /* glsl */ `
uniform sampler2D map;
uniform vec3 color;
varying vec2 vUv;
varying float vShade;
void main() {
  gl_FragColor = vec4(texture2D(map, vUv).rgb * color * vShade, 1.0);
}
`;
// The page blocks: bent into the gutter in the pivot's space, like the leaves lying on them. On their edges each
// leaf is one line of the edge texture, counted up from the bottom of the block (uLayers: 1 when the texture's u
// runs through the block's thickness, 2 when its v does), so the lines stay put as leaves come and go and the block
// grows or shrinks, instead of the whole pattern stretching with it.
const blockVertex = /* glsl */ `
uniform mat4 uPivot;
uniform mat4 uPivotInv;
uniform float uLayers;
varying vec2 vUv;
varying float vShade;
${gutterGlsl}
void main() {
  vUv = uv;
  if (uLayers > 0.5) {
    float thick = length(modelMatrix[2].xyz) / length(uPivot[2].xyz);
    float leaf = (position.z + 0.5) * thick / ${EPS_GLSL} / 64.0;
    if (uLayers < 1.5) vUv.x = leaf;
    else vUv.y = leaf;
  }
  vec4 p = uPivotInv * modelMatrix * vec4(position, 1.0);
  float g = gutter(abs(p.x));
  p.z *= 1.0 - GUTTER_D * g;
  vShade = 1.0 - 0.4 * g;
  gl_Position = projectionMatrix * viewMatrix * uPivot * p;
}
`;
// Pushed back a little in depth, so the leaf lying on a block never fights it.
const block = (map: THREE.Texture, color = '#ffffff', layers = 0) =>
  new THREE.ShaderMaterial({
    vertexShader: blockVertex,
    fragmentShader: basicFragment,
    uniforms: { map: { value: map }, color: { value: new THREE.Color(color) }, uLayers: { value: layers }, ...gutterUniforms },
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 2,
  });
const basic = (map: THREE.Texture, color = '#ffffff', side: THREE.Side = THREE.FrontSide) =>
  new THREE.ShaderMaterial({
    vertexShader: basicVertex,
    fragmentShader: basicFragment,
    uniforms: { map: { value: map }, color: { value: new THREE.Color(color) } },
    side,
  });

const ease = (v: number) => (v < 0.5 ? 2 * v * v : 1 - Math.pow(-2 * v + 2, 2) / 2);
const easeOut = (v: number) => 1 - Math.pow(1 - v, 3);
const easeInOutCubic = (v: number) => (v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2);

export default function Spellbook() {
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);

  // The book's own scene and camera, drawn by the pixel pass (closed) or over it (out of his hands).
  const { scene, camera, root, pivot, front, dust } = useMemo(() => {
    const scene = new THREE.Scene();
    // A tight near/far range around the book, for depth precision between leaves a hair apart.
    const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 20);
    camera.position.set(0, 0, CAM_Z);
    const root = new THREE.Group();
    const pivot = new THREE.Group();
    const front = new THREE.Group(); // the front board and the half of the book that opens with it
    root.add(pivot);
    pivot.add(front);
    scene.add(root);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(DUST * 3), 3));
    geo.setAttribute('aLife', new THREE.BufferAttribute(new Float32Array(DUST), 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(DUST).fill(1), 1));
    const points = new THREE.Points(
      geo,
      new THREE.ShaderMaterial({
        vertexShader: dustVertex,
        fragmentShader: dustFragment,
        uniforms: { uPx: { value: 1 } },
        transparent: true,
        depthWrite: false,
      }),
    );
    points.frustumCulled = false;
    points.renderOrder = 10;
    pivot.add(points);
    return { scene, camera, root, pivot, front, dust: { points, vel: new Float32Array(DUST * 3), next: 0 } };
  }, []);

  // Drawn into the pixel frame while it rests in his hands, over it at full resolution once it leaves them.
  const overlay = useMemo(() => ({ scene, camera, screen: false }), [scene, camera]);
  useEffect(() => {
    pixelOverlays.add(overlay);
    return () => {
      pixelOverlays.delete(overlay);
      screenOverlays.delete(overlay);
    };
  }, [overlay]);

  useEffect(() => {
    camera.aspect = size.width / size.height;
    camera.updateProjectionMatrix();
  }, [camera, size]);

  // The body of the book: boards, spine, the page blocks. They are unit boxes, sized and placed every frame.
  const fixed = useMemo(() => {
    const t = {
      leather: texture(leatherCanvas(150, 204)),
      leatherBack: texture(leatherCanvas(150, 204, true)),
      edge: texture(leatherEdgeCanvas()),
      spine: texture(leatherEdgeCanvas(true)),
      ebruL: texture(endpaperCanvas(150, 204, 11)),
      ebruR: texture(endpaperCanvas(150, 204, 29)),
      pages: texture(edgeCanvas()),
      pagesAcross: texture(edgeCanvas(true)),
      paper: texture(paperCanvas(150, 204, 3, 'left')),
      none: texture(blank!),
    };
    const edge = basic(t.edge, '#d8c8c0');
    const edgeDark = basic(t.edge, '#a89890');
    // Their lines repeat through the blocks' thickness, one per leaf.
    t.pages.wrapS = t.pagesAcross.wrapT = THREE.RepeatWrapping;
    const fore = block(t.pages, '#ffffff', 1);
    const across = block(t.pagesAcross, '#e8dcc8', 2);
    const paper = block(t.paper);
    const spineSide = block(t.edge, '#8a7a70');
    // Back board: inside (+z) the ebru, outside (-z) the back leather.
    const backBoard = box([edge, edge, edgeDark, edgeDark, basic(t.ebruR), basic(t.leatherBack)]);
    // Front board, closed: outside (+z) the front leather, inside (-z) the ebru.
    const frontBoard = box([edge, edge, edgeDark, edgeDark, basic(t.leather), basic(t.ebruL)]);
    // Finely cut across their width, so they can bend into the gutter.
    const chunk = box([fore, spineSide, across, across, paper, paper], 96);
    const right = box([fore, spineSide, across, across, paper, paper], 96);
    // Leaves already turned, on top of the left half (its fore-edge is at -x).
    const left = box([spineSide, fore, across, across, paper, paper], 96);
    // The spine: a strip of leather along the back, bands across it, from the back board's outer edge round to the
    // front board's (bent to fit every frame, so it stays wrapped round the pages while the book falls open).
    const spineGeo = new THREE.PlaneGeometry(1, 1, SPINE_SEGMENTS, 1);
    const spine = new THREE.Mesh(spineGeo, basic(t.spine, '#ffffff', THREE.DoubleSide));
    spine.frustumCulled = false;
    const materials = [edge, edgeDark, fore, across, paper, spineSide, backBoard.material, frontBoard.material, spine.material]
      .flat()
      .filter((m, i, all) => all.indexOf(m) === i) as THREE.Material[];
    return { t, backBoard, frontBoard, chunk, right, left, spine, materials };
  }, []);

  const book = useRef({
    leaves: [] as Sheet[],
    pages: [] as Page[],
    fillers: [] as THREE.Texture[],
    spread: 0, // individual leaves turned to the left (riffle ones included)
    open: 0, // flight out of his hands, 0..1
    cover: 0, // the front half swinging open, 0..1
    built: false,
    pointer: { x: 0, y: 0, downX: 0, downAt: 0, down: false },
    inkFlow: new Map<Page, number>(),
  });

  useEffect(() => {
    pivot.add(fixed.backBoard, fixed.right, fixed.left, fixed.spine);
    front.add(fixed.frontBoard, fixed.chunk);
    return () => {
      pivot.remove(fixed.backBoard, fixed.right, fixed.left, fixed.spine);
      front.remove(fixed.frontBoard, fixed.chunk);
      for (const m of [fixed.backBoard, fixed.frontBoard, fixed.chunk, fixed.right, fixed.left, fixed.spine]) m.geometry.dispose();
      fixed.materials.forEach((m) => m.dispose());
      Object.values(fixed.t).forEach((t) => t.dispose());
      dust.points.geometry.dispose();
      (dust.points.material as THREE.Material).dispose();
    };
  }, [fixed, pivot, front, dust]);

  const dropLeaves = () => {
    const b = book.current;
    for (const l of b.leaves) {
      pivot.remove(l.mesh);
      l.mesh.geometry.dispose();
      l.mat.dispose();
      for (const f of l.faces) {
        if (f.page) {
          f.paper.dispose();
          f.ink.dispose();
        }
      }
    }
    b.fillers.forEach((t) => t.dispose());
    b.fillers = [];
    b.leaves = [];
    b.pages = [];
    b.inkFlow.clear();
  };
  useEffect(() => dropLeaves, []); // eslint-disable-line react-hooks/exhaustive-deps

  // A page when the book lies open: most of the window's height, in CSS px (one texel each).
  const pageSize = () => {
    const ph = Math.round(Math.min(620, size.height * 0.72, ((size.width * 0.86) / (2 * COVER.w)) * PAGE_H));
    return { ph, pw: Math.round(ph / PAGE_H) };
  };

  const build = () => {
    const b = book.current;
    dropLeaves();
    const { ph, pw } = pageSize();
    const host = document.querySelector('.world-page');
    const font = host ? getComputedStyle(host).fontFamily : 'monospace';
    const { visited, inked } = useRealm.getState();
    const pages = layoutBook(pw, ph, font, visited, inked);
    b.pages = pages;
    b.fillers = Array.from({ length: FILLERS }, (_, i) => texture(fillerCanvas(pw, ph, i + 1, i % 2 === 0 ? 'left' : 'right')));
    const filler = (i: number): Face => ({ paper: b.fillers[i % FILLERS], ink: fixed.t.none });
    for (let j = 0; j < RIFFLE; j++) {
      const sheet = makeSheet(filler(j * 2), filler(j * 2 + 1), true);
      sheet.mat.uniforms.uTexSize.value.set(pw, ph);
      b.leaves.push(sheet);
      pivot.add(sheet.mesh);
    }
    const face = (i: number): Face => {
      const page = pages[i];
      if (!page) return filler(i);
      return { paper: texture(page.paper), ink: texture(page.ink), page };
    };
    for (let j = 0; j < Math.ceil(pages.length / 2); j++) {
      const sheet = makeSheet(face(j * 2), face(j * 2 + 1), false);
      sheet.mat.uniforms.uTexSize.value.set(pw, ph);
      setLevels(sheet);
      b.leaves.push(sheet);
      pivot.add(sheet.mesh);
    }
    b.built = true;
  };

  // Leaves in the book: the riffling ones and the written ones (a closed, unbuilt book assumes a typical count).
  const leafCount = () => (book.current.built ? book.current.leaves.length : RIFFLE + 7);

  const puff = (from: THREE.Vector3, spread: THREE.Vector3, count: number, push: number) => {
    const pos = dust.points.geometry.getAttribute('position') as THREE.BufferAttribute;
    const life = dust.points.geometry.getAttribute('aLife') as THREE.BufferAttribute;
    const sz = dust.points.geometry.getAttribute('aSize') as THREE.BufferAttribute;
    for (let k = 0; k < count; k++) {
      const i = dust.next;
      dust.next = (dust.next + 1) % DUST;
      pos.setXYZ(i, from.x + (Math.random() - 0.5) * spread.x, from.y + (Math.random() - 0.5) * spread.y, from.z + Math.random() * spread.z);
      dust.vel[i * 3] = (Math.random() - 0.5) * 0.5 + push;
      dust.vel[i * 3 + 1] = 0.1 + Math.random() * 0.45;
      dust.vel[i * 3 + 2] = 0.2 + Math.random() * 0.7;
      life.setX(i, 0.7 + Math.random() * 0.7);
      sz.setX(i, Math.random() < 0.3 ? 3 : 2);
    }
    pos.needsUpdate = life.needsUpdate = sz.needsUpdate = true;
  };

  // Reading moves between the first written spread and the last.
  const turnTo = (s: number) => {
    const b = book.current;
    const next = Math.max(RIFFLE, Math.min(b.leaves.length, s));
    if (next === b.spread || b.spread < RIFFLE) return;
    const fwd = next > b.spread;
    page(fwd);
    puff(new THREE.Vector3(fwd ? 0.8 : -0.8, 0, 0.1), new THREE.Vector3(0.4, PAGE_H, 0.05), 30, fwd ? -0.25 : 0.25);
    b.spread = next;
  };

  // Heights (z) of the stacks, in the pivot's space, with `s` leaves over on the left: the right one shrinks as
  // leaves leave it, the left one (the front half, landed) grows.
  const stacks = (s = book.current.spread) => {
    const L = leafCount();
    const closedTop = (POST + L) * EPS; // the right stack's top while shut, where the front half starts
    return { L, closedTop, rightTop: (POST + L - s) * EPS, leftTop: (CHUNK + s) * EPS };
  };

  // Which page and where on it a screen point falls, when the book lies open.
  const ray = useMemo(() => new THREE.Raycaster(), []);
  const pagePoint = (x: number, y: number) => {
    ray.setFromCamera(new THREE.Vector2((x / size.width) * 2, (y / size.height) * 2), camera);
    const hitAt = (z: number) => {
      const normal = new THREE.Vector3(0, 0, 1).transformDirection(pivot.matrixWorld);
      const origin = pivot.localToWorld(new THREE.Vector3(0, 0, z));
      const hit = ray.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(normal, origin), new THREE.Vector3());
      return hit ? pivot.worldToLocal(hit) : null;
    };
    const { rightTop, leftTop } = stacks();
    const first = hitAt((rightTop + leftTop) / 2);
    if (!first) return null;
    const p = hitAt(first.x >= 0 ? rightTop : leftTop) ?? first;
    if (Math.abs(p.y) > PAGE_H / 2 || Math.abs(p.x) > 1) return { side: 0, u: 0, v: 0 };
    const side = p.x >= 0 ? 1 : -1;
    return { side, u: side > 0 ? p.x : p.x + 1, v: 0.5 - p.y / PAGE_H };
  };

  // The written page showing on a side of the current spread.
  const pageOn = (side: number) => {
    const b = book.current;
    const k = b.spread - RIFFLE;
    if (k < 0) return undefined;
    if (side > 0) return b.pages[k * 2];
    return k >= 1 ? b.pages[(k - 1) * 2 + 1] : undefined;
  };

  const close = () => useRealm.getState().setBook(false);

  useEffect(() => {
    const b = book.current;
    const isOpen = () => useRealm.getState().book.open && b.spread >= RIFFLE && b.cover > 0.99;
    bookUi.turn = (dir) => {
      if (isOpen()) turnTo(b.spread + dir);
    };
    const move = (e: PointerEvent) => {
      b.pointer.x = e.clientX - window.innerWidth / 2;
      b.pointer.y = window.innerHeight / 2 - e.clientY;
    };
    const down = (e: PointerEvent) => {
      move(e);
      if (!isOpen()) return;
      b.pointer.down = true;
      b.pointer.downX = e.clientX;
      b.pointer.downAt = performance.now();
    };
    const up = (e: PointerEvent) => {
      if (!b.pointer.down || !isOpen()) return;
      b.pointer.down = false;
      if (e.target instanceof Element && e.target.closest('a, button')) return;
      const dx = e.clientX - b.pointer.downX;
      // A swipe turns pages on touch screens.
      if (Math.abs(dx) > 50 && performance.now() - b.pointer.downAt < 600) {
        turnTo(b.spread + (dx < 0 ? 1 : -1));
        return;
      }
      const at = pagePoint(e.clientX - window.innerWidth / 2, window.innerHeight / 2 - e.clientY);
      if (!at || !at.side) {
        close();
        return;
      }
      const page = pageOn(at.side);
      const link = page?.state !== 'dry' ? page?.links.find((l) => at.u >= l.x0 && at.u <= l.x1 && at.v >= l.y0 && at.v <= l.y1) : undefined;
      if (link) {
        if (link.href.startsWith('/')) window.location.href = link.href;
        else window.open(link.href, '_blank', 'noopener');
        return;
      }
      turnTo(b.spread + at.side);
    };
    const key = (e: KeyboardEvent) => {
      if (!useRealm.getState().book.open) return;
      if (['ArrowRight', 'PageDown', 'd', 'D', ' '].includes(e.key)) turnTo(b.spread + 1);
      else if (['ArrowLeft', 'PageUp', 'a', 'A'].includes(e.key)) turnTo(b.spread - 1);
      else if (e.key === 'Home') turnTo(RIFFLE);
      else if (e.key === 'End') turnTo(b.leaves.length);
      else if (e.key === 'Escape') close();
      else return;
      e.preventDefault();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerdown', down);
    window.addEventListener('pointerup', up);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerdown', down);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('keydown', key);
    };
  }); // re-bound each render so the handlers see the current size

  useFrame((_, delta) => {
    const b = book.current;
    const dt = Math.min(delta, 0.05);
    const t = bookUi.anchor.time;
    const wantOpen = useRealm.getState().book.open;

    // Opening: lay out the leaves, spin up to the middle, fall open in the middle, riffle to the written pages.
    // Closing: the leaves fly back, the front half swings shut, and the book spins home to his hands.
    if (wantOpen && !b.built) build();
    const leaves = b.leaves;
    const allShut = leaves.every((s) => s.turn < 0.02);
    if (wantOpen) {
      b.open = Math.min(1, b.open + dt / FLY_TIME);
      if (b.open >= 1) {
        if (b.cover === 0) puff(new THREE.Vector3(0.5, 0, 0.3), new THREE.Vector3(1.1, PAGE_H, 0.1), 60, 0);
        b.cover = Math.min(1, b.cover + dt / COVER_TIME);
      }
      if (b.cover > 0.55 && b.spread === 0) b.spread = RIFFLE;
    } else {
      b.spread = 0;
      if (allShut) b.cover = Math.max(0, b.cover - dt / (COVER_TIME * 0.8));
      if (b.cover === 0) b.open = Math.max(0, b.open - dt / (FLY_TIME * 0.8));
      if (b.open === 0 && b.built) {
        dropLeaves();
        b.built = false;
      }
    }

    // Where each part is, by how many leaves have actually crossed over so far.
    // Leaves turn toward the spread, one after another; the riffling ones fast and close behind each other. First,
    // so the stacks, the leaves lying on them and which of them show all follow this frame's turns (a leaf that
    // lands this frame would otherwise be hidden for a frame, the page under it flashing through).
    const ce = ease(b.cover);
    const n = leaves.length;
    leaves.forEach((s, j) => {
      const target = j < b.spread ? 1 : 0;
      const speed = !wantOpen ? CLOSE_SPEED : s.riffle ? RIFFLE_SPEED : TURN_SPEED;
      const prev = j > 0 ? leaves[j - 1].turn : 1;
      const next = j < n - 1 ? leaves[j + 1].turn : 0;
      const may = target > s.turn ? (j === 0 ? ce > 0.9 : prev > (s.riffle ? 0.09 : 0.3)) : next < (s.riffle || !wantOpen ? 0.92 : 0.7);
      if (may) {
        if (target > s.turn && s.turn === 0 && s.riffle && j % 3 === 0)
          puff(new THREE.Vector3(0.85, 0, stacks().rightTop + 0.02), new THREE.Vector3(0.3, PAGE_H * 0.9, 0.05), 10, -0.35);
        s.turn = target > s.turn ? Math.min(target, s.turn + dt * speed) : Math.max(target, s.turn - dt * speed);
      }
    });

    const crossed = leaves.filter((l) => l.turn >= 0.5).length;
    const { L, closedTop } = stacks(crossed);
    // The page lying on top of each stack: the first leaf still at rest on the right, the last one landed on the
    // left. A leaf being turned uncovers the one under it as soon as it lifts, so that page shows (and the stack
    // under it is only as high as the leaves still lying there), not once the turning leaf is halfway over.
    let restRight = leaves.length;
    let restLeft = -1;
    leaves.forEach((l, j) => {
      if (l.turn <= 0.002 && restRight === leaves.length) restRight = j;
      if (l.turn >= 0.998) restLeft = j;
    });
    const chunkH = CHUNK * EPS;
    const top = closedTop + chunkH + BOARD; // top of the front board while shut
    // The front half turns about the top of the right one, where its leaves are bound, so the two halves stay joined
    // at the spine as it rises; past upright it settles down about the middle height, so it lands mirrored on the
    // left beside the right half.
    const landing = (top - BOARD) / 2;
    const hinge = closedTop + (landing - closedTop) * THREE.MathUtils.smoothstep(ce, 0.5, 1);
    // The leaves fall into the gutter as the front half lands.
    gutterUniforms.uGutter.value = THREE.MathUtils.smoothstep(ce, 0.85, 1);

    fixed.backBoard.scale.set(COVER.w, COVER.h, BOARD);
    fixed.backBoard.position.set(COVER.w / 2 - 0.01, 0, -BOARD / 2);
    const rh = Math.max(POST * EPS, (POST + L - restRight) * EPS - 0.0008);
    fixed.right.scale.set(0.98, PAGE_H * 0.985, rh);
    fixed.right.position.set(0.493, 0, rh / 2);

    front.position.set(0, 0, hinge);
    front.rotation.set(0, -Math.PI * ce, 0);
    fixed.frontBoard.scale.set(COVER.w, COVER.h, BOARD);
    fixed.frontBoard.position.set(COVER.w / 2 - 0.01, 0, top - BOARD / 2 - hinge);
    fixed.chunk.scale.set(0.98, PAGE_H * 0.985, chunkH);
    fixed.chunk.position.set(0.493, 0, closedTop + chunkH / 2 - hinge);

    const lh = (restLeft + 1) * EPS;
    fixed.left.visible = lh > 0;
    fixed.left.scale.set(0.98, PAGE_H * 0.985, Math.max(lh - 0.0008, 0.0001));
    fixed.left.position.set(-0.493, 0, CHUNK * EPS + Math.max(lh - 0.0008, 0.0001) / 2);

    // The spine runs from the back board's outer edge to the front board's, wherever that has swung to, standing out
    // from both (a cubic curve, its handles along each board), and lies flat under the gutter once open.
    const a = -Math.PI * ce;
    const ax = -0.01;
    const az = -BOARD;
    const fx = -0.01;
    const fz = top - hinge;
    const bx = fx * Math.cos(a) + fz * Math.sin(a);
    const bz = hinge - fx * Math.sin(a) + fz * Math.cos(a);
    const d = (SPINE_BULGE / 0.75) * Math.min(1, Math.hypot(bx - ax, bz - az) / (top + BOARD));
    const h1 = { x: ax - d, z: az };
    const h2 = { x: bx - Math.cos(a) * d, z: bz + Math.sin(a) * d };
    const spinePos = fixed.spine.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i <= SPINE_SEGMENTS; i++) {
      const u = i / SPINE_SEGMENTS;
      const v = 1 - u;
      const x = v * v * v * ax + 3 * v * v * u * h1.x + 3 * v * u * u * h2.x + u * u * u * bx;
      const z = v * v * v * az + 3 * v * v * u * h1.z + 3 * v * u * u * h2.z + u * u * u * bz;
      spinePos.setXYZ(i, x, COVER.h / 2, z);
      spinePos.setXYZ(i + SPINE_SEGMENTS + 1, x, -COVER.h / 2, z);
    }
    spinePos.needsUpdate = true;
    fixed.spine.visible = ce < 0.98;

    // Where each leaf is along its turn.
    leaves.forEach((s, j) => {
      const k = easeInOutCubic(s.turn);
      const u = s.mat.uniforms;
      u.uTurn.value = k;
      const zRight = (POST + L - j) * EPS;
      const zLeft = (CHUNK + j + 1) * EPS;
      u.uZ.value = zRight + (zLeft - zRight) * THREE.MathUtils.smoothstep(k, 0.3, 0.7);
    });
    // Only the leaves that show: the one on top of each stack, and any in the air. None while the book is shut.
    leaves.forEach((s, j) => {
      const moving = s.turn > 0.002 && s.turn < 0.998;
      s.mesh.visible = ce > 0.02 && (moving || j === restRight || j === restLeft);
    });

    // Ink flows into a chapter the first time its pages are seen after visiting its island.
    for (const side of [-1, 1]) {
      const page = b.cover > 0.99 && b.spread >= RIFFLE && allSettled(leaves, b.spread) ? pageOn(side) : undefined;
      if (!page || page.state !== 'flow') continue;
      const k = (b.inkFlow.get(page) ?? 0) + dt / INK_TIME;
      b.inkFlow.set(page, k);
      const sheet = leaves.find((l) => l.faces.some((f) => f.page === page));
      if (sheet) sheet.mat.uniforms[sheet.faces[0].page === page ? 'uFrontLevel' : 'uBackLevel'].value = Math.min(1, k);
      if (k >= 1) {
        page.state = 'written';
        if (page.island) useRealm.getState().markInked(page.island);
      }
    }

    // Where the book is: over the sage's hands, spinning up to the middle of the frame, open there.
    const e = ease(b.open);
    const toWorld = VIEW_H / size.height;
    const rest = new THREE.Vector3(bookUi.anchor.x * toWorld, bookUi.anchor.y * toWorld, 0);
    const restScale = (bookUi.anchor.size * toWorld) / COVER.w;
    const { ph } = pageSize();
    const openScale = (ph * toWorld) / PAGE_H;
    // Open, it keeps floating: a slow bob and a gentle sway in all three axes, small enough to read through.
    const bob = Math.sin(t * 0.83) * FLOAT.lift * e;
    root.position.lerpVectors(rest, new THREE.Vector3(0, 0.035 * VIEW_H, 0), e);
    root.position.y += bob * VIEW_H;
    // A little arc on the way, as if it were tossed up.
    root.position.y += Math.sin(Math.PI * e) * 0.12 * VIEW_H * (wantOpen ? 1 : 0.4);
    root.scale.setScalar(restScale + (openScale - restScale) * easeOut(b.open));
    const restYaw = Math.sin(t * 0.7) * 0.55;
    const spin = Math.PI * 2 * (1 - e);
    root.rotation.set(
      -1.05 * (1 - e) - 0.42 * Math.sin(Math.PI * e) - OPEN_TILT * e + Math.sin(t * 0.61 + 1.3) * FLOAT.pitch * e,
      restYaw * (1 - e) + spin + Math.sin(t * 0.47) * FLOAT.yaw * e,
      Math.sin(t * 0.9) * 0.05 * (1 - e) + Math.sin(Math.PI * e) * 0.18 + Math.sin(t * 0.71 + 2.1) * FLOAT.roll * e,
    );
    // Shut, the book turns about its own middle; open, about the spine, at a fixed depth (were it to follow the
    // stacks, the whole spread would shift a hair every time a leaf crossed over).
    pivot.position.set(-0.5 * COVER.w * (1 - ce), 0, -(top - BOARD) / 2 * (1 - ce) - (CHUNK + L / 2) * EPS * 0.5 * ce);
    root.updateMatrixWorld(true);
    gutterUniforms.uPivot.value.copy(pivot.matrixWorld);
    gutterUniforms.uPivotInv.value.copy(pivot.matrixWorld).invert();

    // Out of his hands it is drawn over the frame at full resolution.
    const screen = b.open > 0.02;
    if (screen !== overlay.screen) {
      overlay.screen = screen;
      (screen ? pixelOverlays : screenOverlays).delete(overlay);
      (screen ? screenOverlays : pixelOverlays).add(overlay);
    }
    (dust.points.material as THREE.ShaderMaterial).uniforms.uPx.value = screen ? dpr : 0.5;

    // Where the page-turn buttons go, once it lies open at the written pages.
    const sp = bookUi.spread;
    sp.ready = wantOpen && b.cover > 0.99 && b.spread >= RIFFLE;
    sp.halfW = (COVER.w * ph) / PAGE_H;
    sp.cy = (0.035 + bob) * size.height;
    sp.prev = b.spread > RIFFLE;
    sp.next = b.spread < leaves.length;

    // Hover over the closed book.
    bookUi.hover =
      !wantOpen &&
      b.open === 0 &&
      Math.hypot(b.pointer.x - bookUi.anchor.x, b.pointer.y - bookUi.anchor.y) < bookUi.anchor.size * 0.75;

    // Dust drifts up and out, slows, and fades.
    const pos = dust.points.geometry.getAttribute('position') as THREE.BufferAttribute;
    const life = dust.points.geometry.getAttribute('aLife') as THREE.BufferAttribute;
    let alive = false;
    for (let i = 0; i < DUST; i++) {
      const l = life.getX(i);
      if (l <= 0) continue;
      alive = true;
      life.setX(i, l - dt * 0.7);
      const v = dust.vel;
      v[i * 3] *= 1 - dt * 1.2;
      v[i * 3 + 1] = v[i * 3 + 1] * (1 - dt * 1.2) - dt * 0.12;
      v[i * 3 + 2] *= 1 - dt * 1.5;
      pos.setXYZ(i, pos.getX(i) + v[i * 3] * dt, pos.getY(i) + v[i * 3 + 1] * dt, pos.getZ(i) + v[i * 3 + 2] * dt);
    }
    if (alive) pos.needsUpdate = life.needsUpdate = true;
  });

  return null;
}

// Every leaf has reached the side the spread puts it on.
function allSettled(leaves: Sheet[], spread: number) {
  return leaves.every((s, j) => (j < spread ? s.turn >= 1 : s.turn <= 0));
}
