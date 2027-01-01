import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  CHARACTER_POSE_PRESETS,
  MESH_QUALITY_LIST,
  MESH_QUALITY_PRESETS,
  applyBasicCharacterPose,
  inspectMeshPrintability,
} from '../src/lib/threeMaterials';

const ROOT = path.resolve(__dirname, '..');
const readText = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

describe('Fix black-flash flicker, STL/print inspection, quality presets, poses, and 5-step pipeline (30 tests)', () => {
  const viewerSrc = readText('src/components/ThreeDViewer.tsx');
  const panelSrc = readText('src/components/Model3DPanel.tsx');
  const materialsSrc = readText('src/lib/threeMaterials.ts');
  const neuralSrc = readText('src/lib/neuralBridge.ts');

  // --- 1–6: WebGL black-flash fixes in ThreeDViewer.tsx ---
  it('1. ThreeDViewer disables transparent canvas (alpha: false)', () => {
    expect(viewerSrc).toMatch(/new THREE\.WebGLRenderer\(\{[\s\S]*?alpha:\s*false/);
  });

  it('2. ThreeDViewer enables preserveDrawingBuffer to prevent frame swap black flashes', () => {
    expect(viewerSrc).toContain('preserveDrawingBuffer: true');
  });

  it('3. ThreeDViewer calls renderer.setClearColor matching opaque background', () => {
    expect(viewerSrc).toContain('renderer.setClearColor(initBg, 1)');
    expect(viewerSrc).toContain('renderer.setClearColor(nextBg, 1)');
  });

  it('4. ThreeDViewer guards shadowMap on software WebGL renderers', () => {
    expect(viewerSrc).toContain('renderer.shadowMap.enabled = !isSoftwareGl');
  });

  it('5. ThreeDViewer attaches and cleans up webglcontextlost/restored handlers', () => {
    expect(viewerSrc).toContain("addEventListener('webglcontextlost'");
    expect(viewerSrc).toContain("addEventListener('webglcontextrestored'");
    expect(viewerSrc).toContain("removeEventListener('webglcontextlost'");
    expect(viewerSrc).toContain("removeEventListener('webglcontextrestored'");
    expect(viewerSrc).toContain('if (cancelled || contextLost) return;');
  });

  it('6. ThreeDViewer contactShadow prevents Z-fighting with polygonOffset and grid gap', () => {
    expect(viewerSrc).toContain('polygonOffset: true');
    expect(viewerSrc).toContain('contactShadow.renderOrder = 1');
    expect(viewerSrc).toContain('grid.position.y = modelBox.min.y - 0.04');
  });

  // --- 7–11: WebGL black-flash fixes in Model3DPanel.tsx ---
  it('7. Model3DPanel disables transparent canvas (alpha: false)', () => {
    expect(panelSrc).toMatch(/new THREE\.WebGLRenderer\(\{[\s\S]*?alpha:\s*false/);
  });

  it('8. Model3DPanel enables preserveDrawingBuffer', () => {
    expect(panelSrc).toContain('preserveDrawingBuffer: true');
  });

  it('9. Model3DPanel syncs renderer.setClearColor with sceneBgColor', () => {
    expect(panelSrc).toContain('renderer.setClearColor(sceneBgColor, 1)');
  });

  it('10. Model3DPanel attaches and cleans up webglcontextlost/restored handlers', () => {
    expect(panelSrc).toContain("addEventListener('webglcontextlost'");
    expect(panelSrc).toContain("addEventListener('webglcontextrestored'");
    expect(panelSrc).toContain("removeEventListener('webglcontextlost'");
    expect(panelSrc).toContain("removeEventListener('webglcontextrestored'");
    expect(panelSrc).toContain('if (isContextLost) return;');
  });

  it('11. Model3DPanel contactShadow uses polygonOffset and renderOrder', () => {
    expect(panelSrc).toContain('polygonOffset: true');
    expect(panelSrc).toContain('contactShadowMesh.renderOrder = 1');
  });

  // --- 12–16: STL import/export & UI integration ---
  it('12. ThreeDViewer imports STLLoader and STLExporter', () => {
    expect(viewerSrc).toContain("from 'three/examples/jsm/loaders/STLLoader.js'");
    expect(viewerSrc).toContain("from 'three/examples/jsm/exporters/STLExporter.js'");
  });

  it('13. ThreeDViewer infers and accepts .stl files', () => {
    expect(viewerSrc).toContain("if (probe.includes('.stl')");
    expect(viewerSrc).toContain('accept=".obj,.glb,.gltf,.vrm,.stl"');
  });

  it('14. ThreeDViewer handles .stl upload and binary STL download', () => {
    expect(viewerSrc).toContain("ext === 'stl'");
    expect(viewerSrc).toContain('const handleDownloadStl');
    expect(viewerSrc).toContain('exporter.parse(target, { binary: true })');
  });

  it('15. ThreeDViewer displays quiet Watertight / boundary-edge readout', () => {
    expect(viewerSrc).toContain('inspectMeshPrintability(prepared)');
    expect(viewerSrc).toContain('· Watertight');
    expect(viewerSrc).toContain('hở');
  });

  it('16. ThreeDViewer renders detail quality buttons and VRM pose selector', () => {
    expect(viewerSrc).toContain('aria-label="Detail Quality"');
    expect(viewerSrc).toContain('MESH_QUALITY_LIST');
    expect(viewerSrc).toContain('aria-label="Character Pose"');
    expect(viewerSrc).toContain('CHARACTER_POSE_PRESETS');
  });

  // --- 17–21: inspectMeshPrintability functional checks ---
  it('17. inspectMeshPrintability detects a closed BoxGeometry as watertight', () => {
    const group = new THREE.Group();
    group.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)));
    const report = inspectMeshPrintability(group);
    expect(report.triangles).toBe(12);
    expect(report.boundaryEdges).toBe(0);
    expect(report.degenerateTris).toBe(0);
    expect(report.isWatertight).toBe(true);
  });

  it('18. inspectMeshPrintability detects an open PlaneGeometry as non-watertight', () => {
    const group = new THREE.Group();
    group.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2)));
    const report = inspectMeshPrintability(group);
    expect(report.triangles).toBe(2);
    expect(report.boundaryEdges).toBe(4);
    expect(report.isWatertight).toBe(false);
  });

  it('19. inspectMeshPrintability detects zero-area degenerate triangles', () => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 2, 0, 0], 3)
    );
    const group = new THREE.Group();
    group.add(new THREE.Mesh(geo));
    const report = inspectMeshPrintability(group);
    expect(report.triangles).toBe(1);
    expect(report.degenerateTris).toBe(1);
    expect(report.isWatertight).toBe(false);
  });

  it('20. inspectMeshPrintability ignores anime outline child meshes', () => {
    const group = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
    const outline = new THREE.Mesh(new THREE.PlaneGeometry(1, 1));
    outline.userData.isAnimeOutline = true;
    group.add(body, outline);
    const report = inspectMeshPrintability(group);
    expect(report.triangles).toBe(12);
    expect(report.isWatertight).toBe(true);
  });

  it('21. inspectMeshPrintability returns empty non-watertight report for empty group', () => {
    const report = inspectMeshPrintability(new THREE.Group());
    expect(report.triangles).toBe(0);
    expect(report.vertices).toBe(0);
    expect(report.isWatertight).toBe(false);
  });

  // --- 22–25: MESH_QUALITY_PRESETS & applyBasicCharacterPose ---
  it('22. MESH_QUALITY_LIST defines draft, standard, and high presets in ascending fidelity', () => {
    expect(MESH_QUALITY_LIST.map((q) => q.id)).toEqual(['draft', 'standard', 'high']);
    expect(MESH_QUALITY_PRESETS.draft.shadowMapSize).toBeLessThan(MESH_QUALITY_PRESETS.standard.shadowMapSize);
    expect(MESH_QUALITY_PRESETS.standard.shadowMapSize).toBeLessThan(MESH_QUALITY_PRESETS.high.shadowMapSize);
    expect(MESH_QUALITY_PRESETS.draft.anisotropy).toBeLessThan(MESH_QUALITY_PRESETS.high.anisotropy);
  });

  it('23. CHARACTER_POSE_PRESETS includes idle, wave, hero, and tpose', () => {
    expect(CHARACTER_POSE_PRESETS.map((p) => p.id)).toEqual(['idle', 'wave', 'hero', 'tpose']);
  });

  it('24. applyBasicCharacterPose rotates mock VRM humanoid bones and resets in tpose', () => {
    const bones: Record<string, THREE.Object3D> = {
      leftUpperArm: new THREE.Object3D(),
      rightUpperArm: new THREE.Object3D(),
      rightLowerArm: new THREE.Object3D(),
      head: new THREE.Object3D(),
    };
    const mockVrm = { humanoid: { getNormalizedBoneNode: (n: string) => bones[n] ?? null } };
    expect(applyBasicCharacterPose(mockVrm, 'wave')).toBe(true);
    expect(bones.rightLowerArm.rotation.z).toBeCloseTo(-0.85, 4);
    expect(applyBasicCharacterPose(mockVrm, 'tpose')).toBe(true);
    expect(bones.rightLowerArm.rotation.z).toBeCloseTo(0, 4);
    expect(bones.leftUpperArm.rotation.z).toBeCloseTo(0, 4);
  });

  it('25. applyBasicCharacterPose safely returns false when VRM has no humanoid rig', () => {
    expect(applyBasicCharacterPose(null, 'idle')).toBe(false);
    expect(applyBasicCharacterPose({}, 'hero')).toBe(false);
  });

  // --- 26–30: 5-step pipeline prompt, compatibility & repo invariants ---
  it('26. neuralBridge includes 5-step 3D AI pipeline guidance', () => {
    expect(neuralSrc).toContain('Delighting');
    expect(neuralSrc).toContain('Multi-View');
    expect(neuralSrc).toContain('Retopology');
    expect(neuralSrc).toContain('Smart UV');
    expect(neuralSrc).toMatch(/\.stl/i);
    expect(neuralSrc).toMatch(/watertight/i);
  });

  it('27. neuralBridge preserves no-raw-HTML rule for 3D draw requests', () => {
    expect(neuralSrc).toContain('index.html');
    expect(neuralSrc).toContain('<!DOCTYPE html>');
  });

  it('28. Edited files avoid regex lookbehinds for older Safari/WebKit compatibility', () => {
    expect(viewerSrc).not.toContain('(?<');
    expect(panelSrc).not.toContain('(?<');
    expect(materialsSrc).not.toContain('(?<');
    expect(neuralSrc).not.toContain('(?<');
  });

  it('29. Viewer preserves Focus Mode selector and studio lighting controls', () => {
    expect(viewerSrc).toContain('id="avatar-viewer"');
    expect(viewerSrc).toContain('character-model');
    expect(viewerSrc).toContain('Ambient Intensity');
    expect(viewerSrc).toContain('Key Light Rotation');
    expect(viewerSrc).toContain('Shadow Softness');
  });

  it('30. src/ strictly keeps 98 files', () => {
    const files = walkFiles(path.join(ROOT, 'src'));
    expect(files.length).toBe(98);
  });
});
