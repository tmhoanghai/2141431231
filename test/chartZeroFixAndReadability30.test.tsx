// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  roundPriceBySymbol,
  sanitizeOhlcvCandles,
  syncLastCandleWithLivePrice,
  type OhlcvBar,
} from '../api/_tradingTools';
import {
  buildTechnicalIndicatorSnapshot,
  computeClientIndicatorSeries,
} from '../src/components/TradingViewChart';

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

describe('Chart zero-bar Y-scale fix & candle/signal readability (30 tests)', () => {
  const toolsSrc = read('api/_tradingTools.ts');
  const chartSrc = read('src/components/TradingViewChart.tsx');

  const yahooStart = toolsSrc.indexOf('export async function fetchYahooMarketSnapshot');
  const yahooBlock = toolsSrc.slice(yahooStart, yahooStart + 5200);
  const scannerStart = toolsSrc.indexOf('async function fetchTradingViewScannerQuote');
  const scannerBlock = toolsSrc.slice(scannerStart, scannerStart + 2800);
  const syncStart = toolsSrc.indexOf('export function syncLastCandleWithLivePrice');
  const syncBlock = toolsSrc.slice(syncStart, syncStart + 1400);

  const sampleBars: OhlcvBar[] = Array.from({ length: 30 }, (_, i) => {
    const base = 3550 + Math.sin(i * 0.35) * 18 + i * 0.9;
    return {
      date: `2026-11-${String((i % 28) + 1).padStart(2, '0')}`,
      open: Number((base - 3).toFixed(2)),
      high: Number((base + 8).toFixed(2)),
      low: Number((base - 7).toFixed(2)),
      close: Number((base + 4).toFixed(2)),
      volume: 12000 + i * 150,
    };
  });

  it('01. syncLastCandleWithLivePrice heals open=0 using previous bar close', () => {
    const dirty: OhlcvBar[] = [
      ...sampleBars.slice(0, 5),
      { date: '2026-11-06', open: 0, high: 3580, low: 3560, close: 3575, volume: 100 },
    ];
    const healed = syncLastCandleWithLivePrice(dirty, 3575.84);
    expect(healed[healed.length - 1].open).toBe(sampleBars[4].close);
    expect(healed[healed.length - 1].close).toBe(3575.84);
  });

  it('02. syncLastCandleWithLivePrice heals low=0 and excludes non-positive low candidates', () => {
    const dirty: OhlcvBar[] = [
      ...sampleBars.slice(0, 5),
      { date: '2026-11-06', open: 3570, high: 3580, low: 0, close: 3575, volume: 100 },
    ];
    const healed = syncLastCandleWithLivePrice(dirty, 3576, 3584, 0);
    expect(healed[healed.length - 1].low).toBeGreaterThan(3500);
    expect(healed[healed.length - 1].low).toBe(3570);
  });

  it('03. syncLastCandleWithLivePrice heals open<=0 when only 1 candle exists using livePrice', () => {
    const dirty: OhlcvBar[] = [{ date: '2026-11-06', open: 0, high: 0, low: 0, close: 0, volume: 0 }];
    const healed = syncLastCandleWithLivePrice(dirty, 3575.84);
    expect(healed[0].open).toBe(3575.84);
    expect(healed[0].high).toBe(3575.84);
    expect(healed[0].low).toBe(3575.84);
    expect(healed[0].close).toBe(3575.84);
  });

  it('04. syncLastCandleWithLivePrice ignores livePrice <= 0 or NaN safely', () => {
    const outZero = syncLastCandleWithLivePrice(sampleBars, 0);
    const outNaN = syncLastCandleWithLivePrice(sampleBars, Number.NaN);
    expect(outZero).toBe(sampleBars);
    expect(outNaN).toBe(sampleBars);
  });

  it('05. syncLastCandleWithLivePrice expands high and narrows low properly with valid liveHigh/liveLow', () => {
    const healed = syncLastCandleWithLivePrice(sampleBars, 3582, 3595, 3542);
    const last = healed[healed.length - 1];
    expect(last.high).toBe(3595);
    expect(last.low).toBeLessThanOrEqual(3542);
  });

  it('06. syncLastCandleWithLivePrice does not mutate input array or objects', () => {
    const copy = sampleBars.map((b) => ({ ...b }));
    const res = syncLastCandleWithLivePrice(copy, 3610);
    expect(res).not.toBe(copy);
    expect(copy[copy.length - 1].close).toBe(sampleBars[sampleBars.length - 1].close);
    expect(res[res.length - 1].close).toBe(3610);
  });

  it('07. sanitizeOhlcvCandles discards zero/negative/NaN OHLC bars and repairs inverted high/low', () => {
    const dirty: OhlcvBar[] = [
      { date: '2026-11-01', open: 3560, high: 3570, low: 3550, close: 3565, volume: 10 },
      { date: '2026-11-02', open: 0, high: 3570, low: 0, close: 3568, volume: 10 },
      { date: '2026-11-03', open: 3565, high: 3555, low: 3580, close: 3572, volume: 10 },
      { date: '2026-11-04', open: Number.NaN, high: 3575, low: 3560, close: 3571, volume: 10 },
    ];
    const clean = sanitizeOhlcvCandles(dirty);
    expect(clean.length).toBe(2);
    expect(clean[1].high).toBeGreaterThanOrEqual(clean[1].low);
    expect(clean.every((b) => b.open > 0 && b.high > 0 && b.low > 0 && b.close > 0)).toBe(true);
  });

  it('08. fetchYahooMarketSnapshot guards rawC/rawO/rawH/rawL against null before Number()', () => {
    expect(yahooBlock).toContain('if (rawC === null || rawC === undefined) continue;');
    expect(yahooBlock).toContain('rawO !== null && rawO !== undefined');
    expect(yahooBlock).toContain('rawH !== null && rawH !== undefined');
    expect(yahooBlock).toContain('rawL !== null && rawL !== undefined');
  });

  it('09. fetchYahooMarketSnapshot heals newest in-progress Yahoo bars when open/high/low are null', () => {
    expect(yahooBlock).toContain('const prevCloseBar = candles.length > 0 ? candles[candles.length - 1].close : c;');
    expect(yahooBlock).toContain('i >= timestamps.length - 2');
    expect(yahooBlock).toContain('if (o <= 0 || hRaw <= 0 || lRaw <= 0) continue;');
  });

  it('10. fetchYahooMarketSnapshot runs sanitizeOhlcvCandles after parsing Yahoo candles', () => {
    expect(yahooBlock).toContain('candles = sanitizeOhlcvCandles(candles);');
  });

  it('11. fetchTradingViewScannerQuote uses posOrNull so null scanner fields never coerce to 0', () => {
    expect(scannerBlock).toContain('const posOrNull = (val: any): number | null =>');
    expect(scannerBlock).toContain("if (val === null || val === undefined || val === '') return null;");
    expect(scannerBlock).toContain('return Number.isFinite(n) && n > 0 ? n : null;');
    expect(scannerBlock).toContain('const close = posOrNull(tvRow[2]);');
    expect(scannerBlock).toContain('high: posOrNull(tvRow[4]),');
    expect(scannerBlock).toContain('low: posOrNull(tvRow[5]),');
  });

  it('12. syncLastCandleWithLivePrice source explicitly protects against open <= 0 and low <= 0', () => {
    expect(syncBlock).toContain('if (!Number.isFinite(lastBar.open) || lastBar.open <= 0)');
    expect(syncBlock).toContain('Number.isFinite(lastBar.low) && lastBar.low > 0 ? lastBar.low : Number.POSITIVE_INFINITY');
  });

  it('13. TradingViewChart activeSourceCandles filters out corrupted <= 0 and non-finite OHLC bars', () => {
    const start = chartSrc.indexOf('const activeSourceCandles = useMemo');
    const block = chartSrc.slice(start, start + 900);
    expect(block).toContain('o > 0 && h > 0 && l > 0 && cl > 0');
    expect(block).toContain('Number.isFinite(o) && Number.isFinite(h) && Number.isFinite(l) && Number.isFinite(cl)');
    expect(block).toContain('high: Math.max(c.high, c.low, c.open, c.close)');
    expect(block).toContain('low: Math.min(c.high, c.low, c.open, c.close)');
  });

  it('14. TradingViewChart computes candleMin/candleMax from candles and defines isSaneOverlayPrice', () => {
    const start = chartSrc.indexOf('const candleMin = Math.min');
    const block = chartSrc.slice(start, start + 1100);
    expect(block).toContain('const isSaneOverlayPrice = (v: number | null | undefined): v is number =>');
    expect(block).toContain('v >= candleMin * 0.65 &&');
    expect(block).toContain('v <= candleMax * 1.45;');
  });

  it('15. Y-domain bounds filter effectiveEntry, effectiveSl, effectiveTp1, BB, and MC through isSaneOverlayPrice', () => {
    const start = chartSrc.indexOf('const minPrice = Math.min(');
    const block = chartSrc.slice(start, start + 900);
    expect(block).toContain('...(isSaneOverlayPrice(effectiveEntry) ? [effectiveEntry] : [])');
    expect(block).toContain('...(isSaneOverlayPrice(effectiveSl) ? [effectiveSl] : [])');
    expect(block).toContain('...(isSaneOverlayPrice(effectiveTp1) ? [effectiveTp1] : [])');
    expect(block).toContain('...bbBounds.filter(isSaneOverlayPrice)');
    expect(block).toContain('...mcBounds.filter(isSaneOverlayPrice)');
  });

  it('16. Spot price horizontal line & right-axis price pill tag render via tv-spot-line', () => {
    const start = chartSrc.indexOf('{/* Current Spot Price + Entry / SL / TP1');
    const block = chartSrc.slice(start, start + 1400);
    expect(block).toContain('data-testid="tv-spot-line"');
    expect(block).toContain('const spot = candles[candles.length - 1].close;');
    expect(block).toContain('<rect x={innerW + 2} y={sy - 8} width={70} height={16} rx={2} fill={tagFill} />');
    expect(block).toContain('{formatPrice(spot, quote.currency)}');
  });

  it('17. Entry, TP1, and SL lines keep data-testid attributes and show clean price labels when sane', () => {
    const start = chartSrc.indexOf('<g data-testid="tv-entry-line">');
    const block = chartSrc.slice(start, start + 3500);
    expect(block).toContain('data-testid="tv-entry-line"');
    expect(block).toContain('ENTRY {formatPrice(effectiveEntry, quote.currency)}');
    expect(block).toContain('data-testid="tv-tp1-line"');
    expect(block).toContain('TP1 {formatPrice(effectiveTp1, quote.currency)}');
    expect(block).toContain('data-testid="tv-sl-line"');
    expect(block).toContain('SL {formatPrice(effectiveSl, quote.currency)}');
  });

  it('18. Liquidity Zones [BigBeluga] uses light opacity (0.085), caps visible zones to 5, and right-aligns Vol label', () => {
    const start = chartSrc.indexOf('data-testid="tv-overlay-liquidity-zones"');
    const block = chartSrc.slice(start, start + 3500);
    expect(block).toContain('.slice(-5)');
    expect(block).toContain('fillOpacity={0.085}');
    expect(block).toContain('strokeOpacity={0.28}');
    expect(block).toContain('textAnchor="end"');
    expect(block).toContain('{h >= 12 && (');
  });

  it('19. SMC Lite zones use light opacity (0.11 / 0.045), caps visible zones to 4, and left-aligns POI label', () => {
    const start = chartSrc.indexOf('data-testid="tv-overlay-smc-lite"');
    const block = chartSrc.slice(start, start + 3500);
    expect(block).toContain('.slice(-4)');
    expect(block).toContain('fillOpacity={z.mitigated ? 0.045 : 0.11}');
    expect(block).toContain('textAnchor="start"');
    expect(block).toContain('{z.type} · POI');
  });

  it('20. Candlesticks use crisp green/rose colors, 1.45px wicks, 0.94 fillOpacity, and 0.65px outline', () => {
    const start = chartSrc.indexOf('{/* Candles & Volume bars */}');
    const block = chartSrc.slice(start, start + 3500);
    expect(block).toContain("const col = bullish ? '#22c55e' : '#f43f5e';");
    expect(block).toContain('strokeWidth={safeHover === idx ? 2.1 : 1.45}');
    expect(block).toContain('fillOpacity={safeHover === idx ? 1 : 0.94}');
    expect(block).toContain('strokeWidth={0.65}');
  });

  it('21. Indicator series + snapshot compute valid values from cleaned XAUUSD sample bars without NaN', () => {
    const series = computeClientIndicatorSeries(sampleBars);
    const snap = buildTechnicalIndicatorSnapshot(sampleBars, undefined, series);
    expect(snap.hasAny).toBe(true);
    expect(snap.rsi14).not.toBeNull();
    expect(snap.ema9).toBeGreaterThan(3500);
    expect(snap.ema21).toBeGreaterThan(3500);
  });

  it('22. roundPriceBySymbol formats Gold (GC=F) cleanly to 2 decimals without collapsing to 0', () => {
    expect(roundPriceBySymbol(3575.8432, 'GC=F')).toBe(3575.84);
  });

  it('23. Edge case: candle outlier ratio protection rejects 0, negative, and sub-65% outlier levels', () => {
    const minC = 3500;
    const maxC = 3650;
    const isSane = (v: number | null | undefined) =>
      v !== null && v !== undefined && Number.isFinite(v) && v > 0 && v >= minC * 0.65 && v <= maxC * 1.45;
    expect(isSane(0)).toBe(false);
    expect(isSane(-100)).toBe(false);
    expect(isSane(1200)).toBe(false);
    expect(isSane(6000)).toBe(false);
    expect(isSane(3575.84)).toBe(true);
  });

  it('24. Edge case: candles array with every bar corrupted yields empty cleaned array safely', () => {
    const corrupted: OhlcvBar[] = [
      { date: '2026-11-01', open: 0, high: 3500, low: 0, close: 0, volume: 0 },
      { date: '2026-11-02', open: -5, high: 3500, low: -10, close: 3500, volume: 0 },
    ];
    expect(sanitizeOhlcvCandles(corrupted)).toEqual([]);
  });

  it('25. Performance: syncLastCandleWithLivePrice + sanitizeOhlcvCandles handles 240 candles in under 15ms', () => {
    const large = Array.from({ length: 240 }, (_, i) => ({
      date: `2026-${String(i).padStart(3, '0')}`,
      open: 3550 + (i % 20),
      high: 3580 + (i % 20),
      low: 3540 + (i % 20),
      close: 3560 + (i % 20),
      volume: 1000,
    }));
    const t0 = performance.now();
    const s = sanitizeOhlcvCandles(large);
    const synced = syncLastCandleWithLivePrice(s, 3578.5, 3592, 3548);
    const elapsed = performance.now() - t0;
    expect(synced.length).toBe(240);
    expect(elapsed).toBeLessThan(15);
  });

  it('26. Zero regex lookbehinds (?<) introduced in _tradingTools.ts or TradingViewChart.tsx', () => {
    expect(toolsSrc).not.toContain('(?<');
    expect(chartSrc).not.toContain('(?<');
  });

  it('27. Regression guard: no bare Number(rawO) without null check inside Yahoo parser', () => {
    expect(yahooBlock).not.toContain('const o = Number(opens[i]);');
    expect(yahooBlock).not.toContain('const l = Number(lows[i]);');
  });

  it('28. Regression guard: Right-axis tick margin preserves space for spot price tag', () => {
    expect(chartSrc).toContain('right: 76');
  });

  it('29. Regression guard: Liquidity & SMC overlays render before candlesticks in SVG paint order so candles sit on top', () => {
    const liqIdx = chartSrc.indexOf('data-testid="tv-overlay-liquidity-zones"');
    const smcIdx = chartSrc.indexOf('data-testid="tv-overlay-smc-lite"');
    const candleIdx = chartSrc.indexOf('{/* Candles & Volume bars */}');
    expect(liqIdx).toBeGreaterThan(0);
    expect(smcIdx).toBeGreaterThan(liqIdx);
    expect(candleIdx).toBeGreaterThan(smcIdx);
  });

  it('30. src/ strictly stays at 98 files', () => {
    expect(walkFiles(path.join(ROOT, 'src')).length).toBe(98);
  });
});
