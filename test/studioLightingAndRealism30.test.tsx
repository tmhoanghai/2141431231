// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import {
  STUDIO_LIGHTING_PRESETS,
  STUDIO_LIGHTING_PRESET_LIST,
  buildStudioRoomScene,
  disposeStudioRoomScene,
  createSoftContactShadowTexture,
  configureQualityShadow,
  inferCharacterPartRole,
  upgradeCharacterMaterialToPhysical,
  createAnimeToonMaterial,
} from '../src/lib/threeMaterials';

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

describe('Studio Lighting Controls & Realistic 3D Character (30 tests)', () => {
  // 01-04: Lighting presets
  it('01. exposes all 4 calibrated studio lighting presets', () => {
    expect(STUDIO_LIGHTING_PRESET_LIST.map((p) => p.id)).toEqual([
      'studio',
      'golden',
      'cinema',
      'night',
    ]);
  });

  it('02. studio preset uses warm key and cool fill/rim contrast', () => {
    const p = STUDIO_LIGHTING_PRESETS.studio;
    const key = new THREE.Color(p.keyColor);
    const fill = new THREE.Color(p.fillColor);
    const rim = new THREE.Color(p.rimColor);
    expect(key.r).toBeGreaterThan(key.b);
    expect(fill.b).toBeGreaterThanOrEqual(fill.r);
    expect(rim.b).toBeGreaterThan(rim.r);
  });

  it('03. golden preset boosts warm key intensity relative to night preset', () => {
    expect(STUDIO_LIGHTING_PRESETS.golden.keyIntensity).toBeGreaterThan(
      STUDIO_LIGHTING_PRESETS.night.keyIntensity
    );
  });

  it('04. cinema preset uses strong cyan/cool rim light and lower fill for dramatic depth', () => {
    const c = STUDIO_LIGHTING_PRESETS.cinema;
    expect(c.rimIntensity).toBeGreaterThan(c.fillIntensity * 3);
    expect(c.exposure).toBeGreaterThan(0.9);
  });

  // 05-08: Procedural softbox IBL room
  it('05. buildStudioRoomScene creates shell, bounce floor, and 5 softbox panels', () => {
    const room = buildStudioRoomScene();
    const meshes: THREE.Mesh[] = [];
    room.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) meshes.push(obj as THREE.Mesh);
    });
    expect(meshes.length).toBe(7);
    disposeStudioRoomScene(room);
  });

  it('06. buildStudioRoomScene includes emissive-scaled softbox panels (> 1.0 HDR luminance)', () => {
    const room = buildStudioRoomScene();
    let maxChannel = 0;
    room.traverse((obj) => {
      const m = (obj as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
      if (m?.color) {
        maxChannel = Math.max(maxChannel, m.color.r, m.color.g, m.color.b);
      }
    });
    expect(maxChannel).toBeGreaterThan(2);
    disposeStudioRoomScene(room);
  });

  it('07. buildStudioRoomScene uses BackSide shell so interior reflections never clip', () => {
    const room = buildStudioRoomScene();
    const shell = room.children[0] as THREE.Mesh;
    expect((shell.material as THREE.MeshBasicMaterial).side).toBe(THREE.BackSide);
    disposeStudioRoomScene(room);
  });

  it('08. disposeStudioRoomScene runs cleanly without throwing', () => {
    const room = buildStudioRoomScene();
    expect(() => disposeStudioRoomScene(room)).not.toThrow();
  });

  // 09-11: Shadow quality configuration
  it('09. configureQualityShadow enables castShadow and applies mapSize & radius', () => {
    const dir = new THREE.DirectionalLight('#ffffff', 2);
    configureQualityShadow(dir, 2048, 3.8, -0.0003, 0.022, 4.5);
    expect(dir.castShadow).toBe(true);
    expect(dir.shadow.mapSize.x).toBe(2048);
    expect(dir.shadow.mapSize.y).toBe(2048);
    expect(dir.shadow.radius).toBe(4.5);
  });

  it('10. configureQualityShadow sets acne-free bias and normalBias', () => {
    const dir = new THREE.DirectionalLight('#ffffff', 2);
    configureQualityShadow(dir, 1024, 5, -0.0004, 0.025, 3);
    expect(dir.shadow.bias).toBeCloseTo(-0.0004);
    expect(dir.shadow.normalBias).toBeCloseTo(0.025);
  });

  it('11. configureQualityShadow sets tight symmetric orthographic frustum bounds', () => {
    const dir = new THREE.DirectionalLight('#ffffff', 2);
    configureQualityShadow(dir, 1024, 4.2);
    expect(dir.shadow.camera.left).toBe(-4.2);
    expect(dir.shadow.camera.right).toBe(4.2);
    expect(dir.shadow.camera.top).toBe(4.2);
    expect(dir.shadow.camera.bottom).toBe(-4.2);
    expect(dir.shadow.camera.far).toBeGreaterThan(20);
  });

  // 12-13: Dual-falloff AO contact shadow
  it('12. createSoftContactShadowTexture returns a CanvasTexture', () => {
    const tex = createSoftContactShadowTexture(128);
    expect(tex).toBeInstanceOf(THREE.CanvasTexture);
    expect(tex.image.width).toBe(128);
    expect(tex.image.height).toBe(128);
    tex.dispose();
  });

  it('13. createSoftContactShadowTexture enforces a minimum 64px resolution', () => {
    const tex = createSoftContactShadowTexture(16);
    expect(tex.image.width).toBe(64);
    tex.dispose();
  });

  // 14-19: Character part role inference (English + Vietnamese)
  it('14. infers eye role from eye/iris/cornea/mắt names', () => {
    expect(inferCharacterPartRole('LeftEye_Iris')).toBe('eye');
    expect(inferCharacterPartRole('cornea_lens')).toBe('eye');
    expect(inferCharacterPartRole('tròng mắt trái')).toBe('eye');
  });

  it('15. infers hair role from hair/bang/ponytail/tóc names', () => {
    expect(inferCharacterPartRole('FrontHair_Bangs')).toBe('hair');
    expect(inferCharacterPartRole('Ponytail')).toBe('hair');
    expect(inferCharacterPartRole('lọn tóc mái')).toBe('hair');
  });

  it('16. infers skin role from skin/face/head/body/da/mặt names', () => {
    expect(inferCharacterPartRole('Head_Face_Skin')).toBe('skin');
    expect(inferCharacterPartRole('body_torso')).toBe('skin');
    expect(inferCharacterPartRole('da mặt')).toBe('skin');
  });

  it('17. infers cloth role from dress/skirt/jacket/váy/áo names', () => {
    expect(inferCharacterPartRole('SailorDress')).toBe('cloth');
    expect(inferCharacterPartRole('PleatedSkirt')).toBe('cloth');
    expect(inferCharacterPartRole('áo khoác')).toBe('cloth');
  });

  it('18. infers metal role from armor/sword/gold/giáp/kiếm names', () => {
    expect(inferCharacterPartRole('ShoulderArmor')).toBe('metal');
    expect(inferCharacterPartRole('GoldBuckle')).toBe('metal');
    expect(inferCharacterPartRole('thanh kiếm')).toBe('metal');
  });

  it('19. falls back to generic for unknown props', () => {
    expect(inferCharacterPartRole('floor_crate_01')).toBe('generic');
    expect(inferCharacterPartRole('')).toBe('generic');
  });

  // 20-25: Realistic MeshPhysicalMaterial upgrades
  it('20. upgrades eye material to glossy clearcoat cornea MeshPhysicalMaterial', () => {
    const src = new THREE.MeshStandardMaterial({ color: '#38bdf8', roughness: 0.5 });
    const out = upgradeCharacterMaterialToPhysical(src, 'eye', 8) as THREE.MeshPhysicalMaterial;
    expect(out).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    expect(out.clearcoat).toBe(1.0);
    expect(out.clearcoatRoughness).toBeCloseTo(0.04);
    expect(out.roughness).toBeLessThanOrEqual(0.12);
    expect(out.ior).toBeCloseTo(1.48);
    expect(out.envMapIntensity).toBeGreaterThan(1.3);
    src.dispose();
    out.dispose();
  });

  it('21. upgrades hair material with anisotropy and silky sheen', () => {
    const src = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.8 });
    const out = upgradeCharacterMaterialToPhysical(src, 'hair', 4) as THREE.MeshPhysicalMaterial;
    expect(out).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    expect(out.anisotropy).toBeCloseTo(0.65);
    expect(out.sheen).toBeCloseTo(0.38);
    expect(out.clearcoat).toBeCloseTo(0.25);
    expect(out.roughness).toBeLessThanOrEqual(0.48);
    src.dispose();
    out.dispose();
  });

  it('22. upgrades skin material with matte roughness and warm velvety sheen', () => {
    const src = new THREE.MeshStandardMaterial({ color: '#f5d0b5', roughness: 0.2, metalness: 0.3 });
    const out = upgradeCharacterMaterialToPhysical(src, 'skin', 4) as THREE.MeshPhysicalMaterial;
    expect(out).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    expect(out.metalness).toBe(0);
    expect(out.roughness).toBeGreaterThanOrEqual(0.58);
    expect(out.sheen).toBeCloseTo(0.42);
    src.dispose();
    out.dispose();
  });

  it('23. upgrades cloth material with soft micro-fiber sheen and matte roughness', () => {
    const src = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.3 });
    const out = upgradeCharacterMaterialToPhysical(src, 'cloth', 4) as THREE.MeshPhysicalMaterial;
    expect(out).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    expect(out.sheen).toBeCloseTo(0.62);
    expect(out.roughness).toBeGreaterThanOrEqual(0.78);
    expect(out.metalness).toBe(0);
    src.dispose();
    out.dispose();
  });

  it('24. upgrades metal material with high metalness, low roughness, and anisotropy', () => {
    const src = new THREE.MeshStandardMaterial({ color: '#d4af37', roughness: 0.6, metalness: 0.4 });
    const out = upgradeCharacterMaterialToPhysical(src, 'metal', 4) as THREE.MeshPhysicalMaterial;
    expect(out).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    expect(out.metalness).toBeGreaterThanOrEqual(0.82);
    expect(out.roughness).toBeLessThanOrEqual(0.3);
    expect(out.anisotropy).toBeCloseTo(0.45);
    src.dispose();
    out.dispose();
  });

  it('25. leaves generic, existing MeshPhysicalMaterial, and anime toon materials untouched', () => {
    const std = new THREE.MeshStandardMaterial({ color: '#999' });
    const phys = new THREE.MeshPhysicalMaterial({ color: '#fff' });
    const toon = createAnimeToonMaterial({ color: '#f472b6' });
    expect(upgradeCharacterMaterialToPhysical(std, 'generic')).toBe(std);
    expect(upgradeCharacterMaterialToPhysical(phys, 'skin')).toBe(phys);
    expect(upgradeCharacterMaterialToPhysical(toon, 'hair')).toBe(toon);
    std.dispose();
    phys.dispose();
    toon.gradientMap?.dispose();
    toon.dispose();
  });

  // 26-27: ThreeDViewer (#avatar-viewer .character-model) invariants
  it('26. ThreeDViewer targets #avatar-viewer .character-model with all 3 lighting sliders and 4-light rig', () => {
    const code = readSrc('src/components/ThreeDViewer.tsx');
    expect(code).toContain('id="avatar-viewer"');
    expect(code).toContain('character-model');
    expect(code).toContain('aria-label="Ambient Intensity"');
    expect(code).toContain('aria-label="Key Light Rotation"');
    expect(code).toContain('aria-label="Shadow Softness"');
    expect(code).toContain('STUDIO_LIGHTING_PRESET_LIST');
    expect(code).toContain('buildStudioRoomScene()');
    expect(code).toContain('fillLight');
    expect(code).toContain('createSoftContactShadowTexture');
    expect(code).toContain('upgradeCharacterMaterialToPhysical');
    expect(code).toContain('configureQualityShadow');
  });

  it('27. ThreeDViewer stays minimal with proper GPU disposal and no backdrop-filter or pulsing dots', () => {
    const code = readSrc('src/components/ThreeDViewer.tsx');
    expect(code).not.toContain('backdrop-blur');
    expect(code).not.toContain('backdropFilter');
    expect(code).not.toContain('animate-pulse');
    expect(code).toContain('disposeStudioRoomScene(studioRoom)');
    expect(code).toContain('contactShadowGeo.dispose()');
    expect(code).toContain('contactShadowMat.dispose()');
    expect(code).toContain('contactShadowTex.dispose()');
  });

  // 28: Model3DPanel studio rig & preset drawer
  it('28. Model3DPanel integrates softbox IBL, fillLight, Key Light Rotation, Shadow Softness, and PBR character upgrades', () => {
    const code = readSrc('src/components/Model3DPanel.tsx');
    expect(code).toContain('buildStudioRoomScene()');
    expect(code).toContain('disposeStudioRoomScene(studioRoom)');
    expect(code).toContain('configureQualityShadow(');
    expect(code).toContain('fillLight');
    expect(code).toContain('aria-label="Key Light Rotation"');
    expect(code).toContain('aria-label="Shadow Softness"');
    expect(code).toContain('STUDIO_LIGHTING_PRESET_LIST');
    expect(code).toContain('upgradeCharacterMaterialToPhysical(');
  });

  // 29: neuralBridge.ts prompt realism & vendor scrub
  it('29. neuralBridge.ts encodes realistic PBR + 4-light studio guidance with clean branding', () => {
    const code = readSrc('src/lib/neuralBridge.ts');
    expect(code).toContain('MeshPhysicalMaterial');
    expect(code).toContain('sheen');
    expect(code).toContain('clearcoat');
    expect(code).toContain('anisotropy');
    expect(code).toContain('PCFSoftShadowMap');
    expect(code).toContain('shadow.normalBias');
    expect(code).toContain('RoomEnvironment');
    expect(code).toContain('TMkingreal');
    expect(code).not.toContain('GEMINI_API_KEY');
    expect(code).not.toContain('OpenAI');
    expect(code).not.toContain('Anthropic');
  });

  // 30: Strict 98-file invariant inside src/
  it('30. keeps src/ strictly at 98 files', () => {
    expect(countFilesRecursive(path.join(process.cwd(), 'src'))).toBe(98);
  });
});
