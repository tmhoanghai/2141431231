// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import MarkdownRenderer, { isStandaloneThreeJsHtml } from '../src/components/MarkdownRenderer';

const readSrc = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

function countFilesRecursive(dir: string): number {
  let count = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) count += countFilesRecursive(full);
    else count += 1;
  }
  return count;
}

const THREE_HTML_IMPORTMAP = `<!DOCTYPE html>
<html lang="vi">
<head><title>Nhân vật 3D</title></head>
<body>
<script type="module">
  import * as THREE from 'three';
  const scene = new THREE.Scene();
  const renderer = new THREE.WebGLRenderer();
</script>
</body>
</html>`;

const THREE_HTML_CDN = `<!DOCTYPE html>
<html>
<head>
  <script src="https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.min.js"></script>
</head>
<body><script>const s = new THREE.Scene();</script></body>
</html>`;

const THREE_HTML_UNPKG = `<!DOCTYPE html>
<html><head><script src="https://unpkg.com/three/build/three.module.js"></script></head><body></body></html>`;

const THREE_HTML_ESM = `<!DOCTYPE html>
<html><body><script type="module">import * as THREE from 'https://esm.sh/three@0.168.0';</script></body></html>`;

const PLAIN_HTML_PAGE = `<!DOCTYPE html>
<html lang="vi">
<head><title>Trang chủ</title></head>
<body><h1>Xin chào thế giới</h1></body>
</html>`;

describe('Auto-render Three.js HTML as Live 3D View & Block Raw HTML on 3D Draw (30 tests)', () => {
  // 01-12: isStandaloneThreeJsHtml detection
  it('01. detects import-from-three standalone HTML', () => {
    expect(isStandaloneThreeJsHtml(THREE_HTML_IMPORTMAP)).toBe(true);
  });

  it('02. detects jsdelivr three.min.js standalone HTML', () => {
    expect(isStandaloneThreeJsHtml(THREE_HTML_CDN)).toBe(true);
  });

  it('03. detects unpkg three.module.js standalone HTML', () => {
    expect(isStandaloneThreeJsHtml(THREE_HTML_UNPKG)).toBe(true);
  });

  it('04. detects esm.sh three standalone HTML', () => {
    expect(isStandaloneThreeJsHtml(THREE_HTML_ESM)).toBe(true);
  });

  it('05. detects HTML starting with <html (no doctype) using THREE.WebGLRenderer', () => {
    expect(
      isStandaloneThreeJsHtml('<html><body><script>new THREE.WebGLRenderer()</script></body></html>')
    ).toBe(true);
  });

  it('06. detects leading whitespace before <!DOCTYPE html>', () => {
    expect(isStandaloneThreeJsHtml(`\n  ${THREE_HTML_IMPORTMAP}`)).toBe(true);
  });

  it('07. detects double-quoted from "three"', () => {
    expect(
      isStandaloneThreeJsHtml('<!DOCTYPE html><html><script>import * as THREE from "three";</script></html>')
    ).toBe(true);
  });

  it('08. rejects plain landing HTML page with no Three.js', () => {
    expect(isStandaloneThreeJsHtml(PLAIN_HTML_PAGE)).toBe(false);
  });

  it('09. rejects empty string', () => {
    expect(isStandaloneThreeJsHtml('')).toBe(false);
  });

  it('10. rejects raw JS snippet without HTML wrapper', () => {
    expect(isStandaloneThreeJsHtml('const scene = new THREE.Scene();')).toBe(false);
  });

  it('11. rejects JSON payload even if it mentions THREE.Scene', () => {
    expect(isStandaloneThreeJsHtml('{"note":"new THREE.Scene()"}')).toBe(false);
  });

  it('12. rejects SVG graphic snippet', () => {
    expect(isStandaloneThreeJsHtml('<svg><circle r="10"/></svg>')).toBe(false);
  });

  // 13-19: MarkdownRenderer live 3D rendering vs normal HTML code block
  it('13. renders ```html Three.js block directly as LiveSim3DBox iframe', () => {
    const md = `Mô hình 3D:\n\n\`\`\`html\n${THREE_HTML_IMPORTMAP}\n\`\`\``;
    const { container } = render(<MarkdownRenderer content={md} theme="dark" />);
    const iframe = container.querySelector('iframe');
    expect(iframe).not.toBeNull();
    expect(iframe?.getAttribute('title')).toContain('Nhân vật 3D');
  });

  it('14. renders FILENAME: index.html + ```html Three.js block directly as LiveSim3DBox', () => {
    const md = `FILENAME: index.html\n\`\`\`html\n${THREE_HTML_CDN}\n\`\`\``;
    const { container } = render(<MarkdownRenderer content={md} theme="dark" />);
    expect(container.querySelector('iframe')).not.toBeNull();
  });

  it('15. renders ```html:index.html Three.js block directly as LiveSim3DBox', () => {
    const md = `\`\`\`html:index.html\n${THREE_HTML_IMPORTMAP}\n\`\`\``;
    const { container } = render(<MarkdownRenderer content={md} theme="dark" />);
    expect(container.querySelector('iframe')).not.toBeNull();
  });

  it('16. keeps toggle-source button inside LiveSim3DBox so user can inspect code on demand', () => {
    const md = `\`\`\`html\n${THREE_HTML_IMPORTMAP}\n\`\`\``;
    const { container } = render(<MarkdownRenderer content={md} theme="dark" />);
    expect(container.querySelector('button[title="Xem mã mô phỏng"]')).not.toBeNull();
  });

  it('17. keeps plain non-Three.js ```html page as a regular code block (no auto iframe)', () => {
    const md = `\`\`\`html\n${PLAIN_HTML_PAGE}\n\`\`\``;
    const { container } = render(<MarkdownRenderer content={md} theme="dark" />);
    expect(container.querySelector('iframe')).toBeNull();
    expect(container.textContent).toContain('Xin chào thế giới');
  });

  it('18. keeps custom-named Three.js HTML file (FILENAME: scene.html) as a code block', () => {
    const md = `FILENAME: scene.html\n\`\`\`html\n${THREE_HTML_IMPORTMAP}\n\`\`\``;
    const { container } = render(<MarkdownRenderer content={md} theme="dark" />);
    expect(container.querySelector('iframe')).toBeNull();
  });

  it('19. keeps Three.js HTML as a code block inside multi-file workspace context', () => {
    const md = `\`\`\`html\n${THREE_HTML_IMPORTMAP}\n\`\`\``;
    const { container } = render(
      <MarkdownRenderer
        content={md}
        theme="dark"
        workspaceFiles={[
          { name: 'app.js', path: 'app.js', content: 'console.log(1);', mimeType: 'text/javascript', size: 15 },
        ]}
      />
    );
    expect(container.querySelector('iframe')).toBeNull();
  });

  // 20-21: Streaming unclosed ```html Three.js block
  it('20. intercepts unclosed streaming ```html Three.js block into pending LiveSim3DBox', () => {
    const md = `Đang vẽ...\n\n\`\`\`html\n<!DOCTYPE html>\n<html><script type="module">import * as THREE from 'three';`;
    const { container } = render(<MarkdownRenderer content={md} theme="dark" isStreaming={true} />);
    expect(container.textContent).toContain('Đang dựng mô phỏng 3D tương tác...');
  });

  it('21. does not hijack unclosed streaming plain HTML page', () => {
    const md = `\`\`\`html\n<!DOCTYPE html>\n<html><body><h1>Hello</h1>`;
    const { container } = render(<MarkdownRenderer content={md} theme="dark" isStreaming={true} />);
    expect(container.textContent).not.toContain('Đang dựng mô phỏng 3D tương tác...');
  });

  // 22-25: Prompt rules in neuralBridge.ts
  it('22. neuralBridge.ts explicitly forbids raw ```html / index.html when asked to draw 3D', () => {
    const code = readSrc('src/lib/neuralBridge.ts');
    expect(code).toContain('TUYỆT ĐỐI KHÔNG xuất \\`\\`\\`html / \\`FILENAME: index.html\\`');
  });

  it('23. neuralBridge.ts still prioritizes ```model3d and ```sim_3d for 3D drawings', () => {
    const code = readSrc('src/lib/neuralBridge.ts');
    expect(code).toContain('ƯU TIÊN DỰNG KHỐI 3D BẰNG THREE.JS');
    expect(code).toContain('model3d');
    expect(code).toContain('sim_3d');
  });

  it('24. neuralBridge.ts preserves TMkingreal and has no leaked vendor names', () => {
    const code = readSrc('src/lib/neuralBridge.ts');
    expect(code).toContain('TMkingreal');
    expect(code).not.toContain('GEMINI_API_KEY');
    expect(code).not.toContain('OpenAI');
    expect(code).not.toContain('Anthropic');
  });

  // 25-27: Prompt rules in masterBrainService.ts
  it('25. masterBrainService.ts explicitly forbids ```html and FILENAME: index.html in 3D hint', () => {
    const code = readSrc('src/masterBrainService.ts');
    expect(code).toContain('KHÔNG xuất \\`\\`\\`html');
    expect(code).toContain('KHÔNG xuất \\`FILENAME: index.html\\`');
  });

  it('26. masterBrainService.ts directs custom shader scenes to ```sim_3d instead of ```html', () => {
    const code = readSrc('src/masterBrainService.ts');
    expect(code).toContain('dùng thẻ \\`\\`\\`sim_3d ... \\`\\`\\` (KHÔNG dùng \\`\\`\\`html)');
  });

  it('27. masterBrainService.ts keeps model3d examples intact', () => {
    const code = readSrc('src/masterBrainService.ts');
    expect(code).toContain('"category":"galaxy_3d"');
    expect(code).toContain('"category":"shape_4d"');
    expect(code).toContain('"category":"shape_5d"');
  });

  // 28-30: Source hygiene & file count
  it('28. MarkdownRenderer.tsx exports isStandaloneThreeJsHtml and preserves LiveSim3DBox', () => {
    const code = readSrc('src/components/MarkdownRenderer.tsx');
    expect(code).toContain('export function isStandaloneThreeJsHtml');
    expect(code).toContain('isAutoThreeHtmlSim');
    expect(code).toContain('<LiveSim3DBox');
  });

  it('29. MarkdownRenderer.tsx has no regex lookbehinds added in our patch', () => {
    const code = readSrc('src/components/MarkdownRenderer.tsx');
    expect(code).not.toMatch(/isStandaloneThreeJsHtml[\s\S]{0,400}\(\?</);
  });

  it('30. keeps src/ strictly at 98 files', () => {
    expect(countFilesRecursive(path.join(process.cwd(), 'src'))).toBe(98);
  });
});
