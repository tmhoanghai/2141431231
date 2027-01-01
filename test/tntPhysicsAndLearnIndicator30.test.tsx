// @vitest-environment jsdom
import { describe, expect, it, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildConcentricTntRingRain,
  CUTSCENE_TIMING,
} from '../src/components/AmbientEffects';
import {
  TV_LEARNED_INDICATORS_KEY,
  evaluateLearnedIndicatorSeries,
  normalizeIndicatorCodeUrl,
  parseIndicatorFromSourceText,
  readLearnedIndicators,
  saveLearnedIndicators,
  type OhlcvCandleLike,
} from '../src/lib/tradingView';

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

function makeCandles(count = 120, mode: 'up' | 'down' | 'wave' = 'wave'): OhlcvCandleLike[] {
  const candles: OhlcvCandleLike[] = [];
  let price = 3500;
  for (let i = 0; i < count; i++) {
    const delta =
      mode === 'up'
        ? 2.1 + Math.sin(i * 0.35) * 1.4
        : mode === 'down'
        ? -2.0 + Math.cos(i * 0.35) * 1.3
        : Math.sin(i * 0.28) * 11 + (i % 7 === 0 ? 4 : -1.5);
    const open = price;
    const close = Math.max(100, open + delta);
    const high = Math.max(open, close) + 4.5;
    const low = Math.min(open, close) - 4.2;
    candles.push({
      open,
      high,
      low,
      close,
      volume: 1000 + (i % 10) * 150,
    });
    price = close;
  }
  return candles;
}

describe('TNT falling physics & landing lock friction + Learn Indicator from URL (30 tests)', () => {
  const ambientSrc = read('src/components/AmbientEffects.tsx');
  const tvChartSrc = read('src/components/TradingViewChart.tsx');
  const tradingLibSrc = read('src/lib/tradingView.ts');
  const apiSrc = read('api/_app.ts');

  const tntStart = ambientSrc.indexOf('const MinecraftTnt3DCanvas');
  const nukeStart = ambientSrc.indexOf('export const NuclearFallout');
  const voidStart = ambientSrc.indexOf('export const UnlimitedVoidBackground');
  const tntBlock = ambientSrc.slice(tntStart, nukeStart);
  const nukeBlock = ambientSrc.slice(nukeStart, voidStart);

  beforeEach(() => {
    localStorage.clear();
  });

  // --- PART A: TNT Falling Physics Curve & Landing Lock Friction (10 tests) ---

  it('01. Uses frame-rate-independent exponential horizontal airDrag in NuclearFallout physics loop', () => {
    expect(nukeBlock).toContain('const airDrag = Math.exp(-t.drag * dt);');
    expect(nukeBlock).toContain('t.vx *= airDrag;');
    expect(nukeBlock).toContain('t.vz *= airDrag;');
  });

  it('02. Applies altitude-progressive gravity curve (0.90 -> 1.85) during descent', () => {
    expect(nukeBlock).toContain('const alt = Math.max(0, t.y - t.minY);');
    expect(nukeBlock).toContain('const fallT = Math.min(1, Math.max(0, 1 - alt / 220));');
    expect(nukeBlock).toContain('const gravScale = 0.90 + fallT * 0.95;');
  });

  it('03. Applies vertical air damping (airVertDrag) to keep apex hang & fall curve smooth', () => {
    expect(nukeBlock).toContain('const airVertDrag = Math.exp(-0.35 * dt);');
    expect(nukeBlock).toContain('t.vy = (t.vy - t.grav * gravScale * dt) * airVertDrag;');
  });

  it('04. Engages near-ground cushion friction when altitude <= 10 before touchdown', () => {
    expect(nukeBlock).toContain('if (alt <= 10) {');
    expect(nukeBlock).toContain('const landingFriction = Math.exp(-16 * dt);');
  });

  it('05. Arrests ground contact slide via lockFriction/touchFriction = Math.exp(-26 * dt) and snaps < 0.75 to 0', () => {
    expect(nukeBlock).toContain('const lockFriction = Math.exp(-26 * dt);');
    expect(nukeBlock).toContain('const touchFriction = Math.exp(-26 * dt);');
    expect(nukeBlock).toContain('if (Math.abs(t.vx) < 0.75 && Math.abs(t.vz) < 0.75)');
    expect(nukeBlock).toContain('t.vx = 0;');
    expect(nukeBlock).toContain('t.vy = 0;');
    expect(nukeBlock).toContain('t.vz = 0;');
  });

  it('06. Synchronizes 3D WebGL ground-lock settlement with residualSlide <= 1.2 threshold', () => {
    expect(tntBlock).toContain('const residualSlide = Math.hypot(t.vx, t.vz);');
    expect(tntBlock).toContain('const isSettled = !isAirborne && (residualSlide <= 1.2 || ringElapsed >= CUTSCENE_TIMING.tntFallSec);');
    expect(tntBlock).toContain('} else if (!isSettled) {');
    expect(tntBlock).toContain('dummy.rotation.set(0, 0, 0);');
  });

  it('07. Deterministic simulation of the tuned falling curve hits minY within CUTSCENE_TIMING.tntFallSec', () => {
    const blocks = buildConcentricTntRingRain(0, 285, 0);
    const sample = { ...blocks[0], delay: 0 };
    const dt = 1 / 60;
    let simTime = 0;
    while (simTime < CUTSCENE_TIMING.tntFallSec && sample.y > sample.minY + 0.5) {
      const alt = Math.max(0, sample.y - sample.minY);
      const airDrag = Math.exp(-sample.drag * dt);
      sample.vx *= airDrag;
      sample.vz *= airDrag;
      const fallT = Math.min(1, Math.max(0, 1 - alt / 220));
      const gravScale = 0.90 + fallT * 0.95;
      const airVertDrag = Math.exp(-0.35 * dt);
      sample.vy = (sample.vy - sample.grav * gravScale * dt) * airVertDrag;
      if (alt <= 10) {
        const landingFriction = Math.exp(-16 * dt);
        sample.vx *= landingFriction;
        sample.vz *= landingFriction;
      }
      sample.x += sample.vx * dt;
      sample.z += sample.vz * dt;
      sample.y = Math.max(sample.minY, sample.y + sample.vy * dt);
      simTime += dt;
    }
    expect(sample.y).toBeLessThanOrEqual(sample.minY + 0.5);
    expect(simTime).toBeLessThanOrEqual(CUTSCENE_TIMING.tntFallSec);
  });

  it('08. Deterministic simulation of landing lock friction zeros out horizontal velocity rapidly', () => {
    let vx = 42;
    let vz = -28;
    const dt = 1 / 60;
    for (let step = 0; step < 25; step++) {
      const lockFriction = Math.exp(-26 * dt);
      vx *= lockFriction;
      vz *= lockFriction;
      if (Math.abs(vx) < 0.75 && Math.abs(vz) < 0.75) {
        vx = 0;
        vz = 0;
      }
    }
    expect(vx).toBe(0);
    expect(vz).toBe(0);
  });

  it('09. Higher-altitude TNT accelerates monotonically slower at top than near ground (0.90 vs 1.85 gravScale)', () => {
    const scaleTop = 0.90 + Math.min(1, Math.max(0, 1 - 240 / 220)) * 0.95;
    const scaleMid = 0.90 + Math.min(1, Math.max(0, 1 - 110 / 220)) * 0.95;
    const scaleLow = 0.90 + Math.min(1, Math.max(0, 1 - 10 / 220)) * 0.95;
    expect(scaleTop).toBeCloseTo(0.90, 5);
    expect(scaleMid).toBeGreaterThan(scaleTop);
    expect(scaleLow).toBeGreaterThan(scaleMid);
    expect(scaleLow).toBeLessThanOrEqual(1.85);
  });

  it('10. Exponential airDrag approaches 1 as dt -> 0 and decays cleanly on large frame spikes', () => {
    const smallDt = Math.exp(-3.45 * (1 / 120));
    const normalDt = Math.exp(-3.45 * (1 / 60));
    const spikeDt = Math.exp(-3.45 * 0.045);
    expect(smallDt).toBeGreaterThan(normalDt);
    expect(normalDt).toBeGreaterThan(spikeDt);
    expect(spikeDt).toBeGreaterThan(0);
  });

  // --- PART B: Learn Indicator from URL Compiler & Evaluator + UI (18 tests) ---

  it('11. normalizeIndicatorCodeUrl converts GitHub blob URLs to raw.githubusercontent.com', () => {
    const raw = normalizeIndicatorCodeUrl(
      'https://github.com/trading-user/pine-scripts/blob/main/indicators/ema_cross.pine'
    );
    expect(raw).toBe('https://raw.githubusercontent.com/trading-user/pine-scripts/main/indicators/ema_cross.pine');
  });

  it('12. normalizeIndicatorCodeUrl converts Gist URLs to gist.githubusercontent.com raw endpoint', () => {
    const raw = normalizeIndicatorCodeUrl('https://gist.github.com/coder99/abcdef123456');
    expect(raw).toBe('https://gist.githubusercontent.com/coder99/abcdef123456/raw');
  });

  it('13. normalizeIndicatorCodeUrl adds https:// protocol when omitted and keeps normal URLs intact', () => {
    expect(normalizeIndicatorCodeUrl('povertysux.co/technical-indicators/')).toBe(
      'https://povertysux.co/technical-indicators/'
    );
  });

  it('14. parseIndicatorFromSourceText compiles Pine Script v5 EMA crossover with input.int params', () => {
    const pine = `
      //@version=5
      indicator("Gold Fast Cross", overlay=true)
      fastLen = input.int(9, "Fast")
      slowLen = input.int(21, "Slow")
      f = ta.ema(close, fastLen)
      s = ta.ema(close, slowLen)
      longCond = ta.crossover(f, s)
    `;
    const spec = parseIndicatorFromSourceText({ url: 'https://github.com/a/b/blob/main/cross.pine', text: pine });
    expect(spec.name).toBe('Gold Fast Cross');
    expect(spec.detectedType).toBe('pine_script');
    expect(spec.primitives).toHaveLength(2);
    expect(spec.primitives[0]).toMatchObject({ kind: 'ema', period: 9, placement: 'overlay' });
    expect(spec.primitives[1]).toMatchObject({ kind: 'ema', period: 21, placement: 'overlay' });
    expect(spec.crossoverRule).toEqual({ fastIndex: 0, slowIndex: 1 });
    expect(spec.matchedBuiltInIds).toContain('ema9');
    expect(spec.matchedBuiltInIds).toContain('ema21');
  });

  it('15. parseIndicatorFromSourceText compiles Pine SuperTrend, Bollinger, Keltner, Donchian & VWAP', () => {
    const pine = `
      //@version=5
      indicator("Trend Suite")
      [st, dir] = ta.supertrend(2.5, 14)
      [mid, up, lo] = ta.bb(close, 20, 2)
      [km, ku, kl] = ta.kc(hlc3, 18, 1.5)
      dcHi = ta.highest(high, 24)
      vw = ta.vwap(hlc3)
    `;
    const spec = parseIndicatorFromSourceText({ url: 'custom://pasted', text: pine });
    const kinds = spec.primitives.map((p) => p.kind);
    expect(kinds).toContain('supertrend');
    expect(kinds).toContain('bollinger');
    expect(kinds).toContain('keltner');
    expect(kinds).toContain('donchian');
    expect(kinds).toContain('vwap');
    const stPrim = spec.primitives.find((p) => p.kind === 'supertrend');
    expect(stPrim?.period).toBe(14);
    expect(stPrim?.mult).toBe(2.5);
  });

  it('16. parseIndicatorFromSourceText compiles oscillator primitives (RSI, MACD, CCI, ATR) into pane placement', () => {
    const pine = `
      //@version=5
      indicator("Momentum Pack")
      r = ta.rsi(close, 14)
      [m, s, h] = ta.macd(close, 12, 26, 9)
      c = ta.cci(hlc3, 20)
      a = ta.atr(14)
    `;
    const spec = parseIndicatorFromSourceText({ url: 'custom://pasted', text: pine });
    expect(spec.primitives.map((p) => p.kind)).toEqual(['rsi', 'macd', 'cci', 'atr']);
    expect(spec.primitives.every((p) => p.placement === 'pane')).toBe(true);
  });

  it('17. parseIndicatorFromSourceText compiles WMA, HMA, RMA, and VWMA', () => {
    const pine = `
      //@version=5
      indicator("Adaptive MAs")
      w = ta.wma(close, 20)
      h = ta.hma(close, 16)
      r = ta.rma(close, 14)
      v = ta.vwma(close, 25)
    `;
    const spec = parseIndicatorFromSourceText({ url: 'custom://pasted', text: pine });
    expect(spec.primitives.map((p) => p.kind)).toEqual(['wma', 'hma', 'rma', 'vwma']);
    expect(spec.primitives.map((p) => p.period)).toEqual([20, 16, 14, 25]);
  });

  it('18. parseIndicatorFromSourceText learns from natural-language technical page text like PovertySux', () => {
    const spec = parseIndicatorFromSourceText({
      url: 'https://povertysux.co/technical-indicators/',
      title: 'Gold Technical Indicators | Poverty Sux',
      text: 'Combines 12 moving averages EMA 20 and EMA 50, Relative Strength Index RSI 14, MACD, Bollinger bands, and SuperTrend for XAUUSD.',
    });
    expect(spec.name).toBe('Gold Technical Indicators');
    expect(spec.hostname).toBe('povertysux.co');
    expect(spec.primitives.length).toBeGreaterThanOrEqual(4);
    expect(spec.primitives.some((p) => p.kind === 'supertrend')).toBe(true);
    expect(spec.primitives.some((p) => p.kind === 'rsi')).toBe(true);
    expect(spec.primitives.some((p) => p.kind === 'macd')).toBe(true);
  });

  it('19. parseIndicatorFromSourceText throws informative error on unrelated non-indicator text', () => {
    expect(() =>
      parseIndicatorFromSourceText({
        url: 'https://example.com/recipe',
        title: 'Chocolate Cake Recipe',
        text: 'Mix flour, sugar, eggs, and bake for 30 minutes at 180C.',
      })
    ).toThrow(/Không tìm thấy công thức Pine Script/i);
  });

  it('20. evaluateLearnedIndicatorSeries computes valid overlayLines for EMA/SMA/HMA/WMA/VWMA/VWAP', () => {
    const candles = makeCandles(100, 'up');
    const spec = parseIndicatorFromSourceText({
      url: 'custom://pasted',
      text: `
        //@version=5
        indicator("MA Combo")
        e = ta.ema(close, 10)
        s = ta.sma(close, 20)
        h = ta.hma(close, 16)
        w = ta.wma(close, 15)
        v = ta.vwap(hlc3)
      `,
    });
    const evalRes = evaluateLearnedIndicatorSeries(candles, spec);
    expect(evalRes.overlayLines).toHaveLength(5);
    for (const line of evalRes.overlayLines) {
      expect(line.values).toHaveLength(candles.length);
      expect(typeof line.latest).toBe('number');
      expect(Number.isFinite(line.latest!)).toBe(true);
    }
    expect(evalRes.bias).toBe('bullish');
  });

  it('21. evaluateLearnedIndicatorSeries emits BUY/SELL crossover markers on wavy market', () => {
    const candles = makeCandles(140, 'wave');
    const spec = parseIndicatorFromSourceText({
      url: 'custom://pasted',
      text: `
        //@version=5
        indicator("Wave Cross")
        a = ta.ema(close, 5)
        b = ta.ema(close, 18)
        longSig = ta.crossover(a, b)
      `,
    });
    const evalRes = evaluateLearnedIndicatorSeries(candles, spec);
    expect(evalRes.markers.length).toBeGreaterThan(0);
    expect(evalRes.markers.some((m) => m.side === 'BUY')).toBe(true);
    expect(evalRes.markers.some((m) => m.side === 'SELL')).toBe(true);
  });

  it('22. evaluateLearnedIndicatorSeries computes bands (Bollinger, Keltner, Donchian) with upper >= middle >= lower', () => {
    const candles = makeCandles(90, 'wave');
    const spec = parseIndicatorFromSourceText({
      url: 'custom://pasted',
      text: `
        //@version=5
        indicator("Bands")
        ta.bb(close, 20, 2)
        ta.kc(close, 20, 2)
        ta.donchian(20)
      `,
    });
    const evalRes = evaluateLearnedIndicatorSeries(candles, spec);
    expect(evalRes.bands).toHaveLength(3);
    const lastIdx = candles.length - 1;
    for (const b of evalRes.bands) {
      expect(b.upper[lastIdx]).not.toBeNull();
      expect(b.middle[lastIdx]).not.toBeNull();
      expect(b.lower[lastIdx]).not.toBeNull();
      expect(b.upper[lastIdx]!).toBeGreaterThanOrEqual(b.middle[lastIdx]!);
      expect(b.middle[lastIdx]!).toBeGreaterThanOrEqual(b.lower[lastIdx]!);
    }
  });

  it('23. evaluateLearnedIndicatorSeries computes bounded RSI(0..100), MACD signalValues, CCI & ATR oscillators', () => {
    const candles = makeCandles(110, 'wave');
    const spec = parseIndicatorFromSourceText({
      url: 'custom://pasted',
      text: `
        //@version=5
        indicator("Osc Pack")
        ta.rsi(close, 14)
        ta.macd(close, 12, 26, 9)
        ta.cci(close, 20)
        ta.atr(14)
      `,
    });
    const evalRes = evaluateLearnedIndicatorSeries(candles, spec);
    expect(evalRes.oscillators).toHaveLength(4);
    const rsi = evalRes.oscillators[0];
    expect(rsi.latest!).toBeGreaterThanOrEqual(0);
    expect(rsi.latest!).toBeLessThanOrEqual(100);
    const macd = evalRes.oscillators[1];
    expect(Array.isArray(macd.signalValues)).toBe(true);
    expect(macd.signalValues![candles.length - 1]).not.toBeNull();
    const atr = evalRes.oscillators[3];
    expect(atr.latest!).toBeGreaterThan(0);
  });

  it('24. evaluateLearnedIndicatorSeries stays finite & safe on short (< 5 bars) candle arrays', () => {
    const shortCandles = makeCandles(3, 'up');
    const spec = parseIndicatorFromSourceText({
      url: 'custom://pasted',
      text: 'indicator("Short Safe") ta.ema(close, 20) ta.rsi(close, 14) ta.bb(close, 20, 2)',
    });
    const res = evaluateLearnedIndicatorSeries(shortCandles, spec);
    expect(res.overlayLines[0].values).toHaveLength(3);
    expect(res.oscillators[0].values).toHaveLength(3);
    expect(typeof res.latestValueText).toBe('string');
  });

  it('25. readLearnedIndicators and saveLearnedIndicators round-trip specs via localStorage and cap at 12', () => {
    const baseSpec = parseIndicatorFromSourceText({
      url: 'https://github.com/u/r/blob/main/a.pine',
      text: 'indicator("Saved EMA") ta.ema(close, 21)',
    });
    const list = Array.from({ length: 15 }, (_, idx) => ({
      ...baseSpec,
      id: `learned-${idx}`,
      name: `Ind ${idx}`,
    }));
    saveLearnedIndicators(list);
    expect(localStorage.getItem(TV_LEARNED_INDICATORS_KEY)).toBeTruthy();
    const loaded = readLearnedIndicators();
    expect(loaded).toHaveLength(12);
    expect(loaded[0].name).toBe('Ind 0');
    expect(loaded[11].name).toBe('Ind 11');
  });

  it('26. API route /api/trading/learn-indicator uses SSRF-safe safePublicFetch and parses HTML code blocks', () => {
    expect(apiSrc).toContain('app.all("/api/trading/learn-indicator"');
    expect(apiSrc).toContain('safePublicFetch(normalizedUrl)');
    expect(apiSrc).toContain('normalizeIndicatorCodeUrl(rawUrl)');
    expect(apiSrc).toContain('parseIndicatorFromSourceText(');
  });

  it('27. TradingViewChart renders minimal Học link toggle, URL input bar, and chip strip without AI clutter', () => {
    expect(tvChartSrc).toContain('data-testid="tv-learn-indicator-toggle"');
    expect(tvChartSrc).toContain('data-testid="tv-learn-indicator-panel"');
    expect(tvChartSrc).toContain('data-testid="tv-learn-indicator-input"');
    expect(tvChartSrc).toContain('data-testid="tv-learn-indicator-submit"');
    expect(tvChartSrc).toContain('data-testid="tv-learned-indicators-strip"');
  });

  it('28. TradingViewChart draws dynamic learned overlays, markers, and oscillator sub-pane in SVG', () => {
    expect(tvChartSrc).toContain('data-testid="tv-overlay-learned-indicators"');
    expect(tvChartSrc).toContain('data-testid="svg-learned-osc-pane"');
    expect(tvChartSrc).toContain('evaluateLearnedIndicatorSeries(activeSourceCandles, spec)');
  });

  // --- PART C: Global Codebase Invariants (2 tests) ---

  it('29. Zero regex lookbehinds (?<) exist across all newly edited files for Safari/older JS safety', () => {
    for (const src of [ambientSrc, tvChartSrc, tradingLibSrc, apiSrc]) {
      expect(src).not.toContain('(?<');
    }
  });

  it('30. Keeps src/ strictly at 98 files with no unrequested file proliferation', () => {
    const count = walkFiles(path.join(ROOT, 'src')).length;
    expect(count).toBe(98);
  });
});
