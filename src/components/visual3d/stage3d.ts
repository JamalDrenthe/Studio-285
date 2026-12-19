import * as THREE from 'three';
import type { JD3DStats, SceneProps } from './types';

export type QualityTier = 'high' | 'mobile';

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

export function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh & THREE.Line & THREE.Points;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        for (const val of Object.values(m as unknown as Record<string, unknown>)) {
          if (val && typeof val === 'object' && 'isTexture' in val && typeof (val as THREE.Texture).dispose === 'function') {
            (val as THREE.Texture).dispose();
          }
        }
        m.dispose();
      }
    }
  });
}

export function setupStudioLighting(scene: THREE.Scene): void {
  const hemi = new THREE.HemisphereLight(0xdbeafe, 0x090f1d, 0.95);
  scene.add(hemi);

  const key = new THREE.DirectionalLight(0xf0f9ff, 1.45);
  key.position.set(3.2, 5.0, 4.6);
  scene.add(key);

  const mintRim = new THREE.PointLight(0x5eead4, 2.2, 16, 1.5);
  mintRim.position.set(-3.8, 2.0, 2.6);
  scene.add(mintRim);

  const amberRim = new THREE.PointLight(0xfbbf24, 1.35, 16, 1.5);
  amberRim.position.set(3.8, -1.4, 2.2);
  scene.add(amberRim);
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
  const stats = getStats();

  const width = Math.max(120, container.clientWidth || 320);
  const height = Math.max(96, container.clientHeight || 180);

  const renderer = new THREE.WebGLRenderer({
    antialias: quality === 'high',
    alpha: true,
    powerPreference: quality === 'mobile' ? 'low-power' : 'high-performance',
    preserveDrawingBuffer: false,
  });

  const maxDpr = quality === 'mobile' ? 1.25 : 1.75;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
  renderer.setSize(width, height, false);
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;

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

  let currentProps = options.initialProps;
  let reducedMotion = options.reducedMotion;
  let controller: SceneController;
  try {
    controller = buildScene(scene, camera, quality, currentProps);
  } catch (error) {
    disposeObject3D(scene);
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
    throw error;
  }

  stats.activeContexts++;
  stats.totalCreated++;

  let disposed = false;
  let contextLost = false;
  let inView = true;
  let rafId = 0;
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
  };

  const renderOnce = (now: number) => {
    if (disposed || contextLost || document.hidden || !inView) return;
    const rawDt = Math.min(0.06, Math.max(0.001, (now - lastTime) / 1000));
    const dt = reducedMotion ? 0 : rawDt;
    lastTime = now;
    elapsed += dt;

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

    if (!reducedMotion && wantsMore && !document.hidden && inView && !disposed && !contextLost) {
      rafId = requestAnimationFrame(renderOnce);
    } else {
      rafId = 0;
    }
  };

  const schedule = () => {
    if (disposed || contextLost || document.hidden || !inView) return;
    if (!rafId) {
      lastTime = performance.now();
      rafId = requestAnimationFrame(renderOnce);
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
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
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
      if (next) stopLoop();
      schedule();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      stopLoop();
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.removeEventListener('webglcontextlost', handleContextLost, false);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored, false);
      resizeObserver?.disconnect();
      intersectionObserver?.disconnect();
      controller.dispose();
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
