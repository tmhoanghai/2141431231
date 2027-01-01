// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import {
  runMonteCarloSimulation,
  runStrategyBacktest,
  computePositionRiskMatrix,
  computeFibRetracementLevels,
  detectChartDivergences,
  readChartDrawings,
  saveChartDrawings,
  TV_DRAWINGS_STORAGE_KEY,
  type OhlcvCandleLike,
} from '../src/lib/tradingView';
import {
  TradingViewChart,
  computeClientIndicatorSeries,
} from '../src/components/TradingViewChart';
import { Language } from '../src/types';

function makeCandles(closes: number[], spread = 1.6): OhlcvCandleLike[] {
  return closes.map((c, i) => {
    const prev = i > 0 ? closes[i - 1] : c;
    const d = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
    return {
      date: d,
      open: Number(prev.toFixed(4)),
      high: Number((Math.max(prev, c) + spread).toFixed(4)),
      low: Number((Math.min(prev, c) - spread).toFixed(4)),
      close: Number(c.toFixed(4)),
      volume: 1500 + (i % 7) * 200,
    };
  });
}

function makeWaveCloses(count: number, base = 100, step = 0.28, amp = 4.5): number[] {
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    out.push(Number((base + i * step + Math.sin(i * 0.42) * amp).toFixed(4)));
  }
  return out;
}

function mockQuoteFetch(candles: OhlcvCandleLike[], symbol = 'BTCUSDT') {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
    const last = candles[candles.length - 1];
    return new Response(
      JSON.stringify({
        ok: true,
        symbol,
        display: symbol,
        market: 'crypto',
        currency: 'USD',
        interval: '1d',
        price: last.close,
        changePercent24h: 1.45,
        high24h: last.high,
        low24h: last.low,
        candles,
        source: 'Binance',
        fetchedAt: '2026-06-01T00:00:00.000Z',
      }),
      { status: 200 }
    );
  });
}

function countFilesRecursive(dir: string): number {
  let count = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) count += countFilesRecursive(path.join(dir, entry.name));
    else count += 1;
  }
  return count;
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Breakthrough Trading Simulations & Analytical Lab (30 Verification Tests)', () => {
  // === 1-7: Monte Carlo Simulator ===
  it('1. runMonteCarloSimulation is deterministic for identical seeds and varies across distinct seeds', () => {
    const candles = makeCandles(makeWaveCloses(60, 100, 0.3, 3));
    const runA = runMonteCarloSimulation({ candles, horizonBars: 20, numPaths: 300, seed: 42 });
    const runB = runMonteCarloSimulation({ candles, horizonBars: 20, numPaths: 300, seed: 42 });
    const runC = runMonteCarloSimulation({ candles, horizonBars: 20, numPaths: 300, seed: 99 });

    expect(runA.valid).toBe(true);
    expect(runA).toEqual(runB);
    expect(runA.terminalP50).not.toBe(runC.terminalP50);
  });

  it('2. runMonteCarloSimulation supports both bootstrap and GBM modes without NaN', () => {
    const candles = makeCandles(makeWaveCloses(50, 200, 0.2, 5));
    const boot = runMonteCarloSimulation({ candles, horizonBars: 15, numPaths: 250, useBootstrap: true });
    const gbm = runMonteCarloSimulation({ candles, horizonBars: 15, numPaths: 250, useBootstrap: false });

    expect(boot.method).toBe('bootstrap');
    expect(gbm.method).toBe('gbm');
    expect(Number.isFinite(boot.annualizedVolPct)).toBe(true);
    expect(Number.isFinite(gbm.annualizedVolPct)).toBe(true);
    expect(boot.steps).toHaveLength(15);
    expect(gbm.steps).toHaveLength(15);
  });

  it('3. runMonteCarloSimulation guards short inputs (< 5 valid closes) cleanly', () => {
    const tiny = makeCandles([100, 101, 102, 103]);
    const res = runMonteCarloSimulation({ candles: tiny, horizonBars: 20, numPaths: 200 });
    expect(res.valid).toBe(false);
    expect(res.steps).toEqual([]);
    expect(res.pNeitherPct).toBe(100);
  });

  it('4. runMonteCarloSimulation enforces monotonic quantile bands P10 <= P25 <= P50 <= P75 <= P90 at every step', () => {
    const candles = makeCandles(makeWaveCloses(70, 500, 0.1, 12));
    const res = runMonteCarloSimulation({ candles, horizonBars: 25, numPaths: 400, seed: 777 });
    expect(res.valid).toBe(true);
    for (const s of res.steps) {
      expect(s.p10).toBeLessThanOrEqual(s.p25);
      expect(s.p25).toBeLessThanOrEqual(s.p50);
      expect(s.p50).toBeLessThanOrEqual(s.p75);
      expect(s.p75).toBeLessThanOrEqual(s.p90);
    }
  });

  it('5. runMonteCarloSimulation maintains tail loss risk ordering CVaR95 <= VaR95', () => {
    const candles = makeCandles(makeWaveCloses(80, 100, 0, 6));
    const res = runMonteCarloSimulation({ candles, horizonBars: 20, numPaths: 600, seed: 1234 });
    expect(res.valid).toBe(true);
    expect(res.cvar95Pct).toBeLessThanOrEqual(res.var95Pct + 1e-6);
  });

  it('6. runMonteCarloSimulation calculates valid first-passage barrier probabilities summing to ~100%', () => {
    const candles = makeCandles(makeWaveCloses(60, 100, 0.2, 4));
    const last = candles[candles.length - 1].close;
    const res = runMonteCarloSimulation({
      candles,
      horizonBars: 20,
      numPaths: 400,
      entryPrice: last,
      stopLoss: last * 0.96,
      takeProfit: last * 1.06,
    });
    const sum = res.pHitTpBeforeSlPct + res.pHitSlFirstPct + res.pNeitherPct;
    expect(sum).toBeGreaterThanOrEqual(99.7);
    expect(sum).toBeLessThanOrEqual(100.3);
  });

  it('7. runMonteCarloSimulation detects SHORT barrier setups when TP < Entry < SL', () => {
    const downCloses = Array.from({ length: 60 }, (_, i) => 200 - i * 1.1 + Math.sin(i * 0.3) * 2);
    const candles = makeCandles(downCloses);
    const last = candles[candles.length - 1].close;
    const res = runMonteCarloSimulation({
      candles,
      horizonBars: 25,
      numPaths: 400,
      entryPrice: last,
      stopLoss: last * 1.05,
      takeProfit: last * 0.93,
    });
    expect(res.valid).toBe(true);
    expect(res.pHitTpBeforeSlPct).toBeGreaterThan(res.pHitSlFirstPct);
  });

  // === 8-13: Causal Strategy Backtester ===
  it('8. runStrategyBacktest runs all 4 strategies cleanly without NaN or undefined metrics', () => {
    const candles = makeCandles(makeWaveCloses(90, 100, 0.2, 6));
    const strategies = ['ema_cross', 'rsi_reversion', 'supertrend', 'bb_squeeze'] as const;
    for (const strategy of strategies) {
      const bt = runStrategyBacktest({ candles, strategy, directionMode: 'both' });
      expect(bt.valid).toBe(true);
      expect(Number.isFinite(bt.winRatePct)).toBe(true);
      expect(Number.isFinite(bt.profitFactor)).toBe(true);
      expect(Number.isFinite(bt.netReturnPct)).toBe(true);
      expect(Number.isFinite(bt.maxDrawdownPct)).toBe(true);
      expect(bt.equityIndexCurve[0]).toBe(100);
      expect(bt.wins + bt.losses).toBe(bt.totalTrades);
    }
  });

  it('9. runStrategyBacktest enforces strict long_only and short_only direction filtering', () => {
    const candles = makeCandles(makeWaveCloses(100, 120, 0, 8));
    const longOnly = runStrategyBacktest({ candles, strategy: 'ema_cross', directionMode: 'long_only' });
    const shortOnly = runStrategyBacktest({ candles, strategy: 'ema_cross', directionMode: 'short_only' });
    expect(longOnly.trades.length).toBeGreaterThan(0);
    expect(shortOnly.trades.length).toBeGreaterThan(0);
    expect(longOnly.trades.every((t) => t.side === 'BUY')).toBe(true);
    expect(shortOnly.trades.every((t) => t.side === 'SELL')).toBe(true);
  });

  it('10. runStrategyBacktest fee friction reduces netReturnPct compared to zero-fee run', () => {
    const candles = makeCandles(makeWaveCloses(95, 100, 0.15, 7));
    const zeroFee = runStrategyBacktest({ candles, strategy: 'ema_cross', feeBps: 0 });
    const highFee = runStrategyBacktest({ candles, strategy: 'ema_cross', feeBps: 40 });
    expect(zeroFee.totalTrades).toBe(highFee.totalTrades);
    if (zeroFee.totalTrades > 0) {
      expect(highFee.netReturnPct).toBeLessThan(zeroFee.netReturnPct);
    }
  });

  it('11. runStrategyBacktest guards insufficient bars (< 25) cleanly', () => {
    const candles = makeCandles(makeWaveCloses(20));
    const bt = runStrategyBacktest({ candles, strategy: 'supertrend' });
    expect(bt.valid).toBe(false);
    expect(bt.totalTrades).toBe(0);
    expect(bt.equityIndexCurve).toEqual([100]);
  });

  it('12. runStrategyBacktest tracks causal entryIndex < exitIndex for every closed trade', () => {
    // Alternating multi-bar trend legs ensure real SuperTrend flips
    const swingCloses = [
      ...Array.from({ length: 30 }, (_, i) => 100 + i * 1.4),
      ...Array.from({ length: 30 }, (_, i) => 142 - i * 1.7),
      ...Array.from({ length: 30 }, (_, i) => 91 + i * 1.8),
    ];
    const candles = makeCandles(swingCloses, 1.0);
    const bt = runStrategyBacktest({ candles, strategy: 'supertrend' });
    expect(bt.trades.length).toBeGreaterThan(0);
    for (const tr of bt.trades) {
      expect(tr.entryIndex).toBeGreaterThanOrEqual(21);
      expect(tr.exitIndex).toBeGreaterThan(tr.entryIndex);
      expect(tr.barsHeld).toBe(tr.exitIndex - tr.entryIndex);
    }
  });

  it('13. runStrategyBacktest captures positive edge on clean trending waves with SuperTrend', () => {
    const trendCloses = [
      ...Array.from({ length: 35 }, (_, i) => 100 - i * 0.6),
      ...Array.from({ length: 45 }, (_, i) => 79 + i * 1.6),
    ];
    const candles = makeCandles(trendCloses, 1.0);
    const bt = runStrategyBacktest({ candles, strategy: 'supertrend' });
    expect(bt.valid).toBe(true);
    expect(bt.netReturnPct).toBeGreaterThan(0);
  });

  // === 14-17: Risk Matrix, Fibonacci, Divergences, Drawings Persistence ===
  it('14. computePositionRiskMatrix computes exact risk tiers, notional size, R:R, and breakeven WR', () => {
    const m = computePositionRiskMatrix({
      accountUsd: 1000,
      riskPct: 1,
      entry: 100,
      stopLoss: 95,
      tp1: 110,
      tp2: 120,
    });
    expect(m.valid).toBe(true);
    expect(m.side).toBe('LONG');
    expect(m.slDistancePct).toBe(5);
    expect(m.rr1).toBe(2);
    expect(m.rr2).toBe(4);
    expect(m.breakevenWinRatePct).toBe(33.3);
    expect(m.selected.riskUsd).toBe(10);
    expect(m.selected.positionNotionalUsd).toBe(200);
    expect(m.selected.positionUnits).toBe(2);
    expect(m.selected.tp1RewardUsd).toBe(20);
    expect(m.tiers.map((t) => t.riskPct)).toEqual([0.5, 1, 2]);
  });

  it('15. computePositionRiskMatrix rejects invalid capital, negative entry, or SL == Entry', () => {
    expect(
      computePositionRiskMatrix({ accountUsd: 0, riskPct: 1, entry: 100, stopLoss: 95, tp1: 110 }).valid
    ).toBe(false);
    expect(
      computePositionRiskMatrix({ accountUsd: 500, riskPct: 1, entry: 100, stopLoss: 100, tp1: 110 }).valid
    ).toBe(false);
  });

  it('16. computeFibRetracementLevels calculates exact golden ratios 0.382 / 0.5 / 0.618', () => {
    const fib = computeFibRetracementLevels(200, 100, 'up');
    expect(fib).toHaveLength(7);
    const byRatio = new Map(fib.map((f) => [f.ratio, f]));
    expect(byRatio.get(0)?.price).toBe(200);
    expect(byRatio.get(0.5)?.price).toBe(150);
    expect(byRatio.get(0.618)?.price).toBeCloseTo(138.2, 3);
    expect(byRatio.get(0.618)?.isGolden).toBe(true);
    expect(byRatio.get(0.236)?.isGolden).toBe(false);
    expect(computeFibRetracementLevels(100, 100, 'up')).toEqual([]);
  });

  it('17. detectChartDivergences finds regular bullish divergence and read/saveChartDrawings persist per symbol', () => {
    // Construct double-bottom low where bar 22 low < bar 12 low while RSI rises
    const closes = Array.from({ length: 45 }, (_, i) => 120 + Math.sin(i * 0.4) * 5);
    const candles = makeCandles(closes, 1.0);
    candles[12].low = 95;
    candles[22].low = 90;
    const rsi = closes.map(() => 48);
    rsi[12] = 28;
    rsi[22] = 36;
    const macdHist = closes.map(() => 0);

    const divs = detectChartDivergences(candles, rsi, macdHist);
    expect(divs.some((d) => d.kind === 'bullish' && d.source === 'RSI' && d.index === 22)).toBe(true);

    saveChartDrawings('BTCUSDT', [{ id: 'h1', kind: 'hline', price: 65000 }]);
    expect(readChartDrawings('btcusdt')).toEqual([{ id: 'h1', kind: 'hline', price: 65000 }]);
    expect(window.localStorage.getItem(TV_DRAWINGS_STORAGE_KEY)).toContain('BTCUSDT');
  });

  // === 18-26: Minimalist UI & Interactive Chart Verification ===
  it('18. TradingViewChart keeps Sim Lab, Replay Bar, Draw Toolbar collapsed by default and excludes Paper Simulator', async () => {
    const candles = makeCandles(makeWaveCloses(65, 100, 0.25, 4));
    mockQuoteFetch(candles);

    const { container } = render(
      <TradingViewChart rawConfig='{"symbol":"BINANCE:BTCUSDT","interval":"D"}' theme="dark" language={Language.VIETNAMESE} />
    );

    await screen.findByTestId('tv-technical-snapshot');
    expect(screen.queryByTestId('tv-sim-lab-panel')).toBeNull();
    expect(screen.queryByTestId('tv-replay-bar')).toBeNull();
    expect(screen.queryByTestId('tv-draw-toolbar')).toBeNull();
    expect(screen.queryByTestId('tv-overlay-montecarlo-cone')).toBeNull();
    expect(screen.queryByTestId('tv-overlay-backtest-markers')).toBeNull();

    const text = (container.textContent || '').toLowerCase();
    expect(text).not.toContain('paper trade');
    expect(text).not.toContain('paper simulator');
    expect(text).not.toContain('$10,000');
  });

  it('19. Clicking Sim Lab opens Monte Carlo drawer and toggling Cone renders P10-P90 SVG without NaN', async () => {
    const candles = makeCandles(makeWaveCloses(65, 100, 0.2, 4));
    mockQuoteFetch(candles);

    render(
      <TradingViewChart rawConfig='{"symbol":"BINANCE:BTCUSDT","interval":"D"}' theme="dark" language={Language.VIETNAMESE} />
    );

    const simBtn = await screen.findByTestId('tv-sim-lab-toggle');
    fireEvent.click(simBtn);
    expect(screen.getByTestId('tv-sim-lab-panel')).toBeInTheDocument();
    expect(screen.getByTestId('tv-sim-mc-body')).toBeInTheDocument();

    const coneToggle = screen.getByTestId('tv-mc-cone-toggle');
    fireEvent.click(coneToggle);
    const coneSvg = await screen.findByTestId('tv-overlay-montecarlo-cone');
    expect(coneSvg.innerHTML).not.toContain('NaN');
    expect(coneSvg).toHaveTextContent('P90');
    expect(coneSvg).toHaveTextContent('P50');
    expect(coneSvg).toHaveTextContent('P10');
  });

  it('20. Sim Lab Monte Carlo can switch Bootstrap -> GBM, re-seed, and update path counts', async () => {
    const candles = makeCandles(makeWaveCloses(65, 100, 0.2, 4));
    mockQuoteFetch(candles);

    render(
      <TradingViewChart rawConfig='{"symbol":"BINANCE:BTCUSDT","interval":"D"}' theme="dark" language={Language.VIETNAMESE} />
    );

    fireEvent.click(await screen.findByTestId('tv-sim-lab-toggle'));
    const mcBody = screen.getByTestId('tv-sim-mc-body');
    const methodBtn = screen.getByRole('button', { name: 'Bootstrap' });
    fireEvent.click(methodBtn);
    expect(screen.getByRole('button', { name: 'GBM' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Monte Carlo Paths'), { target: { value: '1000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Re-seed' }));
    expect(mcBody).toHaveTextContent('P(TP1 trước SL)');
    expect(mcBody).toHaveTextContent('VaR / CVaR 95%');
  });

  it('21. Switching to Backtest tab displays win rate/PF/equity sparkline and overlays ▲▼ entry markers', async () => {
    const candles = makeCandles(makeWaveCloses(75, 100, 0.15, 6));
    mockQuoteFetch(candles);

    render(
      <TradingViewChart rawConfig='{"symbol":"BINANCE:BTCUSDT","interval":"D"}' theme="dark" language={Language.VIETNAMESE} />
    );

    fireEvent.click(await screen.findByTestId('tv-sim-lab-toggle'));
    fireEvent.click(screen.getByTestId('tv-sim-tab-backtest'));

    const btBody = screen.getByTestId('tv-sim-backtest-body');
    expect(btBody).toHaveTextContent('Win Rate');
    expect(btBody).toHaveTextContent('Profit Factor');
    expect(btBody).toHaveTextContent('Equity Index');

    fireEvent.change(screen.getByLabelText('Backtest strategy'), { target: { value: 'ema_cross' } });
    fireEvent.click(screen.getByTestId('tv-bt-markers-toggle'));
    const markers = await screen.findByTestId('tv-overlay-backtest-markers');
    expect(markers.querySelectorAll('text').length).toBeGreaterThan(0);
  });

  it('22. Switching to Risk Matrix tab renders 0.5% / 1% / 2% sizing cards synced to capitalInput', async () => {
    const candles = makeCandles(makeWaveCloses(60, 100, 0.3, 3));
    mockQuoteFetch(candles);

    render(
      <TradingViewChart rawConfig='{"symbol":"BINANCE:BTCUSDT","interval":"D"}' theme="dark" language={Language.VIETNAMESE} />
    );

    fireEvent.click(await screen.findByTestId('tv-sim-lab-toggle'));
    fireEvent.click(screen.getByTestId('tv-sim-tab-risk'));
    const riskBody = screen.getByTestId('tv-sim-risk-body');
    expect(riskBody).toHaveTextContent('Risk 0.5%');
    expect(riskBody).toHaveTextContent('Risk 1%');
    expect(riskBody).toHaveTextContent('Risk 2%');
    expect(riskBody).toHaveTextContent('Breakeven WR:');
  });

  it('23. Replay mode slices candles strictly with zero lookahead and updates OHLC bar count on step -1 / +1', async () => {
    const candles = makeCandles(makeWaveCloses(50, 100, 0.5, 4));
    mockQuoteFetch(candles);

    render(
      <TradingViewChart rawConfig='{"symbol":"BINANCE:BTCUSDT","interval":"D"}' theme="dark" language={Language.VIETNAMESE} />
    );

    const replayBtn = await screen.findByTestId('tv-replay-toggle');
    fireEvent.click(replayBtn);

    const bar = screen.getByTestId('tv-replay-bar');
    // Floor(50 * 0.6) = 30 -> 31/50
    expect(bar).toHaveTextContent('31/50');
    expect(bar).toHaveTextContent(candles[30].date);

    fireEvent.click(screen.getByTestId('tv-replay-step-back'));
    expect(bar).toHaveTextContent('30/50');
    expect(bar).toHaveTextContent(candles[29].date);

    fireEvent.click(screen.getByTestId('tv-replay-step-forward'));
    expect(bar).toHaveTextContent('31/50');

    fireEvent.click(screen.getByTestId('tv-replay-speed'));
    expect(screen.getByTestId('tv-replay-speed')).toHaveTextContent('2x');

    fireEvent.click(screen.getByRole('button', { name: 'Thoát' }));
    expect(screen.queryByTestId('tv-replay-bar')).toBeNull();
  });

  it('24. Replay Play timer advances bar index automatically and stops cleanly on Pause', async () => {
    const candles = makeCandles(makeWaveCloses(40, 100, 0.4, 3));
    mockQuoteFetch(candles);

    render(
      <TradingViewChart rawConfig='{"symbol":"BINANCE:BTCUSDT","interval":"D"}' theme="dark" language={Language.VIETNAMESE} />
    );

    await screen.findByTestId('tv-technical-snapshot');
    fireEvent.click(screen.getByTestId('tv-replay-toggle'));
    const bar = screen.getByTestId('tv-replay-bar');
    expect(bar).toHaveTextContent('25/40');

    // Switch 1x -> 2x -> 4x (180ms interval) and verify automatic playback
    fireEvent.click(screen.getByTestId('tv-replay-speed'));
    fireEvent.click(screen.getByTestId('tv-replay-speed'));
    expect(screen.getByTestId('tv-replay-speed')).toHaveTextContent('4x');

    fireEvent.click(screen.getByTestId('tv-replay-play-pause'));
    expect(screen.getByTestId('tv-replay-play-pause')).toHaveTextContent('Pause');

    await waitFor(() => {
      expect(bar).toHaveTextContent('27/40');
    }, { timeout: 2500 });

    fireEvent.click(screen.getByTestId('tv-replay-play-pause'));
    expect(screen.getByTestId('tv-replay-play-pause')).toHaveTextContent('Play');
  });

  it('25. Drawing toolbar adds Fibonacci Auto levels, persists to localStorage, and Clear removes drawings', async () => {
    const candles = makeCandles(makeWaveCloses(60, 100, 0.3, 4));
    mockQuoteFetch(candles);

    render(
      <TradingViewChart rawConfig='{"symbol":"BINANCE:BTCUSDT","interval":"D"}' theme="dark" language={Language.VIETNAMESE} />
    );

    fireEvent.click(await screen.findByTestId('tv-draw-tools-toggle'));
    expect(screen.getByTestId('tv-draw-toolbar')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('tv-draw-fib-auto-btn'));
    const overlay = await screen.findByTestId('tv-overlay-user-drawings');
    expect(overlay).toHaveTextContent('Fib 0.618');
    expect(overlay).toHaveTextContent('Fib 0.5');
    expect(readChartDrawings('BINANCE:BTCUSDT')).toHaveLength(1);

    fireEvent.click(screen.getByTestId('tv-draw-clear-btn'));
    expect(screen.queryByTestId('tv-overlay-user-drawings')).toBeNull();
    expect(readChartDrawings('BINANCE:BTCUSDT')).toEqual([]);
  });

  it('26. Drawing toolbar H-Line, Trendline click placement, and Divergence overlay work cleanly on SVG', async () => {
    const closes = makeWaveCloses(55, 100, 0, 5);
    const candles = makeCandles(closes, 1.2);
    candles[15].low = 82;
    candles[25].low = 78; // Potential divergence pivot
    mockQuoteFetch(candles);

    const { container } = render(
      <TradingViewChart rawConfig='{"symbol":"BINANCE:BTCUSDT","interval":"D"}' theme="dark" language={Language.VIETNAMESE} />
    );

    fireEvent.click(await screen.findByTestId('tv-draw-tools-toggle'));
    const svg = container.querySelector('svg[viewBox^="0 0 960"]') as SVGSVGElement;
    expect(svg).toBeTruthy();
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 960,
      height: 500,
      right: 960,
      bottom: 500,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    fireEvent.click(screen.getByTestId('tv-draw-hline-btn'));
    fireEvent.click(svg, { clientX: 250, clientY: 160 });

    fireEvent.click(screen.getByTestId('tv-draw-trend-btn'));
    fireEvent.click(svg, { clientX: 180, clientY: 190 });
    expect(screen.getByTestId('tv-draw-trend-btn')).toHaveTextContent('Chọn điểm 2...');
    fireEvent.click(svg, { clientX: 420, clientY: 120 });

    const drawingsOverlay = await screen.findByTestId('tv-overlay-user-drawings');
    expect(drawingsOverlay.querySelectorAll('line').length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByTestId('tv-divergence-toggle'));
    expect(screen.getByTestId('tv-divergence-toggle')).toHaveClass('text-emerald-400');
  });

  // === 27-30: Minimalist Architecture, Zero Lookbehind/AI Slop & 98-File Hygiene ===
  it('27. Modified trading modules contain zero lookbehind (?<=, ?<!) or named capture (?<name>) regexes', () => {
    const files = [
      path.resolve(process.cwd(), 'src/lib/tradingView.ts'),
      path.resolve(process.cwd(), 'src/components/TradingViewChart.tsx'),
    ];
    for (const f of files) {
      const src = fs.readFileSync(f, 'utf8');
      expect(src).not.toMatch(/\(\?<=/);
      expect(src).not.toMatch(/\(\?<!/);
      expect(src).not.toMatch(/\(\?<[A-Za-z_][A-Za-z0-9_]*>/);
      expect(src).not.toMatch(/\\k</);
    }
  });

  it('28. Sim Lab & Technical Snapshot adhere strictly to zero-pill (.rounded-full === 0) minimalist rule', async () => {
    const candles = makeCandles(makeWaveCloses(60, 100, 0.3, 4));
    mockQuoteFetch(candles);

    render(
      <TradingViewChart rawConfig='{"symbol":"BINANCE:BTCUSDT","interval":"D"}' theme="dark" language={Language.VIETNAMESE} />
    );

    const snap = await screen.findByTestId('tv-technical-snapshot');
    expect(snap.querySelectorAll('.rounded-full').length).toBe(0);

    fireEvent.click(screen.getByTestId('tv-sim-lab-toggle'));
    const simPanel = screen.getByTestId('tv-sim-lab-panel');
    expect(simPanel.querySelectorAll('.rounded-full').length).toBe(0);
  });

  it('29. Candle <g class="cursor-pointer"> remains dedicated to candles only when all overlays are enabled', async () => {
    const candles = makeCandles(makeWaveCloses(55, 100, 0.2, 5));
    mockQuoteFetch(candles);

    const { container } = render(
      <TradingViewChart rawConfig='{"symbol":"BINANCE:BTCUSDT","interval":"D"}' theme="dark" language={Language.VIETNAMESE} />
    );

    await screen.findByTestId('tv-technical-snapshot');
    fireEvent.click(screen.getByTestId('tv-sim-lab-toggle'));
    fireEvent.click(screen.getByTestId('tv-mc-cone-toggle'));
    fireEvent.click(screen.getByTestId('tv-sim-tab-backtest'));
    fireEvent.click(screen.getByTestId('tv-bt-markers-toggle'));
    fireEvent.click(screen.getByTestId('tv-draw-tools-toggle'));
    fireEvent.click(screen.getByTestId('tv-draw-fib-auto-btn'));
    fireEvent.click(screen.getByTestId('tv-divergence-toggle'));

    const svg = container.querySelector('svg[viewBox^="0 0 960"]');
    expect(svg).toBeTruthy();
    const cursorGroups = svg!.querySelectorAll('g.cursor-pointer');
    expect(cursorGroups.length).toBe(candles.length);
  });

  it('30. Workspace src/ maintains compact 98-file count and excludes paper simulator modules', () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    expect(countFilesRecursive(srcRoot)).toBe(98);
    const chartSrc = fs.readFileSync(path.join(srcRoot, 'components/TradingViewChart.tsx'), 'utf8');
    expect(chartSrc.toLowerCase()).not.toContain('paper simulator');
    expect(chartSrc.toLowerCase()).not.toContain('paper trade');
  });
});
