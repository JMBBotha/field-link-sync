/**
 * Blue particle globe for Mandy's dial and the mini launcher.
 * The launcher falls back to a 2D canvas when WebGL is missing.
 */
import { useEffect, useRef } from "react";
import {
  cloudBreathRate,
  cloudDevice,
  cloudDprCap,
  cloudMotion,
  cloudParticleCount,
  webglAvailable,
  type CloudMood,
} from "@/lib/mandy/cloudOrb";

const VERT = `
attribute vec3 aPos;
attribute float aSeed;
attribute float aAlpha;
attribute float aLayer;
uniform float uTime;
uniform float uSpeed;
uniform float uBright;
uniform float uBreath;
uniform float uYawC;
uniform float uYawS;
uniform float uPitchC;
uniform float uPitchS;
uniform float uDpr;
uniform float uMini;
varying float vGlow;
varying float vAlpha;
varying float vSpeck;
varying float vWisp;
varying float vLimb;
varying float vDepth;

vec3 curl(vec3 p) {
  return vec3(
    sin(p.y * 2.25 + p.z * 1.08) + 0.38 * sin(p.y * 4.8 - p.x * 2.05),
    sin(p.z * 2.18 + p.x * 1.16) + 0.38 * sin(p.z * 4.6 - p.y * 1.95),
    sin(p.x * 2.32 + p.y * 1.24) + 0.38 * sin(p.x * 5.0 - p.z * 2.00)
  );
}

float lumpNoise(vec3 n, float t) {
  float a = sin(n.x * 1.85 + n.z * 1.25 + t * 0.11);
  float b = sin(n.y * 1.55 - n.x * 1.35 - t * 0.08);
  float c = sin((n.z + n.y * 0.7) * 2.35 + n.x * 0.65 + t * 0.06);
  return clamp(a * 0.52 + b * 0.34 + c * 0.28, -1.0, 1.0);
}

void main() {
  float t = uTime * uSpeed;
  vec3 p = aPos;
  float radius = length(p);
  vec3 n = radius > 0.0001 ? p / radius : vec3(0.0, 1.0, 0.0);
  float halo = step(1.5, aLayer);
  float shell = 1.0 - step(0.5, aLayer);
  vec3 flow = curl(n * 2.50 + vec3(t * 0.088, -t * 0.058, t * 0.036));
  flow -= n * dot(flow, n);
  vec3 q = n + vec3(0.34, -0.21, 0.27);
  float bandA = sin(q.x * 2.55 + q.y * 1.45 + t * 0.10);
  float bandB = sin(q.y * 3.35 - q.z * 2.15 + q.x * 0.85 - t * 0.08);
  float bandC = sin((q.x - q.z) * 2.15 + q.y * 2.65 + t * 0.06);
  float ribbon = bandA * 0.50 + bandB * 0.32 + bandC * 0.18;
  float ridge = 1.0 - abs(ribbon);
  float wisp = pow(smoothstep(0.62, 0.92, ridge), 1.35);
  float lump = lumpNoise(n, t);
  float lobe = 0.5 + 0.5 * sin(n.x * 2.6 + n.y * 2.1 - n.z * 1.8 + t * 0.05);
  float lobeB = 0.5 + 0.5 * sin(-n.x * 1.7 + n.y * 2.8 + n.z * 2.3 - t * 0.04);
  float spill = 0.46 + 0.54 * smoothstep(-0.05, 0.88, lump * 0.48 + (max(lobe, lobeB) - 0.5) * 0.80);
  float slide = mix(0.132, 0.020, halo) * mix(1.0, 0.64, 1.0 - shell);
  p += flow * slide;
  float keep = length(aPos);
  float wobble = 1.0 + lump * mix(0.074, 0.042, 1.0 - shell);
  p = normalize(p) * keep * wobble;
  p += n * ribbon * mix(0.034, 0.006, halo) * mix(0.16, 1.0, shell);
  p += n * spill * wisp * mix(0.0, 0.12, shell);
  p += n * halo * (0.07 + 0.08 * spill + 0.05 * max(lump, 0.0));
  p += n * halo * step(0.55, aSeed) * (0.04 + 0.07 * spill);
  p += n * shell * step(0.82, fract(aSeed * 3.7)) * (0.025 + 0.045 * spill);
  float breath = uBreath;
  p *= breath;

  p.xz = mat2(uYawC, -uYawS, uYawS, uYawC) * p.xz;
  p.yz = mat2(uPitchC, -uPitchS, uPitchS, uPitchC) * p.yz;

  float depth = p.z;
  vDepth = depth;
  float facing = smoothstep(-0.96, 0.96, depth);
  float disk = length(p.xy) / max(breath, 0.001);
  float limb = smoothstep(0.42, 1.04, disk);
  float core = 1.0 - smoothstep(0.0, 0.38, disk);
  float ndotv = clamp(abs(depth) / max(length(p), 0.001), 0.0, 1.0);
  float fresnel = pow(1.0 - ndotv, 2.05);
  vLimb = fresnel * mix(0.20, 1.0, shell) * mix(0.48, 1.0, limb);
  vWisp = wisp * mix(0.10, 1.0, shell);
  float patch = lump * 0.5 + 0.5;
  vGlow = uBright * (0.38 + 0.02 * facing + 0.40 * vLimb + 0.34 * vWisp - 0.12 * core);
  vGlow *= mix(0.62, 1.22, patch);
  float shellR = length(p) / max(breath, 0.001);
  float outerBand = smoothstep(0.78, 0.98, shellR) * max(shell, halo);
  float speckSeed = fract(aSeed * 17.31 + aLayer * 0.17);
  float speckCut = mix(0.980, 0.946, max(vLimb, outerBand * 0.85));
  vSpeck = step(speckCut, speckSeed);
  vAlpha = aAlpha * mix(0.96, 1.0, facing) * mix(0.86, 1.62, vLimb) * mix(0.94, 1.42, vWisp);
  vAlpha *= mix(0.42, 1.48, patch);
  vAlpha *= mix(1.0, 1.34, outerBand);
  vAlpha *= mix(1.0, 1.08, spill * shell);
  vAlpha *= mix(1.0, 0.84, core);
  vAlpha *= mix(1.0, 0.58, halo);
  vAlpha *= mix(1.0, 0.62, 1.0 - shell);
  vAlpha *= mix(1.0, 1.14, vSpeck);

  float persp = 1.0 / (1.08 - depth * 0.055);
  float scale = mix(0.93, 0.90, uMini);
  gl_Position = vec4(p.xy * persp * scale, 0.0, 1.0);
  float size = mix(0.78, 0.98, fract(aSeed * 7.13));
  size *= mix(1.0, 1.32, vWisp * (1.0 - vSpeck));
  size *= mix(1.0, 0.84, vSpeck);
  size *= mix(1.0, 0.80, uMini);
  gl_PointSize = max(1.0, uDpr * size);
}
`;

const FRAG = `
precision mediump float;
varying float vGlow;
varying float vAlpha;
varying float vSpeck;
varying float vWisp;
varying float vLimb;
varying float vDepth;
void main() {
  vec2 uv = gl_PointCoord - 0.5;
  float d = length(uv);
  float core = smoothstep(0.48, 0.04, d);
  if (core < 0.018) discard;
  vec3 royal = vec3(0.110, 0.271, 0.588);
  vec3 electric = vec3(0.165, 0.365, 0.722);
  vec3 azure = vec3(0.36, 0.56, 0.78);
  vec3 pale = vec3(0.62, 0.74, 0.86);
  vec3 col = mix(royal, electric, clamp(vGlow * 0.32, 0.0, 1.0));
  col = mix(col, azure, smoothstep(0.34, 0.78, vWisp) * 0.48);
  col = mix(col, azure, vLimb * 0.48);
  col = mix(col, pale, vSpeck * 0.64);
  float alpha = core * vAlpha * (0.70 + vGlow * 0.26);
  if (alpha < 0.006) discard;
  gl_FragColor = vec4(col, alpha);
}
`;

const HAZE_VERT = `
precision highp float;
attribute vec2 aCorner;
uniform float uBreath;
uniform float uMini;
varying vec2 vUv;
void main() {
  float scale = mix(0.93, 0.90, uMini) * uBreath;
  vUv = aCorner;
  gl_Position = vec4(aCorner * scale, 0.0, 1.0);
}
`;

const HAZE_FRAG = `
precision highp float;
uniform float uBright;
uniform float uMini;
uniform float uTime;
varying vec2 vUv;
void main() {
  float d = length(vUv);
  float z = sqrt(max(0.0, 1.0 - min(1.0, d * d)));
  vec3 n = vec3(vUv, z);
  float lump = sin(n.x * 1.85 + n.z * 1.25 + uTime * 0.11);
  lump += 0.72 * sin(n.y * 1.55 - n.x * 1.35 - uTime * 0.08);
  lump += 0.38 * sin((n.z + n.y * 0.7) * 2.35 + uTime * 0.06);
  lump = clamp(lump * 0.55, -1.0, 1.0);
  float lobe = 0.5 + 0.5 * sin(n.x * 2.6 + n.y * 2.1 - n.z * 1.8 + uTime * 0.05);
  float lobeB = 0.5 + 0.5 * sin(-n.x * 1.7 + n.y * 2.8 + n.z * 2.3 - uTime * 0.04);
  float spill = 0.46 + 0.54 * smoothstep(-0.05, 0.88, lump * 0.48 + (max(lobe, lobeB) - 0.5) * 0.80);
  float edge = 0.90 + lump * 0.068 + spill * 0.040;
  float ball = 1.0 - smoothstep(edge - 0.14, edge + 0.055, d);
  if (ball < 0.01) discard;
  float rim = smoothstep(0.12, 0.92, d);
  float limbHaze = pow(rim, 1.45);
  vec3 deep = vec3(0.068, 0.166, 0.380);
  vec3 royal = vec3(0.110, 0.271, 0.588);
  vec3 edgeCol = vec3(0.158, 0.348, 0.678);
  vec3 col = mix(deep, royal, smoothstep(0.0, 0.62, d));
  col = mix(col, edgeCol, limbHaze * 0.26);
  float patch = lump * 0.5 + 0.5;
  col *= mix(0.68, 1.14, patch);
  float smoke = 0.93 + 0.07 * sin(vUv.x * 17.0 + vUv.y * 9.0 + uTime * 0.2) * sin(vUv.y * 13.0 - vUv.x * 8.0);
  float alpha = ball * mix(0.64, 0.80, limbHaze) * mix(0.68, 1.12, patch) * smoke * min(uBright, 1.0) * mix(1.0, 0.96, uMini);
  gl_FragColor = vec4(col, alpha);
}
`;

function compile(gl: WebGLRenderingContext, type: number, src: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return null;
  return shader;
}

function sampleGlobeParticle() {
  const theta = Math.random() * Math.PI * 2;
  const phi = Math.acos(2 * Math.random() - 1);
  const dir = {
    x: Math.sin(phi) * Math.cos(theta),
    y: Math.cos(phi),
    z: Math.sin(phi) * Math.sin(theta),
  };
  const roll = Math.random();
  let r = 0.82 + Math.pow(Math.random(), 0.55) * 0.20;
  let layer = 0;
  let alpha = 0.54 + Math.random() * 0.10;
  if (roll < 0.12) {
    r = 1.01 + Math.pow(Math.random(), 1.20) * 0.30;
    layer = 2;
    alpha = 0.12 + Math.random() * 0.06;
  } else if (roll < 0.26) {
    r = 0.10 + Math.pow(Math.random(), 0.52) * 0.70;
    layer = 1;
    alpha = 0.18 + Math.random() * 0.05;
  }
  if (Math.random() > 0.992) alpha = Math.min(0.32, alpha + 0.05);
  return {
    x: dir.x * r,
    y: dir.y * r,
    z: dir.z * r,
    seed: Math.random(),
    alpha,
    layer,
  };
}

function particleColor(glow: number, speck: boolean): string {
  if (speck) return `rgba(158, 188, 214, ${0.05 + glow * 0.08})`;
  const r = Math.round(28 + glow * 14);
  const g = Math.round(69 + glow * 24);
  const b = Math.round(150 + glow * 34);
  return `rgba(${r}, ${g}, ${b}, ${0.03 + glow * 0.06})`;
}

let launcherContext: WebGLRenderingContext | null = null;

function startMini2d(canvas: HTMLCanvasElement, reduced: boolean) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => undefined;
  const device = cloudDevice();
  const count = Math.min(980, cloudParticleCount({ ...device, reducedMotion: reduced, mini: true }));
  const parts = Array.from({ length: count }, () => sampleGlobeParticle());
  let raf = 0;
  let onscreen = true;
  const start = performance.now();
  const canDraw = () => onscreen && document.visibilityState !== "hidden";
  const draw = (now: number) => {
    raf = 0;
    if (!canDraw()) return;
    const dpr = Math.min(cloudDprCap(device), window.devicePixelRatio || 1);
    const size = Math.max(1, Math.round(canvas.clientWidth * dpr));
    if (canvas.width !== size || canvas.height !== size) {
      canvas.width = size;
      canvas.height = size;
    }
    const t = ((now - start) / 1000) * (reduced ? 0.04 : 0.28);
    const breath = reduced ? 1 : 1 + Math.sin(((now - start) / 1000) * ((Math.PI * 2) / 3.5)) * 0.05;
    const yaw = t * 0.22;
    const pitch = 0.42;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const cx = canvas.width * 0.5;
    const cy = canvas.height * 0.5;
    const hazeR = canvas.width * 0.46 * breath;
    const haze = ctx.createRadialGradient(cx, cy, canvas.width * 0.04, cx, cy, hazeR);
    haze.addColorStop(0, "rgba(17, 42, 96, 0.62)");
    haze.addColorStop(0.58, "rgba(28, 69, 150, 0.70)");
    haze.addColorStop(0.86, "rgba(40, 88, 170, 0.76)");
    haze.addColorStop(1, "rgba(42, 93, 184, 0)");
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = haze;
    ctx.beginPath();
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      const lump = Math.sin(a * 2.1 + t * 0.11) * 0.045 + Math.sin(a * 3.4 - t * 0.08) * 0.028;
      const spill = (0.55 + 0.45 * Math.max(0, Math.sin(a * 2.4 + t * 0.05), Math.sin(a * 3.1 - t * 0.04))) * 0.026;
      const rr = hazeR * (0.96 + lump + spill);
      const x = cx + Math.cos(a) * rr;
      const y = cy + Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.globalCompositeOperation = "lighter";
    for (const p of parts) {
      const lump = Math.sin(p.x * 1.85 + p.z * 1.25 + t * 0.11) * 0.52 + Math.sin(p.y * 1.55 - p.x * 1.35 - t * 0.08) * 0.34;
      const wobble = 1 + lump * 0.06;
      const lobe = 0.5 + 0.5 * Math.sin(p.x * 2.6 + p.y * 2.1 - p.z * 1.8 + t * 0.05);
      const lobeB = 0.5 + 0.5 * Math.sin(-p.x * 1.7 + p.y * 2.8 + p.z * 2.3 - t * 0.04);
      const spill = 0.46 + 0.54 * Math.max(0, Math.min(1, (lump * 0.48 + (Math.max(lobe, lobeB) - 0.5) * 0.80 + 0.05) / 0.93));
      const reach = 1 + spill * 0.05;
      let x = p.x * breath * wobble * reach;
      let y = p.y * breath * wobble * reach;
      let z = p.z * breath * wobble * reach;
      const cy = Math.cos(yaw);
      const sy = Math.sin(yaw);
      const xz = x * cy - z * sy;
      z = x * sy + z * cy;
      x = xz;
      const cp = Math.cos(pitch);
      const sp = Math.sin(pitch);
      const yz = y * cp - z * sp;
      z = y * sp + z * cp;
      y = yz;
      const facing = Math.max(0.28, Math.min(1, (z + 0.85) / 1.8));
      const disk = Math.min(1.2, Math.hypot(x, y));
      const limb = Math.max(0, (disk - 0.38) / 0.64);
      const ndotv = Math.min(1, Math.abs(z) / Math.max(0.001, Math.hypot(x, y, z)));
      const fresnel = Math.pow(1 - ndotv, 2.05);
      const glow = 0.36 + 0.16 * facing + 0.24 * limb + 0.28 * fresnel;
      const persp = 1 / (1.06 - z * 0.06);
      const px = canvas.width * (0.5 + x * persp * 0.43);
      const py = canvas.height * (0.5 + y * persp * 0.43);
      const speckSeed = (p.seed * 17.31) % 1;
      const outer = Math.hypot(p.x, p.y, p.z) > 0.82 ? 1 : 0;
      const speck = speckSeed > (0.980 - Math.max(fresnel, outer * 0.7) * 0.034);
      const pr = Math.max(0.36, (speck ? 0.40 : 0.48) * dpr);
      ctx.fillStyle = particleColor(glow, speck);
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fill();
    }
    if (!reduced) raf = requestAnimationFrame(draw);
  };
  const kick = () => {
    if (!raf && canDraw()) raf = requestAnimationFrame(draw);
  };
  const observer = new IntersectionObserver((entries) => {
    onscreen = entries.some((entry) => entry.isIntersecting);
    if (onscreen) kick();
    else if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  });
  observer.observe(canvas);
  const onVis = () => {
    if (canDraw()) kick();
    else if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  };
  document.addEventListener("visibilitychange", onVis);
  kick();
  return () => {
    cancelAnimationFrame(raf);
    observer.disconnect();
    document.removeEventListener("visibilitychange", onVis);
  };
}

export function MandyCloudOrb({ mood, level, mini = false }: { mood: CloudMood; level: number; mini?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const moodRef = useRef(mood);
  const levelRef = useRef(level);
  moodRef.current = mood;
  levelRef.current = level;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const device = cloudDevice();
    const reduced = device.reducedMotion;
    if (mini && launcherContext) return undefined;
    if (mini && !webglAvailable()) return startMini2d(canvas, reduced);
    const gl = canvas.getContext("webgl", { alpha: true, antialias: false, premultipliedAlpha: false, powerPreference: "low-power" });
    if (!gl) return mini ? startMini2d(canvas, reduced) : undefined;
    if (mini) launcherContext = gl;
    const vs = compile(gl, gl.VERTEX_SHADER, VERT);
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) {
      if (mini && launcherContext === gl) launcherContext = null;
      return undefined;
    }
    const prog = gl.createProgram();
    if (!prog) {
      if (mini && launcherContext === gl) launcherContext = null;
      return undefined;
    }
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.bindAttribLocation(prog, 1, "aPos");
    gl.bindAttribLocation(prog, 2, "aSeed");
    gl.bindAttribLocation(prog, 3, "aAlpha");
    gl.bindAttribLocation(prog, 4, "aLayer");
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      if (mini && launcherContext === gl) launcherContext = null;
      return undefined;
    }
    const hazeVs = compile(gl, gl.VERTEX_SHADER, HAZE_VERT);
    const hazeFs = compile(gl, gl.FRAGMENT_SHADER, HAZE_FRAG);
    const hazeProg = hazeVs && hazeFs ? gl.createProgram() : null;
    if (hazeProg && hazeVs && hazeFs) {
      gl.attachShader(hazeProg, hazeVs);
      gl.attachShader(hazeProg, hazeFs);
      gl.bindAttribLocation(hazeProg, 0, "aCorner");
      gl.linkProgram(hazeProg);
    }
    const hazeReady = Boolean(hazeProg && gl.getProgramParameter(hazeProg, gl.LINK_STATUS));
    const hazeBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, hazeBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const hazeCorner = 0;
    const hazeBreath = hazeProg ? gl.getUniformLocation(hazeProg, "uBreath") : null;
    const hazeBright = hazeProg ? gl.getUniformLocation(hazeProg, "uBright") : null;
    const hazeMini = hazeProg ? gl.getUniformLocation(hazeProg, "uMini") : null;
    const hazeTime = hazeProg ? gl.getUniformLocation(hazeProg, "uTime") : null;
    if (hazeReady) {
      gl.enableVertexAttribArray(hazeCorner);
      gl.vertexAttribPointer(hazeCorner, 2, gl.FLOAT, false, 0, 0);
    }

    gl.useProgram(prog);

    const count = cloudParticleCount({ ...device, mini });
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count);
    const alpha = new Float32Array(count);
    const layer = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const particle = sampleGlobeParticle();
      pos[i * 3] = particle.x;
      pos[i * 3 + 1] = particle.y;
      pos[i * 3 + 2] = particle.z;
      seed[i] = particle.seed;
      alpha[i] = particle.alpha;
      layer[i] = particle.layer;
    }
    const bind = (name: string, data: Float32Array, size: number) => {
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(prog, name);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
      return buf;
    };
    const posBuf = bind("aPos", pos, 3);
    const seedBuf = bind("aSeed", seed, 1);
    const alphaBuf = bind("aAlpha", alpha, 1);
    const layerBuf = bind("aLayer", layer, 1);

    const uTime = gl.getUniformLocation(prog, "uTime");
    const uSpeed = gl.getUniformLocation(prog, "uSpeed");
    const uBright = gl.getUniformLocation(prog, "uBright");
    const uBreath = gl.getUniformLocation(prog, "uBreath");
    const uYawC = gl.getUniformLocation(prog, "uYawC");
    const uYawS = gl.getUniformLocation(prog, "uYawS");
    const uPitchC = gl.getUniformLocation(prog, "uPitchC");
    const uPitchS = gl.getUniformLocation(prog, "uPitchS");
    const uDpr = gl.getUniformLocation(prog, "uDpr");
    const uMini = gl.getUniformLocation(prog, "uMini");
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.clearColor(0, 0, 0, 0);

    let raf = 0;
    let onscreen = true;
    const start = performance.now();
    const canDraw = () => onscreen && document.visibilityState !== "hidden";
    const draw = (now: number) => {
      raf = 0;
      if (!canDraw()) return;
      const dpr = Math.min(cloudDprCap(device), window.devicePixelRatio || 1);
      const size = Math.max(1, Math.round(canvas.clientWidth * dpr));
      if (canvas.width !== size || canvas.height !== size) {
        canvas.width = size;
        canvas.height = size;
        gl.viewport(0, 0, canvas.width, canvas.height);
      }
      gl.clear(gl.COLOR_BUFFER_BIT);
      const motion = cloudMotion(moodRef.current, levelRef.current, reduced, mini);
      const seconds = (now - start) / 1000;
      const yaw = seconds * motion.speed * 0.16;
      const pitch = 0.34;
      const breath = 1 + Math.sin(seconds * cloudBreathRate(mini, reduced)) * motion.breathe;
      if (hazeReady && hazeProg) {
        gl.useProgram(hazeProg);
        gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.uniform1f(hazeBreath, breath);
        gl.uniform1f(hazeBright, motion.brightness);
        gl.uniform1f(hazeMini, mini ? 1 : 0);
        gl.uniform1f(hazeTime, seconds);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      gl.useProgram(prog);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.uniform1f(uTime, seconds);
      gl.uniform1f(uSpeed, motion.speed);
      gl.uniform1f(uBright, motion.brightness);
      gl.uniform1f(uBreath, breath);
      gl.uniform1f(uYawC, Math.cos(yaw));
      gl.uniform1f(uYawS, Math.sin(yaw));
      gl.uniform1f(uPitchC, Math.cos(pitch));
      gl.uniform1f(uPitchS, Math.sin(pitch));
      gl.uniform1f(uDpr, dpr);
      gl.uniform1f(uMini, mini ? 1 : 0);
      gl.drawArrays(gl.POINTS, 0, count);
      if (!reduced) raf = requestAnimationFrame(draw);
    };
    const kick = () => {
      if (!raf && canDraw()) raf = requestAnimationFrame(draw);
    };
    const observer = new IntersectionObserver((entries) => {
      onscreen = entries.some((entry) => entry.isIntersecting);
      if (onscreen) kick();
      else if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    });
    observer.observe(canvas);
    const onVis = () => {
      if (canDraw()) kick();
      else if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    };
    document.addEventListener("visibilitychange", onVis);
    kick();
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      if (hazeProg) gl.deleteProgram(hazeProg);
      if (hazeVs) gl.deleteShader(hazeVs);
      if (hazeFs) gl.deleteShader(hazeFs);
      gl.deleteBuffer(posBuf);
      gl.deleteBuffer(seedBuf);
      gl.deleteBuffer(alphaBuf);
      gl.deleteBuffer(layerBuf);
      gl.deleteBuffer(hazeBuf);
      if (mini && launcherContext === gl) launcherContext = null;
    };
  }, [mini]);

  return <canvas ref={canvasRef} className={mini ? "mandy-cloud-orb is-mini" : "mandy-cloud-orb"} data-testid={mini ? "mandy-fab-cloud" : "mandy-cloud-orb"} aria-hidden />;
}
