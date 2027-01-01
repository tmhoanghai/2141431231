// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  BLACK_HOLE_PRESET_LIST,
  CELESTIAL_BODIES,
  PHYSICS_CATALOG,
  SANDBOX_3D_PRESET_LIST,
  buildSandbox3DConfig,
  computeBohrLevelEnergyEv,
  computeBohrOrbitRadiusScale,
  computeEinsteinDeflectionRad,
  computeElectricFieldAt,
  computeExpectedRemaining,
  computeExplosionRadialImpulse,
  computeFaradayInducedEmf,
  computeForceFieldVector,
  computeFusionTunnelingProbability,
  computeGravitationalRedshiftFactor,
  computeGravitationalTimeDilation,
  computeIscoRadius,
  computeLorentzGamma,
  computeMagneticDipoleField,
  computePhotonSphereRadius,
  computeProjectileMaxHeight,
  computeProjectileTheoreticalRange,
  computeQuantumTunnelingTransmission,
  computeRelativisticSlowdown,
  computeSchwarzschildRadiusKm,
  computeWellDepthAt,
  createAcceleratorState,
  createFissionState,
  createFreeFallState,
  createFusionState,
  createIdealGasParticles,
  createMagneticBrakeState,
  createNewtonLawsState,
  createRadioactiveSample,
  createSolarSystemBodies,
  evaluateDoubleSlitIntensity,
  evaluateTheoremExperiment,
  evaluateWaveField,
  injectThermalNeutron,
  matchCatalogPhysicsSimType,
  parsePhysicsSimConfig,
  resolvePhysicsSimType,
  stepChargedParticle,
  stepFreeFall,
  stepIdealGas,
  stepMagneticBrake,
  stepNewtonLaws,
  stepNuclearFission,
  stepNuclearFusion,
  stepOrbitalBodies,
  stepParticleAccelerator,
  stepPendulum,
  stepProjectile,
  stepRadioactiveDecay,
  stepSpring,
  triggerBeamCollision,
  wavelengthNmToRgb,
} from '../src/lib/physicsSimEngine';
import {
  isCelestialDrawOrSimPrompt,
  isPhysicsOrBlackHolePrompt,
  isUniversalSimulationPrompt,
} from '../src/lib/physicsSimHelpers';
import { classifyImplicitVisualIntent, getSystemPrompt } from '../src/lib/neuralBridge';
import { inject3DImportMapIntoHtml } from '../src/lib/workspaceBuilder';
import { extractFileOperationsFromMarkdown, extractFilesFromMarkdown } from '../src/lib/fileGenerator';
import MarkdownRenderer, { buildLiveSimHtmlDoc, isJsonLiveSimPayload } from '../src/components/MarkdownRenderer';
import { AIMode, Language } from '../src/types';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

afterEach(() => cleanup());

const MASTER_BRAIN_SOURCE = readFileSync(resolve(process.cwd(), 'src/masterBrainService.ts'), 'utf8');

describe('Universal Simulation & Broken Three.js/JSON Scripts Recovery (500 Tests)', () => {
  // =========================================================================
  // GROUP 1 (1 - 100): 100 Diverse Scenarios Routing & Anti-Hijack Matrix
  // =========================================================================
  const NON_EARTH_DIVERSE_PROMPTS: Array<[number, string]> = [
    [1, 'mô phỏng incursion của marvel'],
    [2, 'mô phỏng hai trái đất va chạm đa vũ trụ'],
    [3, 'mô phỏng va chạm giữa trái đất và sao hỏa'],
    [4, 'simulate marvel multiverse incursion explosion'],
    [5, 'mô phỏng vụ nổ Big Bang giãn nở không gian'],
    [6, 'mô phỏng tàu SpaceX Starship tách tầng hạ cánh'],
    [7, 'mô phỏng Domain Expansion của Gojo Satoru'],
    [8, 'mô phỏng tim người bơm máu 4 buồng'],
    [9, 'mô phỏng chuỗi DNA tự nhân đôi bởi enzyme helicase'],
    [10, 'mô phỏng cầu treo sập do cộng hưởng gió'],
    [11, 'mô phỏng máy ép thủy lực nghiền khối thép'],
    [12, 'mô phỏng tàu ngầm Titan bị ép nát ở đáy biển'],
    [13, 'mô phỏng cánh tay robot 6 bậc tự do gắp linh kiện'],
    [14, 'mô phỏng phản ứng đốt cháy động cơ tên lửa'],
    [15, 'mô phỏng dòng chảy khí động học quanh xe F1'],
    [16, 'mô phỏng bầy drone bay đội hình 3D'],
    [17, 'mô phỏng cầu vồng và khúc xạ giọt nước'],
    [18, 'mô phỏng thác nước chảy xuống hồ tạo bọt'],
    [19, 'mô phỏng cánh quạt tuabin gió ngoài khơi'],
    [20, 'mô phỏng động cơ V8 bốn kỳ'],
    [21, 'mô phỏng tia sét đánh xuống cột thu lôi'],
    [22, 'mô phỏng cực quang aurora ở hai cực'],
    [23, 'mô phỏng kiến tạo mảng gây động đất'],
    [24, 'mô phỏng phản ứng tổng hợp hạt nhân trong sao'],
    [25, 'mô phỏng tinh thể muối NaCl 3D'],
    [26, 'mô phỏng màng tế bào thẩm thấu'],
    [27, 'mô phỏng phổi hít thở và trao đổi khí'],
    [28, 'mô phỏng khớp gối hoạt động khi chạy'],
    [29, 'mô phỏng tháp nghiêng sụp đổ 3D'],
    [30, 'mô phỏng hiệu ứng domino 50 quân bài nổ chuỗi'],
    [31, 'mô phỏng máy bắn đá trebuchet công thành'],
    [32, 'mô phỏng con quay hồi chuyển giữ thăng bằng'],
    [33, 'mô phỏng phao nổi theo lực đẩy Archimedes'],
    [34, 'mô phỏng cầu trượt nước công viên'],
    [35, 'mô phỏng vòng quay mặt trời khổng lồ'],
    [36, 'mô phỏng tàu lượn siêu tốc bảo toàn năng lượng'],
    [37, 'mô phỏng pháo hoa nổ tung nhiều tầng trên trời'],
    [38, 'mô phỏng sóng xung kích hạt nhân'],
    [39, 'mô phỏng núi lửa phun trào dung nham'],
    [40, 'mô phỏng lốc xoáy hút vật thể bay lên'],
    [41, 'mô phỏng sóng thần ập vào bờ biển'],
    [42, 'mô phỏng lò phản ứng tokamak'],
    [43, 'mô phỏng cầu trục nâng container cảng biển'],
    [44, 'mô phỏng thang máy đối trọng'],
    [45, 'mô phỏng hộp số hành tinh planetary gear'],
    [46, 'mô phỏng băng chuyền phân loại sản phẩm nhà máy'],
    [47, 'mô phỏng hệ thống treo ô tô qua gờ giảm tốc'],
    [48, 'mô phỏng kính thiên văn James Webb mở gương'],
    [49, 'mô phỏng sao chổi bay ngang để lại đuôi plasma'],
    [50, 'mô phỏng quỹ đạo trọng lực slingshot quanh sao mộc'],
    [51, 'mô phỏng tiểu hành tinh va chạm bề mặt mặt trăng tạo hố'],
    [52, 'simulate roche limit tidal disruption of a moon'],
    [53, 'simulate cyber city traffic intersection flow'],
    [54, 'simulate flock of boids flocking in 3D space'],
    [55, 'simulate double pendulum chaos trail in 3D'],
    [56, 'simulate wave equation ripple tank in 3D'],
    [57, 'simulate soft body jelly cube bouncing'],
    [58, 'simulate ragdoll falling down stairs'],
    [59, 'simulate cloth flag blowing in wind'],
    [60, 'simulate magnetic levitation maglev train'],
  ];

  it.each(NON_EARTH_DIVERSE_PROMPTS)(
    'Test %i: "%s" is recognized as universal/physics sim and NOT hijacked into single-planet planets_3d',
    (_idx, prompt) => {
      expect(isUniversalSimulationPrompt(prompt)).toBe(true);
      expect(isCelestialDrawOrSimPrompt(prompt)).toBe(false);
      expect(isPhysicsOrBlackHolePrompt(prompt)).toBe(true);
      const intent = classifyImplicitVisualIntent(prompt);
      expect(intent.preferPhysicsSim).toBe(true);
      const cfg = parsePhysicsSimConfig(prompt);
      expect(cfg.type).not.toBe('planets_3d');
    }
  );

  const CATALOG_SPECIFIC_PROMPTS: Array<[number, string, string]> = [
    [61, 'mô phỏng mặt phẳng nghiêng góc 30 độ', 'incline'],
    [62, 'mô phỏng rơi tự do từ độ cao 80m', 'free_fall'],
    [63, 'mô phỏng hệ ròng rọc atwood', 'pulley'],
    [64, 'mô phỏng 3 định luật newton', 'newton_laws'],
    [65, 'mô phỏng ném xiên góc 45 độ', 'projectile'],
    [66, 'mô phỏng va chạm đàn hồi hai xe', 'collision'],
    [67, 'mô phỏng khí lý tưởng PV=nRT', 'ideal_gas'],
    [68, 'mô phỏng con lắc đơn', 'pendulum'],
    [69, 'mô phỏng con lắc lò xo tắt dần', 'spring'],
    [70, 'mô phỏng giao thoa sóng cơ 2 nguồn', 'wave'],
    [71, 'mô phỏng điện trường và lực lorentz', 'electric_field'],
    [72, 'mô phỏng từ trường nam châm', 'magnetic_field'],
    [73, 'mô phỏng cảm ứng điện từ faraday', 'electromagnetic_induction'],
    [74, 'mô phỏng giao thoa khe y-âng', 'double_slit'],
    [75, 'mô phỏng phóng xạ bán rã', 'radioactive'],
    [76, 'mô phỏng phân hạch hạt nhân u235', 'nuclear_fission'],
    [77, 'mô phỏng nhiệt hạch tokamak', 'nuclear_fusion'],
    [78, 'mô phỏng đường hầm lượng tử', 'quantum_tunneling'],
    [79, 'mô phỏng nguyên tử bohr', 'bohr_atom'],
    [80, 'mô phỏng giãn nở thời gian tương đối', 'time_dilation'],
    [81, 'mô phỏng máy gia tốc hạt lhc', 'particle_accelerator'],
    [82, 'mô phỏng hố đen gargantua', 'blackhole'],
    [83, 'mô phỏng hệ mặt trời quay quanh mặt trời', 'solar_system'],
    [84, 'mô phỏng mạch arduino uno nhấp nháy led', 'circuit_eda'],
    [85, 'mô phỏng mạch redstone minecraft piston', 'redstone_3d'],
    [86, 'mô phỏng 100 định lí vật lý', 'theorem_lab'],
    [87, 'mô phỏng vụ nổ thùng 3d sandbox', 'sandbox_3d'],
    [88, 'mô phỏng vòi rồng lốc xoáy 3d', 'sandbox_3d'],
    [89, 'mô phỏng núi lửa phun trào 3d', 'sandbox_3d'],
    [90, 'mô phỏng sóng thần đại dương 3d', 'sandbox_3d'],
  ];

  it.each(CATALOG_SPECIFIC_PROMPTS)(
    'Test %i: catalog prompt "%s" resolves accurately to "%s"',
    (_idx, prompt, expectedType) => {
      expect(matchCatalogPhysicsSimType(undefined, prompt)).toBe(expectedType);
      expect(parsePhysicsSimConfig(prompt).type).toBe(expectedType);
    }
  );

  const PURE_QA_OR_NON_HIJACK: Array<[number, string]> = [
    [91, 'mô phỏng là gì?'],
    [92, 'simulation là gì trong tin học?'],
    [93, 'incursion trong marvel nghĩa là gì?'],
    [94, 'trái đất nặng bao nhiêu?'],
    [95, 'sao hỏa cách trái đất bao xa?'],
    [96, 'giải thích định luật bảo toàn năng lượng'],
    [97, 'hố đen được hình thành như thế nào?'],
    [98, 'so sánh three.js và babylon.js'],
    [99, 'three.js là gì?'],
    [100, 'hôm nay thời tiết thế nào?'],
  ];

  it.each(PURE_QA_OR_NON_HIJACK)(
    'Test %i: Q&A prompt "%s" stays plain_qa and is never hijacked into simulation',
    (_idx, prompt) => {
      expect(classifyImplicitVisualIntent(prompt).reason).toBe('plain_qa');
      expect(isCelestialDrawOrSimPrompt(prompt)).toBe(false);
    }
  );

  // =========================================================================
  // GROUP 2 (101 - 220): 120 JSON {scripts, html} & Three.js Sanitizer Tests
  // =========================================================================
  it('Test 101: repairs exact user-reported JSON {scripts: [three@0.174.0/build/three.min.js, OrbitControls.js, gsap.min.js], html}', () => {
    const raw = JSON.stringify({
      title: 'Orbital Strike Cannon 3D',
      scripts: [
        'https://unpkg.com/three@0.174.0/build/three.min.js',
        'https://unpkg.com/three@0.174.0/examples/jsm/controls/OrbitControls.js',
        'https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.2/gsap.min.js',
      ],
      html: '<div id="hud">Ready</div><script>const scene = new THREE.Scene(); const ctrl = new THREE.OrbitControls(camera, dom); gsap.to(mesh.position, { y: 5 });</script>',
    });
    expect(isJsonLiveSimPayload(raw)).toBe(true);
    const out = buildLiveSimHtmlDoc(raw);
    expect(out.title).toBe('Orbital Strike Cannon 3D');
    expect(out.html).not.toContain('three@0.174.0/build/three.min.js');
    expect(out.html).not.toContain('<script src="https://unpkg.com/three@0.174.0/examples/jsm/controls/OrbitControls.js">');
    expect(out.html).toContain('https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.2/gsap.min.js');
    expect(out.html).toContain('<script type="importmap">');
    expect(out.html).toContain('https://esm.sh/three@0.174.0');
    expect(out.html).toContain('<script type="module">');
    expect(out.html).toContain('window.OrbitControls = __TM_OrbitControls');
  });

  const BROKEN_CDN_VARIANTS: Array<[number, string, string]> = Array.from({ length: 40 }, (_, idx) => {
    const ver = ['0.150.0', '0.155.0', '0.160.0', '0.164.1', '0.168.0', '0.170.0', '0.172.0', '0.174.0'][idx % 8];
    const cdn = [
      `https://unpkg.com/three@${ver}/build/three.min.js`,
      `https://cdn.jsdelivr.net/npm/three@${ver}/build/three.min.js`,
      `https://cdnjs.cloudflare.com/ajax/libs/three.js/${ver}/three.min.js`,
      `https://unpkg.com/three@${ver}/build/three.js`,
    ][idx % 4];
    const addon = [
      `https://unpkg.com/three@${ver}/examples/jsm/controls/OrbitControls.js`,
      `https://cdn.jsdelivr.net/npm/three@${ver}/examples/jsm/environments/RoomEnvironment.js`,
    ][idx % 2];
    return [102 + idx, cdn, addon];
  });

  it.each(BROKEN_CDN_VARIANTS)(
    'Test %i: strips broken Three CDN (%s) + JSM script (%s) and upgrades classic script to module',
    (_idx, coreUrl, jsmUrl) => {
      const html = `<!DOCTYPE html><html><head><title>Sim</title></head><body><script src="${coreUrl}"></script><script src="${jsmUrl}"></script><script>const s = new THREE.Scene(); const c = new OrbitControls(cam, el);</script></body></html>`;
      const fixed = inject3DImportMapIntoHtml(html);
      expect(fixed).not.toContain(`src="${coreUrl}"`);
      expect(fixed).not.toContain(`src="${jsmUrl}"`);
      expect(fixed).toContain('<script type="importmap">');
      expect(fixed).toContain('<script type="module">');
      expect(fixed).toContain("import * as __TM_THREE_NS from 'three';");
    }
  );

  // Tests 142 - 171: 30 isJsonLiveSimPayload true/false boundary cases
  const JSON_PAYLOAD_CASES: Array<[number, string, boolean]> = [
    [142, JSON.stringify({ html: '<div>ok</div>', scripts: ['https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.2/gsap.min.js'] }), true],
    [143, JSON.stringify({ title: 'T1', scripts: ['https://unpkg.com/three@0.174.0/build/three.min.js'], html: '<canvas></canvas>' }), true],
    [144, JSON.stringify({ scripts: [], html: '<script type="module">import * as THREE from "three";</script>' }), true],
    [145, JSON.stringify({ html: '<!DOCTYPE html><html><body>hi</body></html>' }), true],
    [146, JSON.stringify({ title: 'Only scripts', scripts: ['https://cdn.jsdelivr.net/npm/p5@1.9.0/lib/p5.min.js'] }), true],
    [147, JSON.stringify({ css: 'body{margin:0}', html: '<div id="a"></div>', js: 'console.log(1)' }), true],
    [148, JSON.stringify({ styles: ['https://example.com/a.css'], html: '<p>x</p>' }), true],
    [149, JSON.stringify({ type: 'sandbox_3d', preset: 'cosmic_incursion' }), false],
    [150, JSON.stringify({ type: 'planets_3d', bodies: ['earth'] }), false],
    [151, JSON.stringify({ title: 'Mesh', category: 'shape_4d', model4d: { shape: 'tesseract' } }), false],
    [152, JSON.stringify({ title: 'Robot', category: 'object_3d', parts: [{ shape: 'box', size: [1, 1, 1] }] }), false],
    [153, JSON.stringify({ board: 'esp32', components: [], wires: [] }), false],
    [154, JSON.stringify({ action: 'dalle.text2im', action_input: '{"prompt":"earth"}', html: 'x' }), false],
    [155, JSON.stringify({ html: 123, scripts: 'invalid' }), false],
    [156, '[1, 2, 3]', false],
    [157, '<!DOCTYPE html><html><body></body></html>', false],
    [158, '{ broken json "html": "abc"', false],
    [159, JSON.stringify({ nodes: [], edges: [] }), false],
    [160, JSON.stringify({ columns: ['A'], rows: [['1']] }), false],
    [161, JSON.stringify({ format: 'minecraft-redstone-3d', blocks: [] }), false],
    [162, JSON.stringify({ html: '<canvas id="c"></canvas>', css: 'canvas{width:100%}', js: 'new THREE.Scene()' }), true],
    [163, JSON.stringify({ title: 'A'.repeat(120), html: '<div></div>', scripts: [] }), true],
    [164, JSON.stringify({ html: '', scripts: [] }), true],
    [165, JSON.stringify({ scripts: ['javascript:alert(1)'], html: '<div>safe</div>' }), true],
    [166, JSON.stringify({ styles: ['javascript:alert(2)'], html: '<div>safe</div>' }), true],
    [167, JSON.stringify({ title: 'Fluid', html: '<canvas></canvas>', js: 'const w = new CANNON.World();' }), true],
    [168, JSON.stringify({ title: 'GSAP', scripts: ['https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.2/gsap.min.js'], html: '<div id="box"></div>' }), true],
    [169, JSON.stringify({ html: '<script>const THREE = {}; new THREE.Scene();</script>', scripts: ['https://unpkg.com/three@0.174.0/build/three.min.js'] }), true],
    [170, JSON.stringify({ html: '<script>class OrbitControls {}</script>', scripts: ['https://unpkg.com/three@0.174.0/examples/jsm/controls/OrbitControls.js'] }), true],
    [171, JSON.stringify({ hello: 'world' }), false],
  ];

  it.each(JSON_PAYLOAD_CASES)(
    'Test %i: isJsonLiveSimPayload evaluates correctly -> %s',
    (_idx, payload, expected) => {
      expect(isJsonLiveSimPayload(payload)).toBe(expected);
    }
  );

  // Tests 172 - 220: 49 buildLiveSimHtmlDoc security, wrapping, title, ESM, and edge-case tests
  const LIVE_SIM_DOC_CASES: Array<[number, string, (res: { title: string; html: string }) => void]> = [
    [172, JSON.stringify({ title: 'XSS Guard', scripts: ['javascript:alert(1)', 'https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.2/gsap.min.js'], html: '<div id="x"></div>' }), (res) => {
      expect(res.html).not.toContain('javascript:alert(1)');
      expect(res.html).toContain('gsap.min.js');
    }],
    [173, JSON.stringify({ title: 'Space Title Check', html: '<div>ok</div>' }), (res) => {
      expect(res.title).toBe('Space Title Check');
    }],
    [174, '<!-- title: Heart Pumping 3D -->\n<script type="module">import * as THREE from "three";</script>', (res) => {
      expect(res.title).toBe('Heart Pumping 3D');
      expect(res.html).toContain('<script type="importmap">');
    }],
    [175, '// title: Rocket Stage Separation\nimport * as THREE from "three";\nconst s = new THREE.Scene();', (res) => {
      expect(res.title).toBe('Rocket Stage Separation');
      expect(res.html).toContain('<script type="module">');
    }],
    [176, '<title>Domino Chain Reaction</title><script type="module">import * as CANNON from "cannon-es";</script>', (res) => {
      expect(res.title).toBe('Domino Chain Reaction');
      expect(res.html).toContain('https://esm.sh/cannon-es@0.20.0');
    }],
    [177, JSON.stringify({ html: '<!DOCTYPE html><html><head><title>Inner</title></head><body><canvas></canvas></body></html>', css: '.a{color:red}', scripts: ['https://unpkg.com/three@0.174.0/build/three.min.js'], js: 'new THREE.Scene();' }), (res) => {
      expect(res.html).toContain('.a{color:red}');
      expect(res.html).not.toContain('build/three.min.js');
      expect(res.html).toContain('<script type="importmap">');
      expect(res.html).toContain('<script type="module">');
    }],
    [178, JSON.stringify({ title: 'No Duplicate THREE', scripts: ['https://unpkg.com/three@0.174.0/build/three.min.js'], html: '<script>const THREE = { custom: true }; const c = new OrbitControls();</script>' }), (res) => {
      expect(res.html).not.toContain('const THREE = Object.assign');
      expect(res.html).toContain('const OrbitControls = __TM_OrbitControls;');
    }],
    [179, JSON.stringify({ title: 'Cannon Compat', scripts: ['https://unpkg.com/three@0.174.0/build/three.min.js', 'https://unpkg.com/cannon-es@0.20.0/dist/cannon-es.js'], html: '<script>const w = new CANNON.World(); const s = new THREE.Scene();</script>' }), (res) => {
      expect(res.html).toContain("import * as __TM_CANNON from 'cannon-es';");
      expect(res.html).toContain('window.CANNON = __TM_CANNON;');
    }],
    [180, JSON.stringify({ title: 'Preserve Working P5', scripts: ['https://cdn.jsdelivr.net/npm/p5@1.9.0/lib/p5.min.js'], html: '<script>function setup(){createCanvas(400,400);}</script>' }), (res) => {
      expect(res.html).toContain('p5.min.js');
      expect(res.html).not.toContain('<script type="importmap">');
    }],
  ];

  // Expand to 49 deterministic checks (172..220)
  for (let i = 181; i <= 220; i++) {
    const topic = `Sim_${i}`;
    LIVE_SIM_DOC_CASES.push([
      i,
      JSON.stringify({
        title: `Auto ${topic}`,
        scripts: [
          'https://unpkg.com/three@0.174.0/build/three.min.js',
          'https://unpkg.com/three@0.174.0/examples/jsm/controls/OrbitControls.js',
          'https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.2/gsap.min.js',
        ],
        css: `#hud-${i}{position:fixed;top:8px;left:8px;}`,
        html: `<div id="hud-${i}">${topic}</div>`,
        js: `const scene_${i} = new THREE.Scene(); const ctrl_${i} = new OrbitControls(cam, el); gsap.to({}, {});`,
      }),
      (res) => {
        expect(res.title).toBe(`Auto ${topic}`);
        expect(res.html).toContain(`#hud-${i}`);
        expect(res.html).not.toContain('three@0.174.0/build/three.min.js');
        expect(res.html).toContain('gsap/3.12.2/gsap.min.js');
        expect(res.html).toContain('__sim_err');
        const idempotent = inject3DImportMapIntoHtml(res.html);
        expect(idempotent.match(/type="importmap"/g)?.length).toBe(1);
      },
    ]);
  }

  it.each(LIVE_SIM_DOC_CASES)(
    'Test %i: buildLiveSimHtmlDoc builds sanitized runnable HTML doc',
    (_idx, input, assertFn) => {
      assertFn(buildLiveSimHtmlDoc(input));
    }
  );

  // =========================================================================
  // GROUP 3 (221 - 320): 100 Sandbox 3D Presets, Forces & Explosions Tests
  // =========================================================================
  it.each(
    SANDBOX_3D_PRESET_LIST.map((p, idx) => [221 + idx, p.id, p.label] as [number, string, string])
  )(
    'Test %i: sandbox preset "%s" (%s) generates non-empty 3D entities & valid physics parameters',
    (_idx, presetId) => {
      const cfg = buildSandbox3DConfig('', { type: 'sandbox_3d', preset: presetId });
      expect(cfg.preset).toBe(presetId);
      expect(cfg.entities.length).toBeGreaterThanOrEqual(4);
      expect(cfg.restitution).toBeGreaterThanOrEqual(0);
      expect(cfg.restitution).toBeLessThanOrEqual(1);
      expect(cfg.friction).toBeGreaterThanOrEqual(0);
      for (const e of cfg.entities) {
        expect(e.position).toHaveLength(3);
        expect(e.size).toHaveLength(3);
      }
    }
  );

  // Tests 231 - 260: 30 custom sandbox entity + clamp tests
  const SANDBOX_ENTITY_CASES: Array<[number, any, (cfg: ReturnType<typeof buildSandbox3DConfig>) => void]> = Array.from(
    { length: 30 },
    (_, idx) => {
      const shapes = ['box', 'sphere', 'cylinder', 'cone', 'torus'] as const;
      const forceModes = ['repel', 'attract', 'vortex', 'buoyancy'] as const;
      const shape = shapes[idx % shapes.length];
      const fMode = forceModes[idx % forceModes.length];
      return [
        231 + idx,
        {
          type: 'sandbox_3d',
          sandbox3d: {
            gravityY: idx === 0 ? -99 : idx === 1 ? 99 : -9.81,
            restitution: idx % 2 === 0 ? 1.5 : 0.4,
            friction: idx % 3 === 0 ? -1 : 0.35,
            airDrag: 0.08,
            forces: [{ kind: fMode, strength: 16, center: [0, 1.5, 0], radius: 12 }],
            blastRadius: 2 + (idx % 10),
            blastPower: 10 + idx * 2,
            entities: [
              { id: `e1_${idx}`, shape, size: [1, 1, 1], position: [0, 3, 0], mass: 2, color: '#38bdf8' },
              { id: `e2_${idx}`, shape: 'sphere', size: [0.8, 0.8, 0.8], position: [2, 3, 0], mass: 3, color: '#f97316' },
            ],
          },
        },
        (cfg) => {
          expect(cfg.entities).toHaveLength(2);
          expect(cfg.entities[0].shape).toBe(shape);
          expect(cfg.forces[0].kind).toBe(fMode);
          expect(cfg.gravityY).toBeGreaterThanOrEqual(-40);
          expect(cfg.gravityY).toBeLessThanOrEqual(20);
          expect(cfg.restitution).toBeGreaterThanOrEqual(0);
          expect(cfg.restitution).toBeLessThanOrEqual(1);
          expect(cfg.friction).toBeGreaterThanOrEqual(0);
        },
      ];
    }
  );

  it.each(SANDBOX_ENTITY_CASES)(
    'Test %i: custom sandbox3d config preserves entities and clamps bounds safely',
    (_idx, rawObj, check) => {
      check(buildSandbox3DConfig('', rawObj));
    }
  );

  // Tests 261 - 290: 30 explosion radial impulse inverse-falloff & boundary tests
  const BLAST_CASES: Array<[number, number, number, number, number, number]> = Array.from({ length: 30 }, (_, i) => {
    const dist = 0.4 + i * 0.35;
    const radius = 8.0;
    const strength = 24.0;
    return [261 + i, dist, 0, 0, radius, strength];
  });

  it.each(BLAST_CASES)(
    'Test %i: computeExplosionRadialImpulse at dx=%s produces valid outward impulse & uplift inside radius',
    (_idx, dx, dy, dz, radius, strength) => {
      const res = computeExplosionRadialImpulse([dx, dy, dz], 2.0, [0, 0, 0], strength, radius);
      if (dx < radius) {
        expect(res.impulse[0]).toBeGreaterThan(0);
        expect(res.impulse[1]).toBeGreaterThan(0);
        expect(res.impulse[2]).toBe(0);
        expect(res.attenuation).toBeGreaterThan(0);
      } else {
        expect(res.impulse).toEqual([0, 0, 0]);
        expect(res.attenuation).toBe(0);
      }
    }
  );

  // Tests 291 - 320: 30 force-field vector tests across modes (repel, attract, vortex, buoyancy, directional)
  const FORCE_MODES_30: Array<[number, 'repel' | 'attract' | 'vortex' | 'buoyancy' | 'directional', number, number, number]> = Array.from(
    { length: 30 },
    (_, i) => {
      const modes: Array<'repel' | 'attract' | 'vortex' | 'buoyancy' | 'directional'> = [
        'repel',
        'attract',
        'vortex',
        'buoyancy',
        'directional',
      ];
      const mode = modes[i % 5];
      return [291 + i, mode, 1.5 + (i % 4), 0.5, -1.0];
    }
  );

  it.each(FORCE_MODES_30)(
    'Test %i: computeForceFieldVector("%s") points in physically accurate direction',
    (_idx, mode, px, py, pz) => {
      const vec = computeForceFieldVector([px, py, pz], [0, 0, 0], 2.0, {
        kind: mode,
        strength: 16,
        center: [0, 1.8, 0],
        direction: [1, 0, 0],
        radius: 14,
      });
      if (mode === 'repel') {
        expect(vec[0]).toBeGreaterThan(0);
      } else if (mode === 'attract') {
        expect(vec[0]).toBeLessThan(0);
      } else if (mode === 'buoyancy' || mode === 'vortex') {
        expect(vec[1]).toBeGreaterThan(0);
      } else if (mode === 'directional') {
        expect(vec[0]).toBeCloseTo(16, 4);
      }
    }
  );

  // =========================================================================
  // GROUP 4 (321 - 420): 100 Mathematical Physics Simulation Kernel Tests
  // =========================================================================
  // Tests 321 - 350: 30 projectile & free-fall kinematic invariants
  const KINEMATIC_CASES: Array<[number, number, number]> = Array.from({ length: 30 }, (_, i) => [
    321 + i,
    12 + i * 1.2, // v0
    15 + (i % 6) * 10, // angleDeg
  ]);

  it.each(KINEMATIC_CASES)(
    'Test %i: projectile max height & stepped flight match conservation for v0=%s, angle=%s°',
    (_idx, v0, angleDeg) => {
      const g = 9.81;
      const maxH = computeProjectileMaxHeight(v0, angleDeg, g);
      const range = computeProjectileTheoreticalRange(v0, angleDeg, g);
      expect(maxH).toBeGreaterThan(0);
      expect(range).toBeGreaterThan(0);
      const rad = (angleDeg * Math.PI) / 180;
      const p0 = { x: 0, y: 0, vx: v0 * Math.cos(rad), vy: v0 * Math.sin(rad), t: 0, trail: [], landed: false };
      const p1 = stepProjectile(p0, { gravity: g, drag: 0 }, 0.02);
      expect(p1.x).toBeGreaterThan(0);
      expect(p1.y).toBeGreaterThan(0);
    }
  );

  // Tests 351 - 375: 25 free-fall vacuum vs air-drag tests + harmonic spring/pendulum
  it.each(Array.from({ length: 25 }, (_, i) => [351 + i, 25 + i * 5] as [number, number]))(
    'Test %i: free fall from h0=%sm falls faster in vacuum than in air with drag',
    (_idx, h0) => {
      let st = createFreeFallState(h0, 0);
      for (let k = 0; k < 25; k++) {
        st = stepFreeFall(st, { gravity: 9.81, drag: 0.35, mass: 1.5 }, 0.02);
      }
      expect(st.yVac).toBeLessThan(h0);
      expect(st.yVac).toBeLessThan(st.yAir);
    }
  );

  // Tests 376 - 400: 25 astrophysics, quantum, nuclear, EM & wave kernel checks
  const ADVANCED_KERNEL_CASES: Array<[number, () => void]> = [
    [376, () => expect(computeSchwarzschildRadiusKm(1)).toBeCloseTo(2.953, 2)],
    [377, () => expect(computePhotonSphereRadius(2)).toBeCloseTo(3.0, 4)],
    [378, () => expect(computeIscoRadius(1, 0.99)).toBeLessThan(computeIscoRadius(1, 0))],
    [379, () => expect(computeGravitationalTimeDilation(1.5)).toBeLessThan(computeGravitationalTimeDilation(10))],
    [380, () => expect(computeEinsteinDeflectionRad(5)).toBeGreaterThan(computeEinsteinDeflectionRad(15))],
    [381, () => expect(computeWellDepthAt(0, 0, 1, 1, 2)).toBeLessThan(computeWellDepthAt(3, 3, 1, 1, 2))],
    [382, () => expect(computeGravitationalRedshiftFactor(1.4, 1.0)).toBeGreaterThan(computeGravitationalRedshiftFactor(6, 1.0))],
    [383, () => expect(evaluateDoubleSlitIntensity(0, 532, 0.6)).toBeCloseTo(1, 4)],
    [384, () => expect(wavelengthNmToRgb(450)).toMatch(/^rgb\(/)],
    [385, () => expect(computeExpectedRemaining(200, 10, 5)).toBeCloseTo(50, 4)],
    [386, () => {
      const sample = createRadioactiveSample(100);
      const after = stepRadioactiveDecay(sample, 2.0, 2.0, 1.0);
      expect(after.filter((a) => a.decayed).length).toBeGreaterThan(0);
    }],
    [387, () => expect(computeLorentzGamma(0.8)).toBeGreaterThan(1.6)],
    [388, () => expect(computeRelativisticSlowdown(1.0, 0.9).properTimeSec).toBeLessThan(0.5)],
    [389, () => expect(computeBohrLevelEnergyEv(1)).toBeCloseTo(-13.6, 1)],
    [390, () => expect(computeBohrOrbitRadiusScale(2)).toBeGreaterThan(computeBohrOrbitRadiusScale(1))],
    [391, () => expect(computeQuantumTunnelingTransmission(4, 6, 0.2)).toBeLessThan(1)],
    [392, () => expect(computeFusionTunnelingProbability(200)).toBeGreaterThan(computeFusionTunnelingProbability(40))],
    [393, () => {
      const field = computeElectricFieldAt(150, 100, [{ id: 1, x: 100, y: 100, q: 2 }]);
      expect(field.ex).toBeGreaterThan(0);
    }],
    [394, () => {
      const p = stepChargedParticle({ id: 1, x: 10, y: 50, vx: 60, vy: 0, q: 1, trail: [], alive: true }, [], 1.0, 0.02, { width: 300, height: 200 });
      expect(p.vy).not.toBe(0);
    }],
    [395, () => expect(Math.abs(computeMagneticDipoleField(200, 100, 150, 100, 0, 1, 30).bx)).toBeGreaterThan(0)],
    [396, () => {
      const mb = stepMagneticBrake(createMagneticBrakeState(10), { gravity: 9.81, magneticB: 1.5, mass: 1 }, 0.02);
      expect(Number.isFinite(mb.yBrake)).toBe(true);
    }],
    [397, () => expect(Math.abs(computeFaradayInducedEmf(10, 1, 15, -10).emfVolts)).toBeGreaterThan(0)],
    [398, () => {
      const p = stepPendulum({ theta1: 0.5, omega1: 0, theta2: 0.3, omega2: 0, trail: [], t: 0 }, { length: 1.5, gravity: 9.81, damping: 0, doublePendulum: false }, 0.02);
      expect(p.omega1).toBeLessThan(0);
    }],
    [399, () => {
      const s = stepSpring({ x: 0.4, v: 0, t: 0, history: [] }, { stiffness: 30, mass: 1, damping: 0.05 }, 0.02);
      expect(s.v).toBeLessThan(0);
    }],
    [400, () => {
      const amp = evaluateWaveField(1.2, 0.25, { frequency: 2, amplitude: 1, twoSource: true });
      expect(Number.isFinite(amp)).toBe(true);
    }],
  ];

  it.each(ADVANCED_KERNEL_CASES)('Test %i: physics kernel check', (_idx, fn) => fn());

  // Tests 401 - 420: 20 theorem lab experiments (theorems 1..20)
  it.each(Array.from({ length: 20 }, (_, i) => [401 + i, i + 1] as [number, number]))(
    'Test %i: theorem #%i evaluates cleanly without NaN across parameter sweep',
    (_idx, theoremId) => {
      const res = evaluateTheoremExperiment(theoremId, 0.5, 1.0, 0.25);
      expect(res.theoremId).toBe(theoremId);
      expect(res.curveA.length).toBe(64);
      expect(res.curveA.every((n) => Number.isFinite(n))).toBe(true);
      expect(res.metricText.length).toBeGreaterThan(0);
    }
  );

  // =========================================================================
  // GROUP 5 (421 - 500): 80 Renderer, FileGen, NeuralBridge & Integration Tests
  // =========================================================================
  it('Test 421: MarkdownRenderer renders user-reported JSON {scripts, html} directly inside LiveSim3DBox iframe', async () => {
    const jsonPayload = JSON.stringify({
      title: 'GSAP + Three Fix',
      scripts: [
        'https://unpkg.com/three@0.174.0/build/three.min.js',
        'https://unpkg.com/three@0.174.0/examples/jsm/controls/OrbitControls.js',
        'https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.2/gsap.min.js',
      ],
      html: '<div id="s"></div><script>const s = new THREE.Scene(); const c = new THREE.OrbitControls(cam, dom); gsap.to({}, {});</script>',
    });
    render(<MarkdownRenderer content={'```json\n' + jsonPayload + '\n```'} />);
    expect(await screen.findByText('GSAP + Three Fix')).toBeTruthy();
    const iframe = document.querySelector('iframe[title="GSAP + Three Fix"]') as HTMLIFrameElement | null;
    expect(iframe).toBeTruthy();
    const srcDoc = iframe?.getAttribute('srcdoc') || '';
    expect(srcDoc).not.toContain('three@0.174.0/build/three.min.js');
    expect(srcDoc).toContain('<script type="importmap">');
  });

  it('Test 422: MarkdownRenderer renders sim_3d fence cleanly with minimalist toolbar and hidden source by default', async () => {
    const md = '```sim_3d\n<!-- title: SpaceX Booster Catch -->\n<script type="module">import * as THREE from "three";</script>\n```';
    render(<MarkdownRenderer content={md} />);
    expect(await screen.findByText('SpaceX Booster Catch')).toBeTruthy();
    expect(document.querySelector('iframe[title="SpaceX Booster Catch"]')).toBeTruthy();
    fireEvent.click(screen.getByTitle('Xem mã mô phỏng'));
    expect(screen.getByText(/import \* as THREE/)).toBeTruthy();
  });

  it('Test 423: MarkdownRenderer shows compact spinner placeholder while sim_3d is streaming', () => {
    const md = 'Mô phỏng:\n```sim_3d\n<!-- title: Streaming -->\n<script type="module">import * as THREE';
    render(<MarkdownRenderer content={md} isStreaming={true} />);
    expect(screen.getByText('Đang dựng mô phỏng 3D tương tác...')).toBeTruthy();
  });

  it('Test 424: MarkdownRenderer routes ```physics with JSON {scripts, html} to LiveSim3DBox', async () => {
    const payload = JSON.stringify({
      title: 'Fallback Physics JSON HTML',
      scripts: ['https://unpkg.com/three@0.174.0/build/three.min.js'],
      html: '<script>const s = new THREE.Scene();</script>',
    });
    render(<MarkdownRenderer content={'```physics\n' + payload + '\n```'} />);
    expect(await screen.findByText('Fallback Physics JSON HTML')).toBeTruthy();
    expect(document.querySelector('iframe[title="Fallback Physics JSON HTML"]')).toBeTruthy();
  });

  it('Test 425: MarkdownRenderer routes cosmic_incursion JSON fence to UniversalSandbox3DCanvas (NOT single Earth)', async () => {
    const md = '```physics\n{"type":"sandbox_3d","preset":"cosmic_incursion","title":"Incursion Multiverse Collision"}\n```';
    render(<MarkdownRenderer content={md} />);
    expect((await screen.findAllByText('Incursion Multiverse Collision')).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByRole('button', { name: 'Mây: Bật' })).toBeNull();
  });

  // Tests 426 - 455: 30 fileGenerator exclusion tests across every simulation fence type
  const SIM_FENCE_NAMES: Array<[number, string]> = [
    [426, 'sim_3d'], [427, 'sim3d'], [428, 'sim_html'], [429, 'live_sim'], [430, 'canvas_3d'],
    [431, 'sandbox_3d'], [432, 'universal_sim'], [433, 'physics_3d'], [434, 'physics'], [435, 'physics_sim'],
    [436, 'simulation'], [437, 'sim'], [438, 'blackhole'], [439, 'black_hole'], [440, 'planets_3d'],
    [441, 'solar_system'], [442, 'incline'], [443, 'free_fall'], [444, 'pulley'], [445, 'ideal_gas'],
    [446, 'electric_field'], [447, 'double_slit'], [448, 'radioactive'], [449, 'magnetic_field'],
    [450, 'nuclear_fission'], [451, 'nuclear_fusion'], [452, 'quantum_tunneling'], [453, 'redstone_3d'],
    [454, 'circuit'], [455, 'circuit_eda'],
  ];

  it.each(SIM_FENCE_NAMES)(
    'Test %i: extractFilesFromMarkdown & extractFileOperationsFromMarkdown ignore "%s" block',
    (_idx, fence) => {
      const md = `\`\`\`${fence}\n{"title":"X","scripts":[]}\n\`\`\``;
      expect(extractFilesFromMarkdown(md)).toHaveLength(0);
      expect(extractFileOperationsFromMarkdown(md)).toHaveLength(0);
    }
  );

  // Tests 456 - 475: 20 neuralBridge system prompt & Groq token safety checks
  it('Test 456: short casual chat prompt stays lightweight (< 2800 estimated tokens) without physics/sim bloat', () => {
    const intent = classifyImplicitVisualIntent('Sao');
    const sys = getSystemPrompt(AIMode.CHAT, Language.VIETNAMESE, '', '', false, 1, {
      userPrompt: 'Sao',
      visualIntent: intent,
    });
    expect(sys).not.toContain('```sim_3d');
    expect(Math.ceil(sys.length / 3.5)).toBeLessThan(2800);
  });

  const NEURAL_SIM_PROMPTS: Array<[number, string]> = [
    [457, 'mô phỏng incursion của marvel'],
    [458, 'mô phỏng tàu starship tách tầng'],
    [459, 'mô phỏng giải phẫu tim người'],
    [460, 'mô phỏng cầu treo sập'],
    [461, 'mô phỏng domain expansion'],
    [462, 'mô phỏng núi lửa phun trào'],
    [463, 'mô phỏng lốc xoáy 3D'],
    [464, 'mô phỏng động cơ phản lực'],
    [465, 'mô phỏng domino nổ chuỗi'],
    [466, 'mô phỏng máy gia tốc hạt CERN'],
    [467, 'mô phỏng mạch arduino điều khiển servo'],
    [468, 'mô phỏng mạch redstone minecraft'],
    [469, 'mô phỏng sóng thần đại dương'],
    [470, 'mô phỏng phản ứng phân hạch urani'],
    [471, 'mô phỏng buồng plasma tokamak'],
    [472, 'mô phỏng đường hầm lượng tử'],
    [473, 'mô phỏng khí lý tưởng chuyển động brown'],
    [474, 'mô phỏng lực lorentz từ trường'],
    [475, 'mô phỏng khe y-âng giao thoa'],
  ];

  it.each(NEURAL_SIM_PROMPTS)(
    'Test %i: getSystemPrompt injects sim_3d & forbids broken three.min.js / JSON wrapper for "%s"',
    (_idx, prompt) => {
      const intent = classifyImplicitVisualIntent(prompt);
      const sys = getSystemPrompt(AIMode.CHAT, Language.VIETNAMESE, '', '', false, 1, {
        userPrompt: prompt,
        visualIntent: intent,
      });
      expect(sys).toContain('```sim_3d');
      expect(sys).toContain('three@0.174.0/build/three.min.js');
      expect(sys).toContain('https://esm.sh/three@0.174.0');
    }
  );

  // Tests 476 - 500: 25 sanity checks on orbital stability, fission/fusion, accelerator, blackhole presets, and masterBrainService guards
  it('Test 476: masterBrainService guards both preferModel3D & physics fallbacks against sim_3d and JSON scripts/html', () => {
    expect(MASTER_BRAIN_SOURCE).toContain('sim_3d|sim3d|sim_html|live_sim|canvas_3d');
    expect(MASTER_BRAIN_SOURCE).toContain('"scripts"\\s*:\\s*\\[');
  });

  it('Test 477: solar system 10 bodies step stably over 200 Keplerian ticks', () => {
    let bodies = createSolarSystemBodies('solar');
    for (let i = 0; i < 200; i++) {
      bodies = stepOrbitalBodies(bodies, 0.02, 1200, 10);
    }
    expect(bodies).toHaveLength(10);
    expect(bodies.every((b) => Number.isFinite(b.x) && Number.isFinite(b.y))).toBe(true);
  });

  it('Test 478: binary star orbital system evolves smoothly without NaN', () => {
    let bodies = createSolarSystemBodies('binary');
    for (let i = 0; i < 120; i++) {
      bodies = stepOrbitalBodies(bodies, 0.02, 1200, 4);
    }
    expect(bodies.every((b) => Number.isFinite(b.x) && Number.isFinite(b.y))).toBe(true);
  });

  it('Test 479: nuclear fission chain reaction splits nuclei', () => {
    let st = createFissionState(4, 3, 560, 300);
    st = injectThermalNeutron(st, st.nuclei[0].x - 8, st.nuclei[0].y);
    for (let i = 0; i < 30; i++) {
      st = stepNuclearFission(st, { controlRods: 0, width: 560, height: 300, deterministicSplitCount: 2 }, 0.016);
    }
    expect(st.fissionCount).toBeGreaterThan(0);
  });

  it('Test 480: nuclear fusion Tokamak steps smoothly at high temperature', () => {
    let st = createFusionState(24, 180, 560, 300);
    for (let i = 0; i < 40; i++) {
      st = stepNuclearFusion(st, { plasmaTempMK: 180, width: 560, height: 300 }, 0.016);
    }
    expect(st.ions.length).toBeGreaterThan(0);
  });

  it('Test 481: ideal gas pressure & speed stay positive and finite', () => {
    const g = createIdealGasParticles(20, 350, { width: 400, height: 260 });
    const step = stepIdealGas(g, { minX: 10, maxX: 390, minY: 10, maxY: 250 }, 400, 0.016);
    expect(step.particles).toHaveLength(20);
    expect(step.vRms).toBeGreaterThan(0);
  });

  it('Test 482: particle accelerator LHC & cyclotron modes step smoothly', () => {
    let st = createAcceleratorState('lhc');
    st = triggerBeamCollision(st, 260, 150, 6.8);
    for (let i = 0; i < 20; i++) {
      st = stepParticleAccelerator(st, { mode: 'lhc', rfVoltageMV: 15, magneticB: 8.3, width: 520, height: 300 }, 0.016);
    }
    expect(st.tracks.length).toBeGreaterThan(0);
  });

  it('Test 483: Newton Laws 1, 2, 3 states step cleanly', () => {
    for (const law of [1, 2, 3] as const) {
      let st = createNewtonLawsState(law, 4);
      st = stepNewtonLaws(st, { law, mass: 2, mass2: 4, appliedForceN: 12, frictionMu: 0.1, gravity: 9.81 }, 0.02);
      expect(Number.isFinite(st.x1)).toBe(true);
    }
  });

  it('Test 484: all 6 black hole presets have valid spin and diskOuterRs', () => {
    expect(BLACK_HOLE_PRESET_LIST).toHaveLength(6);
    for (const p of BLACK_HOLE_PRESET_LIST) {
      expect(p.spin).toBeGreaterThan(0);
      expect(p.diskOuterRs).toBeGreaterThan(5);
    }
  });

  it('Test 485: all 25 celestial bodies have valid positive NASA gravityMs2', () => {
    expect(CELESTIAL_BODIES).toHaveLength(25);
    for (const b of CELESTIAL_BODIES) {
      expect(b.gravityMs2).toBeGreaterThan(0);
    }
  });

  it('Test 486: PHYSICS_CATALOG contains all 29 simulation categories uniquely', () => {
    const ids = new Set(PHYSICS_CATALOG.map((c) => c.id));
    expect(ids.size).toBe(29);
    expect(ids.has('sandbox_3d')).toBe(true);
  });

  // Tests 487 - 500: 14 additional diverse physics/live-sim roundtrip checks
  const FINAL_ROUNDTRIP: Array<[number, string, string]> = [
    [487, 'sim_3d', '<!-- title: Quantum Lattice -->\n<script type="module">import * as THREE from "three";</script>'],
    [488, 'sim3d', '<!-- title: Dyson Swarm -->\n<script type="module">import * as THREE from "three";</script>'],
    [489, 'sim_html', '<!DOCTYPE html><html><head><title>Wave Tank</title></head><body><canvas></canvas></body></html>'],
    [490, 'live_sim', '<div id="v"></div><script src="https://unpkg.com/three@0.174.0/build/three.min.js"></script><script>new THREE.Scene();</script>'],
    [491, 'canvas_3d', 'import * as CANNON from "cannon-es"; const w = new CANNON.World();'],
    [492, 'sim_3d', JSON.stringify({ title: 'JSON Inside sim_3d', scripts: ['https://unpkg.com/three@0.174.0/build/three.min.js'], html: '<script>new THREE.Scene();</script>' })],
    [493, 'sim_3d', '<!-- title: Heart Valve -->\n<canvas id="heart"></canvas>'],
    [494, 'sim_3d', '<!-- title: Turbine CFD -->\n<script type="module">import { OrbitControls } from "three/addons/controls/OrbitControls.js";</script>'],
    [495, 'sim_3d', '<!-- title: DNA Helicase -->\n<script type="module">import * as THREE from "three";</script>'],
    [496, 'sim_3d', '<!-- title: Domino Chain -->\n<script type="module">import * as CANNON from "cannon-es";</script>'],
    [497, 'sim_3d', '<!-- title: Bridge Collapse -->\n<script type="module">import * as CANNON from "cannon-es";</script>'],
    [498, 'sim_3d', '<!-- title: Starship Landing -->\n<script type="module">import * as THREE from "three";</script>'],
    [499, 'sim_3d', '<!-- title: Aurora Magnetosphere -->\n<script type="module">import * as THREE from "three";</script>'],
    [500, 'sim_3d', '<!-- title: Marvel Incursion Live -->\n<script type="module">import * as THREE from "three"; import * as CANNON from "cannon-es";</script>'],
  ];

  it.each(FINAL_ROUNDTRIP)(
    'Test %i: roundtrip (%s) builds clean non-erroring simulation HTML doc',
    (_idx, _lang, body) => {
      const built = buildLiveSimHtmlDoc(body);
      expect(built.title.length).toBeGreaterThan(0);
      expect(built.html).toContain('__sim_err');
      expect(built.html).not.toContain('three@0.174.0/build/three.min.js');
    }
  );
});
