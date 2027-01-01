// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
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

async function callApi(routePath: string): Promise<{ status: number; json: any }> {
  const server = http.createServer((req, res) => {
    (handler as any)(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  try {
    const res = await realFetch(`http://127.0.0.1:${addr.port}${routePath}`);
    const json = await res.json().catch(() => null);
    return { status: res.status, json };
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

const FIGHTER_JET_RESPONSE = {
  ok: true,
  query: 'fighter jet',
  originalQuery: 'máy bay chiến đấu',
  translatedQuery: 'fighter jet',
  wasTranslated: true,
  tokenConfigured: true,
  bestUid: '1111aaaa2222bbbb3333cccc4444dddd',
  models: [
    {
      uid: '1111aaaa2222bbbb3333cccc4444dddd',
      name: 'F-22 Raptor Jet',
      author: 'Aero3D',
      viewCount: 92000,
      likeCount: 5400,
      thumbnailUrl: 'https://media.sketchfab.com/models/f22.jpg',
      viewerUrl: 'https://sketchfab.com/models/1111aaaa2222bbbb3333cccc4444dddd',
      embedUrl:
        'https://sketchfab.com/models/1111aaaa2222bbbb3333cccc4444dddd/embed?autostart=1&ui_infos=0&ui_controls=0&ui_settings=0&ui_inspector=0&ui_ar=0&ui_vr=0&ui_help=0&ui_hint=0&ui_watermark=0&ui_watermark_link=0&ui_annotations=0&ui_stop=0',
      isDownloadable: true,
    },
    {
      uid: '5555eeee6666ffff7777aaaa8888bbbb',
      name: 'Su-57 Felon',
      author: 'JetMaker',
      viewCount: 41000,
      likeCount: 2300,
      thumbnailUrl: 'https://media.sketchfab.com/models/su57.jpg',
      viewerUrl: 'https://sketchfab.com/models/5555eeee6666ffff7777aaaa8888bbbb',
      embedUrl:
        'https://sketchfab.com/models/5555eeee6666ffff7777aaaa8888bbbb/embed?autostart=1&ui_infos=0&ui_controls=0&ui_settings=0&ui_inspector=0&ui_ar=0&ui_vr=0&ui_help=0&ui_hint=0&ui_watermark=0&ui_watermark_link=0&ui_annotations=0&ui_stop=0',
      isDownloadable: true,
    },
  ],
};

function mockUpstreamSketchfab(results: any[], spy?: (url: string) => void) {
  globalThis.fetch = vi.fn(async (input: any) => {
    const url = String(input);
    if (url.startsWith('https://api.sketchfab.com/v3/search')) {
      spy?.(url);
      return new Response(JSON.stringify({ results }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return realFetch(input);
  }) as any;
}

describe('Sketchfab-First 3D Simulation + Vietnamese-to-English Translation (30 tests)', () => {
  afterEach(() => {
    cleanup();
    globalThis.fetch = realFetch;
    vi.restoreAllMocks();
  });

  // 01-10: Server-side translation & non-downloadable fallback
  it('01: translates "máy bay chiến đấu" to "fighter jet" before calling Sketchfab', async () => {
    let seenUrl = '';
    mockUpstreamSketchfab([], (u) => (seenUrl = u));
    const res = await callApi(`/api/sketchfab/search?q=${encodeURIComponent('máy bay chiến đấu')}`);
    expect(res.status).toBe(200);
    expect(res.json?.translatedQuery).toBe('fighter jet');
    expect(res.json?.wasTranslated).toBe(true);
    expect(seenUrl).toContain('q=fighter+jet');
  });

  it('02: translates "nhà thờ đức bà" to "notre dame cathedral"', async () => {
    let seenUrl = '';
    mockUpstreamSketchfab([], (u) => (seenUrl = u));
    const res = await callApi(`/api/sketchfab/search?q=${encodeURIComponent('nhà thờ đức bà')}`);
    expect(res.json?.translatedQuery).toBe('notre dame cathedral');
    expect(seenUrl).toContain('notre+dame+cathedral');
  });

  it('03: translates "con rồng lửa" (via phrase dictionary) cleanly to English', async () => {
    let seenUrl = '';
    mockUpstreamSketchfab([], (u) => (seenUrl = u));
    const res = await callApi(`/api/sketchfab/search?q=${encodeURIComponent('con rồng lửa')}`);
    expect(res.status).toBe(200);
    expect(res.json?.wasTranslated).toBe(true);
    expect(String(res.json?.translatedQuery || '').toLowerCase()).toContain('dragon');
    expect(seenUrl).toContain('dragon');
  });

  it('04: translates "trái tim người" to "human heart"', async () => {
    mockUpstreamSketchfab([]);
    const res = await callApi(`/api/sketchfab/search?q=${encodeURIComponent('trái tim người')}`);
    expect(res.json?.translatedQuery).toBe('human heart');
    expect(res.json?.originalQuery).toBe('trái tim người');
  });

  it('05: translates unaccented Vietnamese "may bay chien dau" to "fighter jet"', async () => {
    mockUpstreamSketchfab([]);
    const res = await callApi(`/api/sketchfab/search?q=${encodeURIComponent('may bay chien dau')}`);
    expect(res.json?.translatedQuery).toBe('fighter jet');
    expect(res.json?.wasTranslated).toBe(true);
  });

  it('06: strips Vietnamese command noise "mô phỏng 3D xe tăng" to "tank"', async () => {
    mockUpstreamSketchfab([]);
    const res = await callApi(`/api/sketchfab/search?q=${encodeURIComponent('mô phỏng 3D xe tăng')}`);
    expect(res.json?.translatedQuery).toBe('tank');
    expect(res.json?.wasTranslated).toBe(true);
  });

  it('07: leaves pure English query "Porsche 911 GT3" unchanged', async () => {
    mockUpstreamSketchfab([]);
    const res = await callApi(`/api/sketchfab/search?q=${encodeURIComponent('Porsche 911 GT3')}`);
    expect(res.json?.translatedQuery).toBe('Porsche 911 GT3');
    expect(res.json?.wasTranslated).toBe(false);
  });

  it('08: retries Sketchfab once without downloadable=true when downloadable returns 0', async () => {
    const urls: string[] = [];
    globalThis.fetch = vi.fn(async (input: any) => {
      const url = String(input);
      if (url.startsWith('https://api.sketchfab.com/v3/search')) {
        urls.push(url);
        if (url.includes('downloadable=true')) {
          return new Response(JSON.stringify({ results: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({
            results: [
              {
                uid: 'aaaa1111bbbb2222cccc3333dddd4444',
                name: 'View Only Shrine',
                viewCount: 50000,
                likeCount: 4000,
                isDownloadable: false,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return realFetch(input);
    }) as any;

    const res = await callApi('/api/sketchfab/search?q=shrine');
    expect(res.status).toBe(200);
    expect(urls.length).toBe(2);
    expect(res.json?.usedNonDownloadableFallback).toBe(true);
    expect(res.json?.models[0]?.name).toBe('View Only Shrine');
  });

  it('09: strictDownloadable=true skips non-downloadable retry', async () => {
    const urls: string[] = [];
    mockUpstreamSketchfab([], (u) => urls.push(u));
    const res = await callApi('/api/sketchfab/search?q=shrine&strictDownloadable=true');
    expect(res.status).toBe(200);
    expect(urls.length).toBe(1);
    expect(res.json?.usedNonDownloadableFallback).toBe(false);
  });

  it('10: returns 400 cleanly when query q is blank', async () => {
    const res = await callApi('/api/sketchfab/search?q=%20%20');
    expect(res.status).toBe(400);
    expect(res.json?.ok).toBe(false);
  });

  // 11-22: LiveSim3DBox Sketchfab-first & fallback to local drawing
  it('11: LiveSim3DBox searches Sketchfab API automatically on mount using sim_3d title', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => FIGHTER_JET_RESPONSE,
    } as Response);

    const md = '```sim_3d\n// title: máy bay chiến đấu\nconsole.log(1);\n```';
    render(<MarkdownRenderer content={md} theme="dark" />);

    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
    expect(String(fetchSpy.mock.calls[0][0])).toContain('/api/sketchfab/search?');
    expect(decodeURIComponent(String(fetchSpy.mock.calls[0][0]))).toContain('máy bay chiến đấu'.replace(/ /g, '+'));
  });

  it('12: LiveSim3DBox displays Sketchfab sandboxed iframe when a model is found', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => FIGHTER_JET_RESPONSE,
    } as Response);

    const md = '```sim_3d\n// title: máy bay chiến đấu\nconsole.log(1);\n```';
    render(<MarkdownRenderer content={md} theme="dark" />);

    await waitFor(() => expect(screen.getByTestId('sketchfab-viewer-wrap')).toBeTruthy());
    const iframe = screen.getByTestId('sketchfab-viewer-wrap').querySelector('iframe');
    expect(iframe?.getAttribute('src')).toContain('1111aaaa2222bbbb3333cccc4444dddd');
    expect(iframe?.getAttribute('sandbox')).toBe('allow-scripts allow-same-origin allow-popups');
    expect(screen.queryByTestId('live-sim-local-iframe')).toBeNull();
  });

  it('13: LiveSim3DBox renders minimalist TheMaster bar and omits manual Sketchfab toggle button', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => FIGHTER_JET_RESPONSE,
    } as Response);

    const md = '```sim_3d\n// title: máy bay chiến đấu\nconsole.log(1);\n```';
    render(<MarkdownRenderer content={md} theme="dark" />);

    await waitFor(() => expect(screen.getByTestId('sketchfab-viewer-wrap')).toBeTruthy());
    expect(screen.getByTestId('themaster-3d-bar').textContent).toContain('TheMaster');
    expect(screen.queryByTestId('live-sim-sketchfab-btn')).toBeNull();
  });

  it('14: LiveSim3DBox shows EN translated hint when query was translated from Vietnamese', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => FIGHTER_JET_RESPONSE,
    } as Response);

    const md = '```sim_3d\n// title: máy bay chiến đấu\nconsole.log(1);\n```';
    render(<MarkdownRenderer content={md} theme="dark" />);

    await waitFor(() => expect(screen.getByTestId('sketchfab-translated-hint')).toBeTruthy());
    expect(screen.getByTestId('sketchfab-translated-hint').textContent).toContain('EN: fighter jet');
  });

  it('15: LiveSim3DBox lets user switch Sketchfab model thumbnails directly', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => FIGHTER_JET_RESPONSE,
    } as Response);

    const md = '```sim_3d\n// title: máy bay chiến đấu\nconsole.log(1);\n```';
    render(<MarkdownRenderer content={md} theme="dark" />);

    await waitFor(() => expect(screen.getByTestId('sketchfab-viewer-wrap')).toBeTruthy());
    fireEvent.click(screen.getByTestId('sketchfab-result-5555eeee6666ffff7777aaaa8888bbbb'));
    const iframe = screen.getByTestId('sketchfab-viewer-wrap').querySelector('iframe');
    expect(iframe?.getAttribute('src')).toContain('5555eeee6666ffff7777aaaa8888bbbb');
  });

  it('16: LiveSim3DBox shows Tải GLB and Mở Sketchfab inside viewer footer', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => FIGHTER_JET_RESPONSE,
    } as Response);

    const md = '```sim_3d\n// title: máy bay chiến đấu\nconsole.log(1);\n```';
    render(<MarkdownRenderer content={md} theme="dark" />);

    await waitFor(() => expect(screen.getByTestId('sketchfab-download-btn')).toBeTruthy());
    expect(screen.getByTestId('sketchfab-viewer-wrap').textContent).toContain('Mở Sketchfab');
  });

  it('17: LiveSim3DBox switches to drawn local iframe when user clicks "Bản vẽ gốc"', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => FIGHTER_JET_RESPONSE,
    } as Response);

    const md = '```sim_3d\n// title: máy bay chiến đấu\nconsole.log(1);\n```';
    render(<MarkdownRenderer content={md} theme="dark" />);

    await waitFor(() => expect(screen.getByTestId('live-sim-fallback-local-btn')).toBeTruthy());
    fireEvent.click(screen.getByTestId('live-sim-fallback-local-btn'));
    expect(screen.getByTestId('live-sim-local-iframe')).toBeTruthy();
  });

  it('18: LiveSim3DBox falls back to drawn local iframe when Sketchfab returns 0 models', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        ok: true,
        query: 'unknown alien gadget',
        translatedQuery: 'unknown alien gadget',
        wasTranslated: true,
        models: [],
        bestUid: null,
      }),
    } as Response);

    const md = '```sim_3d\n// title: vật thể lạ chưa từng có\nconsole.log(1);\n```';
    render(<MarkdownRenderer content={md} theme="dark" />);

    await waitFor(() => expect(screen.getByTestId('live-sim-local-iframe')).toBeTruthy());
    expect(screen.getByTestId('live-sim-fallback-notice').textContent).toContain('đang hiển thị bản vẽ 3D');
  });

  it('19: LiveSim3DBox falls back to drawn local iframe cleanly when API returns 502', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: false,
      status: 502,
      json: async () => ({ ok: false, error: 'Upstream error' }),
    } as Response);

    const md = '```sim_3d\n// title: Custom Reactor\nconsole.log(1);\n```';
    render(<MarkdownRenderer content={md} theme="dark" />);

    await waitFor(() => expect(screen.getByTestId('live-sim-local-iframe')).toBeTruthy());
    expect(screen.getByTestId('live-sim-fallback-notice').textContent).toContain('bản vẽ 3D');
  });

  it('20: LiveSim3DBox falls back to drawn local iframe cleanly when network rejects', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('Network down'));

    const md = '```sim_3d\n// title: Offline Mesh\nconsole.log(1);\n```';
    render(<MarkdownRenderer content={md} theme="dark" />);

    await waitFor(() => expect(screen.getByTestId('live-sim-local-iframe')).toBeTruthy());
    expect(screen.getByTestId('live-sim-fallback-notice').textContent).toContain('Không kết nối được Sketchfab');
  });

  it('21: LiveSim3DBox allows re-searching from TheMaster bar after falling back', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ ok: true, models: [], bestUid: null }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => FIGHTER_JET_RESPONSE,
      } as Response);

    const md = '```sim_3d\n// title: Something Rare\nconsole.log(1);\n```';
    render(<MarkdownRenderer content={md} theme="dark" />);

    await waitFor(() => expect(screen.getByTestId('live-sim-local-iframe')).toBeTruthy());
    fireEvent.change(screen.getByTestId('sketchfab-search-input'), { target: { value: 'máy bay chiến đấu' } });
    fireEvent.submit(screen.getByTestId('sketchfab-search-bar'));

    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByTestId('sketchfab-viewer-wrap')).toBeTruthy());
  });

  it('22: LiveSim3DBox shows Model3DProgressBox without firing Sketchfab fetch during streaming', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const md = '```sim_3d\n// title: máy bay chiến đấu\nconsole.log(1);';
    render(<MarkdownRenderer content={md} theme="dark" isStreaming={true} />);
    expect(screen.getByTestId('model3d-progress-box')).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  // 23-25: Model3DPanel translation hint & fallback wording
  it('23: Model3DPanel displays EN translation hint when server translates Vietnamese query', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => FIGHTER_JET_RESPONSE,
    } as Response);

    render(<Model3DPanel config='{"title":"máy bay chiến đấu","parts":[]}' theme="dark" />);
    await waitFor(() => expect(screen.getByTestId('sketchfab-translated-hint')).toBeTruthy());
    expect(screen.getByTestId('sketchfab-translated-hint').textContent).toContain('EN: fighter jet');
  });

  it('24: Model3DPanel empty-result notice informs user it fell back to drawn 3D', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        ok: true,
        models: [],
        bestUid: null,
        translatedQuery: 'rare dragon',
        wasTranslated: true,
      }),
    } as Response);

    render(<Model3DPanel config='{"title":"rồng hiếm","parts":[]}' theme="dark" />);
    await waitFor(() => {
      expect(document.body.textContent).toContain('Không tìm thấy model Sketchfab phù hợp');
      expect(document.body.textContent).toContain('đang hiển thị bản vẽ 3D');
    });
  });

  it('25: LiveSim3DBox skips auto-fetch for generic placeholder title "Demo"', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const md = '```sim_3d\n// title: Demo\nconsole.log(1);\n```';
    render(<MarkdownRenderer content={md} theme="dark" />);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('live-sim-local-iframe')).toBeTruthy();
  });

  // 26-30: Prompts, hygiene, and repository scan
  it('26: masterBrainService directs LLM to translate 3D queries to English for Sketchfab first', () => {
    const src = readRepoFile('src/masterBrainService.ts');
    expect(src).toContain('LUÔN dịch tên sang tiếng Anh ngắn gọn chuẩn nhất');
    expect(src).toContain('tìm trên Sketchfab API trước');
    expect(src).toContain('// title: <English subject name>');
  });

  it('27: neuralBridge directs sim_3d and 3D prompts to prefer Sketchfab English queries first', () => {
    const src = readRepoFile('src/lib/neuralBridge.ts');
    expect(src).toContain('MÔ PHỎNG 3D TỪ SKETCHFAB TRƯỚC');
    expect(src).toContain('ƯU TIÊN TRA SKETCHFAB API BẰNG TÊN TIẾNG ANH');
    expect(src).toContain('// title: <English subject name>');
  });

  it('28: no hardcoded Sketchfab token literal exists in src/, api/, or .env.example', () => {
    const exampleLine = readRepoFile('.env.example')
      .split(/\r?\n/)
      .find((l) => l.startsWith('SKETCHFAB_API_TOKEN='));
    expect(exampleLine).toBe('SKETCHFAB_API_TOKEN=');
    for (const file of [...walkFiles(path.join(ROOT, 'src')), ...walkFiles(path.join(ROOT, 'api'))]) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content).not.toMatch(/SKETCHFAB_API_TOKEN\s*[:=]\s*['"][a-f0-9]{20,}['"]/i);
      expect(content).not.toMatch(/Authorization['"]?\s*[:=]\s*['"]Token\s+[a-f0-9]{20,}['"]/i);
    }
  });

  it('29: MarkdownRenderer keeps zero manual live-sim-sketchfab-btn toggle buttons', () => {
    const src = readRepoFile('src/components/MarkdownRenderer.tsx');
    expect(src).not.toContain('live-sim-sketchfab-btn');
    expect(src).toContain('sandbox="allow-scripts allow-same-origin allow-popups"');
  });

  it('30: src directory strictly keeps 98 files and zero regex lookbehinds in src/ and api/', () => {
    const srcFiles = walkFiles(path.join(ROOT, 'src'));
    expect(srcFiles.length).toBe(98);
    for (const file of [...srcFiles, ...walkFiles(path.join(ROOT, 'api'))]) {
      expect(fs.readFileSync(file, 'utf8')).not.toMatch(/\(\?<[=!]/);
    }
  });
});
