import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { MTLLoader } from 'three/examples/jsm/loaders/MTLLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { OBJExporter } from 'three/examples/jsm/exporters/OBJExporter.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import { VRMLoaderPlugin, VRMUtils, type VRM } from '@pixiv/three-vrm';
import {
  Box,
  Code2,
  Download,
  FolderOpen,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Sun,
} from 'lucide-react';
import { acquireFullscreenLock, releaseFullscreenLock } from '../lib/appStateUtils';
import { getUiExtras } from '../lib/i18nExtended';
import {
  CHARACTER_POSE_PRESETS,
  MESH_QUALITY_LIST,
  MESH_QUALITY_PRESETS,
  STUDIO_LIGHTING_PRESETS,
  STUDIO_LIGHTING_PRESET_LIST,
  applyBasicCharacterPose,
  buildStudioRoomScene,
  configureQualityShadow,
  createAnimeToonMaterial,
  createInvertedHullOutline,
  createSoftContactShadowTexture,
  createToonGradientMap,
  disposeStudioRoomScene,
  inferCharacterPartRole,
  inspectMeshPrintability,
  optimizeGlbBuffer,
  upgradeCharacterMaterialToPhysical,
  type CharacterPoseId,
  type LightingPresetId,
  type MeshPrintabilityReport,
  type MeshQualityId,
} from '../lib/threeMaterials';
import { useIsPixelTheme } from '../lib/themeUtils';
import type { Language } from '../types';

export interface ThreeDViewerProps {
  /** URL, data URI, or blob URL pointing to a .obj, .glb, or .gltf file */
  fileUrl?: string;
  /** Raw Wavefront .obj text content */
  objText?: string;
  /** Optional raw .mtl material text */
  mtlText?: string;
  /** Display filename / title */
  filename?: string;
  /** Explicit format hint */
  format?: 'obj' | 'glb' | 'gltf' | 'vrm' | 'stl';
  theme?: 'dark' | 'light';
  language?: Language | string;
  height?: number;
}

interface ModelStats {
  meshes: number;
  vertices: number;
  dimensions: [number, number, number];
}

function inferFormat(
  explicit?: 'obj' | 'glb' | 'gltf' | 'vrm' | 'stl',
  filename?: string,
  fileUrl?: string,
  objText?: string
): 'obj' | 'glb' | 'gltf' | 'vrm' | 'stl' {
  if (explicit) return explicit;
  const probe = `${filename || ''} ${fileUrl || ''}`.toLowerCase();
  if (probe.includes('.stl') || probe.startsWith('data:model/stl') || probe.startsWith('data:application/sla')) return 'stl';
  if (probe.includes('.vrm')) return 'vrm';
  if (probe.includes('.glb') || probe.startsWith('data:model/gltf-binary')) return 'glb';
  if (probe.includes('.gltf') || probe.startsWith('data:model/gltf+json')) return 'gltf';
  if (probe.includes('.obj') || Boolean(objText)) return 'obj';
  return 'glb';
}

function decodeBase64DataUriToBuffer(dataUri: string): ArrayBuffer {
  const commaIdx = dataUri.indexOf(',');
  const b64 = commaIdx >= 0 ? dataUri.slice(commaIdx + 1) : dataUri;
  const binStr = atob(b64);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) {
    bytes[i] = binStr.charCodeAt(i);
  }
  return bytes.buffer;
}

function countObjectStats(root: THREE.Object3D): ModelStats {
  let meshes = 0;
  let vertices = 0;
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.isMesh && mesh.geometry) {
      meshes++;
      const pos = mesh.geometry.getAttribute('position');
      if (pos) vertices += pos.count;
    }
  });
  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  if (!box.isEmpty()) box.getSize(size);
  return {
    meshes,
    vertices,
    dimensions: [
      Number(size.x.toFixed(2)),
      Number(size.y.toFixed(2)),
      Number(size.z.toFixed(2)),
    ],
  };
}

function normalizeAndPrepareLoadedObject(
  root: THREE.Object3D,
  clayFallbackColor = '#cbd5e1',
  maxAnisotropy = 4
): THREE.Group {
  const wrapper = new THREE.Group();
  wrapper.add(root);

  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (mesh.geometry && !mesh.geometry.getAttribute('normal')) {
      mesh.geometry.computeVertexNormals();
    }
    const ensureMat = (m: THREE.Material | null | undefined): THREE.Material => {
      if (!m) {
        return new THREE.MeshStandardMaterial({
          color: clayFallbackColor,
          roughness: 0.48,
          metalness: 0.14,
          side: THREE.DoubleSide,
        });
      }
      if ('side' in m) {
        (m as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
      }
      const role = inferCharacterPartRole(`${mesh.name || ''} ${m.name || ''}`);
      return upgradeCharacterMaterialToPhysical(m, role, maxAnisotropy);
    };
    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map(ensureMat);
    } else {
      mesh.material = ensureMat(mesh.material);
    }
  });

  // Scale largest dimension cleanly to ~2.8 world units and center on Y=0..H or origin
  wrapper.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(wrapper);
  if (!box.isEmpty()) {
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    const maxDim = Math.max(size.x, size.y, size.z, 0.001);
    const targetScale = 2.8 / maxDim;
    root.scale.multiplyScalar(targetScale);
    root.position.sub(center.multiplyScalar(targetScale));
  }

  return wrapper;
}

function disposeObject3D(root: THREE.Object3D) {
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.geometry?.dispose();
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (!m) continue;
        const std = m as THREE.MeshStandardMaterial;
        std.map?.dispose();
        std.normalMap?.dispose();
        std.roughnessMap?.dispose();
        std.metalnessMap?.dispose();
        std.aoMap?.dispose();
        m.dispose();
      }
    }
  });
}

export const ThreeDViewer: React.FC<ThreeDViewerProps> = ({
  fileUrl,
  objText,
  mtlText,
  filename,
  format,
  theme = 'dark',
  language,
  height = 360,
}) => {
  const m3d = getUiExtras(language).model3d;
  const isPixelTheme = useIsPixelTheme();
  const isLight = !isPixelTheme && theme === 'light';

  const [localPayload, setLocalPayload] = useState<{
    fileUrl?: string;
    objText?: string;
    filename?: string;
    format?: 'obj' | 'glb' | 'gltf' | 'vrm' | 'stl';
  } | null>(null);

  const activeFileUrl = localPayload?.fileUrl ?? fileUrl;
  const activeObjText = localPayload ? localPayload.objText : objText;
  const activeFilename = localPayload?.filename ?? filename;
  const activeFormat = useMemo(
    () => inferFormat(localPayload?.format ?? format, activeFilename, activeFileUrl, activeObjText),
    [localPayload?.format, format, activeFilename, activeFileUrl, activeObjText]
  );

  const displayTitle = useMemo(() => {
    if (activeFilename && activeFilename.trim()) return activeFilename.trim();
    if (activeFileUrl && !activeFileUrl.startsWith('data:') && !activeFileUrl.startsWith('blob:')) {
      const clean = activeFileUrl.split('/').pop()?.split('?')[0];
      if (clean) return clean;
    }
    return `model.${activeFormat}`;
  }, [activeFilename, activeFileUrl, activeFormat]);

  const mountRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [wireframe, setWireframe] = useState(false);
  const [clayMode, setClayMode] = useState(false);
  const [toonMode, setToonMode] = useState(false);
  const [outlineEnabled, setOutlineEnabled] = useState(false);
  const [showLightingPanel, setShowLightingPanel] = useState(false);
  const [lightingPreset, setLightingPreset] = useState<LightingPresetId>('studio');
  const [ambientIntensity, setAmbientIntensity] = useState<number>(STUDIO_LIGHTING_PRESETS.studio.hemiIntensity);
  const [keyLightRotation, setKeyLightRotation] = useState<number>(42);
  const [shadowSoftness, setShadowSoftness] = useState<number>(3.5);
  const [meshQuality, setMeshQuality] = useState<MeshQualityId>('standard');
  const [vrmExpressions, setVrmExpressions] = useState<string[]>([]);
  const [activeExpression, setActiveExpression] = useState<string>('neutral');
  const [hasVrmBones, setHasVrmBones] = useState(false);
  const [activePose, setActivePose] = useState<CharacterPoseId>('idle');
  const [printReport, setPrintReport] = useState<MeshPrintabilityReport | null>(null);
  const [autoRotate, setAutoRotate] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showSource, setShowSource] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [stats, setStats] = useState<ModelStats | null>(null);
  const [resolvedObjSource, setResolvedObjSource] = useState<string | undefined>(activeObjText);

  const sceneRef = useRef<{
    renderer?: THREE.WebGLRenderer;
    scene?: THREE.Scene;
    camera?: THREE.PerspectiveCamera;
    controls?: OrbitControls;
    modelGroup?: THREE.Group;
    vrm?: VRM | null;
    isSoftwareGl?: boolean;
    hemiLight?: THREE.HemisphereLight;
    keyLight?: THREE.DirectionalLight;
    fillLight?: THREE.DirectionalLight;
    rimLight?: THREE.DirectionalLight;
    contactShadow?: THREE.Mesh;
    grid?: THREE.GridHelper;
    originalMaterials: Map<THREE.Mesh, THREE.Material | THREE.Material[]>;
    toonMaterials: Map<THREE.Mesh, THREE.MeshToonMaterial>;
    outlineMeshes: Map<THREE.Mesh, THREE.Mesh>;
    toonGradientMap?: THREE.DataTexture;
    clayMaterial?: THREE.MeshStandardMaterial;
  }>({ originalMaterials: new Map(), toonMaterials: new Map(), outlineMeshes: new Map() });

  const stateRef = useRef({
    wireframe,
    clayMode,
    toonMode,
    outlineEnabled,
    autoRotate,
    isPixelTheme,
    lightingPreset,
    ambientIntensity,
    keyLightRotation,
    shadowSoftness,
    meshQuality,
    activePose,
  });
  stateRef.current = {
    wireframe,
    clayMode,
    toonMode,
    outlineEnabled,
    autoRotate,
    isPixelTheme,
    lightingPreset,
    ambientIntensity,
    keyLightRotation,
    shadowSoftness,
    meshQuality,
    activePose,
  };

  useEffect(() => {
    setResolvedObjSource(activeObjText);
  }, [activeObjText]);

  useEffect(() => {
    if (!isFullscreen) return;
    const lockToken = acquireFullscreenLock();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsFullscreen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      releaseFullscreenLock(lockToken);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isFullscreen]);

  // Apply shading / MToon / outline / wireframe overrides live without rebuilding WebGL context
  const applyMaterialAppearance = useCallback(() => {
    const {
      modelGroup,
      originalMaterials,
      toonMaterials,
      outlineMeshes,
      toonGradientMap,
      clayMaterial,
    } = sceneRef.current;
    if (!modelGroup) return;
    const {
      wireframe: wf,
      clayMode: clay,
      toonMode: toon,
      outlineEnabled: showOutline,
      isPixelTheme: pxMode,
    } = stateRef.current;

    const meshList: THREE.Mesh[] = [];
    modelGroup.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh || mesh.userData.isAnimeOutline) return;
      meshList.push(mesh);
    });

    for (const mesh of meshList) {
      if (!originalMaterials.has(mesh)) {
        originalMaterials.set(mesh, mesh.material);
      }
      const orig = originalMaterials.get(mesh)!;

      if (clay && clayMaterial) {
        clayMaterial.wireframe = wf;
        clayMaterial.flatShading = pxMode;
        clayMaterial.needsUpdate = true;
        mesh.material = clayMaterial;
      } else if (toon && toonGradientMap) {
        let toonMat = toonMaterials.get(mesh);
        if (!toonMat) {
          const base = (Array.isArray(orig) ? orig[0] : orig) as THREE.MeshStandardMaterial | undefined;
          toonMat = createAnimeToonMaterial({
            color: base && 'color' in base && base.color ? base.color.clone() : '#ffffff',
            map: base && 'map' in base ? base.map ?? null : null,
            normalMap: base && 'normalMap' in base ? base.normalMap ?? null : null,
            gradientMap: toonGradientMap,
            side: base && 'side' in base ? base.side : THREE.DoubleSide,
            opacity: base && 'opacity' in base ? base.opacity : 1,
            transparent: base && 'transparent' in base ? base.transparent : false,
          });
          toonMaterials.set(mesh, toonMat);
        }
        toonMat.wireframe = wf;
        toonMat.needsUpdate = true;
        mesh.material = toonMat;
      } else {
        mesh.material = orig;
        const list = Array.isArray(orig) ? orig : [orig];
        for (const m of list) {
          if (m && 'wireframe' in m) {
            const std = m as THREE.MeshStandardMaterial;
            std.wireframe = wf;
            if ('flatShading' in std) std.flatShading = pxMode;
            if (std.map) {
              std.map.minFilter = pxMode ? THREE.NearestFilter : THREE.LinearMipmapLinearFilter;
              std.map.magFilter = pxMode ? THREE.NearestFilter : THREE.LinearFilter;
              std.map.needsUpdate = true;
            }
            std.needsUpdate = true;
          }
        }
      }

      // Toggle crisp inverted-hull anime outline child mesh
      const existingOutline = outlineMeshes.get(mesh);
      if (showOutline && !wf) {
        if (!existingOutline) {
          const outlineMesh = createInvertedHullOutline(mesh, 0.022, '#18142c');
          mesh.add(outlineMesh);
          outlineMeshes.set(mesh, outlineMesh);
        } else {
          existingOutline.visible = true;
        }
      } else if (existingOutline) {
        existingOutline.visible = false;
      }
    }
  }, []);

  useEffect(() => {
    applyMaterialAppearance();
  }, [wireframe, clayMode, toonMode, outlineEnabled, applyMaterialAppearance]);

  // Live-update studio lighting rig (preset, ambient intensity, key light rotation, shadow softness)
  const applyLighting = useCallback(() => {
    const { renderer, scene, hemiLight, keyLight, fillLight, rimLight, contactShadow } = sceneRef.current;
    if (!scene || !hemiLight || !keyLight || !fillLight || !rimLight) return;
    const cfg = STUDIO_LIGHTING_PRESETS[stateRef.current.lightingPreset] ?? STUDIO_LIGHTING_PRESETS.studio;
    const amb = Math.max(0, Math.min(2.2, stateRef.current.ambientIntensity));
    const rotRad = (stateRef.current.keyLightRotation * Math.PI) / 180;
    const softness = Math.max(1, Math.min(10, stateRef.current.shadowSoftness));

    hemiLight.color.set(cfg.hemiSky);
    hemiLight.groundColor.set(cfg.hemiGround);
    hemiLight.intensity = amb;

    const baseDist = Math.hypot(cfg.keyPosition[0], cfg.keyPosition[2]);
    keyLight.color.set(cfg.keyColor);
    keyLight.intensity = cfg.keyIntensity;
    keyLight.position.set(
      Math.sin(rotRad) * baseDist,
      cfg.keyPosition[1],
      Math.cos(rotRad) * baseDist
    );
    keyLight.shadow.radius = softness;

    fillLight.color.set(cfg.fillColor);
    fillLight.intensity = cfg.fillIntensity;
    fillLight.position.set(
      -Math.sin(rotRad) * 4.8,
      cfg.fillPosition[1],
      Math.cos(rotRad) * 2.4
    );

    rimLight.color.set(cfg.rimColor);
    rimLight.intensity = cfg.rimIntensity;
    rimLight.position.set(
      -Math.sin(rotRad + 0.35) * 5.2,
      cfg.rimPosition[1],
      -Math.cos(rotRad + 0.35) * 5.2
    );

    const qCfg = MESH_QUALITY_PRESETS[stateRef.current.meshQuality] ?? MESH_QUALITY_PRESETS.standard;
    scene.environmentIntensity = Math.max(
      0.2,
      Math.min(1.8, cfg.envIntensity * (0.55 + amb * 0.58) * qCfg.envIntensityMul)
    );
    const nextBg = new THREE.Color(
      stateRef.current.isPixelTheme ? '#0f0f1b' : isLight ? cfg.bgLight : cfg.bgDark
    );
    scene.background = nextBg;
    if (renderer) {
      renderer.setClearColor(nextBg, 1);
      renderer.toneMappingExposure = cfg.exposure;
      const cap = sceneRef.current.isSoftwareGl ? Math.min(1, qCfg.dprCap) : qCfg.dprCap;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));
    }
    if (!sceneRef.current.isSoftwareGl && keyLight.shadow.mapSize.x !== qCfg.shadowMapSize) {
      keyLight.shadow.mapSize.set(qCfg.shadowMapSize, qCfg.shadowMapSize);
      if (keyLight.shadow.map) {
        keyLight.shadow.map.dispose();
        keyLight.shadow.map = null;
      }
      keyLight.shadow.needsUpdate = true;
    }
    if (contactShadow && contactShadow.material instanceof THREE.MeshBasicMaterial) {
      contactShadow.material.opacity = Math.max(0.14, Math.min(0.72, 0.52 - (softness - 1) * 0.025));
      contactShadow.material.needsUpdate = true;
    }
  }, [isLight]);

  useEffect(() => {
    applyLighting();
  }, [lightingPreset, ambientIntensity, keyLightRotation, shadowSoftness, meshQuality, applyLighting]);

  useEffect(() => {
    const vrm = sceneRef.current.vrm;
    if (!vrm || !hasVrmBones) return;
    applyBasicCharacterPose(
      vrm as unknown as Parameters<typeof applyBasicCharacterPose>[0],
      activePose
    );
  }, [activePose, hasVrmBones]);

  useEffect(() => {
    const vrm = sceneRef.current.vrm;
    const manager = vrm?.expressionManager;
    if (!manager) return;
    const names = vrmExpressions;
    for (const name of names) {
      try {
        manager.setValue(name, name === activeExpression ? 1.0 : 0.0);
      } catch {
        // ignore unknown expression name
      }
    }
    try {
      manager.update();
    } catch {
      // ignore update error
    }
  }, [activeExpression, vrmExpressions]);

  // Mount Three.js studio scene + load model payload
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        preserveDrawingBuffer: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError(m3d.webglError);
      return;
    }

    setWebglError(null);
    const glCtx = renderer.getContext();
    const debugInfo = glCtx.getExtension('WEBGL_debug_renderer_info');
    const gpuStr = String(
      debugInfo ? glCtx.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) : glCtx.getParameter(glCtx.RENDERER)
    );
    const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpuStr);
    const initQuality = MESH_QUALITY_PRESETS[stateRef.current.meshQuality] ?? MESH_QUALITY_PRESETS.standard;
    const maxAnisotropy = Math.min(initQuality.anisotropy, renderer.capabilities.getMaxAnisotropy?.() || 4);

    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, initQuality.dprCap)
    );
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = STUDIO_LIGHTING_PRESETS[stateRef.current.lightingPreset].exposure;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const initPreset = STUDIO_LIGHTING_PRESETS[stateRef.current.lightingPreset] ?? STUDIO_LIGHTING_PRESETS.studio;
    const scene = new THREE.Scene();
    const initBg = new THREE.Color(
      isPixelTheme ? '#0f0f1b' : isLight ? initPreset.bgLight : initPreset.bgDark
    );
    scene.background = initBg;
    renderer.setClearColor(initBg, 1);

    let contextLost = false;
    const onContextLost = (e: Event) => {
      e.preventDefault();
      contextLost = true;
    };
    const onContextRestored = () => {
      contextLost = false;
      setWebglError(null);
      applyLighting();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored, false);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const studioRoom = buildStudioRoomScene();
    const envTex = pmrem.fromScene(studioRoom, 0.03).texture;
    scene.environment = envTex;
    scene.environmentIntensity = initPreset.envIntensity;
    disposeStudioRoomScene(studioRoom);
    pmrem.dispose();

    const w = Math.max(container.clientWidth, 260);
    const h = Math.max(container.clientHeight, 240);
    renderer.setSize(w, h);

    const camera = new THREE.PerspectiveCamera(40, w / h, 0.05, 100);
    camera.position.set(3.2, 2.0, 4.0);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.minDistance = 0.8;
    controls.maxDistance = 18;
    controls.target.set(0, 0, 0);

    // 4-light photographic studio rig (warm key, cool fill, crisp rim, sky/ground bounce)
    const hemiLight = new THREE.HemisphereLight(
      initPreset.hemiSky,
      initPreset.hemiGround,
      stateRef.current.ambientIntensity
    );
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(initPreset.keyColor, initPreset.keyIntensity);
    keyLight.position.set(...initPreset.keyPosition);
    configureQualityShadow(
      keyLight,
      isSoftwareGl ? 1024 : 2048,
      3.6,
      -0.0003,
      0.022,
      stateRef.current.shadowSoftness
    );
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(initPreset.fillColor, initPreset.fillIntensity);
    fillLight.position.set(...initPreset.fillPosition);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(initPreset.rimColor, initPreset.rimIntensity);
    rimLight.position.set(...initPreset.rimPosition);
    scene.add(rimLight);

    const contactShadowTex = createSoftContactShadowTexture(256);
    const contactShadowGeo = new THREE.PlaneGeometry(4.2, 4.2);
    const contactShadowMat = new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const contactShadow = new THREE.Mesh(contactShadowGeo, contactShadowMat);
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = -1.41;
    contactShadow.renderOrder = 1;
    scene.add(contactShadow);

    const grid = new THREE.GridHelper(
      6,
      12,
      isLight ? 0xd4d4d8 : 0x27272a,
      isLight ? 0xe4e4e7 : 0x18181b
    );
    grid.position.y = -1.45;
    grid.visible = !isPixelTheme;
    scene.add(grid);

    const clayMaterial = new THREE.MeshStandardMaterial({
      color: isLight ? '#94a3b8' : '#cbd5e1',
      roughness: 0.52,
      metalness: 0.08,
      flatShading: false,
      side: THREE.DoubleSide,
    });

    const toonGradientMap = createToonGradientMap(3);

    sceneRef.current = {
      renderer,
      scene,
      camera,
      controls,
      vrm: null,
      isSoftwareGl,
      hemiLight,
      keyLight,
      fillLight,
      rimLight,
      contactShadow,
      grid,
      originalMaterials: new Map(),
      toonMaterials: new Map(),
      outlineMeshes: new Map(),
      toonGradientMap,
      clayMaterial,
    };

    let cancelled = false;
    let activeBlobUrlToRevoke: string | null = null;

    const cleanupDynamicOverrides = () => {
      for (const m of sceneRef.current.toonMaterials.values()) m.dispose();
      sceneRef.current.toonMaterials.clear();
      for (const om of sceneRef.current.outlineMeshes.values()) {
        om.parent?.remove(om);
        (om.material as THREE.Material).dispose();
      }
      sceneRef.current.outlineMeshes.clear();
      sceneRef.current.originalMaterials.clear();
    };

    const mountLoadedObject = (rawObj: THREE.Object3D, loadedVrm?: VRM | null) => {
      if (cancelled) {
        disposeObject3D(rawObj);
        return;
      }
      cleanupDynamicOverrides();
      if (sceneRef.current.modelGroup) {
        scene.remove(sceneRef.current.modelGroup);
        disposeObject3D(sceneRef.current.modelGroup);
      }

      if (loadedVrm) {
        try {
          VRMUtils.rotateVRM0?.(loadedVrm);
        } catch {
          // safe fallback for VRM 1.0 models
        }
        sceneRef.current.vrm = loadedVrm;
        const exprNames = loadedVrm.expressionManager?.expressions?.map((e) => e.expressionName) ?? [];
        setVrmExpressions(exprNames);
        setActiveExpression(exprNames.includes('neutral') ? 'neutral' : exprNames[0] || '');
        const hasBones = applyBasicCharacterPose(
          loadedVrm as unknown as Parameters<typeof applyBasicCharacterPose>[0],
          stateRef.current.activePose
        );
        setHasVrmBones(hasBones);
      } else {
        sceneRef.current.vrm = null;
        setVrmExpressions([]);
        setActiveExpression('neutral');
        setHasVrmBones(false);
      }

      const prepared = normalizeAndPrepareLoadedObject(
        rawObj,
        isLight ? '#94a3b8' : '#cbd5e1',
        maxAnisotropy
      );
      scene.add(prepared);
      sceneRef.current.modelGroup = prepared;
      prepared.updateMatrixWorld(true);
      const modelBox = new THREE.Box3().setFromObject(prepared);
      if (!modelBox.isEmpty()) {
        const footprint = Math.max(modelBox.max.x - modelBox.min.x, modelBox.max.z - modelBox.min.z, 1.2);
        contactShadow.position.y = modelBox.min.y - 0.004;
        contactShadow.scale.setScalar(Math.max(0.75, Math.min(2.2, footprint * 0.62)));
        grid.position.y = modelBox.min.y - 0.04;
      }
      setStats(countObjectStats(prepared));
      setPrintReport(inspectMeshPrintability(prepared));
      applyMaterialAppearance();
      applyLighting();

      camera.position.set(3.2, 2.0, 4.0);
      controls.target.set(0, 0, 0);
      controls.update();
      setIsLoading(false);
    };

    const loadModel = async () => {
      if (!activeObjText && !activeFileUrl) {
        setStats(null);
        setPrintReport(null);
        setLoadError(null);
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      setLoadError(null);

      try {
        if (activeFormat === 'obj') {
          const objLoader = new OBJLoader();
          if (mtlText) {
            const mtlLoader = new MTLLoader();
            const materials = mtlLoader.parse(mtlText, '');
            materials.preload();
            objLoader.setMaterials(materials);
          }

          if (activeObjText) {
            const obj = objLoader.parse(activeObjText);
            mountLoadedObject(obj);
            return;
          }

          if (activeFileUrl) {
            if (activeFileUrl.startsWith('data:')) {
              const comma = activeFileUrl.indexOf(',');
              const raw = comma >= 0 ? activeFileUrl.slice(comma + 1) : activeFileUrl;
              const isB64 = activeFileUrl.slice(0, Math.max(0, comma)).includes(';base64');
              const txt = isB64 ? atob(raw) : decodeURIComponent(raw);
              setResolvedObjSource(txt);
              const obj = objLoader.parse(txt);
              mountLoadedObject(obj);
              return;
            }
            const resp = await fetch(activeFileUrl);
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            const txt = await resp.text();
            setResolvedObjSource(txt);
            const obj = objLoader.parse(txt);
            mountLoadedObject(obj);
            return;
          }
        } else if (activeFormat === 'stl' && activeFileUrl) {
          const stlLoader = new STLLoader();
          let buffer: ArrayBuffer;
          if (activeFileUrl.startsWith('data:')) {
            buffer = decodeBase64DataUriToBuffer(activeFileUrl);
          } else {
            const resp = await fetch(activeFileUrl);
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            buffer = await resp.arrayBuffer();
          }
          const geo = stlLoader.parse(buffer);
          geo.computeVertexNormals();
          const stlMat = new THREE.MeshPhysicalMaterial({
            color: isLight ? '#94a3b8' : '#cbd5e1',
            roughness: 0.42,
            metalness: 0.12,
            clearcoat: 0.12,
            clearcoatRoughness: 0.4,
            side: THREE.DoubleSide,
          });
          const stlMesh = new THREE.Mesh(geo, stlMat);
          stlMesh.name = activeFilename || 'model.stl';
          mountLoadedObject(stlMesh);
          return;
        } else if (activeFileUrl) {
          const gltfLoader = new GLTFLoader();
          gltfLoader.register((parser) => new VRMLoaderPlugin(parser));
          const handleGltfLoaded = (gltf: { scene: THREE.Group; userData?: Record<string, unknown> }) => {
            const loadedVrm = (gltf.userData?.vrm as VRM | undefined) ?? null;
            mountLoadedObject(loadedVrm?.scene ?? gltf.scene, loadedVrm);
          };
          if (activeFileUrl.startsWith('data:')) {
            if (activeFileUrl.includes(';base64,')) {
              const buffer = decodeBase64DataUriToBuffer(activeFileUrl);
              gltfLoader.parse(
                buffer,
                '',
                handleGltfLoaded,
                () => {
                  if (!cancelled) {
                    setIsLoading(false);
                    setLoadError(m3d.viewerLoadErr);
                  }
                }
              );
              return;
            }
            const comma = activeFileUrl.indexOf(',');
            const jsonText = decodeURIComponent(comma >= 0 ? activeFileUrl.slice(comma + 1) : activeFileUrl);
            gltfLoader.parse(
              jsonText,
              '',
              handleGltfLoaded,
              () => {
                if (!cancelled) {
                  setIsLoading(false);
                  setLoadError(m3d.viewerLoadErr);
                }
              }
            );
            return;
          }

          gltfLoader.load(
            activeFileUrl,
            handleGltfLoaded,
            undefined,
            () => {
              if (!cancelled) {
                setIsLoading(false);
                setLoadError(m3d.viewerLoadErr);
              }
            }
          );
          return;
        }
      } catch {
        if (!cancelled) {
          setIsLoading(false);
          setLoadError(m3d.viewerLoadErr);
        }
      }
    };

    loadModel();

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const nw = Math.max(entry.contentRect.width, 200);
        const nh = Math.max(entry.contentRect.height, 200);
        camera.aspect = nw / nh;
        camera.updateProjectionMatrix();
        renderer.setSize(nw, nh);
      }
    });
    resizeObserver.observe(container);

    let rafId = 0;
    const clock = new THREE.Clock();
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      if (cancelled || contextLost) return;
      const dt = Math.min(clock.getDelta(), 0.05);
      if (stateRef.current.autoRotate && sceneRef.current.modelGroup) {
        sceneRef.current.modelGroup.rotation.y += dt * 0.45;
      }
      if (sceneRef.current.vrm) {
        try {
          sceneRef.current.vrm.update(dt);
        } catch {
          // ignore VRM frame update errors
        }
      }
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost, false);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored, false);
      controls.dispose();
      cleanupDynamicOverrides();
      if (sceneRef.current.modelGroup) {
        disposeObject3D(sceneRef.current.modelGroup);
      }
      toonGradientMap.dispose();
      clayMaterial.dispose();
      contactShadowGeo.dispose();
      contactShadowMat.dispose();
      contactShadowTex.dispose();
      envTex.dispose();
      grid.geometry.dispose();
      (grid.material as THREE.Material).dispose();
      renderer.dispose();
      if (activeBlobUrlToRevoke) URL.revokeObjectURL(activeBlobUrlToRevoke);
      container.innerHTML = '';
    };
  }, [activeFileUrl, activeObjText, mtlText, activeFormat, isLight, isPixelTheme, applyMaterialAppearance, applyLighting, m3d.webglError, m3d.viewerLoadErr]);

  const handleResetView = useCallback(() => {
    const { modelGroup, camera, controls } = sceneRef.current;
    if (modelGroup) {
      modelGroup.rotation.set(0, 0, 0);
    }
    if (camera && controls) {
      camera.position.set(3.2, 2.1, 4.0);
      controls.target.set(0, 0, 0);
      controls.update();
    }
  }, []);

  const handleOpenLocalFile = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const ext = file.name.split('.').pop()?.toLowerCase();
    if (ext === 'obj') {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setLocalPayload({
            objText: reader.result,
            filename: file.name,
            format: 'obj',
          });
        }
      };
      reader.readAsText(file);
    } else {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setLocalPayload({
            fileUrl: reader.result,
            filename: file.name,
            format:
              ext === 'stl'
                ? 'stl'
                : ext === 'vrm'
                ? 'vrm'
                : ext === 'gltf'
                ? 'gltf'
                : 'glb',
          });
        }
      };
      reader.readAsDataURL(file);
    }
    e.target.value = '';
  }, []);

  const handleDownloadObj = useCallback(() => {
    const slug = displayTitle.replace(/\.[^.]+$/, '') || 'model';
    if (resolvedObjSource) {
      const blob = new Blob([resolvedObjSource], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${slug}.obj`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }
    const target = sceneRef.current.modelGroup;
    if (!target) return;
    try {
      const exporter = new OBJExporter();
      const objStr = exporter.parse(target);
      const blob = new Blob([objStr], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${slug}.obj`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      // Ignore export error
    }
  }, [displayTitle, resolvedObjSource]);

  const handleDownloadGlb = useCallback(() => {
    const target = sceneRef.current.modelGroup;
    if (!target) return;
    const slug = displayTitle.replace(/\.[^.]+$/, '') || 'model';
    try {
      const exporter = new GLTFExporter();
      exporter.parse(
        target,
        (result) => {
          if (result instanceof ArrayBuffer) {
            optimizeGlbBuffer(result)
              .catch(() => result)
              .then((finalBuf) => {
                const blob = new Blob([finalBuf], { type: 'model/gltf-binary' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `${slug}.glb`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                setTimeout(() => URL.revokeObjectURL(url), 1000);
              });
          }
        },
        () => {},
        { binary: true }
      );
    } catch {
      // Ignore export error
    }
  }, [displayTitle]);

  const handleDownloadStl = useCallback(() => {
    const target = sceneRef.current.modelGroup;
    if (!target) return;
    const slug = displayTitle.replace(/\.[^.]+$/, '') || 'model';
    try {
      const exporter = new STLExporter();
      const result = exporter.parse(target, { binary: true });
      const blob = new Blob([result as unknown as BlobPart], { type: 'model/stl' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${slug}.stl`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      // Ignore export error
    }
  }, [displayTitle]);

  const containerCls = isPixelTheme
    ? 'bg-[#0f0f1b] border-2 border-[#4ade80] text-[#4ade80] shadow-[6px_6px_0_#000]'
    : isLight
    ? 'bg-white border-gray-200 text-gray-900'
    : 'bg-zinc-950 border-zinc-800 text-zinc-100';

  const btnCls = (active = false) =>
    `inline-flex items-center gap-1.5 px-2 py-1 ${
      isPixelTheme ? 'rounded-none border-2' : 'rounded-md border'
    } text-[11px] transition-colors ${
      isPixelTheme
        ? active
          ? 'bg-[#4ade80] text-[#0f0f1b] border-[#4ade80] font-bold'
          : 'border-[#4ade80]/60 bg-[#1e1e2e] text-[#4ade80] hover:border-[#facc15] hover:text-[#facc15]'
        : active
        ? isLight
          ? 'bg-zinc-900 text-white border-zinc-900'
          : 'bg-zinc-100 text-zinc-950 border-zinc-100 font-medium'
        : isLight
        ? 'border-gray-200 text-gray-600 hover:bg-gray-100 hover:text-gray-900'
        : 'border-zinc-800 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100'
    }`;

  const viewerNode = (
    <div
      id="avatar-viewer"
      className={`${
        isFullscreen
          ? 'fixed inset-0 z-[9990] m-0 w-screen h-[100dvh] rounded-none border-0 flex flex-col'
          : `my-2.5 ${isPixelTheme ? 'rounded-none' : 'rounded-xl'} border overflow-hidden`
      } ${containerCls}`}
    >
      {/* Minimalist Top Bar — quiet metadata separated by middle dot */}
      <div className="px-3.5 py-2 border-b border-border-color/70 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Box size={14} className="text-sky-400 shrink-0" />
          <div className="min-w-0 flex flex-wrap items-baseline gap-x-1.5">
            <span className="text-xs font-semibold truncate">{displayTitle}</span>
            <span className="text-[11px] text-text-secondary font-mono uppercase">
              · {activeFormat}
              {stats ? ` · ${stats.meshes} mesh · ${stats.vertices.toLocaleString()} v` : ''}
              {printReport ? (printReport.isWatertight ? ' · Watertight' : ` · ${printReport.boundaryEdges} hở`) : ''}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setWireframe((v) => !v)}
            className={btnCls(wireframe)}
          >
            <span>{m3d.wireframe}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setClayMode(false);
              setToonMode((v) => !v);
            }}
            className={btnCls(toonMode && !clayMode)}
          >
            <span>MToon</span>
          </button>

          <button
            type="button"
            onClick={() => setOutlineEnabled((v) => !v)}
            className={btnCls(outlineEnabled)}
          >
            <span>Outline</span>
          </button>

          <button
            type="button"
            onClick={() => setShowLightingPanel((v) => !v)}
            className={btnCls(showLightingPanel)}
            aria-expanded={showLightingPanel}
            aria-label="Lighting controls"
          >
            <Sun size={11} />
            <span>Light</span>
          </button>

          {vrmExpressions.length > 0 && (
            <select
              value={activeExpression}
              onChange={(e) => setActiveExpression(e.target.value)}
              aria-label="VRM Expression"
              className="px-1.5 py-1 rounded-md border border-border-color bg-transparent text-[11px]"
            >
              {vrmExpressions.slice(0, 12).map((expr) => (
                <option key={expr} value={expr} className="bg-zinc-900 text-zinc-100">
                  {expr}
                </option>
              ))}
            </select>
          )}

          {hasVrmBones && (
            <select
              value={activePose}
              onChange={(e) => setActivePose(e.target.value as CharacterPoseId)}
              aria-label="Character Pose"
              className="px-1.5 py-1 rounded-md border border-border-color bg-transparent text-[11px]"
            >
              {CHARACTER_POSE_PRESETS.map((pose) => (
                <option key={pose.id} value={pose.id} className="bg-zinc-900 text-zinc-100">
                  {pose.label}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => {
              setToonMode(false);
              setClayMode((v) => !v);
            }}
            className={btnCls(clayMode)}
          >
            <span>{clayMode ? m3d.viewerShadingClay : m3d.viewerShadingTextured}</span>
          </button>

          <button
            type="button"
            onClick={() => setAutoRotate((v) => !v)}
            className={btnCls(autoRotate)}
            title={m3d.autoRotateTooltip}
          >
            {autoRotate ? <Pause size={11} /> : <Play size={11} />}
            <span>{m3d.rotateBtn}</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className={btnCls(false)}
            title={m3d.viewerLoadTooltip}
          >
            <FolderOpen size={11} />
            <span>{m3d.viewerLoadFile}</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".obj,.glb,.gltf,.vrm,.stl"
            onChange={handleOpenLocalFile}
            className="hidden"
          />

          {resolvedObjSource && (
            <button
              type="button"
              onClick={() => setShowSource((v) => !v)}
              className={btnCls(showSource)}
            >
              <Code2 size={11} />
              <span>{m3d.viewerSourceCode}</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleDownloadObj}
            className={btnCls(false)}
            title={m3d.exportObjTooltip}
          >
            <Download size={11} />
            <span>{m3d.exportObjBtn}</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadGlb}
            className={btnCls(false)}
            title={m3d.exportGlbTooltip}
          >
            <Download size={11} />
            <span>{m3d.exportGlbBtn}</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadStl}
            className={btnCls(false)}
            title="Xuất STL (in 3D)"
          >
            <Download size={11} />
            <span>STL</span>
          </button>

          <button
            type="button"
            onClick={handleResetView}
            className={btnCls(false)}
            title={m3d.resetTooltip}
          >
            <RotateCcw size={11} />
          </button>

          <button
            type="button"
            onClick={() => setIsFullscreen((v) => !v)}
            className={btnCls(isFullscreen)}
            title={isFullscreen ? m3d.fullscreenExit : m3d.fullscreenEnter}
            aria-label={isFullscreen ? m3d.fullscreenExit : m3d.fullscreenEnter}
          >
            {isFullscreen ? <Minimize2 size={11} /> : <Maximize2 size={11} />}
          </button>
        </div>
      </div>

      {/* Collapsible Advanced Studio Lighting Controls */}
      {showLightingPanel && (
        <div className="px-3.5 py-2.5 border-b border-border-color/70 flex flex-col gap-2.5 text-[11px] shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {STUDIO_LIGHTING_PRESET_LIST.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setLightingPreset(p.id);
                    setAmbientIntensity(p.hemiIntensity);
                  }}
                  className={btnCls(lightingPreset === p.id)}
                >
                  <span>{p.label}</span>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1" aria-label="Detail Quality">
              {MESH_QUALITY_LIST.map((q) => (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => setMeshQuality(q.id)}
                  className={btnCls(meshQuality === q.id)}
                >
                  <span>{q.label}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-text-secondary">Ambient Intensity</span>
                <span className="font-mono tabular-nums">{ambientIntensity.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min="0"
                max="2"
                step="0.05"
                aria-label="Ambient Intensity"
                value={ambientIntensity}
                onChange={(e) => setAmbientIntensity(Number(e.target.value))}
                className="w-full accent-sky-400"
              />
            </label>
            <label className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-text-secondary">Key Light Rotation</span>
                <span className="font-mono tabular-nums">{Math.round(keyLightRotation)}°</span>
              </div>
              <input
                type="range"
                min="0"
                max="360"
                step="1"
                aria-label="Key Light Rotation"
                value={keyLightRotation}
                onChange={(e) => setKeyLightRotation(Number(e.target.value))}
                className="w-full accent-amber-400"
              />
            </label>
            <label className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-text-secondary">Shadow Softness</span>
                <span className="font-mono tabular-nums">{shadowSoftness.toFixed(1)}</span>
              </div>
              <input
                type="range"
                min="1"
                max="10"
                step="0.5"
                aria-label="Shadow Softness"
                value={shadowSoftness}
                onChange={(e) => setShadowSoftness(Number(e.target.value))}
                className="w-full accent-emerald-400"
              />
            </label>
          </div>
        </div>
      )}

      {/* Viewport Wrapper */}
      <div
        className={`relative w-full ${isFullscreen ? 'flex-1 min-h-0' : ''}`}
        style={isFullscreen ? undefined : { height }}
      >
        <div ref={mountRef} className="character-model w-full h-full cursor-grab active:cursor-grabbing" />

        {isLoading && (
          <div
            className="absolute inset-0 flex items-center justify-center text-xs text-zinc-400"
            style={{ backgroundColor: isLight ? 'rgba(244,244,245,0.88)' : 'rgba(9,9,11,0.88)' }}
          >
            {m3d.viewerLoading}
          </div>
        )}

        {(loadError || webglError) && (
          <div className="absolute inset-0 flex items-center justify-center p-4 text-xs text-rose-400 bg-zinc-950/95">
            {webglError || loadError}
          </div>
        )}

        {!isLoading && !loadError && !webglError && !activeFileUrl && !activeObjText && (
          <div className="absolute inset-0 flex items-center justify-center p-4 text-xs text-text-secondary">
            {m3d.viewerEmpty}
          </div>
        )}
      </div>

      {showSource && resolvedObjSource && (
        <div
          className={`border-t border-border-color/70 max-h-48 overflow-auto p-3 text-[11px] font-mono whitespace-pre ${
            isLight ? 'bg-gray-50 text-gray-800' : 'bg-zinc-900/70 text-zinc-300'
          }`}
        >
          {resolvedObjSource.slice(0, 8000)}
          {resolvedObjSource.length > 8000 ? '\n...' : ''}
        </div>
      )}
    </div>
  );

  if (isFullscreen && typeof document !== 'undefined') {
    return createPortal(viewerNode, document.body);
  }
  return viewerNode;
};

export default ThreeDViewer;
