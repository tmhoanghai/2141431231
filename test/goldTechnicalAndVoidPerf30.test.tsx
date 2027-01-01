// @vitest-environment jsdom
import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildGoldEaSignalFeed,
  computeGoldClassicPivots,
  computeGoldConfidenceAndProbability,
  computeGoldMovingAverages12,
  computeGoldTechnicalIndicators12,
  computeGoldTechnicalSuite,
  computeGoldTimeframeTechnical,
  isGoldTradingSymbol,
  resampleOhlcvBars,
  scoreGoldVotes,
  type GoldOhlcvInput,
} from '../src/lib/tradingView';
import { TradingViewChart } from '../src/components/TradingViewChart';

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

function makeTrendBars(count: number, start: number, step: number, spread = 4): GoldOhlcvInput[] {
  const bars: GoldOhlcvInput[] = [];
  for (let i = 0; i < count; i++) {
    const wave = Math.sin(i * 0.45) * (spread * 0.35);
    const open = start + i * step + wave * 0.5;
    const close = start + (i + 1) * step + wave;
    const high = Math.max(open, close) + spread * 0.6;
    const low = Math.min(open, close) - spread * 0.6;
    bars.push({ date: `2026-12-${String((i % 28) + 1).padStart(2, '0')}`, open, high, low, close, volume: 1000 + i * 5 });
  }
  return bars;
}

describe('Gold (XAUUSD) 12-Indicator Suite & ??? Theme Load Optimization (30 tests)', () => {
  const tvSrc = read('src/components/TradingViewChart.tsx');
  const ambientSrc = read('src/components/AmbientEffects.tsx');
  const appApiSrc = read('api/_app.ts');
  const toolsSrc = read('api/_tradingTools.ts');

  const voidStart = ambientSrc.indexOf('export const UnlimitedVoidBackground');
  const voidEnd = ambientSrc.indexOf('export const SHADER_MOON_PATTERN');
  const voidBlock = ambientSrc.slice(voidStart, voidEnd);

  const upBars = makeTrendBars(220, 3200, 1.8, 5);
  const downBars = makeTrendBars(220, 3900, -1.8, 5);

  it('01. isGoldTradingSymbol recognizes all standard gold tickers and rejects non-gold', () => {
    expect(isGoldTradingSymbol('OANDA:XAUUSD')).toBe(true);
    expect(isGoldTradingSymbol('XAUUSD')).toBe(true);
    expect(isGoldTradingSymbol('GC=F')).toBe(true);
    expect(isGoldTradingSymbol('GOLD')).toBe(true);
    expect(isGoldTradingSymbol('PAXGUSDT')).toBe(true);
    expect(isGoldTradingSymbol('NASDAQ:NVDA')).toBe(false);
    expect(isGoldTradingSymbol('BINANCE:BTCUSDT')).toBe(false);
  });

  it('02. resampleOhlcvBars aggregates 15m -> 30m OHLCV accurately', () => {
    const resampled = resampleOhlcvBars(
      [
        { open: 10, high: 15, low: 8, close: 12, volume: 100 },
        { open: 12, high: 19, low: 9, close: 17, volume: 150 },
      ],
      2
    );
    expect(resampled).toHaveLength(1);
    expect(resampled[0]).toMatchObject({ open: 10, high: 19, low: 8, close: 17, volume: 250 });
  });

  it('03. computeGoldMovingAverages12 returns exactly 12 SMA/EMA rows (5,10,20,50,100,200)', () => {
    const ma = computeGoldMovingAverages12(upBars);
    expect(ma.rows).toHaveLength(12);
    expect(ma.buy + ma.neutral + ma.sell).toBe(12);
    expect(ma.rating).toBe('Strong Buy');
    expect(ma.rows.map((r) => r.id)).toEqual([
      'sma5', 'ema5', 'sma10', 'ema10', 'sma20', 'ema20',
      'sma50', 'ema50', 'sma100', 'ema100', 'sma200', 'ema200',
    ]);
  });

  it('04. computeGoldMovingAverages12 detects Strong Sell on clear downtrend', () => {
    const ma = computeGoldMovingAverages12(downBars);
    expect(ma.sell).toBe(12);
    expect(ma.rating).toBe('Strong Sell');
  });

  it('05. computeGoldTechnicalIndicators12 returns all 12 PovertySux indicators', () => {
    const ind = computeGoldTechnicalIndicators12(upBars);
    expect(ind.rows).toHaveLength(12);
    expect(ind.rows.map((r) => r.id)).toEqual([
      'rsi14', 'stoch96', 'stochRsi14', 'macd1226', 'adx14', 'williams14',
      'cci14', 'atr14', 'highsLows14', 'uo71428', 'roc14', 'bullBear13',
    ]);
  });

  it('06. ATR(14) reports volatility only and never counts as a Buy/Sell vote', () => {
    const ind = computeGoldTechnicalIndicators12(upBars);
    const atr = ind.rows.find((r) => r.id === 'atr14');
    expect(atr?.countsAsVote).toBe(false);
    expect(['High Volatility', 'Less Volatility']).toContain(atr?.signal);
  });

  it('07. Overbought/Oversold readings are excluded from directional vote totals', () => {
    const ind = computeGoldTechnicalIndicators12(upBars);
    const counted = ind.counts.buy + ind.counts.neutral + ind.counts.sell;
    expect(counted + ind.counts.overbought + ind.counts.oversold).toBe(11);
  });

  it('08. scoreGoldVotes implements exact 2:1 Strong Buy / Strong Sell threshold', () => {
    expect(scoreGoldVotes(8, 1)).toBe('Strong Buy');
    expect(scoreGoldVotes(6, 4)).toBe('Buy');
    expect(scoreGoldVotes(4, 4)).toBe('Neutral');
    expect(scoreGoldVotes(3, 5)).toBe('Sell');
    expect(scoreGoldVotes(1, 9)).toBe('Strong Sell');
  });

  it('09. computeGoldClassicPivots calculates exact S2, S1, Pivot, R1, R2', () => {
    const p = computeGoldClassicPivots({ open: 3570, high: 3590, low: 3566, close: 3579 });
    expect(p).not.toBeNull();
    expect(p!.pivot).toBeCloseTo(3578.33, 2);
    expect(p!.r1).toBeCloseTo(3590.67, 2);
    expect(p!.s1).toBeCloseTo(3566.67, 2);
    expect(p!.r2).toBeCloseTo(3602.33, 2);
    expect(p!.s2).toBeCloseTo(3554.33, 2);
  });

  it('10. 15-minute prediction card is retired (No call, no confidence, no probability)', () => {
    const suite = computeGoldTechnicalSuite({
      tfBars: { '15m': upBars, '1h': upBars, '1d': upBars, '1w': upBars },
      spot: upBars[upBars.length - 1].close,
      updatedAtIso: '2026-12-31T15:35:00.000Z',
    });
    const m15 = suite.predictions.find((p) => p.timeframe === '15m');
    expect(m15?.direction).toBe('No call');
    expect(m15?.retired).toBe(true);
    expect(m15?.confidence).toBeNull();
    expect(m15?.modelProbabilityPct).toBeNull();
  });

  it('11. 1-hour agreement rule forces Wait when 5h and Daily disagree', () => {
    const suite = computeGoldTechnicalSuite({
      tfBars: { '15m': upBars, '1h': upBars, '5h': downBars, '1d': downBars, '1w': downBars },
      spot: upBars[upBars.length - 1].close,
      updatedAtIso: '2026-12-31T15:35:00.000Z',
    });
    const h1 = suite.predictions.find((p) => p.timeframe === '1h');
    expect(h1?.direction).toBe('Wait');
    expect(h1?.confidence).toBe('Low');
    expect(h1?.modelProbabilityPct).toBe(50);
  });

  it('12. 1-hour Buy is allowed when 5h and Daily both agree Buy', () => {
    const suite = computeGoldTechnicalSuite({
      tfBars: { '15m': upBars, '1h': upBars, '5h': upBars, '1d': upBars, '1w': upBars },
      spot: upBars[upBars.length - 1].close,
      updatedAtIso: '2026-12-31T15:35:00.000Z',
    });
    const h1 = suite.predictions.find((p) => p.timeframe === '1h');
    expect(h1?.direction).toBe('Buy');
    expect(h1?.modelProbabilityPct).toBeGreaterThanOrEqual(50);
    expect(h1?.modelProbabilityPct).toBeLessThanOrEqual(85);
  });

  it('13. Model probability formula strictly clamps to 50%..85%', () => {
    const reading = computeGoldTimeframeTechnical('30m', upBars);
    const scored = computeGoldConfidenceAndProbability({
      timeframe: '30m',
      reading,
      rawDirection: 'Buy',
      spot: reading.latestClose,
      higherDirs: ['Buy', 'Buy'],
      support: reading.latestClose - 40,
      resistance: reading.latestClose + 40,
    });
    expect(scored.modelProbabilityPct).toBeGreaterThanOrEqual(50);
    expect(scored.modelProbabilityPct).toBeLessThanOrEqual(85);
    expect(scored.confidencePoints).toBeGreaterThanOrEqual(0);
    expect(scored.confidencePoints).toBeLessThanOrEqual(4);
  });

  it('14. Weekend UTC marks GoldTechnicalSuite status as MARKET CLOSED', () => {
    const suite = computeGoldTechnicalSuite({
      tfBars: { '1h': upBars, '1d': upBars },
      spot: 3575.84,
      updatedAtIso: '2026-12-26T15:00:00.000Z', // Saturday
    });
    expect(suite.status).toBe('MARKET CLOSED');
  });

  it('15. Weekday UTC marks GoldTechnicalSuite status as LIVE', () => {
    const suite = computeGoldTechnicalSuite({
      tfBars: { '1h': upBars, '1d': upBars },
      spot: 3575.84,
      updatedAtIso: '2026-12-31T15:35:00.000Z', // Thursday
    });
    expect(suite.status).toBe('LIVE');
  });

  it('16. Key levels ladder is sorted strictly descending by price', () => {
    const suite = computeGoldTechnicalSuite({
      tfBars: { '15m': upBars, '1h': upBars, '1d': upBars },
      spot: upBars[upBars.length - 1].close,
      updatedAtIso: '2026-12-31T15:35:00.000Z',
    });
    for (let i = 1; i < suite.keyLevelsLadder.length; i++) {
      expect(suite.keyLevelsLadder[i - 1].price).toBeGreaterThanOrEqual(suite.keyLevelsLadder[i].price);
    }
  });

  it('17. EA signal feed follows exact 10-field pipe format', () => {
    const feed = buildGoldEaSignalFeed({
      hourlySummary: 'Strong Buy',
      hourlyConfidence: 'Medium',
      spot: 3579.17,
      updatedAtIso: '2026-12-31T15:35:57Z',
      nextHourCloseIso: '2026-12-31T16:45:57Z',
      support: 3573.4,
      resistance: 3583.1,
      invalidation: 3578.42,
      overbought: 0,
      oversold: 1,
    });
    expect(feed).toBe('STRONG_BUY|2|3579.17|2026-12-31T15:35:57Z|2026-12-31T16:45:57Z|3573.40|3583.10|3578.42|0|1');
    expect(feed.split('|')).toHaveLength(10);
  });

  it('18. Server exposes GET /api/trading/gold-suite with 60s cache', () => {
    expect(appApiSrc).toContain('app.get("/api/trading/gold-suite"');
    expect(appApiSrc).toContain('fetchGoldTechnicalSuite()');
    expect(appApiSrc).toContain('max-age=60');
  });

  it('19. Server fetchGoldTechnicalSuite uses live GC=F + optional gold-api.com spot', () => {
    expect(toolsSrc).toContain("https://api.gold-api.com/price/XAU");
    expect(toolsSrc).toContain("fetchYahooMarketSnapshot('GC=F'");
    expect(toolsSrc).toContain('[GOLD 12-INDICATOR & MTF SUITE');
  });

  it('20. TradingViewChart renders XAU 12-Ind toggle ONLY for gold symbols', () => {
    const { queryByTestId, unmount } = render(
      <TradingViewChart rawConfig='{"symbol":"NASDAQ:AAPL","interval":"D"}' theme="dark" />
    );
    expect(queryByTestId('tv-gold-suite-toggle')).toBeNull();
    unmount();

    const gold = render(
      <TradingViewChart rawConfig='{"symbol":"OANDA:XAUUSD","interval":"60"}' theme="dark" />
    );
    expect(gold.queryByTestId('tv-gold-suite-toggle')).not.toBeNull();
    gold.unmount();
  });

  it('21. Clicking XAU 12-Ind opens minimalist panel with 4 flat tabs', () => {
    const { getByTestId, getByText, unmount } = render(
      <TradingViewChart rawConfig='{"symbol":"OANDA:XAUUSD","interval":"60"}' theme="dark" />
    );
    fireEvent.click(getByTestId('tv-gold-suite-toggle'));
    expect(getByTestId('tv-gold-suite-panel')).toBeTruthy();
    expect(getByText('Summary & MTF')).toBeTruthy();
    expect(getByText('Indicators (12)')).toBeTruthy();
    expect(getByText('MAs (12)')).toBeTruthy();
    expect(getByText('Key Levels')).toBeTruthy();
    unmount();
  });

  it('22. UnlimitedVoidBackground shader uses mediump float instead of highp', () => {
    expect(voidBlock).toContain('precision mediump float;');
    expect(voidBlock).not.toContain('precision highp float;');
  });

  it('23. UnlimitedVoidBackground shader reduces fbm octaves from 4 to 3', () => {
    expect(voidBlock).toContain('for (int i = 0; i < 3; i++)');
    expect(voidBlock).not.toContain('for (int i = 0; i < 4; i++)');
  });

  it('24. UnlimitedVoidBackground shader skips expensive silkyFlow outside mistMask and diskMask', () => {
    expect(voidBlock).toContain('if (mistMask > 0.008)');
    expect(voidBlock).toContain('if (diskMask > 0.003)');
  });

  it('25. UnlimitedVoidBackground caches ink & brush stamps in __voidStampCache', () => {
    expect(voidBlock).toContain('__voidStampCache');
    expect(voidBlock).toContain('voidStampStore[cacheKey]');
  });

  it('26. UnlimitedVoidBackground reduces procedural stamp sizes to eliminate first-load freeze', () => {
    expect(voidBlock).toContain('const stampSizeA = lite ? 180 : 240;');
    expect(voidBlock).toContain('const brushW = lite ? 460 : 620;');
    expect(voidBlock).toContain('const brushH = lite ? 220 : 300;');
  });

  it('27. UnlimitedVoidBackground defers stamp generation past initial paint and clears timer on unmount', () => {
    expect(voidBlock).toContain('stampTimerId = window.setTimeout(');
    expect(voidBlock).toContain('if (stampTimerId !== null) window.clearTimeout(stampTimerId);');
    expect(voidBlock).toContain('stampsDisposed = true;');
  });

  it('28. UnlimitedVoidBackground caps GLSL DPR to 1.0 (0.72 lite) and ink DPR to 1.5 (1.0 lite)', () => {
    expect(voidBlock).toContain('const dpr = Math.min(window.devicePixelRatio || 1, lite ? 0.72 : 1.0);');
    expect(voidBlock).toContain('const inkDpr = Math.min(window.devicePixelRatio || 1, lite ? 1.0 : 1.5);');
  });

  it('29. Zero regex lookbehinds added in modified files', () => {
    expect(read('src/lib/tradingView.ts')).not.toContain('(?<');
    expect(tvSrc).not.toContain('(?<');
    expect(ambientSrc).not.toContain('(?<');
  });

  it('30. src/ strictly keeps 98 files', () => {
    expect(walkFiles(path.join(ROOT, 'src')).length).toBe(98);
  });
});
