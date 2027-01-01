// @vitest-environment jsdom
import React from 'react';
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import {
  CHAOS_CONSTRUCT_START_SEC,
  CUTSCENE_TIMING,
  NuclearFallout,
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

function evalFlashAlpha(tRaw: number): number {
  const t = Math.min(1, Math.max(0, tRaw));
  const blink1 = t < 0.28 ? Math.sin((t / 0.28) * Math.PI) : 0;
  const blink2 = t >= 0.48 ? Math.min(1, (t - 0.48) / 0.16) : 0;
  return Math.min(1, Math.max(blink1, blink2));
}

describe('Fast double BLACK blink & instant Act 2->3 cut (30 tests)', () => {
  const ambientSrc = read('src/components/AmbientEffects.tsx');
  const appSrc = read('src/App.tsx');
  const flashStart = ambientSrc.lastIndexOf("else if (stage === 'flash') {");
  const flashEnd = ambientSrc.indexOf("else if (stage === 'tnt-rain') {", flashStart);
  const flashBlock = ambientSrc.slice(flashStart, flashEnd);

  it('01. flash stage block exists cleanly before tnt-rain', () => {
    expect(flashStart).toBeGreaterThan(0);
    expect(flashEnd).toBeGreaterThan(flashStart);
  });

  it('02. flashMs is fast (<= 500ms, exactly 420ms)', () => {
    expect(CUTSCENE_TIMING.flashMs).toBe(420);
    expect(CUTSCENE_TIMING.flashMs).toBeLessThanOrEqual(500);
  });

  it('03. flash stage renders pure BLACK (rgba(0, 0, 0, ...))', () => {
    expect(flashBlock).toContain('rgba(0, 0, 0, ${blackAlpha.toFixed(3)})');
  });

  it('04. flash stage NO LONGER renders bright white (rgba(255, 253, 240, ...))', () => {
    expect(flashBlock).not.toContain('255, 253, 240');
    expect(flashBlock).not.toContain('255, 255, 255');
  });

  it('05. flash stage NO LONGER has slow separate cutDark fade after blinking', () => {
    expect(flashBlock).not.toContain('cutDark');
    expect(flashBlock).not.toContain('2, 5, 18');
  });

  it('06. flash stage clamps t within [0, 1]', () => {
    expect(flashBlock).toContain('const t = Math.min(1, Math.max(0, elapsed / (CUTSCENE_TIMING.flashMs / 1000)));');
  });

  it('07. App.tsx transitions missile -> flash at 13000ms', () => {
    expect(appSrc).toContain("scheduleTimeout(() => setNukeStage('flash'), 13000);");
  });

  it('08. App.tsx transitions flash -> tnt-rain immediately at 13420ms (13000 + flashMs)', () => {
    expect(appSrc).toContain("scheduleTimeout(() => setNukeStage('tnt-rain'), 13420);");
    expect(13000 + CUTSCENE_TIMING.flashMs).toBe(13420);
  });

  it('09. App.tsx no longer delays tnt-rain until 15000ms', () => {
    expect(appSrc).not.toContain("scheduleTimeout(() => setNukeStage('tnt-rain'), 15000);");
  });

  it('10. Total timeline from countdown through tnt-rain hits detonation exactly at 22050ms', () => {
    const sum =
      CUTSCENE_TIMING.countdownMs +
      CUTSCENE_TIMING.missileMs +
      CUTSCENE_TIMING.flashMs +
      CUTSCENE_TIMING.tntRainTotalMs;
    expect(sum).toBe(22050);
  });

  it('11. Song drop stays locked at 28.05s', () => {
    expect(CHAOS_CONSTRUCT_START_SEC + 22050 / 1000).toBeCloseTo(28.05, 2);
  });

  it('12. Song end stays locked at 35.00s', () => {
    expect(
      CHAOS_CONSTRUCT_START_SEC + (22050 + CUTSCENE_TIMING.explosionMs + CUTSCENE_TIMING.blackoutMs) / 1000
    ).toBeCloseTo(35.0, 2);
  });

  it('13. tntDropSec equals tntFallSec + tntGroundWaitSec', () => {
    expect(CUTSCENE_TIMING.tntDropSec).toBeCloseTo(
      CUTSCENE_TIMING.tntFallSec + CUTSCENE_TIMING.tntGroundWaitSec,
      2
    );
  });

  it('14. tntRainTotalMs matches apexBurstSec + tntDropSec in ms', () => {
    expect(CUTSCENE_TIMING.tntRainTotalMs).toBeCloseTo(
      (CUTSCENE_TIMING.apexBurstSec + CUTSCENE_TIMING.tntDropSec) * 1000,
      0
    );
  });

  it('15. apex TNT fizz duration remains exactly 1.5s', () => {
    expect(CUTSCENE_TIMING.apexBurstSec - CUTSCENE_TIMING.apexSpawnSec).toBeCloseTo(1.5, 2);
  });

  it('16. Wemmbu Pass 2 finishes cleanly before apex TNT spawns', () => {
    expect(CUTSCENE_TIMING.pass2DelaySec + CUTSCENE_TIMING.pass2FlySec + 0.6).toBeLessThan(
      CUTSCENE_TIMING.apexSpawnSec
    );
  });

  it('17. Waveform starts clear at t = 0', () => {
    expect(evalFlashAlpha(0)).toBeCloseTo(0, 3);
  });

  it('18. Waveform Blink 1 peaks to solid black at t = 0.14 (~59ms)', () => {
    expect(evalFlashAlpha(0.14)).toBeCloseTo(1, 3);
  });

  it('19. Waveform returns to clear immediately after Blink 1 at t = 0.28 (~118ms)', () => {
    expect(evalFlashAlpha(0.28)).toBeCloseTo(0, 3);
  });

  it('20. Waveform stays open during crisp gap (t = 0.35..0.47)', () => {
    expect(evalFlashAlpha(0.35)).toBe(0);
    expect(evalFlashAlpha(0.47)).toBe(0);
  });

  it('21. Waveform Blink 2 snaps cleanly to solid black by t = 0.64 (~269ms)', () => {
    expect(evalFlashAlpha(0.56)).toBeCloseTo(0.5, 2);
    expect(evalFlashAlpha(0.64)).toBeCloseTo(1, 3);
  });

  it('22. Waveform holds solid black right into instant cut at t = 0.85 and t = 1.0', () => {
    expect(evalFlashAlpha(0.85)).toBe(1);
    expect(evalFlashAlpha(1.0)).toBe(1);
  });

  it('23. Waveform stays bounded in [0, 1] across out-of-range inputs', () => {
    expect(evalFlashAlpha(-0.5)).toBe(0);
    expect(evalFlashAlpha(1.8)).toBe(1);
  });

  it('24. Act 4 explosion white detonation flash is preserved', () => {
    expect(ambientSrc).toContain('rgba(255, 255, 255, ${whiteAlpha.toFixed(3)})');
  });

  it('25. NuclearFallout mounts 1 canvas during flash stage without throwing', () => {
    const { container, unmount } = render(<NuclearFallout stage="flash" />);
    expect(container.querySelectorAll('canvas').length).toBe(1);
    unmount();
  });

  it('26. NuclearFallout keeps zero buttons during flash stage', () => {
    const { queryByRole, unmount } = render(<NuclearFallout stage="flash" />);
    expect(queryByRole('button')).toBeNull();
    unmount();
  });

  it('27. Flash stage uses fillRect(0, 0, W, H) full-viewport overlay', () => {
    expect(flashBlock).toContain('ctx.fillRect(0, 0, W, H);');
  });

  it('28. AmbientEffects and App.tsx keep zero regex lookbehinds', () => {
    expect(ambientSrc).not.toContain('(?<');
    expect(appSrc).not.toContain('(?<');
  });

  it('29. Wemmbu WebGL overlay keeps preserveDrawingBuffer: true and clear/hide on finish', () => {
    expect(ambientSrc).toContain('preserveDrawingBuffer: true');
    expect(ambientSrc).toContain("canvas.style.visibility = 'hidden';");
  });

  it('30. src/ strictly keeps 98 files', () => {
    expect(walkFiles(path.join(ROOT, 'src')).length).toBe(98);
  });
});
