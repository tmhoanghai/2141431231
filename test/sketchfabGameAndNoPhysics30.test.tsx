// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import handler from '../api/index';
import { Model3DPanel } from '../src/components/Model3DPanel';
import MarkdownRenderer, { buildLiveSimHtmlDoc } from '../src/components/MarkdownRenderer';
import { inject3DVfxRuntimeIntoHtml, buildUniversal3DVfxRuntimeTag } from '../src/lib/workspaceBuilder';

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

describe('Sketchfab game integration, no 3D physics HUD, in-place download, and code fallback (30 tests)', () => {
  const origToken = process.env.SKETCHFAB_API_TOKEN;

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    globalThis.fetch = realFetch;
    if (origToken === undefined) delete process.env.SKETCHFAB_API_TOKEN;
    else process.env.SKETCHFAB_API_TOKEN = origToken;
  });

  // 1-4: Removal of 3D physics experiment HUD from Model3DPanel
  it('01. Model3DPanel source no longer renders Physics · Cannon.js HUD', () => {
    const src = readRepoFile('src/components/Model3DPanel.tsx');
    expect(src).not.toContain('Physics · Cannon.js');
    expect(src).not.toContain('Sức nổ');
    expect(src).not.toContain('Kích nổ');
  });

  it('02. Model3DPanel no longer exposes setShowPhysicsInspector state setter', () => {
    const src = readRepoFile('src/components/Model3DPanel.tsx');
    expect(src).not.toContain('setShowPhysicsInspector');
  });

  it('03. Model3DPanel rendered for a Sketchfab model contains zero physics HUD labels', async () => {
    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          ok: true,
          bestUid: VALID_UID,
          models: [
            {
              uid: VALID_UID,
              name: 'Sports Car',
              author: 'Creator',
              viewCount: 1200,
              likeCount: 55,
              isDownloadable: true,
              embedUrl: `https://sketchfab.com/models/${VALID_UID}/embed?autostart=1`,
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    ) as any;

    const cfg = JSON.stringify({
      title: 'Sports Car',
      sketchfab: { query: 'sports car', sort: 'popular', autoLoad: true },
    });
    const { container } = render(<Model3DPanel config={cfg} theme="dark" />);
    await waitFor(() => expect(screen.getByTestId('sketchfab-viewer-wrap')).toBeTruthy());
    expect(container.textContent || '').not.toMatch(/Physics|Cannon\.js|Đẩy lực|Kích nổ|Sức nổ/i);
  });

  it('04. Model3DPanel falls back to local mountRef without physics HUD when Sketchfab returns empty', async () => {
    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true, bestUid: null, models: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    ) as any;

    const cfg = JSON.stringify({
      title: 'Rare Custom Object',
      sketchfab: { query: 'rare custom object', sort: 'popular', autoLoad: true },
    });
    const { container } = render(<Model3DPanel config={cfg} theme="dark" />);
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    expect(container.textContent || '').not.toMatch(/Physics · Cannon\.js|Đẩy lực|Kích nổ/i);
  });

  // 5-6: masterBrainService physics fallback guard
  it('05. masterBrainService excludes sketchfab blocks from physics fallback check', () => {
    const src = readRepoFile('src/masterBrainService.ts');
    expect(src).toMatch(/!\/```\(\?:sketchfab\|sim_3d\|/);
    expect(src).toContain('!effectiveVisualIntent?.preferModel3D');
  });

  it('06. masterBrainService skips physics fallback when wantsSketchfab is true', () => {
    const src = readRepoFile('src/masterBrainService.ts');
    const guardMatch = src.match(/Guarantee interactive built-in simulation[\s\S]{0,450}/);
    expect(guardMatch).toBeTruthy();
    expect(guardMatch![0]).toContain('!wantsSketchfab');
  });

  // 7-10: In-place download (zero external redirect) + icon-only Check feedback
  it('07. Model3DPanel handleSketchfabDownload uses blob URL download with no target=_blank or window.open', () => {
    const src = readRepoFile('src/components/Model3DPanel.tsx');
    const fnMatch = src.match(/const handleSketchfabDownload = useCallback[\s\S]{0,1600}/);
    expect(fnMatch).toBeTruthy();
    expect(fnMatch![0]).toContain('/api/sketchfab/file/');
    expect(fnMatch![0]).toContain('URL.createObjectURL(blob)');
    expect(fnMatch![0]).toContain('a.download = filename');
    expect(fnMatch![0]).not.toContain('_blank');
    expect(fnMatch![0]).not.toContain('window.open');
  });

  it('08. MarkdownRenderer handleDownloadSf uses blob URL download with no target=_blank or window.open', () => {
    const src = readRepoFile('src/components/MarkdownRenderer.tsx');
    const fnMatch = src.match(/const handleDownloadSf = React\.useCallback[\s\S]{0,1600}/);
    expect(fnMatch).toBeTruthy();
    expect(fnMatch![0]).toContain('/api/sketchfab/file/');
    expect(fnMatch![0]).toContain('URL.createObjectURL(blob)');
    expect(fnMatch![0]).toContain('a.download = filename');
    expect(fnMatch![0]).not.toContain('_blank');
    expect(fnMatch![0]).not.toContain('window.open');
  });

  it('09. Model3DPanel download button flashes icon-only Check state on success', async () => {
    const createObjectURL = vi.fn(() => 'blob:http://localhost/test-model');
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
            models: [
              {
                uid: VALID_UID,
                name: 'Katana Blade',
                author: 'Smith',
                viewCount: 500,
                likeCount: 40,
                isDownloadable: true,
                embedUrl: `https://sketchfab.com/models/${VALID_UID}/embed?autostart=1`,
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(new Uint8Array([0x67, 0x6c, 0x54, 0x46]), {
        status: 200,
        headers: {
          'content-type': 'model/gltf-binary',
          'content-disposition': 'attachment; filename="katana-blade.glb"',
        },
      });
    }) as any;

    const cfg = JSON.stringify({
      title: 'Katana Blade',
      sketchfab: { query: 'katana', sort: 'popular', autoLoad: true },
    });
    render(<Model3DPanel config={cfg} theme="dark" />);
    const btn = await screen.findByTestId('sketchfab-download-btn');
    fireEvent.click(btn);
    await waitFor(() => expect(clickSpy).toHaveBeenCalledTimes(1));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(btn.getAttribute('aria-label')).toBe('Đã tải'));
  });

  it('10. LiveSim3DBox download button flashes icon-only Check state and never navigates away', async () => {
    const createObjectURL = vi.fn(() => 'blob:http://localhost/test-sim-model');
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
            models: [
              {
                uid: VALID_UID,
                name: 'Fighter Jet',
                author: 'Aero',
                viewCount: 900,
                likeCount: 80,
                isDownloadable: true,
                embedUrl: `https://sketchfab.com/models/${VALID_UID}/embed?autostart=1`,
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(new Uint8Array([0x67, 0x6c, 0x54, 0x46]), {
        status: 200,
        headers: {
          'content-type': 'model/gltf-binary',
          'content-disposition': 'attachment; filename="fighter-jet.glb"',
        },
      });
    }) as any;

    const md = '```sim_3d\n// title: Fighter Jet\nimport * as THREE from "three";\nconsole.log(THREE);\n```';
    render(<MarkdownRenderer content={md} theme="dark" />);
    const btn = await screen.findByTestId('sketchfab-download-btn');
    fireEvent.click(btn);
    await waitFor(() => expect(clickSpy).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(btn.getAttribute('aria-label')).toBe('Đã tải'));
  });

  // 11-14: CORS headers on Sketchfab proxy endpoints
  it('11. GET /api/sketchfab/search sets read-only wildcard CORS without credentials', async () => {
    const res = await callApiRaw('/api/sketchfab/search');
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('access-control-allow-methods')).toContain('GET');
    expect(res.headers.get('access-control-allow-credentials')).toBeNull();
  });

  it('12. GET /api/sketchfab/file/:uid sets wildcard CORS and exposes Content-Disposition', async () => {
    const res = await callApiRaw('/api/sketchfab/file/bad-uid');
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('access-control-expose-headers')).toContain('Content-Disposition');
    expect(res.headers.get('access-control-expose-headers')).toContain('Content-Length');
    expect(res.headers.get('access-control-allow-credentials')).toBeNull();
  });

  it('13. GET /api/sketchfab/file/:uid returns CORS-readable 400 when token missing', async () => {
    delete process.env.SKETCHFAB_API_TOKEN;
    const res = await callApiRaw(`/api/sketchfab/file/${VALID_UID}`);
    expect(res.status).toBe(400);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.json?.tokenRequired).toBe(true);
  });

  it('14. api/_app.ts streams GLB with X-Content-Type-Options nosniff and no-store cache', () => {
    const src = readRepoFile('api/_app.ts');
    expect(src).toContain("res.setHeader('X-Content-Type-Options', 'nosniff');");
    expect(src).toContain("res.setHeader('Cache-Control', 'no-store');");
  });

  // 15-20: inject3DVfxRuntimeIntoHtml & window.TM_API_BASE safety
  it('15. inject3DVfxRuntimeIntoHtml injects window.TM_API_BASE for valid https origin', () => {
    const html = '<!DOCTYPE html><html><head><script type="importmap">{}</script></head><body><script type="module">import * as THREE from "three";</script></body></html>';
    const out = inject3DVfxRuntimeIntoHtml(html, '', 'https://example.com');
    expect(out).toContain('window.TM_API_BASE="https://example.com";');
    expect(out).toContain('__TM_VFX_RUNTIME__');
  });

  it('16. inject3DVfxRuntimeIntoHtml strips trailing slashes from apiBase', () => {
    const html = '<!DOCTYPE html><html><head></head><body><script type="module">import * as THREE from "three";</script></body></html>';
    const out = inject3DVfxRuntimeIntoHtml(html, '', 'https://example.com///');
    expect(out).toContain('window.TM_API_BASE="https://example.com";');
  });

  it('17. inject3DVfxRuntimeIntoHtml rejects javascript: and XSS payload origins', () => {
    const html = '<!DOCTYPE html><html><head></head><body><script type="module">import * as THREE from "three";</script></body></html>';
    const out1 = inject3DVfxRuntimeIntoHtml(html, '', 'javascript:alert(1)');
    const out2 = inject3DVfxRuntimeIntoHtml(html, '', 'https://evil.com"</script><script>alert(1)');
    expect(out1).not.toContain('window.TM_API_BASE=');
    expect(out2).not.toContain('window.TM_API_BASE=');
  });

  it('18. inject3DVfxRuntimeIntoHtml skips non-3D HTML documents', () => {
    const html = '<!DOCTYPE html><html><head></head><body><h1>Hello</h1></body></html>';
    const out = inject3DVfxRuntimeIntoHtml(html, '', 'https://example.com');
    expect(out).toBe(html);
  });

  it('19. inject3DVfxRuntimeIntoHtml is idempotent and does not duplicate runtime', () => {
    const html = '<!DOCTYPE html><html><head></head><body><script type="module">import * as THREE from "three";</script></body></html>';
    const once = inject3DVfxRuntimeIntoHtml(html, '', 'https://example.com');
    const twice = inject3DVfxRuntimeIntoHtml(once, '', 'https://example.com');
    expect(twice).toBe(once);
  });

  it('20. buildLiveSimHtmlDoc includes TM_API_BASE when running in http(s) window origin', () => {
    const code = '// title: Sports Car\nimport * as THREE from "three";\nconst s = new THREE.Scene();';
    const { html } = buildLiveSimHtmlDoc(code);
    expect(html).toContain('__TM_VFX_RUNTIME__');
    expect(html).toContain('window.TM_API_BASE=');
  });

  // 21-25: window.TM_GAME_FX.loadSketchfabModel runtime contract
  it('21. buildUniversal3DVfxRuntimeTag exports loadSketchfabModel on window.TM_GAME_FX', () => {
    const tag = buildUniversal3DVfxRuntimeTag();
    expect(tag).toContain('async function loadSketchfabModel(');
    expect(tag).toContain('loadSketchfabModel,');
    expect(tag).toContain('window.TM_GAME_FX = {');
  });

  it('22. loadSketchfabModel searches with downloadable=true and strictDownloadable=true', () => {
    const tag = buildUniversal3DVfxRuntimeTag();
    expect(tag).toContain('downloadable=true&strictDownloadable=true');
    expect(tag).toContain('/api/sketchfab/file/');
  });

  it('23. loadSketchfabModel validates Sketchfab UID format before fetching binary', () => {
    const tag = buildUniversal3DVfxRuntimeTag();
    expect(tag).toContain('/^[a-f0-9]{16,64}$/i.test(String(chosen.uid))');
  });

  it('24. loadSketchfabModel uses GLTFLoader.parseAsync, normalizes scale to targetSize, grounds Y, and sets shadows', () => {
    const tag = buildUniversal3DVfxRuntimeTag();
    expect(tag).toContain("import('three/addons/loaders/GLTFLoader.js')");
    expect(tag).toContain('loader.parseAsync(arrayBuf');
    expect(tag).toContain('root.scale.setScalar(scale)');
    expect(tag).toContain('scaledBox.min.y - groundY');
    expect(tag).toContain('obj.castShadow = castShadow');
    expect(tag).toContain('obj.receiveShadow = receiveShadow');
  });

  it('25. loadSketchfabModel supports AnimationMixer and returns null on any error for safe code fallback', () => {
    const tag = buildUniversal3DVfxRuntimeTag();
    expect(tag).toContain('new THREE.AnimationMixer(root)');
    expect(tag).toContain('} catch {\n        return null;\n      }');
  });

  // 26-28: Automatic code fallback + prompt guidance
  it('26. LiveSim3DBox falls back to code-based Three.js iframe when Sketchfab finds no model', async () => {
    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true, bestUid: null, models: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    ) as any;

    const md = '```sim_3d\n// title: Fictional Mech\nimport * as THREE from "three";\nconsole.log(THREE);\n```';
    render(<MarkdownRenderer content={md} theme="dark" />);
    const iframe = await screen.findByTestId('live-sim-local-iframe');
    expect(iframe).toBeTruthy();
    expect(iframe.getAttribute('srcdoc') || '').toContain('loadSketchfabModel');
  });

  it('27. neuralBridge instructs 3D web games to create code fallback mesh and load Sketchfab non-blockingly', () => {
    const src = readRepoFile('src/lib/neuralBridge.ts');
    expect(src).toContain('window.TM_GAME_FX?.loadSketchfabModel');
    expect(src).toContain('mesh mô phỏng bằng code Three.js');
    expect(src).toContain('fallbackMesh.visible = false');
  });

  it('28. 3D/4D geometry and physics phenomena stay on local code simulation without calling Sketchfab', async () => {
    const src = readRepoFile('src/masterBrainService.ts');
    expect(src).toContain('nếu không tìm thấy sẽ tự động chạy bản mô phỏng 3D bằng code Three.js');
    expect(src).toContain('window.TM_GAME_FX?.loadSketchfabModel');
    expect(src).toContain('Hình học 3D/4D/5D');

    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as any;

    const geomMd = '```sim_3d\n// title: Hình lập phương 3D\nimport * as THREE from "three";\nconsole.log(THREE);\n```';
    const physMd = '```sim_3d\n// title: Con lắc đơn\nimport * as THREE from "three";\nconsole.log(THREE);\n```';
    const r1 = render(<MarkdownRenderer content={geomMd} theme="dark" />);
    expect(await screen.findByTestId('live-sim-local-iframe')).toBeTruthy();
    r1.unmount();

    render(<MarkdownRenderer content={physMd} theme="dark" />);
    expect(await screen.findByTestId('live-sim-local-iframe')).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  // 29-30: Repo hygiene & security scan
  it('29. src/ file count stays strictly at 98 and zero lookbehind regexes exist in src/ or api/', () => {
    const srcFiles = walkFiles(path.join(ROOT, 'src'));
    expect(srcFiles.length).toBe(98);

    const targets = [...srcFiles, ...walkFiles(path.join(ROOT, 'api'))].filter((f) => /\.(ts|tsx|js|jsx)$/.test(f));
    for (const file of targets) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content.includes('(?<'), `lookbehind found in ${file}`).toBe(false);
    }
  });

  it('30. .env.example leaves SKETCHFAB_API_TOKEN blank with no hardcoded secret token', () => {
    const envEx = readRepoFile('.env.example');
    expect(envEx).toMatch(/^SKETCHFAB_API_TOKEN=\s*$/m);
    expect(envEx).not.toContain('8c76a6c67bc94c92974f4e0599bd156d');
    const appSrc = readRepoFile('api/_app.ts');
    expect(appSrc).not.toContain('8c76a6c67bc94c92974f4e0599bd156d');
  });
});
