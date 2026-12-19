import * as THREE from 'three';
import {
  STUDIO_COLORS,
  clamp,
  computeDelayTapLayout,
  computeSpatialProjection,
  createAnodizedChassisMaterial,
  createSoftGlowSpriteTexture,
  createStudioGlassMaterial,
  createStudioGridTexture,
  lerp,
  smoothDamp,
  type QualityTier,
} from './materials3d';
import type { SceneController } from './stage3d';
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

const MINT = STUDIO_COLORS.mint;
const CYAN = STUDIO_COLORS.cyan;
const AMBER = STUDIO_COLORS.amber;
const AMBER_LIGHT = STUDIO_COLORS.amberLight;
const VIOLET = STUDIO_COLORS.violet;
const CORAL = STUDIO_COLORS.coral;
const ROSE = STUDIO_COLORS.rose;
const SLATE = STUDIO_COLORS.slate;
const GLASS_DARK = STUDIO_COLORS.glassDark;
const WHITE = STUDIO_COLORS.white;

// Module-scoped reusable Color instances (zero per-frame heap allocations)
const COLOR_AMBER_LIGHT = new THREE.Color(AMBER_LIGHT);
const COLOR_AMBER = new THREE.Color(AMBER);
const COLOR_MINT = new THREE.Color(MINT);
const COLOR_CYAN = new THREE.Color(CYAN);
const COLOR_VIOLET = new THREE.Color(VIOLET);
const COLOR_SLATE = new THREE.Color(SLATE);
const COLOR_BLACK = new THREE.Color(0x000000);

/* ============================================================================
 * 1. JD TUNE X — Machined 3D Pitch Wheel
 * ========================================================================== */
function buildTuneXScene(
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  quality: QualityTier,
): SceneController {
  camera.fov = 34;
  camera.position.set(0, -0.32, 4.35);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();

  const root = new THREE.Group();
  root.rotation.x = 0.24;
  scene.add(root);

  const radialSegs = quality === 'high' ? 64 : 36;
  const maxDeg = 135;
  const ringR = 1.24;

  // Machined anodized titanium outer bezel + recessed inner bevel ring
  const bezelMat = createAnodizedChassisMaterial(0x1d293e, {
    metalness: 0.86,
    roughness: 0.28,
    emissive: 0x08101e,
    emissiveIntensity: 0.35,
  });
  const outerRing = new THREE.Mesh(new THREE.TorusGeometry(ringR + 0.16, 0.056, 16, radialSegs), bezelMat);
  root.add(outerRing);

  const chamferMat = new THREE.MeshStandardMaterial({
    color: 0x334766,
    metalness: 0.9,
    roughness: 0.2,
  });
  const innerTrim = new THREE.Mesh(new THREE.TorusGeometry(ringR - 0.17, 0.02, 12, radialSegs), chamferMat);
  innerTrim.position.z = 0.025;
  root.add(innerTrim);

  // Recessed track channel behind LED segments
  const trackChannel = new THREE.Mesh(
    new THREE.RingGeometry(ringR - 0.14, ringR + 0.12, radialSegs),
    new THREE.MeshStandardMaterial({
      color: 0x09101d,
      metalness: 0.45,
      roughness: 0.65,
      side: THREE.DoubleSide,
    }),
  );
  trackChannel.position.z = -0.02;
  root.add(trackChannel);

  // Inner frosted sapphire glass core disc + subtle concentric calibration ring
  const coreMat = createStudioGlassMaterial(GLASS_DARK, 0.92, {
    metalness: 0.22,
    roughness: 0.18,
    clearcoat: 0.95,
    clearcoatRoughness: 0.12,
    emissive: new THREE.Color(0x091624),
    emissiveIntensity: 0.38,
  });
  const core = new THREE.Mesh(new THREE.CylinderGeometry(ringR - 0.2, ringR - 0.16, 0.16, radialSegs), coreMat);
  core.rotation.x = Math.PI / 2;
  core.position.z = -0.07;
  root.add(core);

  const calibRing = new THREE.Mesh(
    new THREE.TorusGeometry(ringR - 0.34, 0.008, 8, radialSegs),
    new THREE.MeshBasicMaterial({ color: MINT, transparent: true, opacity: 0.2 }),
  );
  calibRing.position.z = 0.02;
  root.add(calibRing);

  // Fine metallic tick pins around -135°..+135° (0° at top +Y)
  const degToRad = (d: number) => ((90 - d) * Math.PI) / 180;
  const tickCount = 41;
  const tickGeoMajor = new THREE.BoxGeometry(0.028, 0.14, 0.07);
  const tickGeoMinor = new THREE.BoxGeometry(0.014, 0.078, 0.045);
  const tickMatMajor = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.78, roughness: 0.22 });
  const tickMatMinor = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.55, roughness: 0.4 });
  const tickMatCenter = new THREE.MeshStandardMaterial({
    color: MINT,
    emissive: MINT,
    emissiveIntensity: 1.0,
    metalness: 0.35,
    roughness: 0.15,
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
    const rad = ringR + (major ? 0.015 : -0.01);
    pin.position.set(Math.cos(a) * rad, Math.sin(a) * rad, 0.035);
    pin.rotation.z = a - Math.PI / 2;
    root.add(pin);
  }

  // Target 0-cent crystal + delicate floating mint halo
  const targetMat = new THREE.MeshPhysicalMaterial({
    color: MINT,
    emissive: MINT,
    emissiveIntensity: 0.9,
    metalness: 0.2,
    roughness: 0.1,
    clearcoat: 1.0,
  });
  const targetCrystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.092, 0), targetMat);
  targetCrystal.position.set(0, ringR - 0.17, 0.15);
  root.add(targetCrystal);

  const targetHaloMat = new THREE.MeshBasicMaterial({ color: MINT, transparent: true, opacity: 0.42 });
  const targetHalo = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.012, 8, 24), targetHaloMat);
  targetHalo.position.copy(targetCrystal.position);
  root.add(targetHalo);

  // 36 segmented 3D correction arc crystals
  const segCount = 36;
  const segGeo = new THREE.BoxGeometry(0.07, 0.098, 0.095);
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
      metalness: 0.45,
      roughness: 0.22,
      transparent: true,
      opacity: 0.34,
    });
    const m = new THREE.Mesh(segGeo, mat);
    m.position.set(Math.cos(a) * ringR, Math.sin(a) * ringR, 0.045);
    m.rotation.z = a - Math.PI / 2;
    root.add(m);
    segMeshes.push(m);
    segMats.push(mat);
  }

  // Multi-part detected-pitch pearl orb (core + equatorial halo ring)
  const orbGroup = new THREE.Group();
  const orbMat = new THREE.MeshPhysicalMaterial({
    color: WHITE,
    emissive: CYAN,
    emissiveIntensity: 0.95,
    metalness: 0.15,
    roughness: 0.08,
    clearcoat: 1.0,
  });
  const orbCore = new THREE.Mesh(new THREE.SphereGeometry(0.082, 20, 20), orbMat);
  const orbRingMat = new THREE.MeshBasicMaterial({ color: CYAN, transparent: true, opacity: 0.65 });
  const orbRing = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.014, 8, 24), orbRingMat);
  orbGroup.add(orbCore, orbRing);
  orbGroup.visible = false;
  root.add(orbGroup);

  // Curved luminous tether arc connecting detected orb to target crystal
  const tetherSegs = 16;
  const tetherPositions = new Float32Array(tetherSegs * 3);
  const tetherGeo = new THREE.BufferGeometry();
  tetherGeo.setAttribute('position', new THREE.BufferAttribute(tetherPositions, 3));
  const tetherMat = new THREE.LineBasicMaterial({ color: MINT, transparent: true, opacity: 0.78 });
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
      [smoothCorrDeg, moving] = smoothDamp(smoothCorrDeg, targetCorr, dt, 18);
      let m2 = false;
      [smoothInDeg, m2] = smoothDamp(smoothInDeg, targetIn, dt, 18);
      let m3 = false;
      [smoothPeak, m3] = smoothDamp(smoothPeak, targetPeak, dt, 14);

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
          const distRatio = clamp(Math.abs(d) / Math.max(1, Math.abs(smoothCorrDeg)), 0, 1);
          mat.color.setHex(activeColor);
          mat.emissive.setHex(activeColor);
          mat.emissiveIntensity = 0.65 + distRatio * 0.45 + smoothPeak * 0.65;
          mat.opacity = 0.96;
          mesh.scale.set(1.06, 1.16, 1.35 + distRatio * 0.4 + smoothPeak * 0.65);
          mesh.position.z = 0.08 + smoothPeak * 0.05;
        } else {
          mat.color.setHex(SLATE);
          mat.emissive.setHex(0x000000);
          mat.emissiveIntensity = 0;
          mat.opacity = p.bypassed ? 0.16 : 0.3;
          mesh.scale.set(1, 1, 1);
          mesh.position.z = 0.045;
        }
      }

      targetMat.emissiveIntensity = p.bypassed ? 0.12 : active ? 1.15 + smoothPeak * 0.6 : 0.48;
      targetHaloMat.opacity = p.bypassed ? 0.1 : active ? 0.45 + smoothPeak * 0.45 : 0.26;
      targetHalo.scale.setScalar(1 + smoothPeak * 0.25);

      coreMat.emissiveIntensity = p.bypassed ? 0.05 : 0.26 + smoothPeak * 0.65;
      coreMat.emissive.setHex(active ? (isDown ? 0x2b1706 : 0x072638) : 0x091624);

      orbGroup.visible = active;
      tether.visible = active;
      if (active) {
        const a = degToRad(smoothInDeg);
        const ox = Math.cos(a) * ringR;
        const oy = Math.sin(a) * ringR;
        const oz = 0.17 + smoothPeak * 0.06;
        orbGroup.position.set(ox, oy, oz);
        orbMat.emissive.setHex(activeColor);
        orbRingMat.color.setHex(activeColor);
        orbRing.scale.setScalar(0.95 + smoothPeak * 0.35);

        const pos = tetherGeo.attributes.position as THREE.BufferAttribute;
        const tx = 0;
        const ty = ringR - 0.17;
        const tz = 0.15;
        for (let i = 0; i < tetherSegs; i++) {
          const u = i / (tetherSegs - 1);
          const lift = Math.sin(u * Math.PI) * 0.16;
          pos.setXYZ(i, lerp(tx, ox, u), lerp(ty, oy, u), lerp(tz, oz, u) + lift);
        }
        pos.needsUpdate = true;
      }

      // Subtle perspective tilt following real correction balance (zero idle spin)
      root.rotation.y = (smoothCorrDeg / maxDeg) * 0.15;
      return active || moving || m2 || m3;
    },
    dispose() {},
  };
}

/* ============================================================================
 * 2. JD SPACE / PRODUCTION REVERB — 3D Acoustic Hall & Volumetric Bokeh Tail
 * ========================================================================== */
function buildReverbScene(
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  quality: QualityTier,
): SceneController {
  camera.fov = 38;
  camera.position.set(0, 1.52, 4.55);
  camera.lookAt(0, 0.04, -0.35);
  camera.updateProjectionMatrix();

  const root = new THREE.Group();
  scene.add(root);

  // Grounded studio acoustic floor plane with radial-fade grid
  const floorTex = createStudioGridTexture(512, '#5eead4');
  const floorMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(9.6, 7.2),
    new THREE.MeshStandardMaterial({
      map: floorTex,
      color: 0xffffff,
      roughness: 0.62,
      metalness: 0.25,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    }),
  );
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.position.set(0, -0.82, -0.45);
  root.add(floorMesh);

  // Perspective acoustic chamber wireframe + frosted architectural glass shell
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const edgesGeo = new THREE.EdgesGeometry(boxGeo);
  const wireMat = new THREE.LineBasicMaterial({ color: MINT, transparent: true, opacity: 0.55 });
  const chamberWire = new THREE.LineSegments(edgesGeo, wireMat);
  root.add(chamberWire);

  const glassMat = createStudioGlassMaterial(0x0c2138, 0.22, {
    roughness: 0.18,
    metalness: 0.18,
    clearcoat: 0.85,
    side: THREE.DoubleSide,
  });
  const chamberShell = new THREE.Mesh(boxGeo, glassMat);
  root.add(chamberShell);

  // 4 sleek metallic corner acoustic columns framing the hall
  const colMat = createAnodizedChassisMaterial(0x1f3049, { metalness: 0.85, roughness: 0.28 });
  const colGeo = new THREE.BoxGeometry(0.055, 1.0, 0.055);
  const cornerCols: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const col = new THREE.Mesh(colGeo, colMat);
    root.add(col);
    cornerCols.push(col);
  }

  // Composite Dry Source Emitter (faceted crystal + concentric acoustic ring + base pad)
  const dryGroup = new THREE.Group();
  const dryBeaconMat = new THREE.MeshPhysicalMaterial({
    color: WHITE,
    emissive: WHITE,
    emissiveIntensity: 0.65,
    roughness: 0.12,
    metalness: 0.2,
    clearcoat: 1.0,
  });
  const dryBeacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.115, 1), dryBeaconMat);
  const dryRingMat = new THREE.MeshBasicMaterial({ color: CYAN, transparent: true, opacity: 0.5 });
  const dryRing = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.014, 10, 28), dryRingMat);
  dryRing.rotation.x = Math.PI / 2;
  dryRing.position.y = -0.14;
  dryGroup.add(dryBeacon, dryRing);
  root.add(dryGroup);

  // Early reflection beveled amber baffles (left & right pairs)
  const baffleGeo = new THREE.BoxGeometry(0.075, 0.56, 0.34);
  const baffleMat = new THREE.MeshStandardMaterial({
    color: AMBER_LIGHT,
    emissive: AMBER,
    emissiveIntensity: 0.4,
    metalness: 0.45,
    roughness: 0.22,
    transparent: true,
    opacity: 0.78,
  });
  const baffles: THREE.Mesh[] = [];
  for (let i = 0; i < 6; i++) {
    const b = new THREE.Mesh(baffleGeo, baffleMat);
    root.add(b);
    baffles.push(b);
  }

  // Left & Right measured wet tail floor energy ribbons + bright top trim caps
  const ribbonGeo = new THREE.BoxGeometry(0.16, 0.08, 1);
  const capGeo = new THREE.BoxGeometry(0.17, 0.022, 1);
  const ribbonMatL = new THREE.MeshStandardMaterial({
    color: CYAN,
    emissive: CYAN,
    emissiveIntensity: 0.55,
    roughness: 0.2,
    metalness: 0.3,
    transparent: true,
    opacity: 0.86,
  });
  const ribbonMatR = new THREE.MeshStandardMaterial({
    color: MINT,
    emissive: MINT,
    emissiveIntensity: 0.55,
    roughness: 0.2,
    metalness: 0.3,
    transparent: true,
    opacity: 0.86,
  });
  const capMatL = new THREE.MeshBasicMaterial({ color: WHITE, transparent: true, opacity: 0.75 });
  const capMatR = new THREE.MeshBasicMaterial({ color: WHITE, transparent: true, opacity: 0.75 });

  const ribbonL = new THREE.Mesh(ribbonGeo, ribbonMatL);
  const ribbonR = new THREE.Mesh(ribbonGeo, ribbonMatR);
  const capL = new THREE.Mesh(capGeo, capMatL);
  const capR = new THREE.Mesh(capGeo, capMatR);
  root.add(ribbonL, ribbonR, capL, capR);

  // Volumetric bokeh acoustic tail particles with radial glow sprite texture
  const count = quality === 'high' ? 240 : 120;
  const basePos = new Float32Array(count * 3);
  const currPos = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  let seed = 285;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const cTmp = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const zNorm = rand();
    const xNorm = (rand() - 0.5) * 2;
    const yNorm = (rand() - 0.5) * 2;
    basePos[i * 3] = xNorm;
    basePos[i * 3 + 1] = yNorm;
    basePos[i * 3 + 2] = zNorm;
    currPos[i * 3] = xNorm;
    currPos[i * 3 + 1] = yNorm;
    currPos[i * 3 + 2] = 0.5 - zNorm;

    // Smooth Cyan -> Mint -> Violet depth palette
    if (zNorm < 0.5) {
      cTmp.copy(COLOR_CYAN).lerp(COLOR_MINT, zNorm * 2);
    } else {
      cTmp.copy(COLOR_MINT).lerp(COLOR_VIOLET, (zNorm - 0.5) * 2);
    }
    colors[i * 3] = cTmp.r;
    colors[i * 3 + 1] = cTmp.g;
    colors[i * 3 + 2] = cTmp.b;
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(currPos, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const bokehTex = createSoftGlowSpriteTexture(128);
  const pMat = new THREE.PointsMaterial({
    size: quality === 'high' ? 0.185 : 0.205,
    map: bokehTex,
    vertexColors: true,
    transparent: true,
    opacity: 0.58,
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
      [smoothWetL, m1] = smoothDamp(smoothWetL, targetWetL, dt, 10);
      [smoothWetR, m2] = smoothDamp(smoothWetR, targetWetR, dt, 10);
      [smoothDry, m3] = smoothDamp(smoothDry, targetDry, dt, 14);

      const wetAvg = (smoothWetL + smoothWetR) * 0.5;
      const roomW = 1.65 + clamp(p.width / 150, 0, 1) * 1.68 + clamp(p.size / 100, 0, 1) * 0.62;
      const roomH = 0.98 + clamp(p.size / 100, 0, 1) * 0.72;
      const roomD = 1.55 + clamp(p.decay / 12, 0.05, 1) * 2.45;
      const zFront = 1.15;
      const zCenter = zFront - roomD * 0.5;

      chamberWire.scale.set(roomW, roomH, roomD);
      chamberWire.position.set(0, 0, zCenter);
      chamberShell.scale.set(roomW, roomH, roomD);
      chamberShell.position.set(0, 0, zCenter);
      floorMesh.position.y = -roomH * 0.5 - 0.015;

      // Corner acoustic columns align to chamber bounds
      const halfW = roomW * 0.5;
      const halfD = roomD * 0.5;
      cornerCols[0].position.set(-halfW, 0, zCenter + halfD);
      cornerCols[1].position.set(halfW, 0, zCenter + halfD);
      cornerCols[2].position.set(-halfW, 0, zCenter - halfD);
      cornerCols[3].position.set(halfW, 0, zCenter - halfD);
      for (const col of cornerCols) col.scale.set(1, roomH, 1);

      wireMat.color.setHex(p.bypassed ? AMBER : MINT);
      wireMat.opacity = p.bypassed ? 0.24 : 0.4 + wetAvg * 0.48;
      glassMat.opacity = p.bypassed ? 0.1 : 0.15 + wetAvg * 0.16;

      dryGroup.position.set(0, -roomH * 0.2, zFront + 0.2);
      const dryScale = 0.88 + smoothDry * 0.52;
      dryBeacon.scale.setScalar(dryScale);
      dryRing.scale.setScalar(0.9 + smoothDry * 0.65);
      dryRingMat.opacity = p.bypassed ? 0.12 : 0.35 + smoothDry * 0.55;
      dryBeaconMat.emissiveIntensity = p.bypassed ? 0.12 : 0.4 + smoothDry * 1.45;

      // Early reflections positioned from predelay and room width
      const preOffset = clamp(p.preMs / 250, 0, 1) * 0.75;
      const earlyScale = clamp(p.early / 100, 0.15, 1);
      baffleMat.opacity = p.bypassed ? 0.16 : (0.38 + earlyScale * 0.45) * (0.72 + wetAvg * 0.38);
      baffleMat.emissiveIntensity = p.bypassed ? 0.06 : 0.24 + (smoothDry + wetAvg) * 0.88;
      for (let i = 0; i < baffles.length; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const step = Math.floor(i / 2);
        const z = zFront - preOffset - 0.18 - step * (0.28 + roomD * 0.12);
        baffles[i].position.set(side * (roomW * 0.48), 0, z);
        baffles[i].scale.set(1, earlyScale * (0.76 + wetAvg * 0.44), 1);
      }

      // L / R wet tail ribbons + crisp top trim caps on chamber floor
      const mixFactor = clamp(p.mix / 100, 0.12, 1);
      const lenL = Math.max(0.18, roomD * (0.2 + clamp(smoothWetL, 0, 1) * 0.76) * mixFactor);
      const lenR = Math.max(0.18, roomD * (0.2 + clamp(smoothWetR, 0, 1) * 0.76) * mixFactor);
      const hL = 0.08 * (0.75 + smoothWetL * 2.5);
      const hR = 0.08 * (0.75 + smoothWetR * 2.5);
      const floorY = -roomH * 0.46;
      const zL = zFront - preOffset - lenL * 0.5;
      const zR = zFront - preOffset - lenR * 0.5;

      ribbonL.scale.set(1, hL / 0.08, lenL);
      ribbonL.position.set(-roomW * 0.32, floorY + hL * 0.5, zL);
      ribbonMatL.emissiveIntensity = p.bypassed ? 0.06 : 0.32 + smoothWetL * 1.4;
      capL.scale.set(1, 1, lenL);
      capL.position.set(-roomW * 0.32, floorY + hL + 0.014, zL);
      capMatL.opacity = p.bypassed ? 0.1 : 0.45 + smoothWetL * 0.5;

      ribbonR.scale.set(1, hR / 0.08, lenR);
      ribbonR.position.set(roomW * 0.32, floorY + hR * 0.5, zR);
      ribbonMatR.emissiveIntensity = p.bypassed ? 0.06 : 0.32 + smoothWetR * 1.4;
      capR.scale.set(1, 1, lenR);
      capR.position.set(roomW * 0.32, floorY + hR + 0.014, zR);
      capMatR.opacity = p.bypassed ? 0.1 : 0.45 + smoothWetR * 0.5;

      // Volumetric bokeh particles expand along depth & drift ONLY on real wet signal
      const posAttr = pGeo.attributes.position as THREE.BufferAttribute;
      const dampFactor = clamp((100 - p.damping) / 100, 0.2, 1);
      const tailFactor = clamp(p.tail / 100, 0.2, 1);
      const driftPhase = active ? elapsed * (0.85 + wetAvg * 1.85) : 0;

      for (let i = 0; i < count; i++) {
        const bx = basePos[i * 3];
        const by = basePos[i * 3 + 1];
        const bz = basePos[i * 3 + 2];
        const env = Math.exp(-2.2 * bz) * tailFactor;
        const sideWet = bx < 0 ? smoothWetL : smoothWetR;
        const lift = active ? Math.sin(driftPhase + bz * 5.0 + bx * 3.0) * 0.14 * sideWet * env : 0;
        const x = bx * roomW * 0.44 * (0.72 + env * 0.35);
        const y = by * roomH * 0.4 * (0.55 + sideWet * 0.55 * dampFactor) + lift;
        const z = zFront - preOffset - bz * (roomD - preOffset) * 0.92;
        posAttr.setXYZ(i, x, y, z);
      }
      posAttr.needsUpdate = true;
      pMat.opacity = p.bypassed ? 0.14 : clamp(0.4 + wetAvg * 0.56 * mixFactor, 0.34, 0.96);
      pMat.size = (quality === 'high' ? 0.18 : 0.2) * (0.9 + wetAvg * 0.52);

      return active || m1 || m2 || m3;
    },
    dispose() {},
  };
}

/* ============================================================================
 * 3. JD ECHO / PRODUCTION DELAY — 4 Studio 3D Modes (Corridor/Waves/Fluid/Spin)
 * ========================================================================== */
function buildDelayScene(
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  quality: QualityTier,
): SceneController {
  camera.fov = 38;
  camera.position.set(0, 2.02, 5.15);
  camera.lookAt(0, -0.08, -0.62);
  camera.updateProjectionMatrix();

  const root = new THREE.Group();
  scene.add(root);

  // Grounded luminous studio deck floor
  const floorTex = createStudioGridTexture(512, '#38bdf8');
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(9.2, 7.6),
    new THREE.MeshStandardMaterial({
      map: floorTex,
      color: 0xffffff,
      roughness: 0.6,
      metalness: 0.3,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, -0.68, -0.82);
  root.add(floor);

  // Machined Dry impulse monolith (pedestal + vertical crystal + cap)
  const dryGroup = new THREE.Group();
  dryGroup.position.set(0, -0.68, 1.18);
  const dryPedestal = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.22, 0.08, 16),
    createAnodizedChassisMaterial(0x1b2840),
  );
  dryPedestal.position.y = 0.04;
  const dryMat = new THREE.MeshPhysicalMaterial({
    color: WHITE,
    emissive: WHITE,
    emissiveIntensity: 0.48,
    roughness: 0.16,
    metalness: 0.25,
    clearcoat: 0.9,
  });
  const dryPillar = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.0, 0.16), dryMat);
  const dryCap = new THREE.Mesh(
    new THREE.BoxGeometry(0.19, 0.032, 0.19),
    new THREE.MeshBasicMaterial({ color: MINT, transparent: true, opacity: 0.85 }),
  );
  dryGroup.add(dryPedestal, dryPillar, dryCap);
  root.add(dryGroup);

  // MODE A: Echo Corridor — Pool of up to 16 composite tap beacons
  const MAX_TAPS = 16;
  const basePadGeo = new THREE.CylinderGeometry(0.15, 0.18, 0.05, 16);
  const basePadMat = createAnodizedChassisMaterial(0x18253b);
  const pillarGeo = new THREE.CylinderGeometry(0.082, 0.108, 1.0, 16);
  const ringGeo = new THREE.TorusGeometry(0.17, 0.022, 10, 24);
  const outerHaloGeo = new THREE.TorusGeometry(0.24, 0.01, 8, 24);
  const beacons: {
    group: THREE.Group;
    pillar: THREE.Mesh;
    ring: THREE.Mesh;
    outerHalo: THREE.Mesh;
    mat: THREE.MeshStandardMaterial;
    haloMat: THREE.MeshBasicMaterial;
  }[] = [];

  for (let i = 0; i < MAX_TAPS; i++) {
    const mat = new THREE.MeshStandardMaterial({
      color: CYAN,
      emissive: CYAN,
      emissiveIntensity: 0.52,
      metalness: 0.4,
      roughness: 0.2,
      transparent: true,
      opacity: 0.92,
    });
    const haloMat = new THREE.MeshBasicMaterial({ color: CYAN, transparent: true, opacity: 0.35 });
    const group = new THREE.Group();
    const pad = new THREE.Mesh(basePadGeo, basePadMat);
    pad.position.y = 0.025;
    const pillar = new THREE.Mesh(pillarGeo, mat);
    const ring = new THREE.Mesh(ringGeo, mat);
    ring.rotation.x = Math.PI / 2;
    const outerHalo = new THREE.Mesh(outerHaloGeo, haloMat);
    outerHalo.rotation.x = Math.PI / 2;
    group.add(pad, pillar, ring, outerHalo);
    group.visible = false;
    root.add(group);
    beacons.push({ group, pillar, ring, outerHalo, mat, haloMat });
  }

  // Smooth interpolated luminous trajectory rail linking active taps
  const RAIL_SUB = 3;
  const maxRailPts = MAX_TAPS * RAIL_SUB + 1;
  const linePositions = new Float32Array(maxRailPts * 3);
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.BufferAttribute(linePositions, 3));
  const lineMat = new THREE.LineBasicMaterial({ color: MINT, transparent: true, opacity: 0.65 });
  const rail = new THREE.Line(lineGeo, lineMat);
  root.add(rail);

  // MODE B: In Waves — True 3D sculpted translucent wave ribbons + glowing crest lines
  const waveGroup = new THREE.Group();
  const WAVE_SEGS = 49;
  const waves = Array.from({ length: 5 }, (_, i) => {
    const colorHex = i % 2 ? AMBER_LIGHT : i === 0 ? MINT : CYAN;
    // Crest line
    const lineG = new THREE.BufferGeometry();
    const linePts = new THREE.Float32BufferAttribute(new Float32Array(WAVE_SEGS * 3), 3);
    lineG.setAttribute('position', linePts);
    const lineM = new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 0.92 });
    const crest = new THREE.Line(lineG, lineM);
    crest.frustumCulled = false;

    // 3D translucent curtain ribbon mesh beneath crest (2 vertices per sample)
    const meshG = new THREE.BufferGeometry();
    const meshVerts = new THREE.Float32BufferAttribute(new Float32Array(WAVE_SEGS * 2 * 3), 3);
    const indices: number[] = [];
    for (let j = 0; j < WAVE_SEGS - 1; j++) {
      const a = j * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
    meshG.setAttribute('position', meshVerts);
    meshG.setIndex(indices);
    const meshM = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.2,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const curtain = new THREE.Mesh(meshG, meshM);
    curtain.frustumCulled = false;

    waveGroup.add(curtain, crest);
    return { linePts, meshVerts, lineM, meshM };
  });
  root.add(waveGroup);

  // MODE C: Fluid Field — Soft volumetric bokeh particles in layered stereo vortex
  const fluidGeo = new THREE.BufferGeometry();
  const fluidCount = quality === 'high' ? 380 : 180;
  const fluidPoints = new THREE.Float32BufferAttribute(new Float32Array(fluidCount * 3), 3);
  const fluidColors = new THREE.Float32BufferAttribute(new Float32Array(fluidCount * 3), 3);
  const cFluid = new THREE.Color();
  for (let i = 0; i < fluidCount; i++) {
    const f = i / fluidCount;
    if (i % 3 === 0) {
      cFluid.copy(COLOR_CYAN).lerp(COLOR_MINT, f);
    } else if (i % 3 === 1) {
      cFluid.copy(COLOR_AMBER_LIGHT).lerp(COLOR_AMBER, f * 0.5);
    } else {
      cFluid.copy(COLOR_MINT).lerp(COLOR_VIOLET, f);
    }
    fluidColors.setXYZ(i, cFluid.r, cFluid.g, cFluid.b);
  }
  fluidGeo.setAttribute('position', fluidPoints);
  fluidGeo.setAttribute('color', fluidColors);
  const fluidTex = createSoftGlowSpriteTexture(128);
  const fluidMat = new THREE.PointsMaterial({
    size: quality === 'high' ? 0.22 : 0.24,
    map: fluidTex,
    transparent: true,
    vertexColors: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const fluid = new THREE.Points(fluidGeo, fluidMat);
  fluid.frustumCulled = false;
  root.add(fluid);

  // MODE D: Echo Spin — Dual-strand luminous gyroscopic bands + orbital beacon orbs
  const spinGroup = new THREE.Group();
  const SPIN_PTS = 72;
  const orbGeo = new THREE.SphereGeometry(0.055, 14, 14);
  const spinRings = Array.from({ length: 6 }, (_, i) => {
    const colHex = i % 3 === 0 ? MINT : i % 3 === 1 ? CYAN : AMBER_LIGHT;
    const geo = new THREE.BufferGeometry();
    const points = new THREE.Float32BufferAttribute(new Float32Array(SPIN_PTS * 3), 3);
    geo.setAttribute('position', points);
    const mat = new THREE.LineBasicMaterial({ color: colHex, transparent: true });
    const ring = new THREE.LineLoop(geo, mat);
    ring.frustumCulled = false;

    // Secondary thickness echo band slightly offset in Y
    const geo2 = new THREE.BufferGeometry();
    const points2 = new THREE.Float32BufferAttribute(new Float32Array(SPIN_PTS * 3), 3);
    geo2.setAttribute('position', points2);
    const mat2 = new THREE.LineBasicMaterial({ color: WHITE, transparent: true, opacity: 0.45 });
    const ring2 = new THREE.LineLoop(geo2, mat2);
    ring2.frustumCulled = false;

    const beaconMat = new THREE.MeshStandardMaterial({
      color: WHITE,
      emissive: colHex,
      emissiveIntensity: 0.9,
      roughness: 0.15,
    });
    const beacon = new THREE.Mesh(orbGeo, beaconMat);
    spinGroup.add(ring, ring2, beacon);
    return { points, points2, mat, mat2, beacon, beaconMat };
  });
  root.add(spinGroup);

  // Scratch coordinates for corridor curve interpolation
  const tapCoordsX = new Float32Array(MAX_TAPS + 1);
  const tapCoordsY = new Float32Array(MAX_TAPS + 1);
  const tapCoordsZ = new Float32Array(MAX_TAPS + 1);

  let wetPhase = 0;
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
      [smoothDry, m1] = smoothDamp(smoothDry, active ? clamp(p.dryPeak * 1.4, 0, 1.2) : 0, dt, 16);
      [smoothWetL, m2] = smoothDamp(smoothWetL, active ? clamp(p.wetPeakL * 1.8, 0, 1.4) : 0, dt, 12);
      [smoothWetR, m3] = smoothDamp(smoothWetR, active ? clamp(p.wetPeakR * 1.8, 0, 1.4) : 0, dt, 12);

      const style = p.style ?? 'corridor';
      const corridor = style === 'corridor';
      const returnLevel = Math.max(smoothWetL, smoothWetR);
      const wetActive = active && Math.max(p.wetPeakL, p.wetPeakR) > 0.0005;
      if (wetActive && !corridor) wetPhase = (wetPhase + dt * (0.65 + returnLevel * 2.7)) % (Math.PI * 200);
      const phase = wetPhase;
      const shape = clamp(p.feedback / 100, 0, 0.96);

      waveGroup.visible = style === 'waves';
      fluid.visible = style === 'fluid';
      spinGroup.visible = style === 'spin';
      rail.visible = corridor;

      if (waveGroup.visible) {
        waves.forEach(({ linePts, meshVerts, lineM, meshM }, i) => {
          const wet = i % 2 ? smoothWetR : smoothWetL;
          const ms = i % 2 ? p.rightMs : p.leftMs;
          const rate = 1.6 + clamp(1200 / Math.max(30, ms), 0.4, 4);
          const baseY = -0.64;
          for (let j = 0; j < WAVE_SEGS; j++) {
            const u = j / (WAVE_SEGS - 1);
            const x = (u - 0.5) * 4.4;
            const a = (Math.sin(u * Math.PI) * (0.08 + wet * 0.68)) / (1 + i * 0.16);
            const y = -0.14 + i * 0.14 + Math.sin(u * Math.PI * rate + i * 0.79 - phase) * a;
            const z = 1.25 - i * 0.58 + Math.cos(u * 6 + i) * 0.28;
            linePts.setXYZ(j, x, y, z);
            meshVerts.setXYZ(j * 2, x, y, z);
            meshVerts.setXYZ(j * 2 + 1, x, baseY, z);
          }
          linePts.needsUpdate = true;
          meshVerts.needsUpdate = true;
          lineM.opacity = p.bypassed ? 0.16 : clamp(0.32 + wet * 0.72, 0.32, 0.98);
          meshM.opacity = p.bypassed ? 0.05 : clamp(0.11 + wet * 0.28, 0.11, 0.38);
        });
      }

      if (fluid.visible) {
        for (let i = 0; i < fluidCount; i++) {
          const f = i / fluidCount;
          const a = i * 2.39996323;
          const wet = i % 2 ? smoothWetR : smoothWetL;
          const level = 0.36 + wet * 0.85;
          const turn = phase * (0.38 + f * 0.42) + a;
          const radius = Math.sqrt(f) * (1.82 + wet * 0.54);
          fluidPoints.setXYZ(
            i,
            Math.cos(turn) * radius + Math.sin(f * 13 + phase) * level * 0.42,
            -0.3 + Math.sin(a * 0.41 + phase * 0.57) * level * 0.66 + f * 0.6,
            -0.38 + Math.sin(turn) * radius * (0.56 + shape * 0.35) + Math.cos(f * 9 + phase) * wet * 0.33,
          );
        }
        fluidPoints.needsUpdate = true;
        fluidMat.opacity = p.bypassed ? 0.16 : clamp(0.68 + returnLevel * 0.3, 0.62, 0.98);
        fluidMat.size = (quality === 'high' ? 0.22 : 0.24) * (0.94 + returnLevel * 0.45);
      }

      if (spinGroup.visible) {
        spinRings.forEach(({ points, points2, mat, mat2, beacon, beaconMat }, i) => {
          const tilt = (i * Math.PI) / 6;
          const wet = i % 2 ? smoothWetR : smoothWetL;
          for (let j = 0; j < SPIN_PTS; j++) {
            const angle = (j / SPIN_PTS) * Math.PI * 2;
            const lobes = 4 + (i % 3);
            const radius = (0.58 + i * 0.15) * (1 + Math.cos(angle * lobes - phase * 0.8) * (0.1 + wet * 0.17));
            const rx = Math.cos(angle + phase * 0.29 + tilt) * radius;
            const ry = Math.sin(angle + phase * 0.29 + tilt) * radius;
            const px = rx * 1.12;
            const py = ry * Math.cos(tilt) * 0.62 + 0.18;
            const pz = -0.25 + ry * Math.sin(tilt) - i * 0.065;
            points.setXYZ(j, px, py, pz);
            points2.setXYZ(j, px * 1.015, py + 0.045, pz);
            if (j === (i * 11) % SPIN_PTS) {
              beacon.position.set(px, py, pz);
            }
          }
          points.needsUpdate = true;
          points2.needsUpdate = true;
          mat.opacity = p.bypassed ? 0.14 : clamp(0.36 + wet * 0.62, 0.36, 0.96);
          mat2.opacity = p.bypassed ? 0.08 : clamp(0.18 + wet * 0.42, 0.18, 0.65);
          beaconMat.emissiveIntensity = p.bypassed ? 0.1 : 0.55 + wet * 1.1;
          beacon.scale.setScalar(0.85 + wet * 0.55);
        });
      }

      const dryH = 0.56 + smoothDry * 0.95;
      dryPillar.scale.set(1, dryH, 1);
      dryPillar.position.y = 0.06 + dryH * 0.5;
      dryCap.position.y = 0.06 + dryH + 0.025;
      dryMat.emissiveIntensity = p.bypassed ? 0.08 : 0.4 + smoothDry * 1.35;

      const layout = computeDelayTapLayout(p.taps, MAX_TAPS, p.spread);
      tapCoordsX[0] = 0;
      tapCoordsY[0] = -0.36;
      tapCoordsZ[0] = 1.18;

      for (let i = 0; i < MAX_TAPS; i++) {
        const b = beacons[i];
        if (!corridor || i >= layout.length) {
          b.group.visible = false;
          continue;
        }
        const tap = layout[i];
        b.group.visible = true;
        const modWobble = active && p.mod > 0 ? Math.sin(elapsed * 2.4 + i * 0.9) * (p.mod / 20) * 0.14 : 0;
        const x = tap.x + modWobble;
        const sideEnergy =
          tap.side === 'L' ? smoothWetL : tap.side === 'R' ? smoothWetR : (smoothWetL + smoothWetR) * 0.5;
        const h = clamp(tap.amp * (0.68 + sideEnergy * 1.15), 0.16, 1.68);

        b.group.position.set(x, -0.68, tap.z);
        b.pillar.scale.set(1, h, 1);
        b.pillar.position.y = 0.04 + h * 0.5;
        b.ring.position.y = 0.04 + h + 0.06;
        b.ring.scale.setScalar(0.88 + sideEnergy * 0.42);
        b.outerHalo.position.y = 0.04 + h + 0.06;
        b.outerHalo.scale.setScalar(0.92 + sideEnergy * 0.65);

        const col = tap.side === 'R' ? AMBER_LIGHT : tap.side === 'L' ? CYAN : MINT;
        b.mat.color.setHex(col);
        b.mat.emissive.setHex(col);
        b.mat.opacity = p.bypassed ? 0.22 : clamp(0.5 + tap.amp * 0.48, 0.35, 0.96);
        b.mat.emissiveIntensity = p.bypassed ? 0.06 : 0.36 + sideEnergy * 1.2;
        b.haloMat.color.setHex(col);
        b.haloMat.opacity = p.bypassed ? 0.08 : 0.24 + sideEnergy * 0.55;

        tapCoordsX[i + 1] = x;
        tapCoordsY[i + 1] = -0.64 + h * 0.72;
        tapCoordsZ[i + 1] = tap.z;
      }

      // Smooth parabolic arch segments between consecutive corridor beacons
      const posAttr = lineGeo.attributes.position as THREE.BufferAttribute;
      let writeIdx = 0;
      const totalKnots = layout.length + 1;
      for (let k = 0; k < totalKnots - 1; k++) {
        for (let s = 0; s < RAIL_SUB; s++) {
          const u = s / RAIL_SUB;
          const ax = lerp(tapCoordsX[k], tapCoordsX[k + 1], u);
          const ay = lerp(tapCoordsY[k], tapCoordsY[k + 1], u) + Math.sin(u * Math.PI) * 0.08;
          const az = lerp(tapCoordsZ[k], tapCoordsZ[k + 1], u);
          posAttr.setXYZ(writeIdx++, ax, ay, az);
        }
      }
      if (totalKnots > 0) {
        posAttr.setXYZ(writeIdx++, tapCoordsX[totalKnots - 1], tapCoordsY[totalKnots - 1], tapCoordsZ[totalKnots - 1]);
      }
      lineGeo.setDrawRange(0, writeIdx);
      posAttr.needsUpdate = true;
      lineMat.opacity = p.bypassed ? 0.14 : 0.5 + (smoothWetL + smoothWetR) * 0.3;

      return (corridor ? active : wetActive) || m1 || m2 || m3;
    },
    dispose() {},
  };
}

/* ============================================================================
 * 4. JD PEAKGUARD / MASTER LIMITER — 3D Mastering Meter Bridge
 * ========================================================================== */
function buildLimiterScene(
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  _quality: QualityTier,
): SceneController {
  camera.fov = 35;
  camera.position.set(0, 0.45, 5.25);
  camera.lookAt(0, -0.08, 0);
  camera.updateProjectionMatrix();

  const root = new THREE.Group();
  root.rotation.y = -0.12;
  scene.add(root);

  const colHeight = 2.08;
  const colYBottom = -1.04;
  const colYTop = colYBottom + colHeight;

  // Machined brushed-metal console pedestal + chamfered front trim strip
  const baseMat = createAnodizedChassisMaterial(0x162236, { metalness: 0.84, roughness: 0.28 });
  const base = new THREE.Mesh(new THREE.BoxGeometry(4.55, 0.12, 1.5), baseMat);
  base.position.set(0, colYBottom - 0.07, 0);
  root.add(base);

  const frontTrim = new THREE.Mesh(
    new THREE.BoxGeometry(4.42, 0.028, 0.04),
    new THREE.MeshStandardMaterial({ color: MINT, emissive: MINT, emissiveIntensity: 0.48, roughness: 0.2 }),
  );
  frontTrim.position.set(0, colYBottom - 0.03, 0.75);
  root.add(frontTrim);

  // Translucent sapphire-glass meter chimneys + inner dB scale ticks
  const housingGeo = new THREE.BoxGeometry(0.62, colHeight, 0.58);
  const housingMat = createStudioGlassMaterial(0x152338, 0.22, {
    roughness: 0.14,
    metalness: 0.18,
    clearcoat: 0.95,
  });
  const tickGeo = new THREE.BoxGeometry(0.08, 0.014, 0.02);
  const tickMat = new THREE.MeshBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.55 });
  const xs = [-1.42, 0, 1.42];
  for (const x of xs) {
    const h = new THREE.Mesh(housingGeo, housingMat);
    h.position.set(x, colYBottom + colHeight * 0.5, 0.15);
    root.add(h);
    const frame = new THREE.LineSegments(
      new THREE.EdgesGeometry(housingGeo),
      new THREE.LineBasicMaterial({ color: 0x526582, transparent: true, opacity: 0.5 }),
    );
    frame.position.copy(h.position);
    root.add(frame);

    // 6 recessed dB scale calibration markers per chimney
    for (let t = 1; t <= 5; t++) {
      const tick = new THREE.Mesh(tickGeo, tickMat);
      tick.position.set(x - 0.31, colYBottom + (t / 6) * colHeight, 0.44);
      root.add(tick);
    }
  }

  // Luminous meter fill columns + crisp peak-cap wafers
  const barGeo = new THREE.BoxGeometry(0.42, 1.0, 0.42);
  const capGeo = new THREE.BoxGeometry(0.45, 0.032, 0.45);
  const inMat = new THREE.MeshStandardMaterial({
    color: VIOLET,
    emissive: VIOLET,
    emissiveIntensity: 0.6,
    roughness: 0.22,
    metalness: 0.25,
  });
  const outMat = new THREE.MeshStandardMaterial({
    color: MINT,
    emissive: MINT,
    emissiveIntensity: 0.6,
    roughness: 0.22,
    metalness: 0.25,
  });
  const grMat = new THREE.MeshStandardMaterial({
    color: AMBER,
    emissive: CORAL,
    emissiveIntensity: 0.7,
    roughness: 0.2,
    metalness: 0.25,
  });

  const inBar = new THREE.Mesh(barGeo, inMat);
  const outBar = new THREE.Mesh(barGeo, outMat);
  const grBar = new THREE.Mesh(barGeo, grMat);
  inBar.position.set(xs[0], colYBottom, 0.15);
  outBar.position.set(xs[1], colYBottom, 0.15);
  grBar.position.set(xs[2], colYTop, 0.15);

  const inCap = new THREE.Mesh(capGeo, new THREE.MeshBasicMaterial({ color: WHITE, transparent: true, opacity: 0.85 }));
  const outCap = new THREE.Mesh(capGeo, new THREE.MeshBasicMaterial({ color: WHITE, transparent: true, opacity: 0.85 }));
  const grCap = new THREE.Mesh(capGeo, new THREE.MeshBasicMaterial({ color: CORAL, transparent: true, opacity: 0.9 }));
  root.add(inBar, outBar, grBar, inCap, outCap, grCap);

  // Horizontal 3D Threshold & Ceiling glass reference blades with glowing leading edges
  const planeGeo = new THREE.BoxGeometry(4.24, 0.022, 0.88);
  const edgeStripGeo = new THREE.BoxGeometry(4.26, 0.032, 0.03);
  const threshGroup = new THREE.Group();
  const threshBlade = new THREE.Mesh(
    planeGeo,
    new THREE.MeshStandardMaterial({
      color: AMBER_LIGHT,
      emissive: AMBER,
      emissiveIntensity: 0.5,
      transparent: true,
      opacity: 0.36,
    }),
  );
  const threshLead = new THREE.Mesh(
    edgeStripGeo,
    new THREE.MeshBasicMaterial({ color: AMBER_LIGHT, transparent: true, opacity: 0.92 }),
  );
  threshLead.position.z = 0.44;
  threshGroup.add(threshBlade, threshLead);
  threshGroup.position.set(0, 0, 0.15);

  const ceilGroup = new THREE.Group();
  const ceilBlade = new THREE.Mesh(
    planeGeo,
    new THREE.MeshStandardMaterial({
      color: WHITE,
      emissive: WHITE,
      emissiveIntensity: 0.4,
      transparent: true,
      opacity: 0.34,
    }),
  );
  const ceilLead = new THREE.Mesh(
    edgeStripGeo,
    new THREE.MeshBasicMaterial({ color: WHITE, transparent: true, opacity: 0.88 }),
  );
  ceilLead.position.z = 0.44;
  ceilGroup.add(ceilBlade, ceilLead);
  ceilGroup.position.set(0, colYTop - 0.1, 0.15);
  root.add(threshGroup, ceilGroup);

  // Background 3D GR History Curtain (filled translucent 3D surface + crisp top trace)
  const HIST = 36;
  const histGeo = new THREE.BufferGeometry();
  const histPositions = new Float32Array(HIST * 3);
  const curtainVerts = new Float32Array(HIST * 2 * 3);
  const curtainIndices: number[] = [];
  for (let i = 0; i < HIST; i++) {
    const x = -2.05 + (i / (HIST - 1)) * 4.1;
    histPositions[i * 3] = x;
    histPositions[i * 3 + 1] = colYTop;
    histPositions[i * 3 + 2] = -0.46;

    // Top anchor at colYTop, bottom tracing GR dip
    curtainVerts[i * 6] = x;
    curtainVerts[i * 6 + 1] = colYTop;
    curtainVerts[i * 6 + 2] = -0.48;
    curtainVerts[i * 6 + 3] = x;
    curtainVerts[i * 6 + 4] = colYTop;
    curtainVerts[i * 6 + 5] = -0.48;

    if (i < HIST - 1) {
      const a = i * 2;
      curtainIndices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  histGeo.setAttribute('position', new THREE.BufferAttribute(histPositions, 3));
  const histLine = new THREE.Line(
    histGeo,
    new THREE.LineBasicMaterial({ color: CORAL, transparent: true, opacity: 0.92 }),
  );

  const curtainGeo = new THREE.BufferGeometry();
  curtainGeo.setAttribute('position', new THREE.BufferAttribute(curtainVerts, 3));
  curtainGeo.setIndex(curtainIndices);
  const curtainMat = new THREE.MeshBasicMaterial({
    color: CORAL,
    transparent: true,
    opacity: 0.24,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const curtainMesh = new THREE.Mesh(curtainGeo, curtainMat);
  root.add(curtainMesh, histLine);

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
      [smoothIn, m1] = smoothDamp(smoothIn, tgtIn, dt, 18);
      [smoothOut, m2] = smoothDamp(smoothOut, tgtOut, dt, 18);
      [smoothGr, m3] = smoothDamp(smoothGr, tgtGr, dt, 16);

      const showIn = Number.isFinite(p.peakInDb);
      inBar.visible = showIn;
      inCap.visible = showIn;
      const hIn = Math.max(0.035, smoothIn * colHeight);
      inBar.scale.set(1, hIn, 1);
      inBar.position.y = colYBottom + hIn * 0.5;
      inCap.position.set(xs[0], colYBottom + hIn + 0.02, 0.15);
      inMat.emissiveIntensity = p.bypassed ? 0.06 : 0.28 + smoothIn * 1.05;

      const hOut = Math.max(0.035, smoothOut * colHeight);
      outBar.scale.set(1, hOut, 1);
      outBar.position.y = colYBottom + hOut * 0.5;
      outCap.position.set(xs[1], colYBottom + hOut + 0.02, 0.15);
      outMat.emissiveIntensity = p.bypassed ? 0.06 : 0.28 + smoothOut * 1.05;

      // GR hangs downward from top 0 dB line
      const hGr = Math.max(0.035, smoothGr * colHeight);
      grBar.scale.set(1, hGr, 1);
      grBar.position.y = colYTop - hGr * 0.5;
      grCap.position.set(xs[2], colYTop - hGr - 0.02, 0.15);
      grMat.emissiveIntensity = p.bypassed ? 0.05 : 0.22 + smoothGr * 1.35;

      threshGroup.position.y = colYBottom + dbToNorm(p.thresholdDb) * colHeight;
      ceilGroup.visible = Number.isFinite(p.ceilingDb);
      ceilGroup.position.y = colYBottom + dbToNorm(p.ceilingDb) * colHeight;

      const pos = histGeo.attributes.position as THREE.BufferAttribute;
      const cPos = curtainGeo.attributes.position as THREE.BufferAttribute;
      const arr = p.grHistory;
      for (let i = 0; i < HIST; i++) {
        const idx = arr.length ? Math.floor((i / Math.max(1, HIST - 1)) * (arr.length - 1)) : -1;
        const grNorm = idx >= 0 && !p.bypassed ? clamp(arr[idx] / 24, 0, 1) : 0;
        const y = colYTop - grNorm * colHeight;
        pos.setY(i, y);
        cPos.setY(i * 2 + 1, y);
      }
      pos.needsUpdate = true;
      cPos.needsUpdate = true;
      curtainMat.opacity = p.bypassed ? 0.06 : 0.22 + smoothGr * 0.25;

      return active || m1 || m2 || m3;
    },
    dispose() {},
  };
}

/* ============================================================================
 * 5. JD KEY & BPM — 3D Harmonic Turntable & Phase Compass
 * ========================================================================== */
function buildKeyBpmScene(
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  quality: QualityTier,
): SceneController {
  camera.fov = 36;
  camera.position.set(0, 1.92, 4.05);
  camera.lookAt(0, -0.04, 0);
  camera.updateProjectionMatrix();

  const root = new THREE.Group();
  scene.add(root);

  const ringSegs = quality === 'high' ? 64 : 32;

  // Machined anodized turntable rings + recessed obsidian studio platter
  const metalMat = createAnodizedChassisMaterial(0x1c2a40, { metalness: 0.86, roughness: 0.26 });
  const platter = new THREE.Mesh(
    new THREE.CylinderGeometry(1.92, 1.98, 0.08, ringSegs),
    new THREE.MeshStandardMaterial({ color: 0x0b1322, metalness: 0.55, roughness: 0.42 }),
  );
  platter.position.y = -0.18;
  root.add(platter);

  const outerTrackRing = new THREE.Mesh(new THREE.TorusGeometry(1.66, 0.028, 12, ringSegs), metalMat);
  outerTrackRing.rotation.x = Math.PI / 2;
  outerTrackRing.position.y = -0.11;
  root.add(outerTrackRing);

  const phaseRing = new THREE.Mesh(new THREE.TorusGeometry(0.88, 0.044, 14, ringSegs), metalMat);
  phaseRing.rotation.x = Math.PI / 2;
  root.add(phaseRing);

  // Expanding beat pulse ring synced strictly to real transport phase
  const pulseMat = new THREE.MeshBasicMaterial({ color: MINT, transparent: true, opacity: 0 });
  const pulseRing = new THREE.Mesh(new THREE.TorusGeometry(0.88, 0.016, 8, ringSegs), pulseMat);
  pulseRing.rotation.x = Math.PI / 2;
  pulseRing.position.y = 0.03;
  root.add(pulseRing);

  // Luminous phase cursor + trailing phase arc rotating strictly with real transport phase
  const cursorMat = new THREE.MeshPhysicalMaterial({
    color: MINT,
    emissive: MINT,
    emissiveIntensity: 0.95,
    roughness: 0.12,
    clearcoat: 1.0,
  });
  const cursor = new THREE.Mesh(new THREE.OctahedronGeometry(0.115, 0), cursorMat);
  cursor.position.set(0, 0.08, -0.88);
  root.add(cursor);

  const TRAIL_PTS = 18;
  const trailPositions = new Float32Array(TRAIL_PTS * 3);
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
  const trailMat = new THREE.LineBasicMaterial({ color: MINT, transparent: true, opacity: 0.65 });
  const trail = new THREE.Line(trailGeo, trailMat);
  root.add(trail);

  // Beat marker pillars (up to 8 beats per bar)
  const beatNodes: { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial }[] = [];
  const beatGeo = new THREE.CylinderGeometry(0.052, 0.068, 0.25, 14);
  for (let i = 0; i < 8; i++) {
    const mat = new THREE.MeshStandardMaterial({
      color: SLATE,
      emissive: 0x000000,
      emissiveIntensity: 0,
      metalness: 0.45,
      roughness: 0.24,
    });
    const mesh = new THREE.Mesh(beatGeo, mat);
    root.add(mesh);
    beatNodes.push({ mesh, mat });
  }

  // Outer 12-note chromatic crystal monoliths + floating root halo ring
  const keyNodes: { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial }[] = [];
  const keyGeo = new THREE.CylinderGeometry(0.11, 0.135, 0.26, 6);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    const mat = new THREE.MeshStandardMaterial({
      color: 0x26354a,
      emissive: 0x000000,
      emissiveIntensity: 0,
      metalness: 0.48,
      roughness: 0.22,
    });
    const mesh = new THREE.Mesh(keyGeo, mat);
    mesh.position.set(Math.cos(a) * 1.66, 0, Math.sin(a) * 1.66);
    mesh.rotation.y = -a;
    root.add(mesh);
    keyNodes.push({ mesh, mat });
  }

  const rootHaloMat = new THREE.MeshBasicMaterial({ color: MINT, transparent: true, opacity: 0.68 });
  const rootHalo = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.015, 8, 24), rootHaloMat);
  rootHalo.rotation.x = Math.PI / 2;
  root.add(rootHalo);

  const majorDegrees = new Set([0, 2, 4, 5, 7, 9, 11]);
  const minorDegrees = new Set([0, 2, 3, 5, 7, 8, 10]);

  return {
    update(raw: SceneProps) {
      const p = raw as KeyBpm3DProps;
      const bpb = clamp(Math.round(p.beatsPerBar || 4), 1, 8);
      const beatPhase = clamp(p.phase, 0, 1);
      const totalPhase = ((p.beat % bpb) + beatPhase) / bpb;
      const angle = totalPhase * Math.PI * 2 - Math.PI / 2;
      const cy = p.active ? 0.16 : 0.07;

      cursor.position.set(Math.cos(angle) * 0.88, cy, Math.sin(angle) * 0.88);
      const isDownbeat = p.active && p.beat === 0;
      cursorMat.color.setHex(isDownbeat ? AMBER_LIGHT : MINT);
      cursorMat.emissive.setHex(isDownbeat ? AMBER : MINT);
      cursorMat.emissiveIntensity = p.active ? 1.35 : 0.38;

      // Trailing transport arc behind active cursor
      trail.visible = p.active;
      if (p.active) {
        const pos = trailGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < TRAIL_PTS; i++) {
          const a = angle - (i / (TRAIL_PTS - 1)) * 0.58;
          pos.setXYZ(i, Math.cos(a) * 0.88, cy - 0.03, Math.sin(a) * 0.88);
        }
        pos.needsUpdate = true;
        trailMat.color.setHex(isDownbeat ? AMBER_LIGHT : MINT);
      }

      // Expanding beat pulse ring driven strictly by real beat phase
      pulseRing.visible = p.active;
      if (p.active) {
        pulseRing.scale.setScalar(1 + beatPhase * 0.52);
        pulseMat.color.setHex(isDownbeat ? AMBER_LIGHT : MINT);
        pulseMat.opacity = (1 - beatPhase) * 0.55;
      }

      for (let i = 0; i < beatNodes.length; i++) {
        const bn = beatNodes[i];
        bn.mesh.visible = i < bpb;
        if (i >= bpb) continue;
        const ba = (i / bpb) * Math.PI * 2 - Math.PI / 2;
        const lit = p.active && p.beat === i;
        bn.mesh.position.set(Math.cos(ba) * 0.88, lit ? 0.14 : 0.0, Math.sin(ba) * 0.88);
        bn.mesh.scale.set(1, lit ? 1.6 : 0.78, 1);
        const col = i === 0 ? AMBER_LIGHT : MINT;
        bn.mat.color.setHex(lit ? col : SLATE);
        bn.mat.emissive.setHex(lit ? col : 0x000000);
        bn.mat.emissiveIntensity = lit ? 1.15 : 0;
      }

      const scaleSet = p.mode === 'minor' ? minorDegrees : p.mode === 'major' ? majorDegrees : null;
      for (let i = 0; i < 12; i++) {
        const kn = keyNodes[i];
        const deg = (i - p.root + 12) % 12;
        const isRoot = deg === 0;
        const inScale = !scaleSet || scaleSet.has(deg);
        kn.mesh.position.y = isRoot ? 0.24 : inScale ? 0.06 : -0.08;
        kn.mesh.scale.set(1, isRoot ? 1.85 : inScale ? 1.08 : 0.62, 1);
        if (isRoot) {
          kn.mat.color.setHex(MINT);
          kn.mat.emissive.setHex(MINT);
          kn.mat.emissiveIntensity = p.hasDetection ? 1.1 : 0.7;
          rootHalo.position.set(kn.mesh.position.x, kn.mesh.position.y + 0.28, kn.mesh.position.z);
        } else if (inScale) {
          kn.mat.color.setHex(CYAN);
          kn.mat.emissive.setHex(VIOLET);
          kn.mat.emissiveIntensity = 0.28;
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
 * 6. JD DENOISE — 3D Spectral Noise Floor Analyzer
 * ========================================================================== */
function buildDenoiseScene(
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  quality: QualityTier,
): SceneController {
  camera.fov = 38;
  camera.position.set(0, 1.44, 4.38);
  camera.lookAt(0, -0.04, 0);
  camera.updateProjectionMatrix();

  const root = new THREE.Group();
  scene.add(root);

  const BINS = quality === 'high' ? 48 : 28;
  const width = 4.6;
  const baseFloor = -0.85;
  const maxH = 1.72;

  // Machined anodized analyzer deck + subtle front rail
  const plateMat = createAnodizedChassisMaterial(0x111c2d, { metalness: 0.78, roughness: 0.34 });
  const plate = new THREE.Mesh(new THREE.BoxGeometry(width + 0.8, 0.07, 1.5), plateMat);
  plate.position.set(0.18, baseFloor - 0.04, 0);
  root.add(plate);

  // 3D spectrum bars + crisp glowing top peak caps for measured 513-band noise floor
  const barW = (width / BINS) * 0.74;
  const barGeo = new THREE.BoxGeometry(barW, 1.0, 0.38);
  const capGeo = new THREE.BoxGeometry(barW * 1.05, 0.025, 0.4);
  const bars: { mesh: THREE.Mesh; cap: THREE.Mesh; mat: THREE.MeshStandardMaterial; capMat: THREE.MeshBasicMaterial }[] =
    [];
  for (let i = 0; i < BINS; i++) {
    const mat = new THREE.MeshStandardMaterial({
      color: MINT,
      emissive: MINT,
      emissiveIntensity: 0.35,
      roughness: 0.24,
      metalness: 0.3,
      transparent: true,
      opacity: 0.88,
    });
    const capMat = new THREE.MeshBasicMaterial({ color: WHITE, transparent: true, opacity: 0.75 });
    const mesh = new THREE.Mesh(barGeo, mat);
    const cap = new THREE.Mesh(capGeo, capMat);
    const x = -width * 0.5 + ((i + 0.5) / BINS) * width;
    mesh.position.set(x, baseFloor + 0.04, -0.1);
    cap.position.set(x, baseFloor + 0.09, -0.1);
    root.add(mesh, cap);
    bars.push({ mesh, cap, mat, capMat });
  }

  // Translucent amber threshold laser sheet framed by anodized sliding brackets
  const threshGroup = new THREE.Group();
  const threshSheet = new THREE.Mesh(
    new THREE.BoxGeometry(width + 0.22, 0.022, 0.96),
    new THREE.MeshStandardMaterial({
      color: AMBER_LIGHT,
      emissive: AMBER,
      emissiveIntensity: 0.55,
      transparent: true,
      opacity: 0.42,
    }),
  );
  const threshEdge = new THREE.Mesh(
    new THREE.BoxGeometry(width + 0.24, 0.032, 0.03),
    new THREE.MeshBasicMaterial({ color: AMBER_LIGHT, transparent: true, opacity: 0.92 }),
  );
  threshEdge.position.z = 0.48;
  const bracketGeo = new THREE.BoxGeometry(0.09, 0.14, 1.04);
  const leftBracket = new THREE.Mesh(bracketGeo, plateMat);
  leftBracket.position.x = -(width * 0.5 + 0.14);
  const rightBracket = new THREE.Mesh(bracketGeo, plateMat);
  rightBracket.position.x = width * 0.5 + 0.14;
  threshGroup.add(threshSheet, threshEdge, leftBracket, rightBracket);
  root.add(threshGroup);

  // Glass-housed Live Dry vs Cleaned Output pillars on right flank
  const towerHousingGeo = new THREE.BoxGeometry(0.18, maxH, 0.28);
  const towerGlassMat = createStudioGlassMaterial(0x16243a, 0.22);
  const meterGeo = new THREE.BoxGeometry(0.13, 1.0, 0.22);
  const dryMat = new THREE.MeshStandardMaterial({ color: VIOLET, emissive: VIOLET, emissiveIntensity: 0.55 });
  const outMat = new THREE.MeshStandardMaterial({ color: CYAN, emissive: CYAN, emissiveIntensity: 0.55 });

  const dryX = width * 0.5 + 0.34;
  const outX = width * 0.5 + 0.56;
  const dryGlass = new THREE.Mesh(towerHousingGeo, towerGlassMat);
  dryGlass.position.set(dryX, baseFloor + maxH * 0.5, 0.22);
  const outGlass = new THREE.Mesh(towerHousingGeo, towerGlassMat);
  outGlass.position.set(outX, baseFloor + maxH * 0.5, 0.22);

  const dryBar = new THREE.Mesh(meterGeo, dryMat);
  const outBar = new THREE.Mesh(meterGeo, outMat);
  dryBar.position.set(dryX, baseFloor, 0.22);
  outBar.position.set(outX, baseFloor, 0.22);
  root.add(dryGlass, outGlass, dryBar, outBar);

  const dbToNorm = (dbVal: number) => clamp((dbVal + 90) / 90, 0.02, 1);
  let smoothDry = 0;
  let smoothOut = 0;

  return {
    update(raw: SceneProps, dt: number) {
      const p = raw as Denoise3DProps;
      const active = p.hasSignal && !p.bypassed;
      let m1 = false,
        m2 = false;
      [smoothDry, m1] = smoothDamp(smoothDry, active ? clamp(p.dryPeak * 1.5, 0, 1) : 0, dt, 16);
      [smoothOut, m2] = smoothDamp(smoothOut, active ? clamp(p.outPeak * 1.5, 0, 1) : 0, dt, 16);

      const threshNorm = dbToNorm(p.thresholdDb);
      const threshY = baseFloor + threshNorm * maxH;
      threshGroup.position.set(0, threshY, 0);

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
        b.cap.position.y = baseFloor + h + 0.02;

        const underThresh = norm <= threshNorm;
        b.mat.color.setHex(p.bypassed ? SLATE : underThresh ? AMBER_LIGHT : MINT);
        b.mat.emissive.setHex(p.bypassed ? 0x000000 : underThresh ? AMBER : MINT);
        b.mat.emissiveIntensity = p.bypassed ? 0 : p.hasProfile ? 0.38 + (active ? 0.36 : 0) : 0.12;
        b.mat.opacity = p.hasProfile ? (p.bypassed ? 0.25 : 0.88) : 0.24;

        b.capMat.color.setHex(p.bypassed ? SLATE : underThresh ? AMBER_LIGHT : WHITE);
        b.capMat.opacity = p.hasProfile ? (p.bypassed ? 0.16 : 0.82) : 0.18;
      }

      const hDry = Math.max(0.04, smoothDry * maxH);
      dryBar.scale.set(1, hDry, 1);
      dryBar.position.y = baseFloor + hDry * 0.5;
      dryMat.emissiveIntensity = active ? 0.38 + smoothDry * 0.95 : 0.08;

      const hOut = Math.max(0.04, smoothOut * maxH);
      outBar.scale.set(1, hOut, 1);
      outBar.position.y = baseFloor + hOut * 0.5;
      outMat.emissiveIntensity = active ? 0.38 + smoothOut * 0.95 : 0.08;

      return active || p.learning || m1 || m2;
    },
    dispose() {},
  };
}

/* ============================================================================
 * 7. JD TIMEGRID — 3D Tape Buffer & Warped Playhead Deck
 * ========================================================================== */
function buildTimeGridScene(
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  quality: QualityTier,
): SceneController {
  camera.fov = 36;
  camera.position.set(0, 1.38, 4.35);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();

  const root = new THREE.Group();
  scene.add(root);

  const SEGS = quality === 'high' ? 48 : 30;
  const spanW = 4.6;
  const baseFloor = -0.72;

  // Machined tape-deck transport rails
  const railMat = createAnodizedChassisMaterial(0x162236, { metalness: 0.82, roughness: 0.3 });
  const deckBase = new THREE.Mesh(new THREE.BoxGeometry(spanW + 0.36, 0.06, 1.25), railMat);
  deckBase.position.set(0, baseFloor - 0.04, -0.15);
  root.add(deckBase);

  const topRail = new THREE.Mesh(new THREE.BoxGeometry(spanW + 0.32, 0.032, 0.045), railMat);
  topRail.position.set(0, baseFloor + 1.66, 0.38);
  root.add(topRail);

  // Tape buffer ribbon columns
  const colW = (spanW / SEGS) * 0.78;
  const colGeo = new THREE.BoxGeometry(colW, 1.0, 0.42);
  const cols: { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial }[] = [];
  for (let i = 0; i < SEGS; i++) {
    const mat = new THREE.MeshStandardMaterial({
      color: MINT,
      emissive: MINT,
      emissiveIntensity: 0.3,
      roughness: 0.22,
      metalness: 0.32,
      transparent: true,
      opacity: 0.86,
    });
    const mesh = new THREE.Mesh(colGeo, mat);
    const x = -spanW * 0.5 + ((i + 0.5) / SEGS) * spanW;
    mesh.position.set(x, baseFloor, 0);
    root.add(mesh);
    cols.push({ mesh, mat });
  }

  // Composite 3D Write Head (anodized carriage + crisp white vertical scan blade)
  const writeHead = new THREE.Group();
  const writeBlade = new THREE.Mesh(
    new THREE.BoxGeometry(0.055, 1.72, 0.72),
    new THREE.MeshStandardMaterial({ color: WHITE, emissive: WHITE, emissiveIntensity: 0.95 }),
  );
  const writeCarriage = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.82), railMat);
  writeCarriage.position.y = 0.86;
  writeHead.add(writeBlade, writeCarriage);
  root.add(writeHead);

  // Composite 3D Warped Read Head (carriage + amber scan blade + glowing top crystal)
  const readHead = new THREE.Group();
  const readBlade = new THREE.Mesh(
    new THREE.BoxGeometry(0.068, 1.64, 0.78),
    new THREE.MeshStandardMaterial({ color: AMBER_LIGHT, emissive: AMBER, emissiveIntensity: 1.0 }),
  );
  const readCarriage = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.86), railMat);
  readCarriage.position.y = 0.84;
  const readBeacon = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.075, 0),
    new THREE.MeshBasicMaterial({ color: AMBER_LIGHT }),
  );
  readBeacon.position.y = 0.98;
  readHead.add(readBlade, readCarriage, readBeacon);
  root.add(readHead);

  // Luminous warp bridge linking Write Head to Read Head
  const arcPts = 24;
  const arcPositions = new Float32Array(arcPts * 3);
  const arcGeo = new THREE.BufferGeometry();
  arcGeo.setAttribute('position', new THREE.BufferAttribute(arcPositions, 3));
  const arcLine = new THREE.Line(
    arcGeo,
    new THREE.LineBasicMaterial({ color: CYAN, transparent: true, opacity: 0.9 }),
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
        // Pre-allocated Color constants (zero GC inside loop)
        c.mat.color.copy(p.bypassed ? COLOR_SLATE : nearHead ? COLOR_AMBER_LIGHT : colorHelper);
        c.mat.emissive.copy(p.bypassed ? COLOR_BLACK : nearHead ? COLOR_AMBER : colorHelper);
        c.mat.emissiveIntensity = p.bypassed ? 0.05 : nearHead ? 1.15 : 0.25 + (p.active ? 0.22 : 0);
        c.mat.opacity = p.bypassed ? 0.2 : 0.86;
      }

      writeHead.position.set(writeX, baseFloor + 0.84, 0.08);
      readHead.position.set(readX, baseFloor + 0.84, -warpOffset * 0.65);
      writeHead.visible = !p.bypassed;
      readHead.visible = !p.bypassed;

      const pos = arcGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < arcPts; i++) {
        const u = i / (arcPts - 1);
        const ax = lerp(writeX, readX, u);
        const az = lerp(0.08, -warpOffset * 0.65, u);
        const ay = baseFloor + 1.64 + Math.sin(u * Math.PI) * 0.38;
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
 * 8. PRODUCTION 3D SPATIAL PANNER SPHERE — Studio Ambisonic Gimbal
 * ========================================================================== */
function buildSpatialScene(
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  quality: QualityTier,
): SceneController {
  camera.fov = 38;
  camera.position.set(0, 0.78, 3.68);
  camera.lookAt(0, -0.04, 0);
  camera.updateProjectionMatrix();

  const root = new THREE.Group();
  scene.add(root);

  const segs = quality === 'high' ? 48 : 28;
  const R = 1.12;
  const floorY = -0.92 * R;

  // Grounded circular studio floor stage beneath the gimbal
  const floorTex = createStudioGridTexture(256, '#38bdf8');
  const floorDisc = new THREE.Mesh(
    new THREE.CircleGeometry(R * 1.18, segs),
    new THREE.MeshStandardMaterial({
      map: floorTex,
      color: 0xffffff,
      roughness: 0.6,
      metalness: 0.25,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
    }),
  );
  floorDisc.rotation.x = -Math.PI / 2;
  floorDisc.position.y = floorY;
  root.add(floorDisc);

  // Machined anodized equatorial gimbal bezel
  const gimbalMat = createAnodizedChassisMaterial(0x1f2f47, { metalness: 0.86, roughness: 0.25 });
  const eqGimbal = new THREE.Mesh(new THREE.TorusGeometry(R, 0.022, 12, segs), gimbalMat);
  eqGimbal.rotation.x = Math.PI / 2;
  root.add(eqGimbal);

  // 4 cardinal studio anchor pins (L, R, Front, Back) on equator
  const cardinalGeo = new THREE.BoxGeometry(0.045, 0.045, 0.09);
  const cardinalMat = new THREE.MeshStandardMaterial({
    color: MINT,
    emissive: MINT,
    emissiveIntensity: 0.55,
    roughness: 0.2,
  });
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const pin = new THREE.Mesh(cardinalGeo, cardinalMat);
    pin.position.set(Math.sin(a) * R, 0, Math.cos(a) * R);
    pin.rotation.y = a;
    root.add(pin);
  }

  // Translucent holographic latitude & longitude sphere cage (stationary — ZERO idle spin)
  const ringMatCyan = new THREE.MeshBasicMaterial({ color: CYAN, transparent: true, opacity: 0.3 });
  const ringMatViolet = new THREE.MeshBasicMaterial({ color: VIOLET, transparent: true, opacity: 0.28 });

  for (const lat of [-0.52, 0.52]) {
    const rad = Math.sqrt(Math.max(0.08, 1 - lat * lat)) * R;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(rad, 0.01, 8, segs), ringMatCyan);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = lat * R;
    root.add(ring);
  }
  for (let i = 0; i < 4; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(R, 0.009, 8, segs), i % 2 === 0 ? ringMatViolet : ringMatCyan);
    ring.rotation.y = (i * Math.PI) / 4;
    root.add(ring);
  }

  // Composite Listener Anchor at center (obsidian head core + mint forward-facing visor)
  const listenerGroup = new THREE.Group();
  const listenerCore = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.1, 1),
    createAnodizedChassisMaterial(0x1b2940, { emissive: 0x0a2232, emissiveIntensity: 0.5 }),
  );
  const listenerVisor = new THREE.Mesh(
    new THREE.TorusGeometry(0.11, 0.014, 8, 20, Math.PI * 0.75),
    new THREE.MeshBasicMaterial({ color: MINT }),
  );
  listenerVisor.rotation.x = Math.PI / 2;
  listenerVisor.rotation.z = Math.PI * 0.125;
  listenerGroup.add(listenerCore, listenerVisor);
  root.add(listenerGroup);

  // Multi-part Sound Source Orb strictly at real channel spatial XYZ
  const orbGroup = new THREE.Group();
  const orbMat = new THREE.MeshPhysicalMaterial({
    color: WHITE,
    emissive: CYAN,
    emissiveIntensity: 0.95,
    roughness: 0.1,
    metalness: 0.18,
    clearcoat: 1.0,
  });
  const orbCore = new THREE.Mesh(new THREE.SphereGeometry(0.115, 22, 22), orbMat);
  const orbEqMat = new THREE.MeshBasicMaterial({ color: MINT, transparent: true, opacity: 0.65 });
  const orbEq = new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.014, 8, 24), orbEqMat);
  orbEq.rotation.x = Math.PI / 2;
  orbGroup.add(orbCore, orbEq);
  root.add(orbGroup);

  // Acoustic halo scaled ONLY by real per-channel audio level
  const haloMat = new THREE.MeshBasicMaterial({ color: MINT, transparent: true, opacity: 0.55 });
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.018, 8, 28), haloMat);
  root.add(halo);

  // Vector beam from listener to source
  const beamGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -0.5)]);
  const beam = new THREE.Line(beamGeo, new THREE.LineBasicMaterial({ color: ROSE, transparent: true, opacity: 0.88 }));
  root.add(beam);

  // Vertical floor projection drop-line & ground shadow ring so 3D height/depth reads immediately
  const dropGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, floorY, 0),
  ]);
  const dropMat = new THREE.LineBasicMaterial({ color: CYAN, transparent: true, opacity: 0.42 });
  const dropLine = new THREE.Line(dropGeo, dropMat);
  const shadowRingMat = new THREE.MeshBasicMaterial({ color: CYAN, transparent: true, opacity: 0.48 });
  const shadowRing = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.014, 8, 24), shadowRingMat);
  shadowRing.rotation.x = Math.PI / 2;
  shadowRing.position.y = floorY + 0.008;
  root.add(dropLine, shadowRing);

  let smoothLvl = 0;

  return {
    update(raw: SceneProps, dt: number) {
      const p = raw as Spatial3DProps;
      let moving = false;
      [smoothLvl, moving] = smoothDamp(smoothLvl, p.enabled ? clamp(p.level * 1.8, 0, 1.2) : 0, dt, 16);

      const proj = computeSpatialProjection(p.x, p.y, p.z, R);

      orbGroup.position.set(proj.x, proj.y, proj.z);
      orbMat.emissive.setHex(p.enabled ? CYAN : SLATE);
      orbMat.emissiveIntensity = p.enabled ? 0.65 + smoothLvl * 1.25 : 0.12;
      orbEqMat.color.setHex(p.enabled ? MINT : SLATE);
      orbEqMat.opacity = p.enabled ? 0.55 + smoothLvl * 0.4 : 0.16;

      halo.position.set(proj.x, proj.y, proj.z);
      halo.lookAt(camera.position);
      halo.scale.setScalar(0.85 + smoothLvl * 0.95);
      haloMat.opacity = p.enabled ? 0.2 + smoothLvl * 0.68 : 0.05;

      const bPos = beamGeo.attributes.position as THREE.BufferAttribute;
      bPos.setXYZ(1, proj.x, proj.y, proj.z);
      bPos.needsUpdate = true;

      const dPos = dropGeo.attributes.position as THREE.BufferAttribute;
      dPos.setXYZ(0, proj.x, proj.y, proj.z);
      dPos.setXYZ(1, proj.x, proj.floorY, proj.z);
      dPos.needsUpdate = true;
      dropMat.opacity = p.enabled ? 0.42 : 0.14;

      shadowRing.position.set(proj.x, proj.floorY + 0.008, proj.z);
      const heightFactor = clamp(1 - (proj.y - proj.floorY) / (R * 2.1), 0.45, 1.15);
      shadowRing.scale.setScalar(heightFactor * (0.9 + smoothLvl * 0.35));
      shadowRingMat.opacity = p.enabled ? 0.38 + smoothLvl * 0.42 : 0.12;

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
