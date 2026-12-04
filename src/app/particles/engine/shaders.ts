// Simplex noise by Ian McEwan / Ashima Arts (MIT).
const noise = /* glsl */ `
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(
      i.z + vec4(0.0, i1.z, i2.z, 1.0))
    + i.y + vec4(0.0, i1.y, i2.y, 1.0))
    + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}

// Divergence-free 2D flow from the noise field's gradient.
vec2 curl(vec2 p, float t) {
  float e = 0.1;
  float a = snoise(vec3(p.x, p.y + e, t));
  float b = snoise(vec3(p.x, p.y - e, t));
  float c = snoise(vec3(p.x + e, p.y, t));
  float d = snoise(vec3(p.x - e, p.y, t));
  return vec2(a - b, -(c - d)) / (2.0 * e);
}
`;

// Simulation passes (GPUComputationRenderer injects texturePosition/Velocity/Color and `resolution`).
// Target texel: xyz = home position in CSS px (origin at screen center, y up), w = 1 for shape, 0 for ambient dust.

export const velocityShader = /* glsl */ `
uniform float uTime;
uniform float uStep;
uniform float uSpring;
uniform float uDamping;
uniform float uDrive;
uniform float uNoise;
uniform float uBurst;
uniform vec2 uMouse;
uniform vec2 uMouseVel;
uniform float uMouseRadius;
uniform float uMouseForce;
uniform float uAmbientSpring;
uniform float uAmbientNoise;
uniform vec2 uGravity;
uniform vec2 uShapeOffset;
uniform float uFollow;
uniform sampler2D uTarget;

${noise}

void main() {
  vec2 uv = gl_FragCoord.xy / resolution.xy;
  vec4 pos = texture2D(texturePosition, uv);
  vec4 vel = texture2D(textureVelocity, uv);
  vec4 tgt = texture2D(uTarget, uv);
  float shape = step(0.5, tgt.w);
  tgt.xy += uShapeOffset * shape;

  // Live shapes move every frame: instead of springing (which rings, and blows up at low frame rates), their
  // following particles (w = 2) close a fixed share of the gap each frame, with a faint shimmer.
  if (uFollow > 0.0 && tgt.w > 1.5) {
    vec2 shimmer = curl(pos.xy * 0.0032, uTime * 0.07) * uNoise;
    gl_FragColor = vec4((tgt.xyz - pos.xyz) * uFollow / max(uStep, 0.001) + vec3(shimmer, 0.0), vel.w);
    return;
  }

  vec3 acc = (tgt.xyz - pos.xyz) * uSpring * mix(0.05 * uAmbientSpring, 1.0, shape);
  vec2 flow = curl(pos.xy * 0.0032, uTime * 0.07);
  // uDrive scales the pushes to the damping, so they carry as far as before while the spring itself never rings.
  acc.xy += flow * (uNoise * mix(uAmbientNoise, 1.0, shape) + uBurst * (0.5 + pos.w)) * uDrive;
  acc.xy += uGravity * (1.0 - shape) * uDrive;

  vec2 d = pos.xy - uMouse;
  float dist = length(d);
  float f = 1.0 - smoothstep(0.0, uMouseRadius, dist);
  acc.xy += ((d / max(dist, 1.0)) * f * f * uMouseForce + uMouseVel * f * 0.06) * uDrive;

  vel.xyz = vel.xyz * pow(uDamping, uStep) + acc * uStep;
  gl_FragColor = vel;
}
`;

export const positionShader = /* glsl */ `
uniform float uStep;
uniform float uWrap;
uniform vec2 uBounds;
uniform sampler2D uTarget;

void main() {
  vec2 uv = gl_FragCoord.xy / resolution.xy;
  vec4 pos = texture2D(texturePosition, uv);
  vec4 vel = texture2D(textureVelocity, uv);
  pos.xyz += vel.xyz * uStep;
  if (uWrap > 0.5 && texture2D(uTarget, uv).w < 0.5) {
    if (pos.y < -uBounds.y) pos.y += 2.0 * uBounds.y;
    if (pos.y > uBounds.y) pos.y -= 2.0 * uBounds.y;
    if (pos.x < -uBounds.x) pos.x += 2.0 * uBounds.x;
    if (pos.x > uBounds.x) pos.x -= 2.0 * uBounds.x;
  }
  gl_FragColor = pos;
}
`;

// Colors ease toward their target; in media mode shape particles read the live video frame at their home position.
export const colorShader = /* glsl */ `
uniform sampler2D uTarget;
uniform sampler2D uTargetColor;
uniform sampler2D uMedia;
uniform float uMediaMix;
uniform vec4 uMediaRect;
uniform float uLerp;

void main() {
  vec2 uv = gl_FragCoord.xy / resolution.xy;
  vec4 cur = texture2D(textureColor, uv);
  vec4 tc = texture2D(uTargetColor, uv);
  vec4 tgt = texture2D(uTarget, uv);
  if (uMediaMix > 0.5 && tgt.w > 0.5) {
    vec2 m = clamp((tgt.xy - uMediaRect.xy) / uMediaRect.zw, 0.0, 1.0);
    // Additive points lose brightness versus the source pixels, so lift the frame and keep a faint floor
    // that outlines the "screen" even in dark scenes.
    vec3 mc = max(pow(texture2D(uMedia, m).rgb, vec3(0.85)) * 1.6, vec3(0.07, 0.07, 0.11));
    float l = dot(mc, vec3(0.299, 0.587, 0.114));
    tc = vec4(mc, tc.a * mix(0.6, 1.0, clamp(l, 0.0, 1.0)));
  }
  gl_FragColor = mix(cur, tc, uLerp);
}
`;

export const renderVertex = /* glsl */ `
uniform sampler2D uPos;
uniform sampler2D uCol;
uniform sampler2D uTarget;
uniform float uSize;
uniform float uFreeSize;
uniform float uDpr;
uniform float uSettle;
uniform float uSettleAlpha;
uniform float uTime;
uniform float uTwinkle;
uniform float uAmbientScale;
uniform vec2 uShapeOffset;
attribute vec2 aRef;
varying vec4 vCol;

void main() {
  vec4 p = texture2D(uPos, aRef);
  vec4 c = texture2D(uCol, aRef);
  vec4 tgt = texture2D(uTarget, aRef);
  float shape = step(0.5, tgt.w);
  tgt.xy += uShapeOffset * shape;
  // Shape particles are faint in flight and solidify as they land, so letters appear to settle into place.
  float landed = 1.0 - smoothstep(4.0, 60.0, length(tgt.xy - p.xy));
  c.a *= mix(1.0, mix(0.25, 1.0, landed), shape);
  c.a *= mix(1.0, uSettleAlpha, uSettle * shape);
  float twinkle = 1.0 - uTwinkle * (0.5 + 0.5 * sin(uTime * 2.0 + p.w * 40.0));
  c.a *= mix(twinkle, 1.0, shape);
  vCol = c;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p.xyz, 1.0);
  // A live shape's following particles (w = 2) and ambient dust take uSize; other shape particles uFreeSize.
  float size = shape > 0.5 && tgt.w < 1.5 ? uFreeSize : uSize;
  gl_PointSize = max(1.0, size * uDpr * (0.75 + 0.5 * fract(p.w * 7.31)) * mix(uAmbientScale, 1.0, shape));
}
`;

export const renderFragment = /* glsl */ `
varying vec4 vCol;

void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.12, d) * vCol.a;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vCol.rgb, a);
}
`;
