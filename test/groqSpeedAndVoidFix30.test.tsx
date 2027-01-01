// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

import {
  GROQ_CHAT_COMPLETIONS_URL,
  callGroqChatCompletion,
  clearProviderCooldowns,
  convertGeminiContentsToGroqMessages,
  resolveGroqRequestProfile,
} from '../api/_llmFailover';
import handler from '../api/index';
import { UnlimitedVoidBackground } from '../src/components/AmbientEffects';
import ChatInput from '../src/components/ChatInput';
import { AIMode, Language, Theme } from '../src/types';

const ROOT = process.cwd();
const readRepoFile = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function countFilesRecursive(dir: string): number {
  let count = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) count += countFilesRecursive(full);
    else count += 1;
  }
  return count;
}

function collectFilesRecursive(dir: string, acc: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectFilesRecursive(full, acc);
    else if (/\.(ts|tsx|js|jsx)$/i.test(entry.name)) acc.push(full);
  }
  return acc;
}

function makeGroqJsonResponse(text: string, model = 'qwen/qwen3.8-27b') {
  return new Response(
    JSON.stringify({
      id: 'chatcmpl-fast',
      model,
      choices: [{ message: { role: 'assistant', content: text } }],
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
}

function makeGroqSseResponse(chunks: string[], model = 'qwen/qwen3.8-27b') {
  const encoder = new TextEncoder();
  const lines = chunks.map(
    (c) => `data: ${JSON.stringify({ model, choices: [{ delta: { content: c } }] })}\n\n`
  );
  lines.push('data: [DONE]\n\n');
  return new Response(
    new ReadableStream({
      start(ctrl) {
        for (const l of lines) ctrl.enqueue(encoder.encode(l));
        ctrl.close();
      },
    }),
    { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
  );
}

async function callLocalApi(urlPath: string, method = 'POST', body?: any) {
  const server = http.createServer((req, res) => (handler as any)(req, res));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  try {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    return await new Promise<{ status: number; text: string }>((resolve, reject) => {
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port,
          path: urlPath,
          method,
          headers: payload
            ? {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(payload),
              }
            : {},
        },
        (res) => {
          const bufs: Buffer[] = [];
          res.on('data', (d) => bufs.push(Buffer.isBuffer(d) ? d : Buffer.from(d)));
          res.on('end', () => {
            resolve({
              status: res.statusCode || 500,
              text: Buffer.concat(bufs).toString('utf8'),
            });
          });
        }
      );
      req.on('error', reject);
      if (payload) req.write(payload);
      req.end();
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

const ENV_BACKUP = { ...process.env };

describe('Groq API Speed Optimizations & Theme.UNKNOWN Hollow Purple Viewport/Ink Fixes (30 Tests)', () => {

  beforeEach(() => {
    clearProviderCooldowns();
    for (const k of Object.keys(process.env)) {
      if (k.startsWith('GEMINI_') || k.startsWith('GOOGLE_API') || k.startsWith('GROQ_') || k === 'API_KEY') {
        delete process.env[k];
      }
    }
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    process.env = { ...ENV_BACKUP };
    clearProviderCooldowns();
  });

  it('01: resolveGroqRequestProfile uses lean budget & maxTokens=1536 for Fast / fastNarratorMode', () => {
    const fast = resolveGroqRequestProfile({ isFastMode: true });
    expect(fast).toEqual({
      maxTotalTokens: 2400,
      maxSystemTokens: 980,
      maxChatMessages: 4,
      maxTokens: 1536,
    });
    const narrator = resolveGroqRequestProfile({ fastNarratorMode: true });
    expect(narrator.maxTokens).toBe(1536);
  });

  it('02: resolveGroqRequestProfile uses balanced compact budget & maxTokens=2560 for Chat mode', () => {
    const chat = resolveGroqRequestProfile({ mode: 'Chat' });
    expect(chat).toEqual({
      maxTotalTokens: 3000,
      maxSystemTokens: 1050,
      maxChatMessages: 5,
      maxTokens: 2560,
    });
  });

  it('03: resolveGroqRequestProfile preserves full budget & maxTokens=4096 for Deep, Research, Code, Trading, Math', () => {
    for (const mode of ['Deep', 'Research', 'Code', 'Trading', 'Math']) {
      const p = resolveGroqRequestProfile({ mode });
      expect(p.maxTotalTokens).toBe(3800);
      expect(p.maxSystemTokens).toBe(1050);
      expect(p.maxChatMessages).toBe(6);
      expect(p.maxTokens).toBe(4096);
    }
  });

  it('04: resolveGroqRequestProfile uses compact JSON budget & maxTokens=1280 for responseJsonObject', () => {
    const jsonProfile = resolveGroqRequestProfile({ responseJsonObject: true, mode: 'Chat' });
    expect(jsonProfile).toEqual({
      maxTotalTokens: 2800,
      maxSystemTokens: 700,
      maxChatMessages: 4,
      maxTokens: 1280,
    });
  });

  it('05: callGroqChatCompletion caches rejected reasoning_effort per model so subsequent calls skip 400 round-trip', async () => {
    let callCount = 0;
    const bodies: any[] = [];
    const mockFetch = vi.fn(async (_url: any, init: any) => {
      callCount++;
      const body = JSON.parse(String(init.body));
      bodies.push(body);
      if (body.reasoning_effort !== undefined) {
        return new Response(
          JSON.stringify({ error: { message: 'reasoning_effort is not supported on this tier' } }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return makeGroqJsonResponse('OK fast');
    });

    const r1 = await callGroqChatCompletion({
      apiKey: 'gsk_1',
      model: 'qwen/qwen3.8-27b',
      messages: [{ role: 'user', content: 'hi' }],
      reasoningEffort: 'none',
      fetchImpl: mockFetch as any,
    });
    expect(r1.text).toBe('OK fast');
    expect(callCount).toBe(2);

    const r2 = await callGroqChatCompletion({
      apiKey: 'gsk_1',
      model: 'qwen/qwen3.8-27b',
      messages: [{ role: 'user', content: 'hi again' }],
      reasoningEffort: 'none',
      fetchImpl: mockFetch as any,
    });
    expect(r2.text).toBe('OK fast');
    expect(callCount).toBe(3); // Zero repeat 400!
    expect(bodies[2].reasoning_effort).toBeUndefined();
  });

  it('06: callGroqChatCompletion caches rejected frequency_penalty per model so subsequent calls skip 400 round-trip', async () => {
    let callCount = 0;
    const bodies: any[] = [];
    const mockFetch = vi.fn(async (_url: any, init: any) => {
      callCount++;
      const body = JSON.parse(String(init.body));
      bodies.push(body);
      if (body.frequency_penalty !== undefined) {
        return new Response(
          JSON.stringify({ error: { message: 'frequency_penalty unsupported' } }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return makeGroqJsonResponse('OK no penalty');
    });

    await callGroqChatCompletion({
      apiKey: 'gsk_1',
      model: 'qwen/qwen3.8-27b',
      messages: [{ role: 'user', content: 'test 1' }],
      fetchImpl: mockFetch as any,
    });
    expect(callCount).toBe(2);

    await callGroqChatCompletion({
      apiKey: 'gsk_1',
      model: 'qwen/qwen3.8-27b',
      messages: [{ role: 'user', content: 'test 2' }],
      fetchImpl: mockFetch as any,
    });
    expect(callCount).toBe(3);
    expect(bodies[2].frequency_penalty).toBeUndefined();
  });

  it('07: clearProviderCooldowns resets cached unsupported Groq parameters', async () => {
    let callCount = 0;
    const mockFetch = vi.fn(async (_url: any, init: any) => {
      callCount++;
      const body = JSON.parse(String(init.body));
      if (body.reasoning_effort !== undefined) {
        return new Response(
          JSON.stringify({ error: { message: 'reasoning_effort rejected' } }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return makeGroqJsonResponse('OK');
    });

    await callGroqChatCompletion({
      apiKey: 'gsk_1',
      model: 'qwen/qwen3-32b',
      messages: [{ role: 'user', content: 'one' }],
      reasoningEffort: 'none',
      fetchImpl: mockFetch as any,
    });
    expect(callCount).toBe(2);

    clearProviderCooldowns();
    await callGroqChatCompletion({
      apiKey: 'gsk_1',
      model: 'qwen/qwen3-32b',
      messages: [{ role: 'user', content: 'two' }],
      reasoningEffort: 'none',
      fetchImpl: mockFetch as any,
    });
    expect(callCount).toBe(4);
  });

  it('08: unsupported Groq parameter cache is isolated per model', async () => {
    const bodies: any[] = [];
    const mockFetch = vi.fn(async (_url: any, init: any) => {
      const body = JSON.parse(String(init.body));
      bodies.push(body);
      if (body.model === 'qwen/qwen3.8-27b' && body.reasoning_effort !== undefined) {
        return new Response(
          JSON.stringify({ error: { message: 'reasoning_effort rejected' } }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return makeGroqJsonResponse('OK');
    });

    await callGroqChatCompletion({
      apiKey: 'gsk_1',
      model: 'qwen/qwen3.8-27b',
      messages: [{ role: 'user', content: 'a' }],
      reasoningEffort: 'none',
      fetchImpl: mockFetch as any,
    });
    await callGroqChatCompletion({
      apiKey: 'gsk_1',
      model: 'qwen/qwen3-32b',
      messages: [{ role: 'user', content: 'b' }],
      reasoningEffort: 'none',
      fetchImpl: mockFetch as any,
    });

    const qwen32Req = bodies.find((b) => b.model === 'qwen/qwen3-32b');
    expect(qwen32Req?.reasoning_effort).toBe('none');
  });

  it('09: convertGeminiContentsToGroqMessages fast-trims 60,000+ char prompts quickly within target token ceiling', () => {
    const hugeSys = 'Thông tin hệ thống bổ sung '.repeat(2500);
    const hugeMsg = 'Dữ liệu phân tích chi tiết '.repeat(2500);
    const t0 = performance.now();
    const out = convertGeminiContentsToGroqMessages(
      [{ role: 'user', parts: [{ text: hugeMsg }] }],
      hugeSys,
      { maxTotalTokens: 2200, maxSystemTokens: 650, maxChatMessages: 4 }
    );
    const elapsed = performance.now() - t0;
    expect(elapsed).toBeLessThan(250);
    expect(out.length).toBeGreaterThanOrEqual(1);
    expect(out[out.length - 1].content.toString().length).toBeLessThan(hugeMsg.length);
  });

  it('10: SSE Fast mode sends compact max_completion_tokens=1536, reasoning_effort=none, and [FAST REPLY] hint', async () => {
    process.env.GROQ_API_KEY_1 = 'gsk_fast_sse';
    const realFetch = globalThis.fetch;
    let capturedBody: any = null;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: any, init?: any) => {
        if (String(input) === GROQ_CHAT_COMPLETIONS_URL) {
          capturedBody = JSON.parse(String(init.body));
          return makeGroqSseResponse(['Trả lời nhanh!']);
        }
        return realFetch(input, init);
      })
    );

    const res = await callLocalApi('/api/v2/kernel/neural-matrix-compute', 'POST', {
      contents: [{ role: 'user', parts: [{ text: 'Tóm tắt nhanh 1 câu' }] }],
      mode: 'Fast',
      language: 'Vietnamese',
    });

    expect(res.status).toBe(200);
    expect(capturedBody.max_completion_tokens).toBe(1536);
    expect(capturedBody.reasoning_effort).toBe('none');
    expect(capturedBody.messages?.[0]?.content).toContain('[FAST REPLY]');
    expect(capturedBody.messages?.[0]?.content).toContain('CHUẨN CHÍNH TẢ & DIỄN ĐẠT TIẾNG VIỆT');
  });

  it('11: SSE Chat mode sends balanced max_completion_tokens=2560 and reasoning_effort=none', async () => {
    process.env.GROQ_API_KEY_1 = 'gsk_chat_sse';
    const realFetch = globalThis.fetch;
    let capturedBody: any = null;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: any, init?: any) => {
        if (String(input) === GROQ_CHAT_COMPLETIONS_URL) {
          capturedBody = JSON.parse(String(init.body));
          return makeGroqSseResponse(['Chào bạn!']);
        }
        return realFetch(input, init);
      })
    );

    const res = await callLocalApi('/api/v2/kernel/neural-matrix-compute', 'POST', {
      contents: [{ role: 'user', parts: [{ text: 'Hôm nay thế nào?' }] }],
      mode: 'Chat',
    });

    expect(res.status).toBe(200);
    expect(capturedBody.max_completion_tokens).toBe(2560);
    expect(capturedBody.reasoning_effort).toBe('none');
  });

  it('12: SSE Deep mode retains full max_completion_tokens=4096 and reasoning_effort=low', async () => {
    process.env.GROQ_API_KEY_1 = 'gsk_deep_sse';
    const realFetch = globalThis.fetch;
    let capturedBody: any = null;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: any, init?: any) => {
        if (String(input) === GROQ_CHAT_COMPLETIONS_URL) {
          capturedBody = JSON.parse(String(init.body));
          return makeGroqSseResponse(['Phân tích sâu xong']);
        }
        return realFetch(input, init);
      })
    );

    const res = await callLocalApi('/api/v2/kernel/neural-matrix-compute', 'POST', {
      contents: [{ role: 'user', parts: [{ text: 'Phân tích chuyên sâu hệ thống' }] }],
      mode: 'Deep',
    });

    expect(res.status).toBe(200);
    expect(capturedBody.max_completion_tokens).toBe(4096);
    expect(capturedBody.reasoning_effort).toBe('low');
  });

  it('13: /api/v2/kernel/cognitive-tensor forwards mode to Groq profile (Chat -> max_completion_tokens 2560)', async () => {
    process.env.GROQ_API_KEY_1 = 'gsk_single_chat';
    const realFetch = globalThis.fetch;
    let capturedBody: any = null;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: any, init?: any) => {
        if (String(input) === GROQ_CHAT_COMPLETIONS_URL) {
          capturedBody = JSON.parse(String(init.body));
          return makeGroqJsonResponse('OK');
        }
        return realFetch(input, init);
      })
    );

    const res = await callLocalApi('/api/v2/kernel/cognitive-tensor', 'POST', {
      contents: [{ role: 'user', parts: [{ text: 'Chào' }] }],
      mode: 'Chat',
    });

    expect(res.status).toBe(200);
    expect(capturedBody.max_completion_tokens).toBe(2560);
    expect(capturedBody.reasoning_effort).toBe('none');
  });

  it('14: /api/v2/kernel/translate-update-log uses lean max_completion_tokens=1024 and json_object on Groq', async () => {
    process.env.GROQ_API_KEY_1 = 'gsk_trans_fast';
    const realFetch = globalThis.fetch;
    let capturedBody: any = null;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: any, init?: any) => {
        if (String(input) === GROQ_CHAT_COMPLETIONS_URL) {
          capturedBody = JSON.parse(String(init.body));
          return makeGroqJsonResponse(
            JSON.stringify({ header: 'Nhật ký', closeLabel: 'Đóng', items: ['Sửa lỗi nhanh'] })
          );
        }
        return realFetch(input, init);
      })
    );

    const res = await callLocalApi('/api/v2/kernel/translate-update-log', 'POST', {
      targetLanguage: 'Vietnamese',
      items: ['Fix bug fast'],
    });

    expect(res.status).toBe(200);
    expect(capturedBody.max_completion_tokens).toBe(1024);
    expect(capturedBody.response_format).toEqual({ type: 'json_object' });
  });

  it('15: /api/v2/kernel/detect-text-language uses ultra-lean max_completion_tokens=512 on Groq', async () => {
    process.env.GROQ_API_KEY_1 = 'gsk_lang_fast';
    const realFetch = globalThis.fetch;
    let capturedBody: any = null;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: any, init?: any) => {
        if (String(input) === GROQ_CHAT_COMPLETIONS_URL) {
          capturedBody = JSON.parse(String(init.body));
          return makeGroqJsonResponse(
            JSON.stringify({
              languageName: 'Tiếng Việt',
              languageCode: 'vi',
              scriptOrKind: 'natural_text',
              confidence: 'high',
            })
          );
        }
        return realFetch(input, init);
      })
    );

    const res = await callLocalApi('/api/v2/kernel/detect-text-language', 'POST', {
      text: 'Xin chào thế giới',
      uiLanguage: 'Vietnamese',
    });

    expect(res.status).toBe(200);
    expect(capturedBody.max_completion_tokens).toBe(512);
  });

  it('16: _app.ts bounds TTFT watchdogs on both Gemini backup models and Groq slots for rapid failover', () => {
    const appSrc = readRepoFile('api/_app.ts');
    expect(appSrc).toContain('!hasAudioOrVideo && (hasNextModelInSlot || hasBackupSlot)');
    expect(appSrc).toContain('isFastMode ? 1800 : isDeepMode || isResearchMode ? 4800 : 2600');
    expect(appSrc).toContain('groqSlotDefaultTimeout = hasBackupSlot ? 10000 : 18000');
  });

  it('17: UnlimitedVoidBackground renders all 4 full-screen canvases and unmounts cleanly', () => {
    const { container, unmount } = render(<UnlimitedVoidBackground hollowTrigger={0} />);
    const canvases = container.querySelectorAll('canvas');
    expect(canvases).toHaveLength(4);
    for (const c of canvases) {
      expect(c.className).toContain('w-screen');
      expect(c.className).toContain('h-screen');
    }
    unmount();
  });

  it('18: UnlimitedVoidBackground calls gl.viewport inside ensureHollowGl immediately upon lazy compilation', () => {
    const ambientSrc = readRepoFile('src/components/AmbientEffects.tsx');
    const start = ambientSrc.indexOf('const ensureHollowGl = () =>');
    const end = ambientSrc.indexOf('const TRAIL_LEN = 26;', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const fnBlock = ambientSrc.slice(start, end);
    expect(fnBlock).toContain('gl.viewport(0, 0, hollowCanvas.width, hollowCanvas.height)');
    expect(fnBlock).toContain('glReady = true;');
  });

  it('19: UnlimitedVoidBackground resize() updates gl.viewport even when glReady is still false', () => {
    const ambientSrc = readRepoFile('src/components/AmbientEffects.tsx');
    const voidStart = ambientSrc.indexOf('// --- UnlimitedVoidBackground');
    const slice = ambientSrc.slice(voidStart);
    expect(slice).not.toContain('if (glReady && gl) {\n        gl.viewport(0, 0, hollowCanvas.width, hollowCanvas.height);');
    expect(slice).not.toContain('if (webglReady && gl) {\n        gl.viewport(0, 0, glCanvas.width, glCanvas.height);');
  });

  it('20: UnlimitedVoidBackground syncs gl.viewport before drawArrays for both voidGlCanvas and hollowGlCanvas', () => {
    const ambientSrc = readRepoFile('src/components/AmbientEffects.tsx');
    const voidStart = ambientSrc.indexOf('// --- UnlimitedVoidBackground');
    const slice = ambientSrc.slice(voidStart);
    expect(slice).toContain('gl.viewport(0, 0, glCanvas.width, glCanvas.height);\n        gl.useProgram(program);');
    expect(slice).toContain('gl.viewport(0, 0, hollowCanvas.width, hollowCanvas.height);\n        gl.useProgram(prog);');
  });

  it('21: Mock WebGL runtime test — triggering Hollow Purple right after load sets full-screen gl.viewport (never 300x150)', async () => {
    const viewportCalls: Array<[number, number, number, number]> = [];
    const origGetContext = HTMLCanvasElement.prototype.getContext;
    const origWidth = window.innerWidth;
    const origHeight = window.innerHeight;
    Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 720, configurable: true });

    let rafQueue: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());

    const makeMockGl = () => ({
      VERTEX_SHADER: 35633,
      FRAGMENT_SHADER: 35632,
      COMPILE_STATUS: 35713,
      LINK_STATUS: 35714,
      ARRAY_BUFFER: 34962,
      STATIC_DRAW: 35044,
      FLOAT: 5126,
      BLEND: 3042,
      SRC_ALPHA: 770,
      ONE_MINUS_SRC_ALPHA: 771,
      COLOR_BUFFER_BIT: 16384,
      TRIANGLES: 4,
      TRIANGLE_STRIP: 5,
      createShader: () => ({}),
      shaderSource: vi.fn(),
      compileShader: vi.fn(),
      getShaderParameter: () => true,
      deleteShader: vi.fn(),
      createProgram: () => ({}),
      attachShader: vi.fn(),
      linkProgram: vi.fn(),
      getProgramParameter: () => true,
      deleteProgram: vi.fn(),
      useProgram: vi.fn(),
      createBuffer: () => ({}),
      bindBuffer: vi.fn(),
      bufferData: vi.fn(),
      deleteBuffer: vi.fn(),
      getAttribLocation: () => 0,
      enableVertexAttribArray: vi.fn(),
      vertexAttribPointer: vi.fn(),
      getUniformLocation: () => ({}),
      uniform1f: vi.fn(),
      uniform2f: vi.fn(),
      uniform2fv: vi.fn(),
      enable: vi.fn(),
      blendFunc: vi.fn(),
      clearColor: vi.fn(),
      clear: vi.fn(),
      drawArrays: vi.fn(),
      viewport: vi.fn((x: number, y: number, w: number, h: number) => {
        viewportCalls.push([x, y, w, h]);
      }),
    });

    const mock2d = () => ({
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      beginPath: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      scale: vi.fn(),
      clip: vi.fn(),
      drawImage: vi.fn(),
      createRadialGradient: () => ({ addColorStop: vi.fn() }),
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      putImageData: vi.fn(),
    });

    HTMLCanvasElement.prototype.getContext = function (type: string) {
      if (type === 'webgl') return makeMockGl() as any;
      if (type === '2d') return mock2d() as any;
      return origGetContext.call(this, type as any);
    } as any;

    try {
      const { rerender } = render(<UnlimitedVoidBackground hollowTrigger={0} />);
      viewportCalls.length = 0;
      rerender(<UnlimitedVoidBackground hollowTrigger={1} />);

      await act(async () => {
        const pending = [...rafQueue];
        rafQueue = [];
        for (const cb of pending) cb(performance.now() + 32);
      });

      expect(viewportCalls.some(([x, y, w, h]) => x === 0 && y === 0 && w >= 1280 && h >= 720)).toBe(true);
      expect(viewportCalls.some(([, , w, h]) => w === 300 && h === 150)).toBe(false);
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext;
      Object.defineProperty(window, 'innerWidth', { value: origWidth, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: origHeight, configurable: true });
    }
  });

  it('22: UnlimitedVoidBackground audio-sync frame-0 hold is gated on !audioEl.paused so muted/blocked audio never stalls animation', () => {
    const ambientSrc = readRepoFile('src/components/AmbientEffects.tsx');
    expect(ambientSrc).toContain('!audioEl.paused && now - state.bufferingStartNow < 650');
    expect(ambientSrc).toContain('seqTime = 0;');
  });

  it('23: UnlimitedVoidBackground eliminates blurry bloomSpots haze and renders razor-sharp ink slash', () => {
    const ambientSrc = readRepoFile('src/components/AmbientEffects.tsx');
    expect(ambientSrc).toContain('0.03 * bEase');
    expect(ambientSrc).toContain('0.01 * bEase');
    expect(ambientSrc).toContain('inkCtx.imageSmoothingEnabled = true;');
    expect(ambientSrc).toContain("inkCtx.imageSmoothingQuality = 'high';");
    expect(ambientSrc).toContain('createVoidInkStamp');
    expect(ambientSrc).toContain('createVoidDryBrush');
  });

  it('24: ChatInput Theme.UNKNOWN uses bright text-white textarea ink and disabled:opacity-100', () => {
    const inputSrc = readRepoFile('src/components/ChatInput.tsx');
    expect(inputSrc).toContain('textarea: "text-white placeholder:text-sky-200/80 placeholder:leading-[1.6]"');
    expect(inputSrc).toContain('disabled:opacity-100');
  });

  const makeChatInputProps = (
    overrides: Partial<React.ComponentProps<typeof ChatInput>> = {}
  ): React.ComponentProps<typeof ChatInput> => ({
    input: '213',
    suggestion: '',
    isThinking: false,
    isRecording: false,
    isTranscribing: false,
    micError: null,
    readAloudEnabled: false,
    isSpeaking: false,
    isFocused: false,
    theme: Theme.UNKNOWN,
    mode: AIMode.CHAT,
    language: Language.VIETNAMESE,
    t: {
      clearInput: 'Xóa',
      commandPlaceholder: 'Nhập',
      placeholder: 'Nhập câu hỏi...',
      micListening: '',
      micTranscribing: '',
      sendMessage: 'Gửi',
    } as any,
    attachments: [],
    modeStyles: {},
    mentionMenu: null,
    mentionIndex: 0,
    magicChips: [],
    typingParticles: [],
    tiltStyle: {},
    chatMousePos: { x: 0, y: 0 },
    wpm: 0,
    isCyberpunkDeleting: false,
    isMatrixFading: false,
    isClearingText: false,
    isClearLocked: false,
    isBlackHoleActive: false,
    isSucking: false,
    isExploding: false,
    onInputChange: vi.fn(),
    onInputKeyDown: vi.fn(),
    onSend: vi.fn(),
    onClear: vi.fn(),
    onAttachImageClick: vi.fn(),
    onAttachMediaClick: vi.fn(),
    onAttachFileClick: vi.fn(),
    onAttachFolderClick: vi.fn(),
    onToggleRecording: vi.fn(),
    onFocus: vi.fn(),
    onBlur: vi.fn(),
    onRemoveAttachment: vi.fn(),
    onSuggestionClick: vi.fn(),
    onMentionSelect: vi.fn(),
    nukeConversation: vi.fn(),
    chatBarRef: React.createRef<HTMLDivElement>() as React.RefObject<HTMLDivElement>,
    textareaRef: React.createRef<HTMLTextAreaElement>() as React.RefObject<HTMLTextAreaElement>,
    replyTo: null,
    onCancelReply: vi.fn(),
    onShowTools: vi.fn(),
    isToolsMenuOpen: false,
    isEcoMode: false,
    onToggleEco: vi.fn(),
    chargeProgress: 0,
    startCharge: vi.fn(),
    endCharge: vi.fn(),
    onOpenPromptBuilder: vi.fn(),
    ...overrides,
  });

  it('25: ChatInput in Theme.UNKNOWN with isClearingText & isClearLocked stays crisp without animate-text-clear or opacity-60 dim', () => {
    const { container } = render(
      <ChatInput
        {...makeChatInputProps({
          input: '213',
          theme: Theme.UNKNOWN,
          isClearingText: true,
          isClearLocked: true,
        })}
      />
    );

    const textarea = container.querySelector('textarea')!;
    expect(textarea).toBeDisabled();
    expect(textarea.className).toContain('disabled:opacity-100');
    expect(textarea.className).toContain('text-white');
    expect(textarea.className).not.toContain('animate-text-clear');
    expect(textarea.className).not.toContain('opacity-60');
  });

  it('26: ChatInput in Theme.DARK with isClearingText still applies animate-text-clear for fast dissolve', () => {
    const { container } = render(
      <ChatInput
        {...makeChatInputProps({
          input: 'abc',
          theme: Theme.DARK,
          isClearingText: true,
          isClearLocked: true,
        })}
      />
    );

    const textarea = container.querySelector('textarea')!;
    expect(textarea.className).toContain('animate-text-clear');
  });

  it('27: ChatInput preserves data-clear-locked="true" lock contract during Theme.UNKNOWN sequence', () => {
    const { container } = render(
      <ChatInput
        {...makeChatInputProps({
          input: '312',
          theme: Theme.UNKNOWN,
          isClearingText: false,
          isClearLocked: true,
        })}
      />
    );

    expect(container.querySelector('[data-clear-locked="true"]')).toBeInTheDocument();
  });

  it('28: src/index.css ensures bright white crisp ink & disabled readability in .unknown-theme and dark contrast on hero title', () => {
    const css = readRepoFile('src/index.css');
    expect(css).toContain('.unknown-theme textarea:disabled');
    expect(css).toContain('-webkit-text-fill-color: #ffffff;');
    expect(css).toContain('.unknown-theme [data-bh-hero-title]');
  });

  it('29: Final scan — zero legacy regex lookbehind (?< patterns across src/ and api/', () => {
    const files = [
      ...collectFilesRecursive(path.join(ROOT, 'src')),
      ...collectFilesRecursive(path.join(ROOT, 'api')),
    ];
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content).not.toMatch(/\(\?</);
    }
  });

  it('30: Final scan — preserves exact 98-file invariant under src/', () => {
    expect(countFilesRecursive(path.join(ROOT, 'src'))).toBe(98);
  });
});
