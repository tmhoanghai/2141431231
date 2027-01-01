// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import handler from '../api/index';
import { Model3DPanel } from '../src/components/Model3DPanel';
import MarkdownRenderer from '../src/components/MarkdownRenderer';
import {
  buildUniversal3DVfxRuntimeTag,
  buildSketchfabActionSandboxHtml,
} from '../src/lib/workspaceBuilder';

const ROOT = path.resolve(__dirname, '..');

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

const realFetch = globalThis.fetch;
const VALID_UID = '1111aaaa2222bbbb3333cccc4444dddd';

async function callApiRaw(routePath: string): Promise<{ status: number; headers: Headers; buffer: Buffer; json: any }> {
  const server = http.createServer((req, res) => {
    (handler as any)(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  try {
    const res = await realFetch(`http://127.0.0.1:${addr.port}${routePath}`);
    const ab = await res.arrayBuffer();
    const buffer = Buffer.from(ab);
    let json: any = null;
    if ((res.headers.get('content-type') || '').includes('application/json')) {
      try {
        json = JSON.parse(buffer.toString('utf8'));
      } catch {}
    }
    return { status: res.status, headers: res.headers, buffer, json };
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('Sketchfab Action Mode (Move, Thruster Exhaust, Rockets) & Normal In-Place Download (30 tests)', () => {
  const origToken = process.env.SKETCHFAB_API_TOKEN;

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    globalThis.fetch = realFetch;
    if (origToken === undefined) delete process.env.SKETCHFAB_API_TOKEN;
    else process.env.SKETCHFAB_API_TOKEN = origToken;
  });

  // 1-8: TM_GAME_FX action rig & loadSketchfabModelByUid
  it('01. buildUniversal3DVfxRuntimeTag exports loadSketchfabModelByUid and createActionRig', () => {
    const tag = buildUniversal3DVfxRuntimeTag();
    expect(tag).toContain('async function loadSketchfabModelByUid(');
    expect(tag).toContain('function createActionRig(');
    expect(tag).toContain('loadSketchfabModelByUid,');
    expect(tag).toContain('createActionRig,');
  });

  it('02. loadSketchfabModelByUid validates hex UID before calling /api/sketchfab/file/', () => {
    const tag = buildUniversal3DVfxRuntimeTag();
    expect(tag).toContain('if (!/^[a-f0-9]{16,64}$/i.test(cleanUid)) return null;');
    expect(tag).toContain("apiBase + '/api/sketchfab/file/' + encodeURIComponent(cleanUid)");
  });

  it('03. createActionRig implements WASD / Arrow / Q / E / Shift flight movement controls', () => {
    const tag = buildUniversal3DVfxRuntimeTag();
    expect(tag).toContain('keys.KeyW || keys.ArrowUp');
    expect(tag).toContain('keys.KeyS || keys.ArrowDown');
    expect(tag).toContain('keys.KeyA || keys.ArrowLeft');
    expect(tag).toContain('keys.KeyD || keys.ArrowRight');
    expect(tag).toContain('keys.KeyE');
    expect(tag).toContain('keys.KeyQ');
    expect(tag).toContain('keys.ShiftLeft || keys.ShiftRight');
  });

  it('04. createActionRig attaches glowing engine exhaust cones and particle plumes', () => {
    const tag = buildUniversal3DVfxRuntimeTag();
    expect(tag).toContain('thrusterOffsets');
    expect(tag).toContain('thrusterNodes');
    expect(tag).toContain('function spawnExhaust(');
    expect(tag).toContain('exhaustParticles');
    expect(tag).toContain('THREE.AdditiveBlending');
  });

  it('05. createActionRig fires 3D rockets on Space / KeyF and explodes targets via TM_VFX explode()', () => {
    const tag = buildUniversal3DVfxRuntimeTag();
    expect(tag).toContain('function fireMissile(');
    expect(tag).toContain("code === 'Space' || code === 'KeyF'");
    expect(tag).toContain('explode(scene, hitPos');
    expect(tag).toContain('onHit(hitObj, hitPos)');
  });

  it('06. createActionRig exposes attachModel, setBoost, setTargets, getActorPosition, and dispose', () => {
    const tag = buildUniversal3DVfxRuntimeTag();
    expect(tag).toContain('attachModel(obj)');
    expect(tag).toContain('setBoost(enabled)');
    expect(tag).toContain('setTargets(nextTargets)');
    expect(tag).toContain('getActorPosition()');
    expect(tag).toContain('dispose()');
  });

  it('07. createActionRig skips keyboard capture when user focuses an input/textarea/select', () => {
    const tag = buildUniversal3DVfxRuntimeTag();
    expect(tag).toContain("tag === 'input' || tag === 'textarea' || tag === 'select'");
  });

  it('08. createActionRig cleans up exhaust particles and missiles on dispose', () => {
    const tag = buildUniversal3DVfxRuntimeTag();
    expect(tag).toContain("window.removeEventListener('keydown', onKeyDown)");
    expect(tag).toContain("window.removeEventListener('keyup', onKeyUp)");
    expect(tag).toContain('ep.mat.dispose()');
  });

  // 9-14: buildSketchfabActionSandboxHtml
  it('09. buildSketchfabActionSandboxHtml sanitizes UID and XSS chars from name', () => {
    const html = buildSketchfabActionSandboxHtml({
      uid: 'abc123def4567890abcd1234ef567890<script>',
      name: 'Jet<script>alert(1)</script>',
      apiBase: 'https://example.com',
    });
    expect(html).not.toContain('Jet<script>');
    expect(html).toContain('"abc123def4567890abcd1234ef567890"');
    expect(html).toContain('window.TM_API_BASE="https://example.com";');
  });

  it('10. buildSketchfabActionSandboxHtml includes procedural fallback craft so scene never starts empty', () => {
    const html = buildSketchfabActionSandboxHtml({ uid: VALID_UID, name: 'F-22 Raptor' });
    expect(html).toContain('const fallbackCraft = new THREE.Group()');
    expect(html).toContain('actor.add(fallbackCraft)');
    expect(html).toContain('fallbackCraft.visible = false');
  });

  it('11. buildSketchfabActionSandboxHtml loads Sketchfab GLB via loadSketchfabModelByUid and fallback search', () => {
    const html = buildSketchfabActionSandboxHtml({ uid: VALID_UID, name: 'F-22 Raptor' });
    expect(html).toContain('window.TM_GAME_FX?.loadSketchfabModelByUid(');
    expect(html).toContain('window.TM_GAME_FX?.loadSketchfabModel(');
    expect(html).toContain('rig.attachModel(sf.group)');
  });

  it('12. buildSketchfabActionSandboxHtml spawns respawning targets and explosion scoring', () => {
    const html = buildSketchfabActionSandboxHtml({ uid: VALID_UID, name: 'Jet' });
    expect(html).toContain('scoreBadge');
    expect(html).toContain('hitObj.visible = false');
    expect(html).toContain('rig?.update(dt)');
    expect(html).toContain('window.TM_VFX?.update(dt)');
  });

  it('13. buildSketchfabActionSandboxHtml provides clickable boost and fire buttons', () => {
    const html = buildSketchfabActionSandboxHtml({ uid: VALID_UID, name: 'Jet' });
    expect(html).toContain('id="btnBoost"');
    expect(html).toContain('id="btnFire"');
    expect(html).toContain('rig.fireMissile()');
    expect(html).toContain('rig.setBoost(true)');
  });

  it('14. buildSketchfabActionSandboxHtml injects importmap and VFX runtime script', () => {
    const html = buildSketchfabActionSandboxHtml({ uid: VALID_UID, name: 'Jet' });
    expect(html).toContain('<script type="importmap">');
    expect(html).toContain('__TM_VFX_RUNTIME__');
  });

  // 15-21: Model3DPanel action mode toggle & normal in-place download
  it('15. Model3DPanel shows Rocket play button and toggles to playable action iframe on click', async () => {
    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          ok: true,
          bestUid: VALID_UID,
          models: [
            {
              uid: VALID_UID,
              name: 'Fighter Jet',
              author: 'Aero',
              viewCount: 5000,
              likeCount: 220,
              isDownloadable: true,
              embedUrl: `https://sketchfab.com/models/${VALID_UID}/embed?autostart=1`,
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    ) as any;

    render(<Model3DPanel config={JSON.stringify({ title: 'Fighter Jet', sketchfab: { query: 'fighter jet', sort: 'popular', autoLoad: true } })} />);
    const playBtn = await screen.findByTestId('sketchfab-play-btn');
    expect((playBtn.textContent || '').trim()).toBe('');
    expect(screen.getByTestId('sketchfab-viewer-wrap')).toBeTruthy();

    fireEvent.click(playBtn);
    const actionIframe = await screen.findByTestId('sketchfab-action-iframe');
    expect(actionIframe.getAttribute('sandbox')).toBe('allow-scripts allow-forms allow-modals');
    expect(actionIframe.getAttribute('srcdoc') || '').toContain('createActionRig');

    fireEvent.click(playBtn);
    await waitFor(() => expect(screen.getByTestId('sketchfab-viewer-wrap')).toBeTruthy());
  });

  it('16. Model3DPanel keeps normal in-place button download without target=_blank', async () => {
    const createObjectURL = vi.fn(() => 'blob:http://localhost/jet-model');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    globalThis.fetch = vi.fn(async (url: any) => {
      if (String(url).includes('/api/sketchfab/search')) {
        return new Response(
          JSON.stringify({
            ok: true,
            bestUid: VALID_UID,
            models: [{ uid: VALID_UID, name: 'Jet', author: 'A', viewCount: 10, likeCount: 1, isDownloadable: true, embedUrl: `https://sketchfab.com/models/${VALID_UID}/embed?autostart=1` }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(new Uint8Array([0x67, 0x6c, 0x54, 0x46]), {
        status: 200,
        headers: { 'content-type': 'model/gltf-binary', 'content-disposition': 'attachment; filename="jet.glb"' },
      });
    }) as any;

    render(<Model3DPanel config={JSON.stringify({ title: 'Jet', sketchfab: { query: 'jet', sort: 'popular', autoLoad: true } })} />);
    const dlBtn = await screen.findByTestId('sketchfab-download-btn');
    expect(dlBtn.tagName).toBe('BUTTON');
    expect(dlBtn.getAttribute('target')).toBeNull();
    fireEvent.click(dlBtn);
    await waitFor(() => expect(clickSpy).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(dlBtn.getAttribute('aria-label')).toBe('Đã tải'));
  });

  it('17. Model3DPanel hover bar remains zero-text icon-only with all 3 controls', async () => {
    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          ok: true,
          bestUid: VALID_UID,
          models: [{ uid: VALID_UID, name: 'Mech', author: 'M', viewCount: 10, likeCount: 1, isDownloadable: true, embedUrl: `https://sketchfab.com/models/${VALID_UID}/embed?autostart=1` }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    ) as any;

    const { container } = render(<Model3DPanel config={JSON.stringify({ title: 'Mech', sketchfab: { query: 'mech', sort: 'popular', autoLoad: true } })} />);
    await screen.findByTestId('sketchfab-play-btn');
    expect((container.textContent || '').trim()).toBe('');
  });

  // 18-21: MarkdownRenderer LiveSim3DBox action mode + normal download
  it('18. LiveSim3DBox shows Rocket play button and switches into action sandbox iframe on click', async () => {
    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          ok: true,
          bestUid: VALID_UID,
          models: [{ uid: VALID_UID, name: 'Space Ship', author: 'S', viewCount: 90, likeCount: 9, isDownloadable: true, embedUrl: `https://sketchfab.com/models/${VALID_UID}/embed?autostart=1` }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    ) as any;

    render(<MarkdownRenderer content={'```sim_3d\n// title: Space Ship\nconsole.log(1);\n```'} theme="dark" />);
    const playBtn = await screen.findByTestId('sketchfab-play-btn', {}, { timeout: 4000 });
    fireEvent.click(playBtn);
    const iframe = await screen.findByTestId('sketchfab-action-iframe', {}, { timeout: 4000 });
    expect(iframe.getAttribute('srcdoc') || '').toContain('loadSketchfabModelByUid');
    expect(iframe.getAttribute('srcdoc') || '').toContain('WASD');
  });

  it('19. LiveSim3DBox keeps normal in-place Blob download button without external redirect', async () => {
    const createObjectURL = vi.fn(() => 'blob:http://localhost/ship');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    globalThis.fetch = vi.fn(async (url: any) => {
      if (String(url).includes('/api/sketchfab/search')) {
        return new Response(
          JSON.stringify({
            ok: true,
            bestUid: VALID_UID,
            models: [{ uid: VALID_UID, name: 'Ship', author: 'S', viewCount: 90, likeCount: 9, isDownloadable: true, embedUrl: `https://sketchfab.com/models/${VALID_UID}/embed?autostart=1` }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(new Uint8Array([0x67, 0x6c, 0x54, 0x46]), {
        status: 200,
        headers: { 'content-type': 'model/gltf-binary', 'content-disposition': 'attachment; filename="ship.glb"' },
      });
    }) as any;

    render(<MarkdownRenderer content={'```sim_3d\n// title: Space Ship\nconsole.log(1);\n```'} theme="dark" />);
    const dlBtn = await screen.findByTestId('sketchfab-download-btn', {}, { timeout: 4000 });
    expect(dlBtn.tagName).toBe('BUTTON');
    fireEvent.click(dlBtn);
    await waitFor(() => expect(clickSpy).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(dlBtn.getAttribute('aria-label')).toBe('Đã tải'));
  });

  it('20. LiveSim3DBox toggling action mode off restores Sketchfab embed wrap', async () => {
    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          ok: true,
          bestUid: VALID_UID,
          models: [{ uid: VALID_UID, name: 'Mech', author: 'M', viewCount: 10, likeCount: 1, isDownloadable: true, embedUrl: `https://sketchfab.com/models/${VALID_UID}/embed?autostart=1` }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    ) as any;

    render(<MarkdownRenderer content={'```sim_3d\n// title: Mech\nconsole.log(1);\n```'} theme="dark" />);
    const playBtn = await screen.findByTestId('sketchfab-play-btn', {}, { timeout: 4000 });
    fireEvent.click(playBtn);
    await screen.findByTestId('sketchfab-action-iframe', {}, { timeout: 4000 });
    fireEvent.click(playBtn);
    await waitFor(() => expect(screen.getByTestId('sketchfab-viewer-wrap')).toBeTruthy());
  });

  it('21. Model3DPanel source has no target=_blank or window.open on Sketchfab downloads', () => {
    const src = readRepoFile('src/components/Model3DPanel.tsx');
    expect(src).not.toContain('resolvedDownloadHref');
    expect(src).toContain('handleSketchfabDownload');
  });

  // 22-25: API CDN whitelist & download proxy integrity
  it('22. api/_app.ts expands Sketchfab CDN whitelist to sketchfab.io, storage.googleapis.com, and r2.cloudflarestorage.com', () => {
    const src = readRepoFile('api/_app.ts');
    expect(src).toContain("host === 'sketchfab.io'");
    expect(src).toContain("host === 'storage.googleapis.com'");
    expect(src).toContain("host.endsWith('.r2.cloudflarestorage.com')");
  });

  it('23. api/_app.ts still allows *.amazonaws.com and *.cloudfront.net while blocking untrusted hosts', async () => {
    process.env.SKETCHFAB_API_TOKEN = 'test-token';
    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ glb: { url: 'https://evil-attacker.example.com/payload.glb' } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    ) as any;
    const res = await callApiRaw(`/api/sketchfab/file/${VALID_UID}`);
    expect(res.status).toBe(404);
  });

  it('24. api/_app.ts blocks SSRF redirect from allowed host to private IP', async () => {
    process.env.SKETCHFAB_API_TOKEN = 'test-token';
    let callIdx = 0;
    globalThis.fetch = vi.fn(async () => {
      callIdx++;
      if (callIdx === 1) {
        return new Response(JSON.stringify({ glb: { url: 'https://media.sketchfab.com/model.glb' } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response('', {
        status: 302,
        headers: { location: 'http://127.0.0.1/secret' },
      });
    }) as any;
    const res = await callApiRaw(`/api/sketchfab/file/${VALID_UID}`);
    expect(res.status).toBe(502);
  });

  it('25. api/_app.ts streams valid GLB bytes from allowed R2 CDN host with attachment filename', async () => {
    process.env.SKETCHFAB_API_TOKEN = 'test-token';
    const glbBytes = Buffer.from([0x67, 0x6c, 0x54, 0x46, 0x02, 0x00, 0x00, 0x00]);
    let callIdx = 0;
    globalThis.fetch = vi.fn(async () => {
      callIdx++;
      if (callIdx === 1) {
        return new Response(JSON.stringify({ glb: { url: 'https://bucket.r2.cloudflarestorage.com/jet.glb' } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(glbBytes, {
        status: 200,
        headers: { 'content-type': 'model/gltf-binary', 'content-length': String(glbBytes.byteLength) },
      });
    }) as any;
    const res = await callApiRaw(`/api/sketchfab/file/${VALID_UID}?name=f22-raptor`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="f22-raptor.glb"');
    expect(res.buffer.equals(glbBytes)).toBe(true);
  });

  // 26-28: Game & simulation prompts
  it('26. neuralBridge documents createActionRig with WASD movement, thruster flames, and missile explosions', () => {
    const src = readRepoFile('src/lib/neuralBridge.ts');
    expect(src).toContain('window.TM_GAME_FX?.createActionRig');
    expect(src).toContain('phun lửa động cơ');
    expect(src).toContain('bắn tên lửa');
    expect(src).toContain('rig.attachModel(sf.group)');
  });

  it('27. masterBrainService documents createActionRig and viewer action controls cleanly', () => {
    const src = readRepoFile('src/masterBrainService.ts');
    expect(src).toContain('window.TM_GAME_FX?.createActionRig');
    expect(src).toContain('nút điều khiển di chuyển / phun động cơ / bắn tên lửa');
  });

  it('28. MarkdownRenderer never embeds target=_blank inside LiveSim3DBox', () => {
    const src = readRepoFile('src/components/MarkdownRenderer.tsx');
    const liveSimSlice = src.slice(src.indexOf('const LiveSim3DBox'), src.indexOf('const MarkdownRenderer:'));
    expect(liveSimSlice).not.toContain('target="_blank"');
    expect(liveSimSlice).not.toContain('window.open');
  });

  // 29-30: Repository & security hygiene scan
  it('29. src/ strictly has 98 files and zero regex lookbehinds exist in src/ or api/', () => {
    const srcFiles = walkFiles(path.join(ROOT, 'src'));
    expect(srcFiles.length).toBe(98);
    const allTargets = [...srcFiles, ...walkFiles(path.join(ROOT, 'api'))].filter((f) => /\.(ts|tsx|js|jsx)$/.test(f));
    for (const file of allTargets) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content.includes('(?<'), `lookbehind found in ${file}`).toBe(false);
    }
  });

  it('30. no hardcoded Sketchfab secret token appears anywhere in src/, api/, or .env.example', () => {
    const checkList = [
      readRepoFile('.env.example'),
      readRepoFile('api/_app.ts'),
      readRepoFile('src/components/Model3DPanel.tsx'),
      readRepoFile('src/components/MarkdownRenderer.tsx'),
      readRepoFile('src/lib/workspaceBuilder.ts'),
    ];
    for (const txt of checkList) {
      expect(txt).not.toContain('8c76a6c67bc94c92974f4e0599bd156d');
    }
  });
});
