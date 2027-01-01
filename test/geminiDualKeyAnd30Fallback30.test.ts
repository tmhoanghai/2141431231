import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import handler from '../api/index';
import {
  clearProviderCooldowns,
  GEMINI_QUOTA_FALLBACK_MODEL,
  getGeminiModelsForSlot,
  getProviderFailoverStatus,
  GROQ_CHAT_COMPLETIONS_URL,
  isSlotInCooldown,
  markSlotCooldown,
  PRIMARY_GEMINI_MODEL,
  resolveLlmKeySlots,
  selectFastOrderedSlots,
  shouldTryNextGeminiModelOnQuota,
} from '../api/_llmFailover';

const ROOT = process.cwd();

function countFilesRecursive(dir: string): number {
  let count = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    count += entry.isDirectory() ? countFilesRecursive(full) : 1;
  }
  return count;
}

describe('Dual Gemini API Key & 3.8 -> 3.0 Flash Preview Quota Failover (30 tests)', () => {
  const ORIGINAL_ENV = { ...process.env };
  const ENV_KEYS_TO_CLEAR = [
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

  beforeEach(() => {
    clearProviderCooldowns();
    for (const k of ENV_KEYS_TO_CLEAR) {
      delete process.env[k];
    }
  });

  afterEach(() => {
    clearProviderCooldowns();
    process.env = { ...ORIGINAL_ENV };
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function callLocalApi(url: string, method = 'GET', body?: any) {
    const server = http.createServer((req, res) => {
      void handler(req, res);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as { port: number };
    try {
      const resp = await fetch(`http://127.0.0.1:${addr.port}${url}`, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      return { status: resp.status, text: await resp.text() };
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }

  function makeGeminiSseResponse(text: string) {
    const payload = `data: ${JSON.stringify({
      candidates: [{ content: { parts: [{ text }] } }],
    })}\n\n`;
    return new Response(
      new ReadableStream({
        start(ctrl) {
          ctrl.enqueue(new TextEncoder().encode(payload));
          ctrl.close();
        },
      }),
      { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
    );
  }

  function extractKeyFromInit(init?: any): string {
    const headers = init?.headers;
    if (!headers) return '';
    if (typeof headers.get === 'function') {
      return String(headers.get('x-goog-api-key') || '');
    }
    return String(headers['x-goog-api-key'] || headers['X-Goog-Api-Key'] || '');
  }

  it('01: PRIMARY_GEMINI_MODEL equals gemini-3.8-flash', () => {
    expect(PRIMARY_GEMINI_MODEL).toBe('gemini-3.8-flash');
  });

  it('02: GEMINI_QUOTA_FALLBACK_MODEL equals gemini-3-flash-preview', () => {
    expect(GEMINI_QUOTA_FALLBACK_MODEL).toBe('gemini-3-flash-preview');
  });

  it('03: .env.example declares GEMINI_API_KEY and GEMINI_API_KEY_2 without secrets', () => {
    const envExample = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8');
    expect(envExample).toMatch(/^GEMINI_API_KEY=\s*$/m);
    expect(envExample).toMatch(/^GEMINI_API_KEY_2=\s*$/m);
  });

  it('04: resolveLlmKeySlots maps GEMINI_API_KEY + GEMINI_API_KEY_2 in order', () => {
    const slots = resolveLlmKeySlots({
      GEMINI_API_KEY: 'gem_primary_1',
      GEMINI_API_KEY_2: 'gem_backup_2',
    });
    expect(slots.map((s) => `${s.slotId}:${s.label}:${s.apiKey}`)).toEqual([
      'gemini:1:gemini:gem_primary_1',
      'gemini:2:gemini-2:gem_backup_2',
    ]);
  });

  it('05: resolveLlmKeySlots orders gemini -> gemini-2 -> groq-1 -> groq-2', () => {
    const slots = resolveLlmKeySlots({
      GEMINI_API_KEY: 'g1',
      GEMINI_API_KEY_2: 'g2',
      GROQ_API_KEY_1: 'q1',
      GROQ_API_KEY_2: 'q2',
    });
    expect(slots.map((s) => s.label)).toEqual(['gemini', 'gemini-2', 'groq-1', 'groq-2']);
  });

  it('06: resolveLlmKeySlots deduplicates identical GEMINI_API_KEY and GEMINI_API_KEY_2', () => {
    const slots = resolveLlmKeySlots({
      GEMINI_API_KEY: 'same_key',
      GEMINI_API_KEY_2: 'same_key',
    });
    expect(slots).toHaveLength(1);
    expect(slots[0].label).toBe('gemini');
  });

  it('07: resolveLlmKeySlots accepts GEMINI_API_KEY_1 + GEMINI_API_KEY_2 pair', () => {
    const slots = resolveLlmKeySlots({
      GEMINI_API_KEY_1: 'first',
      GEMINI_API_KEY_2: 'second',
    });
    expect(slots.map((s) => `${s.label}:${s.apiKey}`)).toEqual(['gemini:first', 'gemini-2:second']);
  });

  it('08: getProviderFailoverStatus counts 2 Gemini keys and leaks zero secrets', () => {
    const status = getProviderFailoverStatus({
      GEMINI_API_KEY: 'AIzaSECRET_111',
      GEMINI_API_KEY_2: 'AIzaSECRET_222',
    });
    expect(status.geminiConfigured).toBe(true);
    expect(status.geminiKeysCount).toBe(2);
    expect(JSON.stringify(status)).not.toContain('AIzaSECRET_111');
    expect(JSON.stringify(status)).not.toContain('AIzaSECRET_222');
  });

  it('09: getGeminiModelsForSlot returns [3.8, 3.0 preview] when backup slot exists', () => {
    expect(
      getGeminiModelsForSlot(['gemini-3.8-flash', 'gemini-3-flash-preview', 'gemini-3.1-flash-lite'], true)
    ).toEqual(['gemini-3.8-flash', 'gemini-3-flash-preview']);
  });

  it('10: getGeminiModelsForSlot injects gemini-3-flash-preview even if caller passes only gemini-3.8-flash', () => {
    expect(getGeminiModelsForSlot(['gemini-3.8-flash'], true)).toEqual([
      'gemini-3.8-flash',
      'gemini-3-flash-preview',
    ]);
  });

  it('11: getGeminiModelsForSlot preserves full deduplicated list when no backup slot exists', () => {
    const full = ['gemini-3.8-flash', 'gemini-3-flash-preview', 'gemini-3.1-flash-lite', 'gemini-2.5-flash'];
    expect(getGeminiModelsForSlot([...full, 'gemini-3.8-flash'], false)).toEqual(full);
  });

  it('12: getGeminiModelsForSlot returns default dual-model list for empty input with backup slot', () => {
    expect(getGeminiModelsForSlot([], true)).toEqual(['gemini-3.8-flash', 'gemini-3-flash-preview']);
  });

  it('13: getGeminiModelsForSlot returns full default list for empty input without backup slot', () => {
    expect(getGeminiModelsForSlot([], false)).toEqual([
      'gemini-3.8-flash',
      'gemini-3-flash-preview',
      'gemini-3.1-flash-lite',
      'gemini-2.5-flash',
      'gemini-2.5-flash-lite',
    ]);
  });

  it('14: getGeminiModelsForSlot keeps specialized non-3.8 model list capped to 2 with backup slot', () => {
    expect(
      getGeminiModelsForSlot(['gemini-3.5-transcribe', 'gemini-3.8-flash', 'gemini-2.5-flash'], true)
    ).toEqual(['gemini-3.5-transcribe', 'gemini-3.8-flash']);
  });

  it('15: shouldTryNextGeminiModelOnQuota returns true on 3.8 when next model exists even with backup slot', () => {
    expect(shouldTryNextGeminiModelOnQuota('gemini-3.8-flash', true, true)).toBe(true);
  });

  it('16: shouldTryNextGeminiModelOnQuota returns false on 3.0 preview when backup slot exists so key rotates', () => {
    expect(shouldTryNextGeminiModelOnQuota('gemini-3-flash-preview', true, true)).toBe(false);
    expect(shouldTryNextGeminiModelOnQuota('gemini-3-flash-preview', false, true)).toBe(false);
  });

  it('17: shouldTryNextGeminiModelOnQuota returns true on all models when no backup slot exists and next exists', () => {
    expect(shouldTryNextGeminiModelOnQuota('gemini-3.8-flash', true, false)).toBe(true);
    expect(shouldTryNextGeminiModelOnQuota('gemini-3-flash-preview', true, false)).toBe(true);
    expect(shouldTryNextGeminiModelOnQuota('gemini-2.5-flash-lite', false, false)).toBe(false);
  });

  it('18: selectFastOrderedSlots skips cooled-down gemini:1 and selects gemini:2 in 0ms', () => {
    const slots = resolveLlmKeySlots({
      GEMINI_API_KEY: 'k1',
      GEMINI_API_KEY_2: 'k2',
      GROQ_API_KEY_1: 'q1',
    });
    markSlotCooldown(slots[0], 60_000, 'rate_limit', 429, 1_000);
    const ordered = selectFastOrderedSlots(slots, 2_000);
    expect(ordered.activeSlots.map((s) => s.label)).toEqual(['gemini-2', 'groq-1']);
    expect(ordered.skippedSlots.map((s) => s.label)).toEqual(['gemini']);
  });

  it('19: selectFastOrderedSlots allows both Gemini keys when allowGroq=false (audio/video)', () => {
    const slots = resolveLlmKeySlots({
      GEMINI_API_KEY: 'k1',
      GEMINI_API_KEY_2: 'k2',
      GROQ_API_KEY_1: 'q1',
    });
    const ordered = selectFastOrderedSlots(slots, 2_000, { allowGroq: false });
    expect(ordered.activeSlots.map((s) => s.label)).toEqual(['gemini', 'gemini-2']);
  });

  it('20: /api/health reports geminiKeysCount=2 and fallbackModels ordered 3.8 -> 3.0 preview -> 3.1 lite', async () => {
    process.env.GEMINI_API_KEY = 'gem_h1';
    process.env.GEMINI_API_KEY_2 = 'gem_h2';
    const res = await callLocalApi('/api/health');
    expect(res.status).toBe(200);
    const json = JSON.parse(res.text);
    expect(json.providers.geminiKeysCount).toBe(2);
    expect(json.fallbackModels[0]).toBe('gemini-3.8-flash');
    expect(json.fallbackModels[1]).toBe('gemini-3-flash-preview');
    expect(json.fallbackModels[2]).toBe('gemini-3.1-flash-lite');
    expect(res.text).not.toContain('gem_h1');
    expect(res.text).not.toContain('gem_h2');
  });

  it('21: single-shot steps down Key 1: 3.8 (429) -> Key 1: 3.0 Flash Preview (200) without locking Key 1', async () => {
    process.env.GEMINI_API_KEY = 'gem_key_1';
    process.env.GEMINI_API_KEY_2 = 'gem_key_2';
    const realFetch = globalThis.fetch;
    const trace: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: any, init?: any) => {
        const url = String(input);
        if (!url.includes('generativelanguage.googleapis.com')) {
          return realFetch(input, init);
        }
        const key = extractKeyFromInit(init);
        const model = url.match(/models\/([^:?]+)/)?.[1] || 'unknown';
        trace.push(`${key}:${model}`);
        if (model === 'gemini-3.8-flash') {
          return new Response(
            JSON.stringify({ error: { code: 429, message: 'Quota exceeded', status: 'RESOURCE_EXHAUSTED' } }),
            { status: 429 }
          );
        }
        return new Response(
          JSON.stringify({ candidates: [{ content: { parts: [{ text: 'OK from 3.0 preview key 1' }] } }] }),
          { status: 200 }
        );
      })
    );

    const res = await callLocalApi('/api/v2/kernel/cognitive-tensor', 'POST', {
      contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
      model: 'gemini-3.8-flash',
    });
    expect(res.status).toBe(200);
    expect(JSON.parse(res.text).text).toBe('OK from 3.0 preview key 1');
    expect(trace).toEqual(['gem_key_1:gemini-3.8-flash', 'gem_key_1:gemini-3-flash-preview']);
    expect(isSlotInCooldown('gemini:1')).toBe(false);
    expect(isSlotInCooldown('gemini:2')).toBe(false);
  });

  it('22: single-shot rotates Key 1 (3.8 & 3.0 both 429) -> Key 2 (3.8 200) and cools down Key 1', async () => {
    process.env.GEMINI_API_KEY = 'gem_key_1';
    process.env.GEMINI_API_KEY_2 = 'gem_key_2';
    const realFetch = globalThis.fetch;
    const trace: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: any, init?: any) => {
        const url = String(input);
        if (!url.includes('generativelanguage.googleapis.com')) {
          return realFetch(input, init);
        }
        const key = extractKeyFromInit(init);
        const model = url.match(/models\/([^:?]+)/)?.[1] || 'unknown';
        trace.push(`${key}:${model}`);
        if (key === 'gem_key_1') {
          return new Response(
            JSON.stringify({ error: { code: 429, message: 'RESOURCE_EXHAUSTED' } }),
            { status: 429 }
          );
        }
        return new Response(
          JSON.stringify({ candidates: [{ content: { parts: [{ text: 'OK from key 2 3.8' }] } }] }),
          { status: 200 }
        );
      })
    );

    const res = await callLocalApi('/api/v2/kernel/cognitive-tensor', 'POST', {
      contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
      model: 'gemini-3.8-flash',
    });
    expect(res.status).toBe(200);
    expect(JSON.parse(res.text).text).toBe('OK from key 2 3.8');
    expect(trace).toEqual([
      'gem_key_1:gemini-3.8-flash',
      'gem_key_1:gemini-3-flash-preview',
      'gem_key_2:gemini-3.8-flash',
    ]);
    expect(isSlotInCooldown('gemini:1')).toBe(true);
    expect(isSlotInCooldown('gemini:2')).toBe(false);
  });

  it('23: single-shot runs full chain Key1(3.8->3.0) -> Key2(3.8->3.0) -> Groq1(200)', async () => {
    process.env.GEMINI_API_KEY = 'gem_key_1';
    process.env.GEMINI_API_KEY_2 = 'gem_key_2';
    process.env.GROQ_API_KEY_1 = 'gsk_backup_1';
    const realFetch = globalThis.fetch;
    const trace: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: any, init?: any) => {
        const url = String(input);
        if (url.includes('generativelanguage.googleapis.com')) {
          const key = extractKeyFromInit(init);
          const model = url.match(/models\/([^:?]+)/)?.[1] || 'unknown';
          trace.push(`${key}:${model}`);
          return new Response(JSON.stringify({ error: { code: 429, message: '429 quota' } }), { status: 429 });
        }
        if (url === GROQ_CHAT_COMPLETIONS_URL) {
          trace.push('groq-1');
          return new Response(
            JSON.stringify({ model: 'qwen/qwen3.8-27b', choices: [{ message: { content: 'Groq rescued!' } }] }),
            { status: 200 }
          );
        }
        return realFetch(input, init);
      })
    );

    const res = await callLocalApi('/api/v2/kernel/cognitive-tensor', 'POST', {
      contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
      model: 'gemini-3.8-flash',
    });
    expect(res.status).toBe(200);
    expect(JSON.parse(res.text).text).toBe('Groq rescued!');
    expect(trace).toEqual([
      'gem_key_1:gemini-3.8-flash',
      'gem_key_1:gemini-3-flash-preview',
      'gem_key_2:gemini-3.8-flash',
      'gem_key_2:gemini-3-flash-preview',
      'groq-1',
    ]);
    expect(isSlotInCooldown('gemini:1')).toBe(true);
    expect(isSlotInCooldown('gemini:2')).toBe(true);
  });

  it('24: single-shot auth error (401) on Key 1 skips 3.0 preview and jumps straight to Key 2', async () => {
    process.env.GEMINI_API_KEY = 'bad_gem_1';
    process.env.GEMINI_API_KEY_2 = 'good_gem_2';
    const realFetch = globalThis.fetch;
    const trace: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: any, init?: any) => {
        const url = String(input);
        if (!url.includes('generativelanguage.googleapis.com')) {
          return realFetch(input, init);
        }
        const key = extractKeyFromInit(init);
        const model = url.match(/models\/([^:?]+)/)?.[1] || 'unknown';
        trace.push(`${key}:${model}`);
        if (key === 'bad_gem_1') {
          return new Response(JSON.stringify({ error: { code: 401, message: 'API_KEY_INVALID' } }), { status: 401 });
        }
        return new Response(
          JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Key 2 OK' }] } }] }),
          { status: 200 }
        );
      })
    );

    const res = await callLocalApi('/api/v2/kernel/cognitive-tensor', 'POST', {
      contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
      model: 'gemini-3.8-flash',
    });
    expect(res.status).toBe(200);
    expect(trace).toEqual(['bad_gem_1:gemini-3.8-flash', 'good_gem_2:gemini-3.8-flash']);
    expect(isSlotInCooldown('gemini:1')).toBe(true);
  });

  it('25: streaming SSE steps down Key 1: 3.8 (429) -> Key 1: 3.0 Flash Preview (200)', async () => {
    process.env.GEMINI_API_KEY = 'sse_gem_1';
    process.env.GEMINI_API_KEY_2 = 'sse_gem_2';
    const realFetch = globalThis.fetch;
    const trace: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: any, init?: any) => {
        const url = String(input);
        if (!url.includes('generativelanguage.googleapis.com')) {
          return realFetch(input, init);
        }
        const key = extractKeyFromInit(init);
        const model = url.match(/models\/([^:?]+)/)?.[1] || 'unknown';
        trace.push(`${key}:${model}`);
        if (model === 'gemini-3.8-flash') {
          return new Response(JSON.stringify({ error: { code: 429, message: 'RESOURCE_EXHAUSTED' } }), { status: 429 });
        }
        return makeGeminiSseResponse('Stream OK from 3.0 preview');
      })
    );

    const res = await callLocalApi('/api/v2/kernel/neural-matrix-compute', 'POST', {
      contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
      model: 'gemini-3.8-flash',
    });
    expect(res.status).toBe(200);
    expect(res.text).toContain('Stream OK from 3.0 preview');
    expect(trace).toEqual(['sse_gem_1:gemini-3.8-flash', 'sse_gem_1:gemini-3-flash-preview']);
    expect(isSlotInCooldown('gemini:1')).toBe(false);
  });

  it('26: streaming SSE rotates Key 1 (3.8 & 3.0 both 429) -> Key 2 (3.8 200)', async () => {
    process.env.GEMINI_API_KEY = 'sse_gem_1';
    process.env.GEMINI_API_KEY_2 = 'sse_gem_2';
    const realFetch = globalThis.fetch;
    const trace: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: any, init?: any) => {
        const url = String(input);
        if (!url.includes('generativelanguage.googleapis.com')) {
          return realFetch(input, init);
        }
        const key = extractKeyFromInit(init);
        const model = url.match(/models\/([^:?]+)/)?.[1] || 'unknown';
        trace.push(`${key}:${model}`);
        if (key === 'sse_gem_1') {
          return new Response(JSON.stringify({ error: { code: 429, message: 'Quota exceeded' } }), { status: 429 });
        }
        return makeGeminiSseResponse('Stream OK from key 2');
      })
    );

    const res = await callLocalApi('/api/v2/kernel/neural-matrix-compute', 'POST', {
      contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
      model: 'gemini-3.8-flash',
    });
    expect(res.status).toBe(200);
    expect(res.text).toContain('Stream OK from key 2');
    expect(trace).toEqual([
      'sse_gem_1:gemini-3.8-flash',
      'sse_gem_1:gemini-3-flash-preview',
      'sse_gem_2:gemini-3.8-flash',
    ]);
    expect(isSlotInCooldown('gemini:1')).toBe(true);
    expect(isSlotInCooldown('gemini:2')).toBe(false);
  });

  it('27: streaming SSE auth error (403) on Key 1 jumps straight to Key 2', async () => {
    process.env.GEMINI_API_KEY = 'sse_bad_1';
    process.env.GEMINI_API_KEY_2 = 'sse_ok_2';
    const realFetch = globalThis.fetch;
    const trace: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: any, init?: any) => {
        const url = String(input);
        if (!url.includes('generativelanguage.googleapis.com')) {
          return realFetch(input, init);
        }
        const key = extractKeyFromInit(init);
        const model = url.match(/models\/([^:?]+)/)?.[1] || 'unknown';
        trace.push(`${key}:${model}`);
        if (key === 'sse_bad_1') {
          return new Response(JSON.stringify({ error: { code: 403, message: 'PERMISSION_DENIED' } }), { status: 403 });
        }
        return makeGeminiSseResponse('SSE recovered on key 2');
      })
    );

    const res = await callLocalApi('/api/v2/kernel/neural-matrix-compute', 'POST', {
      contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
      model: 'gemini-3.8-flash',
    });
    expect(res.status).toBe(200);
    expect(res.text).toContain('SSE recovered on key 2');
    expect(trace).toEqual(['sse_bad_1:gemini-3.8-flash', 'sse_ok_2:gemini-3.8-flash']);
    expect(isSlotInCooldown('gemini:1')).toBe(true);
  });

  it('28: subsequent request bypasses cooled-down Key 1 and goes straight to Key 2', async () => {
    process.env.GEMINI_API_KEY = 'gem_1';
    process.env.GEMINI_API_KEY_2 = 'gem_2';
    markSlotCooldown({ slotId: 'gemini:1', provider: 'gemini', label: 'gemini' }, 60_000, 'rate_limit', 429);
    const realFetch = globalThis.fetch;
    const trace: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: any, init?: any) => {
        const url = String(input);
        if (!url.includes('generativelanguage.googleapis.com')) {
          return realFetch(input, init);
        }
        const key = extractKeyFromInit(init);
        const model = url.match(/models\/([^:?]+)/)?.[1] || 'unknown';
        trace.push(`${key}:${model}`);
        return new Response(
          JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Direct Key 2' }] } }] }),
          { status: 200 }
        );
      })
    );

    const res = await callLocalApi('/api/v2/kernel/cognitive-tensor', 'POST', {
      contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
      model: 'gemini-3.8-flash',
    });
    expect(res.status).toBe(200);
    expect(JSON.parse(res.text).text).toBe('Direct Key 2');
    expect(trace).toEqual(['gem_2:gemini-3.8-flash']);
  });

  it('29: streaming SSE with both Gemini keys exhausted falls through to Groq 1 cleanly', async () => {
    process.env.GEMINI_API_KEY = 'g1';
    process.env.GEMINI_API_KEY_2 = 'g2';
    process.env.GROQ_API_KEY_1 = 'q1';
    const realFetch = globalThis.fetch;
    const trace: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: any, init?: any) => {
        const url = String(input);
        if (url.includes('generativelanguage.googleapis.com')) {
          const key = extractKeyFromInit(init);
          const model = url.match(/models\/([^:?]+)/)?.[1] || 'unknown';
          trace.push(`${key}:${model}`);
          return new Response(JSON.stringify({ error: { code: 429, message: 'quota' } }), { status: 429 });
        }
        if (url === GROQ_CHAT_COMPLETIONS_URL) {
          trace.push('groq-1');
          return new Response(
            new ReadableStream({
              start(ctrl) {
                ctrl.enqueue(
                  new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Groq SSE OK"}}]}\n\ndata: [DONE]\n\n')
                );
                ctrl.close();
              },
            }),
            { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
          );
        }
        return realFetch(input, init);
      })
    );

    const res = await callLocalApi('/api/v2/kernel/neural-matrix-compute', 'POST', {
      contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
      model: 'gemini-3.8-flash',
    });
    expect(res.status).toBe(200);
    expect(res.text).toContain('Groq SSE OK');
    expect(trace).toEqual([
      'g1:gemini-3.8-flash',
      'g1:gemini-3-flash-preview',
      'g2:gemini-3.8-flash',
      'g2:gemini-3-flash-preview',
      'groq-1',
    ]);
  });

  it('30: src/ directory remains strictly 98 files', () => {
    expect(countFilesRecursive(path.join(ROOT, 'src'))).toBe(98);
  });
});
