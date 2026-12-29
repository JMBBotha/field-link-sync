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
varying float vDepth;

vec3 curl(vec3 p) {
  return vec3(
    sin(p.y * 2.25 + p.z * 1.08) + 0.38 * sin(p.y * 4.8 - p.x * 2.05),
    sin(p.z * 2.18 + p.x * 1.16) + 0.38 * sin(p.z * 4.6 - p.y * 1.95),
    sin(p.x * 2.32 + p.y * 1.24) + 0.38 * sin(p.x * 5.0 - p.z * 2.00)
  );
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
  float bandA = sin(n.x * 3.15 + n.y * 2.20 + n.z * 1.65 + t * 0.11);
  float bandB = sin(n.y * 4.05 - n.z * 2.55 + n.x * 1.35 - t * 0.09);
  float bandC = sin((n.x + n.y) * 2.70 + n.z * 3.40 + t * 0.07);
  float ribbon = bandA * 0.46 + bandB * 0.34 + bandC * 0.20;
  float ridge = 1.0 - abs(ribbon);
  float wisp = pow(smoothstep(0.58, 0.90, ridge), 1.25);
  float slide = mix(0.132, 0.020, halo) * mix(1.0, 0.64, 1.0 - shell);
  p += flow * slide;
  float keep = length(aPos);
  p = normalize(p) * keep;
  p += n * ribbon * mix(0.028, 0.006, halo) * mix(0.18, 1.0, shell);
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
  vWisp = wisp * mix(0.10, 1.0, shell);
  vGlow = uBright * (0.48 + 0.03 * facing + 0.06 * limb + 0.86 * vWisp - 0.05 * core);
  vSpeck = step(0.994, aSeed);
  vAlpha = aAlpha * mix(0.96, 1.0, facing) * mix(0.98, 1.04, limb) * mix(0.86, 2.45, vWisp);
  vAlpha *= mix(1.0, 0.95, core);
  vAlpha *= mix(1.0, 0.50, halo);
  vAlpha *= mix(1.0, 0.68, 1.0 - shell);

  float persp = 1.0 / (1.08 - depth * 0.055);
  float scale = mix(0.93, 0.90, uMini);
  gl_Position = vec4(p.xy * persp * scale, 0.0, 1.0);
  float size = mix(0.70, 0.90, fract(aSeed * 7.13));
  size *= mix(1.0, 1.32, vWisp);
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
varying float vDepth;
void main() {
  vec2 uv = gl_PointCoord - 0.5;
  float d = length(uv);
  float core = smoothstep(0.48, 0.04, d);
  if (core < 0.018) discard;
  vec3 royal = vec3(0.102, 0.310, 0.769);
  vec3 electric = vec3(0.165, 0.420, 0.922);
  vec3 azure = vec3(0.40, 0.74, 1.0);
  vec3 pale = vec3(0.74, 0.90, 1.0);
  vec3 col = mix(royal, electric, clamp(vGlow * 0.42, 0.0, 1.0));
  col = mix(col, azure, smoothstep(0.28, 0.70, vWisp));
  col = mix(col, pale, vSpeck * 0.12);
  float alpha = core * vAlpha * (0.48 + vGlow * 0.26);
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
varying vec2 vUv;
void main() {
  float d = length(vUv);
  float ball = 1.0 - smoothstep(0.78, 1.06, d);
  if (ball < 0.01) discard;
  float rim = smoothstep(0.10, 0.94, d);
  vec3 deep = vec3(0.090, 0.255, 0.620);
  vec3 royal = vec3(0.102, 0.310, 0.769);
  vec3 edge = vec3(0.165, 0.420, 0.922);
  vec3 col = mix(deep, royal, smoothstep(0.0, 0.55, d));
  col = mix(col, edge, rim * 0.42);
  float smoke = 0.94 + 0.06 * sin(vUv.x * 19.0 + vUv.y * 11.0) * sin(vUv.y * 16.0 - vUv.x * 9.0);
  float alpha = ball * mix(0.82, 0.92, rim) * smoke * uBright * mix(1.0, 0.96, uMini);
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
  let r = 0.76 + Math.pow(Math.random(), 0.58) * 0.26;
  let layer = 0;
  let alpha = 0.22 + Math.random() * 0.06;
  if (roll < 0.06) {
    r = 1.04 + Math.pow(Math.random(), 1.55) * 0.30;
    layer = 2;
    alpha = 0.09 + Math.random() * 0.05;
  } else if (roll < 0.28) {
    r = 0.12 + Math.pow(Math.random(), 0.48) * 0.64;
    layer = 1;
    alpha = 0.10 + Math.random() * 0.04;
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
  if (speck) return `rgba(184, 220, 255, ${0.06 + glow * 0.10})`;
  const r = Math.round(26 + glow * 16);
  const g = Math.round(79 + glow * 28);
  const b = Math.round(196 + glow * 39);
  return `rgba(${r}, ${g}, ${b}, ${0.03 + glow * 0.07})`;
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
    const haze = ctx.createRadialGradient(
      canvas.width * 0.5,
      canvas.height * 0.5,
      canvas.width * 0.04,
      canvas.width * 0.5,
      canvas.height * 0.5,
      canvas.width * 0.46 * breath,
    );
    haze.addColorStop(0, "rgba(18, 50, 130, 0.78)");
    haze.addColorStop(0.62, "rgba(26, 79, 196, 0.86)");
    haze.addColorStop(1, "rgba(42, 107, 235, 0)");
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = haze;
    ctx.beginPath();
    ctx.arc(canvas.width * 0.5, canvas.height * 0.5, canvas.width * 0.46 * breath, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = "lighter";
    for (const p of parts) {
      let x = p.x * breath;
      let y = p.y * breath;
      let z = p.z * breath;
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
      const glow = 0.42 + 0.18 * facing + 0.32 * limb;
      const persp = 1 / (1.06 - z * 0.06);
      const px = canvas.width * (0.5 + x * persp * 0.43);
      const py = canvas.height * (0.5 + y * persp * 0.43);
      const pr = Math.max(0.40, 0.48 * dpr);
      ctx.fillStyle = particleColor(glow, p.seed > 0.978);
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
