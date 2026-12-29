/**
 * Blue particle cloud for Mandy's dial and the mini launcher.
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
uniform float uTime;
uniform float uSpeed;
uniform float uTight;
uniform float uBright;
uniform float uBreathe;
uniform float uBreathRate;
uniform float uDpr;
uniform float uMini;
varying float vGlow;
varying float vEdge;
void main() {
  float t = uTime * uSpeed;
  float swirl = t * 0.55 + aSeed * 6.2831;
  float turb = sin(aPos.y * 4.2 + t * 1.3 + aSeed * 9.0) * 0.16
    + cos(aPos.x * 3.4 - t * 0.9 + aSeed * 5.0) * 0.12;
  float c = cos(swirl * 0.35 + turb);
  float s = sin(swirl * 0.35 + turb);
  vec3 p = aPos;
  p.xz = mat2(c, -s, s, c) * p.xz;
  p.xy = mat2(cos(turb), -sin(turb), sin(turb), cos(turb)) * p.xy;
  float drift = mix(0.035, 0.08, uMini);
  p.x += sin(t * 0.42 + aSeed * 6.0) * drift;
  p.y += cos(t * 0.33 + aSeed * 4.0) * drift * 0.85;
  float breath = 1.0 + sin(uTime * uBreathRate) * uBreathe;
  p *= uTight * breath;
  float radius = length(aPos);
  vEdge = smoothstep(0.28, 1.02, radius);
  float band = 0.55 + 0.45 * sin(aSeed * 18.0 + t * 1.7 + radius * 6.0);
  vGlow = uBright * band * (1.0 - vEdge * 0.38);
  vec4 mv = vec4(p * mix(0.98, 0.94, uMini), 1.0);
  gl_Position = vec4(mv.xy, 0.0, 1.0);
  float size = mix(1.15 + (1.0 - vEdge) * 1.15 + vGlow * 0.4, 1.25 + (1.0 - vEdge) * 1.0 + vGlow * 0.36, uMini);
  gl_PointSize = max(1.0, uDpr * size);
}
`;

const FRAG = `
precision mediump float;
varying float vGlow;
varying float vEdge;
void main() {
  vec2 uv = gl_PointCoord - 0.5;
  float d = length(uv);
  float core = smoothstep(0.5, 0.08, d);
  float bloom = smoothstep(0.5, 0.28, d) * 0.16;
  vec3 heart = vec3(1.0, 0.62, 0.78);
  vec3 cyan = vec3(0.45, 0.92, 1.0);
  vec3 azure = vec3(0.16, 0.48, 0.98);
  vec3 navy = vec3(0.05, 0.12, 0.38);
  vec3 col = mix(cyan, azure, smoothstep(0.18, 0.58, vEdge));
  col = mix(col, navy, smoothstep(0.55, 1.0, vEdge));
  col = mix(heart, col, smoothstep(0.0, 0.20, vEdge));
  float alpha = (core + bloom) * (0.34 + vGlow * 0.42);
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(col * (0.78 + vGlow * 0.38), alpha);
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

function particleColor(radius: number, glow: number): string {
  const heart = [255, 158, 199];
  const cyan = [115, 235, 255];
  const azure = [41, 122, 250];
  const navy = [13, 31, 97];
  const mix = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i] - v) * t);
  let col = mix(cyan, azure, Math.min(1, Math.max(0, (radius - 0.18) / 0.4)));
  col = mix(col, navy, Math.min(1, Math.max(0, (radius - 0.55) / 0.45)));
  col = mix(heart, col, Math.min(1, radius / 0.16));
  const lift = 0.72 + glow * 0.55;
  return `rgba(${Math.round(col[0] * lift)}, ${Math.round(col[1] * lift)}, ${Math.round(col[2] * lift)}, ${0.14 + glow * 0.28})`;
}

let launcherContext: WebGLRenderingContext | null = null;

function startMini2d(canvas: HTMLCanvasElement, reduced: boolean) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => undefined;
  const device = cloudDevice();
  const count = Math.min(420, cloudParticleCount({ ...device, reducedMotion: reduced, mini: true }));
  const parts = Array.from({ length: count }, () => {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    const r = 0.18 + Math.pow(Math.random(), 0.72) * 0.82;
    return {
      x: Math.sin(phi) * Math.cos(theta) * r,
      y: Math.cos(phi) * r,
      z: Math.sin(phi) * Math.sin(theta) * r,
      seed: Math.random(),
    };
  });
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
    const t = ((now - start) / 1000) * (reduced ? 0.04 : 0.72);
    const breath = reduced ? 1 : 1 + Math.sin(((now - start) / 1000) * ((Math.PI * 2) / 3.5)) * 0.07;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = "lighter";
    for (const p of parts) {
      const swirl = t * 0.55 + p.seed * 6.2831;
      const turb = Math.sin(p.y * 4.2 + t * 1.3 + p.seed * 9) * 0.16;
      const c = Math.cos(swirl * 0.35 + turb);
      const s = Math.sin(swirl * 0.35 + turb);
      const x = (p.x * c - p.z * s) * breath + Math.sin(t * 0.42 + p.seed * 6) * 0.08;
      const y = (p.y * Math.cos(turb) - p.x * Math.sin(turb)) * breath + Math.cos(t * 0.33 + p.seed * 4) * 0.07;
      const radius = Math.hypot(p.x, p.y, p.z);
      const glow = 0.86 * (0.55 + 0.45 * Math.sin(p.seed * 18 + t * 1.7 + radius * 6)) * (1 - Math.min(1, radius) * 0.45);
      const px = canvas.width * (0.5 + x * 0.38);
      const py = canvas.height * (0.5 + y * 0.38);
      const pr = Math.max(0.6, (0.55 + (1 - radius) * 0.5) * dpr);
      ctx.fillStyle = particleColor(radius, glow);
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
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      if (mini && launcherContext === gl) launcherContext = null;
      return undefined;
    }
    gl.useProgram(prog);

    const count = cloudParticleCount({ ...device, mini });
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const u = Math.random();
      const v = Math.random();
      const theta = u * Math.PI * 2;
      const phi = Math.acos(2 * v - 1);
      const r = 0.18 + Math.pow(Math.random(), 0.72) * 0.82;
      pos[i * 3] = Math.sin(phi) * Math.cos(theta) * r;
      pos[i * 3 + 1] = Math.cos(phi) * r;
      pos[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * r;
      seed[i] = Math.random();
    }
    const posBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(prog, "aPos");
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);
    const seedBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, seedBuf);
    gl.bufferData(gl.ARRAY_BUFFER, seed, gl.STATIC_DRAW);
    const aSeed = gl.getAttribLocation(prog, "aSeed");
    gl.enableVertexAttribArray(aSeed);
    gl.vertexAttribPointer(aSeed, 1, gl.FLOAT, false, 0, 0);

    const uTime = gl.getUniformLocation(prog, "uTime");
    const uSpeed = gl.getUniformLocation(prog, "uSpeed");
    const uTight = gl.getUniformLocation(prog, "uTight");
    const uBright = gl.getUniformLocation(prog, "uBright");
    const uBreathe = gl.getUniformLocation(prog, "uBreathe");
    const uBreathRate = gl.getUniformLocation(prog, "uBreathRate");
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
      gl.uniform1f(uTime, (now - start) / 1000);
      gl.uniform1f(uSpeed, motion.speed);
      gl.uniform1f(uTight, motion.tightness);
      gl.uniform1f(uBright, motion.brightness);
      gl.uniform1f(uBreathe, motion.breathe);
      gl.uniform1f(uBreathRate, cloudBreathRate(mini, reduced));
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
      gl.deleteBuffer(posBuf);
      gl.deleteBuffer(seedBuf);
      if (mini && launcherContext === gl) launcherContext = null;
    };
  }, [mini]);

  return <canvas ref={canvasRef} className={mini ? "mandy-cloud-orb is-mini" : "mandy-cloud-orb"} data-testid={mini ? "mandy-fab-cloud" : "mandy-cloud-orb"} aria-hidden />;
}
