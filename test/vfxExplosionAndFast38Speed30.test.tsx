import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import handler from '../api/index';
import {
  clearProviderCooldowns,
  GEMINI_QUOTA_FALLBACK_MODEL,
  isModelInTransientCooldown,
  markModelTransientCooldown,
  orderGeminiModelsByHealth,
  PRIMARY_GEMINI_MODEL,
  selectSmartGeminiModel,
} from '../api/_llmFailover';
import { buildUniversal3DVfxRuntimeTag } from '../src/lib/workspaceBuilder';
import { buildLiveSimHtmlDoc } from '../src/components/MarkdownRenderer';
import {
  buildSandbox3DConfig,
  computeExplosionRadialImpulse,
  computeForceFieldVector,
} from '../src/lib/physicsSimEngine';
import { getSystemPrompt } from '../src/lib/neuralBridge';
import { AIMode, Language } from '../src/types';

const ROOT = process.cwd();
const REAL_FETCH = globalThis.fetch.bind(globalThis);

function countFilesRecursive(dir: string): number {
  let count = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    count += entry.isDirectory() ? countFilesRecursive(full) : 1;
  }
  return count;
}

function readUtf8(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

describe('3D Explosion/Debris VFX & Gemini 3.8 Flash Speed Optimizations (30 Tests)', () => {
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
      const resp = await REAL_FETCH(`http://127.0.0.1:${addr.port}${url}`, {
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

  function makeGeminiJson(text: string) {
    return new Response(
      JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const userTurn = (text: string) => [{ role: 'user', parts: [{ text }] }];

  // 1-6: TM_VFX runtime & buildLiveSimHtmlDoc injection
  it('01: buildUniversal3DVfxRuntimeTag emits a module script exposing window.TM_VFX API', () => {
    const tag = buildUniversal3DVfxRuntimeTag();
    expect(tag).toContain('<script type="module">');
    expect(tag).toContain('__TM_VFX_RUNTIME__');
    expect(tag).toContain("import * as THREE from 'three';");
    expect(tag).toContain('window.TM_VFX = { explode, shatterMesh, collideBlast, autoWatchCollisions, shake, update };');
  });

  it('02: TM_VFX runtime creates radial sprite glow, dual shockwave rings, fireball, and tumbling shards', () => {
    const tag = buildUniversal3DVfxRuntimeTag();
    expect(tag).toContain('createRadialGradient');
    expect(tag).toContain('TorusGeometry');
    expect(tag).toContain('TetrahedronGeometry');
    expect(tag).toContain('DodecahedronGeometry');
    expect(tag).toContain('PointLight');
    expect(tag).toContain('AdditiveBlending');
  });

  it('03: TM_VFX runtime properly disposes per-explosion resources and supports floorY bounce', () => {
    const tag = buildUniversal3DVfxRuntimeTag();
    expect(tag).toContain('fbGeo.dispose(); fbMat.dispose();');
    expect(tag).toContain('rGeo.dispose(); rMat1.dispose(); rMat2.dispose();');
    expect(tag).toContain('pGeo.dispose(); pMat.dispose();');
    expect(tag).toContain('for (const m of shardMats) m.dispose();');
    expect(tag).toContain('opts.floorY !== undefined');
  });

  it('04: TM_VFX runtime self-animates via internal requestAnimationFrame loop', () => {
    const tag = buildUniversal3DVfxRuntimeTag();
    expect(tag).toContain('function startLoop()');
    expect(tag).toContain('requestAnimationFrame(tick)');
    expect(tag).toContain('activeFX.length > 0 || shakeState.amp > 0.002');
  });

  it('05: buildLiveSimHtmlDoc auto-injects TM_VFX after importmap for Three.js HTML sims', () => {
    const rawHtml = `<!DOCTYPE html><html><head><title>Incursion</title></head><body><script type="module">import * as THREE from 'three';</script></body></html>`;
    const doc = buildLiveSimHtmlDoc(rawHtml);
    expect(doc.html).toContain('__TM_VFX_RUNTIME__');
    const importMapPos = doc.html.indexOf('type="importmap"');
    const vfxPos = doc.html.indexOf('__TM_VFX_RUNTIME__');
    expect(importMapPos).toBeGreaterThan(-1);
    expect(vfxPos).toBeGreaterThan(importMapPos);
  });

  it('06: buildLiveSimHtmlDoc does NOT double-inject TM_VFX when already present', () => {
    const rawHtml = `<!DOCTYPE html><html><head><title>Test</title></head><body>/* __TM_VFX_RUNTIME__ */<script type="module">import * as THREE from 'three';</script></body></html>`;
    const doc = buildLiveSimHtmlDoc(rawHtml);
    const occurrences = doc.html.split('__TM_VFX_RUNTIME__').length - 1;
    expect(occurrences).toBe(1);
  });

  it('07: buildLiveSimHtmlDoc skips TM_VFX for non-Three.js 2D HTML sims', () => {
    const rawHtml = `<!DOCTYPE html><html><head><title>2D Chart</title></head><body><canvas id="c"></canvas><script>const x = 1;</script></body></html>`;
    const doc = buildLiveSimHtmlDoc(rawHtml);
    expect(doc.html).not.toContain('__TM_VFX_RUNTIME__');
  });

  it('08: buildLiveSimHtmlDoc places TM_VFX after importmap even when fragment lacks <body> tag', () => {
    const fragment = `<script type="module">import * as THREE from 'three'; const s = new THREE.Scene();</script>`;
    const doc = buildLiveSimHtmlDoc(fragment);
    expect(doc.html).toContain('__TM_VFX_RUNTIME__');
    const importMapPos = doc.html.indexOf('type="importmap"');
    const vfxPos = doc.html.indexOf('__TM_VFX_RUNTIME__');
    expect(importMapPos).toBeGreaterThan(-1);
    expect(vfxPos).toBeGreaterThan(importMapPos);
  });

  it('09: TM_VFX shatterMesh detects mesh color automatically and collideBlast shatters both bodies', () => {
    const tag = buildUniversal3DVfxRuntimeTag();
    expect(tag).toContain('detectedColor = ch.material.color.getHex()');
    expect(tag).toContain('if (meshA) shatterMesh(scene, meshA');
    expect(tag).toContain('if (meshB) shatterMesh(scene, meshB');
    expect(tag).toContain('shake(opts.camera');
  });

  // 10-16: PhysicsSandbox & cosmic_incursion collision shatter upgrades
  it('10: cosmic_incursion preset launches Earth-616 and Earth-1610 toward collision with high speed', () => {
    const cfg = buildSandbox3DConfig('mô phỏng incursion 2 trái đất va chạm nổ tung');
    expect(cfg.preset).toBe('cosmic_incursion');
    const e1 = cfg.entities.find((e) => e.id === 'earth-616')!;
    const e2 = cfg.entities.find((e) => e.id === 'earth-1610')!;
    expect(e1).toBeTruthy();
    expect(e2).toBeTruthy();
    expect(e1.position[0]).toBeCloseTo(-3.8, 2);
    expect(e2.position[0]).toBeCloseTo(3.8, 2);
    expect(e1.velocity[0]).toBeGreaterThanOrEqual(3.4);
    expect(e2.velocity[0]).toBeLessThanOrEqual(-3.4);
  });

  it('11: cosmic_incursion preset increases restitution, attraction force, and explosion blast power', () => {
    const cfg = buildSandbox3DConfig('incursion marvel đa vũ trụ');
    expect(cfg.restitution).toBeGreaterThanOrEqual(0.78);
    expect(cfg.autoExplode).toBe(true);
    expect(cfg.forces[0].kind).toBe('attract');
    expect(cfg.forces[0].strength).toBeGreaterThanOrEqual(22);
    expect(cfg.explosions[0].strength).toBeGreaterThanOrEqual(34);
    expect(cfg.explosions[0].radius).toBeGreaterThanOrEqual(10.5);
    expect(cfg.explosions[0].autoTriggerDelaySec).toBeLessThanOrEqual(0.9);
  });

  it('12: cosmic_incursion explosion radial impulse accelerates both planets and nearby shards outward', () => {
    const cfg = buildSandbox3DConfig('incursion');
    const ex = cfg.explosions[0];
    const leftRes = computeExplosionRadialImpulse([-2.2, 1.9, 0], 18, ex.center, ex.strength, ex.radius);
    const rightRes = computeExplosionRadialImpulse([2.2, 1.9, 0], 18, ex.center, ex.strength, ex.radius);
    expect(leftRes.impulse[0]).toBeLessThan(0);
    expect(rightRes.impulse[0]).toBeGreaterThan(0);
    expect(leftRes.attenuation).toBeGreaterThan(0.5);
  });

  it('13: cosmic_incursion attraction pulls both Earths inward prior to impact', () => {
    const cfg = buildSandbox3DConfig('incursion');
    const fLeft = computeForceFieldVector([-3.8, 1.9, 0], [3.4, 0, 0], 18, cfg.forces[0]);
    const fRight = computeForceFieldVector([3.8, 1.9, 0], [-3.4, 0, 0], 18, cfg.forces[0]);
    expect(fLeft[0]).toBeGreaterThan(0);
    expect(fRight[0]).toBeLessThan(0);
  });

  it('14: PhysicsSimulationBox includes debris shard pool, collision blast listener, fireball, and dual shockwave rings', () => {
    const src = readUtf8('src/components/PhysicsSimulationBox.tsx');
    expect(src).toContain('const MAX_DEBRIS_SHARDS = 96;');
    expect(src).toContain("world.addEventListener('beginContact'");
    expect(src).toContain('if (relSpeed < 1.1) return;');
    expect(src).toContain('shatterBodyChunks(');
    expect(src).toContain('shockwaveRing2');
    expect(src).toContain('fireballMesh');
    expect(src).toContain('makePlanetTexture');
    expect(src).toContain('Mảnh vỡ = ${debrisQueue.length}');
  });

  it('15: PhysicsSimulationBox applies soft radial-glow particle sprite with 480 particles and drag cooling', () => {
    const src = readUtf8('src/components/PhysicsSimulationBox.tsx');
    expect(src).toContain('const PARTICLE_COUNT = 480;');
    expect(src).toContain('createRadialGradient(32, 32, 2, 32, 32, 30)');
    expect(src).toContain('map: particleTex');
    expect(src).toContain('pDrag[i]');
  });

  it('16: PhysicsSimulationBox camera shake wraps renderer.render cleanly without corrupting OrbitControls', () => {
    const src = readUtf8('src/components/PhysicsSimulationBox.tsx');
    expect(src).toContain('camera.position.add(_shakeOffset);');
    expect(src).toContain('renderer.render(scene, camera);');
    expect(src).toContain('camera.position.sub(_shakeOffset);');
    expect(src).toContain('cameraShakeAmp *= Math.exp(-8.5 * rawDt);');
  });

  it('17: neuralBridge system prompt enforces window.TM_VFX collideBlast/explode/shatterMesh for sim_3d scenes', () => {
    const sys = getSystemPrompt(
      AIMode.CHAT,
      Language.VIETNAMESE,
      '',
      '',
      false,
      1,
      { userPrompt: 'mô phỏng 2 hành tinh va chạm nổ tung' }
    );
    expect(sys).toContain('window.TM_VFX?.collideBlast');
    expect(sys).toContain('window.TM_VFX?.explode');
    expect(sys).toContain('window.TM_VFX?.shatterMesh');
    expect(sys).toContain('CẤM LÀM "NHỰA"');
  });

  // 18-26: Gemini 3.8 Flash speed optimizations & TTFT watchdog
  it('18: Fast mode with autoModelRouting routes directly to gemini-3-flash-preview (3.0)', () => {
    const model = selectSmartGeminiModel({
      requestedModel: PRIMARY_GEMINI_MODEL,
      mode: 'Fast',
      contents: userTurn('giải thích chi tiết thuật toán Dijkstra và viết code TypeScript'),
      config: { autoModelRouting: true },
    });
    expect(model).toBe(GEMINI_QUOTA_FALLBACK_MODEL);
  });

  it('19: Fast mode with explicit model=gemini-3.8-flash and autoModelRouting=false keeps 3.8', () => {
    const model = selectSmartGeminiModel({
      requestedModel: PRIMARY_GEMINI_MODEL,
      mode: 'Fast',
      contents: userTurn('hello'),
      config: { autoModelRouting: false },
    });
    expect(model).toBe(PRIMARY_GEMINI_MODEL);
  });

  it('20: Non-deep 3.8 stream injects [FAST STREAMING] directive for immediate first token', async () => {
    process.env.GEMINI_API_KEY = 'gm-fast-hint-key';
    let capturedSystem = '';
    vi.stubGlobal('fetch', vi.fn(async (url: any, init: any) => {
      const u = String(url);
      if (u.includes(PRIMARY_GEMINI_MODEL)) {
        const body = JSON.parse(String(init?.body || '{}'));
        capturedSystem = JSON.stringify(body.systemInstruction || '');
        return makeGeminiSse('OK nhanh');
      }
      return makeGeminiSse('fallback');
    }));

    const res = await callLocalApi('/api/v2/kernel/neural-matrix-compute', 'POST', {
      model: PRIMARY_GEMINI_MODEL,
      mode: 'Code',
      contents: userTurn('viết hàm quick sort bằng typescript'),
      config: { autoModelRouting: false },
    });
    expect(res.status).toBe(200);
    expect(res.text).toContain('OK nhanh');
    expect(capturedSystem).toContain('[FAST STREAMING]');
  });

  it('21: Deep mode on 3.8 does NOT inject [FAST STREAMING] directive', async () => {
    process.env.GEMINI_API_KEY = 'gm-deep-key';
    let capturedSystem = '';
    vi.stubGlobal('fetch', vi.fn(async (url: any, init: any) => {
      const u = String(url);
      if (u.includes(PRIMARY_GEMINI_MODEL)) {
        const body = JSON.parse(String(init?.body || '{}'));
        capturedSystem = JSON.stringify(body.systemInstruction || '');
        return makeGeminiSse('Phân tích sâu');
      }
      return makeGeminiSse('fallback');
    }));

    const res = await callLocalApi('/api/v2/kernel/neural-matrix-compute', 'POST', {
      model: PRIMARY_GEMINI_MODEL,
      mode: 'Deep',
      contents: userTurn('chứng minh định lý Fermat'),
      config: { autoModelRouting: false },
    });
    expect(res.status).toBe(200);
    expect(capturedSystem).not.toContain('[FAST STREAMING]');
  });

  it('22: HTTP 503 on gemini-3.8-flash steps down to gemini-3-flash-preview (3.0) on SAME key even when GROQ_API_KEY_1 exists', async () => {
    process.env.GEMINI_API_KEY = 'gm-503-key';
    process.env.GROQ_API_KEY_1 = 'gsk-backup-key';
    const calledUrls: string[] = [];

    vi.stubGlobal('fetch', vi.fn(async (url: any) => {
      const u = String(url);
      calledUrls.push(u);
      if (u.includes(PRIMARY_GEMINI_MODEL)) {
        return new Response(
          JSON.stringify({ error: { code: 503, message: 'The model is currently experiencing high demand' } }),
          { status: 503, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u.includes(GEMINI_QUOTA_FALLBACK_MODEL)) {
        return makeGeminiSse('Trả lời từ 3.0 siêu nhanh!');
      }
      throw new Error(`Unexpected call to ${u}`);
    }));

    const res = await callLocalApi('/api/v2/kernel/neural-matrix-compute', 'POST', {
      model: PRIMARY_GEMINI_MODEL,
      mode: 'Code',
      contents: userTurn('viết code canvas 3d'),
      config: { autoModelRouting: false },
    });
    expect(res.status).toBe(200);
    expect(res.text).toContain('Trả lời từ 3.0 siêu nhanh!');
    expect(calledUrls.some((u) => u.includes(PRIMARY_GEMINI_MODEL))).toBe(true);
    expect(calledUrls.some((u) => u.includes(GEMINI_QUOTA_FALLBACK_MODEL))).toBe(true);
    expect(calledUrls.some((u) => u.includes('groq.com'))).toBe(false);
  });

  it('23: TTFT watchdog aborts stalled gemini-3.8-flash (~1.8s in Fast mode) and drops straight to 3.0 on SAME key', async () => {
    process.env.GEMINI_API_KEY = 'gm-stall-key';
    process.env.GROQ_API_KEY_1 = 'gsk-unused';
    const calledUrls: string[] = [];
    let abortedPrimary = false;

    vi.stubGlobal('fetch', vi.fn(async (url: any, init: any) => {
      const u = String(url);
      calledUrls.push(u);
      if (u.includes(PRIMARY_GEMINI_MODEL)) {
        return await new Promise<Response>((_resolve, reject) => {
          const sig: AbortSignal | undefined = init?.signal;
          const onAbort = () => {
            abortedPrimary = true;
            reject(Object.assign(new Error('TTFT watchdog aborted'), { name: 'AbortError' }));
          };
          if (sig?.aborted) onAbort();
          else sig?.addEventListener('abort', onAbort, { once: true });
        });
      }
      if (u.includes(GEMINI_QUOTA_FALLBACK_MODEL)) {
        return makeGeminiSse('Fallback 3.0 sau TTFT');
      }
      throw new Error(`Unexpected URL: ${u}`);
    }));

    const t0 = Date.now();
    const res = await callLocalApi('/api/v2/kernel/neural-matrix-compute', 'POST', {
      model: PRIMARY_GEMINI_MODEL,
      mode: 'Fast',
      contents: userTurn('xin chào'),
      config: { autoModelRouting: false },
    });
    const elapsed = Date.now() - t0;

    expect(res.status).toBe(200);
    expect(res.text).toContain('Fallback 3.0 sau TTFT');
    expect(abortedPrimary).toBe(true);
    expect(elapsed).toBeGreaterThanOrEqual(1350);
    expect(elapsed).toBeLessThan(3500);
    expect(calledUrls.some((u) => u.includes('groq.com'))).toBe(false);
  });

  it('24: Single-shot /api/v2/kernel/cognitive-tensor falls back fast from 3.8 503 to 3.0', async () => {
    process.env.GEMINI_API_KEY = 'gm-single-503';
    const calledUrls: string[] = [];

    vi.stubGlobal('fetch', vi.fn(async (url: any) => {
      const u = String(url);
      calledUrls.push(u);
      if (u.includes(PRIMARY_GEMINI_MODEL)) {
        return new Response(
          JSON.stringify({ error: { code: 503, message: 'high demand' } }),
          { status: 503, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u.includes(GEMINI_QUOTA_FALLBACK_MODEL)) {
        return makeGeminiJson('Single-shot 3.0 OK');
      }
      throw new Error(`Unexpected URL: ${u}`);
    }));

    const res = await callLocalApi('/api/v2/kernel/cognitive-tensor', 'POST', {
      model: PRIMARY_GEMINI_MODEL,
      mode: 'Chat',
      contents: userTurn('viết thuật toán tìm kiếm nhị phân'),
      config: { autoModelRouting: false },
    });
    expect(res.status).toBe(200);
    expect(res.text).toContain('Single-shot 3.0 OK');
    expect(calledUrls.some((u) => u.includes(PRIMARY_GEMINI_MODEL))).toBe(true);
    expect(calledUrls.some((u) => u.includes(GEMINI_QUOTA_FALLBACK_MODEL))).toBe(true);
  });

  it('25: Single-shot timeout caps gemini-3.8-flash aggressively (<= 4.2s) for non-binary requests', () => {
    const src = readUtf8('api/_app.ts');
    expect(src).toContain('const reqTimeoutMs = mediaProfile.hasNonImageBinary ? 35000 : isDeepSingleShot ? 12000 : 7500;');
    expect(src).toContain('const reqDeadlineMs = mediaProfile.hasNonImageBinary ? 48000 : 20000;');
    expect(src).toContain('Math.min(perAttemptMs, 4200)');
  });

  it('26: api/_app.ts keeps ThinkingLevel.LOW on gemini-3.8 (never MINIMAL which HTTP 400s)', () => {
    const src = readUtf8('api/_app.ts');
    expect(src).toContain("if (targetModel.includes('gemini-3.8')) {\n                  reqConfig.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };");
    expect(src).toContain("if (targetModel.includes('gemini-3.8')) {\n            return { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } };");
  });

  it('27: api/_app.ts handles ttftAborted slot failover when no next model remains in current slot', () => {
    const src = readUtf8('api/_app.ts');
    expect(src).toContain('if (ttftAborted) {');
    expect(src).toContain('if (hasNextModelInSlot) {');
    expect(src).toContain('if (hasBackupSlot) {');
  });

  it('28: src/App.tsx flushes first visible streamed chunk immediately without rAF/timeout lag', () => {
    const src = readUtf8('src/App.tsx');
    expect(src).toContain('if (c.text && assistantContent.length === c.text.length) {');
    expect(src).toContain('flushStreamToState();');
    expect(src).toContain('streamTimerId = window.setTimeout(flushStreamToState, 40);');
    expect(src).toContain('streamTimerId = window.setTimeout(flushStreamToState, 45);');
  });

  // 29-30: Architecture hygiene
  it('29: Zero regex lookbehinds in src/ and api/', () => {
    const checkDir = (dir: string): string[] => {
      const hits: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) hits.push(...checkDir(full));
        else if (/\.(ts|tsx|js|mjs)$/.test(entry.name)) {
          const content = fs.readFileSync(full, 'utf8');
          if (/\(\?<[=!]/.test(content)) hits.push(full);
        }
      }
      return hits;
    };
    expect([...checkDir(path.join(ROOT, 'src')), ...checkDir(path.join(ROOT, 'api'))]).toEqual([]);
  });

  it('30: Strictly preserves 98 files under src/', () => {
    expect(countFilesRecursive(path.join(ROOT, 'src'))).toBe(98);
  });

  it('31: Model-level transient circuit breaker promotes healthy 3.0 ahead of congested 3.8 without locking out the API key', () => {
    expect(isModelInTransientCooldown('gemini:1', PRIMARY_GEMINI_MODEL)).toBe(false);
    markModelTransientCooldown('gemini:1', PRIMARY_GEMINI_MODEL, 45000);
    expect(isModelInTransientCooldown('gemini:1', PRIMARY_GEMINI_MODEL)).toBe(true);
    expect(isModelInTransientCooldown('gemini:1', GEMINI_QUOTA_FALLBACK_MODEL)).toBe(false);
    expect(orderGeminiModelsByHealth('gemini:1', [PRIMARY_GEMINI_MODEL, GEMINI_QUOTA_FALLBACK_MODEL])).toEqual([
      GEMINI_QUOTA_FALLBACK_MODEL,
      PRIMARY_GEMINI_MODEL,
    ]);
  });

  it('32: Consecutive SSE request skips cooled-down 3.8 immediately (0ms wait) and uses 3.0 directly', async () => {
    process.env.GEMINI_API_KEY = 'gm-cb-key';
    const calledUrls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: any) => {
      const u = String(url);
      calledUrls.push(u);
      if (u.includes(PRIMARY_GEMINI_MODEL)) {
        return new Response(
          JSON.stringify({ error: { code: 503, message: 'high demand' } }),
          { status: 503, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u.includes(GEMINI_QUOTA_FALLBACK_MODEL)) {
        return makeGeminiSse('3.0 siêu tốc');
      }
      throw new Error(`Unexpected URL: ${u}`);
    }));

    // 1st request hits 3.8 503 -> marks 3.8 transient cooldown & answers from 3.0
    const r1 = await callLocalApi('/api/v2/kernel/neural-matrix-compute', 'POST', {
      model: PRIMARY_GEMINI_MODEL,
      mode: 'Code',
      contents: userTurn('viết code bubble sort'),
      config: { autoModelRouting: false },
    });
    expect(r1.status).toBe(200);
    expect(calledUrls.some((u) => u.includes(PRIMARY_GEMINI_MODEL))).toBe(true);

    // 2nd request immediately skips 3.8 with zero stall!
    calledUrls.length = 0;
    const t0 = Date.now();
    const r2 = await callLocalApi('/api/v2/kernel/neural-matrix-compute', 'POST', {
      model: PRIMARY_GEMINI_MODEL,
      mode: 'Code',
      contents: userTurn('viết code merge sort'),
      config: { autoModelRouting: false },
    });
    expect(r2.status).toBe(200);
    expect(r2.text).toContain('3.0 siêu tốc');
    expect(Date.now() - t0).toBeLessThan(800);
    expect(calledUrls.some((u) => u.includes(PRIMARY_GEMINI_MODEL))).toBe(false);
    expect(calledUrls.some((u) => u.includes(GEMINI_QUOTA_FALLBACK_MODEL))).toBe(true);
  });

  it('33: TM_VFX autoWatchCollisions and neuralBridge prompt wire automatic collision blasts for AI sim_3d scenes', () => {
    const tag = buildUniversal3DVfxRuntimeTag();
    expect(tag).toContain('function autoWatchCollisions(');
    expect(tag).toContain("world.addEventListener('beginContact'");
    expect(tag).toContain('const minSpeed = opts.minSpeed !== undefined ? Number(opts.minSpeed) : 1.1;');
    const sys = getSystemPrompt(AIMode.CHAT, Language.VIETNAMESE, '', '', false, 1, {
      userPrompt: 'mô phỏng các khối hộp va chạm nhau nổ tung',
    });
    expect(sys).toContain('window.TM_VFX?.autoWatchCollisions');
  });
});
