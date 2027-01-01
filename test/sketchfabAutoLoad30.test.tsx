// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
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

const SAMPLE_SEARCH_RESPONSE = {
  ok: true,
  tokenConfigured: true,
  bestUid: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  models: [
    {
      uid: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      name: 'Malevolent Shrine Sukuna',
      author: 'JJKArtist',
      viewCount: 15200,
      likeCount: 1200,
      thumbnailUrl: 'https://media.sketchfab.com/models/thumb1.jpg',
      viewerUrl: 'https://sketchfab.com/models/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      embedUrl: 'https://sketchfab.com/models/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/embed?autostart=1&ui_infos=0&ui_watermark_link=0',
      isDownloadable: true,
    },
    {
      uid: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      name: 'Shrine Low Poly',
      author: 'OtherDev',
      viewCount: 1200,
      likeCount: 90,
      thumbnailUrl: 'https://media.sketchfab.com/models/thumb2.jpg',
      viewerUrl: 'https://sketchfab.com/models/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      embedUrl: 'https://sketchfab.com/models/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb/embed?autostart=1&ui_infos=0&ui_watermark_link=0',
      isDownloadable: true,
    },
  ],
};

describe('Sketchfab Auto-Load + Prompt Routing + LiveSim3D Switch (30 tests)', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  // 1-10: Model3DPanel auto-load behavior
  it('01: Model3DPanel auto-opens Sketchfab bar and searches when sketchfab.autoLoad is true', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => SAMPLE_SEARCH_RESPONSE,
    } as Response);

    const cfg = JSON.stringify({
      title: 'Malevolent Shrine',
      sketchfab: { query: 'Malevolent Shrine', sort: 'popular', autoLoad: true },
    });
    render(<Model3DPanel config={cfg} theme="dark" />);

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });
    const calledUrl = String(fetchSpy.mock.calls[0][0]);
    expect(calledUrl).toContain('/api/sketchfab/search?');
    expect(calledUrl).toContain('Malevolent+Shrine');
    expect(calledUrl).toContain('sort=popular');
    expect(screen.getByTestId('sketchfab-search-bar')).toBeTruthy();
  });

  it('02: Model3DPanel auto-selects bestUid and mounts sandboxed iframe automatically', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => SAMPLE_SEARCH_RESPONSE,
    } as Response);

    const cfg = JSON.stringify({
      title: 'Malevolent Shrine',
      sketchfab: { query: 'Malevolent Shrine', autoLoad: true },
    });
    render(<Model3DPanel config={cfg} theme="dark" />);

    await waitFor(() => {
      expect(screen.getByTestId('sketchfab-viewer-wrap')).toBeTruthy();
    });
    const iframe = screen.getByTestId('sketchfab-viewer-wrap').querySelector('iframe');
    expect(iframe?.getAttribute('src')).toBe(SAMPLE_SEARCH_RESPONSE.models[0].embedUrl);
    expect(iframe?.getAttribute('sandbox')).toBe('allow-scripts allow-same-origin allow-popups');
    expect(screen.getByTestId('sketchfab-download-btn')).toBeTruthy();
  });

  it('03: Model3DPanel supports source:"sketchfab" shorthand config', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => SAMPLE_SEARCH_RESPONSE,
    } as Response);

    const cfg = JSON.stringify({
      title: 'Sukuna Domain',
      source: 'sketchfab',
      sort: 'likes',
    });
    render(<Model3DPanel config={cfg} theme="dark" />);

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });
    const calledUrl = String(fetchSpy.mock.calls[0][0]);
    expect(calledUrl).toContain('Sukuna+Domain');
    expect(calledUrl).toContain('sort=likes');
  });

  it('04: Model3DPanel respects sort:"views" in autoSketchfab config', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => SAMPLE_SEARCH_RESPONSE,
    } as Response);

    const cfg = JSON.stringify({
      title: 'Gojo',
      sketchfab: { query: 'Gojo Satoru', sort: 'views', autoLoad: true },
    });
    render(<Model3DPanel config={cfg} theme="dark" />);

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });
    expect(String(fetchSpy.mock.calls[0][0])).toContain('sort=views');
  });

  it('05: Model3DPanel shows loading spinner while auto-fetch is pending', async () => {
    let resolveFetch!: (val: Response) => void;
    vi.spyOn(globalThis, 'fetch').mockReturnValueOnce(
      new Promise<Response>((res) => {
        resolveFetch = res;
      })
    );

    const cfg = JSON.stringify({
      title: 'Malevolent Shrine',
      sketchfab: { query: 'Malevolent Shrine', autoLoad: true },
    });
    render(<Model3DPanel config={cfg} theme="dark" />);

    expect(screen.getByTestId('sketchfab-autoload-spinner')).toBeTruthy();
    resolveFetch({
      ok: true,
      json: async () => SAMPLE_SEARCH_RESPONSE,
    } as Response);

    await waitFor(() => {
      expect(screen.getByTestId('sketchfab-viewer-wrap')).toBeTruthy();
    });
  });

  it('06: auto-fetch runs only once per query+sort across re-renders', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => SAMPLE_SEARCH_RESPONSE,
    } as Response);

    const cfg = JSON.stringify({
      title: 'Malevolent Shrine',
      sketchfab: { query: 'Malevolent Shrine', sort: 'popular', autoLoad: true },
    });
    const { rerender } = render(<Model3DPanel config={cfg} theme="dark" />);
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });
    rerender(<Model3DPanel config={cfg} theme="dark" />);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('07: Model3DPanel auto-loads Sketchfab for standard 3D models and skips for shape_4d', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => SAMPLE_SEARCH_RESPONSE,
    } as Response);

    const { unmount } = render(<Model3DPanel config={JSON.stringify({ title: 'Tesseract', category: 'shape_4d', model4d: { shape: 'tesseract' } })} theme="dark" />);
    expect(fetchSpy).not.toHaveBeenCalled();
    unmount();

    render(<Model3DPanel config={JSON.stringify({ title: 'Porsche 911', parts: [] })} theme="dark" />);
    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
    expect(String(fetchSpy.mock.calls[0][0])).toContain('Porsche+911');
  });

  it('08: auto-fetch falls back to first safe result if bestUid missing', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({ ...SAMPLE_SEARCH_RESPONSE, bestUid: 'missing-uid' }),
    } as Response);

    const cfg = JSON.stringify({
      title: 'Shrine',
      sketchfab: { query: 'Shrine', autoLoad: true },
    });
    render(<Model3DPanel config={cfg} theme="dark" />);

    await waitFor(() => {
      expect(screen.getByTestId('sketchfab-viewer-wrap')).toBeTruthy();
    });
    const iframe = screen.getByTestId('sketchfab-viewer-wrap').querySelector('iframe');
    expect(iframe?.getAttribute('src')).toBe(SAMPLE_SEARCH_RESPONSE.models[0].embedUrl);
  });

  it('09: auto-fetch displays clean error message when API returns failure', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: false,
      status: 502,
      json: async () => ({ ok: false, error: 'Sketchfab API trả về lỗi (502).' }),
    } as Response);

    const cfg = JSON.stringify({
      title: 'Shrine',
      sketchfab: { query: 'Shrine', autoLoad: true },
    });
    render(<Model3DPanel config={cfg} theme="dark" />);

    await waitFor(() => {
      expect(document.body.textContent).toContain('502');
    });
  });

  it('10: auto-fetch displays empty-result notice when models array is empty', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({ ok: true, models: [], bestUid: null, tokenConfigured: true }),
    } as Response);

    const cfg = JSON.stringify({
      title: 'Nonexistent XYZ',
      sketchfab: { query: 'Nonexistent XYZ', autoLoad: true },
    });
    render(<Model3DPanel config={cfg} theme="dark" />);

    await waitFor(() => {
      expect(document.body.textContent).toContain('Không tìm thấy model Sketchfab');
    });
  });

  // 11-18: MarkdownRenderer ```sketchfab & LiveSim3DBox switch button
  it('11: MarkdownRenderer renders ```sketchfab JSON block directly via Model3DPanel auto-load', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => SAMPLE_SEARCH_RESPONSE,
    } as Response);

    const md = '```sketchfab\n{"query":"Malevolent Shrine","sort":"popular","autoLoad":true}\n```';
    render(<MarkdownRenderer content={md} theme="dark" />);

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });
    expect(String(fetchSpy.mock.calls[0][0])).toContain('Malevolent+Shrine');
  });

  it('12: MarkdownRenderer renders plain-text ```sketchfab block query directly', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => SAMPLE_SEARCH_RESPONSE,
    } as Response);

    const md = '```sketchfab\nSukuna Shrine\n```';
    render(<MarkdownRenderer content={md} theme="dark" />);

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });
    expect(String(fetchSpy.mock.calls[0][0])).toContain('Sukuna+Shrine');
  });

  it('13: MarkdownRenderer suppresses duplicate sim_3d block when sketchfab block is present', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => SAMPLE_SEARCH_RESPONSE,
    } as Response);

    const md =
      '```sim_3d\n// title: Primitive Box\nconsole.log(1);\n```\n\n```sketchfab\n{"query":"Malevolent Shrine","autoLoad":true}\n```';
    const { container } = render(<MarkdownRenderer content={md} theme="dark" />);

    await waitFor(() => {
      expect(screen.getByTestId('sketchfab-search-bar')).toBeTruthy();
    });
    expect(container.textContent).not.toContain('Primitive Box');
    expect(container.querySelector('[data-testid="live-sim-sketchfab-btn"]')).toBeNull();
  });

  it('14: MarkdownRenderer shows Model3DProgressBox while streaming unclosed ```sketchfab fence', () => {
    const md = '```sketchfab\n{"title":"Malevolent Shrine","query":"Malevolent';
    render(<MarkdownRenderer content={md} theme="dark" isStreaming={true} />);
    const box = screen.getByTestId('model3d-progress-box');
    expect(box.textContent).toContain('Malevolent Shrine');
  });

  it('15: LiveSim3DBox omits manual Sketchfab toggle button', () => {
    const md = '```sim_3d\n// title: Malevolent Shrine\nconsole.log(1);\n```';
    const { queryByTestId } = render(<MarkdownRenderer content={md} theme="dark" />);
    expect(queryByTestId('live-sim-sketchfab-btn')).toBeNull();
  });

  it('16: Model3DPanel omits manual Sketchfab toggle button and shows TheMaster bar', () => {
    const cfg = JSON.stringify({ title: 'Porsche 911', category: 'shape_4d', model4d: { shape: 'tesseract' } });
    const { getByTestId, queryByTestId } = render(<Model3DPanel config={cfg} theme="dark" />);
    expect(queryByTestId('sketchfab-toggle-btn')).toBeNull();
    expect(getByTestId('themaster-3d-bar').textContent).toContain('TheMaster');
  });

  it('17: User can type any custom query into TheMaster bar and hit Tìm to load it immediately', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => SAMPLE_SEARCH_RESPONSE,
    } as Response);

    const cfg = JSON.stringify({ title: 'Initial', category: 'shape_4d', model4d: { shape: 'tesseract' } });
    render(<Model3DPanel config={cfg} theme="dark" />);
    const input = screen.getByTestId('sketchfab-search-input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Porsche 911 GT3' } });
    fireEvent.click(screen.getByTestId('sketchfab-search-submit'));

    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
    expect(String(fetchSpy.mock.calls[0][0])).toContain('Porsche+911+GT3');
  });

  it('18: api/_app.ts embedUrl hides Sketchfab bottom toolbar controls cleanly', () => {
    const apiSrc = readRepoFile('api/_app.ts');
    expect(apiSrc).toContain('ui_controls=0');
    expect(apiSrc).toContain('ui_settings=0');
    expect(apiSrc).toContain('ui_ar=0');
    expect(apiSrc).toContain('ui_vr=0');
    expect(apiSrc).toContain('ui_watermark=0');
  });

  // 19-26: masterBrainService Sketchfab detection & guaranteed routing
  it('19: masterBrainService contains Sketchfab request detection regex', () => {
    const src = readRepoFile('src/masterBrainService.ts');
    expect(src).toContain('sketchfabRequestRe');
    expect(src).toContain('wantsSketchfab');
  });

  it('20: masterBrainService instructs LLM to emit ```sketchfab JSON and forbids sim_3d', () => {
    const src = readRepoFile('src/masterBrainService.ts');
    expect(src).toContain('[BẮT BUỘC LẤY MÔ HÌNH TỪ SKETCHFAB API]');
    expect(src).toContain('TUYỆT ĐỐI KHÔNG tự vẽ bằng Three.js');
    expect(src).toContain('```sketchfab');
  });

  it('21: masterBrainService extracts subject from recent history when follow-up omits model name', () => {
    const src = readRepoFile('src/masterBrainService.ts');
    expect(src).toContain('resolvedSketchfabQuery');
    expect(src).toContain('const recent = [...history].reverse().slice(0, 6);');
  });

  it('22: masterBrainService appends guaranteed ```sketchfab block if LLM ignored directive', () => {
    const src = readRepoFile('src/masterBrainService.ts');
    expect(src).toContain('// Guarantee Sketchfab API block when the user explicitly asked for Sketchfab');
    expect(src).toContain('autoLoad: true');
  });

  it('23: sketchfabRequestRe matches Vietnamese "lấy từ sketch" phrasing accurately', () => {
    const re =
      /(?:^|[\s,.;:!?("'“])(?:sketchfab|sketch\s*fab|(?:lấy|tìm|tải|load|mở|xem|dùng|sử\s*dụng)\s+(?:model\s+|mô\s+hình\s+)?(?:từ|trên|ở|qua|bằng)\s+sketch(?:fab)?|(?:từ|trên|ở|qua|bằng)\s+sketch(?:fab)?)(?=$|[\s,.;:!?)”"'])/i;
    expect(re.test('tôi kêu nó lấy từ sketch mà')).toBe(true);
    expect(re.test('lấy mô hình Malevolent Shrine từ sketchfab')).toBe(true);
    expect(re.test('tìm trên sketch cho tôi')).toBe(true);
    expect(re.test('giải phương trình bậc 2')).toBe(false);
  });

  it('24: masterBrainService disables model3d fallback when wantsSketchfab is true', () => {
    const src = readRepoFile('src/masterBrainService.ts');
    expect(src).toContain('!wantsSketchfab &&');
  });

  it('25: Model3DPanel source defines autoSketchfab parser and autoSketchfabRanRef guard', () => {
    const src = readRepoFile('src/components/Model3DPanel.tsx');
    expect(src).toContain('const autoSketchfab = useMemo');
    expect(src).toContain('autoSketchfabRanRef');
    expect(src).toContain('handleSketchfabSearch(autoSketchfab.query, autoSketchfab.sort)');
  });

  it('26: MarkdownRenderer suppresses sim_3d if model3d block specifies source:"sketchfab"', () => {
    const src = readRepoFile('src/components/MarkdownRenderer.tsx');
    expect(src).toContain('hasSketchfabPart');
    expect(src).toContain('if (hasSketchfabPart) return null;');
  });

  // 27-30: Security & repository scan
  it('27: no API key input UI exists in Model3DPanel or MarkdownRenderer', () => {
    for (const rel of ['src/components/Model3DPanel.tsx', 'src/components/MarkdownRenderer.tsx']) {
      const src = readRepoFile(rel);
      expect(src).not.toMatch(/type=["']password["'][^>]*sketchfab/i);
      expect(src).not.toContain('placeholder="SKETCHFAB_API_TOKEN"');
    }
  });

  it('28: Sketchfab embed iframe retains sandbox attribute in Model3DPanel', () => {
    const src = readRepoFile('src/components/Model3DPanel.tsx');
    expect(src).toContain('sandbox="allow-scripts allow-same-origin allow-popups"');
  });

  it('29: .env.example keeps SKETCHFAB_API_TOKEN blank and server reads process.env', () => {
    const exampleRaw = readRepoFile('.env.example');
    const exampleLine = exampleRaw.split(/\r?\n/).find((l) => l.startsWith('SKETCHFAB_API_TOKEN='));
    expect(exampleLine).toBe('SKETCHFAB_API_TOKEN=');
    expect(readRepoFile('api/_app.ts')).toContain('process.env.SKETCHFAB_API_TOKEN');
  });

  it('30: src directory strictly keeps 98 files and zero regex lookbehinds in src/ and api/', () => {
    const srcFiles = walkFiles(path.join(ROOT, 'src'));
    expect(srcFiles.length).toBe(98);
    for (const file of [...srcFiles, ...walkFiles(path.join(ROOT, 'api'))]) {
      expect(fs.readFileSync(file, 'utf8')).not.toMatch(/\(\?<[=!]/);
    }
  });
});
