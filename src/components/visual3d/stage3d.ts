import * as THREE from 'three';
import {
  computeEffectivePixelRatio,
  isSoftwareRendererString,
  smoothDamp,
  type QualityTier,
} from './materials3d';
import type { JD3DStats, SceneProps } from './types';

function createStudioEnvironmentScene(): THREE.Scene {
  const env = new THREE.Scene();
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const softboxMat = (color: number, intensity: number) =>
    new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide });

  // Overhead cool-white studio softbox
  const topBox = new THREE.Mesh(boxGeo, softboxMat(0xe2f2ff, 3.2));
  topBox.position.set(0, 5.5, 0);
  topBox.scale.set(8, 0.2, 8);
  env.add(topBox);

  // Warm key reflection panel (front-right)
  const keyBox = new THREE.Mesh(boxGeo, softboxMat(0xfff1dc, 4.2));
  keyBox.position.set(5.2, 2.6, 4.2);
  keyBox.scale.set(0.25, 4.2, 5.5);
  env.add(keyBox);

  // Cool mint/cyan rim reflection panel (front-left)
  const mintBox = new THREE.Mesh(boxGeo, softboxMat(0x5eead4, 2.8));
  mintBox.position.set(-5.4, 1.8, 3.2);
  mintBox.scale.set(0.25, 3.6, 5.0);
  env.add(mintBox);

  // Subtle amber counter accent (low right-back)
  const amberBox = new THREE.Mesh(boxGeo, softboxMat(0xfbbf24, 1.9));
  amberBox.position.set(4.5, -2.0, -3.6);
  amberBox.scale.set(4.0, 2.2, 0.25);
  env.add(amberBox);

  // Subtle deep studio floor bounce
  const floorBox = new THREE.Mesh(boxGeo, softboxMat(0x16243d, 0.9));
  floorBox.position.set(0, -4.5, 0);
  floorBox.scale.set(10, 0.2, 10);
  env.add(floorBox);

  return env;
}

export type { QualityTier };

export interface SceneController {
  update(props: SceneProps, dt: number, elapsed: number): boolean; // returns true if further frames needed
  dispose(): void;
}

function getStats(): JD3DStats {
  if (typeof window === 'undefined') {
    return {
      activeContexts: 0,
      totalCreated: 0,
      totalDisposed: 0,
      contextLostCount: 0,
      framesRendered: 0,
      lastFpsByScene: {},
      avgFrameMsByScene: {},
    };
  }
  if (!window.__JD3D_STATS__) {
    window.__JD3D_STATS__ = {
      activeContexts: 0,
      totalCreated: 0,
      totalDisposed: 0,
      contextLostCount: 0,
      framesRendered: 0,
      lastFpsByScene: {},
      avgFrameMsByScene: {},
    };
  }
  return window.__JD3D_STATS__;
}

export function detectQualityTier(): QualityTier {
  if (typeof window === 'undefined') return 'high';
  const narrow = window.innerWidth <= 768;
  const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const lowCores = typeof navigator !== 'undefined' && (navigator.hardwareConcurrency || 8) <= 4;
  return narrow || coarse || lowCores ? 'mobile' : 'high';
}

let cachedSoftwareWebGL: boolean | null = null;
export function detectSoftwareWebGL(): boolean {
  if (cachedSoftwareWebGL !== null) return cachedSoftwareWebGL;
  if (typeof document === 'undefined') return false;
  try {
    const c = document.createElement('canvas');
    c.width = 1;
    c.height = 1;
    const gl = (c.getContext('webgl2') || c.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) {
      cachedSoftwareWebGL = false;
      return false;
    }
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = dbg
      ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '')
      : String(gl.getParameter(gl.RENDERER) || '');
    cachedSoftwareWebGL = isSoftwareRendererString(rendererStr);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    cachedSoftwareWebGL = false;
  }
  return cachedSoftwareWebGL;
}

export function disposeObject3D(root: THREE.Object3D): void {
  const disposedGeos = new Set<THREE.BufferGeometry>();
  const disposedMats = new Set<THREE.Material>();
  const disposedTexs = new Set<THREE.Texture>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh & THREE.Line & THREE.Points;
    if (mesh.geometry && !disposedGeos.has(mesh.geometry)) {
      disposedGeos.add(mesh.geometry);
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (disposedMats.has(m)) continue;
        disposedMats.add(m);
        for (const val of Object.values(m as unknown as Record<string, unknown>)) {
          if (
            val &&
            typeof val === 'object' &&
            'isTexture' in val &&
            typeof (val as THREE.Texture).dispose === 'function' &&
            !disposedTexs.has(val as THREE.Texture)
          ) {
            disposedTexs.add(val as THREE.Texture);
            (val as THREE.Texture).dispose();
          }
        }
        m.dispose();
      }
    }
  });
}

export function setupStudioLighting(scene: THREE.Scene): void {
  // Subtle deep obsidian depth fog so chambers and echo corridors gain atmospheric separation
  scene.fog = new THREE.FogExp2(0x070c16, 0.052);

  // Cool studio skylight / deep obsidian floor bounce
  const hemi = new THREE.HemisphereLight(0xdbeafe, 0x070d1a, 0.72);
  scene.add(hemi);

  // Warm key directional light for crisp specular modeling against cool obsidian metals
  const key = new THREE.DirectionalLight(0xfff1dc, 1.55);
  key.position.set(3.6, 5.4, 4.8);
  scene.add(key);

  // Mint/cyan left rim separates dark metallic silhouettes
  const mintRim = new THREE.PointLight(0x5eead4, 2.35, 18, 1.45);
  mintRim.position.set(-4.1, 2.2, 2.8);
  scene.add(mintRim);

  // Warm amber counter-rim adds depth and studio hardware warmth
  const amberRim = new THREE.PointLight(0xfbbf24, 1.55, 18, 1.45);
  amberRim.position.set(4.1, -1.2, 2.4);
  scene.add(amberRim);

  // Subtle back-top cyan fill light for clean silhouette separation
  const backFill = new THREE.PointLight(0x38bdf8, 0.95, 15, 1.5);
  backFill.position.set(0, 3.4, -2.6);
  scene.add(backFill);
}

export interface StageMountOptions {
  container: HTMLElement;
  initialProps: SceneProps;
  reducedMotion: boolean;
  buildScene: (
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    quality: QualityTier,
    props: SceneProps,
  ) => SceneController;
  onContextLost: () => void;
  onContextRestored?: () => void;
}

export interface StageHandle {
  setProps(props: SceneProps): void;
  setReducedMotion(reduced: boolean): void;
  dispose(): void;
}

export function mountStage3D(options: StageMountOptions): StageHandle {
  const { container, buildScene, onContextLost, onContextRestored } = options;
  const quality = detectQualityTier();
  const isSoftwareGl = detectSoftwareWebGL();
  const stats = getStats();

  const width = Math.max(120, container.clientWidth || 320);
  const height = Math.max(96, container.clientHeight || 180);

  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl && quality === 'high',
    alpha: true,
    powerPreference: quality === 'mobile' ? 'low-power' : 'high-performance',
    preserveDrawingBuffer: false,
  });

  renderer.setPixelRatio(computeEffectivePixelRatio(window.devicePixelRatio || 1, quality, isSoftwareGl));
  renderer.setSize(width, height, false);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;

  const canvas = renderer.domElement;
  canvas.className = 'jd3d-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.dataset.jd3dScene = options.initialProps.kind;
  canvas.dataset.jd3dQuality = quality;
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 60);
  camera.position.set(0, 1.35, 5.2);
  camera.lookAt(0, 0, 0);
  setupStudioLighting(scene);

  // Procedural Studio IBL softboxes so metallic bezels, glass, and crystals catch true reflections
  let envRT: THREE.WebGLRenderTarget | null = null;
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = createStudioEnvironmentScene();
    envRT = pmrem.fromScene(envScene, 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.78;
    disposeObject3D(envScene);
    pmrem.dispose();
  } catch {
    envRT = null;
  }

  let currentProps = options.initialProps;
  let reducedMotion = options.reducedMotion;
  let controller: SceneController;
  try {
    controller = buildScene(scene, camera, quality, currentProps);
  } catch (error) {
    envRT?.dispose();
    scene.environment = null;
    disposeObject3D(scene);
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
    throw error;
  }

  // Capture base camera pose after scene setup for gentle non-intrusive hover parallax
  const allowParallax = options.initialProps.kind !== 'spatial';
  const baseCamPos = camera.position.clone();
  const forwardDir = new THREE.Vector3();
  camera.getWorldDirection(forwardDir);
  const baseTarget = baseCamPos.clone().addScaledVector(forwardDir, Math.max(2.0, baseCamPos.length()));
  let targetParallaxX = 0;
  let targetParallaxY = 0;
  let smoothParallaxX = 0;
  let smoothParallaxY = 0;

  stats.activeContexts++;
  stats.totalCreated++;

  let disposed = false;
  let contextLost = false;
  let inView = true;
  let rafId = 0;
  let paceTimerId: ReturnType<typeof setTimeout> | null = null;
  let lastTime = performance.now();
  let elapsed = 0;
  let dirty = true;

  // Real frame-rate measurement over active frames
  let fpsWindowStart = performance.now();
  let fpsFrames = 0;
  let frameDurationSum = 0;

  const stopLoop = () => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (paceTimerId !== null) {
      clearTimeout(paceTimerId);
      paceTimerId = null;
    }
  };

  // Pace software WebGL frames so headless/CPU rasterizers never starve the main thread
  const scheduleNextFrame = (fn: FrameRequestCallback) => {
    if (disposed || contextLost || document.hidden || !inView) return;
    if (!isSoftwareGl) {
      rafId = requestAnimationFrame(fn);
      return;
    }
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed || contextLost) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        if (!sync || gl.clientWaitSync(sync, 0, 0) !== gl.TIMEOUT_EXPIRED) {
          if (sync) gl.deleteSync(sync);
          paceTimerId = setTimeout(() => {
            paceTimerId = null;
            if (!disposed && !contextLost && !document.hidden && inView) {
              rafId = requestAnimationFrame(fn);
            }
          }, 80);
          return;
        }
        paceTimerId = setTimeout(poll, 16);
      };
      paceTimerId = setTimeout(poll, 16);
    } else {
      paceTimerId = setTimeout(() => {
        paceTimerId = null;
        if (!disposed && !contextLost && !document.hidden && inView) {
          rafId = requestAnimationFrame(fn);
        }
      }, 80);
    }
  };

  const renderOnce = (now: number) => {
    rafId = 0;
    if (disposed || contextLost || document.hidden || !inView) return;
    const rawDt = Math.min(0.06, Math.max(0.001, (now - lastTime) / 1000));
    const dt = reducedMotion ? 0 : rawDt;
    lastTime = now;
    elapsed += dt;

    let parallaxMoving = false;
    if (allowParallax && !reducedMotion) {
      let mx = false;
      let my = false;
      [smoothParallaxX, mx] = smoothDamp(smoothParallaxX, targetParallaxX, dt, 8, 0.001);
      [smoothParallaxY, my] = smoothDamp(smoothParallaxY, targetParallaxY, dt, 8, 0.001);
      parallaxMoving = mx || my;
      camera.position.set(
        baseCamPos.x + smoothParallaxX * 0.24,
        baseCamPos.y + smoothParallaxY * 0.14,
        baseCamPos.z,
      );
      camera.lookAt(baseTarget);
    } else if (allowParallax && (smoothParallaxX !== 0 || smoothParallaxY !== 0)) {
      smoothParallaxX = 0;
      smoothParallaxY = 0;
      camera.position.copy(baseCamPos);
      camera.lookAt(baseTarget);
    }

    const t0 = performance.now();
    const wantsMore = controller.update(currentProps, dt, elapsed);
    renderer.render(scene, camera);
    const frameMs = performance.now() - t0;

    dirty = false;
    stats.framesRendered++;
    fpsFrames++;
    frameDurationSum += frameMs;
    const span = now - fpsWindowStart;
    if (span >= 500 && fpsFrames >= 3) {
      stats.lastFpsByScene[currentProps.kind] = Number(((fpsFrames * 1000) / span).toFixed(1));
      stats.avgFrameMsByScene[currentProps.kind] = Number((frameDurationSum / fpsFrames).toFixed(2));
      fpsWindowStart = now;
      fpsFrames = 0;
      frameDurationSum = 0;
    }

    if (!reducedMotion && (wantsMore || parallaxMoving) && !document.hidden && inView && !disposed && !contextLost) {
      scheduleNextFrame(renderOnce);
    }
  };

  const schedule = () => {
    if (disposed || contextLost || document.hidden || !inView) return;
    if (!rafId && paceTimerId === null) {
      lastTime = performance.now();
      rafId = requestAnimationFrame(renderOnce);
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!allowParallax || reducedMotion || e.pointerType === 'touch') return;
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
    targetParallaxX = Math.max(-1, Math.min(1, nx));
    targetParallaxY = Math.max(-1, Math.min(1, ny));
    dirty = true;
    schedule();
  };

  const onPointerLeave = () => {
    if (!allowParallax) return;
    targetParallaxX = 0;
    targetParallaxY = 0;
    if (Math.abs(smoothParallaxX) > 0.001 || Math.abs(smoothParallaxY) > 0.001) {
      dirty = true;
      schedule();
    }
  };

  const onVisibility = () => {
    if (document.hidden) {
      stopLoop();
    } else {
      dirty = true;
      schedule();
    }
  };

  const handleContextLost = (e: Event) => {
    e.preventDefault();
    contextLost = true;
    stats.contextLostCount++;
    stopLoop();
    onContextLost();
  };

  const handleContextRestored = () => {
    if (disposed) return;
    contextLost = false;
    dirty = true;
    onContextRestored?.();
    schedule();
  };

  if (allowParallax) {
    container.addEventListener('pointermove', onPointerMove, { passive: true });
    container.addEventListener('pointerleave', onPointerLeave, { passive: true });
  }
  document.addEventListener('visibilitychange', onVisibility);
  canvas.addEventListener('webglcontextlost', handleContextLost, false);
  canvas.addEventListener('webglcontextrestored', handleContextRestored, false);

  let resizeObserver: ResizeObserver | undefined;
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver((entries) => {
      if (disposed || contextLost) return;
      const box = entries[0]?.contentRect;
      if (!box || box.width < 10 || box.height < 10) return;
      const w = Math.round(box.width);
      const h = Math.round(box.height);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(computeEffectivePixelRatio(window.devicePixelRatio || 1, quality, isSoftwareGl));
      renderer.setSize(w, h, false);
      dirty = true;
      schedule();
    });
    resizeObserver.observe(container);
  }

  let intersectionObserver: IntersectionObserver | undefined;
  if (typeof IntersectionObserver !== 'undefined') {
    intersectionObserver = new IntersectionObserver(
      (entries) => {
        const visible = entries[0]?.isIntersecting ?? true;
        inView = visible;
        if (!visible) stopLoop();
        else if (dirty || !reducedMotion) schedule();
      },
      { threshold: 0.01 },
    );
    intersectionObserver.observe(container);
  }

  // Initial draw
  schedule();

  return {
    setProps(next: SceneProps) {
      currentProps = next;
      dirty = true;
      schedule();
    },
    setReducedMotion(next: boolean) {
      reducedMotion = next;
      dirty = true;
      if (next) {
        targetParallaxX = 0;
        targetParallaxY = 0;
        stopLoop();
      }
      schedule();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      stopLoop();
      if (allowParallax) {
        container.removeEventListener('pointermove', onPointerMove);
        container.removeEventListener('pointerleave', onPointerLeave);
      }
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.removeEventListener('webglcontextlost', handleContextLost, false);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored, false);
      resizeObserver?.disconnect();
      intersectionObserver?.disconnect();
      controller.dispose();
      envRT?.dispose();
      scene.environment = null;
      disposeObject3D(scene);
      renderer.dispose();
      renderer.forceContextLoss();
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
      stats.activeContexts = Math.max(0, stats.activeContexts - 1);
      stats.totalDisposed++;
    },
  };
}
