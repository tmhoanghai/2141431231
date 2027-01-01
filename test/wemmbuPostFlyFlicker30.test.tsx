// @vitest-environment jsdom
import React from 'react';
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import {
  CUTSCENE_TIMING,
  NuclearFallout,
  type NukeStage,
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

describe('Wemmbu post-flyby rapid black-flash fix (30 tests)', () => {
  const ambientSrc = read('src/components/AmbientEffects.tsx');
  const wemmbuStart = ambientSrc.indexOf('const WemmbuElytraWebGLCanvas');
  const wemmbuEnd = ambientSrc.indexOf('export const NuclearFallout');
  const wemmbuBlock = ambientSrc.slice(wemmbuStart, wemmbuEnd);

  const falloutStart = wemmbuEnd;
  const falloutEnd = ambientSrc.indexOf('// --- UnlimitedVoidBackground');
  const falloutBlock = ambientSrc.slice(falloutStart, falloutEnd);

  it('01. WemmbuElytraWebGLCanvas block is present', () => {
    expect(wemmbuStart).toBeGreaterThan(0);
    expect(wemmbuEnd).toBeGreaterThan(wemmbuStart);
  });

  it('02. WebGL context keeps alpha: true and premultipliedAlpha: false', () => {
    expect(wemmbuBlock).toContain('alpha: true');
    expect(wemmbuBlock).toContain('premultipliedAlpha: false');
  });

  it('03. WebGL context enables preserveDrawingBuffer: true', () => {
    expect(wemmbuBlock).toContain('preserveDrawingBuffer: true');
  });

  it('04. WebGL canvas starts hidden in JSX before JS effect runs', () => {
    expect(wemmbuBlock).toContain("style={{ visibility: 'hidden', opacity: 0 }}");
  });

  it('05. WebGL canvas stays hidden immediately after context creation', () => {
    expect(wemmbuBlock).toContain("canvas.style.visibility = 'hidden';");
    expect(wemmbuBlock).toContain("canvas.style.opacity = '0';");
  });

  it('06. WebGL canvas attaches webglcontextlost listener with preventDefault', () => {
    expect(wemmbuBlock).toContain("canvas.addEventListener('webglcontextlost', onContextLost, false);");
    expect(wemmbuBlock).toContain('e.preventDefault();');
  });

  it('07. WebGL canvas attaches webglcontextrestored listener', () => {
    expect(wemmbuBlock).toContain("canvas.addEventListener('webglcontextrestored', onContextRestored, false);");
  });

  it('08. WebGL renderFrame skips rendering while context is lost', () => {
    expect(wemmbuBlock).toContain('if (isContextLost) {');
  });

  it('09. WebGL canvas hides itself when flyElapsed < 0 (waiting for delay)', () => {
    const idx = wemmbuBlock.indexOf('if (flyElapsed < 0)');
    expect(idx).toBeGreaterThan(0);
    const slice = wemmbuBlock.slice(idx, idx + 220);
    expect(slice).toContain("canvas.style.visibility = 'hidden';");
    expect(slice).toContain("canvas.style.opacity = '0';");
  });

  it('10. WebGL canvas becomes visible only during active flyby window', () => {
    expect(wemmbuBlock).toContain("canvas.style.visibility = 'visible';");
    expect(wemmbuBlock).toContain("canvas.style.opacity = '1';");
  });

  it('11. WebGL canvas clears and flushes buffer to transparent after flyby finishes', () => {
    const idx = wemmbuBlock.indexOf('if (flyElapsed < durationSec + 0.6)');
    expect(idx).toBeGreaterThan(0);
    const slice = wemmbuBlock.slice(idx, idx + 420);
    expect(slice).toContain('else {');
    expect(slice).toContain('ctxGl.clearColor(0, 0, 0, 0);');
    expect(slice).toContain('ctxGl.clear(ctxGl.COLOR_BUFFER_BIT | ctxGl.DEPTH_BUFFER_BIT);');
    expect(slice).toContain('ctxGl.flush();');
  });

  it('12. WebGL canvas hides after flyby finishes to stop idle compositor black flashes', () => {
    const idx = wemmbuBlock.indexOf('if (flyElapsed < durationSec + 0.6)');
    const slice = wemmbuBlock.slice(idx, idx + 520);
    expect(slice).toContain("canvas.style.visibility = 'hidden';");
    expect(slice).toContain("canvas.style.opacity = '0';");
  });

  it('13. Cleanup removes webglcontextlost and webglcontextrestored listeners', () => {
    expect(wemmbuBlock).toContain("canvas.removeEventListener('webglcontextlost', onContextLost, false);");
    expect(wemmbuBlock).toContain("canvas.removeEventListener('webglcontextrestored', onContextRestored, false);");
  });

  it('14. Cleanup guards WebGL deletion with !ctxGl.isContextLost()', () => {
    expect(wemmbuBlock).toContain('if (!ctxGl.isContextLost()) {');
  });

  it('15. Cleanup clears and flushes buffer before deleting programs/buffers', () => {
    const idx = wemmbuBlock.indexOf('if (!ctxGl.isContextLost()) {');
    const slice = wemmbuBlock.slice(idx, idx + 220);
    expect(slice).toContain('ctxGl.clearColor(0, 0, 0, 0);');
    expect(slice).toContain('ctxGl.flush();');
  });

  it('16. NuclearFallout only resizes 2D canvas when viewport dimensions actually change', () => {
    expect(falloutBlock).toContain('if (canvas.width !== viewport.width || canvas.height !== viewport.height) {');
  });

  it('17. NuclearFallout does not unconditionally reassign canvas.width on stage change', () => {
    const unconditionalMatches = falloutBlock.match(/^\s*canvas\.width = viewport\.width;$/gm) ?? [];
    expect(unconditionalMatches.length).toBe(1);
    const guardIdx = falloutBlock.indexOf('if (canvas.width !== viewport.width || canvas.height !== viewport.height)');
    const assignIdx = falloutBlock.indexOf('canvas.width = viewport.width;');
    expect(assignIdx).toBeGreaterThan(guardIdx);
    expect(assignIdx - guardIdx).toBeLessThan(90);
  });

  it('18. Act 2 flash stage clamps normalized time t to [0, 1]', () => {
    expect(falloutBlock).toContain('const t = Math.min(1, Math.max(0, elapsed / (CUTSCENE_TIMING.flashMs / 1000)));');
  });

  it('19. Act 1 timing remains exact (pass1DelaySec + pass1FlySec === missileMs/1000)', () => {
    expect(CUTSCENE_TIMING.pass1DelaySec + CUTSCENE_TIMING.pass1FlySec).toBeCloseTo(CUTSCENE_TIMING.missileMs / 1000, 3);
  });

  it('20. Act 3 timing leaves clean flyby window before apex TNT spawns', () => {
    const flyEnd = CUTSCENE_TIMING.pass2DelaySec + CUTSCENE_TIMING.pass2FlySec;
    expect(flyEnd).toBeLessThan(CUTSCENE_TIMING.apexSpawnSec);
    expect(flyEnd + 0.6).toBeLessThanOrEqual(CUTSCENE_TIMING.apexSpawnSec);
  });

  it('21. NuclearFallout mounts hidden WebGL canvas in missile stage', () => {
    const { container, unmount } = render(<NuclearFallout stage="missile" />);
    const canvases = container.querySelectorAll('canvas');
    expect(canvases.length).toBe(2);
    expect((canvases[1] as HTMLCanvasElement).style.visibility).toBe('hidden');
    expect((canvases[1] as HTMLCanvasElement).style.opacity).toBe('0');
    unmount();
  });

  it('22. NuclearFallout mounts hidden WebGL canvases (3D TNT + Wemmbu) in tnt-rain stage', () => {
    const { container, unmount } = render(<NuclearFallout stage="tnt-rain" />);
    const canvases = container.querySelectorAll('canvas');
    expect(canvases.length).toBe(3);
    expect((canvases[1] as HTMLCanvasElement).dataset.testid).toBe('minecraft-tnt-3d');
    expect((canvases[1] as HTMLCanvasElement).style.visibility).toBe('hidden');
    expect((canvases[1] as HTMLCanvasElement).style.opacity).toBe('0');
    expect((canvases[2] as HTMLCanvasElement).style.visibility).toBe('hidden');
    expect((canvases[2] as HTMLCanvasElement).style.opacity).toBe('0');
    unmount();
  });

  it('23. NuclearFallout unmounts WebGL canvas cleanly in flash stage', () => {
    const { container, unmount } = render(<NuclearFallout stage="flash" />);
    expect(container.querySelectorAll('canvas').length).toBe(1);
    unmount();
  });

  it('24. Transition missile -> flash -> tnt-rain -> explosion renders safely without throwing', () => {
    const stages: NukeStage[] = ['missile', 'flash', 'tnt-rain', 'explosion', 'emp-blackout', 'aftermath', 'idle'];
    const { rerender, unmount } = render(<NuclearFallout stage="countdown" />);
    for (const st of stages) {
      expect(() => rerender(<NuclearFallout stage={st} />)).not.toThrow();
    }
    unmount();
  });

  it('25. NuclearFallout keeps no buttons on any cutscene stage', () => {
    const { queryByRole, unmount } = render(<NuclearFallout stage="flash" />);
    expect(queryByRole('button')).toBeNull();
    unmount();
  });

  it('26. NuclearFallout keeps pointer-events-none overlay container', () => {
    const { container, unmount } = render(<NuclearFallout stage="missile" />);
    expect(container.firstElementChild?.className).toContain('pointer-events-none');
    unmount();
  });

  it('27. WemmbuElytraWebGLCanvas preserves both side and bottom presets usage', () => {
    expect(falloutBlock).toContain('key="wemmbu-side"');
    expect(falloutBlock).toContain('key="wemmbu-bottom"');
  });

  it('28. AmbientEffects keeps exact transparent clearColor for Wemmbu overlay', () => {
    expect(wemmbuBlock).toContain('ctxGl.clearColor(0, 0, 0, 0);');
  });

  it('29. AmbientEffects contains zero regex lookbehinds', () => {
    expect(ambientSrc).not.toContain('(?<');
  });

  it('30. src/ strictly keeps 98 files', () => {
    expect(walkFiles(path.join(ROOT, 'src')).length).toBe(98);
  });
});
