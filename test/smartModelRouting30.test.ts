import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import handler from '../api/index';
import {
  clearProviderCooldowns,
  GEMINI_QUOTA_FALLBACK_MODEL,
  getGeminiModelsForSlot,
  GROQ_CHAT_COMPLETIONS_URL,
  PRIMARY_GEMINI_MODEL,
  requiresHeavyGemini38,
  selectSmartGeminiModel,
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

describe('Silent Smart Model Routing: 3.0 Simple Chat vs 3.8 Heavy Tasks (30 tests)', () => {
  const ORIGINAL_ENV = { ...process.env };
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

  beforeEach(() => {
    clearProviderCooldowns();
    for (const k of ENV_KEYS) delete process.env[k];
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

  function makeGeminiSse(text: string) {
    const payload = `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] })}\n\n`;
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

  function getHeaderKey(init?: any): string {
    const h = init?.headers;
    if (!h) return '';
    return typeof h.get === 'function' ? String(h.get('x-goog-api-key') || '') : String(h['x-goog-api-key'] || '');
  }

  const userTurn = (text: string) => [{ role: 'user', parts: [{ text }] }];

  it('01: simple Vietnamese greeting routes to gemini-3-flash-preview (3.0)', () => {
    expect(selectSmartGeminiModel({ mode: 'Chat', contents: userTurn('chào bạn') })).toBe(GEMINI_QUOTA_FALLBACK_MODEL);
  });

  it('02: casual food question routes to gemini-3-flash-preview (3.0)', () => {
    expect(selectSmartGeminiModel({ mode: 'Chat', contents: userTurn('tối nay ăn gì ngon nhỉ =))') })).toBe(
      GEMINI_QUOTA_FALLBACK_MODEL
    );
  });

  it('03: casual English chat routes to gemini-3-flash-preview (3.0)', () => {
    expect(selectSmartGeminiModel({ mode: 'Chat', contents: userTurn('hey how are you today?') })).toBe(
      GEMINI_QUOTA_FALLBACK_MODEL
    );
  });

  it('04: identity question routes to gemini-3-flash-preview (3.0)', () => {
    expect(selectSmartGeminiModel({ mode: 'Chat', contents: userTurn('bạn là ai?') })).toBe(GEMINI_QUOTA_FALLBACK_MODEL);
  });

  it('05: emoticons (=D, =)), =() do NOT falsely trigger math/heavy 3.8 routing', () => {
    expect(requiresHeavyGemini38({ mode: 'Chat', contents: userTurn('haha vui quá =D =))') })).toBe(false);
    expect(requiresHeavyGemini38({ mode: 'Chat', contents: userTurn('buồn ghê =((') })).toBe(false);
  });

  it('06: autoModelRouting=true overrides default model=gemini-3.8-flash for simple chat -> 3.0', () => {
    expect(
      selectSmartGeminiModel({
        requestedModel: 'gemini-3.8-flash',
        mode: 'Chat',
        config: { autoModelRouting: true },
        contents: userTurn('cảm ơn nha'),
      })
    ).toBe(GEMINI_QUOTA_FALLBACK_MODEL);
  });

  it('07: explicit model without autoModelRouting respects requested gemini-3.8-flash', () => {
    expect(
      selectSmartGeminiModel({
        requestedModel: 'gemini-3.8-flash',
        mode: 'Chat',
        contents: userTurn('cảm ơn nha'),
      })
    ).toBe(PRIMARY_GEMINI_MODEL);
  });

  it('08: Code & AppRunner modes always route to gemini-3.8-flash (3.8)', () => {
    expect(selectSmartGeminiModel({ mode: 'Code', contents: userTurn('hello') })).toBe(PRIMARY_GEMINI_MODEL);
    expect(selectSmartGeminiModel({ mode: 'AppRunner', contents: userTurn('hello') })).toBe(PRIMARY_GEMINI_MODEL);
  });

  it('09: Math mode always routes to gemini-3.8-flash (3.8)', () => {
    expect(selectSmartGeminiModel({ mode: 'Math', contents: userTurn('giúp mình nhé') })).toBe(PRIMARY_GEMINI_MODEL);
  });

  it('10: Trading mode always routes to gemini-3.8-flash (3.8)', () => {
    expect(selectSmartGeminiModel({ mode: 'Trading', contents: userTurn('xem giúp mình') })).toBe(PRIMARY_GEMINI_MODEL);
  });

  it('11: Deep, Research, Creative, and Medical modes always route to gemini-3.8-flash (3.8)', () => {
    for (const m of ['Deep', 'Research', 'Creative', 'Medical']) {
      expect(selectSmartGeminiModel({ mode: m, contents: userTurn('ok') })).toBe(PRIMARY_GEMINI_MODEL);
    }
  });

  it('12: coding prompts inside Chat mode upgrade silently to 3.8', () => {
    expect(
      selectSmartGeminiModel({ mode: 'Chat', contents: userTurn('viết code python sắp xếp mảng nhanh') })
    ).toBe(PRIMARY_GEMINI_MODEL);
    expect(selectSmartGeminiModel({ mode: 'Chat', contents: userTurn('fix lỗi TypeScript ở hook React') })).toBe(
      PRIMARY_GEMINI_MODEL
    );
    expect(selectSmartGeminiModel({ mode: 'Chat', contents: userTurn('```ts\nconst x = 1;\n```') })).toBe(
      PRIMARY_GEMINI_MODEL
    );
  });

  it('13: trading prompts inside Chat mode upgrade silently to 3.8', () => {
    expect(
      selectSmartGeminiModel({ mode: 'Chat', contents: userTurn('phân tích kỹ thuật BTC RSI MACD hôm nay') })
    ).toBe(PRIMARY_GEMINI_MODEL);
    expect(
      selectSmartGeminiModel({ mode: 'Chat', contents: userTurn('setup entry stop loss cho XAUUSD') })
    ).toBe(PRIMARY_GEMINI_MODEL);
    expect(
      selectSmartGeminiModel({ mode: 'Chat', contents: userTurn('cổ phiếu VN-Index có hỗ trợ kháng cự ở đâu?') })
    ).toBe(PRIMARY_GEMINI_MODEL);
  });

  it('14: math prompts and formulas inside Chat mode upgrade silently to 3.8', () => {
    expect(selectSmartGeminiModel({ mode: 'Chat', contents: userTurn('tính tích phân sin(x) từ 0 đến pi') })).toBe(
      PRIMARY_GEMINI_MODEL
    );
    expect(selectSmartGeminiModel({ mode: 'Chat', contents: userTurn('giải phương trình x^2 - 5x + 6 = 0') })).toBe(
      PRIMARY_GEMINI_MODEL
    );
    expect(selectSmartGeminiModel({ mode: 'Chat', contents: userTurn('$$\\frac{a}{b}$$') })).toBe(PRIMARY_GEMINI_MODEL);
  });

  it('15: essay & creative writing prompts inside Chat mode upgrade silently to 3.8', () => {
    expect(
      selectSmartGeminiModel({ mode: 'Chat', contents: userTurn('viết văn nghị luận xã hội về ý chí') })
    ).toBe(PRIMARY_GEMINI_MODEL);
    expect(selectSmartGeminiModel({ mode: 'Chat', contents: userTurn('phân tích tác phẩm Lặng lẽ Sa Pa') })).toBe(
      PRIMARY_GEMINI_MODEL
    );
    expect(selectSmartGeminiModel({ mode: 'Chat', contents: userTurn('write an essay about AI ethics') })).toBe(
      PRIMARY_GEMINI_MODEL
    );
  });

  it('16: simulation / physics / 3D prompts inside Chat mode upgrade silently to 3.8', () => {
    expect(selectSmartGeminiModel({ mode: 'Chat', contents: userTurn('simulate a pendulum orbit in 3D') })).toBe(
      PRIMARY_GEMINI_MODEL
    );
    expect(selectSmartGeminiModel({ mode: 'Chat', contents: userTurn('mô phỏng mạch điện redstone') })).toBe(
      PRIMARY_GEMINI_MODEL
    );
    expect(selectSmartGeminiModel({ mode: 'Chat', contents: userTurn('giải thích vật lý lượng tử hố đen') })).toBe(
      PRIMARY_GEMINI_MODEL
    );
  });

  it('17: advanced deep analysis prompt inside Chat mode upgrades silently to 3.8', () => {
    expect(
      selectSmartGeminiModel({ mode: 'Chat', contents: userTurn('phân tích chuyên sâu chiến lược tối ưu hệ thống') })
    ).toBe(PRIMARY_GEMINI_MODEL);
  });

  it('18: long complex prompt (>= 320 chars) upgrades silently to 3.8', () => {
    const longText = 'hãy xem xét vấn đề này thật kỹ và phân tích giúp tôi nhé '.repeat(7);
    expect(longText.length).toBeGreaterThanOrEqual(320);
    expect(selectSmartGeminiModel({ mode: 'Chat', contents: userTurn(longText) })).toBe(PRIMARY_GEMINI_MODEL);
  });

  it('19: non-image binary attachments (PDF/audio/video) upgrade silently to 3.8', () => {
    expect(
      selectSmartGeminiModel({
        mode: 'Chat',
        contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'application/pdf', data: 'abc' } }] }],
      })
    ).toBe(PRIMARY_GEMINI_MODEL);
  });

  it('20: forceHeavy flag (e.g. live ticker detected) upgrades silently to 3.8', () => {
    expect(
      selectSmartGeminiModel({
        mode: 'Chat',
        contents: userTurn('giá bao nhiêu?'),
        forceHeavy: true,
      })
    ).toBe(PRIMARY_GEMINI_MODEL);
  });

  it('21: deepSearch / deepThinking config flags upgrade silently to 3.8', () => {
    expect(
      selectSmartGeminiModel({
        mode: 'Chat',
        config: { enableDeepSearch: true },
        contents: userTurn('tìm hiểu'),
      })
    ).toBe(PRIMARY_GEMINI_MODEL);
  });

  it('22: getGeminiModelsForSlot keeps 3.0 tasks strictly on 3.0 when backup key exists (never burns 3.8 quota)', () => {
    expect(getGeminiModelsForSlot(['gemini-3-flash-preview', 'gemini-3.8-flash'], true)).toEqual([
      'gemini-3-flash-preview',
    ]);
  });

  it('23: getGeminiModelsForSlot still pairs 3.8 -> 3.0 preview for heavy tasks when backup slot exists', () => {
    expect(getGeminiModelsForSlot(['gemini-3.8-flash', 'gemini-3-flash-preview'], true)).toEqual([
      'gemini-3.8-flash',
      'gemini-3-flash-preview',
    ]);
  });

  it('24: neuralBridge.ts enables silent autoModelRouting without modifying UI or default model signatures', () => {
    const src = fs.readFileSync(path.join(ROOT, 'src/lib/neuralBridge.ts'), 'utf8');
    expect((src.match(/autoModelRouting:\s*true/g) || []).length).toBeGreaterThanOrEqual(3);
    expect(src).toMatch(/generateStream\([^)]*model:\s*string\s*=\s*'themaster-core'/);
    expect(src).toMatch(/generateResponse\([^)]*model:\s*string\s*=\s*'themaster-core'/);
  });

  it('25: single-shot simple chat with autoModelRouting calls 3.0 Flash Preview and hides model info in response', async () => {
    process.env.GEMINI_API_KEY = 'g1';
    const realFetch = globalThis.fetch;
    const models: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: any, init?: any) => {
        const url = String(input);
        if (!url.includes('generativelanguage.googleapis.com')) return realFetch(input, init);
        models.push(url.match(/models\/([^:?]+)/)?.[1] || '');
        return new Response(
          JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Chào bạn nha!' }] } }] }),
          { status: 200 }
        );
      })
    );

    const res = await callLocalApi('/api/v2/kernel/cognitive-tensor', 'POST', {
      contents: userTurn('chào bạn'),
      mode: 'Chat',
      model: 'gemini-3.8-flash',
      config: { autoModelRouting: true },
    });
    expect(res.status).toBe(200);
    const json = JSON.parse(res.text);
    expect(models).toEqual(['gemini-3-flash-preview']);
    expect(json.model).toBeUndefined();
    expect(json.switchedModel).toBeUndefined();
    expect(json.text).toBe('Chào bạn nha!');
  });

  it('26: single-shot coding prompt with autoModelRouting calls 3.8 Flash and hides model info in response', async () => {
    process.env.GEMINI_API_KEY = 'g1';
    const realFetch = globalThis.fetch;
    const models: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: any, init?: any) => {
        const url = String(input);
        if (!url.includes('generativelanguage.googleapis.com')) return realFetch(input, init);
        models.push(url.match(/models\/([^:?]+)/)?.[1] || '');
        return new Response(
          JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Code ok' }] } }] }),
          { status: 200 }
        );
      })
    );

    const res = await callLocalApi('/api/v2/kernel/cognitive-tensor', 'POST', {
      contents: userTurn('viết code python tính fibonacci'),
      mode: 'Chat',
      model: 'gemini-3.8-flash',
      config: { autoModelRouting: true },
    });
    expect(res.status).toBe(200);
    const json = JSON.parse(res.text);
    expect(models).toEqual(['gemini-3.8-flash']);
    expect(json.model).toBeUndefined();
    expect(json.text).toBe('Code ok');
  });

  it('27: streaming SSE simple chat routes to 3.0 across Key 1 -> Key 2 without ever hitting 3.8', async () => {
    process.env.GEMINI_API_KEY = 'k1';
    process.env.GEMINI_API_KEY_2 = 'k2';
    const realFetch = globalThis.fetch;
    const trace: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: any, init?: any) => {
        const url = String(input);
        if (!url.includes('generativelanguage.googleapis.com')) return realFetch(input, init);
        const key = getHeaderKey(init);
        const model = url.match(/models\/([^:?]+)/)?.[1] || '';
        trace.push(`${key}:${model}`);
        if (key === 'k1') {
          return new Response(JSON.stringify({ error: { code: 429, message: 'quota' } }), { status: 429 });
        }
        return makeGeminiSse('Xin chào!');
      })
    );

    const res = await callLocalApi('/api/v2/kernel/neural-matrix-compute', 'POST', {
      contents: userTurn('hôm nay bạn sao?'),
      mode: 'Chat',
      model: 'gemini-3.8-flash',
      config: { autoModelRouting: true },
    });
    expect(res.status).toBe(200);
    expect(trace).toEqual(['k1:gemini-3-flash-preview', 'k2:gemini-3-flash-preview']);
    expect(res.text).toContain('Xin chào!');
    expect(res.text).not.toContain('gemini-3-flash-preview');
    expect(res.text).not.toContain('gemini-3.8-flash');
  });

  it('28: streaming SSE heavy essay prompt starts on 3.8 and falls back to 3.0 on quota silently', async () => {
    process.env.GEMINI_API_KEY = 'k1';
    process.env.GEMINI_API_KEY_2 = 'k2';
    const realFetch = globalThis.fetch;
    const trace: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: any, init?: any) => {
        const url = String(input);
        if (!url.includes('generativelanguage.googleapis.com')) return realFetch(input, init);
        const key = getHeaderKey(init);
        const model = url.match(/models\/([^:?]+)/)?.[1] || '';
        trace.push(`${key}:${model}`);
        if (model === 'gemini-3.8-flash') {
          return new Response(JSON.stringify({ error: { code: 429, message: 'quota' } }), { status: 429 });
        }
        return makeGeminiSse('Bài văn mẫu...');
      })
    );

    const res = await callLocalApi('/api/v2/kernel/neural-matrix-compute', 'POST', {
      contents: userTurn('viết văn nghị luận về tinh thần tự học'),
      mode: 'Chat',
      model: 'gemini-3.8-flash',
      config: { autoModelRouting: true },
    });
    expect(res.status).toBe(200);
    expect(trace).toEqual(['k1:gemini-3.8-flash', 'k1:gemini-3-flash-preview']);
    expect(res.text).toContain('Bài văn mẫu...');
    expect(res.text).not.toContain('switchedModel');
    expect(res.text).not.toContain('gemini-3.8-flash');
  });

  it('29: streaming SSE simple chat with both Gemini keys exhausted falls through to Groq silently', async () => {
    process.env.GEMINI_API_KEY = 'k1';
    process.env.GEMINI_API_KEY_2 = 'k2';
    process.env.GROQ_API_KEY_1 = 'q1';
    const realFetch = globalThis.fetch;
    const trace: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: any, init?: any) => {
        const url = String(input);
        if (url.includes('generativelanguage.googleapis.com')) {
          trace.push(`${getHeaderKey(init)}:${url.match(/models\/([^:?]+)/)?.[1] || ''}`);
          return new Response(JSON.stringify({ error: { code: 429, message: 'quota' } }), { status: 429 });
        }
        if (url === GROQ_CHAT_COMPLETIONS_URL) {
          trace.push('groq-1');
          return new Response(
            new ReadableStream({
              start(ctrl) {
                ctrl.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Ok nha"}}]}\n\ndata: [DONE]\n\n'));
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
      contents: userTurn('chào'),
      mode: 'Chat',
      model: 'gemini-3.8-flash',
      config: { autoModelRouting: true },
    });
    expect(res.status).toBe(200);
    expect(trace).toEqual(['k1:gemini-3-flash-preview', 'k2:gemini-3-flash-preview', 'groq-1']);
    expect(res.text).toContain('Ok nha');
    expect(res.text).not.toContain('groq');
  });

  it('30: src/ directory remains strictly 98 files', () => {
    expect(countFilesRecursive(path.join(ROOT, 'src'))).toBe(98);
  });
});
