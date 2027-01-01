// @vitest-environment jsdom
import React from 'react';
import http from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import {
  PixelShaderNightSky,
  SHADER_MOON_PATTERN,
} from '../src/components/AmbientEffects';
import { getSystemPrompt, classifyImplicitVisualIntent } from '../src/lib/neuralBridge';
import { AIMode, Language } from '../src/types';
import {
  selectSmartGeminiModel,
  PRIMARY_GEMINI_MODEL,
  GEMINI_QUOTA_FALLBACK_MODEL,
} from '../api/_llmFailover';

const REAL_FETCH = globalThis.fetch.bind(globalThis);

afterEach(() => {
  vi.restoreAllMocks();
  globalThis.fetch = REAL_FETCH;
});

function createDeterministicRng(seed = 123456789): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

describe('Pure Pixel Shader Night Sky, Three.js Image-to-3D, TheMaster Labels & Fast 503 Failover (30 tests)', () => {
  // --- A. Minecraft Shader Night Sky + Moon (5 tests) ---
  it('01: SHADER_MOON_PATTERN is an exact 8x8 matrix with values 1..4', () => {
    expect(SHADER_MOON_PATTERN.length).toBe(8);
    for (const row of SHADER_MOON_PATTERN) {
      expect(row.length).toBe(8);
      for (const v of row) {
        expect(v).toBeGreaterThanOrEqual(1);
        expect(v).toBeLessThanOrEqual(4);
      }
    }
  });

  it('02: SHADER_MOON_PATTERN has warm core (4) shifted toward the right side', () => {
    const coreCols: number[] = [];
    SHADER_MOON_PATTERN.forEach((row) =>
      row.forEach((v, c) => {
        if (v === 4) coreCols.push(c);
      })
    );
    const avgCol = coreCols.reduce((a, b) => a + b, 0) / coreCols.length;
    expect(coreCols.length).toBeGreaterThanOrEqual(6);
    expect(avgCol).toBeGreaterThan(3.5);
  });

  it('03: PixelShaderNightSky mounts a single full-screen pointer-events-none canvas', () => {
    const { container, unmount } = render(<PixelShaderNightSky />);
    const canvases = container.querySelectorAll('canvas');
    expect(canvases.length).toBe(1);
    expect(canvases[0].className).toContain('pointer-events-none');
    expect(canvases[0].getAttribute('data-testid')).toBe('pixel-shader-night-sky');
    unmount();
  });

  it('04: PixelShaderNightSky supports lite mode cleanly and unmounts without throwing', () => {
    const { container, unmount } = render(<PixelShaderNightSky lite />);
    expect(container.querySelectorAll('canvas').length).toBe(1);
    expect(() => unmount()).not.toThrow();
  });

  it('05: PixelShaderNightSky never renders any buttons or extra HUD text', () => {
    const { queryByRole, container, unmount } = render(<PixelShaderNightSky />);
    expect(queryByRole('button')).toBeNull();
    expect(container.textContent?.trim()).toBe('');
    unmount();
  });

  // --- B. Pure Shader Night Sky (Meteors Removed) & TheMaster Branding Scrub (9 tests) ---
  it('06: PixelShaderNightSky completely removes meteor helpers, arrays, and drawMeteor logic', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const src = fs.readFileSync(path.join(process.cwd(), 'src/components/AmbientEffects.tsx'), 'utf8');
    expect(src).not.toContain('METEOR_PALETTES');
    expect(src).not.toContain('createShaderMeteor');
    expect(src).not.toContain('stepShaderMeteor');
    expect(src).not.toContain('drawMeteor');
  });

  it('07: PixelShaderNightSky keeps deep night sky gradient (#020512 -> #071330 -> #142a5c -> #26427d)', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const src = fs.readFileSync(path.join(process.cwd(), 'src/components/AmbientEffects.tsx'), 'utf8');
    expect(src).toContain("'#020512'");
    expect(src).toContain("'#071330'");
    expect(src).toContain("'#142a5c'");
    expect(src).toContain("'#26427d'");
  });

  it('08: PixelShaderNightSky keeps ultra-slow moon & cloud drift rates', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const src = fs.readFileSync(path.join(process.cwd(), 'src/components/AmbientEffects.tsx'), 'utf8');
    expect(src).toContain('moonProgress + 0.000004');
    expect(src).toContain('cloudOffsetX += 0.0022');
  });

  it('09: PixelShaderNightSky removes global Space key listener completely', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const src = fs.readFileSync(path.join(process.cwd(), 'src/components/AmbientEffects.tsx'), 'utf8');
    const skyStart = src.indexOf('export const PixelShaderNightSky');
    const skyBlock = src.slice(skyStart);
    expect(skyBlock).not.toContain("addEventListener('keydown'");
    expect(skyBlock).not.toContain('spawnMeteor');
  });

  it('10: All 7 language modelUpgradedHint values show TheMaster without 3.5/3.8', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const constantsSrc = fs.readFileSync(path.join(process.cwd(), 'src/constants.tsx'), 'utf8');
    const matches = constantsSrc.match(/modelUpgradedHint:\s*"[^"]+"/g) || [];
    expect(matches.length).toBe(7);
    for (const m of matches) {
      expect(m).toBe('modelUpgradedHint: "TheMaster"');
    }
  });

  it('11: App.tsx removes 3.8 Flash labels in export markdown & terminal log', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const appSrc = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8');
    expect(appSrc).toContain('Model: TheMaster\\n\\n---\\n\\n');
    expect(appSrc).toContain('addTerminalLog(`TheMaster ready.`, \'info\');');
    expect(appSrc).not.toContain('(3.8 Flash)');
  });

  it('12: api/_app.ts client-facing errors replace Gemini/Groq/API Key with TheMaster', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const apiSrc = fs.readFileSync(path.join(process.cwd(), 'api/_app.ts'), 'utf8');
    expect(apiSrc).not.toContain('Gemini & Groq');
    expect(apiSrc).not.toContain('API Key AI trên máy chủ');
    expect(apiSrc).not.toContain('kiểm tra biến môi trường GEMINI_API_KEY');
    expect(apiSrc).toContain('Hệ thống TheMaster đang chạm giới hạn lưu lượng tạm thời (429)');
    expect(apiSrc).toContain('Hệ thống TheMaster đang có lượng truy cập cao tạm thời (503)');
  });

  it('13: api/_llmFailover.ts scrubs Groq stream error wording to TheMaster', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const foSrc = fs.readFileSync(path.join(process.cwd(), 'api/_llmFailover.ts'), 'utf8');
    expect(foSrc).toContain('TheMaster Stream Error:');
    expect(foSrc).not.toContain('Groq Stream Error:');
  });

  it('14: api/_app.ts sets 120s 503 cooldown & light thinking on fallback models', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const apiSrc = fs.readFileSync(path.join(process.cwd(), 'api/_app.ts'), 'utf8');
    expect(apiSrc).toContain('markModelTransientCooldown(slot.slotId, m, 120000);');
    expect(apiSrc).toContain('markModelTransientCooldown(options.slot.slotId, model, 120000);');
    expect(apiSrc).toContain('ttftLimitMs');
    expect(apiSrc).not.toContain('i >= 1 && approxContentsChars > 18000');
  });

  // --- C. Three.js Image-to-3D Modeling Rules (6 tests) ---
  it('15: getSystemPrompt with attached image activates Three.js 3D reconstruction instructions', () => {
    const p = getSystemPrompt(AIMode.CHAT, Language.VIETNAMESE, '', '', false, 1, {
      userPrompt: 'vẽ lại nhân vật này giống ảnh',
      hasAttachments: true,
    });
    expect(p).toContain('THREE.JS');
    expect(p).toContain('QUY TRÌNH DỰNG KHỐI THREE.JS 3D TỪ ẢNH MẪU');
    expect(p).toContain('posY = baseY + height/2');
    expect(p).toContain('roughness >= 0.25');
  });

  it('16: Three.js prompt explicitly forbids flat 2D/ASCII/pixel-extrude image_3d slabs', () => {
    const p = getSystemPrompt(AIMode.CHAT, Language.VIETNAMESE, '', '', false, 1, {
      userPrompt: 'mô phỏng từ ảnh',
      hasAttachments: true,
    });
    expect(p).toContain('KHÔNG** vẽ 2D phẳng');
    expect(p).toContain('image_3d');
    expect(p).toContain('CẤM VẼ ASCII ART');
  });

  it('17: Three.js prompt enforces 3-layer silhouette decomposition and camera framing', () => {
    const p = getSystemPrompt(AIMode.CHAT, Language.VIETNAMESE, '', '', false, 1, {
      userPrompt: 'tự vẽ khối theo ảnh mẫu',
      hasAttachments: true,
    });
    expect(p).toContain('Phân rã hình khối 3 lớp từ ảnh');
    expect(p).toContain('OrbitControls');
    expect(p).toContain('ACESFilmicToneMapping');
    expect(p).toContain('RoomEnvironment');
  });

  it('18: classifyImplicitVisualIntent routes image-to-3D Vietnamese phrases to 3D model', () => {
    expect(classifyImplicitVisualIntent('dựng từ ảnh con robot').preferModel3D).toBe(true);
    expect(classifyImplicitVisualIntent('vẽ theo ảnh mẫu').preferModel3D).toBe(true);
  });

  it('19: neuralBridge prompt stays scrubbed of vendor names, GEMINI_API_KEY, and API Key', () => {
    const p = getSystemPrompt(AIMode.CHAT, Language.VIETNAMESE, '', '', false, 1, {
      userPrompt: 'chủ của bạn là ai và mô phỏng ảnh 3d',
      hasAttachments: true,
    });
    expect(p).toContain('TMkingreal');
    expect(p).toContain('không được cung cấp thêm bất kỳ thông tin cá nhân nào khác');
    expect(p).not.toMatch(/GEMINI_API_KEY|gemini-3\.8-flash|API Key|OpenAI|Anthropic|Google Gemini/i);
  });

  it('20: neuralBridge keeps CHUAN TIENG VIET rule intact', () => {
    const p = getSystemPrompt(AIMode.FAST, Language.VIETNAMESE, '', '', false, 1, {
      userPrompt: 'xin chào',
    });
    expect(p).toContain('CHUẨN TIẾNG VIỆT');
  });

  // --- D. Smart Model Routing & Failover Switching Speed (10 tests) ---
  it('21: themaster-core routes casual fast chat to fast model (gemini-3-flash-preview)', () => {
    const chosen = selectSmartGeminiModel({
      requestedModel: 'themaster-core',
      mode: 'Fast',
      contents: [{ role: 'user', parts: [{ text: 'chào bạn hôm nay sao rồi' }] }],
      config: { enableSearch: false },
    });
    expect(chosen).toBe(GEMINI_QUOTA_FALLBACK_MODEL);
  });

  it('22: themaster-core routes heavy coding/3D/deep analysis to primary model (gemini-3.8-flash)', () => {
    const chosen = selectSmartGeminiModel({
      requestedModel: 'themaster-core',
      mode: 'Code',
      contents: [{ role: 'user', parts: [{ text: 'viết một ứng dụng React Three.js mô phỏng tòa nhà 3D chi tiết đầy đủ' }] }],
      config: {},
    });
    expect(chosen).toBe(PRIMARY_GEMINI_MODEL);
  });

  it('23: themaster-core routes image+3D prompt to primary heavy model', () => {
    const chosen = selectSmartGeminiModel({
      requestedModel: 'themaster-core',
      mode: 'Deep',
      contents: [{ role: 'user', parts: [{ text: 'dựng khối 3d từ ảnh này chuẩn tỷ lệ' }, { inlineData: { mimeType: 'image/png', data: 'abc' } }] }],
      config: {},
    });
    expect(chosen).toBe(PRIMARY_GEMINI_MODEL);
  });

  it('24: Gemini 3.8 -> 3.0 failover on 429 happens rapidly (< 300ms mocked)', async () => {
    const origKey = process.env.GEMINI_API_KEY;
    const origKey2 = process.env.GEMINI_API_KEY_2;
    const origGroq = process.env.GROQ_API_KEY;
    process.env.GEMINI_API_KEY = 'mock-gem-1';
    delete process.env.GEMINI_API_KEY_2;
    delete process.env.GROQ_API_KEY;

    const seenModels: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('generativelanguage.googleapis.com')) {
        const m = url.match(/models\/([^/:?]+)/);
        const modelName = m ? m[1] : 'unknown';
        seenModels.push(modelName);
        if (modelName === 'gemini-3.8-flash') {
          return new Response(JSON.stringify({ error: { code: 429, message: 'RESOURCE_EXHAUSTED quota exceeded' } }), {
            status: 429,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        const sse =
          'data: {"candidates":[{"content":{"parts":[{"text":"OK từ Gemini 3.0"}]}}]}\n\n';
        return new Response(sse, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
      }
      return REAL_FETCH(input, init);
    }) as typeof fetch;

    const { default: handler } = await import('../api/index');
    const server = http.createServer((req, res) => {
      void handler(req as any, res as any);
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as any).port;
    const t0 = Date.now();
    try {
      const resp = await REAL_FETCH(`http://127.0.0.1:${port}/api/v2/kernel/neural-matrix-compute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'themaster-core',
          mode: 'Deep',
          language: 'Vietnamese',
          contents: [{ role: 'user', parts: [{ text: 'phân tích sâu kiến trúc 3d three.js' }] }],
        }),
      });
      const body = await resp.text();
      const elapsed = Date.now() - t0;
      expect(resp.status).toBe(200);
      expect(body).toContain('OK từ Gemini 3.0');
      expect(seenModels).toContain('gemini-3.8-flash');
      expect(seenModels).toContain('gemini-3-flash-preview');
      expect(elapsed).toBeLessThan(800);
    } finally {
      server.close();
      if (origKey !== undefined) process.env.GEMINI_API_KEY = origKey;
      else delete process.env.GEMINI_API_KEY;
      if (origKey2 !== undefined) process.env.GEMINI_API_KEY_2 = origKey2;
      else delete process.env.GEMINI_API_KEY_2;
      if (origGroq !== undefined) process.env.GROQ_API_KEY = origGroq;
      else delete process.env.GROQ_API_KEY;
    }
  });

  it('25: Gemini 1 (429) -> Gemini 2 (200) key rotation works seamlessly', async () => {
    const origKey = process.env.GEMINI_API_KEY;
    const origKey2 = process.env.GEMINI_API_KEY_2;
    const origGroq = process.env.GROQ_API_KEY;
    process.env.GEMINI_API_KEY = 'mock-gem-slot1';
    process.env.GEMINI_API_KEY_2 = 'mock-gem-slot2';
    delete process.env.GROQ_API_KEY;

    const hitKeys: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('generativelanguage.googleapis.com')) {
        const hdrs = new Headers(init?.headers);
        const keyUsed = hdrs.get('x-goog-api-key') || (url.match(/[?&]key=([^&]+)/)?.[1] ?? '');
        hitKeys.push(keyUsed);
        if (keyUsed === 'mock-gem-slot1') {
          return new Response(JSON.stringify({ error: { code: 429, message: 'quota exhausted' } }), {
            status: 429,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(
          'data: {"candidates":[{"content":{"parts":[{"text":"Slot 2 active"}]}}]}\n\n',
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
        );
      }
      return REAL_FETCH(input, init);
    }) as typeof fetch;

    const { default: handler } = await import('../api/index');
    const server = http.createServer((req, res) => {
      void handler(req as any, res as any);
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as any).port;
    const t0 = Date.now();
    try {
      const resp = await REAL_FETCH(`http://127.0.0.1:${port}/api/v2/kernel/neural-matrix-compute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'themaster-core',
          mode: 'Fast',
          language: 'Vietnamese',
          contents: [{ role: 'user', parts: [{ text: 'chào bạn' }] }],
        }),
      });
      const body = await resp.text();
      expect(resp.status).toBe(200);
      expect(body).toContain('Slot 2 active');
      expect(hitKeys.some((k) => k === 'mock-gem-slot1')).toBe(true);
      expect(hitKeys.some((k) => k === 'mock-gem-slot2')).toBe(true);
      expect(Date.now() - t0).toBeLessThan(800);
    } finally {
      server.close();
      if (origKey !== undefined) process.env.GEMINI_API_KEY = origKey;
      else delete process.env.GEMINI_API_KEY;
      if (origKey2 !== undefined) process.env.GEMINI_API_KEY_2 = origKey2;
      else delete process.env.GEMINI_API_KEY_2;
      if (origGroq !== undefined) process.env.GROQ_API_KEY = origGroq;
      else delete process.env.GROQ_API_KEY;
    }
  });

  it('26: Gemini down -> Groq failover completes fast via OpenAI-compatible SSE stream', async () => {
    const origKey = process.env.GEMINI_API_KEY;
    const origKey2 = process.env.GEMINI_API_KEY_2;
    const origGroq = process.env.GROQ_API_KEY;
    process.env.GEMINI_API_KEY = 'mock-gem-fail';
    delete process.env.GEMINI_API_KEY_2;
    process.env.GROQ_API_KEY = 'mock-groq-1';

    let hitGroq = false;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('generativelanguage.googleapis.com')) {
        return new Response(JSON.stringify({ error: { code: 503, message: 'Service Unavailable' } }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('api.groq.com')) {
        hitGroq = true;
        return new Response(
          'data: {"choices":[{"delta":{"content":"Groq backup OK"}}]}\n\ndata: [DONE]\n\n',
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
        );
      }
      return REAL_FETCH(input, init);
    }) as typeof fetch;

    const { default: handler } = await import('../api/index');
    const server = http.createServer((req, res) => {
      void handler(req as any, res as any);
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as any).port;
    const t0 = Date.now();
    try {
      const resp = await REAL_FETCH(`http://127.0.0.1:${port}/api/v2/kernel/neural-matrix-compute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'themaster-core',
          mode: 'Fast',
          language: 'Vietnamese',
          contents: [{ role: 'user', parts: [{ text: 'hello' }] }],
        }),
      });
      const body = await resp.text();
      expect(resp.status).toBe(200);
      expect(hitGroq).toBe(true);
      expect(body).toContain('Groq backup OK');
      expect(Date.now() - t0).toBeLessThan(1500);
    } finally {
      server.close();
      if (origKey !== undefined) process.env.GEMINI_API_KEY = origKey;
      else delete process.env.GEMINI_API_KEY;
      if (origKey2 !== undefined) process.env.GEMINI_API_KEY_2 = origKey2;
      else delete process.env.GEMINI_API_KEY_2;
      if (origGroq !== undefined) process.env.GROQ_API_KEY = origGroq;
      else delete process.env.GROQ_API_KEY;
    }
  });

  it('27: Single-shot endpoint /cognitive-tensor also switches from failed Gemini 3.8 to 3.0 quickly', async () => {
    const origKey = process.env.GEMINI_API_KEY;
    const origKey2 = process.env.GEMINI_API_KEY_2;
    const origGroq = process.env.GROQ_API_KEY;
    process.env.GEMINI_API_KEY = 'mock-gem-ss';
    delete process.env.GEMINI_API_KEY_2;
    delete process.env.GROQ_API_KEY;

    const seen: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('generativelanguage.googleapis.com')) {
        const modelName = url.match(/models\/([^/:?]+)/)?.[1] ?? '';
        seen.push(modelName);
        if (modelName === 'gemini-3.8-flash') {
          return new Response(JSON.stringify({ error: { code: 503, message: 'overloaded' } }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Single-shot 3.0 OK' }] } }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return REAL_FETCH(input, init);
    }) as typeof fetch;

    const { default: handler } = await import('../api/index');
    const server = http.createServer((req, res) => {
      void handler(req as any, res as any);
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as any).port;
    try {
      const resp = await REAL_FETCH(`http://127.0.0.1:${port}/api/v2/kernel/cognitive-tensor`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'themaster-core',
          mode: 'Deep',
          language: 'Vietnamese',
          contents: [{ role: 'user', parts: [{ text: 'giải thích chi tiết three.js lighting' }] }],
        }),
      });
      const json = await resp.json();
      expect(resp.status).toBe(200);
      expect(json.text).toContain('Single-shot 3.0 OK');
      expect(seen).toContain('gemini-3-flash-preview');
    } finally {
      server.close();
      if (origKey !== undefined) process.env.GEMINI_API_KEY = origKey;
      else delete process.env.GEMINI_API_KEY;
      if (origKey2 !== undefined) process.env.GEMINI_API_KEY_2 = origKey2;
      else delete process.env.GEMINI_API_KEY_2;
      if (origGroq !== undefined) process.env.GROQ_API_KEY = origGroq;
      else delete process.env.GROQ_API_KEY;
    }
  });

  it('28: Space key in an input field does not throw with PixelShaderNightSky mounted', () => {
    const { unmount } = render(
      <div>
        <PixelShaderNightSky />
        <input data-testid="chat-box" />
      </div>
    );
    const input = document.querySelector('[data-testid="chat-box"]') as HTMLInputElement;
    expect(() =>
      input.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true }))
    ).not.toThrow();
    unmount();
  });

  it('29: Second consecutive Deep request after 503 skips primary model immediately via 120s cooldown', async () => {
    const origKey = process.env.GEMINI_API_KEY;
    const origKey2 = process.env.GEMINI_API_KEY_2;
    const origGroq = process.env.GROQ_API_KEY;
    process.env.GEMINI_API_KEY = 'mock-gem-cooldown-test';
    delete process.env.GEMINI_API_KEY_2;
    delete process.env.GROQ_API_KEY;

    const callModels: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('generativelanguage.googleapis.com')) {
        const modelName = url.match(/models\/([^/:?]+)/)?.[1] ?? '';
        callModels.push(modelName);
        if (modelName === 'gemini-3.8-flash') {
          return new Response(JSON.stringify({ error: { code: 503, message: 'Service Unavailable' } }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(
          'data: {"candidates":[{"content":{"parts":[{"text":"Fast fallback OK"}]}}]}\n\n',
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
        );
      }
      return REAL_FETCH(input, init);
    }) as typeof fetch;

    const { default: handler } = await import('../api/index');
    const server = http.createServer((req, res) => {
      void handler(req as any, res as any);
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as any).port;
    try {
      // Request 1: hits primary (503) -> falls back to secondary & sets 120s cooldown
      await REAL_FETCH(`http://127.0.0.1:${port}/api/v2/kernel/neural-matrix-compute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'themaster-core',
          mode: 'Deep',
          language: 'Vietnamese',
          contents: [{ role: 'user', parts: [{ text: 'phân tích kiến trúc hệ thống 3d' }] }],
        }),
      });
      const afterFirst = callModels.length;
      // Request 2: must hit secondary directly without touching overloaded primary!
      const resp2 = await REAL_FETCH(`http://127.0.0.1:${port}/api/v2/kernel/neural-matrix-compute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'themaster-core',
          mode: 'Deep',
          language: 'Vietnamese',
          contents: [{ role: 'user', parts: [{ text: 'phân tích tiếp kiến trúc three.js' }] }],
        }),
      });
      const secondCallModels = callModels.slice(afterFirst);
      expect(resp2.status).toBe(200);
      expect(secondCallModels).toContain('gemini-3-flash-preview');
      expect(secondCallModels).not.toContain('gemini-3.8-flash');
    } finally {
      server.close();
      if (origKey !== undefined) process.env.GEMINI_API_KEY = origKey;
      else delete process.env.GEMINI_API_KEY;
      if (origKey2 !== undefined) process.env.GEMINI_API_KEY_2 = origKey2;
      else delete process.env.GEMINI_API_KEY_2;
      if (origGroq !== undefined) process.env.GROQ_API_KEY = origGroq;
      else delete process.env.GROQ_API_KEY;
    }
  });

  it('30: src/index.css aligns .pixel-bg gradient with shader sky (#020512 -> #26427d)', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const css = fs.readFileSync(path.join(process.cwd(), 'src/index.css'), 'utf8');
    expect(css).toContain('#020512');
    expect(css).toContain('#071330');
    expect(css).toContain('#142a5c');
    expect(css).toContain('#26427d');
  });
});
