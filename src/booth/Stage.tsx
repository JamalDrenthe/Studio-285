import { OutputScope } from './scope';
import { useEffect, useRef, useState } from 'react';
import { catalog } from './catalog.js';
import { frame, build4DSlices } from './scenes.js';
import { createRenderer } from './render.js';
import { tap, createCymaticGLRenderer } from './cymatics.js';
const home = { yaw: 0.31, pitch: 0.375, zoom: 1, wAngle: 0.42 };
export function Stage(props: {
  index: number;
  values: number[];
  mode: string;
  shape: string;
  medium: string;
  four: string;
  source: () => AudioNode | null | undefined;
  preview: boolean;
  output: boolean;
  muted: boolean;
}) {
  const top = useRef<HTMLCanvasElement>(null),
    base = useRef<HTMLCanvasElement>(null),
    hud = useRef<HTMLOutputElement>(null);
  const [paused, pause] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches),
    [camera, move] = useState(home),
    [folded, fold] = useState(false),
    [bypassed, bypass] = useState(false);
  const off = folded || bypassed;
  const latest = useRef({ ...props, paused, camera }),
    dirty = useRef(true);
  useEffect(() => {
    latest.current = { ...props, paused, camera };
    dirty.current = true;
  }, [
    props.index,
    props.mode,
    props.shape,
    props.medium,
    props.four,
    props.preview,
    props.output,
    props.muted,
    props.values.join(','),
    paused,
    camera,
  ]);
  useEffect(() => {
    latest.current.source = props.source;
  });
  useEffect(() => {
    if (off) {
      base.current!.style.visibility = 'hidden';
      return;
    }
    const canvas = top.current!,
      glCanvas = base.current!,
      r = createRenderer(canvas);
    const dialog = canvas.closest('dialog');
    let gl: ReturnType<typeof createCymaticGLRenderer>,
      feed: ReturnType<typeof tap> | undefined,
      node: AudioNode | null | undefined,
      raf = 0,
      last = 0,
      visible = true,
      visibilityDirty = true;
    const trace = new OutputScope();
    const state: any = {
      time: 0,
      probe: null,
      hoverX: null,
      impulse: 0,
      impulseOrigin: { x: 0, z: 0 },
      wPlane: 'dual',
      wSlice: -1,
      focusIdx: -1,
      profile: 'Vocal',
      compare: false,
      explode: false,
      scanner: false,
    };
    const invalidate = () => {
      visibilityDirty = true;
      dirty.current = true;
    };
    const resize = new ResizeObserver(invalidate);
    resize.observe(canvas);
    // A modal lives in the browser's top layer. On Firefox the implicit
    // viewport observer can report a stale intersection after resizing or
    // scrolling the dialog. Observe its scrollport, but use the current
    // geometry whenever a frame is invalidated; never redraw off-screen.
    const observer = new IntersectionObserver(invalidate, { root: dialog });
    observer.observe(canvas);
    const refreshVisibility = () => {
      const rect = canvas.getBoundingClientRect();
      const root = dialog?.getBoundingClientRect();
      visible = rect.width > 0 && rect.height > 0 &&
        rect.right > Math.max(0, root?.left ?? 0) &&
        rect.bottom > Math.max(0, root?.top ?? 0) &&
        rect.left < Math.min(innerWidth, root?.right ?? innerWidth) &&
        rect.top < Math.min(innerHeight, root?.bottom ?? innerHeight);
    };
    dialog?.addEventListener('scroll', invalidate, { passive: true });
    window.addEventListener('resize', invalidate);
    document.addEventListener('visibilitychange', invalidate);
    glCanvas.addEventListener('webglcontextlost', invalidate);
    glCanvas.addEventListener('webglcontextrestored', invalidate);
    function draw(now: number) {
      raf = requestAnimationFrame(draw);
      if (visibilityDirty) {
        refreshVisibility();
        visibilityDirty = false;
      }
      const { paused, index, values, mode, camera, shape, medium, four, source, preview, output, muted } =
        latest.current;
      const s = catalog[index],
        cym = s.model === 'cymatics',
        next = (output || (cym && !preview)) && visible && !document.hidden ? source() : null;
      if (next !== node) {
        trace.reset();
        feed?.close();
        node = next;
        feed = node ? tap(node) : undefined;
        invalidate();
      }
      if (
        !visible ||
        document.hidden ||
        (!dirty.current && (paused || now - last < (cym && gl?.isSoftware() ? 85 : 42)))
      )
        return;
      if (dirty.current) r.resize();
      dirty.current = false;
      const dt = Math.min(0.08, (now - last) / 1000);
      last = now;
      if (!paused) state.time += dt;
      Object.assign(state, camera, {
        values,
        mode,
        paused,
        cymShape: shape,
        cymMedium: medium,
        cymFourD: four,
        cymaticGLReady: false,
      });
      const live = feed?.sampleLive(dt, values[2]);
      const signal = live && live.dbFS > -90 && node?.context.state === 'running';
      glCanvas.style.visibility = 'hidden';
      if ((output || (cym && !preview)) && !signal) {
        canvas
          .getContext('2d')!
          .clearRect(-canvas.width, -canvas.height, canvas.width * 3, canvas.height * 3);
        trace.reset();
        hud.current!.textContent = muted
          ? 'Bypass'
          : output
            ? 'No signal · Start playback to measure this insert'
            : 'No signal · Start playback or select Design preview';
        delete canvas.dataset.backend;
        canvas.dataset.drawn = 'silent';
        return;
      }
      if (output && signal && feed && node) {
        trace.draw(canvas, feed.left, feed.right, node.context.sampleRate, mode, camera);
        canvas.dataset.drawn = 'output';
        canvas.dataset.dimension = mode;
        canvas.dataset.backend = 'canvas';
        hud.current!.textContent =
          'LIVE DSP · ' + live.dbFS.toFixed(1) + ' dBFS RMS · L/R ' + live.stereoCoherence.toFixed(2);
        return;
      }
      const f: any = frame(s, values, state.time, 'Vocal', false, 0);
      if (cym) {
        if (signal)
          Object.assign(f, live, {
            peaks: live.peaks.map((p) => ({ ...p, amplitude: p.amplitude * (0.55 + f.drive * 0.85) })),
          });
        gl ??= createCymaticGLRenderer(glCanvas);
        state.cymaticGLReady = gl.render(f, { shape, medium, fourDMode: four }, state);
        if (state.cymaticGLReady) glCanvas.style.visibility = 'visible';
      }
      const peak = live?.peaks[0];
      hud.current!.textContent = signal
        ? 'LIVE DSP · ' +
          live.dbFS.toFixed(1) +
          ' dBFS RMS · L/R ' +
          live.stereoCoherence.toFixed(2) +
          (peak?.noteName && peak.amplitude > 0.001
            ? ' · ' + peak.frequencyHz.toFixed(1) + ' Hz ' + peak.noteName
            : '')
        : 'DESIGN PREVIEW · ' + s.axis.join(' / ');
      r.draw(s, f, state, mode === '4d' ? build4DSlices(s, values, state.time, 'Vocal', false, 0) : null);
      canvas.dataset.drawn = s.id;
      canvas.dataset.dimension = mode;
      canvas.dataset.backend = state.cymaticGLReady ? 'webgl' : 'canvas';
    }
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      resize.disconnect();
      observer.disconnect();
      dialog?.removeEventListener('scroll', invalidate);
      window.removeEventListener('resize', invalidate);
      document.removeEventListener('visibilitychange', invalidate);
      feed?.close();
      gl?.dispose();
      glCanvas.removeEventListener('webglcontextlost', invalidate);
      glCanvas.removeEventListener('webglcontextrestored', invalidate);
    };
  }, [off]);
  function orbit(x: number, y: number) {
    move((c) => ({ ...c, yaw: c.yaw + x, pitch: Math.max(-1.5, Math.min(1.5, c.pitch + y)) }));
  }
  function png() {
    const c = document.createElement('canvas'),
      src = top.current!;
    c.width = src.width;
    c.height = src.height;
    const g = c.getContext('2d')!;
    g.fillStyle = '#070e1c';
    g.fillRect(0, 0, c.width, c.height);
    if (base.current!.style.visibility === 'visible') g.drawImage(base.current!, 0, 0, c.width, c.height);
    g.drawImage(src, 0, 0);
    const a = document.createElement('a');
    a.download = catalog[props.index].id + '.png';
    a.href = c.toDataURL();
    a.click();
  }
  return (
    <>
      <div className="jb-stage" hidden={folded}>
        <canvas ref={base} hidden={off} style={{ visibility: 'hidden' }} />
        <canvas
          ref={top}
          aria-label="Orbit scene with arrow keys"
          tabIndex={0}
          style={{ visibility: off ? 'hidden' : 'visible' }}
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) orbit(e.movementX * 0.01, e.movementY * 0.01);
          }}
          onKeyDown={(e) => {
            if (e.key.startsWith('Arrow')) {
              e.preventDefault();
              orbit(
                e.key === 'ArrowRight' ? 0.1 : e.key === 'ArrowLeft' ? -0.1 : 0,
                e.key === 'ArrowDown' ? 0.1 : e.key === 'ArrowUp' ? -0.1 : 0,
              );
            }
          }}
        />
        <output aria-live="off" ref={hud}>
          {off ? 'Visual bypass' : ''}
        </output>
      </div>
      <div className="jb-row">
        <button onClick={() => pause(!paused)}>{paused ? 'Resume' : 'Pause'}</button>
        <button aria-expanded={!folded} onClick={() => fold(!folded)}>
          {folded ? 'Expand scene' : 'Fold scene'}
        </button>
        <button aria-pressed={bypassed} onClick={() => bypass(!bypassed)}>
          Visual bypass
        </button>
        <button onClick={() => move(home)}>Reset view</button>
        <label>
          Zoom{' '}
          <input
            aria-label="Camera zoom"
            type="range"
            min=".5"
            max="2"
            step=".05"
            value={camera.zoom}
            onChange={(e) => move({ ...camera, zoom: +e.target.value })}
          />
        </label>
        <button disabled={off} onClick={png}>
          PNG
        </button>
      </div>
    </>
  );
}
