import * as THREE from 'three';
import type { DelayTap3D } from './types';

export type QualityTier = 'high' | 'mobile';

export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * clamp(t, 0, 1);

export const STUDIO_COLORS = {
  obsidian: 0x0b1220,
  chassisDark: 0x152033,
  chassisMid: 0x1e2c44,
  slate: 0x334155,
  glassDark: 0x0d172a,
  mint: 0x5eead4,
  cyan: 0x38bdf8,
  amber: 0xf59e0b,
  amberLight: 0xfbbf24,
  violet: 0xa78bfa,
  coral: 0xfb7185,
  rose: 0xf472b6,
  white: 0xf8fafc,
} as const;

const SOFTWARE_RENDERER_RE = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i;

export function isSoftwareRendererString(renderer: string | null | undefined): boolean {
  if (!renderer) return false;
  return SOFTWARE_RENDERER_RE.test(renderer);
}

export function computeEffectivePixelRatio(
  devicePixelRatio: number,
  quality: QualityTier,
  isSoftwareGl: boolean,
): number {
  const safeDpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  if (isSoftwareGl) return 1;
  const cap = quality === 'mobile' ? 1.25 : 2;
  return Math.min(safeDpr, cap);
}

export function smoothDamp(
  current: number,
  target: number,
  dt: number,
  speed = 14,
  epsilon = 0.0015,
): [number, boolean] {
  if (dt <= 0) return [target, false];
  const next = lerp(current, target, 1 - Math.exp(-speed * dt));
  const moving = Math.abs(next - target) > epsilon;
  return [moving ? next : target, moving];
}

export interface SpatialProjection {
  x: number;
  y: number;
  z: number;
  floorY: number;
  radialDist: number;
  azimuthRad: number;
}

export function computeSpatialProjection(
  x: number,
  y: number,
  z: number,
  radius: number,
  floorOffset = -0.92,
): SpatialProjection {
  const scale = radius * 0.82;
  const sx = clamp(x, -1, 1) * scale;
  const sy = clamp(y, -1, 1) * scale;
  const sz = clamp(z, -1, 1) * scale;
  const radialDist = Math.hypot(sx, sy, sz);
  const azimuthRad = Math.atan2(sx, -sz);
  return {
    x: sx,
    y: sy,
    z: sz,
    floorY: floorOffset * radius,
    radialDist,
    azimuthRad,
  };
}

export interface ComputedDelayTap {
  x: number;
  z: number;
  zNorm: number;
  amp: number;
  side: 'L' | 'R' | 'C';
}

export function computeDelayTapLayout(
  taps: DelayTap3D[],
  maxTaps: number,
  spreadPct: number,
): ComputedDelayTap[] {
  const sliced = taps.slice(0, maxTaps);
  if (!sliced.length) return [];
  const maxMs = Math.max(120, ...sliced.map((t) => t.ms));
  const spreadX = 0.48 + clamp(spreadPct / 100, 0, 1) * 1.18;
  return sliced.map((tap) => {
    const zNorm = clamp(tap.ms / maxMs, 0.05, 1);
    const z = 1.22 - zNorm * 4.45;
    const x = tap.side === 'L' ? -spreadX : tap.side === 'R' ? spreadX : 0;
    return {
      x,
      z,
      zNorm,
      amp: clamp(tap.amp, 0, 1.5),
      side: tap.side,
    };
  });
}

/**
 * Generates a soft circular bokeh glow sprite for THREE.Points so volumetric
 * acoustic particles render as smooth luminous orbs instead of sharp squares.
 */
export function createSoftGlowSpriteTexture(size = 128): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const half = size * 0.5;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.22, 'rgba(235, 252, 255, 0.88)');
  grad.addColorStop(0.52, 'rgba(148, 232, 245, 0.34)');
  grad.addColorStop(0.82, 'rgba(56, 189, 248, 0.08)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');

  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates subtle brushed anodized metal micro-grain roughness and bump maps
 * for studio hardware bezels, console plinths, and gimbal rings.
 */
export function createBrushedMetalTextures(size = 256): {
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} | null {
  if (typeof document === 'undefined') return null;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');
  if (!rCtx) return null;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d');
  if (!bCtx) return null;

  rCtx.fillStyle = '#525252';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  let seed = 4099;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };

  for (let y = 0; y < size; y++) {
    const streak = 72 + Math.floor(rand() * 34);
    rCtx.fillStyle = `rgb(${streak},${streak},${streak})`;
    rCtx.fillRect(0, y, size, 1);

    const bVal = 114 + Math.floor(rand() * 28);
    bCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
    bCtx.fillRect(0, y, size, 1);

    // Subtle fine micro-scratches for realistic anodized specular break-up
    if (rand() > 0.65) {
      const sx = Math.floor(rand() * size);
      const sw = 18 + Math.floor(rand() * 72);
      const hi = 138 + Math.floor(rand() * 26);
      bCtx.fillStyle = `rgba(${hi},${hi},${hi},0.35)`;
      bCtx.fillRect(sx, y, sw, 1);
    }
  }

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(2, 2);

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2, 2);

  return { roughnessMap, bumpMap };
}

/**
 * Generates a studio architectural floor grid with soft radial edge falloff
 * so 3D stages feel grounded without harsh floating wireframe boxes.
 */
export function createStudioGridTexture(size = 512, accentHex = '#38bdf8'): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, size, size);

  // Deep obsidian base tint
  const bg = ctx.createRadialGradient(size * 0.5, size * 0.5, size * 0.04, size * 0.5, size * 0.5, size * 0.5);
  bg.addColorStop(0, 'rgba(20, 34, 56, 0.72)');
  bg.addColorStop(0.55, 'rgba(11, 19, 34, 0.45)');
  bg.addColorStop(1, 'rgba(6, 10, 18, 0.0)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Fine grid cells
  const step = size / 16;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 16; i++) {
    const p = i * step;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Major crosshairs & center accent lines
  ctx.strokeStyle = accentHex;
  ctx.globalAlpha = 0.24;
  ctx.lineWidth = 1.5;
  for (const idx of [4, 8, 12]) {
    const p = idx * step;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Radial vignette alpha mask so edges dissolve cleanly into stage fog
  ctx.globalCompositeOperation = 'destination-in';
  const mask = ctx.createRadialGradient(size * 0.5, size * 0.5, size * 0.08, size * 0.5, size * 0.5, size * 0.49);
  mask.addColorStop(0, 'rgba(255,255,255,1)');
  mask.addColorStop(0.68, 'rgba(255,255,255,0.75)');
  mask.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = mask;
  ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Creates a smoked studio-chassis anodized metal PBR material with subtle
 * procedural micro-grain for clean RoomEnvironment reflections.
 */
export function createAnodizedChassisMaterial(
  color: number = STUDIO_COLORS.chassisDark,
  overrides: Partial<THREE.MeshStandardMaterialParameters> = {},
): THREE.MeshStandardMaterial {
  const maps = createBrushedMetalTextures();
  return new THREE.MeshStandardMaterial({
    color,
    metalness: 0.82,
    roughness: 0.34,
    roughnessMap: maps?.roughnessMap ?? null,
    bumpMap: maps?.bumpMap ?? null,
    bumpScale: 0.008,
    ...overrides,
  });
}

/**
 * Creates a high-clarity frosted obsidian glass material using MeshPhysicalMaterial.
 */
export function createStudioGlassMaterial(
  color: number = STUDIO_COLORS.glassDark,
  opacity = 0.24,
  overrides: Partial<THREE.MeshPhysicalMaterialParameters> = {},
): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color,
    metalness: 0.14,
    roughness: 0.16,
    clearcoat: 0.92,
    clearcoatRoughness: 0.14,
    reflectivity: 0.85,
    transparent: true,
    opacity,
    ...overrides,
  });
}
