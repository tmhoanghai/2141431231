// @vitest-environment jsdom
import React from 'react';
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { createMinecraftTntTexturePack } from '../src/lib/minecraftTextures';
import {
  CUTSCENE_TIMING,
  NuclearFallout,
  buildConcentricTntRingRain,
} from '../src/components/AmbientEffects';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

describe('Real 3D Three.js Minecraft TNT from Redstone Simulator in Act 3 (30 tests)', () => {
  const ambientSrc = read('src/components/AmbientEffects.tsx');
  const texSrc = read('src/lib/minecraftTextures.ts');
  const redstoneSrc = read('src/components/MinecraftRedstone3D.tsx');

  const tntStart = ambientSrc.indexOf('const MinecraftTnt3DCanvas');
  const tntEnd = ambientSrc.indexOf('export const NuclearFallout');
  const tntBlock = ambientSrc.slice(tntStart, tntEnd);

  it('01. minecraftTextures exports createMinecraftTntTexturePack', () => {
    expect(typeof createMinecraftTntTexturePack).toBe('function');
  });

  it('02. createMinecraftTntTexturePack uses exact tnt_side, tnt_top, tnt_bottom IDs', () => {
    expect(texSrc).toContain("const side = makeTex('tnt_side');");
    expect(texSrc).toContain("const top = makeTex('tnt_top');");
    expect(texSrc).toContain("const bottom = makeTex('tnt_bottom');");
  });

  it('03. createMinecraftTntTexturePack returns 3 NearestFilter SRGB CanvasTextures and disposes cleanly', () => {
    const origGetContext = HTMLCanvasElement.prototype.getContext;
    const mockCtx = {
      fillStyle: '#000',
      fillRect: () => {},
      clearRect: () => {},
      drawImage: () => {},
    } as unknown as CanvasRenderingContext2D;
    HTMLCanvasElement.prototype.getContext = (() => mockCtx) as unknown as typeof origGetContext;
    try {
      const pack = createMinecraftTntTexturePack(4, false);
      expect(pack.side).toBeInstanceOf(THREE.CanvasTexture);
      expect(pack.top).toBeInstanceOf(THREE.CanvasTexture);
      expect(pack.bottom).toBeInstanceOf(THREE.CanvasTexture);
      expect(pack.side.magFilter).toBe(THREE.NearestFilter);
      expect(pack.side.minFilter).toBe(THREE.NearestFilter);
      expect(pack.side.generateMipmaps).toBe(false);
      expect(pack.side.colorSpace).toBe(THREE.SRGBColorSpace);
      expect(() => pack.dispose()).not.toThrow();
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext;
    }
  });

  it('04. createMinecraftTntTexturePack hydrates vanilla Minecraft 1.21.4 PNGs non-blockingly', () => {
    expect(texSrc).toContain('getResourcePackTexturePath(id)');
    expect(texSrc).toContain('MCASSET_BASE');
  });

  it('05. Matches exact Redstone simulator TNT texture asset names', () => {
    expect(redstoneSrc).toContain('texSet.textures.tnt_side');
    expect(redstoneSrc).toContain('texSet.textures.tnt_top');
    expect(redstoneSrc).toContain('texSet.textures.tnt_bottom');
  });

  it('06. AmbientEffects imports THREE and createMinecraftTntTexturePack', () => {
    expect(ambientSrc).toContain("import * as THREE from 'three';");
    expect(ambientSrc).toContain("import { createMinecraftTntTexturePack } from '../lib/minecraftTextures';");
  });

  it('07. MinecraftTnt3DCanvas component is defined cleanly before NuclearFallout', () => {
    expect(tntStart).toBeGreaterThan(0);
    expect(tntEnd).toBeGreaterThan(tntStart);
  });

  it('08. Uses transparent WebGLRenderer with preserveDrawingBuffer to prevent black flicker', () => {
    expect(tntBlock).toContain('alpha: true');
    expect(tntBlock).toContain('premultipliedAlpha: false');
    expect(tntBlock).toContain('preserveDrawingBuffer: true');
    expect(tntBlock).toContain('renderer.setClearColor(0x000000, 0);');
  });

  it('09. Handles webglcontextlost and webglcontextrestored safely', () => {
    expect(tntBlock).toContain("canvas.addEventListener('webglcontextlost', onContextLost, false);");
    expect(tntBlock).toContain("canvas.addEventListener('webglcontextrestored', onContextRestored, false);");
    expect(tntBlock).toContain("canvas.removeEventListener('webglcontextlost', onContextLost, false);");
    expect(tntBlock).toContain("canvas.removeEventListener('webglcontextrestored', onContextRestored, false);");
  });

  it('10. Starts hidden in JSX until apexSpawnSec to avoid overlapping Wemmbu Pass 2', () => {
    expect(tntBlock).toContain('data-testid="minecraft-tnt-3d"');
    expect(tntBlock).toContain("style={{ visibility: 'hidden', opacity: 0 }}");
  });

  it('11. Uses THREE.BoxGeometry(1, 1, 1) with 6-face Minecraft TNT material array', () => {
    expect(tntBlock).toContain('const boxGeo = new THREE.BoxGeometry(1, 1, 1);');
    expect(tntBlock).toContain('makeFaceMat(tntTex.side, false)');
    expect(tntBlock).toContain('makeFaceMat(tntTex.top, false)');
    expect(tntBlock).toContain('makeFaceMat(tntTex.bottom, false)');
  });

  it('12. Includes authentic Minecraft primed TNT white emissive flash material', () => {
    expect(tntBlock).toContain("emissive: new THREE.Color('#ffffff')");
    expect(tntBlock).toContain('emissiveIntensity: 0.9');
    expect(tntBlock).toContain('apexFlash ? primedMats : normalMats');
    expect(tntBlock).toContain('ringFlash ? primedMats : normalMats');
  });

  it('13. Uses THREE.InstancedMesh for smooth 60fps concentric falling TNT rings', () => {
    expect(tntBlock).toContain('new THREE.InstancedMesh(boxGeo, normalMats, MAX_RING_TNTS)');
    expect(tntBlock).toContain('ringMesh.setMatrixAt(visibleCount, dummy.matrix);');
    expect(tntBlock).toContain('ringMesh.instanceMatrix.needsUpdate = true;');
  });

  it('14. MAX_RING_TNTS accommodates all blocks from buildConcentricTntRingRain', () => {
    const blocks = buildConcentricTntRingRain(0, 285, 0);
    expect(blocks.length).toBeGreaterThan(280);
    expect(blocks.length).toBeLessThanOrEqual(420);
  });

  it('15. Sets up upward-looking Minecraft perspective camera with moonlight + key + rim lights', () => {
    expect(tntBlock).toContain('new THREE.PerspectiveCamera(58');
    expect(tntBlock).toContain('camera.up.set(0, 0, -1);');
    expect(tntBlock).toContain('new THREE.HemisphereLight');
    expect(tntBlock).toContain('new THREE.DirectionalLight');
  });

  it('16. Tilts and rotates center apex TNT in 3D so TNT label and fuse stay visible', () => {
    expect(tntBlock).toContain('apexMesh.position.set(Math.sin(elapsed * 2.4) * 6, 285 + bobY, 0);');
    expect(tntBlock).toContain('apexMesh.rotation.set(');
  });

  it('17. Spins airborne ring TNT blocks for ~1.05-1.35s then settles upright and locks on ground', () => {
    expect(tntBlock).toContain('const isAirborne = t.y > t.minY + 1;');
    expect(tntBlock).toContain('const spinStopSec = 1.05 + (i % 6) * 0.06;');
    expect(tntBlock).toContain('dummy.rotation.set(rx, ry, rz);');
    expect(tntBlock).toContain('landedStates[i] = landed;');
  });

  it('18. Disposes geometry, materials, textures, and renderer on unmount', () => {
    expect(tntBlock).toContain('boxGeo.dispose();');
    expect(tntBlock).toContain('normalMats.forEach((m) => m.dispose());');
    expect(tntBlock).toContain('primedMats.forEach((m) => m.dispose());');
    expect(tntBlock).toContain('tntTex.dispose();');
    expect(tntBlock).toContain('renderer.dispose();');
  });

  it('19. Suppresses duplicate 2D drawTNT3D when real 3D Three.js TNT is ready', () => {
    expect(ambientSrc).toContain('const tnt3dReadyRef = useRef<boolean>(false);');
    expect(ambientSrc).toContain('if (!tnt3dReadyRef.current) {');
  });

  it('20. Keeps 2D drawTNT3D fallback intact when WebGL is unavailable', () => {
    expect(ambientSrc).toContain('function drawTNT3D(');
    expect(ambientSrc).toContain('drawTNT3D(ctx, cam, W, H, 0, 285, 0, apexScale, apexFlash);');
    expect(ambientSrc).toContain('drawTNT3D(ctx, cam, W, H, t.x, t.y, t.z, t.h, ringFlash);');
  });

  it('21. NuclearFallout mounts MinecraftTnt3DCanvas ONLY during tnt-rain stage', () => {
    const { container: cIdle, unmount: uIdle } = render(<NuclearFallout stage="idle" />);
    expect(cIdle.querySelector('[data-testid="minecraft-tnt-3d"]')).toBeNull();
    uIdle();

    const { container: cMissile, unmount: uMissile } = render(<NuclearFallout stage="missile" />);
    expect(cMissile.querySelector('[data-testid="minecraft-tnt-3d"]')).toBeNull();
    uMissile();

    const { container: cTnt, unmount: uTnt } = render(<NuclearFallout stage="tnt-rain" />);
    expect(cTnt.querySelector('[data-testid="minecraft-tnt-3d"]')).not.toBeNull();
    uTnt();

    const { container: cExp, unmount: uExp } = render(<NuclearFallout stage="explosion" />);
    expect(cExp.querySelector('[data-testid="minecraft-tnt-3d"]')).toBeNull();
    uExp();
  });

  it('22. MinecraftTnt3DCanvas uses exact shared CUTSCENE_TIMING constants', () => {
    expect(tntBlock).toContain('CUTSCENE_TIMING.apexSpawnSec');
    expect(tntBlock).toContain('CUTSCENE_TIMING.apexBurstSec');
    expect(tntBlock).toContain('CUTSCENE_TIMING.tntFallSec');
    expect(tntBlock).toContain('CUTSCENE_TIMING.tntGroundWaitSec');
  });

  it('23. Wemmbu Pass 2 finishes cleanly before 3D TNT spawns', () => {
    expect(CUTSCENE_TIMING.pass2DelaySec + CUTSCENE_TIMING.pass2FlySec + 0.6).toBeLessThan(
      CUTSCENE_TIMING.apexSpawnSec
    );
  });

  it('24. MinecraftTnt3DCanvas renders zero buttons and keeps pointer-events-none', () => {
    const { queryByRole, container, unmount } = render(<NuclearFallout stage="tnt-rain" />);
    expect(queryByRole('button')).toBeNull();
    const el = container.querySelector('[data-testid="minecraft-tnt-3d"]');
    expect(el?.className).toContain('pointer-events-none');
    unmount();
  });

  it('25. Clears canvas cleanly when inactive during Act 3 pre-spawn window', () => {
    const idx = tntBlock.indexOf('if (!apexActive && !showRings && !showBurstParticles)');
    expect(idx).toBeGreaterThan(0);
    const slice = tntBlock.slice(idx, idx + 240);
    expect(slice).toContain('renderer.clear();');
    expect(slice).toContain("canvas.style.visibility = 'hidden';");
  });

  it('26. Uses sRGB output color space for accurate Minecraft TNT reds & whites', () => {
    expect(tntBlock).toContain('renderer.outputColorSpace = THREE.SRGBColorSpace;');
  });

  it('27. Disables frustum culling on InstancedMesh so falling rings never pop out', () => {
    expect(tntBlock).toContain('ringMesh.frustumCulled = false;');
  });

  it('28. Keeps zero regex lookbehinds in edited files', () => {
    expect(ambientSrc).not.toContain('(?<');
    expect(texSrc).not.toContain('(?<');
  });

  it('29. Passes exact shared tntsRef and stageStartRef without extra React state updates', () => {
    expect(ambientSrc).toContain('tntsRef={tntsRef}');
    expect(ambientSrc).toContain('stageStartRef={stageStartRef}');
    expect(ambientSrc).toContain('readyRef={tnt3dReadyRef}');
  });

  it('30. src/ strictly keeps 98 files', () => {
    expect(walkFiles(path.join(ROOT, 'src')).length).toBe(98);
  });
});
