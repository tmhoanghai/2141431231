// @vitest-environment jsdom
import React from 'react';
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import {
  NuclearFallout,
  MINECRAFT_NEW_STARS_URL,
  FIREWORK_PARTICLE_URL,
  WEMMBU_PALETTE,
  WEMMBU_CAMERA_PRESETS,
  CUTSCENE_TIMING,
  CHAOS_CONSTRUCT_AUDIO_URL,
  CHAOS_CONSTRUCT_START_SEC,
  thermPal,
  buildConcentricTntRingRain,
  buildThermalMushroomCubes,
  type NukeStage,
} from '../src/components/AmbientEffects';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('Pixel Minecraft 3D WebGL Wemmbu Elytra TNT Nuke Cutscene (30 tests)', () => {
  const ambientSrc = read('src/components/AmbientEffects.tsx');
  const appSrc = read('src/App.tsx');
  const cssSrc = read('src/index.css');

  it('01: NukeStage union includes tnt-rain act', () => {
    const stage: NukeStage = 'tnt-rain';
    expect(stage).toBe('tnt-rain');
  });

  it('02: Pixel stars background NO LONGER repeats NewStars.png (fixes 3 squished moons)', () => {
    const starsStart = cssSrc.indexOf('.pixel-theme .pixel-stars');
    const starsEnd = cssSrc.indexOf('/* Note: Single authentic square Minecraft pixel moon');
    const starsBlock = cssSrc.slice(starsStart, starsEnd);
    expect(starsBlock).not.toContain('NewStars.png');
    expect(starsBlock).toContain('image-rendering: pixelated;');
  });

  it('03: Pixel theme mounts single PixelShaderNightSky canvas moon with no duplicate DOM .pixel-moon', () => {
    expect(cssSrc).toContain('.pixel-theme .pixel-moon');
    const moonStart = cssSrc.indexOf('.pixel-theme .pixel-moon');
    const moonBlock = cssSrc.slice(moonStart, moonStart + 900);
    expect(moonBlock).toContain('background-repeat: no-repeat;');
    expect(appSrc).toContain('<PixelShaderNightSky lite={isLowEndDevice} />');
    expect(appSrc).not.toContain('<div className="pixel-moon" />');
    expect(appSrc).not.toContain('<div className="pixel-stars" />');
    expect(appSrc).not.toContain('<div className="pixel-clouds" />');
  });

  it('04: WEMMBU_PALETTE matches attached purple skin with dark face, gold crown & magenta center gem', () => {
    expect(WEMMBU_PALETTE.skin).toBe('#8a00d4');
    expect(WEMMBU_PALETTE.face).toBe('#1e0a2e');
    expect(WEMMBU_PALETTE.crownGold).toBe('#facc15');
    expect(WEMMBU_PALETTE.crownSpike).toBe('#2b0b3f');
    expect(WEMMBU_PALETTE.crownGem).toBe('#e838ff');
  });

  it('05: CUTSCENE_TIMING matches exact song 6s->35s timeline (4s fade-in -> 7s lock + 2s hold -> 15s fast pass 1 -> fast 420ms black blink -> immediate pass 2 -> 1.5s fizz -> fall -> ground wait -> extended blast -> 35s fade)', () => {
    expect(CUTSCENE_TIMING.audioFadeInMs).toBe(4000);
    expect(CUTSCENE_TIMING.countdownMs).toBe(9000);
    expect(CUTSCENE_TIMING.targetLockSec).toBeCloseTo(7.0, 2);
    expect(CUTSCENE_TIMING.countdownMs / 1000 - CUTSCENE_TIMING.targetLockSec).toBeCloseTo(2.0, 2);
    expect(CUTSCENE_TIMING.pass1DelaySec).toBeCloseTo(3.15, 2);
    expect(CUTSCENE_TIMING.pass1FlySec).toBeCloseTo(0.85, 2);
    expect(CUTSCENE_TIMING.pass1DelaySec + CUTSCENE_TIMING.pass1FlySec).toBeCloseTo(4.0, 2);
    expect(CUTSCENE_TIMING.missileMs).toBe(4000);
    expect(CUTSCENE_TIMING.flashMs).toBe(420);
    expect(CUTSCENE_TIMING.pass2DelaySec).toBeCloseTo(1.0, 2);
    expect(CUTSCENE_TIMING.pass2FlySec).toBeCloseTo(0.65, 2);
    expect(CUTSCENE_TIMING.apexSpawnSec).toBeCloseTo(3.4, 2);
    expect(CUTSCENE_TIMING.apexBurstSec - CUTSCENE_TIMING.apexSpawnSec).toBeCloseTo(1.5, 2);
    expect(CUTSCENE_TIMING.tntFallSec).toBeCloseTo(1.45, 2);
    expect(CUTSCENE_TIMING.tntGroundWaitSec).toBeCloseTo(2.28, 2);
    expect(CUTSCENE_TIMING.tntDropSec).toBeCloseTo(CUTSCENE_TIMING.tntFallSec + CUTSCENE_TIMING.tntGroundWaitSec, 2);
    expect(CUTSCENE_TIMING.tntRainTotalMs).toBe(8630);
    expect(CUTSCENE_TIMING.explosionMs).toBe(5600);
    expect(CUTSCENE_TIMING.blackoutMs).toBe(1350);
    expect(CHAOS_CONSTRUCT_START_SEC + (9000 + 4000 + 420 + 8630) / 1000).toBeCloseTo(28.05, 2);
    expect(CHAOS_CONSTRUCT_START_SEC + (22050 + CUTSCENE_TIMING.explosionMs + CUTSCENE_TIMING.blackoutMs) / 1000).toBe(35);
  });

  it('06: Act 3 has NO screen freeze and NO TNT FIZZ text badge', () => {
    expect(ambientSrc).not.toContain('TNT FIZZ');
    expect(ambientSrc).not.toContain('const isFrozen =');
    expect(ambientSrc).not.toContain('tntFizzSec');
  });

  it('07: Plays CHAOS CONSTRUCT - AZALI.mp3 from 6s offset with smooth fade-in & fade-out (no legacy synthesized SFX calls)', () => {
    expect(CHAOS_CONSTRUCT_AUDIO_URL).toBe('/asset/CHAOS%20CONSTRUCT%20-%20AZALI.mp3');
    expect(CHAOS_CONSTRUCT_START_SEC).toBe(6);
    expect(ambientSrc).not.toContain('playIncomingSfx();');
    expect(ambientSrc).not.toContain('playThermalCrackSfx();');
    expect(ambientSrc).not.toContain('playTntFizzSfx();');
    expect(ambientSrc).not.toContain('playDetonationSfx();');
    expect(appSrc).toContain('playChaosAudio(4000);');
    expect(appSrc).toContain('fadeOutAndStopChaosAudio(3850), 25150');
    expect(appSrc).toContain('stopChaosAudio();');
  });

  it('08: App.tsx removes ALL purple/rainbow chromatic aberration, glitch, burn, and flyby shake', () => {
    expect(appSrc).not.toContain('chromatic-aberration');
    expect(appSrc).not.toContain('static-glitch');
    expect(appSrc).not.toContain('shockwave-distortion');
    expect(appSrc).not.toContain('thermal-burn');
  });

  it('09: App.tsx only shakes during explosion (not missile/flash/tnt-rain)', () => {
    expect(appSrc).toContain("nukeStage === 'explosion') ? 'singularity-shake nuke-shake-active'");
    expect(appSrc).not.toContain("nukeStage === 'missile'");
  });

  it('10: Act 1 WebGL Wemmbu preset is small, high, fast, locked to side profile R->L (image_c13a1949)', () => {
    expect(WEMMBU_CAMERA_PRESETS.side.label).toBe('image_c13a1949');
    expect(WEMMBU_CAMERA_PRESETS.side.flyBlend).toBe(1.0);
    expect(WEMMBU_CAMERA_PRESETS.side.wearHelmet).toBe(true);
    expect(WEMMBU_CAMERA_PRESETS.side.distance).toBeGreaterThanOrEqual(250);
    expect(WEMMBU_CAMERA_PRESETS.side.ndcY).toBeGreaterThanOrEqual(0.35);
    expect(WEMMBU_CAMERA_PRESETS.side.startNdcX).toBeGreaterThan(1.0);
    expect(WEMMBU_CAMERA_PRESETS.side.endNdcX).toBeLessThan(-1.0);
  });

  it('11: Act 3 WebGL Wemmbu preset is small, fast, locked to underside view B->T (image_bfd86778)', () => {
    expect(WEMMBU_CAMERA_PRESETS.bottom.label).toBe('image_bfd86778');
    expect(WEMMBU_CAMERA_PRESETS.bottom.flyBlend).toBe(1.0);
    expect(WEMMBU_CAMERA_PRESETS.bottom.wearHelmet).toBe(true);
    expect(WEMMBU_CAMERA_PRESETS.bottom.eye[1]).toBeLessThanOrEqual(-220);
    expect(WEMMBU_CAMERA_PRESETS.bottom.up[2]).toBe(1);
    expect(WEMMBU_CAMERA_PRESETS.bottom.startNdcY).toBeLessThan(-1.0);
    expect(WEMMBU_CAMERA_PRESETS.bottom.endNdcY).toBeGreaterThan(1.0);
    expect(WEMMBU_CAMERA_PRESETS.bottom.ndcX).toBe(0.0);
  });

  it('12: Act 3 center TNT fizzes with accelerating white blink & swell then bursts into concentric rings', () => {
    expect(ambientSrc).toContain('const apexActive = elapsed >= CUTSCENE_TIMING.apexSpawnSec && elapsed < CUTSCENE_TIMING.apexBurstSec;');
    expect(ambientSrc).toContain('const blinkFreq = 4.5 + fizzT * 10.5;');
    expect(ambientSrc).toContain('const apexFlash = Math.sin(fizzT * blinkFreq * Math.PI * 2) > 0;');
    expect(ambientSrc).toContain('drawTNT3D(ctx, cam, W, H, 0, 285, 0, apexScale, apexFlash);');
    expect(ambientSrc).toContain('buildConcentricTntRingRain(0, 285, 0)');
  });

  it('13: Act 3 starry sky renders pure procedural crisp square stars without stretched NewStars.png', () => {
    const fnStart = ambientSrc.indexOf('const drawMinecraftStarrySky');
    const fnEnd = ambientSrc.indexOf('useEffect(() => {', fnStart);
    const fnBody = ambientSrc.slice(fnStart, fnEnd);
    expect(fnBody).not.toContain('starImgRef.current');
    expect(fnBody).toContain('pixelStarsRef.current');
  });

  it('14: thermPal produces white-hot core RGBA at heat = 1.0', () => {
    expect(thermPal(1.0, 1).front).toBe('rgba(255,253,235,1.000)');
  });

  it('15: thermPal produces golden-yellow, orange, dark ember, soot, and condensation stops', () => {
    expect(thermPal(0.78, 1).front).toBe('rgba(254,224,70,1.000)');
    expect(thermPal(0.55, 0.9).front).toBe('rgba(249,115,22,0.900)');
    expect(thermPal(0.35, 0.8).front).toBe('rgba(185,58,14,0.800)');
    expect(thermPal(0.16, 1).front).toBe('rgba(92,98,110,1.000)');
    expect(thermPal(0.0, 0.85).front).toBe('rgba(215,222,232,0.850)');
  });

  it('16: thermPal interpolates blue channel properly between stops', () => {
    expect(thermPal(0.45, 1).front).toBe('rgba(217,87,18,1.000)');
  });

  it('17: buildConcentricTntRingRain builds 9 concentric expanding radial rings (>280 blocks)', () => {
    const tnts = buildConcentricTntRingRain(0, 285, 0);
    expect(new Set(tnts.map((t) => t.ring)).size).toBe(9);
    expect(tnts.length).toBeGreaterThan(280);
  });

  it('18: TNT rings expand strictly radially with strictly growing speeds', () => {
    const tnts = buildConcentricTntRingRain(0, 285, 0);
    const s0 = Math.hypot(tnts.find((t) => t.ring === 0)!.vx, tnts.find((t) => t.ring === 0)!.vz);
    const s4 = Math.hypot(tnts.find((t) => t.ring === 4)!.vx, tnts.find((t) => t.ring === 4)!.vz);
    const s8 = Math.hypot(tnts.find((t) => t.ring === 8)!.vx, tnts.find((t) => t.ring === 8)!.vz);
    expect(s4).toBeGreaterThan(s0);
    expect(s8).toBeGreaterThan(s4);
  });

  it('19: TNT blocks fall downward toward camera (vy < 0, minY > 40)', () => {
    const tnts = buildConcentricTntRingRain(0, 285, 0);
    expect(tnts.every((t) => t.vy < 0 && t.minY > 40 && t.grav > 0)).toBe(true);
  });

  it('20: buildThermalMushroomCubes creates all 5 volumetric roles (fb, st, sg, cp, rg)', () => {
    const cubes = buildThermalMushroomCubes(0, 0);
    const counts: Record<string, number> = {};
    for (const c of cubes) counts[c.role] = (counts[c.role] || 0) + 1;
    expect(counts.fb).toBe(24);
    expect(counts.st).toBe(110);
    expect(counts.sg).toBe(36);
    expect(counts.cp).toBeGreaterThan(80);
    expect(counts.rg).toBe(32);
  });

  it('21: Act 4 uses long pure WHITE detonation flash (255, 255, 255) holding before fade', () => {
    expect(ambientSrc).toContain('rgba(255, 255, 255, ${whiteAlpha.toFixed(3)})');
    expect(ambientSrc).toContain('elapsed < hold ? 1 : elapsed < hold + fade');
  });

  it('22: Act 5 fades everything to solid pitch black (0,0,0) during emp-blackout', () => {
    expect(ambientSrc).toContain("const isBlackout = stage === 'emp-blackout';");
    expect(ambientSrc).toContain('rgba(0, 0, 0, ${blackAlpha.toFixed(3)})');
  });

  it('23: Act 6 smoothly fades back in from solid black during aftermath', () => {
    expect(ambientSrc).toContain("const isFadeIn = stage === 'aftermath';");
    expect(ambientSrc).toContain('1 - elapsed / (CUTSCENE_TIMING.fadeInMs / 1000)');
  });

  it('24: Heavy detonation shake starts at 46 and decays during explosion only', () => {
    expect(ambientSrc).toContain('shakeRef.current = 46;');
    expect(ambientSrc).toContain('shakeRef.current = Math.max(0, shakeRef.current - dt * 22);');
  });

  it('25: NuclearFallout renders NO buttons (no skip, pose, or helmet buttons) on any stage including countdown', () => {
    const stages: NukeStage[] = ['idle', 'countdown', 'missile', 'flash', 'tnt-rain', 'explosion', 'emp-blackout', 'aftermath'];
    for (const st of stages) {
      const { queryByRole, unmount } = render(<NuclearFallout stage={st} />);
      expect(queryByRole('button')).toBeNull();
      unmount();
    }
  });

  it('26: App.tsx removes Skip handler and does not pass onSkip or skipLabel to NuclearFallout', () => {
    expect(appSrc).not.toContain('handleSkipNuke');
    expect(appSrc).not.toContain('onSkip={');
    expect(appSrc).not.toContain('skipLabel=');
  });

  it('27: Transparent WebGL 3D Wemmbu includes Netherite armor glint, Fishing Rod, Totem of Undying, long Elytra wings, contrail ribbons & NO grey background/drag', () => {
    expect(ambientSrc).toContain('alpha: true, premultipliedAlpha: false');
    expect(ambientSrc).toContain('ctxGl.clearColor(0, 0, 0, 0);');
    expect(ambientSrc).toContain('const totemMesh = totemBuilder.build();');
    expect(ambientSrc).toContain('const rodMesh = rodBuilder.build();');
    expect(ambientSrc).toContain('const helmetMesh = helmetBuilder.build();');
    expect(ambientSrc).toContain('const rightWingMesh = createWingMesh(-1);');
    expect(ambientSrc).toContain('drawContrailRibbon(rightContrail, vp, view);');
    expect(ambientSrc).not.toContain('togglePoseBtn');
    expect(ambientSrc).not.toContain('toggleHelmetBtn');
    expect(ambientSrc).not.toContain('0.863, 0.863, 0.863');
    expect(ambientSrc).not.toContain('drawLingeringElytraTrails');
    expect(ambientSrc).toContain('list.unshift({ x: tip[0], y: tip[1], z: tip[2], age: 0, maxAge: 1.0 });');
    expect(ambientSrc).toContain('const blastGlow = ctx.createRadialGradient');
    expect(ambientSrc).toContain("ctx.shadowColor = 'rgba(253, 224, 71, 0.95)';");
  });

  it('28: TNT rendering includes authentic "TNT" side text, grid slats, and pre-blast ring flash', () => {
    expect(ambientSrc).toContain("ctx.fillText('TNT'");
    expect(ambientSrc).toContain('drawTntSide');
    expect(ambientSrc).toContain('drawTNT3D(ctx, cam, W, H, t.x, t.y, t.z, t.h, ringFlash);');
  });

  it('29: App.tsx wires exact song 6s->35s (cutscene 0s->29s) Pixel timeline, holds locked reticle during missile, and hides ALL UI on explosion', () => {
    expect(appSrc).toContain("setNukeStage('countdown');");
    expect(appSrc).toContain("scheduleTimeout(() => setNukeStage('missile'), 9000);");
    expect(appSrc).toContain("scheduleTimeout(() => setNukeStage('flash'), 13000);");
    expect(appSrc).toContain("scheduleTimeout(() => setNukeStage('tnt-rain'), 13420);");
    expect(appSrc).toContain('}, 22050);');
    expect(appSrc).toContain('setIsUiHidden(true);');
    expect(appSrc).toContain('scheduleTimeout(() => fadeOutAndStopChaosAudio(3850), 25150);');
    expect(appSrc).toContain("scheduleTimeout(() => setNukeStage('emp-blackout'), 27650);");
    expect(appSrc).toContain('}, 29000);');
    expect(appSrc).toContain('}, 29650);');
    expect(appSrc).toContain('chatBarRef.current?.getBoundingClientRect()');
    expect(ambientSrc).toContain("if (stage === 'countdown' || stage === 'missile') {");
    expect(ambientSrc).toContain('reticleLockedRef.current = true;');
    expect(ambientSrc).toContain('const lockT = isLocked ? 1 : Math.min(1, elapsed / CUTSCENE_TIMING.targetLockSec);');
  });

  it('30: WebGL mounts transparent overlays in missile (Wemmbu) and tnt-rain (3D TNT + Wemmbu) alongside exact 5x5 firework spark texture', () => {
    const { container: cIdle, unmount: uIdle } = render(<NuclearFallout stage="idle" />);
    expect(cIdle.querySelectorAll('canvas').length).toBe(1);
    uIdle();

    const { container: cMissile, unmount: uMissile } = render(<NuclearFallout stage="missile" />);
    expect(cMissile.querySelectorAll('canvas').length).toBe(2);
    uMissile();

    const { container: cTnt, unmount: uTnt } = render(<NuclearFallout stage="tnt-rain" />);
    expect(cTnt.querySelectorAll('canvas').length).toBe(3);
    uTnt();

    const { container: cExp, unmount: uExp } = render(<NuclearFallout stage="explosion" />);
    expect(cExp.querySelectorAll('canvas').length).toBe(1);
    uExp();

    expect(FIREWORK_PARTICLE_URL).toBe('/assets/aistudio/image_6a799a8e.png');
    expect(MINECRAFT_NEW_STARS_URL).toContain('NewStars.png');
  });
});
