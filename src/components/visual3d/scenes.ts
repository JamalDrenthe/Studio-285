import * as THREE from 'three';
import type { QualityTier, SceneController } from './stage3d';
import type {
  Delay3DProps,
  Denoise3DProps,
  KeyBpm3DProps,
  Limiter3DProps,
  Reverb3DProps,
  SceneProps,
  Spatial3DProps,
  TimeGrid3DProps,
  TuneX3DProps,
} from './types';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * clamp(t, 0, 1);

const MINT = 0x5eead4;
const CYAN = 0x38bdf8;
const AMBER = 0xf59e0b;
const AMBER_LIGHT = 0xfbbf24;
const VIOLET = 0xa78bfa;
const CORAL = 0xfb7185;
const SLATE = 0x334155;
const GLASS_DARK = 0x0f172a;
const WHITE = 0xf8fafc;

function smoothStep(current: number, target: number, dt: number, speed = 14): [number, boolean] {
  if (dt <= 0) return [target, false];
  const next = lerp(current, target, 1 - Math.exp(-speed * dt));
  const moving = Math.abs(next - target) > 0.0015;
  return [moving ? next : target, moving];
}

/* ============================================================================
 * 1. JD TUNE X — 3D Pitch Wheel
 * ========================================================================== */
function buildTuneXScene(
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  quality: QualityTier,
): SceneController {
  camera.fov = 34;
  camera.position.set(0, -0.35, 4.35);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();

  const root = new THREE.Group();
  root.rotation.x = 0.24;
  scene.add(root);

  const radialSegs = quality === 'high' ? 48 : 28;
  const maxDeg = 135;
  const ringR = 1.24;

  // Outer anodized bezel ring
  const outerRing = new THREE.Mesh(
    new THREE.TorusGeometry(ringR + 0.14, 0.045, 14, radialSegs),
    new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      metalness: 0.78,
      roughness: 0.24,
      emissive: 0x0a1322,
    }),
  );
  root.add(outerRing);

  // Inner frosted glass core disc
  const coreMat = new THREE.MeshPhysicalMaterial({
    color: GLASS_DARK,
    metalness: 0.25,
    roughness: 0.22,
    clearcoat: 0.85,
    clearcoatRoughness: 0.18,
    transparent: true,
    opacity: 0.9,
    emissive: new THREE.Color(0x091624),
    emissiveIntensity: 0.4,
  });
  const core = new THREE.Mesh(new THREE.CylinderGeometry(ringR - 0.22, ringR - 0.18, 0.14, radialSegs), coreMat);
  core.rotation.x = Math.PI / 2;
  core.position.z = -0.06;
  root.add(core);

  // Fine metallic tick pins around -135°..+135° (0° at top +Y)
  const degToRad = (d: number) => ((90 - d) * Math.PI) / 180;
  const tickCount = 41;
  const tickGeoMajor = new THREE.BoxGeometry(0.025, 0.13, 0.06);
  const tickGeoMinor = new THREE.BoxGeometry(0.015, 0.075, 0.04);
  const tickMatMajor = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.6, roughness: 0.3 });
  const tickMatMinor = new THREE.MeshStandardMaterial({ color: 0x2c3a4f, metalness: 0.4, roughness: 0.5 });
  const tickMatCenter = new THREE.MeshStandardMaterial({
    color: MINT,
    emissive: MINT,
    emissiveIntensity: 0.9,
    roughness: 0.2,
  });

  for (let i = 0; i < tickCount; i++) {
    const d = -maxDeg + (i / (tickCount - 1)) * maxDeg * 2;
    const a = degToRad(d);
    const major = i % 5 === 0;
    const isCenter = i === 20;
    const pin = new THREE.Mesh(
      major ? tickGeoMajor : tickGeoMinor,
      isCenter ? tickMatCenter : major ? tickMatMajor : tickMatMinor,
    );
    const rad = ringR + (major ? 0.01 : -0.01);
    pin.position.set(Math.cos(a) * rad, Math.sin(a) * rad, 0.03);
    pin.rotation.z = a - Math.PI / 2;
    root.add(pin);
  }

  // Target 0-cent diamond crystal at top
  const targetMat = new THREE.MeshStandardMaterial({
    color: MINT,
    emissive: MINT,
    emissiveIntensity: 0.85,
    metalness: 0.3,
    roughness: 0.15,
  });
  const targetCrystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.095, 0), targetMat);
  targetCrystal.position.set(0, ringR - 0.16, 0.14);
  root.add(targetCrystal);

  // 36 segmented 3D correction arc blocks
  const segCount = 36;
  const segGeo = new THREE.BoxGeometry(0.072, 0.095, 0.09);
  const segMeshes: THREE.Mesh[] = [];
  const segMats: THREE.MeshStandardMaterial[] = [];
  const segDegs: number[] = [];
  for (let i = 0; i < segCount; i++) {
    const d = -maxDeg + ((i + 0.5) / segCount) * maxDeg * 2;
    segDegs.push(d);
    const a = degToRad(d);
    const mat = new THREE.MeshStandardMaterial({
      color: SLATE,
      emissive: 0x000000,
      emissiveIntensity: 0,
      metalness: 0.35,
      roughness: 0.28,
      transparent: true,
      opacity: 0.35,
    });
    const m = new THREE.Mesh(segGeo, mat);
    m.position.set(Math.cos(a) * ringR, Math.sin(a) * ringR, 0.04);
    m.rotation.z = a - Math.PI / 2;
    root.add(m);
    segMeshes.push(m);
    segMats.push(mat);
  }

  // Pearl detected-pitch orb
  const orbMat = new THREE.MeshStandardMaterial({
    color: WHITE,
    emissive: CYAN,
    emissiveIntensity: 0.9,
    metalness: 0.2,
    roughness: 0.12,
  });
  const inputOrb = new THREE.Mesh(new THREE.SphereGeometry(0.088, 18, 18), orbMat);
  inputOrb.visible = false;
  root.add(inputOrb);

  // Filament connecting detected orb to center target crystal
  const tetherGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, ringR - 0.16, 0.14),
    new THREE.Vector3(0, ringR, 0.14),
  ]);
  const tetherMat = new THREE.LineBasicMaterial({ color: MINT, transparent: true, opacity: 0.7 });
  const tether = new THREE.Line(tetherGeo, tetherMat);
  tether.visible = false;
  root.add(tether);

  let smoothCorrDeg = 0;
  let smoothInDeg = 0;
  let smoothPeak = 0;

  return {
    update(raw: SceneProps, dt: number) {
      const p = raw as TuneX3DProps;
      const active = p.hasSignal && !p.bypassed;
      const targetCorr = active ? clamp(p.correctionCents / p.range, -1, 1) * maxDeg : 0;
      const targetIn = active ? clamp(p.inputOffsetCents / p.range, -1, 1) * maxDeg : 0;
      const targetPeak = active ? clamp(p.inputPeak * 1.6, 0, 1) : 0;

      let moving = false;
      [smoothCorrDeg, moving] = smoothStep(smoothCorrDeg, targetCorr, dt, 18);
      let m2 = false;
      [smoothInDeg, m2] = smoothStep(smoothInDeg, targetIn, dt, 18);
      let m3 = false;
      [smoothPeak, m3] = smoothStep(smoothPeak, targetPeak, dt, 14);

      const isDown = smoothCorrDeg < -0.5;
      const activeColor = isDown ? AMBER : CYAN;
      const lo = Math.min(0, smoothCorrDeg);
      const hi = Math.max(0, smoothCorrDeg);

      for (let i = 0; i < segCount; i++) {
        const d = segDegs[i];
        const lit = active && Math.abs(smoothCorrDeg) > 0.8 && d >= lo && d <= hi;
        const mat = segMats[i];
        const mesh = segMeshes[i];
        if (lit) {
          mat.color.setHex(activeColor);
          mat.emissive.setHex(activeColor);
          mat.emissiveIntensity = 0.75 + smoothPeak * 0.6;
          mat.opacity = 0.96;
          mesh.scale.set(1.06, 1.15, 1.45 + smoothPeak * 0.7);
          mesh.position.z = 0.08 + smoothPeak * 0.05;
        } else {
          mat.color.setHex(SLATE);
          mat.emissive.setHex(0x000000);
          mat.emissiveIntensity = 0;
          mat.opacity = p.bypassed ? 0.16 : 0.28;
          mesh.scale.set(1, 1, 1);
          mesh.position.z = 0.04;
        }
      }

      targetMat.emissiveIntensity = p.bypassed ? 0.12 : active ? 1.0 + smoothPeak * 0.6 : 0.45;
      coreMat.emissiveIntensity = p.bypassed ? 0.05 : 0.25 + smoothPeak * 0.65;
      coreMat.emissive.setHex(active ? (isDown ? 0x2a1806 : 0x072638) : 0x091624);

      inputOrb.visible = active;
      tether.visible = active;
      if (active) {
        const a = degToRad(smoothInDeg);
        const ox = Math.cos(a) * ringR;
        const oy = Math.sin(a) * ringR;
        const oz = 0.16 + smoothPeak * 0.06;
        inputOrb.position.set(ox, oy, oz);
        orbMat.emissive.setHex(activeColor);
        const pos = tetherGeo.attributes.position as THREE.BufferAttribute;
        pos.setXYZ(0, 0, ringR - 0.16, 0.14);
        pos.setXYZ(1, ox, oy, oz);
        pos.needsUpdate = true;
      }

      // Subtle perspective tilt following real correction balance (zero idle spin)
      root.rotation.y = (smoothCorrDeg / maxDeg) * 0.14;
      return active || moving || m2 || m3;
    },
    dispose() {},
  };
}

/* ============================================================================
 * 2. JD SPACE / PRODUCTION REVERB — 3D Acoustic Chamber & Wet Tail Particles
 * ========================================================================== */
function buildReverbScene(
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  quality: QualityTier,
): SceneController {
  camera.fov = 38;
  camera.position.set(0, 1.55, 4.6);
  camera.lookAt(0, 0.05, -0.35);
  camera.updateProjectionMatrix();

  const root = new THREE.Group();
  scene.add(root);

  // Perspective acoustic chamber wireframe + frosted glass floor
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const edgesGeo = new THREE.EdgesGeometry(boxGeo);
  const wireMat = new THREE.LineBasicMaterial({ color: MINT, transparent: true, opacity: 0.5 });
  const chamberWire = new THREE.LineSegments(edgesGeo, wireMat);
  root.add(chamberWire);

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0d2238,
    transparent: true,
    opacity: 0.24,
    roughness: 0.2,
    metalness: 0.15,
    side: THREE.DoubleSide,
  });
  const chamberShell = new THREE.Mesh(boxGeo, glassMat);
  root.add(chamberShell);

  // Dry source beacon at front of room
  const dryBeaconMat = new THREE.MeshStandardMaterial({
    color: WHITE,
    emissive: WHITE,
    emissiveIntensity: 0.6,
    roughness: 0.2,
  });
  const dryBeacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 1), dryBeaconMat);
  dryBeacon.position.set(0, -0.1, 1.25);
  root.add(dryBeacon);

  // Early reflection amber baffles (left & right pairs)
  const baffleGeo = new THREE.BoxGeometry(0.06, 0.55, 0.32);
  const baffleMat = new THREE.MeshStandardMaterial({
    color: AMBER_LIGHT,
    emissive: AMBER,
    emissiveIntensity: 0.35,
    transparent: true,
    opacity: 0.72,
    roughness: 0.25,
  });
  const baffles: THREE.Mesh[] = [];
  for (let i = 0; i < 6; i++) {
    const b = new THREE.Mesh(baffleGeo, baffleMat);
    root.add(b);
    baffles.push(b);
  }

  // Left & Right measured wet tail floor energy ribbons
  const ribbonGeo = new THREE.BoxGeometry(0.14, 0.08, 1);
  const ribbonMatL = new THREE.MeshStandardMaterial({
    color: CYAN,
    emissive: CYAN,
    emissiveIntensity: 0.5,
    transparent: true,
    opacity: 0.85,
  });
  const ribbonMatR = new THREE.MeshStandardMaterial({
    color: MINT,
    emissive: MINT,
    emissiveIntensity: 0.5,
    transparent: true,
    opacity: 0.85,
  });
  const ribbonL = new THREE.Mesh(ribbonGeo, ribbonMatL);
  const ribbonR = new THREE.Mesh(ribbonGeo, ribbonMatR);
  root.add(ribbonL, ribbonR);

  // Volumetric acoustic tail particles (deterministic seed, driven by measured wet tail)
  const count = quality === 'high' ? 240 : 110;
  const basePos = new Float32Array(count * 3);
  const currPos = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  let seed = 285;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < count; i++) {
    const zNorm = rand(); // 0 = front, 1 = back of hall
    const xNorm = (rand() - 0.5) * 2;
    const yNorm = (rand() - 0.5) * 2;
    basePos[i * 3] = xNorm;
    basePos[i * 3 + 1] = yNorm;
    basePos[i * 3 + 2] = zNorm;
    currPos[i * 3] = xNorm;
    currPos[i * 3 + 1] = yNorm;
    currPos[i * 3 + 2] = 0.5 - zNorm;
    colors[i * 3] = 0.36;
    colors[i * 3 + 1] = 0.88 - zNorm * 0.25;
    colors[i * 3 + 2] = 0.84 + zNorm * 0.14;
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(currPos, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const pMat = new THREE.PointsMaterial({
    size: quality === 'high' ? 0.068 : 0.08,
    vertexColors: true,
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const particles = new THREE.Points(pGeo, pMat);
  root.add(particles);

  let smoothWetL = 0;
  let smoothWetR = 0;
  let smoothDry = 0;

  return {
    update(raw: SceneProps, dt: number, elapsed: number) {
      const p = raw as Reverb3DProps;
      const active = p.hasSignal && !p.bypassed;
      const targetWetL = active ? clamp(p.wetRmsL * 4.5 + p.wetPeakL * 0.8, 0, 1.35) : 0;
      const targetWetR = active ? clamp(p.wetRmsR * 4.5 + p.wetPeakR * 0.8, 0, 1.35) : 0;
      const targetDry = active ? clamp(p.dryPeak * 1.3, 0, 1) : 0;

      let m1 = false,
        m2 = false,
        m3 = false;
      [smoothWetL, m1] = smoothStep(smoothWetL, targetWetL, dt, 10);
      [smoothWetR, m2] = smoothStep(smoothWetR, targetWetR, dt, 10);
      [smoothDry, m3] = smoothStep(smoothDry, targetDry, dt, 14);

      const wetAvg = (smoothWetL + smoothWetR) * 0.5;
      const roomW = 1.6 + clamp(p.width / 150, 0, 1) * 1.7 + clamp(p.size / 100, 0, 1) * 0.65;
      const roomH = 0.95 + clamp(p.size / 100, 0, 1) * 0.75;
      const roomD = 1.5 + clamp(p.decay / 12, 0.05, 1) * 2.5;
      const zFront = 1.15;
      const zCenter = zFront - roomD * 0.5;

      chamberWire.scale.set(roomW, roomH, roomD);
      chamberWire.position.set(0, 0, zCenter);
      chamberShell.scale.set(roomW, roomH, roomD);
      chamberShell.position.set(0, 0, zCenter);

      wireMat.color.setHex(p.bypassed ? AMBER : MINT);
      wireMat.opacity = p.bypassed ? 0.22 : 0.36 + wetAvg * 0.45;
      glassMat.opacity = p.bypassed ? 0.1 : 0.16 + wetAvg * 0.16;

      dryBeacon.position.set(0, -roomH * 0.22, zFront + 0.18);
      const dryScale = 0.85 + smoothDry * 0.55;
      dryBeacon.scale.setScalar(dryScale);
      dryBeaconMat.emissiveIntensity = p.bypassed ? 0.12 : 0.35 + smoothDry * 1.4;

      // Early reflections positioned from predelay and room width
      const preOffset = clamp(p.preMs / 250, 0, 1) * 0.75;
      const earlyScale = clamp(p.early / 100, 0.15, 1);
      baffleMat.opacity = p.bypassed ? 0.14 : (0.35 + earlyScale * 0.45) * (0.7 + wetAvg * 0.4);
      baffleMat.emissiveIntensity = p.bypassed ? 0.05 : 0.2 + (smoothDry + wetAvg) * 0.85;
      for (let i = 0; i < baffles.length; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const step = Math.floor(i / 2);
        const z = zFront - preOffset - 0.18 - step * (0.28 + roomD * 0.12);
        baffles[i].position.set(side * (roomW * 0.48), 0, z);
        baffles[i].scale.set(1, earlyScale * (0.75 + wetAvg * 0.45), 1);
      }

      // L / R wet tail ribbons on chamber floor
      const mixFactor = clamp(p.mix / 100, 0.12, 1);
      const lenL = Math.max(0.15, roomD * (0.18 + clamp(smoothWetL, 0, 1) * 0.78) * mixFactor);
      const lenR = Math.max(0.15, roomD * (0.18 + clamp(smoothWetR, 0, 1) * 0.78) * mixFactor);
      ribbonL.scale.set(1, 0.7 + smoothWetL * 2.4, lenL);
      ribbonL.position.set(-roomW * 0.32, -roomH * 0.45, zFront - preOffset - lenL * 0.5);
      ribbonMatL.emissiveIntensity = p.bypassed ? 0.05 : 0.25 + smoothWetL * 1.4;

      ribbonR.scale.set(1, 0.7 + smoothWetR * 2.4, lenR);
      ribbonR.position.set(roomW * 0.32, -roomH * 0.45, zFront - preOffset - lenR * 0.5);
      ribbonMatR.emissiveIntensity = p.bypassed ? 0.05 : 0.25 + smoothWetR * 1.4;

      // Volumetric wet tail particles expand along depth & react to real wet energy
      const posAttr = pGeo.attributes.position as THREE.BufferAttribute;
      const dampFactor = clamp((100 - p.damping) / 100, 0.2, 1);
      const tailFactor = clamp(p.tail / 100, 0.2, 1);
      const driftPhase = active ? elapsed * (0.8 + wetAvg * 1.8) : 0;

      for (let i = 0; i < count; i++) {
        const bx = basePos[i * 3];
        const by = basePos[i * 3 + 1];
        const bz = basePos[i * 3 + 2];
        const env = Math.exp(-2.4 * bz) * tailFactor;
        const sideWet = bx < 0 ? smoothWetL : smoothWetR;
        const lift = active ? Math.sin(driftPhase + bz * 5.0 + bx * 3.0) * 0.14 * sideWet * env : 0;
        const x = bx * roomW * 0.44 * (0.72 + env * 0.35);
        const y = by * roomH * 0.4 * (0.55 + sideWet * 0.55 * dampFactor) + lift;
        const z = zFront - preOffset - bz * (roomD - preOffset) * 0.92;
        posAttr.setXYZ(i, x, y, z);
      }
      posAttr.needsUpdate = true;
      pMat.opacity = p.bypassed ? 0.12 : clamp(0.24 + wetAvg * 0.62 * mixFactor, 0.18, 0.92);
      pMat.size = (quality === 'high' ? 0.062 : 0.075) * (0.85 + wetAvg * 0.55);

      return active || m1 || m2 || m3;
    },
    dispose() {},
  };
}

/* ============================================================================
 * 3. JD ECHO / PRODUCTION DELAY — 3D Spatial Echo Corridor
 * ========================================================================== */
function buildDelayScene(
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  quality: QualityTier,
): SceneController {
  camera.fov = 38;
  camera.position.set(0, 1.85, 4.7);
  camera.lookAt(0, 0.1, -0.75);
  camera.updateProjectionMatrix();

  const root = new THREE.Group();
  scene.add(root);

  // Subtle receding studio floor grid
  const grid = new THREE.GridHelper(6.4, 14, 0x1e3a5f, 0x132036);
  grid.position.set(0, -0.68, -0.8);
  root.add(grid);

  // Dry impulse monolith at front
  const dryMat = new THREE.MeshStandardMaterial({
    color: WHITE,
    emissive: WHITE,
    emissiveIntensity: 0.45,
    roughness: 0.2,
    metalness: 0.3,
  });
  const dryPillar = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.0, 0.16), dryMat);
  dryPillar.position.set(0, -0.18, 1.65);
  root.add(dryPillar);

  // Pool of up to 16 3D tap beacons (pillar + halo ring)
  const MAX_TAPS = 16;
  const pillarGeo = new THREE.CylinderGeometry(0.085, 0.11, 1.0, 16);
  const ringGeo = new THREE.TorusGeometry(0.16, 0.024, 10, 24);
  const beacons: {
    group: THREE.Group;
    pillar: THREE.Mesh;
    ring: THREE.Mesh;
    mat: THREE.MeshStandardMaterial;
  }[] = [];

  for (let i = 0; i < MAX_TAPS; i++) {
    const mat = new THREE.MeshStandardMaterial({
      color: CYAN,
      emissive: CYAN,
      emissiveIntensity: 0.5,
      metalness: 0.35,
      roughness: 0.22,
      transparent: true,
      opacity: 0.9,
    });
    const group = new THREE.Group();
    const pillar = new THREE.Mesh(pillarGeo, mat);
    const ring = new THREE.Mesh(ringGeo, mat);
    ring.rotation.x = Math.PI / 2;
    group.add(pillar, ring);
    group.visible = false;
    root.add(group);
    beacons.push({ group, pillar, ring, mat });
  }

  // Connecting trajectory line through active taps
  const linePositions = new Float32Array((MAX_TAPS + 1) * 3);
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.BufferAttribute(linePositions, 3));
  const lineMat = new THREE.LineBasicMaterial({ color: MINT, transparent: true, opacity: 0.55 });
  const rail = new THREE.Line(lineGeo, lineMat);
  root.add(rail);

  // Distinct presentations of the same measured delay return, not alternate DSP.
  const waveGroup = new THREE.Group();
  const waves = Array.from({ length: 5 }, (_, i) => {
    const geometry = new THREE.BufferGeometry();
    const points = new THREE.Float32BufferAttribute(new Float32Array(49 * 3), 3);
    geometry.setAttribute('position', points);
    const material = new THREE.LineBasicMaterial({ color: i % 2 ? AMBER_LIGHT : CYAN, transparent: true });
    const ribbon = new THREE.Line(geometry, material);
    ribbon.frustumCulled = false;
    waveGroup.add(ribbon);
    return { points, material };
  });
  root.add(waveGroup);

  const fluidGeo = new THREE.BufferGeometry();
  const fluidCount = quality === 'high' ? 380 : 180;
  const fluidPoints = new THREE.Float32BufferAttribute(new Float32Array(fluidCount * 3), 3);
  const fluidColors = new THREE.Float32BufferAttribute(new Float32Array(fluidCount * 3), 3);
  for (let i=0;i<fluidCount;i++){
    const color=new THREE.Color(i % 2 ? AMBER_LIGHT : CYAN);
    fluidColors.setXYZ(i,color.r,color.g,color.b);
  }
  fluidGeo.setAttribute('position',fluidPoints);
  fluidGeo.setAttribute('color',fluidColors);
  const fluidMat = new THREE.PointsMaterial({ size:.052, transparent:true, vertexColors:true, depthWrite:false, blending:THREE.AdditiveBlending });
  const fluid = new THREE.Points(fluidGeo, fluidMat);
  fluid.frustumCulled=false;
  root.add(fluid);

  const spinGroup = new THREE.Group();
  const spinRings = Array.from({length:6}, (_, i) => {
    const geo=new THREE.BufferGeometry();
    const points=new THREE.Float32BufferAttribute(new Float32Array(72 * 3),3);
    geo.setAttribute('position',points);
    const mat=new THREE.LineBasicMaterial({ color:i%2 ? 0x94a3b8 : WHITE, transparent:true });
    const ring=new THREE.LineLoop(geo,mat);
    ring.frustumCulled=false;
    spinGroup.add(ring);
    return {points,mat};
  });
  root.add(spinGroup);

  let wetPhase=0;

  let smoothDry = 0;
  let smoothWetL = 0;
  let smoothWetR = 0;

  return {
    update(raw: SceneProps, dt: number, elapsed: number) {
      const p = raw as Delay3DProps;
      const active = p.hasSignal && !p.bypassed;
      let m1 = false,
        m2 = false,
        m3 = false;
      [smoothDry, m1] = smoothStep(smoothDry, active ? clamp(p.dryPeak * 1.4, 0, 1.2) : 0, dt, 16);
      [smoothWetL, m2] = smoothStep(smoothWetL, active ? clamp(p.wetPeakL * 1.8, 0, 1.4) : 0, dt, 12);
      [smoothWetR, m3] = smoothStep(smoothWetR, active ? clamp(p.wetPeakR * 1.8, 0, 1.4) : 0, dt, 12);

      const style=p.style ?? 'corridor';
      const corridor=style==='corridor';
      const returnLevel=Math.max(smoothWetL,smoothWetR);
      const wetActive=active && Math.max(p.wetPeakL,p.wetPeakR)>.0005;
      if (wetActive && !corridor) wetPhase=(wetPhase+dt*(.65+returnLevel*2.7))% (Math.PI*200);
      const phase=wetPhase;
      const shape=clamp(p.feedback/100,0,.96);
      waveGroup.visible=style==='waves';
      fluid.visible=style==='fluid';
      spinGroup.visible=style==='spin';
      rail.visible=corridor;
      if (waveGroup.visible) waves.forEach(({points,material},i)=>{
        const wet=i%2?smoothWetR:smoothWetL;
        const ms=i%2?p.rightMs:p.leftMs;
        const rate=1.6+clamp(1200/Math.max(30,ms),.4,4);
        for(let j=0;j<points.count;j++){
          const u=j/(points.count-1);
          const x=(u-.5)*4.3;
          const a=Math.sin(u*Math.PI)*(.065+wet*.63)/(1+i*.17);
          points.setXYZ(j,x,(-.17+i*.135)+Math.sin(u*Math.PI*rate + i*.79-phase)*a,1.3-i*.56 + Math.cos(u*6+i)*.3);
        }
        points.needsUpdate=true;
        material.opacity=p.bypassed?.15:clamp(.24+wet*.78,.24,.98);
      });
      if(fluid.visible){
        for(let i=0;i<fluidCount;i++){
          const f=i/fluidCount, a=i*2.39996323;
          const wet=i%2?smoothWetR:smoothWetL;
          const level=.28+wet*.82;
          const turn=phase*(.38+f*.42)+a;
          const radius=Math.sqrt(f)*(1.26+wet*.46);
          fluidPoints.setXYZ(i,Math.cos(turn)*radius + Math.sin(f*13+phase)*level*.38,
            -.43+Math.sin(a*.41+phase*.57)*level*.63 + f*.53,
            -.35+Math.sin(turn)*radius*(.54+shape*.37)+Math.cos(f*9+phase)*wet*.33);
        }
        fluidPoints.needsUpdate=true;
        fluidMat.opacity=p.bypassed?.12:clamp(.34+returnLevel*.63,.34,.95);
      }
      if(spinGroup.visible) spinRings.forEach(({points,mat},i)=>{
        const tilt=i*Math.PI/6;
        const wet=i%2?smoothWetR:smoothWetL;
        for(let j=0;j<points.count;j++){
          const angle=(j/points.count)*Math.PI*2;
          const lobes=4+i%3;
          const radius=(.57+i*.145)*(1+Math.cos(angle*lobes-phase*.8)*(.10+wet*.16));
          const x=Math.cos(angle+phase*.29+tilt)*radius;
          const y=Math.sin(angle+phase*.29+tilt)*radius;
          points.setXYZ(j,x*1.1,y*Math.cos(tilt)*.59+.19,-.25+y*Math.sin(tilt)-i*.065);
        }
        points.needsUpdate=true;
        mat.opacity=p.bypassed?.12:clamp(.25+wet*.67,.25,.94);
      });

      const dryH = 0.55 + smoothDry * 0.95;
      dryPillar.scale.set(1, dryH, 1);
      dryPillar.position.y = -0.68 + dryH * 0.5;
      dryMat.emissiveIntensity = p.bypassed ? 0.08 : 0.35 + smoothDry * 1.3;

      const taps = p.taps.slice(0, MAX_TAPS);
      const maxMs = Math.max(120, ...taps.map((t) => t.ms));
      const spreadX = 0.45 + clamp(p.spread / 100, 0, 1) * 1.15;

      const posAttr = lineGeo.attributes.position as THREE.BufferAttribute;
      posAttr.setXYZ(0, 0, -0.45, 1.65);

      for (let i = 0; i < MAX_TAPS; i++) {
        const b = beacons[i];
        if (!corridor || i >= taps.length) {
          b.group.visible = false;
          continue;
        }
        const tap = taps[i];
        b.group.visible = true;
        const zNorm = clamp(tap.ms / maxMs, 0.05, 1);
        const z = 1.25 - zNorm * 4.5;
        const baseX = tap.side === 'L' ? -spreadX : tap.side === 'R' ? spreadX : 0;
        const modWobble = active && p.mod > 0 ? Math.sin(elapsed * 2.4 + i * 0.9) * (p.mod / 20) * 0.14 : 0;
        const x = baseX + modWobble;
        const sideEnergy =
          tap.side === 'L' ? smoothWetL : tap.side === 'R' ? smoothWetR : (smoothWetL + smoothWetR) * 0.5;
        const h = clamp(tap.amp * (0.65 + sideEnergy * 1.15), 0.14, 1.65);

        b.group.position.set(x, -0.68, z);
        b.pillar.scale.set(1, h, 1);
        b.pillar.position.y = h * 0.5;
        b.ring.position.y = h + 0.05;
        b.ring.scale.setScalar(0.85 + sideEnergy * 0.45);

        const col = tap.side === 'R' ? AMBER_LIGHT : tap.side === 'L' ? CYAN : MINT;
        b.mat.color.setHex(col);
        b.mat.emissive.setHex(col);
        b.mat.opacity = p.bypassed ? 0.2 : clamp(0.45 + tap.amp * 0.55, 0.3, 0.95);
        b.mat.emissiveIntensity = p.bypassed ? 0.06 : 0.3 + sideEnergy * 1.15;

        posAttr.setXYZ(i + 1, x, -0.68 + h * 0.65, z);
      }
      lineGeo.setDrawRange(0, taps.length + 1);
      posAttr.needsUpdate = true;
      lineMat.opacity = p.bypassed ? 0.14 : 0.45 + (smoothWetL + smoothWetR) * 0.25;

      return (corridor ? active : wetActive) || m1 || m2 || m3;
    },
    dispose() {},
  };
}

/* ============================================================================
 * 4. JD PEAKGUARD / MASTER LIMITER — 3D Gain Reduction Metering Stage
 * ========================================================================== */
function buildLimiterScene(
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  _quality: QualityTier,
): SceneController {
  camera.fov = 35;
  camera.position.set(0, 0.55, 4.75);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();

  const root = new THREE.Group();
  root.rotation.y = -0.14;
  scene.add(root);

  const colHeight = 2.15;
  const colYBottom = -1.05;
  const colYTop = colYBottom + colHeight;

  // Base pedestal
  const base = new THREE.Mesh(
    new THREE.BoxGeometry(3.5, 0.09, 1.35),
    new THREE.MeshStandardMaterial({ color: 0x162033, metalness: 0.72, roughness: 0.3 }),
  );
  base.position.set(0, colYBottom - 0.06, 0);
  root.add(base);

  // Translucent glass meter housings for Input, Output, GR
  const housingGeo = new THREE.BoxGeometry(0.56, colHeight, 0.56);
  const housingMat = new THREE.MeshPhysicalMaterial({
    color: 0x1e293b,
    transparent: true,
    opacity: 0.22,
    roughness: 0.15,
    metalness: 0.2,
    clearcoat: 0.9,
  });
  const xs = [-1.08, 0, 1.08];
  for (const x of xs) {
    const h = new THREE.Mesh(housingGeo, housingMat);
    h.position.set(x, colYBottom + colHeight * 0.5, 0.15);
    root.add(h);
    const frame = new THREE.LineSegments(
      new THREE.EdgesGeometry(housingGeo),
      new THREE.LineBasicMaterial({ color: 0x475569, transparent: true, opacity: 0.45 }),
    );
    frame.position.copy(h.position);
    root.add(frame);
  }

  // Meter fill bars
  const barGeo = new THREE.BoxGeometry(0.42, 1.0, 0.42);
  const inMat = new THREE.MeshStandardMaterial({ color: VIOLET, emissive: VIOLET, emissiveIntensity: 0.55, roughness: 0.25 });
  const outMat = new THREE.MeshStandardMaterial({ color: MINT, emissive: MINT, emissiveIntensity: 0.55, roughness: 0.25 });
  const grMat = new THREE.MeshStandardMaterial({ color: AMBER, emissive: CORAL, emissiveIntensity: 0.65, roughness: 0.22 });

  const inBar = new THREE.Mesh(barGeo, inMat);
  const outBar = new THREE.Mesh(barGeo, outMat);
  const grBar = new THREE.Mesh(barGeo, grMat);
  inBar.position.set(xs[0], colYBottom, 0.15);
  outBar.position.set(xs[1], colYBottom, 0.15);
  grBar.position.set(xs[2], colYTop, 0.15);
  root.add(inBar, outBar, grBar);

  // Horizontal 3D Threshold & Ceiling glass reference planes
  const planeGeo = new THREE.BoxGeometry(3.3, 0.025, 0.85);
  const threshPlane = new THREE.Mesh(
    planeGeo,
    new THREE.MeshStandardMaterial({
      color: AMBER_LIGHT,
      emissive: AMBER,
      emissiveIntensity: 0.55,
      transparent: true,
      opacity: 0.65,
    }),
  );
  const ceilPlane = new THREE.Mesh(
    planeGeo,
    new THREE.MeshStandardMaterial({
      color: WHITE,
      emissive: WHITE,
      emissiveIntensity: 0.45,
      transparent: true,
      opacity: 0.72,
    }),
  );
  threshPlane.position.set(0, 0, 0.15);
  ceilPlane.position.set(0, colYTop - 0.1, 0.15);
  root.add(threshPlane, ceilPlane);

  // Background 3D GR History Ribbon (36 points)
  const HIST = 36;
  const histGeo = new THREE.BufferGeometry();
  const histPositions = new Float32Array(HIST * 3);
  for (let i = 0; i < HIST; i++) {
    histPositions[i * 3] = -1.6 + (i / (HIST - 1)) * 3.2;
    histPositions[i * 3 + 1] = colYTop;
    histPositions[i * 3 + 2] = -0.45;
  }
  histGeo.setAttribute('position', new THREE.BufferAttribute(histPositions, 3));
  const histLine = new THREE.Line(
    histGeo,
    new THREE.LineBasicMaterial({ color: CORAL, transparent: true, opacity: 0.85 }),
  );
  root.add(histLine);

  const dbToNorm = (dbVal: number) => clamp((dbVal + 36) / 36, 0, 1);

  let smoothIn = 0;
  let smoothOut = 0;
  let smoothGr = 0;

  return {
    update(raw: SceneProps, dt: number) {
      const p = raw as Limiter3DProps;
      const active = p.hasSignal && !p.bypassed;
      const tgtIn = active && Number.isFinite(p.peakInDb) ? dbToNorm(p.peakInDb) : 0;
      const tgtOut = active && Number.isFinite(p.peakOutDb) ? dbToNorm(p.peakOutDb) : 0;
      const tgtGr = active ? clamp(p.grDb / 24, 0, 1) : 0;

      let m1 = false,
        m2 = false,
        m3 = false;
      [smoothIn, m1] = smoothStep(smoothIn, tgtIn, dt, 18);
      [smoothOut, m2] = smoothStep(smoothOut, tgtOut, dt, 18);
      [smoothGr, m3] = smoothStep(smoothGr, tgtGr, dt, 16);

      inBar.visible = Number.isFinite(p.peakInDb);
      const hIn = Math.max(0.03, smoothIn * colHeight);
      inBar.scale.set(1, hIn, 1);
      inBar.position.y = colYBottom + hIn * 0.5;
      inMat.emissiveIntensity = p.bypassed ? 0.06 : 0.25 + smoothIn * 0.95;

      const hOut = Math.max(0.03, smoothOut * colHeight);
      outBar.scale.set(1, hOut, 1);
      outBar.position.y = colYBottom + hOut * 0.5;
      outMat.emissiveIntensity = p.bypassed ? 0.06 : 0.25 + smoothOut * 0.95;

      // GR hangs downward from top 0 dB line
      const hGr = Math.max(0.03, smoothGr * colHeight);
      grBar.scale.set(1, hGr, 1);
      grBar.position.y = colYTop - hGr * 0.5;
      grMat.emissiveIntensity = p.bypassed ? 0.05 : 0.2 + smoothGr * 1.3;

      threshPlane.position.y = colYBottom + dbToNorm(p.thresholdDb) * colHeight;
      ceilPlane.visible = Number.isFinite(p.ceilingDb);
      ceilPlane.position.y = colYBottom + dbToNorm(p.ceilingDb) * colHeight;

      const pos = histGeo.attributes.position as THREE.BufferAttribute;
      const arr = p.grHistory;
      for (let i = 0; i < HIST; i++) {
        const idx = arr.length ? Math.floor((i / Math.max(1, HIST - 1)) * (arr.length - 1)) : -1;
        const grNorm = idx >= 0 && !p.bypassed ? clamp(arr[idx] / 24, 0, 1) : 0;
        pos.setY(i, colYTop - grNorm * colHeight);
      }
      pos.needsUpdate = true;

      return active || m1 || m2 || m3;
    },
    dispose() {},
  };
}

/* ============================================================================
 * 5. JD KEY & BPM — 3D Harmonic Ring & Transport Phase Tuner
 * ========================================================================== */
function buildKeyBpmScene(
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  quality: QualityTier,
): SceneController {
  camera.fov = 36;
  camera.position.set(0, 1.5, 4.1);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();

  const root = new THREE.Group();
  scene.add(root);

  const ringSegs = quality === 'high' ? 48 : 28;
  // Inner transport phase ring
  const phaseRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.88, 0.04, 12, ringSegs),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.7, roughness: 0.25 }),
  );
  phaseRing.rotation.x = Math.PI / 2;
  root.add(phaseRing);

  // Luminous phase cursor rotating strictly with real transport phase
  const cursorMat = new THREE.MeshStandardMaterial({
    color: MINT,
    emissive: MINT,
    emissiveIntensity: 0.9,
    roughness: 0.15,
  });
  const cursor = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), cursorMat);
  cursor.position.set(0, 0.08, -0.88);
  root.add(cursor);

  // Beat marker pillars (up to 8 beats per bar)
  const beatNodes: { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial }[] = [];
  for (let i = 0; i < 8; i++) {
    const mat = new THREE.MeshStandardMaterial({
      color: SLATE,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.25,
    });
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.24, 12), mat);
    root.add(mesh);
    beatNodes.push({ mesh, mat });
  }

  // Outer 12-note chromatic crystal ring
  const keyNodes: { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial }[] = [];
  const keyGeo = new THREE.BoxGeometry(0.17, 0.22, 0.17);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    const mat = new THREE.MeshStandardMaterial({
      color: 0x26354a,
      emissive: 0x000000,
      emissiveIntensity: 0,
      metalness: 0.4,
      roughness: 0.25,
    });
    const mesh = new THREE.Mesh(keyGeo, mat);
    mesh.position.set(Math.cos(a) * 1.52, 0, Math.sin(a) * 1.52);
    mesh.rotation.y = -a;
    root.add(mesh);
    keyNodes.push({ mesh, mat });
  }

  const majorDegrees = new Set([0, 2, 4, 5, 7, 9, 11]);
  const minorDegrees = new Set([0, 2, 3, 5, 7, 8, 10]);

  return {
    update(raw: SceneProps) {
      const p = raw as KeyBpm3DProps;
      const bpb = clamp(Math.round(p.beatsPerBar || 4), 1, 8);
      const totalPhase = ((p.beat % bpb) + clamp(p.phase, 0, 1)) / bpb;
      const angle = totalPhase * Math.PI * 2 - Math.PI / 2;
      cursor.position.set(Math.cos(angle) * 0.88, p.active ? 0.16 : 0.06, Math.sin(angle) * 0.88);
      const isDownbeat = p.active && p.beat === 0;
      cursorMat.color.setHex(isDownbeat ? AMBER_LIGHT : MINT);
      cursorMat.emissive.setHex(isDownbeat ? AMBER : MINT);
      cursorMat.emissiveIntensity = p.active ? 1.3 : 0.35;

      for (let i = 0; i < beatNodes.length; i++) {
        const bn = beatNodes[i];
        bn.mesh.visible = i < bpb;
        if (i >= bpb) continue;
        const ba = (i / bpb) * Math.PI * 2 - Math.PI / 2;
        const lit = p.active && p.beat === i;
        bn.mesh.position.set(Math.cos(ba) * 0.88, lit ? 0.14 : 0.0, Math.sin(ba) * 0.88);
        bn.mesh.scale.set(1, lit ? 1.55 : 0.75, 1);
        const col = i === 0 ? AMBER_LIGHT : MINT;
        bn.mat.color.setHex(lit ? col : SLATE);
        bn.mat.emissive.setHex(lit ? col : 0x000000);
        bn.mat.emissiveIntensity = lit ? 1.1 : 0;
      }

      const scaleSet = p.mode === 'minor' ? minorDegrees : p.mode === 'major' ? majorDegrees : null;
      for (let i = 0; i < 12; i++) {
        const kn = keyNodes[i];
        const deg = (i - p.root + 12) % 12;
        const isRoot = deg === 0;
        const inScale = !scaleSet || scaleSet.has(deg);
        kn.mesh.position.y = isRoot ? 0.24 : inScale ? 0.06 : -0.08;
        kn.mesh.scale.set(1, isRoot ? 1.75 : inScale ? 1.05 : 0.65, 1);
        if (isRoot) {
          kn.mat.color.setHex(MINT);
          kn.mat.emissive.setHex(MINT);
          kn.mat.emissiveIntensity = p.hasDetection ? 1.05 : 0.65;
        } else if (inScale) {
          kn.mat.color.setHex(CYAN);
          kn.mat.emissive.setHex(VIOLET);
          kn.mat.emissiveIntensity = 0.22;
        } else {
          kn.mat.color.setHex(0x1f2b3d);
          kn.mat.emissive.setHex(0x000000);
          kn.mat.emissiveIntensity = 0;
        }
      }

      return p.active;
    },
    dispose() {},
  };
}

/* ============================================================================
 * 6. JD DENOISE — 3D Spectral Noise Floor Terrain
 * ========================================================================== */
function buildDenoiseScene(
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  quality: QualityTier,
): SceneController {
  camera.fov = 38;
  camera.position.set(0, 1.45, 4.35);
  camera.lookAt(0, -0.05, 0);
  camera.updateProjectionMatrix();

  const root = new THREE.Group();
  scene.add(root);

  const BINS = quality === 'high' ? 48 : 28;
  const width = 4.6;
  const baseFloor = -0.85;
  const maxH = 1.7;

  // Base floor plate
  const plate = new THREE.Mesh(
    new THREE.BoxGeometry(width + 0.5, 0.05, 1.45),
    new THREE.MeshStandardMaterial({ color: 0x101a2a, metalness: 0.6, roughness: 0.35 }),
  );
  plate.position.set(0, baseFloor - 0.03, 0);
  root.add(plate);

  // 3D spectrum bars for measured 513-band noise floor
  const barW = (width / BINS) * 0.72;
  const barGeo = new THREE.BoxGeometry(barW, 1.0, 0.38);
  const bars: { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial }[] = [];
  for (let i = 0; i < BINS; i++) {
    const mat = new THREE.MeshStandardMaterial({
      color: MINT,
      emissive: MINT,
      emissiveIntensity: 0.35,
      roughness: 0.28,
      metalness: 0.25,
      transparent: true,
      opacity: 0.88,
    });
    const mesh = new THREE.Mesh(barGeo, mat);
    const x = -width * 0.5 + ((i + 0.5) / BINS) * width;
    mesh.position.set(x, baseFloor + 0.04, -0.1);
    root.add(mesh);
    bars.push({ mesh, mat });
  }

  // Translucent amber threshold/reduction plane
  const threshPlane = new THREE.Mesh(
    new THREE.BoxGeometry(width + 0.2, 0.03, 0.95),
    new THREE.MeshStandardMaterial({
      color: AMBER_LIGHT,
      emissive: AMBER,
      emissiveIntensity: 0.55,
      transparent: true,
      opacity: 0.58,
    }),
  );
  root.add(threshPlane);

  // Live Dry vs Cleaned Output pillars on right flank
  const meterGeo = new THREE.BoxGeometry(0.14, 1.0, 0.24);
  const dryMat = new THREE.MeshStandardMaterial({ color: VIOLET, emissive: VIOLET, emissiveIntensity: 0.5 });
  const outMat = new THREE.MeshStandardMaterial({ color: CYAN, emissive: CYAN, emissiveIntensity: 0.5 });
  const dryBar = new THREE.Mesh(meterGeo, dryMat);
  const outBar = new THREE.Mesh(meterGeo, outMat);
  dryBar.position.set(width * 0.5 + 0.34, baseFloor, 0.22);
  outBar.position.set(width * 0.5 + 0.54, baseFloor, 0.22);
  root.add(dryBar, outBar);

  const dbToNorm = (dbVal: number) => clamp((dbVal + 90) / 90, 0.02, 1);
  let smoothDry = 0;
  let smoothOut = 0;

  return {
    update(raw: SceneProps, dt: number) {
      const p = raw as Denoise3DProps;
      const active = p.hasSignal && !p.bypassed;
      let m1 = false,
        m2 = false;
      [smoothDry, m1] = smoothStep(smoothDry, active ? clamp(p.dryPeak * 1.5, 0, 1) : 0, dt, 16);
      [smoothOut, m2] = smoothStep(smoothOut, active ? clamp(p.outPeak * 1.5, 0, 1) : 0, dt, 16);

      const threshNorm = dbToNorm(p.thresholdDb);
      const threshY = baseFloor + threshNorm * maxH;
      threshPlane.position.set(0, threshY, 0);

      for (let i = 0; i < BINS; i++) {
        const b = bars[i];
        let norm = 0.04;
        if (p.hasProfile && p.profileBins.length) {
          const idx = Math.floor((i / BINS) * p.profileBins.length);
          norm = dbToNorm(p.profileBins[idx]);
        }
        const h = Math.max(0.05, norm * maxH);
        b.mesh.scale.set(1, h, 1);
        b.mesh.position.y = baseFloor + h * 0.5;
        const underThresh = norm <= threshNorm;
        b.mat.color.setHex(p.bypassed ? SLATE : underThresh ? AMBER_LIGHT : MINT);
        b.mat.emissive.setHex(p.bypassed ? 0x000000 : underThresh ? AMBER : MINT);
        b.mat.emissiveIntensity = p.bypassed ? 0 : p.hasProfile ? 0.35 + (active ? 0.35 : 0) : 0.1;
        b.mat.opacity = p.hasProfile ? (p.bypassed ? 0.25 : 0.88) : 0.22;
      }

      const hDry = Math.max(0.04, smoothDry * maxH);
      dryBar.scale.set(1, hDry, 1);
      dryBar.position.y = baseFloor + hDry * 0.5;
      dryMat.emissiveIntensity = active ? 0.35 + smoothDry * 0.9 : 0.08;

      const hOut = Math.max(0.04, smoothOut * maxH);
      outBar.scale.set(1, hOut, 1);
      outBar.position.y = baseFloor + hOut * 0.5;
      outMat.emissiveIntensity = active ? 0.35 + smoothOut * 0.9 : 0.08;

      return active || p.learning || m1 || m2;
    },
    dispose() {},
  };
}

/* ============================================================================
 * 7. JD TIMEGRID — 3D Moving Buffer & Warped Playhead Ribbon
 * ========================================================================== */
function buildTimeGridScene(
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  quality: QualityTier,
): SceneController {
  camera.fov = 36;
  camera.position.set(0, 1.35, 4.35);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();

  const root = new THREE.Group();
  scene.add(root);

  const SEGS = quality === 'high' ? 48 : 30;
  const spanW = 4.6;
  const baseFloor = -0.7;

  // Tape buffer ribbon columns
  const colW = (spanW / SEGS) * 0.78;
  const colGeo = new THREE.BoxGeometry(colW, 1.0, 0.42);
  const cols: { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial }[] = [];
  for (let i = 0; i < SEGS; i++) {
    const mat = new THREE.MeshStandardMaterial({
      color: MINT,
      emissive: MINT,
      emissiveIntensity: 0.28,
      roughness: 0.25,
      metalness: 0.3,
      transparent: true,
      opacity: 0.85,
    });
    const mesh = new THREE.Mesh(colGeo, mat);
    const x = -spanW * 0.5 + ((i + 0.5) / SEGS) * spanW;
    mesh.position.set(x, baseFloor, 0);
    root.add(mesh);
    cols.push({ mesh, mat });
  }

  // Crisp white 3D Write Head (real playhead)
  const writeHead = new THREE.Mesh(
    new THREE.BoxGeometry(0.06, 1.75, 0.72),
    new THREE.MeshStandardMaterial({ color: WHITE, emissive: WHITE, emissiveIntensity: 0.9 }),
  );
  root.add(writeHead);

  // Amber 3D Warped Read Head (buffer read offset)
  const readHead = new THREE.Mesh(
    new THREE.BoxGeometry(0.075, 1.65, 0.78),
    new THREE.MeshStandardMaterial({ color: AMBER_LIGHT, emissive: AMBER, emissiveIntensity: 0.95 }),
  );
  root.add(readHead);

  // Arc linking Write Head to Read Head
  const arcPts = 20;
  const arcPositions = new Float32Array(arcPts * 3);
  const arcGeo = new THREE.BufferGeometry();
  arcGeo.setAttribute('position', new THREE.BufferAttribute(arcPositions, 3));
  const arcLine = new THREE.Line(
    arcGeo,
    new THREE.LineBasicMaterial({ color: CYAN, transparent: true, opacity: 0.85 }),
  );
  root.add(arcLine);

  const colorHelper = new THREE.Color();

  return {
    update(raw: SceneProps) {
      const p = raw as TimeGrid3DProps;
      colorHelper.set(p.patternColor || '#5eead4');

      const writePhase = clamp(p.phase, 0, 1);
      const writeX = -spanW * 0.5 + writePhase * spanW;
      const curveIdx = Math.min(
        Math.max(0, p.timeCurveBins.length - 1),
        Math.floor(writePhase * p.timeCurveBins.length),
      );
      const warpOffset = p.timeCurveBins.length ? p.timeCurveBins[curveIdx] : 0;
      const readPhase = clamp(writePhase - warpOffset, 0, 1);
      const readX = -spanW * 0.5 + readPhase * spanW;

      for (let i = 0; i < SEGS; i++) {
        const c = cols[i];
        const normX = i / Math.max(1, SEGS - 1);
        const wIdx = Math.floor(normX * p.waveBins.length);
        const vIdx = Math.floor(normX * p.volCurveBins.length);
        const tIdx = Math.floor(normX * p.timeCurveBins.length);
        const waveAmp = p.waveBins.length ? p.waveBins[wIdx] : 0.25;
        const volAmp = p.volCurveBins.length ? p.volCurveBins[vIdx] : 1;
        const warp = p.timeCurveBins.length ? p.timeCurveBins[tIdx] : 0;

        const h = Math.max(0.08, (0.18 + waveAmp * 1.15) * (0.25 + volAmp * 0.75));
        const nearHead = p.active && Math.abs(normX - readPhase) < 0.06;
        c.mesh.scale.set(1, h, 1);
        c.mesh.position.y = baseFloor + h * 0.5;
        c.mesh.position.z = -warp * 0.65;
        c.mat.color.copy(nearHead ? new THREE.Color(AMBER_LIGHT) : colorHelper);
        c.mat.emissive.copy(nearHead ? new THREE.Color(AMBER) : colorHelper);
        c.mat.emissiveIntensity = p.bypassed ? 0.05 : nearHead ? 1.1 : 0.22 + (p.active ? 0.2 : 0);
        c.mat.opacity = p.bypassed ? 0.2 : 0.85;
      }

      writeHead.position.set(writeX, baseFloor + 0.82, 0.08);
      readHead.position.set(readX, baseFloor + 0.82, -warpOffset * 0.65);
      writeHead.visible = !p.bypassed;
      readHead.visible = !p.bypassed;

      const pos = arcGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < arcPts; i++) {
        const u = i / (arcPts - 1);
        const ax = lerp(writeX, readX, u);
        const az = lerp(0.08, -warpOffset * 0.65, u);
        const ay = baseFloor + 1.55 + Math.sin(u * Math.PI) * 0.35;
        pos.setXYZ(i, ax, ay, az);
      }
      pos.needsUpdate = true;
      arcLine.visible = !p.bypassed && Math.abs(writeX - readX) > 0.06;

      return p.active;
    },
    dispose() {},
  };
}

/* ============================================================================
 * 8. PRODUCTION 3D SPATIAL PANNER SPHERE
 * ========================================================================== */
function buildSpatialScene(
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  quality: QualityTier,
): SceneController {
  camera.fov = 38;
  camera.position.set(0, 0.72, 3.65);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();

  const root = new THREE.Group();
  scene.add(root);

  const segs = quality === 'high' ? 40 : 24;
  const R = 1.12;
  const ringMatCyan = new THREE.MeshBasicMaterial({ color: CYAN, transparent: true, opacity: 0.35 });
  const ringMatViolet = new THREE.MeshBasicMaterial({ color: VIOLET, transparent: true, opacity: 0.32 });

  // Latitude rings
  for (const lat of [-0.52, 0, 0.52]) {
    const rad = Math.sqrt(Math.max(0.08, 1 - lat * lat)) * R;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(rad, 0.012, 8, segs), ringMatCyan);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = lat * R;
    root.add(ring);
  }
  // Longitude rings (stationary studio reference frame — ZERO idle spinning!)
  for (let i = 0; i < 4; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(R, 0.011, 8, segs), i % 2 === 0 ? ringMatViolet : ringMatCyan);
    ring.rotation.y = (i * Math.PI) / 4;
    root.add(ring);
  }

  // Listener anchor at center
  const listener = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.09, 0),
    new THREE.MeshStandardMaterial({ color: WHITE, emissive: MINT, emissiveIntensity: 0.35 }),
  );
  root.add(listener);

  // Source orb positioned strictly at real channel spatial XYZ
  const orbMat = new THREE.MeshStandardMaterial({
    color: WHITE,
    emissive: CYAN,
    emissiveIntensity: 0.9,
    roughness: 0.12,
    metalness: 0.2,
  });
  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.12, 20, 20), orbMat);
  root.add(orb);

  // Acoustic halo scaled ONLY by real per-channel audio level
  const haloMat = new THREE.MeshBasicMaterial({ color: MINT, transparent: true, opacity: 0.55 });
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.018, 8, 24), haloMat);
  root.add(halo);

  // Vector beam from listener to source
  const beamGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -0.5)]);
  const beam = new THREE.Line(beamGeo, new THREE.LineBasicMaterial({ color: 0xf472b6, transparent: true, opacity: 0.85 }));
  root.add(beam);

  let smoothLvl = 0;

  return {
    update(raw: SceneProps, dt: number) {
      const p = raw as Spatial3DProps;
      let moving = false;
      [smoothLvl, moving] = smoothStep(smoothLvl, p.enabled ? clamp(p.level * 1.8, 0, 1.2) : 0, dt, 16);

      const sx = clamp(p.x, -1, 1) * (R * 0.82);
      const sy = clamp(p.y, -1, 1) * (R * 0.82);
      const sz = clamp(p.z, -1, 1) * (R * 0.82);

      orb.position.set(sx, sy, sz);
      orbMat.emissive.setHex(p.enabled ? CYAN : SLATE);
      orbMat.emissiveIntensity = p.enabled ? 0.6 + smoothLvl * 1.2 : 0.1;

      halo.position.set(sx, sy, sz);
      halo.lookAt(camera.position);
      halo.scale.setScalar(0.85 + smoothLvl * 0.95);
      haloMat.opacity = p.enabled ? 0.18 + smoothLvl * 0.65 : 0.05;

      const pos = beamGeo.attributes.position as THREE.BufferAttribute;
      pos.setXYZ(1, sx, sy, sz);
      pos.needsUpdate = true;

      return (p.enabled && smoothLvl > 0.01) || moving;
    },
    dispose() {},
  };
}

export function createSceneController(
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  quality: QualityTier,
  props: SceneProps,
): SceneController {
  switch (props.kind) {
    case 'tunex':
      return buildTuneXScene(scene, camera, quality);
    case 'reverb':
      return buildReverbScene(scene, camera, quality);
    case 'delay':
      return buildDelayScene(scene, camera, quality);
    case 'limiter':
      return buildLimiterScene(scene, camera, quality);
    case 'keybpm':
      return buildKeyBpmScene(scene, camera, quality);
    case 'denoise':
      return buildDenoiseScene(scene, camera, quality);
    case 'timegrid':
      return buildTimeGridScene(scene, camera, quality);
    case 'spatial':
      return buildSpatialScene(scene, camera, quality);
  }
}
