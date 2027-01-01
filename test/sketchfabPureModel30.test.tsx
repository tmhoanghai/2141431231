// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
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

const SHRINE_RESPONSE = {
  ok: true,
  query: 'Malevolent Shrine',
  originalQuery: 'Malevolent Shrine',
  translatedQuery: 'Malevolent Shrine',
  wasTranslated: false,
  tokenConfigured: true,
  bestUid: '1111aaaa2222bbbb3333cccc4444dddd',
  models: [
    {
      uid: '1111aaaa2222bbbb3333cccc4444dddd',
      name: 'Malevolent Shrine | Jujutsu Kaisen',
      author: 'NexusB',
      viewCount: 80400,
      likeCount: 367,
      thumbnailUrl: 'https://media.sketchfab.com/models/shrine1.jpg',
      viewerUrl: 'https://sketchfab.com/models/1111aaaa2222bbbb3333cccc4444dddd',
      embedUrl:
        'https://sketchfab.com/models/1111aaaa2222bbbb3333cccc4444dddd/embed?autostart=1&ui_infos=0&ui_controls=0&ui_settings=0&ui_inspector=0&ui_ar=0&ui_vr=0&ui_help=0&ui_hint=0&ui_watermark=0&ui_watermark_link=0&ui_annotations=0&ui_stop=0',
      isDownloadable: true,
    },
    {
      uid: '2222eeee3333ffff4444aaaa5555bbbb',
      name: 'Malevolent Shrine (No Glow)',
      author: 'OtherArtist',
      viewCount: 28500,
      likeCount: 118,
      thumbnailUrl: 'https://media.sketchfab.com/models/shrine2.jpg',
      viewerUrl: 'https://sketchfab.com/models/2222eeee3333ffff4444aaaa5555bbbb',
      embedUrl:
        'https://sketchfab.com/models/2222eeee3333ffff4444aaaa5555bbbb/embed?autostart=1&ui_infos=0&ui_controls=0&ui_settings=0&ui_inspector=0&ui_ar=0&ui_vr=0&ui_help=0&ui_hint=0&ui_watermark=0&ui_watermark_link=0&ui_annotations=0&ui_stop=0',
      isDownloadable: true,
    },
  ],
};

describe('Pure Model-Only 3D Viewer — Zero Text, Zero Search Bar, Cropped Sketchfab Footer (30 tests)', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  // 01-12: Model3DPanel pure model-only display
  it('01: Model3DPanel removes search bar completely', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => SHRINE_RESPONSE,
    } as Response);

    render(<Model3DPanel config='{"title":"Malevolent Shrine","parts":[]}' />);
    await waitFor(() => expect(screen.getByTestId('sketchfab-viewer-wrap')).toBeTruthy());
    expect(screen.queryByTestId('sketchfab-search-bar')).toBeNull();
    expect(screen.queryByTestId('sketchfab-search-input')).toBeNull();
    expect(screen.queryByTestId('sketchfab-search-submit')).toBeNull();
  });

  it('02: Model3DPanel removes TheMaster header bar and EN hint completely', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({ ...SHRINE_RESPONSE, wasTranslated: true }),
    } as Response);

    render(<Model3DPanel config='{"title":"Đền thờ","parts":[]}' />);
    await waitFor(() => expect(screen.getByTestId('sketchfab-viewer-wrap')).toBeTruthy());
    expect(screen.queryByTestId('themaster-3d-bar')).toBeNull();
    expect(screen.queryByTestId('sketchfab-translated-hint')).toBeNull();
  });

  it('03: Model3DPanel removes "Đã tự chọn:" notice text completely', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => SHRINE_RESPONSE,
    } as Response);

    const { container } = render(<Model3DPanel config='{"title":"Malevolent Shrine","parts":[]}' />);
    await waitFor(() => expect(screen.getByTestId('sketchfab-viewer-wrap')).toBeTruthy());
    expect(container.textContent).not.toContain('Đã tự chọn');
  });

  it('04: Model3DPanel removes horizontal thumbnail picker strip completely', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => SHRINE_RESPONSE,
    } as Response);

    render(<Model3DPanel config='{"title":"Malevolent Shrine","parts":[]}' />);
    await waitFor(() => expect(screen.getByTestId('sketchfab-viewer-wrap')).toBeTruthy());
    expect(screen.queryByTestId('sketchfab-result-1111aaaa2222bbbb3333cccc4444dddd')).toBeNull();
    expect(screen.queryByTestId('sketchfab-result-2222eeee3333ffff4444aaaa5555bbbb')).toBeNull();
  });

  it('05: Model3DPanel removes footer author/views/likes/Mở Sketchfab text completely', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => SHRINE_RESPONSE,
    } as Response);

    const { container } = render(<Model3DPanel config='{"title":"Malevolent Shrine","parts":[]}' />);
    await waitFor(() => expect(screen.getByTestId('sketchfab-viewer-wrap')).toBeTruthy());
    expect(container.textContent).not.toContain('NexusB');
    expect(container.textContent).not.toContain('xem');
    expect(container.textContent).not.toContain('thích');
    expect(container.textContent).not.toContain('Mở Sketchfab');
    expect(container.textContent).not.toContain('Tải GLB');
  });

  it('06: Model3DPanel renders zero visible text when Sketchfab model is loaded', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => SHRINE_RESPONSE,
    } as Response);

    const { container } = render(<Model3DPanel config='{"title":"Malevolent Shrine","parts":[]}' />);
    await waitFor(() => expect(screen.getByTestId('sketchfab-viewer-wrap')).toBeTruthy());
    expect((container.textContent || '').trim()).toBe('');
  });

  it('07: Model3DPanel crops top 58px header and bottom 52px toolbar of Sketchfab iframe', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => SHRINE_RESPONSE,
    } as Response);

    render(<Model3DPanel config='{"title":"Malevolent Shrine","parts":[]}' />);
    await waitFor(() => expect(screen.getByTestId('sketchfab-viewer-wrap')).toBeTruthy());
    const wrap = screen.getByTestId('sketchfab-viewer-wrap');
    const iframe = wrap.querySelector('iframe');
    expect(wrap.className).toContain('overflow-hidden');
    expect(iframe?.className).toContain('h-[calc(100%+110px)]');
    expect(iframe?.className).toContain('-top-[58px]');
    expect(iframe?.getAttribute('sandbox')).toBe('allow-scripts allow-same-origin allow-popups');
  });

  it('08: Model3DPanel shows icon-only hover controls (download & fullscreen) with zero text', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => SHRINE_RESPONSE,
    } as Response);

    render(<Model3DPanel config='{"title":"Malevolent Shrine","parts":[]}' />);
    await waitFor(() => expect(screen.getByTestId('sketchfab-download-btn')).toBeTruthy());
    const dlBtn = screen.getByTestId('sketchfab-download-btn');
    expect((dlBtn.textContent || '').trim()).toBe('');
    expect(dlBtn.parentElement?.className).toContain('opacity-0');
    expect(dlBtn.parentElement?.className).toContain('group-hover:opacity-100');
  });

  it('09: Model3DPanel loading spinner contains zero text clutter', async () => {
    let resolveFn!: (v: Response) => void;
    vi.spyOn(globalThis, 'fetch').mockReturnValueOnce(
      new Promise<Response>((res) => {
        resolveFn = res;
      })
    );

    render(<Model3DPanel config='{"title":"Malevolent Shrine","parts":[]}' />);
    const spinner = screen.getByTestId('sketchfab-autoload-spinner');
    expect((spinner.textContent || '').trim()).toBe('');
    resolveFn({ ok: true, json: async () => SHRINE_RESPONSE } as Response);
    await waitFor(() => expect(screen.getByTestId('sketchfab-viewer-wrap')).toBeTruthy());
  });

  it('10: Model3DPanel silently reveals local 3D canvas when Sketchfab returns empty models', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({ ok: true, models: [], bestUid: null }),
    } as Response);

    const { container } = render(<Model3DPanel config='{"title":"Unknown Relic","parts":[]}' />);
    await waitFor(() => expect(screen.queryByTestId('sketchfab-autoload-spinner')).toBeNull());
    expect(screen.queryByTestId('sketchfab-viewer-wrap')).toBeNull();
    expect(container.textContent).not.toContain('Không tìm thấy');
  });

  it('11: Model3DPanel silently falls back to local 3D when Sketchfab API returns 502', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: false,
      status: 502,
      json: async () => ({ ok: false, error: 'Upstream 502' }),
    } as Response);

    const { container } = render(<Model3DPanel config='{"title":"Shrine","parts":[]}' />);
    await waitFor(() => expect(screen.queryByTestId('sketchfab-autoload-spinner')).toBeNull());
    expect(container.textContent).not.toContain('502');
  });

  it('12: Model3DPanel auto-picks bestUid model immediately on mount', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => SHRINE_RESPONSE,
    } as Response);

    render(<Model3DPanel config='{"title":"Malevolent Shrine","parts":[]}' />);
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByTestId('sketchfab-viewer-wrap')).toBeTruthy());
    const src = screen.getByTestId('sketchfab-viewer-wrap').querySelector('iframe')?.getAttribute('src') || '';
    expect(src).toContain('1111aaaa2222bbbb3333cccc4444dddd');
  });

  // 13-22: LiveSim3DBox (sim_3d) pure model-only display
  it('13: LiveSim3DBox removes search bar and TheMaster bar completely', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => SHRINE_RESPONSE,
    } as Response);

    render(<MarkdownRenderer content={'```sim_3d\n// title: Malevolent Shrine\nconsole.log(1);\n```'} theme="dark" />);
    await waitFor(() => expect(screen.getByTestId('sketchfab-viewer-wrap')).toBeTruthy());
    expect(screen.queryByTestId('sketchfab-search-bar')).toBeNull();
    expect(screen.queryByTestId('themaster-3d-bar')).toBeNull();
  });

  it('14: LiveSim3DBox removes thumbnail carousel completely', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => SHRINE_RESPONSE,
    } as Response);

    render(<MarkdownRenderer content={'```sim_3d\n// title: Malevolent Shrine\nconsole.log(1);\n```'} theme="dark" />);
    await waitFor(() => expect(screen.getByTestId('sketchfab-viewer-wrap')).toBeTruthy());
    expect(screen.queryByTestId('sketchfab-result-1111aaaa2222bbbb3333cccc4444dddd')).toBeNull();
    expect(screen.queryByTestId('sketchfab-result-2222eeee3333ffff4444aaaa5555bbbb')).toBeNull();
  });

  it('15: LiveSim3DBox removes footer text and author/views/likes completely', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => SHRINE_RESPONSE,
    } as Response);

    const { container } = render(
      <MarkdownRenderer content={'```sim_3d\n// title: Malevolent Shrine\nconsole.log(1);\n```'} theme="dark" />
    );
    await waitFor(() => expect(screen.getByTestId('sketchfab-viewer-wrap')).toBeTruthy());
    expect((container.textContent || '').trim()).toBe('');
  });

  it('16: LiveSim3DBox crops top 58px header and bottom 52px toolbar of Sketchfab iframe', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => SHRINE_RESPONSE,
    } as Response);

    render(<MarkdownRenderer content={'```sim_3d\n// title: Malevolent Shrine\nconsole.log(1);\n```'} theme="dark" />);
    await waitFor(() => expect(screen.getByTestId('sketchfab-viewer-wrap')).toBeTruthy());
    const wrap = screen.getByTestId('sketchfab-viewer-wrap');
    const iframe = wrap.querySelector('iframe');
    expect(wrap.className).toContain('overflow-hidden');
    expect(iframe?.className).toContain('h-[calc(100%+110px)]');
    expect(iframe?.getAttribute('sandbox')).toBe('allow-scripts allow-same-origin allow-popups');
  });

  it('17: LiveSim3DBox hides Sketchfab free-tier header overlay with -top-[58px] anchor', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => SHRINE_RESPONSE,
    } as Response);

    render(<MarkdownRenderer content={'```sim_3d\n// title: Malevolent Shrine\nconsole.log(1);\n```'} theme="dark" />);
    await waitFor(() => expect(screen.getByTestId('sketchfab-viewer-wrap')).toBeTruthy());
    const iframe = screen.getByTestId('sketchfab-viewer-wrap').querySelector('iframe');
    expect(iframe?.className).toContain('-top-[58px]');
    expect(iframe?.className).toContain('absolute');
  });

  it('18: LiveSim3DBox loading state shows only spinner with zero text', async () => {
    let resolveFn!: (v: Response) => void;
    vi.spyOn(globalThis, 'fetch').mockReturnValueOnce(
      new Promise<Response>((res) => {
        resolveFn = res;
      })
    );

    render(<MarkdownRenderer content={'```sim_3d\n// title: Malevolent Shrine\nconsole.log(1);\n```'} theme="dark" />);
    const loader = screen.getByTestId('live-sim-sketchfab-loading');
    expect((loader.textContent || '').trim()).toBe('');
    resolveFn({ ok: true, json: async () => SHRINE_RESPONSE } as Response);
    await waitFor(() => expect(screen.getByTestId('sketchfab-viewer-wrap')).toBeTruthy());
  });

  it('19: LiveSim3DBox falls back silently to local iframe when Sketchfab returns empty', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({ ok: true, models: [], bestUid: null }),
    } as Response);

    const { container } = render(
      <MarkdownRenderer content={'```sim_3d\n// title: Unknown Custom Thing\nconsole.log(1);\n```'} theme="dark" />
    );
    await waitFor(() => expect(screen.getByTestId('live-sim-local-iframe')).toBeTruthy());
    expect((container.textContent || '').trim()).toBe('');
  });

  it('20: LiveSim3DBox falls back silently to local iframe on network error', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('offline'));

    const { container } = render(
      <MarkdownRenderer content={'```sim_3d\n// title: Offline Object\nconsole.log(1);\n```'} theme="dark" />
    );
    await waitFor(() => expect(screen.getByTestId('live-sim-local-iframe')).toBeTruthy());
    expect((container.textContent || '').trim()).toBe('');
  });

  it('21: LiveSim3DBox hover-only download button has empty visible text', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => SHRINE_RESPONSE,
    } as Response);

    render(<MarkdownRenderer content={'```sim_3d\n// title: Malevolent Shrine\nconsole.log(1);\n```'} theme="dark" />);
    await waitFor(() => expect(screen.getByTestId('sketchfab-download-btn')).toBeTruthy());
    const btn = screen.getByTestId('sketchfab-download-btn');
    expect((btn.textContent || '').trim()).toBe('');
    expect(btn.parentElement?.className).toContain('opacity-0');
  });

  it('22: MarkdownRenderer ```sketchfab block renders pure model with zero text clutter', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => SHRINE_RESPONSE,
    } as Response);

    const { container } = render(
      <MarkdownRenderer content={'```sketchfab\n{"query":"Malevolent Shrine","sort":"popular","autoLoad":true}\n```'} />
    );
    await waitFor(() => expect(screen.getByTestId('sketchfab-viewer-wrap')).toBeTruthy());
    expect((container.textContent || '').trim()).toBe('');
  });

  // 23-30: Static code hygiene, prompt minimalism, and repository scan
  it('23: Model3DPanel JSX contains zero inline height style and uses dual top+bottom crop', () => {
    const src = readRepoFile('src/components/Model3DPanel.tsx');
    expect(src).toContain('-top-[58px]');
    expect(src).toContain('h-[calc(100%+110px)]');
    expect(src).not.toContain("style={{ height: 'calc(100% + 52px)' }}");
  });

  it('24: MarkdownRenderer JSX contains zero inline height style and uses dual top+bottom crop', () => {
    const src = readRepoFile('src/components/MarkdownRenderer.tsx');
    expect(src).toContain('-top-[58px]');
    expect(src).toContain('h-[calc(100%+110px)]');
    expect(src).not.toContain("style={{ height: 'calc(100% + 52px)' }}");
  });

  it('25: Model3DPanel removes "Đã tự chọn:" UI rendering and thumbnail strip', () => {
    const src = readRepoFile('src/components/Model3DPanel.tsx');
    expect(src).not.toContain('sketchfab-search-bar');
    expect(src).not.toContain('sketchfab-result-');
    expect(src).not.toContain('>Mở Sketchfab<');
  });

  it('26: MarkdownRenderer removes search bar, footer, and thumbnail strip from LiveSim3DBox', () => {
    const src = readRepoFile('src/components/MarkdownRenderer.tsx');
    expect(src).not.toContain('sketchfab-search-bar');
    expect(src).not.toContain('sketchfab-result-');
    expect(src).not.toContain('live-sim-fallback-local-btn');
    expect(src).not.toContain('>Mở Sketchfab<');
  });

  it('27: masterBrainService instructs LLM not to write filler text around Sketchfab block', () => {
    const src = readRepoFile('src/masterBrainService.ts');
    expect(src).toContain('KHÔNG viết thêm lời dẫn dài dòng hay câu hỏi gợi ý');
  });

  it('28: both Sketchfab viewers preserve sandbox security attribute', () => {
    expect(readRepoFile('src/components/Model3DPanel.tsx')).toContain(
      'sandbox="allow-scripts allow-same-origin allow-popups"'
    );
    expect(readRepoFile('src/components/MarkdownRenderer.tsx')).toContain(
      'sandbox="allow-scripts allow-same-origin allow-popups"'
    );
  });

  it('29: .env.example keeps SKETCHFAB_API_TOKEN blank and no hardcoded tokens exist in src/ or api/', () => {
    const line = readRepoFile('.env.example')
      .split(/\r?\n/)
      .find((l) => l.startsWith('SKETCHFAB_API_TOKEN='));
    expect(line).toBe('SKETCHFAB_API_TOKEN=');
    for (const file of [...walkFiles(path.join(ROOT, 'src')), ...walkFiles(path.join(ROOT, 'api'))]) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content).not.toMatch(/SKETCHFAB_API_TOKEN\s*[:=]\s*['"][a-f0-9]{20,}['"]/i);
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
