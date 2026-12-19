import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDelayTapLayout,
  computeEffectivePixelRatio,
  computeSpatialProjection,
  isSoftwareRendererString,
  smoothDamp,
} from '../src/components/visual3d/materials3d';

test('isSoftwareRendererString detects software WebGL rasterizers and ignores hardware GPUs', () => {
  assert.equal(isSoftwareRendererString('Google SwiftShader'), true);
  assert.equal(isSoftwareRendererString('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))'), true);
  assert.equal(isSoftwareRendererString('llvmpipe (LLVM 15.0.7, 256 bits)'), true);
  assert.equal(isSoftwareRendererString('Microsoft Basic Render Driver'), true);
  assert.equal(isSoftwareRendererString('ANGLE (Apple, Apple M3 Pro, OpenGL 4.1)'), false);
  assert.equal(isSoftwareRendererString('NVIDIA GeForce RTX 4080'), false);
  assert.equal(isSoftwareRendererString(''), false);
  assert.equal(isSoftwareRendererString(null), false);
});

test('computeEffectivePixelRatio caps software WebGL at 1 and respects mobile/high caps', () => {
  assert.equal(computeEffectivePixelRatio(2, 'high', true), 1);
  assert.equal(computeEffectivePixelRatio(3, 'mobile', true), 1);
  assert.equal(computeEffectivePixelRatio(2, 'mobile', false), 1.25);
  assert.equal(computeEffectivePixelRatio(3, 'high', false), 2);
  assert.equal(computeEffectivePixelRatio(1, 'high', false), 1);
  assert.equal(computeEffectivePixelRatio(Number.NaN, 'high', false), 1);
});

test('computeSpatialProjection clamps coordinates to sphere bounds and computes floor drop Y', () => {
  const proj = computeSpatialProjection(2.5, -2.0, 0.5, 1.12);
  assert.ok(Math.abs(proj.x - 1.12 * 0.82) < 1e-6);
  assert.ok(Math.abs(proj.y - -1.12 * 0.82) < 1e-6);
  assert.ok(Math.abs(proj.z - 0.5 * 1.12 * 0.82) < 1e-6);
  assert.ok(proj.floorY < -0.9);
  assert.ok(proj.radialDist > 0);
});

test('computeDelayTapLayout maps L/R/C taps into receding corridor depth and clamps count', () => {
  const taps = [
    { ms: 120, amp: 0.9, side: 'L' as const },
    { ms: 240, amp: 0.65, side: 'R' as const },
    { ms: 360, amp: 0.4, side: 'C' as const },
  ];
  const layout = computeDelayTapLayout(taps, 2, 100);
  assert.equal(layout.length, 2);
  assert.ok(layout[0].x < 0, 'Left tap placed on negative X');
  assert.ok(layout[1].x > 0, 'Right tap placed on positive X');
  assert.ok(layout[1].z < layout[0].z, 'Later tap recedes deeper along negative Z');
});

test('smoothDamp converges deterministically and snaps at dt=0', () => {
  const [snapped, movingZero] = smoothDamp(0.2, 1.0, 0, 12);
  assert.equal(snapped, 1.0);
  assert.equal(movingZero, false);

  const [stepped, moving] = smoothDamp(0, 1, 0.016, 12);
  assert.ok(stepped > 0 && stepped < 1);
  assert.equal(moving, true);

  const [settled, stillMoving] = smoothDamp(0.9998, 1, 0.016, 12);
  assert.equal(settled, 1);
  assert.equal(stillMoving, false);
});
