// @vitest-environment jsdom
import React from 'react';
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import LazySyntaxHighlighter, { normalizeSyntaxLanguage } from '../src/components/LazySyntaxHighlighter';
import {
  buildUniversal3DVfxRuntimeTag,
  buildWorkspaceProject,
  inject3DImportMapIntoHtml,
  inject3DVfxRuntimeIntoHtml,
} from '../src/lib/workspaceBuilder';
import { buildLiveSimHtmlDoc } from '../src/components/MarkdownRenderer';
import { getSystemPrompt } from '../src/lib/neuralBridge';
import { AIMode, Language, WorkspaceFile } from '../src/types';

const ROOT = process.cwd();
const makeFile = (filePath: string, content: string, mimeType = 'text/plain'): WorkspaceFile => ({
  path: filePath,
  name: path.basename(filePath),
  mimeType,
  size: content.length,
  content,
  isBinary: false,
});

describe('HTML <script> Syntax Highlighting, TM_GAME_FX Injection & AI Zero-Crash Game Rules (30 Tests)', () => {
  it('01: highlights JS keywords and strings inside <script type="module"> in HTML blocks', () => {
    const htmlCode = `<canvas id="gl-canvas"></canvas>\n<script type="module">\nimport * as THREE from "three";\nconst canvas = document.getElementById("gl-canvas");\n</script>`;
    const { container } = render(<LazySyntaxHighlighter language="html" code={htmlCode} />);
    const scriptTokens = Array.from(container.querySelectorAll('.language-javascript[style]'));
    expect(scriptTokens.length).toBeGreaterThanOrEqual(8);
    expect(scriptTokens.some((el) => el.textContent === 'import')).toBe(true);
    expect(scriptTokens.some((el) => el.textContent === '"three"')).toBe(true);
    expect(scriptTokens.some((el) => el.textContent === 'const')).toBe(true);
    expect(scriptTokens.some((el) => el.textContent === 'getElementById')).toBe(true);
  });

  it('02: highlights CSS rules inside <style> tags in HTML blocks', () => {
    const htmlCode = `<style>\nbody { background: #070a10; color: white; }\n</style>\n<div>Hi</div>`;
    const { container } = render(<LazySyntaxHighlighter language="html" code={htmlCode} />);
    const styleTokens = Array.from(container.querySelectorAll('.language-css[style]'));
    expect(styleTokens.length).toBeGreaterThanOrEqual(4);
    expect(styleTokens.some((el) => el.textContent === 'body')).toBe(true);
    expect(styleTokens.some((el) => el.textContent === 'background')).toBe(true);
  });

  it('03: highlights sim_3d code blocks as markup with embedded JS colors', () => {
    const htmlCode = `<script type="module">const speed = 120; console.log(speed);</script>`;
    const { container } = render(<LazySyntaxHighlighter language="sim_3d" code={htmlCode} />);
    const scriptTokens = Array.from(container.querySelectorAll('.language-javascript[style]'));
    expect(scriptTokens.some((el) => el.textContent === 'const')).toBe(true);
  });

  it('04: maps sim_3d, sim3d, sim_html, live_sim, canvas_3d to markup', () => {
    for (const alias of ['sim_3d', 'sim3d', 'sim_html', 'live_sim', 'canvas_3d']) {
      expect(normalizeSyntaxLanguage(alias)).toBe('markup');
    }
  });

  it('05: maps shader aliases glsl, hlsl, wgsl to registered grammars', () => {
    expect(normalizeSyntaxLanguage('glsl')).toBe('c');
    expect(normalizeSyntaxLanguage('hlsl')).toBe('cpp');
    expect(normalizeSyntaxLanguage('wgsl')).toBe('rust');
  });

  it('06: 3D importmap includes Rapier3D WASM, Babylon.js, PlayCanvas, cannon-es, lil-gui, gsap', () => {
    const doc = inject3DImportMapIntoHtml('<script type="module">import RAPIER from "@dimforge/rapier3d-compat";</script>');
    expect(doc).toContain('"@dimforge/rapier3d-compat":"https://esm.sh/@dimforge/rapier3d-compat@');
    expect(doc).toContain('"@babylonjs/core":"https://esm.sh/@babylonjs/core@');
    expect(doc).toContain('"playcanvas":"https://esm.sh/playcanvas@');
    expect(doc).toContain('"cannon-es":"https://esm.sh/cannon-es@');
    expect(doc).toContain('"lil-gui":"https://esm.sh/lil-gui@');
    expect(doc).toContain('"gsap":"https://esm.sh/gsap@');
  });

  it('07: inject3DImportMapIntoHtml merges missing defaults into an existing partial importmap', () => {
    const partial = `<html><head><script type="importmap">{"imports":{"three":"https://custom.cdn/three.js"}}</script></head><body></body></html>`;
    const merged = inject3DImportMapIntoHtml(partial);
    expect(merged).toContain('"three":"https://custom.cdn/three.js"');
    expect(merged).toContain('"three/addons/"');
    expect(merged).toContain('"@dimforge/rapier3d-compat"');
    expect(merged).toContain('"@babylonjs/core"');
    expect(merged).toContain('"playcanvas"');
  });

  it('08: inject3DImportMapIntoHtml preserves malformed existing importmap without throwing', () => {
    const broken = `<script type="importmap">{bad json</script>`;
    expect(() => inject3DImportMapIntoHtml(broken)).not.toThrow();
    expect(inject3DImportMapIntoHtml(broken)).toBe(broken);
  });

  it('09: inject3DImportMapIntoHtml triggers when code only mentions TM_GAME_FX', () => {
    const html = `<html><head></head><body><script>window.TM_GAME_FX.setupPBR();</script></body></html>`;
    expect(inject3DImportMapIntoHtml(html)).toContain('type="importmap"');
  });

  it('10: inject3DVfxRuntimeIntoHtml places TM_VFX_RUNTIME right after importmap and before user module', () => {
    const html = `<!DOCTYPE html><html><head><script type="importmap">{"imports":{"three":"https://esm.sh/three@0.174.0"}}</script><script type="module">import * as THREE from 'three'; window.TM_GAME_FX.setupPBR();</script></head><body></body></html>`;
    const out = inject3DVfxRuntimeIntoHtml(html);
    const mapIdx = out.indexOf('type="importmap"');
    const vfxIdx = out.indexOf('__TM_VFX_RUNTIME__');
    const userIdx = out.indexOf('window.TM_GAME_FX.setupPBR()');
    expect(mapIdx).toBeGreaterThan(-1);
    expect(vfxIdx).toBeGreaterThan(mapIdx);
    expect(userIdx).toBeGreaterThan(vfxIdx);
  });

  it('11: inject3DVfxRuntimeIntoHtml is idempotent (never double-injects)', () => {
    const html = `<script type="importmap">{"imports":{"three":"https://esm.sh/three@0.174.0"}}</script>`;
    const once = inject3DVfxRuntimeIntoHtml(html);
    const twice = inject3DVfxRuntimeIntoHtml(once);
    expect(twice.match(/__TM_VFX_RUNTIME__/g)?.length).toBe(1);
  });

  it('12: inject3DVfxRuntimeIntoHtml skips unrelated non-3D HTML pages', () => {
    const html = `<html><head><title>Plain</title></head><body><h1>Hello</h1></body></html>`;
    expect(inject3DVfxRuntimeIntoHtml(html)).toBe(html);
  });

  it('13: inject3DVfxRuntimeIntoHtml injects when code uses TM_GAME_FX without explicit three import', () => {
    const html = `<html><head></head><body><script>window.TM_GAME_FX?.setupPBR(r, s);</script></body></html>`;
    expect(inject3DVfxRuntimeIntoHtml(html)).toContain('__TM_VFX_RUNTIME__');
  });

  it('14: buildWorkspaceProject Case 2 (HTML/3D ESM) injects TM_GAME_FX BEFORE user script', () => {
    const racingHtml = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Night Racer</title></head><body><div id="hud">0 KM/H</div><script type="module">
import * as THREE from 'three';
const renderer = new THREE.WebGLRenderer();
const scene = new THREE.Scene();
await window.TM_GAME_FX.setupPBR(renderer, scene);
</script></body></html>`;
    const built = buildWorkspaceProject(
      [makeFile('index.html', racingHtml, 'text/html')],
      'night-racer'
    );
    expect(built.mode).toBe('web');
    expect(built.html).toContain('__TM_VFX_RUNTIME__');
    expect(built.html).toContain('window.TM_GAME_FX');
    expect(built.html.indexOf('__TM_VFX_RUNTIME__')).toBeLessThan(
      built.html.indexOf('await window.TM_GAME_FX.setupPBR')
    );
  });

  it('15: buildWorkspaceProject Case 2 standaloneHtml export includes TM_GAME_FX & importmap', () => {
    const built = buildWorkspaceProject(
      [
        makeFile(
          'index.html',
          `<!DOCTYPE html><html><head></head><body><script type="module">import * as THREE from 'three'; window.TM_GAME_FX.setupPBR();</script></body></html>`,
          'text/html'
        ),
      ],
      'standalone-test'
    );
    expect(built.standaloneHtml).toBeTruthy();
    expect(built.standaloneHtml).toContain('type="importmap"');
    expect(built.standaloneHtml).toContain('window.TM_GAME_FX =');
    expect(built.standaloneHtml).toContain('window.TM_VFX =');
  });

  it('16: buildWorkspaceProject Case 2 injects TM_GAME_FX when code lives in separate main.js module', () => {
    const built = buildWorkspaceProject(
      [
        makeFile(
          'index.html',
          `<!DOCTYPE html><html><head></head><body><canvas id="c"></canvas><script type="module" src="main.js"></script></body></html>`,
          'text/html'
        ),
        makeFile(
          'main.js',
          `import * as THREE from 'three'; window.TM_GAME_FX.setupPBR(null, null);`,
          'text/javascript'
        ),
      ],
      'split-esm'
    );
    expect(built.html).toContain('type="importmap"');
    expect(built.html).toContain('__TM_VFX_RUNTIME__');
    expect(built.html.indexOf('__TM_VFX_RUNTIME__')).toBeLessThan(
      built.html.indexOf('window.TM_GAME_FX.setupPBR(null, null)')
    );
  });

  it('17: buildWorkspaceProject Case 3 (React/TSX) injects full importmap & TM_GAME_FX for Three.js apps', () => {
    const built = buildWorkspaceProject(
      [
        makeFile(
          'index.html',
          `<!DOCTYPE html><html><head></head><body><div id="root"></div></body></html>`,
          'text/html'
        ),
        makeFile(
          'src/App.tsx',
          `import React from 'react'; import * as THREE from 'three'; export default function App(){ void window.TM_GAME_FX; return <div>{THREE.REVISION}</div>; }`,
          'text/tsx'
        ),
      ],
      'react-3d'
    );
    expect(built.mode).toBe('web');
    expect(built.html).toContain('"@dimforge/rapier3d-compat"');
    expect(built.html).toContain('"@babylonjs/core"');
    expect(built.html).toContain('"playcanvas"');
    expect(built.html).toContain('__TM_VFX_RUNTIME__');
  });

  it('18: buildWorkspaceProject Case 3 injects importmap for Rapier3D-only React app', () => {
    const built = buildWorkspaceProject(
      [
        makeFile(
          'index.html',
          `<!DOCTYPE html><html><head></head><body><div id="root"></div></body></html>`,
          'text/html'
        ),
        makeFile(
          'src/App.tsx',
          `import React from 'react'; import RAPIER from '@dimforge/rapier3d-compat'; export default function App(){ void RAPIER; return <div />; }`,
          'text/tsx'
        ),
      ],
      'react-rapier'
    );
    expect(built.html).toContain('"@dimforge/rapier3d-compat"');
  });

  it('19: buildWorkspaceProject Case 3 injects importmap for Babylon.js React app', () => {
    const built = buildWorkspaceProject(
      [
        makeFile(
          'index.html',
          `<!DOCTYPE html><html><head></head><body><div id="root"></div></body></html>`,
          'text/html'
        ),
        makeFile(
          'src/App.tsx',
          `import React from 'react'; import { Engine } from '@babylonjs/core'; export default function App(){ void Engine; return <div />; }`,
          'text/tsx'
        ),
      ],
      'react-babylon'
    );
    expect(built.html).toContain('"@babylonjs/core"');
  });

  it('20: buildWorkspaceProject Case 3 injects importmap for PlayCanvas React app', () => {
    const built = buildWorkspaceProject(
      [
        makeFile(
          'index.html',
          `<!DOCTYPE html><html><head></head><body><div id="root"></div></body></html>`,
          'text/html'
        ),
        makeFile(
          'src/App.tsx',
          `import React from 'react'; import * as pc from 'playcanvas'; export default function App(){ void pc; return <div />; }`,
          'text/tsx'
        ),
      ],
      'react-playcanvas'
    );
    expect(built.html).toContain('"playcanvas"');
  });

  it('21: buildUniversal3DVfxRuntimeTag exposes TM_GAME_FX & PBR/PostFX/loop helpers', () => {
    const tag = buildUniversal3DVfxRuntimeTag();
    expect(tag).toContain('window.TM_GAME_FX = { setupPBR, createPostFX, makeProceduralPBRTexture, createGameLoop };');
    expect(tag).toContain('ACESFilmicToneMapping');
    expect(tag).toContain('PCFSoftShadowMap');
    expect(tag).toContain('FogExp2');
    expect(tag).toContain('RoomEnvironment');
    expect(tag).toContain('UnrealBloomPass');
    expect(tag).toContain('EffectComposer');
    expect(tag).toContain('OutputPass');
  });

  it('22: TM_GAME_FX procedural PBR textures support all 7 material kinds', () => {
    const tag = buildUniversal3DVfxRuntimeTag();
    for (const kind of ['stone', 'wood', 'metal', 'grass', 'asphalt', 'water', 'sci_fi']) {
      expect(tag).toContain(`${kind}:`);
    }
  });

  it('23: buildLiveSimHtmlDoc places errorGuard, importmap, and TM_VFX_RUNTIME before head script modules', () => {
    const html = `<!DOCTYPE html><html><head><script type="module">import * as THREE from 'three'; window.TM_GAME_FX.setupPBR();</script></head><body></body></html>`;
    const doc = buildLiveSimHtmlDoc(html);
    expect(doc.html).toContain('__sim_err');
    expect(doc.html).toContain('window.TM_GAME_FX');
    expect(doc.html).toContain('window.TM_VFX');
    expect(doc.html.indexOf('type="importmap"')).toBeLessThan(doc.html.indexOf('__TM_VFX_RUNTIME__'));
    expect(doc.html.indexOf('__TM_VFX_RUNTIME__')).toBeLessThan(
      doc.html.indexOf('window.TM_GAME_FX.setupPBR()')
    );
  });

  it('24: buildLiveSimHtmlDoc auto-wraps bare Three.js ES module snippet', () => {
    const snippet = `import * as THREE from 'three'; const s = new THREE.Scene();`;
    const doc = buildLiveSimHtmlDoc(snippet);
    expect(doc.html).toContain('type="importmap"');
    expect(doc.html).toContain('__TM_VFX_RUNTIME__');
  });

  it('25: neuralBridge sim_3d prompt uses defensive optional chaining for TM_GAME_FX & TM_VFX', () => {
    const sys = getSystemPrompt(AIMode.CHAT, Language.VIETNAMESE, '', '', false, 1, {
      userPrompt: 'tạo game 3d đua xe chân thực trên web',
    });
    expect(sys).toContain('window.TM_GAME_FX?.setupPBR');
    expect(sys).toContain('window.TM_GAME_FX?.makeProceduralPBRTexture');
    expect(sys).toContain('window.TM_GAME_FX?.createPostFX');
    expect(sys).toContain('window.TM_VFX?.autoWatchCollisions');
  });

  it('26: neuralBridge sim_3d prompt includes UE5, Unity, Godot, Rapier, Babylon, PlayCanvas', () => {
    const sys = getSystemPrompt(AIMode.CHAT, Language.VIETNAMESE, '', '', false, 1, {
      userPrompt: 'viết game 3d trên web hoặc unreal engine 5',
    });
    expect(sys).toContain('@dimforge/rapier3d-compat');
    expect(sys).toContain('@babylonjs/core');
    expect(sys).toContain('playcanvas');
    expect(sys).toContain('Unreal Engine 5');
    expect(sys).toContain('Unity');
    expect(sys).toContain('Godot');
  });

  it('27: neuralBridge AIMode.CODE prompt enforces zero-crash 3D/game rules', () => {
    const sys = getSystemPrompt(AIMode.CODE, Language.VIETNAMESE, '', '', false, 1, {
      userPrompt: 'tạo game 3d lái xe đua ban đêm',
    });
    expect(sys).toContain('window.TM_GAME_FX?.setupPBR');
    expect(sys).toContain('Cannot read properties of undefined');
    expect(sys).toContain('SRGBColorSpace');
    expect(sys).toContain('outputEncoding');
    expect(sys).toContain('await RAPIER.init()');
    expect(sys).toContain('Fix vào folder');
  });

  it('28: neuralBridge prevents unguarded top-level await from blocking requestAnimationFrame', () => {
    const sys = getSystemPrompt(AIMode.CODE, Language.VIETNAMESE, '', '', false, 1, {
      userPrompt: 'tạo game 3d đua xe',
    });
    expect(sys).toContain('requestAnimationFrame');
    expect(sys).toContain('try/catch');
    expect(sys).toContain('HemisphereLight');
  });

  it('29: zero regex lookbehinds introduced in workspaceBuilder, MarkdownRenderer, or neuralBridge', () => {
    for (const rel of [
      'src/lib/workspaceBuilder.ts',
      'src/components/MarkdownRenderer.tsx',
      'src/lib/neuralBridge.ts',
      'src/components/LazySyntaxHighlighter.tsx',
    ]) {
      const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      expect(/\(\?<[=!]/.test(content)).toBe(false);
    }
  });

  it('30: Strictly maintains 98 files under src/', () => {
    const countFiles = (dir: string): number =>
      fs.readdirSync(dir, { withFileTypes: true }).reduce((acc, e) => {
        const full = path.join(dir, e.name);
        return acc + (e.isDirectory() ? countFiles(full) : 1);
      }, 0);
    expect(countFiles(path.join(ROOT, 'src'))).toBe(98);
  });
});
