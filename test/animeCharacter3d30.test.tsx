import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { Document, WebIO } from '@gltf-transform/core';
import {
  MODEL_MATERIAL_PRESETS,
  normalizeMaterialPreset,
  delightImagePixels,
  generateNormalMapDataFromPixels,
  createNormalMapTextureFromPixels,
  createToonGradientMap,
  createAnimeToonMaterial,
  createInvertedHullOutline,
  optimizeGlbBuffer,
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

describe('Anime Character 3D Pipeline (30 tests)', () => {
  // 1-4: Material presets & alias normalization
  it('01. exposes anime_toon preset in MODEL_MATERIAL_PRESETS', () => {
    const preset = MODEL_MATERIAL_PRESETS.find((p) => p.id === 'anime_toon');
    expect(preset).toBeDefined();
    expect(preset?.label).toBe('Anime MToon');
    expect(preset?.metalness).toBe(0);
    expect(preset?.preservePartColor).toBe(true);
  });

  it('02. normalizes anime/mtoon/cel/vrm aliases to anime_toon', () => {
    expect(normalizeMaterialPreset('anime')).toBe('anime_toon');
    expect(normalizeMaterialPreset('mtoon')).toBe('anime_toon');
    expect(normalizeMaterialPreset('cel')).toBe('anime_toon');
    expect(normalizeMaterialPreset('vrm')).toBe('anime_toon');
  });

  it('03. normalizes uppercase and whitespace anime_toon values', () => {
    expect(normalizeMaterialPreset('  ANIME_TOON  ')).toBe('anime_toon');
  });

  it('04. keeps existing presets intact alongside anime_toon', () => {
    const ids = MODEL_MATERIAL_PRESETS.map((p) => p.id);
    expect(ids).toContain('auto');
    expect(ids).toContain('anime_toon');
    expect(ids.length).toBeGreaterThanOrEqual(5);
  });

  // 5-9: Delighting baked shadows
  it('05. delightImagePixels lifts dark baked shadows closer to foreground mean', () => {
    const w = 8;
    const h = 8;
    const src = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const lit = x < 4 ? 190 : 90;
        src[i] = lit;
        src[i + 1] = lit;
        src[i + 2] = lit;
        src[i + 3] = 255;
      }
    }
    const out = delightImagePixels(src, w, h, 0.85, 2);
    const leftDiff = out[0] - out[7 * 4];
    const origDiff = src[0] - src[7 * 4];
    expect(leftDiff).toBeLessThan(origDiff);
    expect(out[7 * 4]).toBeGreaterThan(src[7 * 4]);
  });

  it('06. delightImagePixels preserves transparent alpha cutouts untouched', () => {
    const src = new Uint8ClampedArray([
      10, 20, 30, 0,
      200, 180, 160, 255,
      80, 80, 80, 10,
      190, 170, 150, 255,
    ]);
    const out = delightImagePixels(src, 2, 2, 0.9, 1);
    expect(out[0]).toBe(10);
    expect(out[1]).toBe(20);
    expect(out[2]).toBe(30);
    expect(out[3]).toBe(0);
    expect(out[11]).toBe(10);
  });

  it('07. delightImagePixels preserves dark ink outlines (luminance < 24)', () => {
    const src = new Uint8ClampedArray(4 * 4 * 4);
    for (let i = 0; i < 16; i++) {
      const p = i * 4;
      const isInk = i === 0;
      src[p] = isInk ? 8 : 200;
      src[p + 1] = isInk ? 8 : 180;
      src[p + 2] = isInk ? 12 : 160;
      src[p + 3] = 255;
    }
    const out = delightImagePixels(src, 4, 4, 1.0, 2);
    expect(out[0]).toBe(8);
    expect(out[1]).toBe(8);
    expect(out[2]).toBe(12);
  });

  it('08. delightImagePixels returns identical RGB when strength is 0', () => {
    const src = new Uint8ClampedArray([
      120, 140, 160, 255,
      60, 70, 80, 255,
      200, 190, 180, 255,
      100, 110, 120, 255,
    ]);
    const out = delightImagePixels(src, 2, 2, 0, 1);
    expect(Array.from(out)).toEqual(Array.from(src));
  });

  it('09. delightImagePixels clamps output length and values to 0..255', () => {
    const src = new Uint8ClampedArray(4 * 4 * 4).fill(250);
    const out = delightImagePixels(src, 4, 4, 1.0, 3);
    expect(out.length).toBe(src.length);
    for (const v of out) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(255);
    }
  });

  // 10-14: Sobel tangent-space Normal Map
  it('10. flat image yields neutral tangent-space normal (~128, ~128, 255)', () => {
    const src = new Uint8ClampedArray(4 * 4 * 4).fill(140);
    for (let i = 3; i < src.length; i += 4) src[i] = 255;
    const nMap = generateNormalMapDataFromPixels(src, 4, 4, 2.0);
    expect(nMap.width).toBe(4);
    expect(nMap.height).toBe(4);
    const p = (1 * 4 + 1) * 4;
    expect(nMap.data[p]).toBeCloseTo(128, 0);
    expect(nMap.data[p + 1]).toBeCloseTo(128, 0);
    expect(nMap.data[p + 2]).toBe(255);
  });

  it('11. vertical hair-strand edge tilts normal along X axis', () => {
    const w = 6;
    const h = 4;
    const src = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = (y * w + x) * 4;
        const v = x >= 3 ? 240 : 40;
        src[p] = src[p + 1] = src[p + 2] = v;
        src[p + 3] = 255;
      }
    }
    const nMap = generateNormalMapDataFromPixels(src, w, h, 2.0);
    const edgeIdx = (2 * w + 2) * 4;
    expect(nMap.data[edgeIdx]).not.toBe(128);
    expect(nMap.data[edgeIdx + 1]).toBeCloseTo(128, 0);
  });

  it('12. horizontal clothing-fold edge tilts normal along Y axis', () => {
    const w = 4;
    const h = 6;
    const src = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = (y * w + x) * 4;
        const v = y >= 3 ? 235 : 35;
        src[p] = src[p + 1] = src[p + 2] = v;
        src[p + 3] = 255;
      }
    }
    const nMap = generateNormalMapDataFromPixels(src, w, h, 2.0);
    const edgeIdx = (2 * w + 2) * 4;
    expect(nMap.data[edgeIdx]).toBeCloseTo(128, 0);
    expect(nMap.data[edgeIdx + 1]).not.toBe(128);
  });

  it('13. generated normals are approximately unit-length vectors', () => {
    const w = 4;
    const h = 4;
    const src = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      const p = i * 4;
      src[p] = src[p + 1] = src[p + 2] = (i * 19) % 255;
      src[p + 3] = 255;
    }
    const nMap = generateNormalMapDataFromPixels(src, w, h, 2.5);
    const p = (2 * w + 2) * 4;
    const nx = (nMap.data[p] / 255) * 2 - 1;
    const ny = (nMap.data[p + 1] / 255) * 2 - 1;
    const nz = (nMap.data[p + 2] / 255) * 2 - 1;
    expect(Math.hypot(nx, ny, nz)).toBeCloseTo(1, 1);
  });

  it('14. createNormalMapTextureFromPixels uses NoColorSpace and LinearFilter', () => {
    const src = new Uint8ClampedArray(4 * 4 * 4).fill(128);
    const tex = createNormalMapTextureFromPixels(src, 4, 4, 2.0);
    expect(tex).toBeInstanceOf(THREE.DataTexture);
    expect(tex.colorSpace).toBe(THREE.NoColorSpace);
    expect(tex.minFilter).toBe(THREE.LinearFilter);
    expect(tex.magFilter).toBe(THREE.LinearFilter);
    tex.dispose();
  });

  // 15-17: Stepped Toon Gradient Map
  it('15. createToonGradientMap defaults to 3 crisp cel-shading bands', () => {
    const tex = createToonGradientMap();
    expect(tex.image.width).toBe(3);
    expect(tex.image.height).toBe(1);
    expect(tex.minFilter).toBe(THREE.NearestFilter);
    expect(tex.magFilter).toBe(THREE.NearestFilter);
    expect(tex.generateMipmaps).toBe(false);
    tex.dispose();
  });

  it('16. createToonGradientMap supports 2-band and 4-band palettes', () => {
    const g2 = createToonGradientMap(2);
    const g4 = createToonGradientMap(4);
    expect(g2.image.width).toBe(2);
    expect(g4.image.width).toBe(4);
    g2.dispose();
    g4.dispose();
  });

  it('17. createToonGradientMap ends on full highlight 255', () => {
    const g3 = createToonGradientMap(3);
    const bytes = g3.image.data as Uint8Array;
    expect(bytes[8]).toBe(255);
    expect(bytes[9]).toBe(255);
    expect(bytes[10]).toBe(255);
    expect(bytes[11]).toBe(255);
    g3.dispose();
  });

  // 18-20: Anime MToon Material
  it('18. createAnimeToonMaterial marks userData.isAnimeToon = true', () => {
    const mat = createAnimeToonMaterial({ color: '#f472b6' });
    expect(mat).toBeInstanceOf(THREE.MeshToonMaterial);
    expect(mat.userData.isAnimeToon).toBe(true);
    expect(mat.color.getHexString()).toBe('f472b6');
    mat.gradientMap?.dispose();
    mat.dispose();
  });

  it('19. createAnimeToonMaterial enables transparency when opacity < 0.99', () => {
    const mat = createAnimeToonMaterial({ opacity: 0.6 });
    expect(mat.transparent).toBe(true);
    expect(mat.opacity).toBeCloseTo(0.6);
    mat.gradientMap?.dispose();
    mat.dispose();
  });

  it('20. createAnimeToonMaterial accepts custom gradientMap and normalMap', () => {
    const grad = createToonGradientMap(4);
    const norm = createNormalMapTextureFromPixels(new Uint8ClampedArray(16 * 4).fill(128), 4, 4);
    const mat = createAnimeToonMaterial({ gradientMap: grad, normalMap: norm, emissive: '#22d3ee', emissiveIntensity: 0.5 });
    expect(mat.gradientMap).toBe(grad);
    expect(mat.normalMap).toBe(norm);
    expect(mat.emissiveIntensity).toBeCloseTo(0.5);
    mat.dispose();
    grad.dispose();
    norm.dispose();
  });

  // 21-23: Inverted-hull Ink Outline
  it('21. createInvertedHullOutline uses BackSide ShaderMaterial', () => {
    const src = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
    src.name = 'Head';
    const outline = createInvertedHullOutline(src, 0.025, '#18142c');
    expect(outline.userData.isAnimeOutline).toBe(true);
    expect(outline.name).toBe('Head__anime_outline');
    const mat = outline.material as THREE.ShaderMaterial;
    expect(mat.side).toBe(THREE.BackSide);
    expect(mat.uniforms.uThickness.value).toBeCloseTo(0.025);
    src.geometry.dispose();
    (src.material as THREE.Material).dispose();
    mat.dispose();
  });

  it('22. createInvertedHullOutline clamps extreme thickness safely', () => {
    const src = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 8));
    const thin = createInvertedHullOutline(src, 0.0001);
    const thick = createInvertedHullOutline(src, 2.0);
    expect((thin.material as THREE.ShaderMaterial).uniforms.uThickness.value).toBe(0.002);
    expect((thick.material as THREE.ShaderMaterial).uniforms.uThickness.value).toBe(0.08);
    src.geometry.dispose();
    (thin.material as THREE.Material).dispose();
    (thick.material as THREE.Material).dispose();
  });

  it('23. createInvertedHullOutline disables shadow casting and receiving', () => {
    const src = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
    const outline = createInvertedHullOutline(src);
    expect(outline.castShadow).toBe(false);
    expect(outline.receiveShadow).toBe(false);
    src.geometry.dispose();
    (outline.material as THREE.Material).dispose();
  });

  // 24: GLB Optimization via @gltf-transform/core
  it('24. optimizeGlbBuffer repacks valid GLB and stamps TheMaster generator', async () => {
    const doc = new Document();
    const buf = doc.createBuffer('MainBuffer');
    const pos = doc.createAccessor('Pos')
      .setType('VEC3')
      .setArray(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]))
      .setBuffer(buf);
    const prim = doc.createPrimitive().setAttribute('POSITION', pos);
    const mesh = doc.createMesh('Tri').addPrimitive(prim);
    const scene = doc.createScene('Test');
    const node = doc.createNode('Root').setMesh(mesh);
    scene.addChild(node);
    // Attach a minimal 1x1 PNG texture with valid image bytes
    const png1x1 = new Uint8Array([
      137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82,
      0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137,
      0, 0, 0, 13, 73, 68, 65, 84, 120, 156, 99, 248, 207, 192, 0, 0,
      3, 1, 1, 0, 24, 221, 141, 176, 0, 0, 0, 0, 73, 69, 78, 68,
      174, 66, 96, 130,
    ]);
    doc.createTexture('Pixel').setMimeType('image/png').setImage(png1x1);
    const io = new WebIO();
    const raw = await io.writeBinary(doc);
    const inputBuf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;

    const optimized = await optimizeGlbBuffer(inputBuf);
    const view = new DataView(optimized);
    expect(view.getUint32(0, true)).toBe(0x46546c67); // 'glTF' magic
    const outDoc = await io.readBinary(new Uint8Array(optimized));
    expect((outDoc.getRoot().getAsset().extras as Record<string, unknown>)?.studio).toBe('TheMaster 3D Studio');
    expect(outDoc.getRoot().listMeshes().length).toBe(1);
    expect(outDoc.getRoot().listTextures().length).toBe(1);
    expect(outDoc.getRoot().listScenes().length).toBe(1);
  });

  // 25-27: ThreeDViewer source invariants
  it('25. ThreeDViewer accepts .vrm and registers VRMLoaderPlugin', () => {
    const code = readSrc('src/components/ThreeDViewer.tsx');
    expect(code).toContain('accept=".obj,.glb,.gltf,.vrm,.stl"');
    expect(code).toContain('new VRMLoaderPlugin(parser)');
    expect(code).toContain('VRMUtils.rotateVRM0');
  });

  it('26. ThreeDViewer includes minimal MToon, Outline, and conditional VRM Expression controls', () => {
    const code = readSrc('src/components/ThreeDViewer.tsx');
    expect(code).toContain('<span>MToon</span>');
    expect(code).toContain('<span>Outline</span>');
    expect(code).toContain('aria-label="VRM Expression"');
    expect(code).toContain('vrmExpressions.length > 0');
  });

  it('27. ThreeDViewer optimizes exported GLB with optimizeGlbBuffer', () => {
    const code = readSrc('src/components/ThreeDViewer.tsx');
    expect(code).toContain('optimizeGlbBuffer(result)');
  });

  // 28: Model3DPanel anime_toon integration & disposal
  it('28. Model3DPanel supports anime_toon swapping, PBR restore, and GPU disposal', () => {
    const code = readSrc('src/components/Model3DPanel.tsx');
    expect(code).toContain("activePreset === 'anime_toon'");
    expect(code).toContain('createAnimeToonMaterial(');
    expect(code).toContain('createInvertedHullOutline(');
    expect(code).toContain('rec.mesh.material = rec.material;');
    expect(code).toContain('prevSceneObjs.toonGradientMap.dispose()');
    expect(code).toContain('prevSceneObjs.toonMaterials.forEach');
    expect(code).toContain('prevSceneObjs.outlineMeshes.forEach');
  });

  // 29: neuralBridge.ts 4-step pipeline prompt & vendor scrub
  it('29. neuralBridge.ts encodes the 4-step 2D->3D anime prompt with no leaked vendor labels', () => {
    const code = readSrc('src/lib/neuralBridge.ts');
    expect(code).toContain('QUY TRÌNH DỰNG KHỐI THREE.JS 3D TỪ ẢNH MẪU');
    expect(code).toContain('Delighting');
    expect(code).toContain('Multi-View Consistency');
    expect(code).toContain('Normal Map');
    expect(code).toContain('material:"anime_toon"');
    expect(code).toContain('.vrm');
    expect(code).toContain('@gltf-transform/core');
    expect(code).toContain('TMkingreal');
    expect(code).not.toContain('GEMINI_API_KEY');
    expect(code).not.toContain('OpenAI');
    expect(code).not.toContain('Anthropic');
  });

  // 30: Strict 98-file invariant inside src/
  it('30. keeps src/ strictly at 98 files', () => {
    const count = countFilesRecursive(path.join(process.cwd(), 'src'));
    expect(count).toBe(98);
  });
});
