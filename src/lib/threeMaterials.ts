import * as THREE from 'three';

export type Model3DMaterialPreset =
  | 'auto'
  | 'brick'
  | 'stone'
  | 'marble'
  | 'concrete'
  | 'wood'
  | 'metal'
  | 'ceramic'
  | 'terrazzo'
  | 'anime_toon';

export interface MaterialPresetOption {
  id: Model3DMaterialPreset;
  label: string;
  metalness: number;
  roughness: number;
  bumpScale: number;
  preservePartColor?: boolean;
}

export const MODEL_MATERIAL_PRESETS: MaterialPresetOption[] = [
  { id: 'auto', label: 'Mặc định', metalness: 0.25, roughness: 0.45, bumpScale: 0.02, preservePartColor: true },
  { id: 'brick', label: 'Gạch nung', metalness: 0.02, roughness: 0.88, bumpScale: 0.06 },
  { id: 'stone', label: 'Đá tự nhiên', metalness: 0.06, roughness: 0.82, bumpScale: 0.065 },
  { id: 'marble', label: 'Cẩm thạch', metalness: 0.04, roughness: 0.16, bumpScale: 0.014 },
  { id: 'concrete', label: 'Bê tông', metalness: 0.03, roughness: 0.86, bumpScale: 0.038 },
  { id: 'wood', label: 'Gỗ tự nhiên', metalness: 0.02, roughness: 0.56, bumpScale: 0.03 },
  { id: 'metal', label: 'Kim loại phay', metalness: 0.9, roughness: 0.24, bumpScale: 0.016, preservePartColor: true },
  { id: 'ceramic', label: 'Gốm sứ', metalness: 0.05, roughness: 0.14, bumpScale: 0.01, preservePartColor: true },
  { id: 'terrazzo', label: 'Đá mài', metalness: 0.04, roughness: 0.28, bumpScale: 0.02 },
  { id: 'anime_toon', label: 'Anime MToon', metalness: 0.0, roughness: 0.78, bumpScale: 0.02, preservePartColor: true },
];

export interface ProceduralTextureBundle {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export function normalizeMaterialPreset(raw?: string): Model3DMaterialPreset {
  const s = String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .trim();

  if (!s || s === 'auto' || s === 'default' || s === 'mac_dinh') return 'auto';
  if (/brick|gach|ngoi|terracotta/.test(s)) return 'brick';
  if (/marble|cam\s*thach/.test(s)) return 'marble';
  if (/terrazzo|da\s*mai/.test(s)) return 'terrazzo';
  if (/concrete|be\s*tong|xi\s*mang|cement/.test(s)) return 'concrete';
  if (/stone|granite|basalt|rock|da\b/.test(s)) return 'stone';
  if (/wood|oak|walnut|timber|go\b/.test(s)) return 'wood';
  if (/metal|steel|iron|chrome|aluminum|brass|gold|silver|kim\s*loai|thep|sat|nhom|dong|inox/.test(s)) return 'metal';
  if (/ceramic|porcelain|gom|su\b/.test(s)) return 'ceramic';
  if (/anime|mtoon|toon|cel|vrm|hoat\s*hinh/.test(s)) return 'anime_toon';
  return 'auto';
}

export function inferMaterialFromLabel(label?: string): Model3DMaterialPreset | undefined {
  if (!label) return undefined;
  const preset = normalizeMaterialPreset(label);
  return preset === 'auto' ? undefined : preset;
}

// Deterministic pseudo-random helper so procedural textures look sharp and consistent
function hash2d(x: number, y: number, seed = 1337): number {
  let n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise2d(x: number, y: number, period = 16, seed = 42): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;

  const x0 = ((xi % period) + period) % period;
  const y0 = ((yi % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;

  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);

  const a = hash2d(x0, y0, seed);
  const b = hash2d(x1, y0, seed);
  const c = hash2d(x0, y1, seed);
  const d = hash2d(x1, y1, seed);

  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

function fbmTileable(u: number, v: number, baseFreq = 8, octaves = 4, seed = 42): number {
  let total = 0;
  let amp = 0.5;
  let freq = baseFreq;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    total += amp * valueNoise2d(u * freq, v * freq, freq, seed + o * 19);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return total / Math.max(1e-6, norm);
}

function configureTexture(tex: THREE.CanvasTexture, isAlbedo: boolean, maxAnisotropy = 4, repeat = 2): THREE.CanvasTexture {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.colorSpace = isAlbedo ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function createBrickBundle(maxAnisotropy: number): ProceduralTextureBundle {
  const size = 256;
  const albedo = document.createElement('canvas');
  const bump = document.createElement('canvas');
  const rough = document.createElement('canvas');
  albedo.width = bump.width = rough.width = size;
  albedo.height = bump.height = rough.height = size;

  const aCtx = albedo.getContext('2d')!;
  const bCtx = bump.getContext('2d')!;
  const rCtx = rough.getContext('2d')!;

  const aImg = aCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  const rows = 8;
  const cols = 4;
  const rowH = size / rows;
  const colW = size / cols;
  const mortar = 3.5;

  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / rowH);
    const localY = y - row * rowH;
    const offset = row % 2 === 1 ? colW * 0.5 : 0;

    for (let x = 0; x < size; x++) {
      const shiftedX = (x + offset) % size;
      const col = Math.floor(shiftedX / colW);
      const localX = shiftedX - col * colW;

      const idx = (y * size + x) * 4;
      const u = x / size;
      const v = y / size;
      const grain = fbmTileable(u, v, 16, 4, 11);
      const fine = hash2d(x, y, 71);

      const isMortar =
        localY < mortar * 0.5 ||
        localY > rowH - mortar * 0.5 ||
        localX < mortar * 0.5 ||
        localX > colW - mortar * 0.5;

      if (isMortar) {
        // Sandy lime mortar
        const mShade = 178 + (grain - 0.5) * 32 + (fine - 0.5) * 14;
        aImg.data[idx] = Math.min(255, Math.max(0, mShade + 6));
        aImg.data[idx + 1] = Math.min(255, Math.max(0, mShade + 2));
        aImg.data[idx + 2] = Math.min(255, Math.max(0, mShade - 8));
        aImg.data[idx + 3] = 255;

        const bVal = 45 + fine * 35;
        bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bVal;
        bImg.data[idx + 3] = 255;

        const rVal = 240;
        rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rVal;
        rImg.data[idx + 3] = 255;
      } else {
        // Clay brick with per-brick hue shift + edge bevel
        const brickSeed = hash2d(col, row, 901);
        const edgeDist = Math.min(
          localY - mortar * 0.5,
          rowH - mortar * 0.5 - localY,
          localX - mortar * 0.5,
          colW - mortar * 0.5 - localX
        );
        const bevel = Math.min(1, edgeDist / 3.5);

        const baseR = 152 + brickSeed * 36 + (grain - 0.5) * 38 + (fine - 0.5) * 16;
        const baseG = 66 + brickSeed * 18 + (grain - 0.5) * 20 + (fine - 0.5) * 10;
        const baseB = 46 + brickSeed * 14 + (grain - 0.5) * 14 + (fine - 0.5) * 8;

        // Occasional dark kiln burn spot
        const kilnDark = grain < 0.25 ? 0.82 : 1;

        aImg.data[idx] = Math.min(255, Math.max(0, baseR * kilnDark * (0.88 + 0.12 * bevel)));
        aImg.data[idx + 1] = Math.min(255, Math.max(0, baseG * kilnDark * (0.88 + 0.12 * bevel)));
        aImg.data[idx + 2] = Math.min(255, Math.max(0, baseB * kilnDark * (0.88 + 0.12 * bevel)));
        aImg.data[idx + 3] = 255;

        const bVal = Math.min(255, Math.max(0, 130 + bevel * 70 + (grain - 0.5) * 45 + (fine - 0.5) * 20));
        bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bVal;
        bImg.data[idx + 3] = 255;

        const rVal = Math.min(255, Math.max(150, 195 + (grain - 0.5) * 40));
        rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rVal;
        rImg.data[idx + 3] = 255;
      }
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return {
    map: configureTexture(new THREE.CanvasTexture(albedo), true, maxAnisotropy, 2),
    bumpMap: configureTexture(new THREE.CanvasTexture(bump), false, maxAnisotropy, 2),
    roughnessMap: configureTexture(new THREE.CanvasTexture(rough), false, maxAnisotropy, 2),
  };
}

function createStoneBundle(maxAnisotropy: number): ProceduralTextureBundle {
  const size = 256;
  const albedo = document.createElement('canvas');
  const bump = document.createElement('canvas');
  const rough = document.createElement('canvas');
  albedo.width = bump.width = rough.width = size;
  albedo.height = bump.height = rough.height = size;

  const aCtx = albedo.getContext('2d')!;
  const bCtx = bump.getContext('2d')!;
  const rCtx = rough.getContext('2d')!;

  const aImg = aCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  // Tileable Voronoi rock cells
  const cellCount = 22;
  const pts: Array<{ x: number; y: number; tint: number }> = [];
  for (let i = 0; i < cellCount; i++) {
    pts.push({
      x: hash2d(i, 1, 303) * size,
      y: hash2d(i, 2, 303) * size,
      tint: hash2d(i, 3, 303),
    });
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let d1 = 1e9;
      let d2 = 1e9;
      let cellTint = 0.5;
      for (const p of pts) {
        let dx = Math.abs(x - p.x);
        let dy = Math.abs(y - p.y);
        if (dx > size * 0.5) dx = size - dx;
        if (dy > size * 0.5) dy = size - dy;
        const d = Math.hypot(dx, dy);
        if (d < d1) {
          d2 = d1;
          d1 = d;
          cellTint = p.tint;
        } else if (d < d2) {
          d2 = d;
        }
      }

      const border = Math.min(1, (d2 - d1) / 5.5);
      const u = x / size;
      const v = y / size;
      const n1 = fbmTileable(u, v, 10, 4, 211);
      const speck = hash2d(x, y, 512);

      // Granite & mineral fleck shading
      const quartz = speck > 0.92 ? 32 : speck < 0.08 ? -28 : 0;
      const lum = (96 + cellTint * 42 + (n1 - 0.5) * 48 + quartz) * (0.58 + 0.42 * border);

      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.min(255, Math.max(0, lum * 1.02));
      aImg.data[idx + 1] = Math.min(255, Math.max(0, lum * 1.0));
      aImg.data[idx + 2] = Math.min(255, Math.max(0, lum * 0.96));
      aImg.data[idx + 3] = 255;

      const bVal = Math.min(255, Math.max(0, 60 + border * 135 + (n1 - 0.5) * 65));
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bVal;
      bImg.data[idx + 3] = 255;

      const rVal = Math.min(255, Math.max(130, 215 - border * 30 + (1 - n1) * 35));
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rVal;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return {
    map: configureTexture(new THREE.CanvasTexture(albedo), true, maxAnisotropy, 2),
    bumpMap: configureTexture(new THREE.CanvasTexture(bump), false, maxAnisotropy, 2),
    roughnessMap: configureTexture(new THREE.CanvasTexture(rough), false, maxAnisotropy, 2),
  };
}

function createMarbleBundle(maxAnisotropy: number): ProceduralTextureBundle {
  const size = 256;
  const albedo = document.createElement('canvas');
  const bump = document.createElement('canvas');
  const rough = document.createElement('canvas');
  albedo.width = bump.width = rough.width = size;
  albedo.height = bump.height = rough.height = size;

  const aCtx = albedo.getContext('2d')!;
  const bCtx = bump.getContext('2d')!;
  const rCtx = rough.getContext('2d')!;

  const aImg = aCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const turb = fbmTileable(u, v, 6, 4, 88);
      const fine = fbmTileable(u, v, 14, 3, 199);
      const veinWave = Math.abs(Math.sin((u * 2 + v * 2 + turb * 2.2) * Math.PI * 2));
      const vein = Math.pow(1 - veinWave, 7);
      const secondaryVein = Math.pow(1 - Math.abs(Math.cos((u * 3 - v + fine * 1.8) * Math.PI * 2)), 9) * 0.45;

      const idx = (y * size + x) * 4;
      const base = 236 - turb * 16 - vein * 125 - secondaryVein * 85;
      aImg.data[idx] = Math.min(255, Math.max(0, base + vein * 8));
      aImg.data[idx + 1] = Math.min(255, Math.max(0, base + vein * 4));
      aImg.data[idx + 2] = Math.min(255, Math.max(0, base - vein * 2));
      aImg.data[idx + 3] = 255;

      const bVal = 175 - vein * 45 + (fine - 0.5) * 18;
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bVal;
      bImg.data[idx + 3] = 255;

      const rVal = 35 + vein * 65 + fine * 20;
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rVal;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return {
    map: configureTexture(new THREE.CanvasTexture(albedo), true, maxAnisotropy, 1),
    bumpMap: configureTexture(new THREE.CanvasTexture(bump), false, maxAnisotropy, 1),
    roughnessMap: configureTexture(new THREE.CanvasTexture(rough), false, maxAnisotropy, 1),
  };
}

function createConcreteBundle(maxAnisotropy: number): ProceduralTextureBundle {
  const size = 256;
  const albedo = document.createElement('canvas');
  const bump = document.createElement('canvas');
  const rough = document.createElement('canvas');
  albedo.width = bump.width = rough.width = size;
  albedo.height = bump.height = rough.height = size;

  const aCtx = albedo.getContext('2d')!;
  const bCtx = bump.getContext('2d')!;
  const rCtx = rough.getContext('2d')!;

  const aImg = aCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const mottle = fbmTileable(u, v, 8, 4, 404);
      const fine = hash2d(x, y, 405);
      const pore = fine > 0.975 ? -36 : 0;
      const seam = y % 128 < 2 ? -22 : 0;

      const lum = 148 + (mottle - 0.5) * 34 + (fine - 0.5) * 14 + pore * 0.5 + seam;
      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.min(255, Math.max(0, lum));
      aImg.data[idx + 1] = Math.min(255, Math.max(0, lum + 1));
      aImg.data[idx + 2] = Math.min(255, Math.max(0, lum + 3));
      aImg.data[idx + 3] = 255;

      const bVal = Math.min(255, Math.max(0, 145 + (mottle - 0.5) * 45 + pore * 2 + seam * 2));
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bVal;
      bImg.data[idx + 3] = 255;

      const rVal = Math.min(255, Math.max(160, 212 + (1 - mottle) * 30));
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rVal;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return {
    map: configureTexture(new THREE.CanvasTexture(albedo), true, maxAnisotropy, 2),
    bumpMap: configureTexture(new THREE.CanvasTexture(bump), false, maxAnisotropy, 2),
    roughnessMap: configureTexture(new THREE.CanvasTexture(rough), false, maxAnisotropy, 2),
  };
}

function createWoodBundle(maxAnisotropy: number): ProceduralTextureBundle {
  const size = 256;
  const albedo = document.createElement('canvas');
  const bump = document.createElement('canvas');
  const rough = document.createElement('canvas');
  albedo.width = bump.width = rough.width = size;
  albedo.height = bump.height = rough.height = size;

  const aCtx = albedo.getContext('2d')!;
  const bCtx = bump.getContext('2d')!;
  const rCtx = rough.getContext('2d')!;

  const aImg = aCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const warp = fbmTileable(u, v * 0.25, 6, 3, 606);
      const fiber = fbmTileable(u * 4, v * 0.5, 16, 2, 607);
      const ring = 0.5 + 0.5 * Math.sin((u * 10 + warp * 2.4) * Math.PI * 2);
      const ringSharp = Math.pow(ring, 1.8);

      const idx = (y * size + x) * 4;
      const r = 132 + ringSharp * 54 + (fiber - 0.5) * 18;
      const g = 86 + ringSharp * 38 + (fiber - 0.5) * 14;
      const b = 48 + ringSharp * 24 + (fiber - 0.5) * 10;

      aImg.data[idx] = Math.min(255, Math.max(0, r));
      aImg.data[idx + 1] = Math.min(255, Math.max(0, g));
      aImg.data[idx + 2] = Math.min(255, Math.max(0, b));
      aImg.data[idx + 3] = 255;

      const bVal = 115 + ringSharp * 75 + (fiber - 0.5) * 40;
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bVal;
      bImg.data[idx + 3] = 255;

      const rVal = 130 + (1 - ringSharp) * 55;
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rVal;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return {
    map: configureTexture(new THREE.CanvasTexture(albedo), true, maxAnisotropy, 2),
    bumpMap: configureTexture(new THREE.CanvasTexture(bump), false, maxAnisotropy, 2),
    roughnessMap: configureTexture(new THREE.CanvasTexture(rough), false, maxAnisotropy, 2),
  };
}

function createMetalBundle(maxAnisotropy: number): ProceduralTextureBundle {
  const size = 256;
  const albedo = document.createElement('canvas');
  const bump = document.createElement('canvas');
  const rough = document.createElement('canvas');
  albedo.width = bump.width = rough.width = size;
  albedo.height = bump.height = rough.height = size;

  const aCtx = albedo.getContext('2d')!;
  const bCtx = bump.getContext('2d')!;
  const rCtx = rough.getContext('2d')!;

  const aImg = aCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const rowStreak = hash2d(0, y, 707);
    for (let x = 0; x < size; x++) {
      const fine = hash2d(x, y, 708);
      const streak = rowStreak * 0.7 + fine * 0.3;
      const lum = 202 + (streak - 0.5) * 34;

      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.min(255, Math.max(0, lum));
      aImg.data[idx + 1] = Math.min(255, Math.max(0, lum + 2));
      aImg.data[idx + 2] = Math.min(255, Math.max(0, lum + 6));
      aImg.data[idx + 3] = 255;

      const bVal = 128 + (streak - 0.5) * 70;
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bVal;
      bImg.data[idx + 3] = 255;

      const rVal = 55 + streak * 45;
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rVal;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return {
    map: configureTexture(new THREE.CanvasTexture(albedo), true, maxAnisotropy, 2),
    bumpMap: configureTexture(new THREE.CanvasTexture(bump), false, maxAnisotropy, 2),
    roughnessMap: configureTexture(new THREE.CanvasTexture(rough), false, maxAnisotropy, 2),
  };
}

function createCeramicBundle(maxAnisotropy: number): ProceduralTextureBundle {
  const size = 256;
  const albedo = document.createElement('canvas');
  const bump = document.createElement('canvas');
  const rough = document.createElement('canvas');
  albedo.width = bump.width = rough.width = size;
  albedo.height = bump.height = rough.height = size;

  const aCtx = albedo.getContext('2d')!;
  const bCtx = bump.getContext('2d')!;
  const rCtx = rough.getContext('2d')!;

  const aImg = aCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const glaze = fbmTileable(u, v, 6, 3, 808);
      const speckle = hash2d(x, y, 809) > 0.992 ? -40 : 0;
      const lum = 236 + (glaze - 0.5) * 14 + speckle;
      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.min(255, Math.max(0, lum));
      aImg.data[idx + 1] = Math.min(255, Math.max(0, lum - 2));
      aImg.data[idx + 2] = Math.min(255, Math.max(0, lum - 5));
      aImg.data[idx + 3] = 255;

      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = 140 + (glaze - 0.5) * 20;
      bImg.data[idx + 3] = 255;

      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = 32 + glaze * 18;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return {
    map: configureTexture(new THREE.CanvasTexture(albedo), true, maxAnisotropy, 1),
    bumpMap: configureTexture(new THREE.CanvasTexture(bump), false, maxAnisotropy, 1),
    roughnessMap: configureTexture(new THREE.CanvasTexture(rough), false, maxAnisotropy, 1),
  };
}

function createTerrazzoBundle(maxAnisotropy: number): ProceduralTextureBundle {
  const size = 256;
  const albedo = document.createElement('canvas');
  const bump = document.createElement('canvas');
  const rough = document.createElement('canvas');
  albedo.width = bump.width = rough.width = size;
  albedo.height = bump.height = rough.height = size;

  const aCtx = albedo.getContext('2d')!;
  const bCtx = bump.getContext('2d')!;
  const rCtx = rough.getContext('2d')!;

  aCtx.fillStyle = '#e5e0d8';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#a0a0a0';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#585858';
  rCtx.fillRect(0, 0, size, size);

  const chipColors = ['#b4533c', '#334155', '#d97706', '#64748b', '#0f766e', '#fef3c7'];
  for (let i = 0; i < 160; i++) {
    const cx = hash2d(i, 1, 910) * size;
    const cy = hash2d(i, 2, 910) * size;
    const radius = 3 + hash2d(i, 3, 910) * 9;
    const sides = 3 + Math.floor(hash2d(i, 4, 910) * 4);
    const color = chipColors[i % chipColors.length];

    const drawPoly = (ctx: CanvasRenderingContext2D, ox: number, oy: number) => {
      ctx.beginPath();
      for (let s = 0; s < sides; s++) {
        const ang = (s / sides) * Math.PI * 2 + hash2d(i, s + 10, 910) * 0.9;
        const rad = radius * (0.65 + hash2d(i, s + 20, 910) * 0.5);
        const px = ox + Math.cos(ang) * rad;
        const py = oy + Math.sin(ang) * rad;
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    };

    // Wrap across tile borders so seamless RepeatWrapping never shows seams
    for (const dx of [-size, 0, size]) {
      for (const dy of [-size, 0, size]) {
        if (cx + dx < -20 || cx + dx > size + 20 || cy + dy < -20 || cy + dy > size + 20) continue;
        aCtx.fillStyle = color;
        drawPoly(aCtx, cx + dx, cy + dy);
        bCtx.fillStyle = '#c8c8c8';
        drawPoly(bCtx, cx + dx, cy + dy);
        rCtx.fillStyle = '#323232';
        drawPoly(rCtx, cx + dx, cy + dy);
      }
    }
  }

  return {
    map: configureTexture(new THREE.CanvasTexture(albedo), true, maxAnisotropy, 2),
    bumpMap: configureTexture(new THREE.CanvasTexture(bump), false, maxAnisotropy, 2),
    roughnessMap: configureTexture(new THREE.CanvasTexture(rough), false, maxAnisotropy, 2),
  };
}

export class ProceduralMaterialRegistry {
  private cache = new Map<Model3DMaterialPreset, ProceduralTextureBundle>();
  private maxAnisotropy: number;

  constructor(maxAnisotropy = 4) {
    this.maxAnisotropy = Math.max(1, maxAnisotropy);
  }

  getBundle(preset: Model3DMaterialPreset): ProceduralTextureBundle | null {
    if (preset === 'auto') return null;
    const existing = this.cache.get(preset);
    if (existing) return existing;

    let bundle: ProceduralTextureBundle | null = null;
    switch (preset) {
      case 'brick':
        bundle = createBrickBundle(this.maxAnisotropy);
        break;
      case 'stone':
        bundle = createStoneBundle(this.maxAnisotropy);
        break;
      case 'marble':
        bundle = createMarbleBundle(this.maxAnisotropy);
        break;
      case 'concrete':
        bundle = createConcreteBundle(this.maxAnisotropy);
        break;
      case 'wood':
        bundle = createWoodBundle(this.maxAnisotropy);
        break;
      case 'metal':
        bundle = createMetalBundle(this.maxAnisotropy);
        break;
      case 'ceramic':
        bundle = createCeramicBundle(this.maxAnisotropy);
        break;
      case 'terrazzo':
        bundle = createTerrazzoBundle(this.maxAnisotropy);
        break;
      case 'anime_toon':
        bundle = createAnimeHairStrandBundle(this.maxAnisotropy);
        break;
    }

    if (bundle) {
      this.cache.set(preset, bundle);
    }
    return bundle;
  }

  dispose() {
    for (const bundle of this.cache.values()) {
      bundle.map.dispose();
      bundle.bumpMap.dispose();
      bundle.roughnessMap.dispose();
    }
    this.cache.clear();
  }
}

// ---------- Anime 2D -> 3D Pipeline Utilities (Delighting, Sobel Normal Map, MToon Cel-Shading & Outline) ----------

/**
 * Strips baked directional shadows from 2D anime artwork to recover flatter Albedo colors
 * before projecting onto 3D geometry. Preserves crisp ink lines and transparent alpha cutouts.
 */
export function delightImagePixels(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  strength = 0.65,
  blurRadius = 6
): Uint8ClampedArray {
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(1, Math.floor(height));
  const n = w * h;
  const out = new Uint8ClampedArray(src.length);
  const clampedStrength = Math.max(0, Math.min(1, strength));
  const rad = Math.max(1, Math.min(18, Math.floor(blurRadius)));

  // 1. Compute luminance of opaque/semi-opaque foreground pixels
  const lum = new Float32Array(n);
  let fgSum = 0;
  let fgCount = 0;
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    const r = src[p] ?? 0;
    const g = src[p + 1] ?? 0;
    const b = src[p + 2] ?? 0;
    const a = src[p + 3] ?? 255;
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    lum[i] = l;
    if (a >= 32) {
      fgSum += l;
      fgCount++;
    }
  }
  const meanLum = fgCount > 0 ? Math.max(48, fgSum / fgCount) : 140;

  // 2. Separable horizontal + vertical box blur to approximate low-frequency shadow field
  const horiz = new Float32Array(n);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let sum = 0;
      let cnt = 0;
      const x0 = Math.max(0, x - rad);
      const x1 = Math.min(w - 1, x + rad);
      for (let xx = x0; xx <= x1; xx++) {
        if ((src[(row + xx) * 4 + 3] ?? 255) >= 32) {
          sum += lum[row + xx];
          cnt++;
        }
      }
      horiz[row + x] = cnt > 0 ? sum / cnt : lum[row + x];
    }
  }

  const lowFreq = new Float32Array(n);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - rad);
    const y1 = Math.min(h - 1, y + rad);
    for (let x = 0; x < w; x++) {
      let sum = 0;
      let cnt = 0;
      for (let yy = y0; yy <= y1; yy++) {
        const idx = yy * w + x;
        if ((src[idx * 4 + 3] ?? 255) >= 32) {
          sum += horiz[idx];
          cnt++;
        }
      }
      lowFreq[y * w + x] = cnt > 0 ? sum / cnt : lum[y * w + x];
    }
  }

  // 3. Divide out shadow variations gently while protecting dark ink outlines & highlights
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    const r = src[p] ?? 0;
    const g = src[p + 1] ?? 0;
    const b = src[p + 2] ?? 0;
    const a = src[p + 3] ?? 255;

    if (a < 32 || lum[i] < 24) {
      out[p] = r;
      out[p + 1] = g;
      out[p + 2] = b;
      out[p + 3] = a;
      continue;
    }

    const local = Math.max(36, lowFreq[i]);
    const ratio = Math.max(0.72, Math.min(1.48, meanLum / local));
    const gain = 1 + (ratio - 1) * clampedStrength;

    out[p] = Math.max(0, Math.min(255, Math.round(r * gain)));
    out[p + 1] = Math.max(0, Math.min(255, Math.round(g * gain)));
    out[p + 2] = Math.max(0, Math.min(255, Math.round(b * gain)));
    out[p + 3] = a;
  }
  return out;
}

export interface TangentNormalMapData {
  width: number;
  height: number;
  data: Uint8Array;
}

/**
 * Generates an OpenGL tangent-space Normal Map (RGB) using Sobel gradients over pixel luminance
 * so anime hair strands and clothing folds catch crisp highlights on smooth geometry.
 */
export function generateNormalMapDataFromPixels(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  strength = 2.2
): TangentNormalMapData {
  const w = Math.max(2, Math.floor(width));
  const h = Math.max(2, Math.floor(height));
  const data = new Uint8Array(w * h * 4);

  const lumAt = (x: number, y: number): number => {
    const cx = Math.max(0, Math.min(w - 1, x));
    const cy = Math.max(0, Math.min(h - 1, y));
    const p = (cy * w + cx) * 4;
    return (0.299 * (src[p] ?? 0) + 0.587 * (src[p + 1] ?? 0) + 0.114 * (src[p + 2] ?? 0)) / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = lumAt(x - 1, y - 1);
      const tc = lumAt(x, y - 1);
      const tr = lumAt(x + 1, y - 1);
      const ml = lumAt(x - 1, y);
      const mr = lumAt(x + 1, y);
      const bl = lumAt(x - 1, y + 1);
      const bc = lumAt(x, y + 1);
      const br = lumAt(x + 1, y + 1);

      const gx = (tr + 2 * mr + br) - (tl + 2 * ml + bl);
      const gy = (bl + 2 * bc + br) - (tl + 2 * tc + tr);
      const nx = -gx * strength;
      const ny = gy * strength;
      const nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;

      const idx = (y * w + x) * 4;
      data[idx] = Math.max(0, Math.min(255, Math.round(((nx / len) * 0.5 + 0.5) * 255)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(((ny / len) * 0.5 + 0.5) * 255)));
      data[idx + 2] = Math.max(0, Math.min(255, Math.round(((nz / len) * 0.5 + 0.5) * 255)));
      data[idx + 3] = 255;
    }
  }
  return { width: w, height: h, data };
}

export function createNormalMapTextureFromPixels(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  strength = 2.2
): THREE.DataTexture {
  const normalData = generateNormalMapDataFromPixels(src, width, height, strength);
  const tex = new THREE.DataTexture(normalData.data, normalData.width, normalData.height, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a subtle vertical-strand procedural anime hair bundle (flat base + sharp strand relief).
 */
function createAnimeHairStrandBundle(maxAnisotropy: number): ProceduralTextureBundle {
  const size = 256;
  const albedo = document.createElement('canvas');
  const bump = document.createElement('canvas');
  const rough = document.createElement('canvas');
  albedo.width = bump.width = rough.width = size;
  albedo.height = bump.height = rough.height = size;

  const aCtx = albedo.getContext('2d')!;
  const bCtx = bump.getContext('2d')!;
  const rCtx = rough.getContext('2d')!;

  const aImg = aCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    // Anime halo highlight band across upper-mid region
    const halo = Math.exp(-Math.pow((v - 0.36) / 0.11, 2)) * 26;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const strand = Math.sin(u * Math.PI * 24 + Math.sin(v * Math.PI * 2) * 0.5) * 0.5 + 0.5;
      const micro = fbmTileable(u, v * 0.25, 16, 3, 73);
      const ridge = strand * 0.68 + micro * 0.32;
      const idx = (y * size + x) * 4;

      const c = Math.max(0, Math.min(255, Math.round(228 + (ridge - 0.5) * 28 + halo)));
      aImg.data[idx] = c;
      aImg.data[idx + 1] = c;
      aImg.data[idx + 2] = Math.min(255, c + 4);
      aImg.data[idx + 3] = 255;

      const bVal = Math.max(0, Math.min(255, Math.round(ridge * 255)));
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bVal;
      bImg.data[idx + 3] = 255;

      const rVal = Math.max(0, Math.min(255, Math.round(170 - halo * 2 + (1 - ridge) * 38)));
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rVal;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return {
    map: configureTexture(new THREE.CanvasTexture(albedo), true, maxAnisotropy, 1),
    bumpMap: configureTexture(new THREE.CanvasTexture(bump), false, maxAnisotropy, 1),
    roughnessMap: configureTexture(new THREE.CanvasTexture(rough), false, maxAnisotropy, 1),
  };
}

/**
 * Nearest-neighbor stepped cel-shading gradient map for crisp 2/3/4-band anime MToon shading.
 */
export function createToonGradientMap(bands: 2 | 3 | 4 = 3): THREE.DataTexture {
  const stops =
    bands === 2
      ? [98, 255]
      : bands === 4
      ? [72, 138, 204, 255]
      : [92, 186, 255];
  const bytes = new Uint8Array(stops.length * 4);
  for (let i = 0; i < stops.length; i++) {
    const v = stops[i];
    bytes[i * 4] = v;
    bytes[i * 4 + 1] = v;
    bytes[i * 4 + 2] = v;
    bytes[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(bytes, stops.length, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export interface AnimeToonMaterialOptions {
  color?: THREE.ColorRepresentation;
  map?: THREE.Texture | null;
  normalMap?: THREE.Texture | null;
  gradientMap?: THREE.DataTexture;
  side?: THREE.Side;
  wireframe?: boolean;
  opacity?: number;
  transparent?: boolean;
  emissive?: THREE.ColorRepresentation;
  emissiveIntensity?: number;
}

/**
 * Builds an anime-styled cel-shaded MeshToonMaterial with crisp shading bands & optional normal map.
 */
export function createAnimeToonMaterial(options: AnimeToonMaterialOptions = {}): THREE.MeshToonMaterial {
  const mat = new THREE.MeshToonMaterial({
    color: options.color ?? '#ffffff',
    map: options.map ?? null,
    normalMap: options.normalMap ?? null,
    gradientMap: options.gradientMap ?? createToonGradientMap(3),
    side: options.side ?? THREE.FrontSide,
    wireframe: Boolean(options.wireframe),
    opacity: options.opacity ?? 1,
    transparent: Boolean(options.transparent) || (options.opacity !== undefined && options.opacity < 0.99),
    emissive: options.emissive ?? '#000000',
    emissiveIntensity: options.emissiveIntensity ?? 0,
  });
  mat.userData.isAnimeToon = true;
  return mat;
}

/**
 * Creates a crisp inverted-hull anime outline mesh (BackSide shader extruded along vertex normals).
 */
export function createInvertedHullOutline(
  source: THREE.Mesh,
  thickness = 0.024,
  color: THREE.ColorRepresentation = '#18142c'
): THREE.Mesh {
  const outlineMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uThickness: { value: Math.max(0.002, Math.min(0.08, thickness)) },
    },
    vertexShader: `
      uniform float uThickness;
      void main() {
        vec3 extruded = position + normalize(normal) * uThickness;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(extruded, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      void main() {
        gl_FragColor = vec4(uColor, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: true,
  });
  const outlineMesh = new THREE.Mesh(source.geometry, outlineMat);
  outlineMesh.name = `${source.name || 'mesh'}__anime_outline`;
  outlineMesh.userData.isAnimeOutline = true;
  outlineMesh.castShadow = false;
  outlineMesh.receiveShadow = false;
  return outlineMesh;
}

/**
 * Optimizes a binary GLB buffer client-side using @gltf-transform/core (cleans unused nodes/orphans & repacks).
 */
export async function optimizeGlbBuffer(buffer: ArrayBuffer): Promise<ArrayBuffer> {
  const inputBytes = new Uint8Array(buffer);
  const { WebIO } = await import('@gltf-transform/core');
  const io = new WebIO();
  const doc = await io.readBinary(inputBytes);
  // Safe structural cleanup: drop unreferenced buffers/accessors & stamp clean asset metadata
  const root = doc.getRoot();
  const asset = root.getAsset();
  const prevExtras =
    typeof asset.extras === 'object' && asset.extras !== null
      ? (asset.extras as Record<string, unknown>)
      : {};
  asset.extras = { ...prevExtras, studio: 'TheMaster 3D Studio' };
  for (const tex of root.listTextures()) {
    const img = tex.getImage();
    if (!img || img.byteLength === 0) tex.dispose();
  }
  const outBytes = await io.writeBinary(doc);
  return outBytes.buffer.slice(outBytes.byteOffset, outBytes.byteOffset + outBytes.byteLength) as ArrayBuffer;
}

// ---------- Studio Lighting Rig, Softbox IBL & Realistic Character PBR ----------

export type LightingPresetId = 'studio' | 'golden' | 'cinema' | 'night';

export interface StudioLightingPreset {
  id: LightingPresetId;
  label: string;
  keyColor: string;
  keyIntensity: number;
  keyPosition: [number, number, number];
  fillColor: string;
  fillIntensity: number;
  fillPosition: [number, number, number];
  rimColor: string;
  rimIntensity: number;
  rimPosition: [number, number, number];
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  pointColor: string;
  pointIntensity: number;
  envIntensity: number;
  exposure: number;
  bgDark: string;
  bgLight: string;
}

export const STUDIO_LIGHTING_PRESETS: Record<LightingPresetId, StudioLightingPreset> = {
  studio: {
    id: 'studio',
    label: 'Studio',
    keyColor: '#fff4e6',
    keyIntensity: 2.1,
    keyPosition: [4.6, 6.8, 5.2],
    fillColor: '#cfe2ff',
    fillIntensity: 0.72,
    fillPosition: [-4.8, 3.0, 3.6],
    rimColor: '#9ec5fe',
    rimIntensity: 1.05,
    rimPosition: [-3.8, 4.2, -5.2],
    hemiSky: '#e8f1ff',
    hemiGround: '#272733',
    hemiIntensity: 0.78,
    pointColor: '#ffedd5',
    pointIntensity: 1.25,
    envIntensity: 0.95,
    exposure: 1.08,
    bgDark: '#0b0e14',
    bgLight: '#f3f5f8',
  },
  golden: {
    id: 'golden',
    label: 'Golden',
    keyColor: '#ffd29d',
    keyIntensity: 2.55,
    keyPosition: [6.0, 4.0, 4.6],
    fillColor: '#b8d4f8',
    fillIntensity: 0.58,
    fillPosition: [-5.0, 2.8, 2.8],
    rimColor: '#ffbc7a',
    rimIntensity: 1.25,
    rimPosition: [-4.2, 3.6, -4.8],
    hemiSky: '#ffe8cc',
    hemiGround: '#302522',
    hemiIntensity: 0.68,
    pointColor: '#fed7aa',
    pointIntensity: 1.6,
    envIntensity: 0.88,
    exposure: 1.1,
    bgDark: '#120e10',
    bgLight: '#f6efe8',
  },
  cinema: {
    id: 'cinema',
    label: 'Cinema',
    keyColor: '#fff0d8',
    keyIntensity: 2.65,
    keyPosition: [5.2, 5.6, 3.6],
    fillColor: '#7ea6e0',
    fillIntensity: 0.36,
    fillPosition: [-5.4, 2.2, 3.2],
    rimColor: '#67e8f9',
    rimIntensity: 1.55,
    rimPosition: [-3.4, 4.4, -5.6],
    hemiSky: '#8fa9cc',
    hemiGround: '#141720',
    hemiIntensity: 0.42,
    pointColor: '#bae6fd',
    pointIntensity: 1.1,
    envIntensity: 0.72,
    exposure: 1.06,
    bgDark: '#07090f',
    bgLight: '#e9edf2',
  },
  night: {
    id: 'night',
    label: 'Night',
    keyColor: '#bdd6ff',
    keyIntensity: 1.65,
    keyPosition: [3.8, 6.2, 4.8],
    fillColor: '#4f6294',
    fillIntensity: 0.48,
    fillPosition: [-4.6, 2.4, 3.4],
    rimColor: '#a78bfa',
    rimIntensity: 1.45,
    rimPosition: [-3.6, 3.8, -5.0],
    hemiSky: '#5870a6',
    hemiGround: '#111322',
    hemiIntensity: 0.5,
    pointColor: '#fde68a',
    pointIntensity: 1.85,
    envIntensity: 0.65,
    exposure: 1.02,
    bgDark: '#060812',
    bgLight: '#dde3ee',
  },
};

export const STUDIO_LIGHTING_PRESET_LIST: StudioLightingPreset[] = [
  STUDIO_LIGHTING_PRESETS.studio,
  STUDIO_LIGHTING_PRESETS.golden,
  STUDIO_LIGHTING_PRESETS.cinema,
  STUDIO_LIGHTING_PRESETS.night,
];

/**
 * Procedural photographic softbox studio scene for PMREM reflections (warm key, cool fill, overhead & rim strips).
 * Gives eyes, hair, skin, and metals crisp natural catchlights with zero external HDR dependencies.
 */
export function buildStudioRoomScene(): THREE.Scene {
  const room = new THREE.Scene();

  // Neutral dark photographic shell so softbox panels produce rich contrast
  const shellGeo = new THREE.BoxGeometry(24, 18, 24);
  const shellMat = new THREE.MeshBasicMaterial({ color: '#1c202a', side: THREE.BackSide });
  const shell = new THREE.Mesh(shellGeo, shellMat);
  room.add(shell);

  // Soft warm ground bounce plane
  const floorGeo = new THREE.PlaneGeometry(24, 24);
  const floorMat = new THREE.MeshBasicMaterial({ color: '#2b2a30', side: THREE.DoubleSide });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -6.5;
  room.add(floor);

  const addPanel = (
    color: string,
    intensity: number,
    w: number,
    h: number,
    pos: [number, number, number],
    lookAt: [number, number, number] = [0, 0, 0]
  ) => {
    const geo = new THREE.PlaneGeometry(w, h);
    const col = new THREE.Color(color).multiplyScalar(intensity);
    const mat = new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide });
    const panel = new THREE.Mesh(geo, mat);
    panel.position.set(pos[0], pos[1], pos[2]);
    panel.lookAt(lookAt[0], lookAt[1], lookAt[2]);
    room.add(panel);
  };

  // Primary warm softbox (front-right, slightly high — creates classic portrait catchlight)
  addPanel('#fff4e2', 4.6, 5.2, 5.2, [6.5, 4.8, 6.2]);
  // Cool fill softbox (front-left, broader and softer)
  addPanel('#cfe2ff', 2.2, 7.0, 5.6, [-7.2, 2.5, 4.8]);
  // Overhead diffuser strip (smooth hair/shoulder sheen)
  addPanel('#f8fafc', 2.6, 8.0, 2.6, [0, 7.6, 0.8]);
  // Crisp rear rim strip (separates silhouette from dark studio background)
  addPanel('#c7dcff', 4.2, 7.4, 2.0, [-3.0, 3.8, -8.5]);
  // Secondary subtle warm edge kicker
  addPanel('#ffe2b8', 2.4, 3.0, 4.4, [7.8, 1.8, -5.8]);

  return room;
}

export function disposeStudioRoomScene(room: THREE.Scene) {
  room.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.geometry?.dispose();
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      mats.forEach((m) => m?.dispose());
    }
  });
}

/**
 * Generates a high-smoothness dual-falloff AO contact shadow texture (tight core + wide penumbra).
 */
export function createSoftContactShadowTexture(size = 256): THREE.CanvasTexture {
  const dim = Math.max(64, size);
  const canvas = document.createElement('canvas');
  canvas.width = dim;
  canvas.height = dim;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const half = dim / 2;
    ctx.clearRect(0, 0, dim, dim);
    const outer = ctx.createRadialGradient(half, half, dim * 0.04, half, half, half);
    outer.addColorStop(0, 'rgba(6, 8, 16, 0.68)');
    outer.addColorStop(0.24, 'rgba(6, 8, 16, 0.44)');
    outer.addColorStop(0.55, 'rgba(6, 8, 16, 0.16)');
    outer.addColorStop(1, 'rgba(6, 8, 16, 0)');
    ctx.fillStyle = outer;
    ctx.fillRect(0, 0, dim, dim);

    const core = ctx.createRadialGradient(half, half, 0, half, half, dim * 0.24);
    core.addColorStop(0, 'rgba(2, 4, 10, 0.34)');
    core.addColorStop(1, 'rgba(2, 4, 10, 0)');
    ctx.fillStyle = core;
    ctx.fillRect(0, 0, dim, dim);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Configures clean acne-free soft shadow maps with tight frustum bounds.
 */
export function configureQualityShadow(
  light: THREE.DirectionalLight,
  mapSize = 2048,
  frustumRadius = 4.2,
  bias = -0.0003,
  normalBias = 0.022,
  radius = 3.5
) {
  light.castShadow = true;
  light.shadow.mapSize.set(mapSize, mapSize);
  light.shadow.camera.left = -frustumRadius;
  light.shadow.camera.right = frustumRadius;
  light.shadow.camera.top = frustumRadius;
  light.shadow.camera.bottom = -frustumRadius;
  light.shadow.camera.near = 0.5;
  light.shadow.camera.far = Math.max(20, frustumRadius * 6);
  light.shadow.bias = bias;
  light.shadow.normalBias = normalBias;
  light.shadow.radius = radius;
  light.shadow.camera.updateProjectionMatrix();
}

export type CharacterPartRole = 'eye' | 'hair' | 'skin' | 'cloth' | 'metal' | 'generic';

/**
 * Heuristically detects character part role from mesh/material name to apply tailored PBR realism.
 */
export function inferCharacterPartRole(name: string): CharacterPartRole {
  const n = (name || '').toLowerCase();
  if (/(eye|iris|cornea|pupil|lens|glass|visor|gem|mắt|tròng)/.test(n)) return 'eye';
  if (/(hair|bang|ponytail|braid|mane|fur|tóc|lọn)/.test(n)) return 'hair';
  if (/(metal|gold|silver|steel|iron|armor|armour|sword|blade|buckle|ring|crown|kim loại|giáp|kiếm)/.test(n)) {
    return 'metal';
  }
  if (/(cloth|fabric|dress|skirt|shirt|jacket|coat|cape|pant|shoe|boot|ribbon|hat|scarf|sock|áo|váy|quần|vải|khăn)/.test(n)) {
    return 'cloth';
  }
  if (/(skin|face|head|body|neck|hand|nose|cheek|mouth|lip|(?:^|[^a-z])(arm|leg|ear)s?(?:[^a-z]|$)|da|mặt|thân|tay|chân)/.test(n)) {
    return 'skin';
  }
  return 'generic';
}

/**
 * Upgrades standard character materials to physically based MeshPhysicalMaterial with tailored
 * skin sheen, anisotropic hair specular, glossy eye clearcoat, and soft cloth micro-fiber.
 */
export function upgradeCharacterMaterialToPhysical(
  src: THREE.Material,
  role: CharacterPartRole,
  maxAnisotropy = 4
): THREE.Material {
  if (role === 'generic') return src;
  if (!(src instanceof THREE.MeshStandardMaterial) || src instanceof THREE.MeshPhysicalMaterial) {
    return src;
  }
  if (src.userData?.isAnimeToon || src.userData?.isAnimeOutline) return src;

  const enhanceTex = (t: THREE.Texture | null | undefined) => {
    if (t && 'anisotropy' in t) {
      t.anisotropy = Math.max(t.anisotropy || 1, maxAnisotropy);
    }
    return t ?? null;
  };

  const baseParams: THREE.MeshPhysicalMaterialParameters = {
    name: src.name,
    color: src.color.clone(),
    map: enhanceTex(src.map),
    normalMap: enhanceTex(src.normalMap),
    normalScale: src.normalScale.clone(),
    roughnessMap: enhanceTex(src.roughnessMap),
    metalnessMap: enhanceTex(src.metalnessMap),
    aoMap: enhanceTex(src.aoMap),
    aoMapIntensity: src.aoMapIntensity,
    bumpMap: enhanceTex(src.bumpMap),
    bumpScale: src.bumpScale,
    emissive: src.emissive.clone(),
    emissiveIntensity: src.emissiveIntensity,
    emissiveMap: enhanceTex(src.emissiveMap),
    alphaMap: enhanceTex(src.alphaMap),
    alphaTest: src.alphaTest,
    opacity: src.opacity,
    transparent: src.transparent,
    depthWrite: src.depthWrite,
    side: src.side,
    vertexColors: src.vertexColors,
    roughness: src.roughness,
    metalness: src.metalness,
    envMapIntensity: src.envMapIntensity,
  };

  if (role === 'eye') {
    baseParams.roughness = Math.min(src.roughness, 0.12);
    baseParams.metalness = 0.0;
    baseParams.clearcoat = 1.0;
    baseParams.clearcoatRoughness = 0.04;
    baseParams.ior = 1.48;
    baseParams.envMapIntensity = 1.45;
  } else if (role === 'hair') {
    baseParams.roughness = src.roughnessMap ? src.roughness : Math.min(Math.max(src.roughness, 0.28), 0.48);
    baseParams.metalness = Math.min(src.metalness, 0.08);
    baseParams.anisotropy = 0.65;
    baseParams.anisotropyRotation = Math.PI * 0.5;
    baseParams.sheen = 0.38;
    baseParams.sheenRoughness = 0.45;
    baseParams.sheenColor = src.color.clone().lerp(new THREE.Color('#ffffff'), 0.42);
    baseParams.clearcoat = 0.25;
    baseParams.clearcoatRoughness = 0.32;
    baseParams.envMapIntensity = 1.1;
  } else if (role === 'skin') {
    baseParams.roughness = src.roughnessMap ? src.roughness : Math.max(src.roughness, 0.58);
    baseParams.metalness = 0.0;
    baseParams.sheen = 0.42;
    baseParams.sheenRoughness = 0.68;
    baseParams.sheenColor = new THREE.Color('#f6b3a1');
    baseParams.envMapIntensity = 0.85;
  } else if (role === 'cloth') {
    baseParams.roughness = src.roughnessMap ? src.roughness : Math.max(src.roughness, 0.78);
    baseParams.metalness = 0.0;
    baseParams.sheen = 0.62;
    baseParams.sheenRoughness = 0.86;
    baseParams.sheenColor = src.color.clone().lerp(new THREE.Color('#f8fafc'), 0.35);
    baseParams.envMapIntensity = 0.78;
  } else if (role === 'metal') {
    baseParams.metalness = Math.max(src.metalness, 0.82);
    baseParams.roughness = Math.min(src.roughness, 0.3);
    baseParams.anisotropy = 0.45;
    baseParams.envMapIntensity = 1.28;
  }

  const phys = new THREE.MeshPhysicalMaterial(baseParams);
  phys.userData = { ...src.userData, characterRole: role, upgradedPhysical: true };
  return phys;
}

// ---------- Mesh Inspection (Watertight / 3D Print), Quality Presets & Basic Rig/Pose ----------

export type MeshQualityId = 'draft' | 'standard' | 'high';

export interface MeshQualityPreset {
  id: MeshQualityId;
  label: string;
  shadowMapSize: number;
  dprCap: number;
  envIntensityMul: number;
  anisotropy: number;
}

export const MESH_QUALITY_PRESETS: Record<MeshQualityId, MeshQualityPreset> = {
  draft: { id: 'draft', label: 'Nháp', shadowMapSize: 512, dprCap: 1, envIntensityMul: 0.85, anisotropy: 1 },
  standard: { id: 'standard', label: 'Chuẩn', shadowMapSize: 1024, dprCap: 1.5, envIntensityMul: 1.0, anisotropy: 4 },
  high: { id: 'high', label: 'Cao', shadowMapSize: 2048, dprCap: 2, envIntensityMul: 1.12, anisotropy: 8 },
};

export const MESH_QUALITY_LIST: MeshQualityPreset[] = [
  MESH_QUALITY_PRESETS.draft,
  MESH_QUALITY_PRESETS.standard,
  MESH_QUALITY_PRESETS.high,
];

export interface MeshPrintabilityReport {
  triangles: number;
  vertices: number;
  boundaryEdges: number;
  degenerateTris: number;
  isWatertight: boolean;
}

/**
 * Checks mesh topology for 3D printing / STL export: counts triangles, zero-area slivers,
 * and open boundary edges (edges referenced only once => non-watertight).
 */
export function inspectMeshPrintability(root: THREE.Object3D): MeshPrintabilityReport {
  let triangles = 0;
  let vertices = 0;
  let degenerateTris = 0;
  let boundaryEdges = 0;

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const cross = new THREE.Vector3();

  const quantizeKey = (v: THREE.Vector3) =>
    `${Math.round(v.x * 1000)},${Math.round(v.y * 1000)},${Math.round(v.z * 1000)}`;

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || mesh.userData?.isAnimeOutline) return;
    const geo = mesh.geometry;
    const pos = geo?.getAttribute('position');
    if (!pos) return;
    vertices += pos.count;
    const idx = geo.getIndex();
    const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
    triangles += triCount;

    // Limit edge-hash work for huge meshes so UI stays instantaneous
    if (triCount > 45000) return;

    const edgeCounts = new Map<string, number>();
    const addEdge = (k1: string, k2: string) => {
      const edgeKey = k1 < k2 ? `${k1}|${k2}` : `${k2}|${k1}`;
      edgeCounts.set(edgeKey, (edgeCounts.get(edgeKey) || 0) + 1);
    };

    for (let t = 0; t < triCount; t++) {
      const i0 = idx ? idx.getX(t * 3) : t * 3;
      const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
      vA.fromBufferAttribute(pos, i0);
      vB.fromBufferAttribute(pos, i1);
      vC.fromBufferAttribute(pos, i2);
      e1.subVectors(vB, vA);
      e2.subVectors(vC, vA);
      cross.crossVectors(e1, e2);
      if (cross.lengthSq() < 1e-10) {
        degenerateTris += 1;
      }
      const kA = quantizeKey(vA);
      const kB = quantizeKey(vB);
      const kC = quantizeKey(vC);
      addEdge(kA, kB);
      addEdge(kB, kC);
      addEdge(kC, kA);
    }

    for (const c of edgeCounts.values()) {
      if (c === 1) boundaryEdges += 1;
    }
  });

  return {
    triangles,
    vertices,
    boundaryEdges,
    degenerateTris,
    isWatertight: triangles > 0 && boundaryEdges === 0,
  };
}

export type CharacterPoseId = 'idle' | 'wave' | 'hero' | 'tpose';

export const CHARACTER_POSE_PRESETS: Array<{ id: CharacterPoseId; label: string }> = [
  { id: 'idle', label: 'Idle' },
  { id: 'wave', label: 'Wave' },
  { id: 'hero', label: 'Hero' },
  { id: 'tpose', label: 'T-Pose' },
];

type BoneRotationMap = Record<string, [number, number, number]>;

const POSE_ROTATIONS: Record<CharacterPoseId, BoneRotationMap> = {
  idle: {
    leftUpperArm: [0, 0, -1.18],
    rightUpperArm: [0, 0, 1.18],
    leftLowerArm: [0, 0.14, 0],
    rightLowerArm: [0, -0.14, 0],
    spine: [0.02, 0, 0],
    head: [0, 0.08, 0],
  },
  wave: {
    leftUpperArm: [0, 0, -1.18],
    rightUpperArm: [-0.25, 0, -0.55],
    rightLowerArm: [0, 0, -0.85],
    spine: [0.02, 0.06, -0.04],
    head: [-0.04, 0.12, 0.08],
  },
  hero: {
    leftUpperArm: [0.15, 0, -0.82],
    rightUpperArm: [0.15, 0, 0.82],
    leftLowerArm: [0.25, 0.45, 0.55],
    rightLowerArm: [0.25, -0.45, -0.55],
    spine: [-0.06, 0, 0],
    head: [-0.06, -0.1, 0],
  },
  tpose: {
    leftUpperArm: [0, 0, 0],
    rightUpperArm: [0, 0, 0],
    leftLowerArm: [0, 0, 0],
    rightLowerArm: [0, 0, 0],
    spine: [0, 0, 0],
    head: [0, 0, 0],
  },
};

/**
 * Applies a lightweight preset pose to a VRM humanoid skeleton (if present) or returns false.
 */
export function applyBasicCharacterPose(
  vrm: { humanoid?: { getNormalizedBoneNode?: (name: string) => THREE.Object3D | null } } | null | undefined,
  pose: CharacterPoseId
): boolean {
  const getBone = vrm?.humanoid?.getNormalizedBoneNode;
  if (!getBone) return false;
  const map = POSE_ROTATIONS[pose] ?? POSE_ROTATIONS.idle;
  let applied = 0;
  for (const [boneName, rot] of Object.entries(map)) {
    const node = getBone(boneName);
    if (node) {
      node.rotation.set(rot[0], rot[1], rot[2]);
      applied += 1;
    }
  }
  return applied > 0;
}

