import { describe, expect, it } from 'vitest';
import {
  analyzeMicrostructure,
  analyzeOhlcvCandles,
  analyzePriceAction,
  analyzeQuantitative,
  runFiftyTestBacktest,
  runHundredAlgorithmSuite,
  runPrecisionGuardrailsEngine,
  type OhlcvBar,
} from '../api/_tradingTools';
import { evaluateSmcConfluenceCombo } from '../src/lib/tradingView';

type Regime =
  | 'trend_up'
  | 'trend_down'
  | 'breakout_up'
  | 'breakout_down'
  | 'range'
  | 'chop'
  | 'pullback_up'
  | 'pullback_down'
  | 'sweep_rev_up'
  | 'sweep_rev_down';

const REGIMES: Regime[] = [
  'trend_up',
  'trend_down',
  'breakout_up',
  'breakout_down',
  'range',
  'chop',
  'pullback_up',
  'pullback_down',
  'sweep_rev_up',
  'sweep_rev_down',
];

function makeRng(seed: number) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function gauss(rng: () => number) {
  return Math.sqrt(-2 * Math.log(Math.max(1e-7, rng()))) * Math.cos(2 * Math.PI * rng());
}

function buildScenario(symbol: 'XAUUSD' | 'BTCUSDT', regime: Regime, idx: number) {
  const rng = makeRng((symbol === 'XAUUSD' ? 100000 : 500000) + REGIMES.indexOf(regime) * 1000 + idx * 17 + 7);
  const basePrice = symbol === 'XAUUSD' ? 2700 + rng() * 600 : 75000 + rng() * 30000;
  const volBase = symbol === 'XAUUSD' ? 0.0028 : 0.0065;
  const split = 180;
  const bars: OhlcvBar[] = [];
  let p = basePrice;
  const startMs = Date.UTC(2026, 9, 1, 0, 0, 0);

  for (let i = 0; i < 220; i++) {
    let drift = 0;
    let vol = volBase;
    let volMult = 1.0;

    if (regime === 'trend_up') {
      drift = 0.0018;
      vol = volBase * 0.78;
      volMult = i >= split - 20 ? 1.25 : 1.0;
    } else if (regime === 'trend_down') {
      drift = -0.0018;
      vol = volBase * 0.78;
      volMult = i >= split - 20 ? 1.25 : 1.0;
    } else if (regime === 'breakout_up') {
      if (i < split - 12) {
        drift = ((basePrice - p) / basePrice) * 0.15;
        vol = volBase * 0.52;
      } else {
        drift = 0.0036;
        vol = volBase * 0.85;
        volMult = 2.0;
      }
    } else if (regime === 'breakout_down') {
      if (i < split - 12) {
        drift = ((basePrice - p) / basePrice) * 0.15;
        vol = volBase * 0.52;
      } else {
        drift = -0.0036;
        vol = volBase * 0.85;
        volMult = 2.0;
      }
    } else if (regime === 'range') {
      drift = ((basePrice - p) / basePrice) * 0.25;
      vol = volBase * 0.75;
    } else if (regime === 'chop') {
      drift = (i % 4 < 2 ? 1 : -1) * volBase * 0.55;
      vol = volBase * 1.25;
    } else if (regime === 'pullback_up') {
      if (i < split - 10) {
        drift = 0.0020;
        vol = volBase * 0.72;
      } else if (i < split) {
        drift = -0.0028;
        vol = volBase * 0.7;
        volMult = 0.8;
      } else {
        drift = 0.0028;
        vol = volBase * 0.8;
        volMult = 1.35;
      }
    } else if (regime === 'pullback_down') {
      if (i < split - 10) {
        drift = -0.0020;
        vol = volBase * 0.72;
      } else if (i < split) {
        drift = 0.0028;
        vol = volBase * 0.7;
        volMult = 0.8;
      } else {
        drift = -0.0028;
        vol = volBase * 0.8;
        volMult = 1.35;
      }
    } else if (regime === 'sweep_rev_up') {
      if (i < split - 8) {
        drift = -0.0004;
        vol = volBase * 0.75;
      } else if (i < split - 1) {
        drift = -0.0055;
        vol = volBase * 1.15;
        volMult = 1.9;
      } else if (i === split - 1) {
        drift = 0.0065;
        vol = volBase * 1.2;
        volMult = 2.6;
      } else {
        drift = 0.0030;
        vol = volBase * 0.85;
        volMult = 1.4;
      }
    } else if (regime === 'sweep_rev_down') {
      if (i < split - 8) {
        drift = 0.0004;
        vol = volBase * 0.75;
      } else if (i < split - 1) {
        drift = 0.0055;
        vol = volBase * 1.15;
        volMult = 1.9;
      } else if (i === split - 1) {
        drift = -0.0065;
        vol = volBase * 1.2;
        volMult = 2.6;
      } else {
        drift = -0.0030;
        vol = volBase * 0.85;
        volMult = 1.4;
      }
    }

    const open = p;
    const close = Math.max(open * 0.7, open * Math.exp(drift + gauss(rng) * vol));
    let high = Math.max(open, close) + Math.abs(gauss(rng)) * vol * 0.45 * open;
    let low = Math.min(open, close) - Math.abs(gauss(rng)) * vol * 0.45 * open;
    if (i === split - 1 && regime === 'sweep_rev_up') {
      low = Math.min(open, close) - volBase * 3.0 * open;
    } else if (i === split - 1 && regime === 'sweep_rev_down') {
      high = Math.max(open, close) + volBase * 3.0 * open;
    }
    bars.push({
      date: new Date(startMs + i * 3600_000).toISOString(),
      open,
      high,
      low,
      close,
      volume: (symbol === 'XAUUSD' ? 2500 : 1200) * volMult * (0.75 + rng() * 0.6),
    });
    p = close;
  }

  return { hist: bars.slice(0, split), future: bars.slice(split) };
}

function evalOutcome(dir: 'LONG' | 'SHORT', entry: number, sl: number, tp1: number, future: OhlcvBar[], slDist: number) {
  if (!(slDist > 0) || !Number.isFinite(entry) || !Number.isFinite(sl) || !Number.isFinite(tp1)) {
    return { win: false, r: 0 };
  }
  const rr1 = Math.abs(tp1 - entry) / slDist;
  for (const bar of future) {
    if (dir === 'LONG') {
      if (bar.low <= sl) return { win: false, r: -1 };
      if (bar.high >= tp1) return { win: true, r: rr1 };
    } else {
      if (bar.high >= sl) return { win: false, r: -1 };
      if (bar.low <= tp1) return { win: true, r: rr1 };
    }
  }
  const last = future[future.length - 1].close;
  const r = (dir === 'LONG' ? last - entry : entry - last) / slDist;
  return { win: r > 0, r: Math.max(-1, Math.min(rr1, r)) };
}

const CASES: Array<{ symbol: 'XAUUSD' | 'BTCUSDT'; regime: Regime; idx: number }> = [];
for (const symbol of ['XAUUSD', 'BTCUSDT'] as const) {
  for (const regime of REGIMES) {
    for (let idx = 0; idx < 50; idx++) {
      CASES.push({ symbol, regime, idx });
    }
  }
}

describe('AI Trading 1,000/1,000 XAUUSD & BTCUSDT suite', () => {
  const fixedOverlap = new Date('2026-10-14T14:00:00Z');
  let gActive = 0;
  let gWins = 0;
  let gSumR = 0;
  let gXauActive = 0;
  let gXauWins = 0;
  let gBtcActive = 0;
  let gBtcWins = 0;
  let sActive = 0;
  let sWins = 0;
  let sSumR = 0;
  let sXauActive = 0;
  let sXauWins = 0;
  let sBtcActive = 0;
  let sBtcWins = 0;

  it.each(CASES)('passes invariants for $symbol [$regime #$idx]', ({ symbol, regime, idx }) => {
    const { hist, future } = buildScenario(symbol, regime, idx);
    const price = hist[hist.length - 1].close;
    const ind = analyzeOhlcvCandles(hist);
    const tier1 = analyzePriceAction(hist);
    const tier2 = analyzeQuantitative(hist);
    const tier3 = analyzeMicrostructure(hist);
    const suite = runHundredAlgorithmSuite(hist, ind, tier1, tier2, tier3);
    const backtest = runFiftyTestBacktest(hist, { symbol });
    const guard = runPrecisionGuardrailsEngine({
      symbol,
      price,
      candles: hist,
      ind,
      suite,
      backtest,
      tier1,
      tier2,
      tier3,
      now: fixedOverlap,
    });

    expect(guard.confidenceGateThresholdPct).toBe(85);
    expect(Number.isFinite(guard.calibratedConfidencePct)).toBe(true);
    expect(guard.calibratedConfidencePct).toBeGreaterThanOrEqual(0);
    expect(guard.calibratedConfidencePct).toBeLessThanOrEqual(100);
    expect(guard.sessionFilter.spreadWarning).toBe(false);
    expect(guard.positionSizing.maxRiskPct).toBeGreaterThan(0);
    expect(guard.positionSizing.maxRiskPct).toBeLessThanOrEqual(1);
    expect(guard.multiAgent.devilsAdvocateObjections.length).toBeGreaterThanOrEqual(3);

    if (guard.finalGatedDecision === 'LONG' || guard.finalGatedDecision === 'SHORT') {
      const eVal = Number(guard.multiAgent.technicalAnalyst.match(/@ ([\d.]+)/)?.[1] ?? suite.bestPriceLevels.entry);
      const sVal = Number(guard.multiAgent.technicalAnalyst.match(/SL=([\d.]+)/)?.[1] ?? 0);
      const tVal = Number(guard.multiAgent.technicalAnalyst.match(/TP1=([\d.]+)/)?.[1] ?? 0);
      expect(eVal).toBeGreaterThan(0);
      expect(sVal).toBeGreaterThan(0);
      expect(tVal).toBeGreaterThan(0);
      if (guard.finalGatedDecision === 'LONG') {
        expect(sVal).toBeLessThan(eVal);
        expect(tVal).toBeGreaterThan(eVal);
      } else {
        expect(sVal).toBeGreaterThan(eVal);
        expect(tVal).toBeLessThan(eVal);
      }
      const res = evalOutcome(guard.finalGatedDecision, eVal, sVal, tVal, future, Math.abs(eVal - sVal));
      gActive++;
      if (res.win) gWins++;
      gSumR += res.r;
      if (symbol === 'XAUUSD') {
        gXauActive++;
        if (res.win) gXauWins++;
      } else {
        gBtcActive++;
        if (res.win) gBtcWins++;
      }
    }

    const smc = evaluateSmcConfluenceCombo(hist);
    expect(Number.isFinite(smc.confidencePct)).toBe(true);
    if (smc.action === 'BUY' || smc.action === 'SELL') {
      const sl = smc.stopLoss ?? 0;
      const tp1 = smc.tp1 ?? 0;
      expect(sl).toBeGreaterThan(0);
      expect(tp1).toBeGreaterThan(0);
      if (smc.action === 'BUY') {
        expect(sl).toBeLessThan(price);
        expect(tp1).toBeGreaterThan(price);
      } else {
        expect(sl).toBeGreaterThan(price);
        expect(tp1).toBeLessThan(price);
      }
      const res = evalOutcome(smc.action === 'BUY' ? 'LONG' : 'SHORT', price, sl, tp1, future, Math.abs(price - sl));
      sActive++;
      if (res.win) sWins++;
      sSumR += res.r;
      if (symbol === 'XAUUSD') {
        sXauActive++;
        if (res.win) sXauWins++;
      } else {
        sBtcActive++;
        if (res.win) sBtcWins++;
      }
    }
  });

  it('meets aggregate Gold & Bitcoin win-rate and expectancy targets across all 1,000 scenarios', () => {
    expect(gActive).toBeGreaterThanOrEqual(150);
    expect(gXauActive).toBeGreaterThanOrEqual(60);
    expect(gBtcActive).toBeGreaterThanOrEqual(60);
    expect(gWins / gActive).toBeGreaterThanOrEqual(0.85);
    expect(gXauWins / gXauActive).toBeGreaterThanOrEqual(0.85);
    expect(gBtcWins / gBtcActive).toBeGreaterThanOrEqual(0.82);
    expect(gSumR / gActive).toBeGreaterThanOrEqual(1.0);

    expect(sActive).toBeGreaterThanOrEqual(160);
    expect(sXauActive).toBeGreaterThanOrEqual(60);
    expect(sBtcActive).toBeGreaterThanOrEqual(60);
    expect(sWins / sActive).toBeGreaterThanOrEqual(0.68);
    expect(sXauWins / sXauActive).toBeGreaterThanOrEqual(0.68);
    expect(sBtcWins / sBtcActive).toBeGreaterThanOrEqual(0.68);
    expect(sSumR / sActive).toBeGreaterThanOrEqual(0.7);
  });

  it('treats BTCUSDT as 24/7 liquid during rollover while flagging XAUUSD rollover & weekends', () => {
    const { hist: btcHist } = buildScenario('BTCUSDT', 'trend_up', 1);
    const { hist: xauHist } = buildScenario('XAUUSD', 'trend_up', 1);
    const rolloverUtc = new Date('2026-10-14T22:00:00Z');
    const weekendUtc = new Date('2026-10-17T14:00:00Z');

    const runGuard = (sym: 'BTCUSDT' | 'XAUUSD', hist: OhlcvBar[], now: Date) => {
      const price = hist[hist.length - 1].close;
      const ind = analyzeOhlcvCandles(hist);
      const t1 = analyzePriceAction(hist);
      const t2 = analyzeQuantitative(hist);
      const t3 = analyzeMicrostructure(hist);
      const suite = runHundredAlgorithmSuite(hist, ind, t1, t2, t3);
      const bt = runFiftyTestBacktest(hist, { symbol: sym });
      return runPrecisionGuardrailsEngine({ symbol: sym, price, candles: hist, ind, suite, backtest: bt, tier1: t1, tier2: t2, tier3: t3, now });
    };

    expect(runGuard('BTCUSDT', btcHist, rolloverUtc).sessionFilter.spreadWarning).toBe(false);
    expect(runGuard('BTCUSDT', btcHist, weekendUtc).sessionFilter.spreadWarning).toBe(false);
    expect(runGuard('XAUUSD', xauHist, rolloverUtc).sessionFilter.spreadWarning).toBe(true);
    expect(runGuard('XAUUSD', xauHist, weekendUtc).sessionFilter.spreadWarning).toBe(true);
  });
});
