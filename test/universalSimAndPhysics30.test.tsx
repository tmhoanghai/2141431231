import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  PHYSICS_CATALOG,
  computeExplosionRadialImpulse,
  computeForceFieldVector,
  resolveSandbox3DPresetId,
  buildSandbox3DConfig,
  matchCatalogPhysicsSimType,
  parsePhysicsSimConfig,
} from '../src/lib/physicsSimEngine';
import {
  isUniversalSimulationPrompt,
  isPhysicsOrBlackHolePrompt,
  isCelestialDrawOrSimPrompt,
} from '../src/lib/physicsSimHelpers';
import {
  classifyImplicitVisualIntent,
  getSystemPrompt,
} from '../src/lib/neuralBridge';
import {
  inject3DImportMapIntoHtml,
  buildWorkspaceProject,
} from '../src/lib/workspaceBuilder';
import { buildLiveSimHtmlDoc } from '../src/components/MarkdownRenderer';
import { AIMode, Language } from '../src/types';

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

describe('Universal Simulation + 3D Physics (Forces, Collisions, Explosions) & 3D HTML Libs — 30 Tests', () => {
  // 1-6: Explosion radial impulse physics
  it('1. computeExplosionRadialImpulse yields positive outward impulse & attenuation inside radius', () => {
    const res = computeExplosionRadialImpulse([2, 1, 0], 2, [0, 0, 0], 24, 8);
    expect(res.attenuation).toBeGreaterThan(0);
    expect(res.attenuation).toBeLessThanOrEqual(1);
    expect(res.impulse[0]).toBeGreaterThan(0);
    expect(res.impulse[1]).toBeGreaterThan(0);
    expect(res.impulse[2]).toBe(0);
  });

  it('2. computeExplosionRadialImpulse returns zero impulse beyond blast radius', () => {
    const res = computeExplosionRadialImpulse([10, 0, 0], 2, [0, 0, 0], 30, 8);
    expect(res.attenuation).toBe(0);
    expect(res.impulse).toEqual([0, 0, 0]);
  });

  it('3. computeExplosionRadialImpulse ignores static (mass=0) bodies and non-positive strength', () => {
    expect(computeExplosionRadialImpulse([1, 1, 0], 0, [0, 0, 0], 24, 8).impulse).toEqual([0, 0, 0]);
    expect(computeExplosionRadialImpulse([1, 1, 0], 2, [0, 0, 0], 0, 8).impulse).toEqual([0, 0, 0]);
  });

  it('4. computeExplosionRadialImpulse avoids NaN at exact blast center singularity', () => {
    const res = computeExplosionRadialImpulse([0, 0, 0], 1.5, [0, 0, 0], 20, 6);
    expect(Number.isFinite(res.impulse[0])).toBe(true);
    expect(Number.isFinite(res.impulse[1])).toBe(true);
    expect(Number.isFinite(res.impulse[2])).toBe(true);
    expect(res.impulse[1]).toBeGreaterThan(0);
  });

  it('5. computeExplosionRadialImpulse decays strictly with distance', () => {
    const near = computeExplosionRadialImpulse([1, 0.5, 0], 1.5, [0, 0, 0], 24, 8);
    const far = computeExplosionRadialImpulse([5, 0.5, 0], 1.5, [0, 0, 0], 24, 8);
    expect(near.attenuation).toBeGreaterThan(far.attenuation);
    const magNear = Math.hypot(...near.impulse);
    const magFar = Math.hypot(...far.impulse);
    expect(magNear).toBeGreaterThan(magFar);
  });

  it('6. computeExplosionRadialImpulse adds upward floor reflection bias on flat plane', () => {
    const res = computeExplosionRadialImpulse([3, 0, 0], 1.5, [0, 0, 0], 24, 8);
    expect(res.impulse[1]).toBeGreaterThan(0);
  });

  // 7-12: 3D Force field solver
  it('7. computeForceFieldVector normalizes directional force vector cleanly', () => {
    const f = computeForceFieldVector([0, 1, 0], [0, 0, 0], 2, {
      kind: 'directional',
      strength: 10,
      direction: [3, 4, 0],
    });
    expect(f[0]).toBeCloseTo(6, 5);
    expect(f[1]).toBeCloseTo(8, 5);
    expect(f[2]).toBeCloseTo(0, 5);
  });

  it('8. computeForceFieldVector applies wind along given axis', () => {
    const f = computeForceFieldVector([2, 3, -1], [0, 0, 0], 1, {
      kind: 'wind',
      strength: 7.5,
      direction: [1, 0, 0],
    });
    expect(f).toEqual([7.5, 0, 0]);
  });

  it('9. computeForceFieldVector attract pulls body toward field center', () => {
    const f = computeForceFieldVector([-3, 1.2, 0], [0, 0, 0], 1.5, {
      kind: 'attract',
      strength: 18,
      center: [0, 1.2, 0],
      radius: 10,
    });
    expect(f[0]).toBeGreaterThan(0);
    expect(Math.hypot(...f)).toBeGreaterThan(0);
  });

  it('10. computeForceFieldVector repel pushes body away from field center', () => {
    const f = computeForceFieldVector([-3, 1.2, 0], [0, 0, 0], 1.5, {
      kind: 'repel',
      strength: 18,
      center: [0, 1.2, 0],
      radius: 10,
    });
    expect(f[0]).toBeLessThan(0);
  });

  it('11. computeForceFieldVector vortex generates tangential swirl and upward lift', () => {
    const f = computeForceFieldVector([2, 1, 0], [0, 0, 0], 1.0, {
      kind: 'vortex',
      strength: 20,
      center: [0, 2, 0],
      radius: 12,
    });
    expect(Number.isFinite(f[0])).toBe(true);
    expect(Number.isFinite(f[1])).toBe(true);
    expect(Number.isFinite(f[2])).toBe(true);
    expect(Math.abs(f[2])).toBeGreaterThan(1);
    expect(f[1]).toBeGreaterThan(0);
  });

  it('12. computeForceFieldVector buoyancy lifts submerged objects and is zero above surface', () => {
    const submerged = computeForceFieldVector([0, 0.4, 0], [0, 0, 0], 1.2, {
      kind: 'buoyancy',
      strength: 12,
      center: [0, 1.35, 0],
      radius: 18,
    });
    const above = computeForceFieldVector([0, 2.5, 0], [0, 0, 0], 1.2, {
      kind: 'buoyancy',
      strength: 12,
      center: [0, 1.35, 0],
      radius: 18,
    });
    expect(submerged[1]).toBeGreaterThan(9.81 * 1.2);
    expect(above).toEqual([0, 0, 0]);
  });

  // 13-18: Preset resolver & Sandbox3D config builder
  it('13. resolveSandbox3DPresetId maps volcano eruption prompts', () => {
    expect(resolveSandbox3DPresetId('mô phỏng núi lửa phun trào dung nham')).toBe('volcano_eruption');
  });

  it('14. resolveSandbox3DPresetId maps tornado vortex prompts', () => {
    expect(resolveSandbox3DPresetId('lốc xoáy 3D cuốn bay đồ vật')).toBe('tornado_vortex');
  });

  it('15. resolveSandbox3DPresetId maps collision tower prompts', () => {
    expect(resolveSandbox3DPresetId('va chạm tháp đổ gạch 3D')).toBe('collision_tower');
  });

  it('16. resolveSandbox3DPresetId maps tsunami buoyancy prompts', () => {
    expect(resolveSandbox3DPresetId('sóng thần và vật nổi trên nước')).toBe('tsunami_wave');
  });

  it('17. buildSandbox3DConfig constructs explosion_crates with TNT core & radial blast', () => {
    const cfg = buildSandbox3DConfig('vụ nổ thùng thuốc nổ TNT 3D');
    expect(cfg.preset).toBe('explosion_crates');
    expect(cfg.entities.length).toBeGreaterThan(10);
    expect(cfg.entities.some(e => e.id === 'tnt-core')).toBe(true);
    expect(cfg.explosions.length).toBeGreaterThan(0);
    expect(cfg.particleEffect).toBe('fire_smoke');
  });

  it('18. buildSandbox3DConfig sanitizes & clamps custom AI entity specs', () => {
    const cfg = buildSandbox3DConfig('custom', {
      title: 'Phản ứng tùy chỉnh',
      entities: [
        { shape: 'sphere', position: [0, 3, 0], size: [999, 0.01, 2], mass: 99999, color: '#ef4444' },
        { shape: 'cone', position: [2, 1, 0], size: [1, 2, 1], anchored: true, mass: 50, color: '#94a3b8' },
      ],
      forces: [{ kind: 'vortex', strength: 9999 }],
      explosions: [{ center: [0, 1, 0], strength: 9999, radius: 999 }],
    });
    expect(cfg.preset).toBe('custom_universal');
    expect(cfg.entities[0].size[0]).toBeLessThanOrEqual(8);
    expect(cfg.entities[0].size[1]).toBeGreaterThanOrEqual(0.15);
    expect(cfg.entities[0].mass).toBeLessThanOrEqual(200);
    expect(cfg.entities[1].mass).toBe(0);
    expect(cfg.forces[0].strength).toBe(200);
    expect(cfg.explosions[0].radius).toBeLessThanOrEqual(25);
  });

  // 19-22: Universal simulation detection & compact Groq prompt budget
  it('19. isUniversalSimulationPrompt detects open-ended simulate phrases without misfiring on QA', () => {
    expect(isUniversalSimulationPrompt('mô phỏng dây chuyền đóng gói chai nước')).toBe(true);
    expect(isUniversalSimulationPrompt('simulate domino chain reaction')).toBe(true);
    expect(isUniversalSimulationPrompt('giả lập nhà máy điện gió')).toBe(true);
    expect(isUniversalSimulationPrompt('hôm nay thời tiết thế nào?')).toBe(false);
  });

  it('20. classifyImplicitVisualIntent routes open-ended sims to physics sim while preserving QA & trading', () => {
    expect(classifyImplicitVisualIntent('mô phỏng núi lửa phun trào').preferPhysicsSim).toBe(true);
    expect(classifyImplicitVisualIntent('mô phỏng vụ nổ thùng thuốc nổ').preferPhysicsSim).toBe(true);
    expect(classifyImplicitVisualIntent('mô phỏng dây chuyền máy ép thủy lực').preferPhysicsSim).toBe(true);
    expect(classifyImplicitVisualIntent('mô phỏng là gì?').reason).toBe('plain_qa');
    expect(classifyImplicitVisualIntent('trái đất cách mặt trời bao xa?').reason).toBe('plain_qa');
    expect(Boolean(classifyImplicitVisualIntent('phân tích trading BTCUSDT').preferPhysicsSim)).toBe(false);
    expect(Boolean(classifyImplicitVisualIntent('mô phỏng giao dịch trading BTC').preferPhysicsSim)).toBe(false);
  });

  it('21. getSystemPrompt keeps casual "Sao" chat ultra-compact for Groq free tier', () => {
    const prompt = getSystemPrompt(AIMode.CHAT, Language.VIETNAMESE, '', '', false, 1, {
      userPrompt: 'Sao',
    });
    const approxTokens = Math.ceil(prompt.length / 4);
    expect(approxTokens).toBeLessThan(2800);
  });

  it('22. getSystemPrompt injects modern 3D HTML libs in Code mode and flexible sim_3d in Chat simulation prompts', () => {
    const codePrompt = getSystemPrompt(AIMode.CODE, Language.VIETNAMESE, '', '', false, 1, {
      userPrompt: 'viết web mô phỏng 3D vụ nổ',
    });
    expect(codePrompt).toContain('cannon-es');
    expect(codePrompt).toContain('OrbitControls');
    expect(codePrompt).toContain('RoomEnvironment');

    const simPrompt = getSystemPrompt(AIMode.CHAT, Language.VIETNAMESE, '', '', false, 1, {
      userPrompt: 'mô phỏng incursion của marvel được ko',
    });
    expect(simPrompt).toContain('```sim_3d');
    expect(simPrompt).toContain('cosmic_incursion');
  });

  // 23-26: Physics catalog & config parsing
  it('23. matchCatalogPhysicsSimType resolves sandbox_3d, cosmic_incursion, and never hijacks Incursion to planets_3d', () => {
    expect(matchCatalogPhysicsSimType('sandbox_3d')).toBe('sandbox_3d');
    expect(matchCatalogPhysicsSimType('universal_sim')).toBe('sandbox_3d');
    expect(matchCatalogPhysicsSimType(undefined, 'mô phỏng núi lửa phun trào 3D')).toBe('sandbox_3d');
    expect(matchCatalogPhysicsSimType(undefined, 'mô phỏng vụ nổ sóng xung kích')).toBe('sandbox_3d');
    expect(matchCatalogPhysicsSimType(undefined, 'mô phỏng incursion của marvel 2 trái đất va chạm')).toBe('sandbox_3d');
    expect(isCelestialDrawOrSimPrompt('mô phỏng incursion của marvel 2 trái đất va chạm')).toBe(false);
    const incCfg = buildSandbox3DConfig('mô phỏng incursion của marvel');
    expect(incCfg.preset).toBe('cosmic_incursion');
    expect(incCfg.entities.some(e => e.id === 'earth-616')).toBe(true);
    expect(incCfg.entities.some(e => e.id === 'earth-1610')).toBe(true);
  });

  it('24. parsePhysicsSimConfig builds full sandbox3d config from JSON preset', () => {
    const cfg = parsePhysicsSimConfig(JSON.stringify({ type: 'sandbox_3d', preset: 'tornado_vortex' }));
    expect(cfg.type).toBe('sandbox_3d');
    expect(cfg.sandbox3d?.preset).toBe('tornado_vortex');
    expect(cfg.sandbox3d?.forces.some(f => f.kind === 'vortex')).toBe(true);
  });

  it('25. parsePhysicsSimConfig preserves custom sandbox3d/entities even when title mentions Earth or type is physics', () => {
    const cfg = parsePhysicsSimConfig(
      JSON.stringify({
        type: 'physics',
        title: 'Mô phỏng Incursion (Earth-616 vs Earth-1610)',
        sandbox3d: {
          gravityY: 0,
          entities: [
            { id: 'earth-616', shape: 'sphere', position: [-3, 1, 0], size: [1, 1, 1], mass: 10, color: '#2563eb' },
            { id: 'earth-1610', shape: 'sphere', position: [3, 1, 0], size: [1, 1, 1], mass: 10, color: '#dc2626' },
          ],
        },
      })
    );
    expect(cfg.type).toBe('sandbox_3d');
    expect(cfg.sandbox3d?.entities.length).toBe(2);
    expect(cfg.sandbox3d?.entities[0].id).toBe('earth-616');
  });

  it('26. PHYSICS_CATALOG registers sandbox_3d simulator', () => {
    expect(PHYSICS_CATALOG.some(entry => entry.id === 'sandbox_3d')).toBe(true);
    expect(isPhysicsOrBlackHolePrompt('mô phỏng vụ nổ 3D')).toBe(true);
  });

  // 27-30: 3D HTML/React workspace importmap & sim_3d & codebase health scans
  it('27. inject3DImportMapIntoHtml & buildLiveSimHtmlDoc wrap Three.js/Cannon-es sim_3d cleanly with importmap', () => {
    const rawHtml = `<!DOCTYPE html><html><head><title>3D</title></head><body><script type="module">import * as THREE from 'three';</script></body></html>`;
    const injected = inject3DImportMapIntoHtml(rawHtml);
    expect(injected).toContain('<script type="importmap">');
    expect(injected).toContain('"three"');
    expect(injected).toContain('"cannon-es"');
    expect(injected).toContain('"lil-gui"');
    expect(injected.indexOf('type="importmap"')).toBeLessThan(injected.indexOf('type="module"'));
    const twice = inject3DImportMapIntoHtml(injected);
    expect(twice.match(/type="importmap"/g)?.length).toBe(1);

    const jsOnlySim = `// title: Marvel Incursion 3D\nimport * as THREE from 'three';\nimport * as CANNON from 'cannon-es';`;
    const builtSim = buildLiveSimHtmlDoc(jsOnlySim);
    expect(builtSim.title).toBe('Marvel Incursion 3D');
    expect(builtSim.html).toContain('<script type="importmap">');
    expect(builtSim.html).toContain('<script type="module">');
    expect(builtSim.html.indexOf('type="importmap"')).toBeLessThan(builtSim.html.indexOf('type="module"'));
  });

  it('28. buildWorkspaceProject builds HTML5 3D ESM project with importmap before module script', () => {
    const content = `<!DOCTYPE html><html><head><title>Blast</title></head><body><div id="app"></div><script type="module">import * as THREE from 'three'; import * as CANNON from 'cannon-es'; console.log(Boolean(THREE && CANNON));</script></body></html>`;
    const result = buildWorkspaceProject(
      [
        {
          path: 'index.html',
          name: 'index.html',
          mimeType: 'text/html',
          size: content.length,
          content,
        },
      ],
      'Blast3D'
    );
    expect(result.mode).toBe('web');
    expect(result.html).toContain('<script type="importmap">');
    expect(result.html.indexOf('type="importmap"')).toBeLessThan(result.html.indexOf('type="module"'));
  });

  it('29. buildWorkspaceProject Case 3 compiles React/TSX importing three & cannon-es with ESM bridge', () => {
    const content = `import React from 'react';\nimport * as THREE from 'three';\nimport * as CANNON from 'cannon-es';\nexport default function App() { return <div>{String(Boolean(THREE && CANNON))}</div>; }`;
    const result = buildWorkspaceProject(
      [
        {
          path: 'src/App.tsx',
          name: 'App.tsx',
          mimeType: 'text/typescript',
          size: content.length,
          content,
        },
      ],
      'React3D'
    );
    expect(result.mode).toBe('web');
    expect(result.html).toContain('three');
    expect(result.html).toContain('cannon-es');
  });

  it('30. Codebase scan: zero regex lookbehinds in src/ & api/ and strict 98 files in src/', () => {
    const root = path.resolve(__dirname, '..');
    const srcFiles = walkFiles(path.join(root, 'src'));
    const apiFiles = walkFiles(path.join(root, 'api'));
    expect(srcFiles.length).toBe(98);

    const lookbehindRe = /\(\?<[=!]/;
    const offenders: string[] = [];
    for (const file of [...srcFiles, ...apiFiles]) {
      if (!/\.(ts|tsx|js|mjs|cjs)$/.test(file)) continue;
      const content = fs.readFileSync(file, 'utf8');
      if (lookbehindRe.test(content)) {
        offenders.push(path.relative(root, file));
      }
    }
    expect(offenders).toEqual([]);
  });
});
