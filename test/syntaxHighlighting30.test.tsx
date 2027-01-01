/** @vitest-environment jsdom */
import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { render } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';

import LazySyntaxHighlighter, {
  normalizeSyntaxLanguage,
} from '../src/components/LazySyntaxHighlighter';
import MarkdownRenderer from '../src/components/MarkdownRenderer';
import { Language, Theme } from '../src/types';
import { UI_TRANSLATIONS } from '../src/constants';

const rootDir = path.resolve(__dirname, '..');
const highlighterSrc = fs.readFileSync(
  path.join(rootDir, 'src/components/LazySyntaxHighlighter.tsx'),
  'utf8'
);
const markdownSrc = fs.readFileSync(
  path.join(rootDir, 'src/components/MarkdownRenderer.tsx'),
  'utf8'
);
const viteConfigSrc = fs.readFileSync(
  path.join(rootDir, 'vite.config.ts'),
  'utf8'
);

const FREEFIRE_MINI_SNIPPET = `import pygame
import random
import math

# Khởi tạo Pygame
pygame.init()

# Cấu hình màn hình
WIDTH, HEIGHT = 800, 600`;

function renderHighlight(
  code: string,
  language: string,
  opts: { appTheme?: string; showLineNumbers?: boolean; lineNumberStyle?: React.CSSProperties; customStyle?: React.CSSProperties } = {}
): string {
  return renderToStaticMarkup(
    React.createElement(LazySyntaxHighlighter, {
      code,
      language,
      appTheme: opts.appTheme ?? 'dark',
      showLineNumbers: opts.showLineNumbers,
      lineNumberStyle: opts.lineNumberStyle,
      customStyle: opts.customStyle,
    })
  );
}

describe('Syntax highlighting & PrismLight 30-test verification', () => {
  it('T01: LazySyntaxHighlighter imports PrismLight directly (no 499-chunk refractor/all barrel)', () => {
    expect(highlighterSrc).toContain("from 'react-syntax-highlighter/dist/esm/prism-light'");
    expect(highlighterSrc).not.toContain("from 'react-syntax-highlighter';");
  });

  it('T02: LazySyntaxHighlighter imports vsc-dark-plus directly (no full styles barrel)', () => {
    expect(highlighterSrc).toContain("from 'react-syntax-highlighter/dist/esm/styles/prism/vsc-dark-plus'");
    expect(highlighterSrc).not.toContain("from 'react-syntax-highlighter/dist/esm/styles/prism';");
  });

  it('T03: vite.config.ts pre-bundles prism-light and vsc-dark-plus instead of full barrels', () => {
    expect(viteConfigSrc).toContain("'react-syntax-highlighter/dist/esm/prism-light'");
    expect(viteConfigSrc).toContain("'react-syntax-highlighter/dist/esm/styles/prism/vsc-dark-plus'");
    expect(viteConfigSrc).not.toContain("'react-syntax-highlighter',");
  });

  it('T04: Exact freefire_mini.py snippet renders blue keywords, italic comments, numbers, and line numbers', () => {
    const html = renderHighlight(`${FREEFIRE_MINI_SNIPPET}\ndef main():\n    return True`, 'python', {
      lineNumberStyle: { borderRight: '1px solid #222222', color: '#555555' },
    });
    expect(html).toContain('color:#60a5fa'); // import / def / return
    expect(html).toContain('color:#71717a'); // # Khởi tạo Pygame
    expect(html).toContain('color:#facc15'); // main function
    expect(html).toContain('color:#b5cea8'); // 800, 600
    expect(html).toContain('user-select:none');
    expect(html).toContain('border-right:1px solid #222222');
  });

  it('T05: Line numbers stay upright (font-style:normal) and do not inherit comment italic', () => {
    const html = renderHighlight('import os\n# comment\nx = 1', 'python', {
      lineNumberStyle: { color: '#555555' },
    });
    const lineNumMatch = html.match(/<span style="([^"]*user-select:none[^"]*)">1<\/span>/);
    expect(lineNumMatch).not.toBeNull();
    expect(lineNumMatch![1]).toContain('font-style:normal');
    expect(lineNumMatch![1]).not.toContain('italic');
    expect(lineNumMatch![1]).toContain('color:#555555');
  });

  it('T06: Python aliases (py, py3, python3, pyw) normalize to python and highlight properly', () => {
    for (const alias of ['py', 'py3', 'python3', 'pyw', 'PYTHON']) {
      expect(normalizeSyntaxLanguage(alias)).toBe('python');
      const html = renderHighlight('def hello(x):\n    return "ok"', alias);
      expect(html).toContain('color:#60a5fa');
      expect(html).toContain('color:#fb923c');
    }
  });

  it('T07: JavaScript and aliases (js, mjs, cjs) highlight keywords, strings, and functions', () => {
    for (const alias of ['javascript', 'js', 'mjs', 'cjs']) {
      expect(normalizeSyntaxLanguage(alias)).toBe('javascript');
    }
    const html = renderHighlight('const greet = (n) => console.log("hi " + n);', 'js');
    expect(html).toContain('color:#60a5fa');
    expect(html).toContain('color:#fb923c');
    expect(html).toContain('color:#facc15');
  });

  it('T08: JSX highlights tags and JS expressions', () => {
    const html = renderHighlight('export const App = () => <div className="a">Hello</div>;', 'jsx');
    expect(html).toContain('color:#60a5fa');
    expect(html).toContain('color:#ce9178');
    expect(html).toContain('color:#569cd6');
    expect(html).toContain('class="token');
  });

  it('T09: TypeScript and aliases (ts, mts, cts) highlight types and keywords', () => {
    for (const alias of ['typescript', 'ts', 'mts', 'cts']) {
      expect(normalizeSyntaxLanguage(alias)).toBe('typescript');
    }
    const html = renderHighlight('interface User { name: string; age: number; }', 'ts');
    expect(html).toContain('color:#60a5fa');
    expect(html).toContain('class="token');
  });

  it('T10: TSX highlights React component syntax cleanly', () => {
    const html = renderHighlight('const Btn: React.FC = () => <button>Go</button>;', 'tsx');
    expect(html).toContain('color:#60a5fa');
    expect(html).toContain('class="token');
  });

  it('T11: HTML, XML, SVG, Vue normalize to markup and render colored tags', () => {
    for (const alias of ['html', 'html5', 'htm', 'xml', 'svg', 'vue']) {
      expect(normalizeSyntaxLanguage(alias)).toBe('markup');
    }
    const html = renderHighlight('<div class="card"><span>Hi</span></div>', 'html');
    expect(html).toContain('class="token');
    expect(html).toContain('color:');
  });

  it('T12: CSS and SCSS highlight selectors and properties', () => {
    const cssHtml = renderHighlight('.box { color: #fff; font-size: 14px; }', 'css');
    const scssHtml = renderHighlight('$c: #fff; .box { color: $c; }', 'scss');
    expect(cssHtml).toContain('class="token');
    expect(scssHtml).toContain('class="token');
  });

  it('T13: JSON highlights keys, strings, numbers, and booleans', () => {
    const html = renderHighlight('{"ok": true, "count": 42, "name": "tm"}', 'json');
    expect(html).toContain('color:#fb923c');
    expect(html).toContain('color:#b5cea8');
  });

  it('T14: Bash and shell aliases (sh, zsh, console) highlight commands and comments', () => {
    for (const alias of ['bash', 'sh', 'shell', 'zsh', 'console']) {
      expect(normalizeSyntaxLanguage(alias)).toBe('bash');
    }
    const html = renderHighlight('# install\nnpm install --save-dev vitest', 'sh');
    expect(html).toContain('color:#71717a');
    expect(html).toContain('class="token');
  });

  it('T15: C and C++ aliases (cpp, c++, h, hpp) highlight #include and code', () => {
    expect(normalizeSyntaxLanguage('c++')).toBe('cpp');
    expect(normalizeSyntaxLanguage('hpp')).toBe('cpp');
    expect(normalizeSyntaxLanguage('h')).toBe('c');
    const html = renderHighlight('#include <iostream>\nint main() { return 0; }', 'c++');
    expect(html).toContain('color:#60a5fa');
    expect(html).toContain('color:#facc15');
    expect(html).toContain('color:#b5cea8');
  });

  it('T16: Arduino (ino) highlights setup/loop sketch', () => {
    expect(normalizeSyntaxLanguage('ino')).toBe('arduino');
    const html = renderHighlight('void setup() { pinMode(13, OUTPUT); }', 'ino');
    expect(html).toContain('color:#60a5fa');
    expect(html).toContain('color:#facc15');
  });

  it('T17: C# (cs, c#) highlights classes and methods', () => {
    expect(normalizeSyntaxLanguage('c#')).toBe('csharp');
    expect(normalizeSyntaxLanguage('cs')).toBe('csharp');
    const html = renderHighlight('public class Game { int Score = 10; }', 'c#');
    expect(html).toContain('color:#60a5fa');
    expect(html).toContain('color:#b5cea8');
  });

  it('T18: Java, Go, and Rust highlight keywords and strings', () => {
    const javaHtml = renderHighlight('public static void main(String[] args) {}', 'java');
    const goHtml = renderHighlight('package main\nfunc main() { println("hi") }', 'golang');
    const rustHtml = renderHighlight('fn main() { let x: i32 = 5; }', 'rs');
    expect(javaHtml).toContain('color:#60a5fa');
    expect(goHtml).toContain('color:#60a5fa');
    expect(rustHtml).toContain('color:#60a5fa');
  });

  it('T19: PHP, Ruby, Swift, Kotlin highlight cleanly', () => {
    expect(renderHighlight('<?php $x = "hi"; ?>', 'php')).toContain('color:#fb923c');
    expect(renderHighlight('def hi; puts "ok"; end', 'rb')).toContain('color:#60a5fa');
    expect(renderHighlight('let name: String = "TM"', 'swift')).toContain('color:#fb923c');
    expect(renderHighlight('fun main() { println("ok") }', 'kt')).toContain('color:#60a5fa');
  });

  it('T20: SQL aliases (sql, postgres, mysql, sqlite) highlight queries', () => {
    for (const alias of ['sql', 'postgres', 'postgresql', 'mysql', 'sqlite']) {
      expect(normalizeSyntaxLanguage(alias)).toBe('sql');
    }
    const html = renderHighlight('SELECT id, name FROM users WHERE age > 18;', 'postgres');
    expect(html).toContain('color:#60a5fa');
    expect(html).toContain('color:#b5cea8');
  });

  it('T21: YAML, TOML, Markdown, Dockerfile, GraphQL highlight cleanly', () => {
    expect(normalizeSyntaxLanguage('yml')).toBe('yaml');
    expect(normalizeSyntaxLanguage('md')).toBe('markdown');
    expect(normalizeSyntaxLanguage('dockerfile')).toBe('docker');
    expect(normalizeSyntaxLanguage('gql')).toBe('graphql');
    expect(renderHighlight('name: test\nport: 3000', 'yml')).toContain('color:#b5cea8');
    expect(renderHighlight('FROM node:20-alpine\nRUN npm ci', 'dockerfile')).toContain('color:#60a5fa');
  });

  it('T22: Lua, Dart, R, PowerShell, Batch, INI/env highlight cleanly', () => {
    expect(renderHighlight('local x = 42\nprint("hi")', 'lua')).toContain('color:#b5cea8');
    expect(renderHighlight('void main() => print("hi");', 'dart')).toContain('color:#fb923c');
    expect(renderHighlight('Write-Host "ok"', 'ps1')).toContain('color:#fb923c');
    expect(renderHighlight('@echo off\necho hi', 'bat')).toContain('color:#60a5fa');
    expect(renderHighlight('PORT=3000\nHOST=localhost', 'env')).toContain('class="token');
  });

  it('T23: Unknown or empty language safely normalizes to text without throwing', () => {
    expect(normalizeSyntaxLanguage('')).toBe('text');
    expect(normalizeSyntaxLanguage('unknownlangxyz')).toBe('text');
    expect(normalizeSyntaxLanguage('plaintext')).toBe('text');
    expect(normalizeSyntaxLanguage('txt')).toBe('text');
    const html = renderHighlight('just plain text', 'unknownlangxyz');
    expect(html).toContain('just plain text');
  });

  it('T24: showLineNumbers={false} omits line number spans while default includes them', () => {
    const withLines = renderHighlight('a = 1\nb = 2', 'python');
    const withoutLines = renderHighlight('a = 1\nb = 2', 'python', { showLineNumbers: false });
    expect(withLines).toContain('user-select:none');
    expect(withoutLines).not.toContain('user-select:none');
  });

  it('T25: All appTheme presets (dark, matrix, cyberpunk, light, unknown) render distinct valid styles', () => {
    const dark = renderHighlight('import x', 'python', { appTheme: 'dark' });
    const matrix = renderHighlight('import x', 'python', { appTheme: 'matrix' });
    const cyberpunk = renderHighlight('import x', 'python', { appTheme: 'cyberpunk' });
    const light = renderHighlight('import x', 'python', { appTheme: 'light' });
    const unknown = renderHighlight('import x', 'python', { appTheme: 'unknown' });
    expect(dark).toContain('color:#60a5fa');
    expect(matrix).toContain('color:#00ff00');
    expect(cyberpunk).toContain('color:#fdf500');
    expect(light).toContain('color:#60a5fa');
    expect(unknown).toContain('color:#60a5fa');
  });

  it('T26: Background stays transparent and all code uses JetBrains Mono across themes', () => {
    const html = renderHighlight('import math', 'python');
    expect(html).toContain('background:transparent');
    expect(html).not.toContain('background:#1e1e1e');
    expect(html).toContain('JetBrains Mono');

    const indexHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
    const indexCss = fs.readFileSync(path.join(rootDir, 'src/index.css'), 'utf8');
    expect(indexHtml).toContain('JetBrains+Mono');
    expect(indexHtml).toContain("font-family: 'JetBrains Mono'");
    expect(indexCss).toContain('.tm-code-font');
    expect(indexCss).toContain("font-family: 'JetBrains Mono'");
  });

  it('T27: MarkdownRenderer & WorkspaceRunnerModal render colored+numbered fallback and colored editor backdrop cleanly', () => {
    expect(markdownSrc).toContain('isStreaming && displayCode.length > 25000');
    expect(markdownSrc).toContain('FALLBACK_KEYWORDS');
    expect(markdownSrc).not.toContain(
      '<pre className="m-0 px-6 py-5 bg-transparent text-[0.85rem] leading-[1.45rem] font-mono text-zinc-200 whitespace-pre">'
    );
    const wsSrc = fs.readFileSync(path.join(rootDir, 'src/components/WorkspaceRunnerModal.tsx'), 'utf8');
    expect(wsSrc).toContain('renderWorkspaceFallbackLine');
    expect(wsSrc).toContain('editorBackdropRef');
    expect(wsSrc).toContain("WebkitTextFillColor: 'transparent'");
  });

  it('T28: MarkdownRenderer mounts a Python code block in Theme.UNKNOWN with line numbers and syntax color spans even while streaming', () => {
    const md = `\`\`\`python freefire_mini.py\n${FREEFIRE_MINI_SNIPPET}\n\`\`\``;
    const { container } = render(
      <MarkdownRenderer
        content={md}
        theme={Theme.UNKNOWN}
        language={Language.VIETNAMESE}
        t={UI_TRANSLATIONS[Language.VIETNAMESE]}
        isStreaming={true}
      />
    );
    expect(container.textContent).toContain('freefire_mini.py');
    expect(container.textContent?.toUpperCase()).toContain('PYTHON');
    expect(container.querySelector('.linenumber')).not.toBeNull();
    const coloredSpans = Array.from(container.querySelectorAll('code span')).filter(
      (el) => el.getAttribute('style')?.includes('color')
    );
    expect(coloredSpans.length).toBeGreaterThan(3);
  });

  it('T29: PlainCodeFallback handles C++ #include as non-comment and ALL_CAPS constants cleanly', () => {
    expect(markdownSrc).toContain("token.startsWith('//') || token.startsWith('/*') || (isPythonOrShell && token.startsWith('#'))");
    expect(markdownSrc).toContain('/^[A-Z][a-z]+[A-Za-z0-9_]*$/');
    expect(markdownSrc).not.toContain("token !== 'WIDTH'");
  });

  it('T30: src/ file count stays strictly at 98 files', () => {
    const countFiles = (dir: string): number =>
      fs.readdirSync(dir, { withFileTypes: true }).reduce((acc, entry) => {
        const full = path.join(dir, entry.name);
        return acc + (entry.isDirectory() ? countFiles(full) : 1);
      }, 0);
    expect(countFiles(path.join(rootDir, 'src'))).toBe(98);
  });
});
