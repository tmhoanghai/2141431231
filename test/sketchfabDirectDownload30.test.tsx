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

const SHRINE_SEARCH_RESPONSE = {
  ok: true,
  query: 'Malevolent Shrine',
  originalQuery: 'Malevolent Shrine',
  translatedQuery: 'Malevolent Shrine',
  wasTranslated: false,
  tokenConfigured: true,
  bestUid: VALID_UID,
  models: [
    {
      uid: VALID_UID,
      name: 'Malevolent Shrine | Jujutsu Kaisen',
      author: 'NexusB',
      viewCount: 80400,
      likeCount: 367,
      thumbnailUrl: 'https://media.sketchfab.com/models/shrine.jpg',
      viewerUrl: `https://sketchfab.com/models/${VALID_UID}`,
      embedUrl: `https://sketchfab.com/models/${VALID_UID}/embed?autostart=1&ui_infos=0&ui_controls=0&ui_settings=0&ui_inspector=0&ui_ar=0&ui_vr=0&ui_help=0&ui_hint=0&ui_watermark=0&ui_watermark_link=0&ui_annotations=0&ui_stop=0`,
      isDownloadable: true,
    },
  ],
};

describe('Direct In-Place Sketchfab Download Proxy + Blob Save (30 tests)', () => {
  const originalToken = process.env.SKETCHFAB_API_TOKEN;

  afterEach(() => {
    cleanup();
    globalThis.fetch = realFetch;
    if (originalToken === undefined) delete process.env.SKETCHFAB_API_TOKEN;
    else process.env.SKETCHFAB_API_TOKEN = originalToken;
    vi.restoreAllMocks();
  });

  // 01-16: Server endpoint /api/sketchfab/file/:uid
  it('01: rejects invalid Sketchfab UID with 400', async () => {
    process.env.SKETCHFAB_API_TOKEN = 'test-placeholder-token';
    const res = await callApiRaw('/api/sketchfab/file/not-a-valid-uid');
    expect(res.status).toBe(400);
    expect(res.json?.ok).toBe(false);
  });

  it('02: rejects download when SKETCHFAB_API_TOKEN is missing', async () => {
    delete process.env.SKETCHFAB_API_TOKEN;
    const res = await callApiRaw(`/api/sketchfab/file/${VALID_UID}`);
    expect(res.status).toBe(400);
    expect(res.json?.tokenRequired).toBe(true);
  });

  it('03: maps upstream 401/403 token error to 401', async () => {
    process.env.SKETCHFAB_API_TOKEN = 'test-placeholder-token';
    globalThis.fetch = vi.fn(async (input: any) => {
      if (String(input).includes('/v3/models/')) {
        return new Response('forbidden', { status: 403 });
      }
      return realFetch(input);
    }) as any;
    const res = await callApiRaw(`/api/sketchfab/file/${VALID_UID}`);
    expect(res.status).toBe(401);
  });

  it('04: maps non-downloadable upstream 404 to 404', async () => {
    process.env.SKETCHFAB_API_TOKEN = 'test-placeholder-token';
    globalThis.fetch = vi.fn(async (input: any) => {
      if (String(input).includes('/v3/models/')) {
        return new Response('not found', { status: 404 });
      }
      return realFetch(input);
    }) as any;
    const res = await callApiRaw(`/api/sketchfab/file/${VALID_UID}`);
    expect(res.status).toBe(404);
  });

  it('05: returns 404 when metadata has no glb/gltf/usdz urls', async () => {
    process.env.SKETCHFAB_API_TOKEN = 'test-placeholder-token';
    globalThis.fetch = vi.fn(async (input: any) => {
      if (String(input).includes('/v3/models/')) {
        return new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return realFetch(input);
    }) as any;
    const res = await callApiRaw(`/api/sketchfab/file/${VALID_UID}`);
    expect(res.status).toBe(404);
  });

  it('06: SSRF guard blocks untrusted external asset host', async () => {
    process.env.SKETCHFAB_API_TOKEN = 'test-placeholder-token';
    globalThis.fetch = vi.fn(async (input: any) => {
      if (String(input).includes('/v3/models/')) {
        return new Response(JSON.stringify({ glb: { url: 'https://evil.example.com/model.glb' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return realFetch(input);
    }) as any;
    const res = await callApiRaw(`/api/sketchfab/file/${VALID_UID}`);
    expect(res.status).toBe(404);
  });

  it('07: SSRF guard blocks loopback IP asset url', async () => {
    process.env.SKETCHFAB_API_TOKEN = 'test-placeholder-token';
    globalThis.fetch = vi.fn(async (input: any) => {
      if (String(input).includes('/v3/models/')) {
        return new Response(JSON.stringify({ glb: { url: 'https://127.0.0.1/secret' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return realFetch(input);
    }) as any;
    const res = await callApiRaw(`/api/sketchfab/file/${VALID_UID}`);
    expect(res.status).toBe(404);
  });

  it('08: SSRF guard blocks redirect to untrusted host', async () => {
    process.env.SKETCHFAB_API_TOKEN = 'test-placeholder-token';
    globalThis.fetch = vi.fn(async (input: any) => {
      const url = String(input);
      if (url.includes('/v3/models/')) {
        return new Response(
          JSON.stringify({ glb: { url: 'https://sketchfab-prod-media.s3.amazonaws.com/model.glb' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('amazonaws.com')) {
        return new Response(null, { status: 302, headers: { Location: 'https://169.254.169.254/latest/meta-data/' } });
      }
      return realFetch(input);
    }) as any;
    const res = await callApiRaw(`/api/sketchfab/file/${VALID_UID}`);
    expect(res.status).toBe(502);
  });

  it('09: streams valid GLB bytes with attachment Content-Disposition and nosniff', async () => {
    process.env.SKETCHFAB_API_TOKEN = 'test-placeholder-token';
    const glbBytes = Buffer.from('glTF\x02\x00\x00\x00TEST');
    globalThis.fetch = vi.fn(async (input: any) => {
      const url = String(input);
      if (url.includes('/v3/models/')) {
        return new Response(
          JSON.stringify({ glb: { url: 'https://sketchfab-prod-media.s3.amazonaws.com/shrine.glb' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('amazonaws.com')) {
        return new Response(glbBytes, {
          status: 200,
          headers: { 'Content-Type': 'model/gltf-binary', 'Content-Length': String(glbBytes.length) },
        });
      }
      return realFetch(input);
    }) as any;

    const res = await callApiRaw(`/api/sketchfab/file/${VALID_UID}?name=Malevolent%20Shrine`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="malevolent-shrine.glb"');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.buffer.equals(glbBytes)).toBe(true);
  });

  it('10: follows safe redirect onto allowed CloudFront CDN host', async () => {
    process.env.SKETCHFAB_API_TOKEN = 'test-placeholder-token';
    const payload = Buffer.from('GLB_OK');
    globalThis.fetch = vi.fn(async (input: any) => {
      const url = String(input);
      if (url.includes('/v3/models/')) {
        return new Response(JSON.stringify({ glb: { url: 'https://media.sketchfab.com/redirect.glb' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('media.sketchfab.com')) {
        return new Response(null, { status: 302, headers: { Location: 'https://d123.cloudfront.net/final.glb' } });
      }
      if (url.includes('cloudfront.net')) {
        return new Response(payload, { status: 200, headers: { 'Content-Type': 'model/gltf-binary' } });
      }
      return realFetch(input);
    }) as any;
    const res = await callApiRaw(`/api/sketchfab/file/${VALID_UID}?name=shrine`);
    expect(res.status).toBe(200);
    expect(res.buffer.equals(payload)).toBe(true);
  });

  it('11: sanitizes path traversal and quotes from ?name= filename', async () => {
    process.env.SKETCHFAB_API_TOKEN = 'test-placeholder-token';
    globalThis.fetch = vi.fn(async (input: any) => {
      const url = String(input);
      if (url.includes('/v3/models/')) {
        return new Response(JSON.stringify({ glb: { url: 'https://media.sketchfab.com/m.glb' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('media.sketchfab.com')) {
        return new Response(Buffer.from('OK'), { status: 200 });
      }
      return realFetch(input);
    }) as any;
    const res = await callApiRaw(`/api/sketchfab/file/${VALID_UID}?name=${encodeURIComponent('../../evil"name.glb')}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="evil-name-glb.glb"');
  });

  it('12: falls back to gltf zip when glb url is absent', async () => {
    process.env.SKETCHFAB_API_TOKEN = 'test-placeholder-token';
    globalThis.fetch = vi.fn(async (input: any) => {
      const url = String(input);
      if (url.includes('/v3/models/')) {
        return new Response(JSON.stringify({ gltf: { url: 'https://media.sketchfab.com/model.zip' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('media.sketchfab.com')) {
        return new Response(Buffer.from('PKZIP'), { status: 200, headers: { 'Content-Type': 'application/zip' } });
      }
      return realFetch(input);
    }) as any;
    const res = await callApiRaw(`/api/sketchfab/file/${VALID_UID}?name=car`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="car.zip"');
  });

  it('13: falls back to usdz when both glb and gltf are absent', async () => {
    process.env.SKETCHFAB_API_TOKEN = 'test-placeholder-token';
    globalThis.fetch = vi.fn(async (input: any) => {
      const url = String(input);
      if (url.includes('/v3/models/')) {
        return new Response(JSON.stringify({ usdz: { url: 'https://media.sketchfab.com/model.usdz' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('media.sketchfab.com')) {
        return new Response(Buffer.from('USDZ'), { status: 200 });
      }
      return realFetch(input);
    }) as any;
    const res = await callApiRaw(`/api/sketchfab/file/${VALID_UID}?name=chair`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="chair.usdz"');
  });

  it('14: forwards Content-Length header when valid', async () => {
    process.env.SKETCHFAB_API_TOKEN = 'test-placeholder-token';
    const data = Buffer.alloc(64, 7);
    globalThis.fetch = vi.fn(async (input: any) => {
      const url = String(input);
      if (url.includes('/v3/models/')) {
        return new Response(JSON.stringify({ glb: { url: 'https://media.sketchfab.com/m.glb' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('media.sketchfab.com')) {
        return new Response(data, { status: 200, headers: { 'Content-Length': '64' } });
      }
      return realFetch(input);
    }) as any;
    const res = await callApiRaw(`/api/sketchfab/file/${VALID_UID}?name=box`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-length')).toBe('64');
  });

  it('15: rejects oversized Content-Length above 250MB with 413', async () => {
    process.env.SKETCHFAB_API_TOKEN = 'test-placeholder-token';
    globalThis.fetch = vi.fn(async (input: any) => {
      const url = String(input);
      if (url.includes('/v3/models/')) {
        return new Response(JSON.stringify({ glb: { url: 'https://media.sketchfab.com/huge.glb' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('media.sketchfab.com')) {
        return new Response(Buffer.from('x'), {
          status: 200,
          headers: { 'Content-Length': String(300 * 1024 * 1024) },
        });
      }
      return realFetch(input);
    }) as any;
    const res = await callApiRaw(`/api/sketchfab/file/${VALID_UID}`);
    expect(res.status).toBe(413);
  });

  it('16: returns 502 cleanly when upstream asset fetch fails', async () => {
    process.env.SKETCHFAB_API_TOKEN = 'test-placeholder-token';
    globalThis.fetch = vi.fn(async (input: any) => {
      const url = String(input);
      if (url.includes('/v3/models/')) {
        return new Response(JSON.stringify({ glb: { url: 'https://media.sketchfab.com/broken.glb' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('media.sketchfab.com')) {
        return new Response('err', { status: 500 });
      }
      return realFetch(input);
    }) as any;
    const res = await callApiRaw(`/api/sketchfab/file/${VALID_UID}`);
    expect(res.status).toBe(502);
  });

  // 17-25: Model3DPanel & LiveSim3DBox in-place blob download
  function mockBlobDownloadEnv() {
    const createObjectURL = vi.fn(() => 'blob:http://localhost/fake-model-blob');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true, writable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true, writable: true });

    let clickedAnchor: { href: string; download: string; target: string } | null = null;
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clickedAnchor = { href: this.href, download: this.download, target: this.target };
    });
    return { createObjectURL, revokeObjectURL, clickSpy, getClicked: () => clickedAnchor };
  }

  it('17: Model3DPanel download button calls same-origin /api/sketchfab/file/:uid', async () => {
    const dl = mockBlobDownloadEnv();
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({ ok: true, json: async () => SHRINE_SEARCH_RESPONSE } as Response)
      .mockResolvedValueOnce(
        new Response(Buffer.from('GLB'), {
          status: 200,
          headers: { 'Content-Disposition': 'attachment; filename="malevolent-shrine.glb"' },
        })
      );

    render(<Model3DPanel config='{"title":"Malevolent Shrine","parts":[]}' />);
    await waitFor(() => expect(screen.getByTestId('sketchfab-download-btn')).toBeTruthy());
    fireEvent.click(screen.getByTestId('sketchfab-download-btn'));

    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(2));
    expect(String(fetchSpy.mock.calls[1][0])).toContain(`/api/sketchfab/file/${VALID_UID}?name=`);
    await waitFor(() => expect(dl.createObjectURL).toHaveBeenCalledTimes(1));
  });

  it('18: Model3DPanel triggers same-origin blob download with NO target=_blank', async () => {
    const dl = mockBlobDownloadEnv();
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({ ok: true, json: async () => SHRINE_SEARCH_RESPONSE } as Response)
      .mockResolvedValueOnce(
        new Response(Buffer.from('GLB'), {
          status: 200,
          headers: { 'Content-Disposition': 'attachment; filename="shrine.glb"' },
        })
      );

    render(<Model3DPanel config='{"title":"Malevolent Shrine","parts":[]}' />);
    await waitFor(() => expect(screen.getByTestId('sketchfab-download-btn')).toBeTruthy());
    fireEvent.click(screen.getByTestId('sketchfab-download-btn'));

    await waitFor(() => expect(dl.getClicked()).not.toBeNull());
    expect(dl.getClicked()?.href).toBe('blob:http://localhost/fake-model-blob');
    expect(dl.getClicked()?.download).toBe('shrine.glb');
    expect(dl.getClicked()?.target).toBe('');
  });

  it('19: Model3DPanel sets error tooltip without rendering text banner on download error', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({ ok: true, json: async () => SHRINE_SEARCH_RESPONSE } as Response)
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: false, error: 'Model không hỗ trợ tải' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        })
      );

    const { container } = render(<Model3DPanel config='{"title":"Malevolent Shrine","parts":[]}' />);
    await waitFor(() => expect(screen.getByTestId('sketchfab-download-btn')).toBeTruthy());
    fireEvent.click(screen.getByTestId('sketchfab-download-btn'));

    await waitFor(() =>
      expect(screen.getByTestId('sketchfab-download-btn').getAttribute('title')).toContain('Model không hỗ trợ tải')
    );
    expect((container.textContent || '').trim()).toBe('');
  });

  it('20: LiveSim3DBox download button calls same-origin /api/sketchfab/file/:uid', async () => {
    const dl = mockBlobDownloadEnv();
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({ ok: true, json: async () => SHRINE_SEARCH_RESPONSE } as Response)
      .mockResolvedValueOnce(
        new Response(Buffer.from('GLB'), {
          status: 200,
          headers: { 'Content-Disposition': 'attachment; filename="shrine-sim.glb"' },
        })
      );

    render(<MarkdownRenderer content={'```sim_3d\n// title: Malevolent Shrine\nconsole.log(1);\n```'} theme="dark" />);
    await waitFor(() => expect(screen.getByTestId('sketchfab-download-btn')).toBeTruthy());
    fireEvent.click(screen.getByTestId('sketchfab-download-btn'));

    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(2));
    expect(String(fetchSpy.mock.calls[1][0])).toContain(`/api/sketchfab/file/${VALID_UID}?name=`);
    await waitFor(() => expect(dl.getClicked()?.download).toBe('shrine-sim.glb'));
    expect(dl.getClicked()?.target).toBe('');
  });

  it('21: LiveSim3DBox falls back to slug.glb if Content-Disposition header is missing', async () => {
    const dl = mockBlobDownloadEnv();
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({ ok: true, json: async () => SHRINE_SEARCH_RESPONSE } as Response)
      .mockResolvedValueOnce(new Response(Buffer.from('GLB'), { status: 200 }));

    render(<MarkdownRenderer content={'```sim_3d\n// title: Malevolent Shrine\nconsole.log(1);\n```'} theme="dark" />);
    await waitFor(() => expect(screen.getByTestId('sketchfab-download-btn')).toBeTruthy());
    fireEvent.click(screen.getByTestId('sketchfab-download-btn'));

    await waitFor(() => expect(dl.getClicked()?.download).toBe('malevolent-shrine-jujutsu-kaisen.glb'));
  });

  it('22: LiveSim3DBox shows error tooltip and zero visible text when download fails', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({ ok: true, json: async () => SHRINE_SEARCH_RESPONSE } as Response)
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: false, error: 'Thiếu token' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        })
      );

    const { container } = render(
      <MarkdownRenderer content={'```sim_3d\n// title: Malevolent Shrine\nconsole.log(1);\n```'} theme="dark" />
    );
    await waitFor(() => expect(screen.getByTestId('sketchfab-download-btn')).toBeTruthy());
    fireEvent.click(screen.getByTestId('sketchfab-download-btn'));

    await waitFor(() =>
      expect(screen.getByTestId('sketchfab-download-btn').getAttribute('title')).toContain('Thiếu token')
    );
    expect((container.textContent || '').trim()).toBe('');
  });

  it('23: Model3DPanel download button flashes rose border on error', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({ ok: true, json: async () => SHRINE_SEARCH_RESPONSE } as Response)
      .mockRejectedValueOnce(new Error('Network fail'));

    render(<Model3DPanel config='{"title":"Malevolent Shrine","parts":[]}' />);
    await waitFor(() => expect(screen.getByTestId('sketchfab-download-btn')).toBeTruthy());
    fireEvent.click(screen.getByTestId('sketchfab-download-btn'));

    await waitFor(() =>
      expect(screen.getByTestId('sketchfab-download-btn').className).toContain('border-rose-500/70')
    );
  });

  it('24: LiveSim3DBox download button flashes rose border on error', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({ ok: true, json: async () => SHRINE_SEARCH_RESPONSE } as Response)
      .mockRejectedValueOnce(new Error('Network fail'));

    render(<MarkdownRenderer content={'```sim_3d\n// title: Malevolent Shrine\nconsole.log(1);\n```'} theme="dark" />);
    await waitFor(() => expect(screen.getByTestId('sketchfab-download-btn')).toBeTruthy());
    fireEvent.click(screen.getByTestId('sketchfab-download-btn'));

    await waitFor(() =>
      expect(screen.getByTestId('sketchfab-download-btn').className).toContain('border-rose-500/70')
    );
  });

  it('25: neither Model3DPanel nor LiveSim3DBox uses target=_blank for Sketchfab download', () => {
    expect(readRepoFile('src/components/Model3DPanel.tsx')).not.toContain("a.target = '_blank';");
    expect(readRepoFile('src/components/MarkdownRenderer.tsx')).not.toContain("a.target = '_blank';");
  });

  // 26-30: Security & repository scan
  it('26: api/_app.ts enforces allowed CDN host whitelist and manual redirect validation', () => {
    const src = readRepoFile('api/_app.ts');
    expect(src).toContain('isSafeSketchfabAssetUrl');
    expect(src).toContain("redirect: 'manual'");
    expect(src).toContain("res.setHeader('X-Content-Type-Options', 'nosniff')");
  });

  it('27: api/_app.ts caps direct download stream size to 250MB', () => {
    expect(readRepoFile('api/_app.ts')).toContain('const maxBytes = 250 * 1024 * 1024;');
  });

  it('28: both viewers preserve dual top+bottom Sketchfab crop and sandbox attribute', () => {
    for (const rel of ['src/components/Model3DPanel.tsx', 'src/components/MarkdownRenderer.tsx']) {
      const src = readRepoFile(rel);
      expect(src).toContain('-top-[58px]');
      expect(src).toContain('h-[calc(100%+110px)]');
      expect(src).toContain('sandbox="allow-scripts allow-same-origin allow-popups"');
    }
  });

  it('29: .env.example keeps SKETCHFAB_API_TOKEN blank and no hardcoded tokens exist', () => {
    const line = readRepoFile('.env.example')
      .split(/\r?\n/)
      .find((l) => l.startsWith('SKETCHFAB_API_TOKEN='));
    expect(line).toBe('SKETCHFAB_API_TOKEN=');
    for (const file of [...walkFiles(path.join(ROOT, 'src')), ...walkFiles(path.join(ROOT, 'api'))]) {
      expect(fs.readFileSync(file, 'utf8')).not.toMatch(/SKETCHFAB_API_TOKEN\s*[:=]\s*['"][a-f0-9]{20,}['"]/i);
    }
  });

  it('30: src directory strictly keeps 98 files and zero regex lookbehinds in src/ and api/', () => {
    const srcFiles = walkFiles(path.join(ROOT, 'src'));
    expect(srcFiles.length).toBe(98);
    for (const file of [...srcFiles, ...walkFiles(path.join(ROOT, 'api'))]) {
      expect(fs.readFileSync(file, 'utf8')).not.toMatch(/\(\?<[=!]/);
    }
  });
});
