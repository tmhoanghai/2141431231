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

const PORSCHE_RESPONSE = {
  ok: true,
  tokenConfigured: true,
  bestUid: '11111111111111111111111111111111',
  models: [
    {
      uid: '11111111111111111111111111111111',
      name: 'Porsche 911 Turbo',
      author: 'Auto3D',
      viewCount: 84000,
      likeCount: 6200,
      thumbnailUrl: 'https://media.sketchfab.com/models/p911.jpg',
      viewerUrl: 'https://sketchfab.com/models/11111111111111111111111111111111',
      embedUrl: 'https://sketchfab.com/models/11111111111111111111111111111111/embed?autostart=1&ui_infos=0&ui_controls=0&ui_settings=0&ui_inspector=0&ui_ar=0&ui_vr=0&ui_help=0&ui_hint=0&ui_watermark=0&ui_watermark_link=0&ui_annotations=0&ui_stop=0',
      isDownloadable: true,
    },
    {
      uid: '22222222222222222222222222222222',
      name: 'Porsche Carrera',
      author: 'Auto3D2',
      viewCount: 19000,
      likeCount: 1500,
      thumbnailUrl: 'https://media.sketchfab.com/models/carrera.jpg',
      viewerUrl: 'https://sketchfab.com/models/22222222222222222222222222222222',
      embedUrl: 'https://sketchfab.com/models/22222222222222222222222222222222/embed?autostart=1&ui_infos=0&ui_controls=0&ui_settings=0&ui_inspector=0&ui_ar=0&ui_vr=0&ui_help=0&ui_hint=0&ui_watermark=0&ui_watermark_link=0&ui_annotations=0&ui_stop=0',
      isDownloadable: true,
    },
  ],
};

describe('Minimalist TheMaster 3D Bar + Direct Auto-Show Search (30 tests)', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  // 1-10: Minimalist TheMaster toolbar (no Sketchfab toggle, no cluttered tools)
  it('01: displays TheMaster label in top bar', () => {
    render(<Model3DPanel config='{"title":"Porsche 911","category":"shape_4d","model4d":{"shape":"tesseract"}}' />);
    expect(screen.getByTestId('themaster-3d-bar').textContent).toContain('TheMaster');
  });

  it('02: removes Sketchfab toggle button from Model3DPanel', () => {
    const { queryByTestId } = render(
      <Model3DPanel config='{"title":"Porsche 911","category":"shape_4d","model4d":{"shape":"tesseract"}}' />
    );
    expect(queryByTestId('sketchfab-toggle-btn')).toBeNull();
  });

  it('03: removes Wireframe switch from top bar', () => {
    const { queryByRole } = render(
      <Model3DPanel config='{"title":"Porsche 911","category":"shape_4d","model4d":{"shape":"tesseract"}}' />
    );
    expect(queryByRole('switch', { name: 'Wireframe Toggle' })).toBeNull();
  });

  it('04: removes Physics, Materials, Lighting, OBJ, and Reset clutter buttons from top bar', () => {
    render(<Model3DPanel config='{"title":"Porsche 911","category":"shape_4d","model4d":{"shape":"tesseract"}}' />);
    const barText = screen.getByTestId('themaster-3d-bar').textContent || '';
    expect(barText).not.toContain('Physics');
    expect(barText).not.toContain('OBJ');
    expect(barText).not.toContain('Vật liệu');
    expect(barText).not.toContain('Ánh sáng');
    expect(barText).not.toContain('Sketchfab');
  });

  it('05: keeps compact search input immediately visible inside TheMaster bar', () => {
    render(<Model3DPanel config='{"title":"Porsche 911","category":"shape_4d","model4d":{"shape":"tesseract"}}' />);
    const input = screen.getByTestId('sketchfab-search-input') as HTMLInputElement;
    expect(input.placeholder).toContain('Tìm model 3D');
    expect(input.value).toBe('Porsche 911');
  });

  it('06: renders concise Tìm submit button inside TheMaster bar', () => {
    render(<Model3DPanel config='{"title":"Porsche 911","category":"shape_4d","model4d":{"shape":"tesseract"}}' />);
    const btn = screen.getByTestId('sketchfab-search-submit');
    expect(btn.textContent).toContain('Tìm');
  });

  it('07: keeps fullscreen toggle accessible in TheMaster bar', () => {
    const { container } = render(
      <Model3DPanel config='{"title":"Porsche 911","category":"shape_4d","model4d":{"shape":"tesseract"}}' />
    );
    expect(container.querySelector('[data-testid="themaster-3d-bar"] button[aria-label]')).toBeTruthy();
  });

  it('08: removes sort dropdown clutter from TheMaster bar', () => {
    const { container } = render(
      <Model3DPanel config='{"title":"Porsche 911","category":"shape_4d","model4d":{"shape":"tesseract"}}' />
    );
    expect(container.querySelector('[data-testid="themaster-3d-bar"] select')).toBeNull();
  });

  it('09: LiveSim3DBox no longer renders a Sketchfab button', () => {
    const { queryByTestId } = render(
      <MarkdownRenderer content={'```sim_3d\n// title: Demo\nconsole.log(1);\n```'} theme="dark" />
    );
    expect(queryByTestId('live-sim-sketchfab-btn')).toBeNull();
  });

  it('10: top bar adapts cleanly to light theme without API key inputs', () => {
    const { container } = render(
      <Model3DPanel config='{"title":"Car","category":"shape_4d","model4d":{"shape":"tesseract"}}' theme="light" />
    );
    expect(container.querySelector('input[type="password"]')).toBeNull();
    expect(screen.getByTestId('themaster-3d-bar')).toBeTruthy();
  });

  // 11-20: Direct auto-show Sketchfab & custom user search
  it('11: standard 3D model automatically searches & displays Sketchfab model immediately', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => PORSCHE_RESPONSE,
    } as Response);

    render(<Model3DPanel config='{"title":"Porsche 911","parts":[]}' theme="dark" />);
    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByTestId('sketchfab-viewer-wrap')).toBeTruthy());
    expect(screen.getByTestId('themaster-3d-bar').textContent).toContain('Porsche 911 Turbo');
  });

  it('12: auto-loaded iframe includes hidden Sketchfab toolbar params', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => PORSCHE_RESPONSE,
    } as Response);

    render(<Model3DPanel config='{"title":"Porsche 911","parts":[]}' theme="dark" />);
    await waitFor(() => expect(screen.getByTestId('sketchfab-viewer-wrap')).toBeTruthy());
    const src = screen.getByTestId('sketchfab-viewer-wrap').querySelector('iframe')?.getAttribute('src') || '';
    expect(src).toContain('ui_controls=0');
    expect(src).toContain('ui_settings=0');
    expect(src).toContain('ui_watermark=0');
    expect(src).toContain('ui_ar=0');
    expect(src).toContain('ui_vr=0');
  });

  it('13: user typing a new query and pressing Enter fetches that exact model', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => PORSCHE_RESPONSE,
    } as Response);

    render(<Model3DPanel config='{"title":"Initial","category":"shape_4d","model4d":{"shape":"tesseract"}}' />);
    const input = screen.getByTestId('sketchfab-search-input');
    fireEvent.change(input, { target: { value: 'RX-7 Veilside' } });
    fireEvent.submit(screen.getByTestId('sketchfab-search-bar'));

    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
    expect(String(fetchSpy.mock.calls[0][0])).toContain('RX-7+Veilside');
  });

  it('14: clicking thumbnail switches embedded 3D model instantaneously', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => PORSCHE_RESPONSE,
    } as Response);

    render(<Model3DPanel config='{"title":"Porsche 911","parts":[]}' />);
    await waitFor(() => expect(screen.getByTestId('sketchfab-viewer-wrap')).toBeTruthy());
    fireEvent.click(screen.getByTestId('sketchfab-result-22222222222222222222222222222222'));
    const src = screen.getByTestId('sketchfab-viewer-wrap').querySelector('iframe')?.getAttribute('src') || '';
    expect(src).toContain('22222222222222222222222222222222');
  });

  it('15: download GLB button remains available inside Sketchfab viewer footer', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => PORSCHE_RESPONSE,
    } as Response);

    render(<Model3DPanel config='{"title":"Porsche 911","parts":[]}' />);
    await waitFor(() => expect(screen.getByTestId('sketchfab-download-btn')).toBeTruthy());
  });

  it('16: empty search submission displays validation error cleanly', () => {
    render(<Model3DPanel config='{"title":"","category":"shape_4d","model4d":{"shape":"tesseract"}}' />);
    fireEvent.change(screen.getByTestId('sketchfab-search-input'), { target: { value: '   ' } });
    fireEvent.click(screen.getByTestId('sketchfab-search-submit'));
    expect(document.body.textContent).toContain('Nhập từ khóa cần tìm model 3D.');
  });

  it('17: galaxy_3d, universe_3d, nation_3d, shape_4d, shape_5d remain local by default', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const localConfigs = [
      '{"title":"Milky Way","category":"galaxy_3d","galaxy3d":{"variant":"milky_way"}}',
      '{"title":"Universe","category":"universe_3d","universe3d":{"clusterCount":5}}',
      '{"title":"Vietnam","category":"nation_3d","nation3d":{"countryKey":"vietnam"}}',
      '{"title":"Tesseract","category":"shape_4d","model4d":{"shape":"tesseract"}}',
      '{"title":"Penteract","category":"shape_5d","model5d":{"shape":"penteract"}}',
    ];
    for (const cfg of localConfigs) {
      const { unmount } = render(<Model3DPanel config={cfg} />);
      unmount();
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('18: searching from a local shape_4d card cleanly switches into Sketchfab viewer', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => PORSCHE_RESPONSE,
    } as Response);

    render(<Model3DPanel config='{"title":"Tesseract","category":"shape_4d","model4d":{"shape":"tesseract"}}' />);
    fireEvent.change(screen.getByTestId('sketchfab-search-input'), { target: { value: 'Porsche' } });
    fireEvent.click(screen.getByTestId('sketchfab-search-submit'));
    await waitFor(() => expect(screen.getByTestId('sketchfab-viewer-wrap')).toBeTruthy());
  });

  it('19: MarkdownRenderer ```model3d architecture block auto-loads Sketchfab immediately', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => PORSCHE_RESPONSE,
    } as Response);

    render(<MarkdownRenderer content={'```model3d\n{"title":"Malevolent Shrine","category":"architecture","parts":[]}\n```'} />);
    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
    expect(String(fetchSpy.mock.calls[0][0])).toContain('Malevolent+Shrine');
  });

  it('20: footer displays model creator, view count, and like count cleanly', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => PORSCHE_RESPONSE,
    } as Response);

    render(<Model3DPanel config='{"title":"Porsche 911","parts":[]}' />);
    await waitFor(() => expect(screen.getByTestId('sketchfab-viewer-wrap')).toBeTruthy());
    const text = screen.getByTestId('sketchfab-viewer-wrap').textContent || '';
    expect(text).toContain('Auto3D');
    expect(text).toContain('84.0k xem');
    expect(text).toContain('6.2k thích');
  });

  // 21-30: Server embed URL hygiene, prompt defaults, and repo invariants
  it('21: api/_app.ts embedUrl includes ui_infos=0', () => {
    expect(readRepoFile('api/_app.ts')).toContain('ui_infos=0');
  });

  it('22: api/_app.ts embedUrl includes ui_controls=0 and ui_settings=0', () => {
    const src = readRepoFile('api/_app.ts');
    expect(src).toContain('ui_controls=0');
    expect(src).toContain('ui_settings=0');
  });

  it('23: api/_app.ts embedUrl includes ui_inspector=0 and ui_help=0 and ui_hint=0', () => {
    const src = readRepoFile('api/_app.ts');
    expect(src).toContain('ui_inspector=0');
    expect(src).toContain('ui_help=0');
    expect(src).toContain('ui_hint=0');
  });

  it('24: api/_app.ts embedUrl includes ui_watermark=0 and ui_annotations=0 and ui_stop=0', () => {
    const src = readRepoFile('api/_app.ts');
    expect(src).toContain('ui_watermark=0');
    expect(src).toContain('ui_annotations=0');
    expect(src).toContain('ui_stop=0');
  });

  it('25: masterBrainService defaults standard 3D object/vehicle/anime requests straight to ```sketchfab', () => {
    const src = readRepoFile('src/masterBrainService.ts');
    expect(src).toContain('ưu tiên xuất THẲNG khối');
    expect(src).toContain('Porsche');
    expect(src).toContain('Malevolent Shrine');
  });

  it('26: Model3DPanel source has zero sketchfab-toggle-btn references', () => {
    expect(readRepoFile('src/components/Model3DPanel.tsx')).not.toContain('sketchfab-toggle-btn');
  });

  it('27: MarkdownRenderer source has zero live-sim-sketchfab-btn references', () => {
    expect(readRepoFile('src/components/MarkdownRenderer.tsx')).not.toContain('live-sim-sketchfab-btn');
  });

  it('28: Sketchfab iframe stays sandboxed with allow-scripts allow-same-origin allow-popups', () => {
    expect(readRepoFile('src/components/Model3DPanel.tsx')).toContain(
      'sandbox="allow-scripts allow-same-origin allow-popups"'
    );
  });

  it('29: .env.example keeps SKETCHFAB_API_TOKEN blank and server reads process.env', () => {
    const exampleRaw = readRepoFile('.env.example');
    const exLine = exampleRaw.split(/\r?\n/).find((l) => l.startsWith('SKETCHFAB_API_TOKEN='));
    expect(exLine).toBe('SKETCHFAB_API_TOKEN=');
    expect(readRepoFile('api/_app.ts')).toContain('process.env.SKETCHFAB_API_TOKEN');
  });

  it('30: src directory strictly keeps 98 files and zero regex lookbehinds', () => {
    const srcFiles = walkFiles(path.join(ROOT, 'src'));
    expect(srcFiles.length).toBe(98);
    for (const file of [...srcFiles, ...walkFiles(path.join(ROOT, 'api'))]) {
      expect(fs.readFileSync(file, 'utf8')).not.toMatch(/\(\?<[=!]/);
    }
  });
});
