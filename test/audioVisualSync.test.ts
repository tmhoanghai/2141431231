import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('Audio-Visual Synchronization on Open & Delete', () => {
  const appSrc = read('src/App.tsx');
  const ambientSrc = read('src/components/AmbientEffects.tsx');

  it('01: App.tsx preloads Hollow Purple MP3 immediately when entering or opening Theme.UNKNOWN', () => {
    expect(appSrc).toContain('const ensureHollowAudioPreloaded = useCallback(');
    expect(appSrc).toContain('audio.preload = \'auto\';');
    expect(appSrc).toContain('audio.load();');
    expect(appSrc).toContain('if (theme === Theme.UNKNOWN) {\n      ensureHollowAudioPreloaded();');
  });

  it('02: App.tsx safely resets audio.currentTime only when readyState >= 1 and passes audioRef to UnlimitedVoidBackground', () => {
    expect(appSrc).toContain('if (audio.readyState >= 1) {\n        audio.currentTime = 0;');
    expect(appSrc).toContain('audioRef={hollowAudioRef}');
  });

  it('03: UnlimitedVoidBackground locks seqTime directly to audio.currentTime with monotonic clamp', () => {
    expect(ambientSrc).toContain('audioRef?: React.RefObject<HTMLAudioElement | null>;');
    expect(ambientSrc).toContain('state.audioLocked = true;');
    expect(ambientSrc).toContain('state.maxSeqTime = Math.max(state.maxSeqTime, audioEl.currentTime);');
    expect(ambientSrc).toContain('state.startTime = now - seqTime * 1000;');
  });

  it('04: UnlimitedVoidBackground holds frame 0 briefly (<= 650ms) while MP3 buffers so visuals never jump ahead', () => {
    expect(ambientSrc).toContain('now - state.bufferingStartNow < 650');
    expect(ambientSrc).toContain('seqTime = 0;');
  });

  it('05: NuclearFallout accepts shared audioCtxRef, pre-bakes detonation buffer, and unlocks on mount/gesture', () => {
    expect(ambientSrc).toContain('audioCtxRef?: React.RefObject<AudioContext | null>;');
    expect(ambientSrc).toContain('const ensureDetonationBuffer = (ctx: AudioContext)');
    expect(ambientSrc).toContain('const runWhenAudioRunning = (fn: (ctx: AudioContext) => void)');
    expect(ambientSrc).toContain("window.addEventListener('pointerdown', unlock");
    expect(ambientSrc).toContain("window.addEventListener('keydown', unlock");
  });

  it('06: App.tsx unlocks shared AudioContext synchronously inside Theme.PIXEL Delete and passes audioCtxRef to NuclearFallout', () => {
    const pixelIdx = appSrc.indexOf('if (theme === Theme.PIXEL)');
    expect(pixelIdx).toBeGreaterThan(-1);
    const slice = appSrc.slice(pixelIdx, pixelIdx + 220);
    expect(slice).toContain('ensureAudioContextRunning();');
    expect(appSrc).toContain('audioCtxRef={audioCtxRef}');
  });

  it('07: UnlimitedVoidBackground still has NO click/keydown listeners (regression guard)', () => {
    const startIdx = ambientSrc.indexOf('// --- UnlimitedVoidBackground');
    const slice = ambientSrc.slice(startIdx);
    expect(slice).not.toContain("addEventListener('click'");
    expect(slice).not.toContain("addEventListener('keydown'");
  });

  it('08: Strictly maintains 98 files under src/', () => {
    const countFiles = (dir: string): number =>
      fs.readdirSync(dir, { withFileTypes: true }).reduce((acc, e) => {
        const full = path.join(dir, e.name);
        return acc + (e.isDirectory() ? countFiles(full) : 1);
      }, 0);
    expect(countFiles(path.join(ROOT, 'src'))).toBe(98);
  });
});
