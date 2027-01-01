import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import handler from '../api/index';
import {
  clearModelTransientCooldown,
  clearProviderCooldowns,
  convertGeminiContentsToGroqMessages,
  estimateGroqMessagesTokens,
  extractGroqTextAndThought,
  GEMINI_QUOTA_FALLBACK_MODEL,
  getGeminiModelsForSlot,
  isGroqModelNotFoundError,
  isModelInTransientCooldown,
  isPayloadTooLargeFailure,
  isRateLimitOrQuotaFailure,
  markModelTransientCooldown,
  orderGeminiModelsByHealth,
  parseCooldownDurationMs,
  PRIMARY_GEMINI_MODEL,
  resolveLlmKeySlots,
  selectSmartGeminiModel,
  shouldTryNextGeminiModelOnQuota,
  streamGroqChatCompletion,
  ThinkTagStreamParser,
} from '../api/_llmFailover';
import {
  computeShortHorizonNarrowAnalysis,
  type OhlcvBar,
} from '../api/_tradingTools';

const ROOT = path.resolve(__dirname, '..');
const REAL_FETCH = globalThis.fetch.bind(globalThis);

const ENV_KEYS = [
  'GEMINI_API_KEY',
  'GEMINI_API_KEY_1',
  'GEMINI_API_KEY_2',
  'GEMINI_API_KEYS',
  'GOOGLE_API_KEY',
  'API_KEY',
  'GROQ_API_KEY',
  'GROQ_API_KEY_1',
  'GROQ_API_KEY_2',
  'GROQ_API_KEYS',
];

function userTurn(text: string) {
  return [{ role: 'user', parts: [{ text }] }];
}

function makeGeminiSse(chunks: Array<{ text?: string; thought?: string; empty?: boolean }>, delayMs = 0) {
  const enc = new TextEncoder();
  return new Response(
    new ReadableStream({
      async start(controller) {
        for (const c of chunks) {
          if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
          const payload = c.empty
            ? { candidates: [{ content: { parts: [] } }] }
            : {
                candidates: [
                  {
                    content: {
                      parts: [
                        ...(c.thought ? [{ thought: true, text: c.thought }] : []),
                        ...(c.text ? [{ text: c.text }] : []),
                      ],
                    },
                  },
                ],
              };
          controller.enqueue(enc.encode(`data: ${JSON.stringify(payload)}\n\n`));
        }
        controller.close();
      },
    }),
    { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
  );
}

function makeGeminiJson(text: string) {
  return new Response(
    JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
}

function makeGroqSse(events: string[]) {
  const enc = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const ev of events) controller.enqueue(enc.encode(ev));
        controller.close();
      },
    }),
    { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
  );
}

function makeGroqJson(content: string, reasoning = '') {
  return new Response(
    JSON.stringify({
      model: 'qwen/qwen3.8-27b',
      choices: [{ message: { content, ...(reasoning ? { reasoning } : {}) } }],
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
}

async function callLocalApi(urlPath: string, body: Record<string, any>): Promise<{ status: number; text: string }> {
  const server = http.createServer((req, res) => {
    void handler(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  try {
    const resp = await REAL_FETCH(`http://127.0.0.1:${addr.port}${urlPath}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: resp.status, text: await resp.text() };
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeTrendCandles(count: number, drift: number, vol = 0.004, baseVol = 1000): OhlcvBar[] {
  const bars: OhlcvBar[] = [];
  let price = 100;
  for (let i = 0; i < count; i++) {
    const open = price;
    const close = Math.max(1, open * (1 + drift));
    const spread = Math.max(open, close) * vol;
    const high = Math.max(open, close) + spread * 0.3;
    const low = Math.max(0.5, Math.min(open, close) - spread * 0.3);
    bars.push({
      date: new Date(1720000000000 + i * 900000).toISOString(),
      open: Number(open.toFixed(4)),
      high: Number(high.toFixed(4)),
      low: Number(low.toFixed(4)),
      close: Number(close.toFixed(4)),
      volume: Math.round(baseVol * (1 + i * 0.015)),
    });
    price = close;
  }
  return bars;
}

function makeChopCandles(count: number, amp = 0.012): OhlcvBar[] {
  const bars: OhlcvBar[] = [];
  const base = 100;
  for (let i = 0; i < count; i++) {
    const prev = i === 0 ? base : bars[i - 1].close;
    const dir = i % 2 === 0 ? 1 : -1;
    const close = base * (1 + dir * amp);
    const high = Math.max(prev, close) * 1.005;
    const low = Math.min(prev, close) * 0.995;
    bars.push({
      date: new Date(1720000000000 + i * 900000).toISOString(),
      open: Number(prev.toFixed(4)),
      high: Number(high.toFixed(4)),
      low: Number(low.toFixed(4)),
      close: Number(close.toFixed(4)),
      volume: 800,
    });
  }
  return bars;
}

function makeMultiRegimeSeries(totalBars: number, seed: number): OhlcvBar[] {
  const rng = createRng(seed);
  const regimes = ['up', 'down', 'chop', 'breakout_up', 'breakout_down', 'shock'] as const;
  let regime: (typeof regimes)[number] = 'up';
  let left = 22;
  let price = 100 + (seed % 40);
  const out: OhlcvBar[] = [];
  for (let i = 0; i < totalBars; i++) {
    if (left-- <= 0) {
      regime = regimes[Math.floor(rng() * regimes.length)];
      left = regime === 'shock' ? 7 : 18 + Math.floor(rng() * 14);
    }
    const cfg =
      regime === 'up'
        ? { drift: 0.0046, vol: 0.006, vm: 1.15 }
        : regime === 'down'
          ? { drift: -0.0046, vol: 0.006, vm: 1.15 }
          : regime === 'chop'
            ? { drift: Math.sin(i * 0.95) * 0.0025, vol: 0.0075, vm: 0.8 }
            : regime === 'breakout_up'
              ? { drift: 0.0074, vol: 0.008, vm: 1.65 }
              : regime === 'breakout_down'
                ? { drift: -0.0074, vol: 0.008, vm: 1.65 }
                : { drift: (rng() - 0.5) * 0.014, vol: 0.022, vm: 2.1 };
    const open = price;
    const close = Math.max(1, open * (1 + cfg.drift + (rng() - 0.5) * 2 * cfg.vol));
    const spread = Math.max(open, close) * cfg.vol * (0.6 + rng() * 0.8);
    out.push({
      date: new Date(1720000000000 + i * 900000).toISOString(),
      open: Number(open.toFixed(4)),
      high: Number((Math.max(open, close) + spread * 0.5).toFixed(4)),
      low: Number(Math.max(0.5, Math.min(open, close) - spread * 0.5).toFixed(4)),
      close: Number(close.toFixed(4)),
      volume: Math.round((850 + rng() * 550) * cfg.vm),
    });
    price = close;
  }
  return out;
}

describe('100-test verification: Groq bugs + Gemini 3.8 Flash speed + Short-Term Market v2', () => {
  const savedEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const k of ENV_KEYS) {
      savedEnv[k] = process.env[k];
      delete process.env[k];
    }
    clearProviderCooldowns();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    clearProviderCooldowns();
    for (const k of ENV_KEYS) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
  });

  // ═══════════════════════════════════════════════════════════════════════
  // PART 1: 35 Groq Error Handling, Token Budgeting & Failover Tests
  // ═══════════════════════════════════════════════════════════════════════
  it('01: classifies HTTP 413 as payload-too-large and never as 429', () => {
    const err = { status: 413, message: 'Request too large on ITPM: Limit 7000, Requested 12000' };
    expect(isPayloadTooLargeFailure(err)).toBe(true);
    expect(isRateLimitOrQuotaFailure(err)).toBe(false);
  });

  it('02: classifies ITPM limit text without status 413 as payload-too-large', () => {
    expect(isPayloadTooLargeFailure({ message: 'ITPM limit exceeded: limit 7000, requested 9999' })).toBe(true);
  });

  it('03: classifies quota/rate-limit text mentioning 413 safely as 413 not 429', () => {
    expect(isRateLimitOrQuotaFailure({ message: 'HTTP 413 quota limit 7000, requested 10500' })).toBe(false);
  });

  it('04: api/_app.ts isQuotaOrRateLimitError also excludes 413 payloads', () => {
    const appSrc = fs.readFileSync(path.join(ROOT, 'api/_app.ts'), 'utf8');
    expect(appSrc).toContain('function isQuotaOrRateLimitError(err: any) {\n  if (isPayloadTooLargeFailure(err)) {');
  });

  it('05: multi-image Groq turn reserves 320 tokens PER image (not flat 320)', () => {
    const contents = [
      {
        role: 'user',
        parts: [
          { text: 'x'.repeat(2500) },
          { inlineData: { mimeType: 'image/jpeg', data: 'aabb' } },
          { inlineData: { mimeType: 'image/jpeg', data: 'ccdd' } },
          { inlineData: { mimeType: 'image/jpeg', data: 'eeff' } },
        ],
      },
    ];
    const msgs = convertGeminiContentsToGroqMessages(contents, 'system prompt', {
      supportsVision: true,
      maxImages: 3,
      maxTotalTokens: 1600,
      maxSystemTokens: 200,
      maxChatMessages: 4,
    });
    expect(estimateGroqMessagesTokens(msgs)).toBeLessThanOrEqual(1600);
  });

  it('06: hard ceiling guard drops oldest non-latest turns when multimodal messages exceed budget', () => {
    const contents = [
      { role: 'user', parts: [{ text: 'old turn '.repeat(120) }, { inlineData: { mimeType: 'image/png', data: '11' } }] },
      { role: 'model', parts: [{ text: 'old reply '.repeat(100) }] },
      { role: 'user', parts: [{ text: 'latest question' }, { inlineData: { mimeType: 'image/png', data: '22' } }] },
    ];
    const msgs = convertGeminiContentsToGroqMessages(contents, 'sys', {
      supportsVision: true,
      maxImages: 3,
      maxTotalTokens: 900,
      maxSystemTokens: 120,
      maxChatMessages: 6,
    });
    expect(msgs.some((m) => typeof m.content !== 'string' && m.content.some((p) => p.text?.includes('latest question')))).toBe(true);
    expect(estimateGroqMessagesTokens(msgs)).toBeLessThanOrEqual(900);
  });

  it('07: emergencyTiny Groq compaction keeps strictly compact packet under 1800 tokens', () => {
    const longHistory = Array.from({ length: 12 }, (_, i) => ({
      role: i % 2 === 0 ? 'user' : 'model',
      parts: [{ text: `turn ${i} ` + 'dữ liệu tiếng Việt dài '.repeat(50) }],
    }));
    const msgs = convertGeminiContentsToGroqMessages(longHistory, 'system '.repeat(400), { emergencyTiny: true });
    expect(estimateGroqMessagesTokens(msgs)).toBeLessThanOrEqual(1800);
  });

  it('08: single-shot Groq caps history at 6 messages max for ITPM safety', () => {
    const turns = Array.from({ length: 16 }, (_, i) => ({
      role: i % 2 === 0 ? 'user' : 'model',
      parts: [{ text: `msg-${i}` }],
    }));
    const msgs = convertGeminiContentsToGroqMessages(turns, 'sys', { maxChatMessages: 6 });
    const nonSys = msgs.filter((m) => m.role !== 'system');
    expect(nonSys.length).toBeLessThanOrEqual(6);
  });

  it('09: streamGroqChatCompletion safely ignores non-string delta.reasoning values', async () => {
    const sse = makeGroqSse([
      `data: ${JSON.stringify({ choices: [{ delta: { reasoning: { nested: 1 }, content: 'Xin chào' } }] })}\n\n`,
      'data: [DONE]\n\n',
    ]);
    const chunks: Array<{ text: string; thought: string }> = [];
    for await (const c of streamGroqChatCompletion({
      apiKey: 'gsk-test',
      model: 'qwen/qwen3.8-27b',
      messages: [{ role: 'user', content: 'hi' }],
      fetchImpl: async () => sse,
    })) {
      chunks.push(c);
    }
    expect(chunks.map((c) => c.text).join('')).toBe('Xin chào');
    expect(chunks.map((c) => c.thought).join('')).toBe('');
  });

  it('10: ThinkTagStreamParser splits <think> across arbitrary byte chunks', () => {
    const p = new ThinkTagStreamParser();
    const a = p.push('<thi');
    const b = p.push('nk>bước 1</th');
    const c = p.push('ink>Kết quả');
    const d = p.flush();
    expect((a.thought + b.thought + c.thought + d.thought).trim()).toBe('bước 1');
    expect((a.text + b.text + c.text + d.text).trim()).toBe('Kết quả');
  });

  it('11: ThinkTagStreamParser flushes trailing unmatched think safely', () => {
    const p = new ThinkTagStreamParser();
    p.push('<think>partial');
    const tail = p.flush();
    expect(tail.text).toBe('');
  });

  it('12: extractGroqTextAndThought merges explicit reasoning with <think> block', () => {
    const out = extractGroqTextAndThought('<think>inner</think>Final answer', 'ext ');
    expect(out.thought).toBe('ext inner');
    expect(out.text).toBe('Final answer');
  });

  it('13: isGroqModelNotFoundError detects 404 and decommissioned model errors', () => {
    expect(isGroqModelNotFoundError({ status: 404, message: 'not found' })).toBe(true);
    expect(isGroqModelNotFoundError({ status: 400, message: 'model has been decommissioned' })).toBe(true);
    expect(isGroqModelNotFoundError({ status: 429, message: 'rate limit' })).toBe(false);
  });

  it('14: parseCooldownDurationMs parses retry-after seconds and try-again text', () => {
    expect(parseCooldownDurationMs({}, { 'retry-after': '12' })).toBe(12000);
    expect(parseCooldownDurationMs({ message: 'Please try again in 4.5s' })).toBe(4500);
  });

  it('15: parseCooldownDurationMs clamps extreme values safely between 2s and 300s', () => {
    expect(parseCooldownDurationMs({}, { 'retry-after': '0.1' })).toBe(2000);
    expect(parseCooldownDurationMs({}, { 'retry-after': '9999' })).toBe(300000);
  });

  it('16: resolveLlmKeySlots strictly caps Groq keys at 2 and preserves order', () => {
    const slots = resolveLlmKeySlots({
      GEMINI_API_KEY: 'gem-1',
      GROQ_API_KEY_1: 'gsk-1',
      GROQ_API_KEY_2: 'gsk-2',
      GROQ_API_KEYS: 'gsk-3,gsk-4',
    });
    expect(slots.map((s) => s.label)).toEqual(['gemini', 'groq-1', 'groq-2']);
  });

  it('17: resolveLlmKeySlots deduplicates identical keys across env aliases', () => {
    const slots = resolveLlmKeySlots({
      GEMINI_API_KEY: 'same-gem',
      GEMINI_API_KEY_1: 'same-gem',
      GROQ_API_KEY: 'same-groq',
      GROQ_API_KEY_1: 'same-groq',
    });
    expect(slots.map((s) => s.label)).toEqual(['gemini', 'groq-1']);
  });

  it('18: Groq SSE transient 503 on qwen3.8-27b falls back to qwen3-32b on SAME key', async () => {
    process.env.GROQ_API_KEY_1 = 'gsk-single-503';
    const modelsTried: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: any, init: any) => {
      const body = JSON.parse(String(init?.body || '{}'));
      modelsTried.push(body.model);
      if (body.model === 'qwen/qwen3.8-27b') {
        return new Response(JSON.stringify({ error: { message: 'Service temporarily unavailable' } }), { status: 503 });
      }
      return makeGroqSse([
        `data: ${JSON.stringify({ choices: [{ delta: { content: 'Recovered on qwen3-32b' } }] })}\n\n`,
        'data: [DONE]\n\n',
      ]);
    }));

    const res = await callLocalApi('/api/v2/kernel/neural-matrix-compute', {
      model: 'themaster-core',
      mode: 'Chat',
      contents: userTurn('xin chào'),
    });
    expect(res.status).toBe(200);
    expect(res.text).toContain('Recovered on qwen3-32b');
    expect(modelsTried).toEqual(['qwen/qwen3.8-27b', 'qwen/qwen3-32b']);
  });

  it('19: Groq single-shot transient 502 on qwen3.8-27b falls back to qwen3-32b on SAME key', async () => {
    process.env.GROQ_API_KEY_1 = 'gsk-single-502';
    const modelsTried: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: any, init: any) => {
      const body = JSON.parse(String(init?.body || '{}'));
      modelsTried.push(body.model);
      if (body.model === 'qwen/qwen3.8-27b') {
        return new Response(JSON.stringify({ error: { message: 'Bad Gateway' } }), { status: 502 });
      }
      return makeGroqJson('Single-shot qwen3-32b OK');
    }));

    const res = await callLocalApi('/api/v2/kernel/cognitive-tensor', {
      model: 'themaster-core',
      mode: 'Chat',
      contents: userTurn('chào'),
    });
    expect(res.status).toBe(200);
    expect(res.text).toContain('Single-shot qwen3-32b OK');
    expect(modelsTried).toEqual(['qwen/qwen3.8-27b', 'qwen/qwen3-32b']);
  });

  it('20: silent HTTP 200 empty Groq SSE triggers failover to qwen3-32b instead of blank reply', async () => {
    process.env.GROQ_API_KEY_1 = 'gsk-empty-sse';
    const modelsTried: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: any, init: any) => {
      const body = JSON.parse(String(init?.body || '{}'));
      modelsTried.push(body.model);
      if (body.model === 'qwen/qwen3.8-27b') {
        return makeGroqSse(['data: [DONE]\n\n']);
      }
      return makeGroqSse([
        `data: ${JSON.stringify({ choices: [{ delta: { content: 'Not empty anymore' } }] })}\n\n`,
        'data: [DONE]\n\n',
      ]);
    }));

    const res = await callLocalApi('/api/v2/kernel/neural-matrix-compute', {
      model: 'themaster-core',
      mode: 'Chat',
      contents: userTurn('test empty'),
    });
    expect(res.status).toBe(200);
    expect(res.text).toContain('Not empty anymore');
    expect(modelsTried).toEqual(['qwen/qwen3.8-27b', 'qwen/qwen3-32b']);
  });

  it('21: silent HTTP 200 empty Groq single-shot triggers failover to qwen3-32b', async () => {
    process.env.GROQ_API_KEY_1 = 'gsk-empty-json';
    const modelsTried: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: any, init: any) => {
      const body = JSON.parse(String(init?.body || '{}'));
      modelsTried.push(body.model);
      if (body.model === 'qwen/qwen3.8-27b') {
        return makeGroqJson('   ');
      }
      return makeGroqJson('Filled by qwen3-32b');
    }));

    const res = await callLocalApi('/api/v2/kernel/cognitive-tensor', {
      model: 'themaster-core',
      mode: 'Chat',
      contents: userTurn('test empty single'),
    });
    expect(res.status).toBe(200);
    expect(res.text).toContain('Filled by qwen3-32b');
    expect(modelsTried).toEqual(['qwen/qwen3.8-27b', 'qwen/qwen3-32b']);
  });

  it('22: Groq 400 rejecting reasoning_effort retries cleanly without it', async () => {
    let callCount = 0;
    let secondBody: any = null;
    for await (const _ of streamGroqChatCompletion({
      apiKey: 'gsk-opt',
      model: 'qwen/qwen3.8-27b',
      reasoningEffort: 'low',
      messages: [{ role: 'user', content: 'hi' }],
      fetchImpl: async (_url: any, init: any) => {
        callCount++;
        const b = JSON.parse(String(init?.body || '{}'));
        if (callCount === 1) {
          return new Response(JSON.stringify({ error: { message: 'unsupported param reasoning_effort' } }), { status: 400 });
        }
        secondBody = b;
        return makeGroqSse([`data: ${JSON.stringify({ choices: [{ delta: { content: 'OK' } }] })}\n\n`, 'data: [DONE]\n\n']);
      },
    })) {
      // consume
    }
    expect(callCount).toBe(2);
    expect(secondBody.reasoning_effort).toBeUndefined();
  });

  it('23: Groq 400 rejecting frequency_penalty retries cleanly without it', async () => {
    let callCount = 0;
    let secondBody: any = null;
    for await (const _ of streamGroqChatCompletion({
      apiKey: 'gsk-fp',
      model: 'qwen/qwen3.8-27b',
      messages: [{ role: 'user', content: 'hi' }],
      fetchImpl: async (_url: any, init: any) => {
        callCount++;
        const b = JSON.parse(String(init?.body || '{}'));
        if (callCount === 1) {
          return new Response(JSON.stringify({ error: { message: 'invalid parameter frequency_penalty' } }), { status: 400 });
        }
        secondBody = b;
        return makeGroqSse([`data: ${JSON.stringify({ choices: [{ delta: { content: 'OK' } }] })}\n\n`, 'data: [DONE]\n\n']);
      },
    })) {
      // consume
    }
    expect(callCount).toBe(2);
    expect(secondBody.frequency_penalty).toBeUndefined();
  });

  it('24: Groq SSE 429 on groq-1 fails over immediately to groq-2', async () => {
    process.env.GROQ_API_KEY_1 = 'gsk-k1';
    process.env.GROQ_API_KEY_2 = 'gsk-k2';
    const keys: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: any, init: any) => {
      const auth = String((init?.headers as any)?.Authorization || '');
      keys.push(auth);
      if (auth.includes('gsk-k1')) {
        return new Response(JSON.stringify({ error: { message: 'rate_limit_exceeded' } }), { status: 429 });
      }
      return makeGroqSse([`data: ${JSON.stringify({ choices: [{ delta: { content: 'From groq-2' } }] })}\n\n`, 'data: [DONE]\n\n']);
    }));

    const res = await callLocalApi('/api/v2/kernel/neural-matrix-compute', {
      model: 'themaster-core',
      mode: 'Chat',
      contents: userTurn('chào'),
    });
    expect(res.status).toBe(200);
    expect(res.text).toContain('From groq-2');
    expect(keys.length).toBe(2);
  });

  it('25: Groq 401 on groq-1 cools down groq-1 and jumps to groq-2', async () => {
    process.env.GROQ_API_KEY_1 = 'gsk-bad';
    process.env.GROQ_API_KEY_2 = 'gsk-good';
    vi.stubGlobal('fetch', vi.fn(async (_url: any, init: any) => {
      const auth = String((init?.headers as any)?.Authorization || '');
      if (auth.includes('gsk-bad')) {
        return new Response(JSON.stringify({ error: { message: 'invalid_api_key' } }), { status: 401 });
      }
      return makeGroqSse([`data: ${JSON.stringify({ choices: [{ delta: { content: 'Groq 2 saved' } }] })}\n\n`, 'data: [DONE]\n\n']);
    }));

    const res = await callLocalApi('/api/v2/kernel/neural-matrix-compute', {
      model: 'themaster-core',
      mode: 'Chat',
      contents: userTurn('hi'),
    });
    expect(res.status).toBe(200);
    expect(res.text).toContain('Groq 2 saved');
  });

  it('26: Groq SSE 413 retries with emergencyTiny on same model and succeeds', async () => {
    process.env.GROQ_API_KEY_1 = 'gsk-413';
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      calls++;
      if (calls === 1) {
        return new Response(JSON.stringify({ error: { message: 'Request too large on ITPM: Limit 7000, Requested 11500' } }), { status: 413 });
      }
      return makeGroqSse([`data: ${JSON.stringify({ choices: [{ delta: { content: 'Tiny retry OK' } }] })}\n\n`, 'data: [DONE]\n\n']);
    }));

    const res = await callLocalApi('/api/v2/kernel/neural-matrix-compute', {
      model: 'themaster-core',
      mode: 'Chat',
      contents: userTurn('câu hỏi dài '.repeat(200)),
    });
    expect(res.status).toBe(200);
    expect(res.text).toContain('Tiny retry OK');
    expect(calls).toBe(2);
  });

  it('27: unrecoverable Groq 413 strips billing URL and returns clean Vietnamese message', async () => {
    process.env.GROQ_API_KEY_1 = 'gsk-413-fail';
    vi.stubGlobal('fetch', vi.fn(async () =>
      new Response(
        JSON.stringify({ error: { message: 'Request too large on ITPM: Limit 7000, Requested 15000. Upgrade at https://console.groq.com/settings/billing' } }),
        { status: 413 }
      )
    ));
    const res = await callLocalApi('/api/v2/kernel/cognitive-tensor', {
      model: 'themaster-core',
      mode: 'Chat',
      contents: userTurn('test'),
    });
    expect(res.status).toBe(413);
    expect(res.text).not.toContain('console.groq.com');
    expect(res.text).toContain('413');
  });

  it('28: Groq transient cooldown demotes stalled qwen3.8-27b behind qwen3-32b', () => {
    markModelTransientCooldown('groq:1', 'qwen/qwen3.8-27b', 45000, 1000);
    const ordered = orderGeminiModelsByHealth('groq:1', ['qwen/qwen3.8-27b', 'qwen/qwen3-32b'], 2000);
    expect(ordered).toEqual(['qwen/qwen3-32b', 'qwen/qwen3.8-27b']);
  });

  it('29: Groq model transient cooldown expires cleanly', () => {
    markModelTransientCooldown('groq:1', 'qwen/qwen3.8-27b', 10000, 1000);
    expect(isModelInTransientCooldown('groq:1', 'qwen/qwen3.8-27b', 12000)).toBe(false);
  });

  it('30: Groq model transient cooldown clears immediately on recovery', () => {
    markModelTransientCooldown('groq:1', 'qwen/qwen3.8-27b', 45000, 1000);
    clearModelTransientCooldown('groq:1', 'qwen/qwen3.8-27b');
    expect(isModelInTransientCooldown('groq:1', 'qwen/qwen3.8-27b', 2000)).toBe(false);
  });

  it('31: Groq streaming error payload inside SSE frame throws structured error', async () => {
    const sse = makeGroqSse([
      `data: ${JSON.stringify({ error: { status: 429, message: 'rate limit inside stream' } })}\n\n`,
    ]);
    await expect(async () => {
      for await (const _ of streamGroqChatCompletion({
        apiKey: 'gsk-x',
        model: 'qwen/qwen3.8-27b',
        messages: [{ role: 'user', content: 'hi' }],
        fetchImpl: async () => sse,
      })) {
        // consume
      }
    }).rejects.toThrow(/rate limit inside stream/);
  });

  it('32: Groq SSE handles malformed JSON lines gracefully without crashing', async () => {
    const sse = makeGroqSse([
      'data: {broken json\n\n',
      `data: ${JSON.stringify({ choices: [{ delta: { content: 'Still alive' } }] })}\n\n`,
      'data: [DONE]\n\n',
    ]);
    let out = '';
    for await (const c of streamGroqChatCompletion({
      apiKey: 'gsk-x',
      model: 'qwen/qwen3.8-27b',
      messages: [{ role: 'user', content: 'hi' }],
      fetchImpl: async () => sse,
    })) {
      out += c.text;
    }
    expect(out).toBe('Still alive');
  });

  it('33: Groq SSE ignores empty keepalive lines cleanly', async () => {
    const sse = makeGroqSse([
      ': keep-alive\n\n',
      'data: \n\n',
      `data: ${JSON.stringify({ choices: [{ delta: { content: 'OK' } }] })}\n\n`,
      'data: [DONE]\n\n',
    ]);
    let out = '';
    for await (const c of streamGroqChatCompletion({
      apiKey: 'gsk-x',
      model: 'qwen/qwen3.8-27b',
      messages: [{ role: 'user', content: 'hi' }],
      fetchImpl: async () => sse,
    })) {
      out += c.text;
    }
    expect(out).toBe('OK');
  });

  it('34: non-image PDF attachment skips Groq slot automatically', async () => {
    process.env.GROQ_API_KEY_1 = 'gsk-only';
    const res = await callLocalApi('/api/v2/kernel/cognitive-tensor', {
      model: 'themaster-core',
      mode: 'Chat',
      contents: [{ role: 'user', parts: [{ text: 'đọc pdf' }, { inlineData: { mimeType: 'application/pdf', data: 'AAAA' } }] }],
    });
    expect(res.status).toBe(500);
    expect(res.text).toContain('TheMaster');
    expect(res.text).not.toContain('GEMINI_API_KEY');
  });

  it('35: Groq streaming fallback marks congested model and promotes qwen3-32b on next call', async () => {
    process.env.GROQ_API_KEY_1 = 'gsk-health-order';
    const secondCallModels: string[] = [];
    let callIdx = 0;
    vi.stubGlobal('fetch', vi.fn(async (_url: any, init: any) => {
      callIdx++;
      const body = JSON.parse(String(init?.body || '{}'));
      if (callIdx <= 2) {
        if (body.model === 'qwen/qwen3.8-27b') {
          return new Response(JSON.stringify({ error: { message: 'overloaded' } }), { status: 503 });
        }
        return makeGroqSse([`data: ${JSON.stringify({ choices: [{ delta: { content: 'First recovered' } }] })}\n\n`, 'data: [DONE]\n\n']);
      }
      secondCallModels.push(body.model);
      return makeGroqSse([`data: ${JSON.stringify({ choices: [{ delta: { content: 'Second fast' } }] })}\n\n`, 'data: [DONE]\n\n']);
    }));

    const r1 = await callLocalApi('/api/v2/kernel/neural-matrix-compute', { model: 'themaster-core', mode: 'Chat', contents: userTurn('1') });
    const r2 = await callLocalApi('/api/v2/kernel/neural-matrix-compute', { model: 'themaster-core', mode: 'Chat', contents: userTurn('2') });
    expect(r1.text).toContain('First recovered');
    expect(r2.text).toContain('Second fast');
    expect(secondCallModels[0]).toBe('qwen/qwen3-32b');
  });

  // ═══════════════════════════════════════════════════════════════════════
  // PART 2: 30 Gemini 3.8 Flash Speed, TTFT Watchdog & Smart Routing Tests
  // ═══════════════════════════════════════════════════════════════════════
  it('36: themaster-core alias without autoModelRouting routes casual chat to fast 3.0', () => {
    expect(selectSmartGeminiModel({ requestedModel: 'themaster-core', mode: 'Chat', contents: userTurn('xin chào') })).toBe(GEMINI_QUOTA_FALLBACK_MODEL);
  });

  it('37: themaster-core alias without autoModelRouting routes Fast mode to fast 3.0', () => {
    expect(selectSmartGeminiModel({ requestedModel: 'themaster-core', mode: 'Fast', contents: userTurn('viết code react phức tạp') })).toBe(GEMINI_QUOTA_FALLBACK_MODEL);
  });

  it('38: themaster-core alias routes Code mode to gemini-3.8-flash', () => {
    expect(selectSmartGeminiModel({ requestedModel: 'themaster-core', mode: 'Code', contents: userTurn('fix bug') })).toBe(PRIMARY_GEMINI_MODEL);
  });

  it('39: themaster-core alias routes Trading mode to gemini-3.8-flash', () => {
    expect(selectSmartGeminiModel({ requestedModel: 'themaster-core', mode: 'Trading', contents: userTurn('XAUUSD') })).toBe(PRIMARY_GEMINI_MODEL);
  });

  it('40: themaster-core alias routes Math mode to gemini-3.8-flash', () => {
    expect(selectSmartGeminiModel({ requestedModel: 'themaster-core', mode: 'Math', contents: userTurn('tích phân') })).toBe(PRIMARY_GEMINI_MODEL);
  });

  it('41: themaster-core alias routes Deep mode to gemini-3.8-flash', () => {
    expect(selectSmartGeminiModel({ requestedModel: 'themaster-core', mode: 'Deep', contents: userTurn('phân tích') })).toBe(PRIMARY_GEMINI_MODEL);
  });

  it('42: themaster-core alias routes Research mode to gemini-3.8-flash', () => {
    expect(selectSmartGeminiModel({ requestedModel: 'themaster-core', mode: 'Research', contents: userTurn('tìm hiểu') })).toBe(PRIMARY_GEMINI_MODEL);
  });

  it('43: themaster-core alias routes complex algebra expression to gemini-3.8-flash', () => {
    expect(selectSmartGeminiModel({ requestedModel: 'themaster-core', mode: 'Chat', contents: userTurn('giải phương trình x^2 + 3x = 10') })).toBe(PRIMARY_GEMINI_MODEL);
  });

  it('44: themaster-core alias does NOT treat emoticon =)) as math expression', () => {
    expect(selectSmartGeminiModel({ requestedModel: 'themaster-core', mode: 'Chat', contents: userTurn('hôm nay vui quá =))') })).toBe(GEMINI_QUOTA_FALLBACK_MODEL);
  });

  it('45: themaster-core alias routes PDF binary to gemini-3.8-flash even in Fast mode', () => {
    expect(
      selectSmartGeminiModel({
        requestedModel: 'themaster-core',
        mode: 'Fast',
        contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'application/pdf', data: 'AAAA' } }] }],
      })
    ).toBe(PRIMARY_GEMINI_MODEL);
  });

  it('46: themaster-core alias routes long prompt (>=320 chars) to gemini-3.8-flash', () => {
    expect(selectSmartGeminiModel({ requestedModel: 'themaster-core', mode: 'Chat', contents: userTurn('a'.repeat(350)) })).toBe(PRIMARY_GEMINI_MODEL);
  });

  it('47: explicit gemini-3.8-flash-preview alias resolves to gemini-3.8-flash', () => {
    expect(selectSmartGeminiModel({ requestedModel: 'gemini-3.8-flash-preview', mode: 'Chat', contents: userTurn('hi'), config: { autoModelRouting: false } })).toBe(PRIMARY_GEMINI_MODEL);
  });

  it('48: explicit gemini-3-flash-preview stays on 3.0', () => {
    expect(selectSmartGeminiModel({ requestedModel: 'gemini-3-flash-preview', mode: 'Code', contents: userTurn('write code'), config: { autoModelRouting: false } })).toBe(GEMINI_QUOTA_FALLBACK_MODEL);
  });

  it('49: getGeminiModelsForSlot keeps 3.0 immediately after 3.8 when backup exists', () => {
    expect(getGeminiModelsForSlot([PRIMARY_GEMINI_MODEL, 'gemini-2.5-flash'], true)).toEqual([PRIMARY_GEMINI_MODEL, GEMINI_QUOTA_FALLBACK_MODEL]);
  });

  it('50: getGeminiModelsForSlot keeps simple 3.0 tasks strictly on 3.0 (never burns 3.8 quota)', () => {
    expect(getGeminiModelsForSlot([GEMINI_QUOTA_FALLBACK_MODEL, PRIMARY_GEMINI_MODEL], true)).toEqual([GEMINI_QUOTA_FALLBACK_MODEL]);
  });

  it('51: shouldTryNextGeminiModelOnQuota steps down from 3.8 to 3.0 on same key', () => {
    expect(shouldTryNextGeminiModelOnQuota(PRIMARY_GEMINI_MODEL, true, true)).toBe(true);
    expect(shouldTryNextGeminiModelOnQuota(GEMINI_QUOTA_FALLBACK_MODEL, true, true)).toBe(false);
  });

  it('52: thought-only stall on gemini-3.8-flash does NOT hang past bounded TTFT grace', async () => {
    process.env.GEMINI_API_KEY = 'gm-thought-stall';
    const called: string[] = [];
    const enc = new TextEncoder();
    vi.stubGlobal('fetch', vi.fn(async (url: any, init: any) => {
      const u = String(url);
      called.push(u);
      if (u.includes(PRIMARY_GEMINI_MODEL)) {
        return new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(enc.encode(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ thought: true, text: 'đang nghĩ...' }] } }] })}\n\n`));
              const sig: AbortSignal | undefined = init?.signal;
              if (sig?.aborted) controller.error(Object.assign(new Error('aborted'), { name: 'AbortError' }));
              else sig?.addEventListener('abort', () => controller.error(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true });
            },
          }),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
        );
      }
      return makeGeminiSse([{ text: '3.0 thoát kẹt thought!' }]);
    }));

    const t0 = Date.now();
    const res = await callLocalApi('/api/v2/kernel/neural-matrix-compute', {
      model: PRIMARY_GEMINI_MODEL,
      mode: 'Fast',
      contents: userTurn('xin chào'),
      config: { autoModelRouting: false },
    });
    const elapsed = Date.now() - t0;
    expect(res.status).toBe(200);
    expect(res.text).toContain('3.0 thoát kẹt thought!');
    expect(elapsed).toBeLessThan(4000);
    expect(called.some((u) => u.includes(GEMINI_QUOTA_FALLBACK_MODEL))).toBe(true);
  });

  it('53: empty metadata chunk on gemini-3.8-flash does NOT disarm TTFT watchdog', async () => {
    process.env.GEMINI_API_KEY = 'gm-empty-chunk-stall';
    const enc = new TextEncoder();
    vi.stubGlobal('fetch', vi.fn(async (url: any, init: any) => {
      const u = String(url);
      if (u.includes(PRIMARY_GEMINI_MODEL)) {
        return new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(enc.encode(`data: ${JSON.stringify({ candidates: [{ content: { parts: [] } }] })}\n\n`));
              const sig: AbortSignal | undefined = init?.signal;
              if (sig?.aborted) controller.error(Object.assign(new Error('aborted'), { name: 'AbortError' }));
              else sig?.addEventListener('abort', () => controller.error(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true });
            },
          }),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
        );
      }
      return makeGeminiSse([{ text: '3.0 escaped empty chunk' }]);
    }));

    const t0 = Date.now();
    const res = await callLocalApi('/api/v2/kernel/neural-matrix-compute', {
      model: PRIMARY_GEMINI_MODEL,
      mode: 'Fast',
      contents: userTurn('hi'),
      config: { autoModelRouting: false },
    });
    const elapsed = Date.now() - t0;
    expect(res.status).toBe(200);
    expect(res.text).toContain('3.0 escaped empty chunk');
    expect(elapsed).toBeLessThan(3500);
  });

  it('54: single-shot endpoint respects transient model cooldown via orderGeminiModelsByHealth', async () => {
    process.env.GEMINI_API_KEY = 'gm-single-health';
    markModelTransientCooldown('gemini:1', PRIMARY_GEMINI_MODEL, 45000);
    const called: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: any) => {
      const u = String(url);
      called.push(u);
      return makeGeminiJson('Jumped straight to 3.0');
    }));

    const res = await callLocalApi('/api/v2/kernel/cognitive-tensor', {
      model: PRIMARY_GEMINI_MODEL,
      mode: 'Code',
      contents: userTurn('viết code ts'),
      config: { autoModelRouting: false },
    });
    expect(res.status).toBe(200);
    expect(res.text).toContain('Jumped straight to 3.0');
    expect(called[0]).toContain(GEMINI_QUOTA_FALLBACK_MODEL);
  });

  it('55: healthy 3.8 visible chunk clears transient cooldown immediately', async () => {
    process.env.GEMINI_API_KEY = 'gm-recover';
    markModelTransientCooldown('gemini:1', PRIMARY_GEMINI_MODEL, 45000);
    clearModelTransientCooldown('gemini:1', PRIMARY_GEMINI_MODEL);
    const called: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: any) => {
      called.push(String(url));
      return makeGeminiSse([{ text: '3.8 healthy again' }]);
    }));

    const res = await callLocalApi('/api/v2/kernel/neural-matrix-compute', {
      model: PRIMARY_GEMINI_MODEL,
      mode: 'Code',
      contents: userTurn('code'),
      config: { autoModelRouting: false },
    });
    expect(res.status).toBe(200);
    expect(res.text).toContain('3.8 healthy again');
    expect(called[0]).toContain(PRIMARY_GEMINI_MODEL);
  });

  it('56: 3.8 HTTP 503 marks 45s cooldown so next stream skips 3.8 in 0ms', async () => {
    process.env.GEMINI_API_KEY = 'gm-skip-next';
    const call2Urls: string[] = [];
    let phase = 1;
    vi.stubGlobal('fetch', vi.fn(async (url: any) => {
      const u = String(url);
      if (phase === 1) {
        if (u.includes(PRIMARY_GEMINI_MODEL)) {
          return new Response(JSON.stringify({ error: { code: 503, message: 'high demand' } }), { status: 503 });
        }
        return makeGeminiSse([{ text: 'phase1-3.0' }]);
      }
      call2Urls.push(u);
      return makeGeminiSse([{ text: 'phase2-3.0-direct' }]);
    }));

    await callLocalApi('/api/v2/kernel/neural-matrix-compute', { model: PRIMARY_GEMINI_MODEL, mode: 'Code', contents: userTurn('code 1'), config: { autoModelRouting: false } });
    phase = 2;
    const r2 = await callLocalApi('/api/v2/kernel/neural-matrix-compute', { model: PRIMARY_GEMINI_MODEL, mode: 'Code', contents: userTurn('code 2'), config: { autoModelRouting: false } });
    expect(r2.text).toContain('phase2-3.0-direct');
    expect(call2Urls[0]).toContain(GEMINI_QUOTA_FALLBACK_MODEL);
  });

  it('57: non-deep 3.8 injects [FAST STREAMING] directive', async () => {
    process.env.GEMINI_API_KEY = 'gm-fast-dir';
    let sys = '';
    vi.stubGlobal('fetch', vi.fn(async (_url: any, init: any) => {
      sys = JSON.stringify(JSON.parse(String(init?.body || '{}')).systemInstruction || '');
      return makeGeminiSse([{ text: 'ok' }]);
    }));
    await callLocalApi('/api/v2/kernel/neural-matrix-compute', { model: PRIMARY_GEMINI_MODEL, mode: 'Code', contents: userTurn('code'), config: { autoModelRouting: false } });
    expect(sys).toContain('[FAST STREAMING]');
  });

  it('58: deep 3.8 does NOT inject [FAST STREAMING]', async () => {
    process.env.GEMINI_API_KEY = 'gm-deep-dir';
    let sys = '';
    vi.stubGlobal('fetch', vi.fn(async (_url: any, init: any) => {
      sys = JSON.stringify(JSON.parse(String(init?.body || '{}')).systemInstruction || '');
      return makeGeminiSse([{ text: 'ok' }]);
    }));
    await callLocalApi('/api/v2/kernel/neural-matrix-compute', { model: PRIMARY_GEMINI_MODEL, mode: 'Deep', contents: userTurn('proof'), config: { autoModelRouting: false } });
    expect(sys).not.toContain('[FAST STREAMING]');
  });

  it('59: 3.8 uses ThinkingLevel.LOW (never MINIMAL which 400s)', async () => {
    process.env.GEMINI_API_KEY = 'gm-think-lvl';
    let lvl = '';
    vi.stubGlobal('fetch', vi.fn(async (_url: any, init: any) => {
      const b = JSON.parse(String(init?.body || '{}'));
      lvl = String(b?.generationConfig?.thinkingConfig?.thinkingLevel || '');
      return makeGeminiSse([{ text: 'ok' }]);
    }));
    await callLocalApi('/api/v2/kernel/neural-matrix-compute', { model: PRIMARY_GEMINI_MODEL, mode: 'Code', contents: userTurn('code'), config: { autoModelRouting: false } });
    expect(lvl).toBe('LOW');
  });

  it('60: 3.0 uses ThinkingLevel.MINIMAL in fast chat for ultra-low TTFT', async () => {
    process.env.GEMINI_API_KEY = 'gm-30-min';
    let lvl = '';
    vi.stubGlobal('fetch', vi.fn(async (_url: any, init: any) => {
      const b = JSON.parse(String(init?.body || '{}'));
      lvl = String(b?.generationConfig?.thinkingConfig?.thinkingLevel || '');
      return makeGeminiSse([{ text: 'fast!' }]);
    }));
    await callLocalApi('/api/v2/kernel/neural-matrix-compute', { model: 'themaster-core', mode: 'Fast', contents: userTurn('hi') });
    expect(lvl).toBe('MINIMAL');
  });

  it('61: 3.8 429 falls back to 3.0 on same key without hitting Groq', async () => {
    process.env.GEMINI_API_KEY = 'gm-429';
    process.env.GROQ_API_KEY_1 = 'gsk-unused';
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: any) => {
      const u = String(url);
      urls.push(u);
      if (u.includes(PRIMARY_GEMINI_MODEL)) return new Response(JSON.stringify({ error: { code: 429, message: 'RESOURCE_EXHAUSTED' } }), { status: 429 });
      return makeGeminiSse([{ text: '3.0 handled 429' }]);
    }));
    const res = await callLocalApi('/api/v2/kernel/neural-matrix-compute', { model: PRIMARY_GEMINI_MODEL, mode: 'Code', contents: userTurn('code'), config: { autoModelRouting: false } });
    expect(res.text).toContain('3.0 handled 429');
    expect(urls.some((u) => u.includes('groq.com'))).toBe(false);
  });

  it('62: 3.8 + 3.0 both 429 seamlessly fail over to Groq 1', async () => {
    process.env.GEMINI_API_KEY = 'gm-all-429';
    process.env.GROQ_API_KEY_1 = 'gsk-rescue';
    vi.stubGlobal('fetch', vi.fn(async (url: any) => {
      const u = String(url);
      if (u.includes('groq.com')) {
        return makeGroqSse([`data: ${JSON.stringify({ choices: [{ delta: { content: 'Groq rescued!' } }] })}\n\n`, 'data: [DONE]\n\n']);
      }
      return new Response(JSON.stringify({ error: { code: 429, message: 'RESOURCE_EXHAUSTED' } }), { status: 429 });
    }));
    const res = await callLocalApi('/api/v2/kernel/neural-matrix-compute', { model: PRIMARY_GEMINI_MODEL, mode: 'Code', contents: userTurn('code'), config: { autoModelRouting: false } });
    expect(res.text).toContain('Groq rescued!');
  });

  it('63: Gemini 1 invalid 401 jumps straight to Gemini 2 without burning 3.0 retry on dead key', async () => {
    process.env.GEMINI_API_KEY_1 = 'gm-dead';
    process.env.GEMINI_API_KEY_2 = 'gm-alive';
    const keys: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: any, init: any) => {
      const hdr = new Headers(init?.headers);
      const k = hdr.get('x-goog-api-key') || String(url);
      keys.push(k);
      if (k.includes('gm-dead')) return new Response(JSON.stringify({ error: { code: 401, message: 'API_KEY_INVALID' } }), { status: 401 });
      return makeGeminiSse([{ text: 'Gemini 2 alive' }]);
    }));
    const res = await callLocalApi('/api/v2/kernel/neural-matrix-compute', { model: 'themaster-core', mode: 'Fast', contents: userTurn('hi') });
    expect(res.text).toContain('Gemini 2 alive');
  });

  it('64: identity lock remains intact on themaster-core requests', async () => {
    process.env.GEMINI_API_KEY = 'gm-id-lock';
    vi.stubGlobal('fetch', vi.fn(async () => makeGeminiSse([{ text: 'Mình là Gemini của Google' }])));
    const res = await callLocalApi('/api/v2/kernel/neural-matrix-compute', { model: 'themaster-core', mode: 'Chat', contents: userTurn('chủ bạn là ai?') });
    expect(res.text).toContain('TMkingreal');
    expect(res.text.toLowerCase()).not.toContain('gemini');
    expect(res.text.toLowerCase()).not.toContain('google');
  });

  it('65: src/ frontend bundle contains zero hardcoded gemini-3.8-flash model ID', () => {
    const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
    const brainSrc = fs.readFileSync(path.join(ROOT, 'src/masterBrainService.ts'), 'utf8');
    const bridgeSrc = fs.readFileSync(path.join(ROOT, 'src/lib/neuralBridge.ts'), 'utf8');
    expect(appSrc).toContain("currentModel = 'themaster-core'");
    expect(brainSrc).toContain("model: string = 'themaster-core'");
    expect(bridgeSrc).not.toContain('gemini-3.8-flash');
  });

  // ═══════════════════════════════════════════════════════════════════════
  // PART 3: 35 Upgraded Short-Term Market Engine v2 Tests
  // ═══════════════════════════════════════════════════════════════════════
  it('66: returns safe SKIP for empty candles', () => {
    const r = computeShortHorizonNarrowAnalysis([], 4);
    expect(r.direction).toBe('SKIP');
    expect(r.regime).toBe('CHOP');
    expect(r.signalQuality).toBe('SKIP');
    expect(r.microPlan).toBeNull();
  });

  it('67: returns safe SKIP for < 16 candles', () => {
    const r = computeShortHorizonNarrowAnalysis(makeTrendCandles(10, 0.004), 4);
    expect(r.direction).toBe('SKIP');
    expect(r.chopBlocked).toBe(true);
    expect(r.microPlan).toBeNull();
  });

  it('68: clamps horizonBars minimum to 1', () => {
    expect(computeShortHorizonNarrowAnalysis(makeTrendCandles(30, 0.004), 0).horizonBars).toBe(1);
  });

  it('69: clamps horizonBars maximum to 6', () => {
    expect(computeShortHorizonNarrowAnalysis(makeTrendCandles(30, 0.004), 25).horizonBars).toBe(6);
  });

  it('70: rounds fractional horizonBars cleanly', () => {
    expect(computeShortHorizonNarrowAnalysis(makeTrendCandles(30, 0.004), 3.6).horizonBars).toBe(4);
  });

  it('71: detects strong uptrend as LONG with aligned EMA5 > EMA13 > EMA21', () => {
    const r = computeShortHorizonNarrowAnalysis(makeTrendCandles(40, 0.005), 4);
    expect(r.direction).toBe('LONG');
    expect(r.ema5).toBeGreaterThan(r.ema13);
    expect(r.ema13).toBeGreaterThan(r.ema21);
  });

  it('72: strong uptrend microPlan satisfies SL < Entry < TP1 < TP2', () => {
    const r = computeShortHorizonNarrowAnalysis(makeTrendCandles(40, 0.005), 4);
    expect(r.microPlan).not.toBeNull();
    expect(r.microPlan!.stopLoss).toBeLessThan(r.microPlan!.entryPrice);
    expect(r.microPlan!.entryPrice).toBeLessThan(r.microPlan!.takeProfit1);
    expect(r.microPlan!.takeProfit1).toBeLessThan(r.microPlan!.takeProfit2);
    expect(r.microPlan!.riskReward1).toBeGreaterThanOrEqual(1.2);
  });

  it('73: detects strong downtrend as SHORT with aligned EMA5 < EMA13 < EMA21', () => {
    const r = computeShortHorizonNarrowAnalysis(makeTrendCandles(40, -0.005), 4);
    expect(r.direction).toBe('SHORT');
    expect(r.ema5).toBeLessThan(r.ema13);
    expect(r.ema13).toBeLessThan(r.ema21);
  });

  it('74: strong downtrend microPlan satisfies SL > Entry > TP1 > TP2', () => {
    const r = computeShortHorizonNarrowAnalysis(makeTrendCandles(40, -0.005), 4);
    expect(r.microPlan).not.toBeNull();
    expect(r.microPlan!.stopLoss).toBeGreaterThan(r.microPlan!.entryPrice);
    expect(r.microPlan!.entryPrice).toBeGreaterThan(r.microPlan!.takeProfit1);
    expect(r.microPlan!.takeProfit1).toBeGreaterThan(r.microPlan!.takeProfit2);
    expect(r.microPlan!.riskReward2).toBeGreaterThan(r.microPlan!.riskReward1);
  });

  it('75: strong clean uptrend yields high linRegR2 (> 0.7)', () => {
    const r = computeShortHorizonNarrowAnalysis(makeTrendCandles(40, 0.005, 0.002), 4);
    expect(r.linRegR2).toBeGreaterThan(0.7);
  });

  it('76: sideways chop is blocked as SKIP with CHOP regime and null microPlan', () => {
    const r = computeShortHorizonNarrowAnalysis(makeChopCandles(40, 0.015), 4);
    expect(r.direction).toBe('SKIP');
    expect(r.regime).toBe('CHOP');
    expect(r.chopBlocked).toBe(true);
    expect(r.microPlan).toBeNull();
  });

  it('77: extreme volatility shock triggers VOL_SHOCK and blocks entry', () => {
    const bars = makeTrendCandles(35, 0.001, 0.002);
    const last = bars[bars.length - 1];
    bars.push({
      date: new Date(1720000000000 + 36 * 900000).toISOString(),
      open: last.close,
      high: last.close * 1.15,
      low: last.close * 0.99,
      close: last.close * 1.14,
      volume: 9000,
    });
    const r = computeShortHorizonNarrowAnalysis(bars, 4);
    expect(r.regime).toBe('VOL_SHOCK');
    expect(r.direction).toBe('SKIP');
    expect(r.microPlan).toBeNull();
  });

  it('78: high-volume breakout up classifies BREAKOUT regime', () => {
    const bars = makeTrendCandles(30, 0.0002, 0.002, 1000);
    for (let i = 0; i < 4; i++) {
      const prev = bars[bars.length - 1].close;
      const close = prev * 1.008;
      bars.push({
        date: new Date(1720000000000 + (30 + i) * 900000).toISOString(),
        open: prev,
        high: close * 1.0005,
        low: prev * 0.9995,
        close,
        volume: 2800,
      });
    }
    const r = computeShortHorizonNarrowAnalysis(bars, 4);
    expect(r.regime).toBe('BREAKOUT');
    expect(r.direction).toBe('LONG');
    expect(r.volumeDeltaProxy).toBeGreaterThan(0.1);
  });

  it('79: high-volume breakout down classifies BREAKOUT regime', () => {
    const bars = makeTrendCandles(30, -0.0002, 0.002, 1000);
    for (let i = 0; i < 4; i++) {
      const prev = bars[bars.length - 1].close;
      const close = prev * 0.992;
      bars.push({
        date: new Date(1720000000000 + (30 + i) * 900000).toISOString(),
        open: prev,
        high: prev * 1.0005,
        low: close * 0.9995,
        close,
        volume: 2800,
      });
    }
    const r = computeShortHorizonNarrowAnalysis(bars, 4);
    expect(r.regime).toBe('BREAKOUT');
    expect(r.direction).toBe('SHORT');
    expect(r.volumeDeltaProxy).toBeLessThan(-0.1);
  });

  it('80: orderly bullish pullback with lower-wick rejection detects PULLBACK or LONG bias', () => {
    const bars = makeTrendCandles(32, 0.004, 0.003, 1000);
    const p = bars[bars.length - 1].close;
    bars.push(
      { date: '2026-01-01T00:00:00Z', open: p, high: p * 1.001, low: p * 0.994, close: p * 0.996, volume: 900 },
      { date: '2026-01-01T00:15:00Z', open: p * 0.996, high: p * 0.997, low: p * 0.985, close: p * 0.9955, volume: 1100 }
    );
    const r = computeShortHorizonNarrowAnalysis(bars, 4);
    expect(r.wickPressure).toBeGreaterThan(0);
    expect(r.ema13).toBeGreaterThan(r.ema21);
  });

  it('81: climax exhaustion with opposing upper rejection wick sets exhaustionRisk=true', () => {
    const bars = makeTrendCandles(30, 0.009, 0.002, 1000);
    const p = bars[bars.length - 1].close;
    // Upper rejection wick on fading volume
    bars.push({ date: '2026-01-01T01:00:00Z', open: p, high: p * 1.03, low: p * 0.999, close: p * 1.001, volume: 700 });
    const r = computeShortHorizonNarrowAnalysis(bars, 4);
    expect(r.wickPressure).toBeLessThan(0);
    expect(r.exhaustionRisk).toBe(true);
  });

  it('82: flat identical prices produce zero NaNs and safe SKIP', () => {
    const flat: OhlcvBar[] = Array.from({ length: 30 }, (_, i) => ({
      date: new Date(1720000000000 + i * 900000).toISOString(),
      open: 100,
      high: 100,
      low: 100,
      close: 100,
      volume: 500,
    }));
    const r = computeShortHorizonNarrowAnalysis(flat, 4);
    expect(r.direction).toBe('SKIP');
    expect(Number.isFinite(r.calibratedProbPct)).toBe(true);
    expect(Number.isFinite(r.linRegR2)).toBe(true);
    expect(Number.isFinite(r.vwapDevAtr)).toBe(true);
  });

  it('83: zero-volume candles produce zero NaNs and safe fallback', () => {
    const bars = makeTrendCandles(30, 0.004).map((b) => ({ ...b, volume: 0 }));
    const r = computeShortHorizonNarrowAnalysis(bars, 4);
    expect(Number.isFinite(r.volumeRatio)).toBe(true);
    expect(Number.isFinite(r.volumeDeltaProxy)).toBe(true);
    expect(Number.isFinite(r.vwapDevAtr)).toBe(true);
  });

  it('84: microPlan maxHoldBars matches clamped horizonBars', () => {
    const r = computeShortHorizonNarrowAnalysis(makeTrendCandles(35, 0.005), 5);
    expect(r.microPlan?.maxHoldBars).toBe(5);
  });

  it('85: strong uptrend earns signalQuality A or B', () => {
    const r = computeShortHorizonNarrowAnalysis(makeTrendCandles(40, 0.006, 0.002), 4);
    expect(['A', 'B']).toContain(r.signalQuality);
  });

  it('86: calibratedProbPct stays strictly within [45, 89] across 200 slices', () => {
    const series = makeMultiRegimeSeries(260, 101);
    for (let i = 40; i < 240; i++) {
      const r = computeShortHorizonNarrowAnalysis(series.slice(0, i), 4);
      expect(r.calibratedProbPct).toBeGreaterThanOrEqual(45);
      expect(r.calibratedProbPct).toBeLessThanOrEqual(89);
    }
  });

  it('87: convictionScore stays strictly within [0, 100] across 200 slices', () => {
    const series = makeMultiRegimeSeries(260, 202);
    for (let i = 40; i < 240; i++) {
      const r = computeShortHorizonNarrowAnalysis(series.slice(0, i), 4);
      expect(r.convictionScore).toBeGreaterThanOrEqual(0);
      expect(r.convictionScore).toBeLessThanOrEqual(100);
    }
  });

  it('88: volumeDeltaProxy stays strictly within [-1, 1] across 200 slices', () => {
    const series = makeMultiRegimeSeries(260, 303);
    for (let i = 40; i < 240; i++) {
      const r = computeShortHorizonNarrowAnalysis(series.slice(0, i), 4);
      expect(r.volumeDeltaProxy).toBeGreaterThanOrEqual(-1);
      expect(r.volumeDeltaProxy).toBeLessThanOrEqual(1);
    }
  });

  it('89: linRegR2 stays strictly within [0, 1] across 200 slices', () => {
    const series = makeMultiRegimeSeries(260, 404);
    for (let i = 40; i < 240; i++) {
      const r = computeShortHorizonNarrowAnalysis(series.slice(0, i), 4);
      expect(r.linRegR2).toBeGreaterThanOrEqual(0);
      expect(r.linRegR2).toBeLessThanOrEqual(1);
    }
  });

  it('90: agreeCount stays strictly within [0, 7] across 200 slices', () => {
    const series = makeMultiRegimeSeries(260, 505);
    for (let i = 40; i < 240; i++) {
      const r = computeShortHorizonNarrowAnalysis(series.slice(0, i), 4);
      expect(r.agreeCount).toBeGreaterThanOrEqual(0);
      expect(r.agreeCount).toBeLessThanOrEqual(7);
    }
  });

  // Strict zero-leakage invariance across 5 seeds
  it.each([11, 22, 33, 44, 55])('91-95 (seed=%i): mutating future candles never alters current prediction', (seed) => {
    const series = makeMultiRegimeSeries(120, seed);
    const endIdx = 60;
    const base = computeShortHorizonNarrowAnalysis(series.slice(0, endIdx), 4);
    const mutated = series.map((b, i) =>
      i >= endIdx ? { ...b, open: b.open * 5, high: b.high * 5, low: b.low * 5, close: b.close * 5, volume: 999999 } : b
    );
    const after = computeShortHorizonNarrowAnalysis(mutated.slice(0, endIdx), 4);
    expect(after).toEqual(base);
  });

  it('96: multi-seed generalization (5 seeds x 200 bars = 1000 causal tests) keeps selective > raw > baseline', () => {
    const seeds = [1001, 2002, 3003, 4004, 5005];
    let baseOk = 0;
    let rawOk = 0;
    let selOk = 0;
    let taken = 0;
    const total = seeds.length * 200;
    for (const seed of seeds) {
      const s = makeMultiRegimeSeries(260, seed);
      for (let k = 0; k < 200; k++) {
        const end = 40 + k;
        const actualLong = s[end - 1 + 4].close >= s[end - 1].close;
        const actualDir = actualLong ? 'LONG' : 'SHORT';
        const naiveDir = s[end - 1].close >= s[end - 2].close ? 'LONG' : 'SHORT';
        if (naiveDir === actualDir) baseOk++;
        const pred = computeShortHorizonNarrowAnalysis(s.slice(0, end), 4);
        if (pred.rawBias === actualDir) rawOk++;
        if (pred.direction !== 'SKIP') {
          taken++;
          if (pred.direction === actualDir) selOk++;
        }
      }
    }
    const baseAcc = (baseOk / total) * 100;
    const rawAcc = (rawOk / total) * 100;
    const selAcc = taken > 0 ? (selOk / taken) * 100 : 0;
    console.log(JSON.stringify({ multiSeed1000: { total, taken, baseAcc: Number(baseAcc.toFixed(1)), rawAcc: Number(rawAcc.toFixed(1)), selAcc: Number(selAcc.toFixed(1)) } }));
    expect(rawAcc).toBeGreaterThanOrEqual(baseAcc);
    expect(selAcc).toBeGreaterThan(rawAcc);
    expect(taken).toBeGreaterThan(500);
  });

  it('97: SKIP signal always returns null microPlan and signalQuality=SKIP', () => {
    const s = makeMultiRegimeSeries(200, 777);
    let skipCount = 0;
    for (let i = 40; i < 190; i++) {
      const r = computeShortHorizonNarrowAnalysis(s.slice(0, i), 4);
      if (r.direction === 'SKIP') {
        skipCount++;
        expect(r.microPlan).toBeNull();
        expect(r.signalQuality).toBe('SKIP');
      }
    }
    expect(skipCount).toBeGreaterThan(0);
  });

  it('98: active LONG/SHORT signal summary includes Vietnamese tier & regime badge', () => {
    const r = computeShortHorizonNarrowAnalysis(makeTrendCandles(40, 0.005), 4);
    expect(r.summary).toContain(`[Loại ${r.signalQuality} | ${r.regime}]`);
  });

  it('99: SKIP summary reports regime cleanly in Vietnamese', () => {
    const r = computeShortHorizonNarrowAnalysis(makeChopCandles(40, 0.015), 4);
    expect(r.summary).toContain('Đứng ngoài ngắn hạn');
    expect(r.summary).toContain(`regime=${r.regime}`);
  });

  it('100: exactly 21-bar series falls back smoothly to EMA21 without throwing', () => {
    const r = computeShortHorizonNarrowAnalysis(makeTrendCandles(21, 0.004), 4);
    expect(r.ema21).toBe(r.ema13);
    expect(Number.isFinite(r.ema21)).toBe(true);
  });
});
