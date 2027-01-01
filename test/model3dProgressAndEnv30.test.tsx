// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, act, cleanup } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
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

describe('Model3D Progress Box + Bracketed Fence Fix + Sketchfab Env Hygiene (30 tests)', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  // 1-6: Server env & secret safety
  it('01: .env.example declares SKETCHFAB_API_TOKEN placeholder without leaking a secret', () => {
    const exampleRaw = readRepoFile('.env.example');
    const line = exampleRaw.split(/\r?\n/).find((l) => l.startsWith('SKETCHFAB_API_TOKEN='));
    expect(line).toBe('SKETCHFAB_API_TOKEN=');
  });

  it('02: server reads SKETCHFAB_API_TOKEN via process.env only (no Vite client leak)', () => {
    expect(readRepoFile('api/_app.ts')).toContain('process.env.SKETCHFAB_API_TOKEN');
    expect(readRepoFile('src/components/Model3DPanel.tsx')).not.toContain('VITE_SKETCHFAB');
  });

  it('03: .gitignore excludes .env and .env.* while keeping .env.example tracked', () => {
    const gi = readRepoFile('.gitignore');
    expect(gi).toContain('.env');
    expect(gi).toContain('.env.*');
    expect(gi).toContain('!.env.example');
  });

  it('04: no 32-hex Sketchfab token literal is hardcoded in src/components/Model3DPanel.tsx', () => {
    const src = readRepoFile('src/components/Model3DPanel.tsx');
    expect(src).not.toMatch(/Token\s+[a-f0-9]{32}/i);
  });

  it('05: no 32-hex Sketchfab token literal is hardcoded in api/_app.ts', () => {
    const apiSrc = readRepoFile('api/_app.ts');
    expect(apiSrc).not.toMatch(/Token\s+[a-f0-9]{32}/i);
  });

  it('06: api/_app.ts reads SKETCHFAB_API_TOKEN only from process.env on server', () => {
    const apiSrc = readRepoFile('api/_app.ts');
    expect(apiSrc).toContain('process.env.SKETCHFAB_API_TOKEN');
    expect(apiSrc).toContain('Authorization = `Token ${token}`');
    expect(apiSrc).toContain('dotenv.config()');
  });

  // 7-14: Fake bracketed status fence regression (Malevolent Shrine screenshot bug)
  it('07: empty bracketed 3D status fence does not render [ĐANG language badge', () => {
    const md = '```[Đang khởi tạo cấu trúc Malevolent Shrine...]\n```';
    const { container } = render(<MarkdownRenderer content={md} theme="dark" isStreaming={false} />);
    expect(container.textContent).not.toContain('[ĐANG');
  });

  it('08: empty bracketed 3D status fence does not render Copy or Download buttons', () => {
    const md = '```[Đang khởi tạo cấu trúc Malevolent Shrine...]\n```';
    const { container } = render(
      <MarkdownRenderer content={md} theme="dark" isStreaming={false} onApplyFile={vi.fn()} />
    );
    expect(container.textContent).not.toContain('SAO CHÉP');
    expect(container.textContent).not.toContain('CẬP NHẬT');
    expect(container.textContent).not.toContain('TẢI');
  });

  it('09: single-line bracketed status fence renders Model3DProgressBox cleanly', () => {
    const md = '```[Đang khởi tạo cấu trúc Malevolent Shrine...]```';
    render(<MarkdownRenderer content={md} theme="dark" isStreaming={false} />);
    const box = screen.getByTestId('model3d-progress-box');
    expect(box).toBeTruthy();
    expect(box.textContent).toContain('Malevolent Shrine');
    expect(box.textContent).toContain('Sketchfab');
  });

  it('10: bracketed 3D status fence while streaming shows live percent indicator', () => {
    const md = '```[Đang khởi tạo cấu trúc Malevolent Shrine...]```';
    render(<MarkdownRenderer content={md} theme="dark" isStreaming={true} />);
    const pct = screen.getByTestId('model3d-progress-percent');
    expect(pct.textContent).toMatch(/^\d+%$/);
    expect(screen.getByTestId('model3d-progress-bar')).toBeTruthy();
  });

  it('11: non-3D bracketed empty fence renders as subtle plain text without IDE chrome', () => {
    const md = '```[Ghi chú tạm thời...]```';
    const { container } = render(<MarkdownRenderer content={md} theme="dark" isStreaming={false} />);
    expect(container.querySelector('[data-testid="model3d-progress-box"]')).toBeNull();
    expect(container.textContent).toContain('Ghi chú tạm thời...');
    expect(container.textContent).not.toContain('SAO CHÉP');
  });

  it('12: empty prose fence with Vietnamese accents never leaks into code badge', () => {
    const md = '```Đang chuẩn bị dữ liệu\n```';
    const { container } = render(<MarkdownRenderer content={md} theme="dark" isStreaming={false} />);
    expect(container.textContent).not.toContain('Copy');
    expect(container.textContent).toContain('Đang chuẩn bị dữ liệu');
  });

  it('13: closed empty bracketed fence surrounded by prose preserves surrounding paragraphs', () => {
    const md = 'Đoạn mở đầu.\n\n```[Đang khởi tạo cấu trúc Malevolent Shrine...]\n```\n\nĐoạn kết thúc.';
    const { container } = render(<MarkdownRenderer content={md} theme="dark" isStreaming={false} />);
    expect(container.textContent).toContain('Đoạn mở đầu.');
    expect(container.textContent).toContain('Đoạn kết thúc.');
    expect(screen.getByTestId('model3d-progress-box')).toBeTruthy();
  });

  it('14: bracketed status box strips square brackets cleanly from heading', () => {
    const md = '```[Đang khởi tạo cấu trúc Malevolent Shrine...]```';
    render(<MarkdownRenderer content={md} theme="dark" isStreaming={true} />);
    const headingText = screen.getByTestId('model3d-progress-box').textContent || '';
    expect(headingText).not.toContain('[');
    expect(headingText).not.toContain(']');
  });

  // 15-24: Unclosed streaming model3d / sim_3d progress box with % completion
  it('15: unclosed streaming model3d fence renders Model3DProgressBox', () => {
    const md = 'Tôi đang dựng:\n\n```model3d\n{"title":"Malevolent Shrine","category":"architecture"';
    render(<MarkdownRenderer content={md} theme="dark" isStreaming={true} />);
    const box = screen.getByTestId('model3d-progress-box');
    expect(box.textContent).toContain('Malevolent Shrine');
    expect(screen.getByTestId('model3d-progress-bar')).toBeTruthy();
  });

  it('16: unclosed model3d fence displays default title when JSON title has not arrived yet', () => {
    const md = '```model3d\n{"category":"arch';
    render(<MarkdownRenderer content={md} theme="dark" isStreaming={true} />);
    expect(screen.getByTestId('model3d-progress-box').textContent).toContain('Đang tạo mô hình 3D');
  });

  it('17: progress percentage increases as streamed model3d payload grows', () => {
    const shortMd = '```model3d\n{"title":"Shrine","parts":[';
    const { rerender } = render(<MarkdownRenderer content={shortMd} theme="dark" isStreaming={true} />);
    const p1 = Number(screen.getByTestId('model3d-progress-box').getAttribute('data-percent'));

    const longMd =
      '```model3d\n{"title":"Shrine","parts":[' +
      '{"type":"box","pos":[0,1,0],"size":[2,2,2],"color":"#7f1d1d"},'.repeat(16);
    rerender(<MarkdownRenderer content={longMd} theme="dark" isStreaming={true} />);
    const p2 = Number(screen.getByTestId('model3d-progress-box').getAttribute('data-percent'));
    expect(p2).toBeGreaterThan(p1);
  });

  it('18: progress percentage never exceeds 95% before viewer mounts', () => {
    const hugeMd = '```model3d\n{"title":"Big","parts":[' + 'x'.repeat(20000);
    render(<MarkdownRenderer content={hugeMd} theme="dark" isStreaming={true} />);
    const pct = Number(screen.getByTestId('model3d-progress-box').getAttribute('data-percent'));
    expect(pct).toBeLessThanOrEqual(95);
    expect(pct).toBeGreaterThanOrEqual(80);
  });

  it('19: progress bar inline width matches reported percentage', () => {
    const md = '```model3d\n{"title":"Torii Gate","parts":[' + 'a'.repeat(500);
    render(<MarkdownRenderer content={md} theme="dark" isStreaming={true} />);
    const pct = screen.getByTestId('model3d-progress-box').getAttribute('data-percent');
    const bar = screen.getByTestId('model3d-progress-bar') as HTMLDivElement;
    expect(bar.style.width).toBe(`${pct}%`);
  });

  it('20: progress ticks upward smoothly over time via interval without jumping backwards', () => {
    vi.useFakeTimers();
    const md = '```model3d\n{"title":"Katana"';
    render(<MarkdownRenderer content={md} theme="dark" isStreaming={true} />);
    const initial = Number(screen.getByTestId('model3d-progress-box').getAttribute('data-percent'));
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    const later = Number(screen.getByTestId('model3d-progress-box').getAttribute('data-percent'));
    expect(later).toBeGreaterThan(initial);
    expect(later).toBeLessThanOrEqual(95);
  });

  it('21: unclosed sim_3d fence uses Model3DProgressBox instead of plain spinner text', () => {
    const md = '```sim_3d\n// title: Black Hole Shader\nconsole.log(1);';
    render(<MarkdownRenderer content={md} theme="dark" isStreaming={true} />);
    expect(screen.getByTestId('model3d-progress-box').textContent).toContain('Black Hole Shader');
    expect(screen.getByTestId('model3d-progress-bar')).toBeTruthy();
  });

  it('22: unclosed model4d and model5d fences also show Model3DProgressBox without truncating title', () => {
    const { rerender } = render(
      <MarkdownRenderer content={'```model4d\n{"title":"Tesseract"'} theme="dark" isStreaming={true} />
    );
    expect(screen.getByTestId('model3d-progress-box').textContent).toContain('Tesseract');

    rerender(<MarkdownRenderer content={'```model5d\n{"title":"Penteract"'} theme="dark" isStreaming={true} />);
    expect(screen.getByTestId('model3d-progress-box').textContent).toContain('Penteract');
  });

  it('23: light theme renders Model3DProgressBox with light background styling', () => {
    const md = '```model3d\n{"title":"Castle"';
    render(<MarkdownRenderer content={md} theme="light" isStreaming={true} />);
    const box = screen.getByTestId('model3d-progress-box');
    expect(box.className).toContain('bg-zinc-50');
    expect(box.className).toContain('border-zinc-200');
  });

  it('24: dark theme renders Model3DProgressBox with dark minimalist styling', () => {
    const md = '```model3d\n{"title":"Shrine"';
    render(<MarkdownRenderer content={md} theme="dark" isStreaming={true} />);
    const box = screen.getByTestId('model3d-progress-box');
    expect(box.className).toContain('bg-[#0d1016]');
    expect(box.className).toContain('border-white/10');
  });

  // 25-30: Source integrity, prompt guard, and non-regression checks
  it('25: prose before an unclosed model3d fence stays visible above the progress box', () => {
    const md = 'Dựng đền Malevolent Shrine.\n\n```model3d\n{"title":"Malevolent Shrine"';
    const { container } = render(<MarkdownRenderer content={md} theme="dark" isStreaming={true} />);
    expect(container.textContent).toContain('Dựng đền Malevolent Shrine.');
    expect(screen.getByTestId('model3d-progress-box')).toBeTruthy();
  });

  it('26: masterBrainService forbids fake bracketed loading placeholders in 3D prompts', () => {
    const brainSrc = readRepoFile('src/masterBrainService.ts');
    expect(brainSrc).toContain('KHÔNG viết dòng chờ giả trong ngoặc code');
    expect(brainSrc).toContain('Đang khởi tạo');
  });

  it('27: masterBrainService defaults standard 3D objects to sketchfab auto-load block', () => {
    const brainSrc = readRepoFile('src/masterBrainService.ts');
    expect(brainSrc).toContain('```sketchfab');
    expect(brainSrc).toContain('"autoLoad":true');
  });

  it('28: MarkdownRenderer checks part.endsWith for closed fences and validates rawLang regex', () => {
    const src = readRepoFile('src/components/MarkdownRenderer.tsx');
    expect(src).toContain("part.startsWith('```') && part.length >= 6 && part.endsWith('```')");
    expect(src).toContain('const isValidLangToken = /^[a-zA-Z0-9_+#.-]+$/.test(rawLang);');
    expect(src).toContain('Model3DProgressBox');
  });

  it('29: MarkdownRenderer Suspense fallback for Model3DPanel uses Model3DProgressBox at 94%', () => {
    const src = readRepoFile('src/components/MarkdownRenderer.tsx');
    expect(src).toContain('initialPercent={94}');
  });

  it('30: src directory strictly keeps 98 files and no regex lookbehinds', () => {
    const srcFiles = walkFiles(path.join(ROOT, 'src'));
    expect(srcFiles.length).toBe(98);
    for (const file of [...srcFiles, ...walkFiles(path.join(ROOT, 'api'))]) {
      expect(fs.readFileSync(file, 'utf8')).not.toMatch(/\(\?<[=!]/);
    }
  });
});
