// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  CUTSCENE_TIMING,
  buildConcentricTntRingRain,
  getMinecraftExplosionSpriteSet,
} from '../src/components/AmbientEffects';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

describe('Minecraft explosion particles, 3D TNT spread/spin/lock, reticle lock & ??? black hole (30 tests)', () => {
  const ambientSrc = read('src/components/AmbientEffects.tsx');
  const spriteStart = ambientSrc.indexOf('export function getMinecraftExplosionSpriteSet');
  const tntStart = ambientSrc.indexOf('const MinecraftTnt3DCanvas');
  const nukeStart = ambientSrc.indexOf('export const NuclearFallout');
  const voidStart = ambientSrc.indexOf('export const UnlimitedVoidBackground');

  const spriteBlock = ambientSrc.slice(spriteStart, tntStart);
  const tntBlock = ambientSrc.slice(tntStart, nukeStart);
  const nukeBlock = ambientSrc.slice(nukeStart, voidStart);
  const voidBlock = ambientSrc.slice(voidStart);
  const fallbackBurstStart = nukeBlock.indexOf('const burstAge = elapsed - CUTSCENE_TIMING.apexBurstSec;');
  const fallbackBurstBlock = nukeBlock.slice(fallbackBurstStart, fallbackBurstStart + 2400);

  it('01. Pulls 3D camera to (0, -210, 0) so all 9 evenly-spread full-radius concentric rings fit cleanly', () => {
    expect(tntBlock).toContain('camera.position.set(0, -210, 0);');
    expect(tntBlock).toContain('camera.lookAt(0, 285, 0);');
  });

  it('02. Sets PerspectiveCamera FOV to 58 and far plane to 2200', () => {
    expect(tntBlock).toContain('new THREE.PerspectiveCamera(58, wInit / hInit, 1, 2200);');
  });

  it('03. Guards renderFrame against uninitialized stageStartRef (<= 0)', () => {
    expect(tntBlock).toContain('if (stageStartRef.current <= 0) return;');
  });

  it('04. Computes showBurstParticles window for 1.35s right after apexBurstSec', () => {
    expect(tntBlock).toContain('const burstAge = elapsed - CUTSCENE_TIMING.apexBurstSec;');
    expect(tntBlock).toContain('const showBurstParticles = burstAge >= 0 && burstAge < 1.35;');
  });

  it('05. Keeps WebGL canvas visible while showBurstParticles is active', () => {
    expect(tntBlock).toContain('if (!apexActive && !showRings && !showBurstParticles)');
  });

  it('06. getMinecraftExplosionSpriteSet builds 6 stepped-octagon puff frames and dark/white speckles without green screen', () => {
    expect(spriteBlock).toContain("const puffTones = ['#ffffff', '#ececec', '#d4d4d4', '#b8b8b8', '#969696', '#767676'];");
    expect(spriteBlock).toContain('puffCanvases');
    expect(spriteBlock).toContain('speckleDarkCanvases');
    expect(spriteBlock).toContain('speckleWhiteCanvas');
    expect(spriteBlock).not.toContain('#00ff00');
  });

  it('07. Creates puffGroup (28 sprites) and speckleGroup (54 sprites) in Three.js with NearestFilter pixel textures', () => {
    expect(tntBlock).toContain('const PUFF_COUNT = 28;');
    expect(tntBlock).toContain('const SPECKLE_COUNT = 54;');
    expect(tntBlock).toContain('tx.magFilter = THREE.NearestFilter;');
    expect(tntBlock).toContain('tx.minFilter = THREE.NearestFilter;');
    expect(tntBlock).toContain('scene.add(puffGroup);');
    expect(tntBlock).toContain('scene.add(speckleGroup);');
  });

  it('08. Animates monochrome puff frames across 6 dissolve steps with fade-out', () => {
    expect(tntBlock).toContain('const frameIdx = Math.min(puffTextures.length - 1, Math.floor(lr * puffTextures.length));');
    expect(tntBlock).toContain('s.mat.map = puffTextures[frameIdx];');
    expect(tntBlock).toContain('s.mat.opacity = lr > 0.7 ? Math.max(0, (1 - lr) / 0.3) : 1;');
  });

  it('09. Animates dark & white starburst speckles radiating outward from apex burst', () => {
    expect(tntBlock).toContain('const isWhite = i % 5 === 0;');
    expect(tntBlock).toContain('const dragMul = (1 - Math.exp(-age * 2.2)) / 2.2;');
    expect(tntBlock).toContain('s.sprite.scale.setScalar(Math.max(0.1, s.size * (1 - lr * 0.45)));');
  });

  it('10. Hides puffGroup and speckleGroup outside burst window', () => {
    expect(tntBlock).toContain('puffGroup.visible = false;\n        speckleGroup.visible = false;');
  });

  it('11. Disposes puffMats, speckleMats, puffTextures, speckleDarkTextures, and speckleWhiteTex on unmount', () => {
    expect(tntBlock).toContain('puffMats.forEach((m) => m.dispose());');
    expect(tntBlock).toContain('speckleMats.forEach((m) => m.dispose());');
    expect(tntBlock).toContain('puffTextures.forEach((t) => t.dispose());');
    expect(tntBlock).toContain('speckleDarkTextures.forEach((t) => t.dispose());');
    expect(tntBlock).toContain('speckleWhiteTex.dispose();');
  });

  it('12. Animates center apex TNT with bobbing Y motion, tilt/spin, and prime swell', () => {
    expect(tntBlock).toContain('const bobY = Math.sin(fizzT * Math.PI * 3.5) * 14 - Math.pow(fizzT, 2) * 18;');
    expect(tntBlock).toContain('apexMesh.position.set(Math.sin(elapsed * 2.4) * 6, 285 + bobY, 0);');
    expect(tntBlock).toContain('const swell = 1 + Math.pow(fizzT, 2.2) * 0.28;');
  });

  it('13. Spreads ring TNTs radially at full 1:1 2D ring scale (no 0.78 squeeze)', () => {
    expect(tntBlock).toContain('dummy.position.set(t.x, Math.max(32, t.y), t.z);');
    expect(tntBlock).not.toContain('t.x * 0.78');
    expect(tntBlock).not.toContain('t.z * 0.78');
  });

  it('14. Ring TNTs spin for ~1.05s to ~1.35s before settling upright (exact 2*PI turns)', () => {
    expect(tntBlock).toContain('const spinStopSec = 1.05 + (i % 6) * 0.06;');
    expect(tntBlock).toContain('const spinProgress = Math.min(1, ringElapsed / spinStopSec);');
    expect(tntBlock).toContain('const spinEase = 1 - Math.pow(1 - spinProgress, 2.2);');
    expect(tntBlock).toContain('dummy.rotation.set(rx, ry, rz);');
  });

  it('15. Ring TNTs take ~1.35-1.45s to fall before locking for ground wait', () => {
    expect(CUTSCENE_TIMING.tntFallSec).toBeCloseTo(1.45, 2);
    expect(CUTSCENE_TIMING.tntGroundWaitSec).toBeCloseTo(2.28, 2);
    expect(CUTSCENE_TIMING.tntFallSec + CUTSCENE_TIMING.tntGroundWaitSec).toBeCloseTo(CUTSCENE_TIMING.tntDropSec, 2);
  });

  it('16. Locks landed ring TNTs permanently at upright (0, 0, 0) in landedStates', () => {
    expect(tntBlock).toContain('x: t.x,');
    expect(tntBlock).toContain('y: Math.max(32, t.minY),');
    expect(tntBlock).toContain('z: t.z,');
    expect(tntBlock).toContain('rx: 0,');
    expect(tntBlock).toContain('ry: 0,');
    expect(tntBlock).toContain('rz: 0,');
    expect(tntBlock).toContain('dummy.position.set(landed.x, landed.y, landed.z);');
    expect(tntBlock).toContain('dummy.rotation.set(landed.rx, landed.ry, landed.rz);');
  });

  it('17. Clears 2D fallback ring TNT velocity once landed on minY', () => {
    expect(nukeBlock).toContain('t.vx = 0;');
    expect(nukeBlock).toContain('t.vy = 0;');
    expect(nukeBlock).toContain('t.vz = 0;');
  });

  it('18. 2D fallback draws stepped-octagon monochrome puffs and starburst speckles without green background', () => {
    expect(fallbackBurstStart).toBeGreaterThan(0);
    expect(fallbackBurstBlock).toContain('const expSet = getMinecraftExplosionSpriteSet();');
    expect(fallbackBurstBlock).toContain('ctx.drawImage(expSet.puffCanvases[frameIdx], px, py, sz, sz);');
    expect(fallbackBurstBlock).toContain('expSet.speckleWhiteCanvas');
    expect(fallbackBurstBlock).toContain('expSet.speckleDarkCanvases');
    expect(fallbackBurstBlock).toContain('ctx.globalAlpha = 1;');
  });

  it('19. Decouples viewport/center refs from main NuclearFallout effect so zoom/resize never restarts cutscene', () => {
    expect(nukeBlock).toContain('const viewportRef = useRef(viewport);');
    expect(nukeBlock).toContain('const groundXRef = useRef(groundX);');
    expect(nukeBlock).toContain('const groundYRef = useRef(groundY);');
    expect(nukeBlock).toContain('}, [viewport]);');
    expect(nukeBlock).toContain('}, [stage]);');
  });

  it('20. Latches reticleLockedRef once locked at center so resizing keeps reticle pinned on target', () => {
    expect(nukeBlock).toContain('const reticleLockedRef = useRef(false);');
    expect(nukeBlock).toContain('reticleLockedRef.current = true;');
    expect(nukeBlock).toContain('const isLocked = reticleLockedRef.current;');
  });

  it('21. Preserves concentric TNT ring rain invariants (9 rings, 378 evenly spread blocks <= 420, vy < 0, drag = 3.45)', () => {
    const blocks = buildConcentricTntRingRain(0, 285, 0);
    expect(blocks.length).toBe(378);
    expect(blocks.length).toBeLessThanOrEqual(420);
    expect(new Set(blocks.map((b) => b.ring)).size).toBe(9);
    expect(blocks.every((b) => b.vy < 0 && b.drag === 3.45 && b.grav === 205)).toBe(true);
  });

  it('22. UnlimitedVoidBackground keeps Hollow Purple shader compile lazy until Delete activates', () => {
    expect(voidBlock).toContain('const ensureHollowGl = () => {');
    expect(voidBlock).toContain('if (!state.active) {');
    expect(voidBlock).toContain('ensureHollowGl();');
  });

  it('23. UnlimitedVoidBackground resets black hole reveal timer cleanly on firstDomainFrame', () => {
    expect(voidBlock).toContain('let firstDomainFrame = true;');
    expect(voidBlock).toContain('if (firstDomainFrame) {');
    expect(voidBlock).toContain('domainStartRef.current = now;');
  });

  it('24. UnlimitedVoidBackground uses fast mediump shader with crisp visible black hole rim', () => {
    expect(voidBlock).toContain('precision mediump float;');
    expect(voidBlock).toContain('smoothstep(0.62, 1.0, uBhScale)');
    expect(voidBlock).toContain('col += vec3(0.78, 0.92, 1.0) * horizonRim * 1.12;');
  });

  it('25. UnlimitedVoidBackground caches & defers ink calligraphy stamp generation so switching to ??? has no click lag', () => {
    expect(voidBlock).toContain('__voidStampCache');
    expect(voidBlock).toContain('stampTimerId = window.setTimeout(() => {');
  });

  it('26. getMinecraftExplosionSpriteSet executes safely in jsdom without throwing', () => {
    expect(() => getMinecraftExplosionSpriteSet()).not.toThrow();
    const res = getMinecraftExplosionSpriteSet();
    expect(Array.isArray(res.puffCanvases)).toBe(true);
    expect(res.puffCanvases.length).toBe(6);
    expect(res.speckleDarkCanvases.length).toBeGreaterThanOrEqual(2);
  });

  it('27. Zero uncaught dynamic import or synchronous heavy shader compilation on mount in ??? theme', () => {
    expect(voidBlock).not.toContain('uPass');
    expect(voidBlock).toContain('const inkDpr = Math.min(window.devicePixelRatio || 1, lite ? 1.0 : 1.5);');
  });

  it('28. Preserves exact CHAOS CONSTRUCT total drop timing (8630ms)', () => {
    expect(CUTSCENE_TIMING.tntRainTotalMs).toBe(8630);
    expect(CUTSCENE_TIMING.apexBurstSec).toBeGreaterThan(CUTSCENE_TIMING.apexSpawnSec);
  });

  it('29. Zero regex lookbehinds introduced in AmbientEffects.tsx or minecraftTextures.ts', () => {
    expect(ambientSrc).not.toContain('(?<');
    expect(read('src/lib/minecraftTextures.ts')).not.toContain('(?<');
  });

  it('30. src/ strictly stays at 98 files', () => {
    expect(walkFiles(path.join(ROOT, 'src')).length).toBe(98);
  });
});
