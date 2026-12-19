import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import type { SceneProps } from './types';
import './visual3d.css';

const LazyStageCanvas3D = lazy(() => import('./StageCanvas3D'));

let cachedWebGLSupport: boolean | null = null;
function hasWebGLSupport(): boolean {
  if (cachedWebGLSupport !== null) return cachedWebGLSupport;
  if (typeof document === 'undefined') return false;
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    cachedWebGLSupport = !!gl;
    if (gl && 'getExtension' in gl) {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    cachedWebGLSupport = false;
  }
  return cachedWebGLSupport;
}

function useReducedMotionPreference(): boolean {
  const [reduced, setReduced] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  );
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);
  return reduced;
}

export type Visual3DHostProps = {
  sceneProps: SceneProps;
  ariaLabel: string;
  height?: number | string;
  round?: boolean;
  /** Force 2D fallback externally (e.g. to enforce max 1 WebGL context in multi-slot inspectors). */
  allow3D?: boolean;
  /** Controlled or uncontrolled mode preference */
  mode?: '3d' | '2d';
  defaultMode?: '3d' | '2d';
  signalBadge?: { text: string; tone?: 'live' | 'warn' | 'idle' };
  overlay?: ReactNode;
  fallback2D: ReactNode;
  showToggle?: boolean;
};

export function Visual3DHost({
  sceneProps,
  ariaLabel,
  height = 176,
  round = false,
  allow3D = true,
  mode,
  defaultMode = '3d',
  signalBadge,
  overlay,
  fallback2D,
  showToggle = true,
}: Visual3DHostProps) {
  const reducedMotion = useReducedMotionPreference();
  const [webglOk] = useState(() => hasWebGLSupport());
  const [contextLost, setContextLost] = useState(false);
  const [userMode, setUserMode] = useState<'3d' | '2d' | null>(null);

  const effectiveDefault: '3d' | '2d' = reducedMotion ? '2d' : defaultMode;
  const want3D = (mode ?? userMode ?? effectiveDefault) === '3d';
  const show3D = allow3D && want3D && webglOk && !contextLost;

  return (
    <div
      className={`jd3d-host${round ? ' is-round' : ''}`}
      style={{ height: typeof height === 'number' ? `${height}px` : height }}
      role="region"
      aria-label={ariaLabel}
      data-jd3d-mode={show3D ? '3d' : '2d'}
      data-jd3d-kind={sceneProps.kind}
    >
      {showToggle && allow3D && webglOk && (
        <div className="jd3d-toolbar">
          <button
            type="button"
            className="jd3d-mode-btn"
            aria-pressed={show3D}
            aria-label={show3D ? 'Schakel naar toegankelijke 2D weergave' : 'Schakel naar 3D WebGL weergave'}
            onClick={() => {
              if (contextLost) setContextLost(false);
              setUserMode(show3D ? '2d' : '3d');
            }}
          >
            {show3D ? '3D' : '2D'}
          </button>
        </div>
      )}

      {show3D ? (
        <Suspense fallback={fallback2D}>
          <LazyStageCanvas3D
            sceneProps={sceneProps}
            reducedMotion={reducedMotion}
            onContextLost={() => setContextLost(true)}
            onContextRestored={() => setContextLost(false)}
          />
          {overlay}
        </Suspense>
      ) : (
        <>
          {fallback2D}
          {contextLost && (
            <span className="jd3d-fallback-note" role="status">
              WebGL context verloren · 2D fallback actief
            </span>
          )}
          {!contextLost && reducedMotion && userMode !== '2d' && (
            <span className="jd3d-fallback-note">2D · verminderde beweging</span>
          )}
        </>
      )}

      {signalBadge && (
        <span
          className={`jd3d-signal-chip${
            signalBadge.tone === 'live' ? ' is-live' : signalBadge.tone === 'warn' ? ' is-warn' : ''
          }`}
        >
          {signalBadge.text}
        </span>
      )}
    </div>
  );
}
