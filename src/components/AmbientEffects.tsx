import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { BlackHolePhase } from '../types';
import * as THREE from 'three';
import { createMinecraftTntTexturePack } from '../lib/minecraftTextures';

// --- MatrixRain ---
export const MatrixRain: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    canvas.width = width;
    canvas.height = height;

    const fontSize = 14;
    const columns = Math.floor(width / fontSize);
    const drops: number[] = new Array(columns).fill(1);
    const chars = '01';

    const draw = () => {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.05)';
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = '#0F0';
      ctx.font = `${fontSize}px monospace`;

      for (let i = 0; i < drops.length; i++) {
        const text = chars.charAt(Math.floor(Math.random() * chars.length));
        ctx.fillText(text, i * fontSize, drops[i] * fontSize);
        if (drops[i] * fontSize > height && Math.random() > 0.975) {
          drops[i] = 0;
        }
        drops[i]++;
      }
    };

    let lastFrameTime = 0;
    const animate = (time: number) => {
      if (!document.hidden && time - lastFrameTime > 33) {
        draw();
        lastFrameTime = time;
      }
      animationFrameId = requestAnimationFrame(animate);
    };

    let animationFrameId = requestAnimationFrame(animate);

    const handleResize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width;
      canvas.height = height;
    };

    window.addEventListener('resize', handleResize);
    return () => {
      cancelAnimationFrame(animationFrameId);
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  return <canvas ref={canvasRef} className="fixed inset-0 pointer-events-none z-0 opacity-40" />;
};

// --- GalaxyBackground ---
interface GalaxyBackgroundProps {
  scrollOffset?: number;
  isWarping?: boolean;
  isBlackHoleActive?: boolean;
  isShrinking?: boolean;
  isExploding?: boolean;
  accretionIntensity?: number;
  supernovaTrigger?: number;
  blackHoleAnchor?: { x: number; y: number } | null;
  blackHolePhase?: BlackHolePhase;
  onAllStarsConsumed?: () => void;
  isThinking?: boolean;
  isAssistantResponding?: boolean;
  lite?: boolean;
}

interface ShootingParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
}

interface TrailDustParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

interface ConstellationDef {
  name: string;
  points: [number, number][];
  edges: [number, number][];
  accentIndex?: number;
}

const SKY_CONSTELLATIONS: ConstellationDef[] = [
  {
    // Ursa Major (Big Dipper)
    name: 'Ursa Major',
    points: [
      [7, 15], [12, 13.5], [16.5, 16], [20.5, 19],
      [25.5, 17.5], [26.5, 23], [21.5, 24],
    ],
    edges: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 3]],
    accentIndex: 3,
  },
  {
    // Cassiopeia
    name: 'Cassiopeia',
    points: [[39, 9], [43, 14.5], [47.5, 10], [52, 15], [56, 9.5]],
    edges: [[0, 1], [1, 2], [2, 3], [3, 4]],
    accentIndex: 2,
  },
  {
    // Orion
    name: 'Orion',
    points: [
      [73, 13], [81, 14.5], // shoulders
      [75, 22.5], [77.5, 22], [80, 21.5], // belt
      [73.5, 31], [82.5, 30], // feet
    ],
    edges: [[0, 1], [0, 2], [1, 4], [2, 3], [3, 4], [2, 5], [4, 6], [5, 6]],
    accentIndex: 0,
  },
  {
    // Cygnus (Northern Cross)
    name: 'Cygnus',
    points: [[32, 33], [36, 38.5], [40, 44], [44, 49.5], [30.5, 42.5], [42, 35]],
    edges: [[0, 1], [1, 2], [2, 3], [4, 1], [1, 5]],
    accentIndex: 1,
  },
  {
    // Lyra
    name: 'Lyra',
    points: [[11, 49], [14.5, 52.5], [13.5, 58.5], [9.5, 57.5], [10.5, 52]],
    edges: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 1], [4, 0]],
    accentIndex: 0,
  },
  {
    // Scorpius
    name: 'Scorpius',
    points: [
      [66, 54], [70, 56.5], [74, 60.5], [75.5, 67],
      [73.5, 73.5], [77, 77], [80.5, 74],
    ],
    edges: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6]],
    accentIndex: 1,
  },
  {
    // Pegasus Square
    name: 'Pegasus',
    points: [[47, 67], [55, 65], [57, 74], [49, 76]],
    edges: [[0, 1], [1, 2], [2, 3], [3, 0]],
    accentIndex: 1,
  },
];

const STAR_TINTS = ['#ffffff', '#ffffff', '#dbeafe', '#e0e7ff', '#f3e8ff', '#fef3c7'];

export const GalaxyBackground: React.FC<GalaxyBackgroundProps> = ({
  isWarping = false,
  isBlackHoleActive = false,
  isShrinking = false,
  isExploding = false,
  supernovaTrigger = 0,
  blackHoleAnchor = null,
  blackHolePhase = 'idle',
  onAllStarsConsumed,
  isThinking = false,
  lite = false,
}) => {
  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });
  const [mouseVelocity, setMouseVelocity] = useState(0);
  const lastMousePos = useRef({ x: 0, y: 0 });
  const [activeConstellations, setActiveConstellations] = useState<string[]>([]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const blackHoleWebglCanvasRef = useRef<HTMLCanvasElement>(null);
  const blackHoleCanvasRef = useRef<HTMLCanvasElement>(null);
  const particlesRef = useRef<TrailDustParticle[]>([]);
  const shootingParticlesRef = useRef<ShootingParticle[]>([]);
  const constellationIdxRef = useRef(0);
  const anchorRef = useRef<{ x: number; y: number } | null>(blackHoleAnchor);
  anchorRef.current = blackHoleAnchor;
  const phaseRef = useRef<BlackHolePhase>(blackHolePhase);
  phaseRef.current = blackHolePhase;
  const isShrinkingRef = useRef<boolean>(isShrinking);
  isShrinkingRef.current = isShrinking;
  const isExplodingRef = useRef<boolean>(isExploding);
  isExplodingRef.current = isExploding;
  const blackHoleSessionActive = isBlackHoleActive || isShrinking || isExploding;
  const suppressSkyRef = useRef<boolean>(blackHoleSessionActive);
  suppressSkyRef.current = blackHoleSessionActive;
  const onAllStarsConsumedRef = useRef(onAllStarsConsumed);
  onAllStarsConsumedRef.current = onAllStarsConsumed;

  // Staged sky reveal: starts pitch dark ('black') -> stars sprout slowly ('stars') -> cosmic blue fades in ('blue')
  const [skyPhase, setSkyPhase] = useState<'black' | 'stars' | 'blue'>('black');
  const prevBlackHoleSessionRef = useRef<boolean>(blackHoleSessionActive);

  useEffect(() => {
    if (blackHoleSessionActive) {
      prevBlackHoleSessionRef.current = true;
      setSkyPhase('black');
      return;
    }

    const wasActive = prevBlackHoleSessionRef.current;
    prevBlackHoleSessionRef.current = false;

    setSkyPhase('black');
    const starDelayMs = wasActive ? 220 : 120;
    const blueDelayMs = wasActive ? 2800 : 2400;

    const starTimer = setTimeout(() => {
      setSkyPhase('stars');
    }, starDelayMs);

    const blueTimer = setTimeout(() => {
      setSkyPhase('blue');
    }, blueDelayMs);

    return () => {
      clearTimeout(starTimer);
      clearTimeout(blueTimer);
    };
  }, [blackHoleSessionActive]);

  const stars = useMemo(() => {
    const count = lite ? 120 : 240;
    return [...Array(count)].map((_, i) => {
      const normalizedIdx = ((i * 73) % count) / count;
      const appearDelay = Number((0.15 + normalizedIdx * 4.2 + Math.random() * 0.45).toFixed(2));
      const appearDuration = Number((1.65 + Math.random() * 1.1).toFixed(2));
      return {
        id: i,
        left: Math.random() * 100,
        top: Math.random() * 100,
        size: i % 11 === 0 ? Math.random() * 1.6 + 2.0 : Math.random() * 1.9 + 0.8,
        duration: Math.random() * 3.2 + 1.6,
        delay: Math.random() * 5,
        appearDelay,
        appearDuration,
        depth: Math.random() * 0.5 + 0.1,
        brightness: i % 7 === 0 ? 0.95 : Math.random() * 0.65 + 0.25,
        color: STAR_TINTS[i % STAR_TINTS.length],
      };
    });
  }, [lite]);

  const isBlueSkyRef = useRef<boolean>(false);
  isBlueSkyRef.current = !blackHoleSessionActive && skyPhase === 'blue';

  // Occasional constellations: fade in briefly every once in a while, then fade out
  useEffect(() => {
    let hideTimeout: ReturnType<typeof setTimeout> | undefined;
    let nextTimeout: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;

    const triggerConstellationAppearance = () => {
      if (cancelled) return;
      if (!document.hidden && isBlueSkyRef.current) {
        const idxA = constellationIdxRef.current % SKY_CONSTELLATIONS.length;
        constellationIdxRef.current += 1;
        const pickTwo = Math.random() > 0.55;
        const picked = pickTwo
          ? [
              SKY_CONSTELLATIONS[idxA].name,
              SKY_CONSTELLATIONS[(idxA + 3) % SKY_CONSTELLATIONS.length].name,
            ]
          : [SKY_CONSTELLATIONS[idxA].name];

        setActiveConstellations(picked);
        hideTimeout = setTimeout(() => {
          if (!cancelled) setActiveConstellations([]);
        }, 6200);
      }

      const waitMs = 12500 + Math.random() * 6500;
      nextTimeout = setTimeout(triggerConstellationAppearance, waitMs);
    };

    const initialTimer = setTimeout(triggerConstellationAppearance, 4200);

    return () => {
      cancelled = true;
      clearTimeout(initialTimer);
      if (hideTimeout) clearTimeout(hideTimeout);
      if (nextTimeout) clearTimeout(nextTimeout);
    };
  }, []);

  // Occasional shooting star particles crossing all the way from one edge of the map to the opposite edge
  useEffect(() => {
    const spawnCrossMapParticle = () => {
      if (!isBlueSkyRef.current) return;
      const canvas = canvasRef.current;
      const w = canvas?.width || window.innerWidth || 1280;
      const h = canvas?.height || window.innerHeight || 720;

      const leftToRight = Math.random() < 0.5;
      const topEntry = Math.random() < 0.35;

      let startX: number;
      let startY: number;
      let endX: number;
      let endY: number;

      if (leftToRight) {
        startX = topEntry ? w * (0.05 + Math.random() * 0.3) : -12;
        startY = topEntry ? -12 : h * (0.06 + Math.random() * 0.42);
        endX = w + 24;
        endY = Math.min(h + 24, startY + h * (0.28 + Math.random() * 0.42));
      } else {
        startX = topEntry ? w * (0.65 + Math.random() * 0.3) : w + 12;
        startY = topEntry ? -12 : h * (0.06 + Math.random() * 0.42);
        endX = -24;
        endY = Math.min(h + 24, startY + h * (0.28 + Math.random() * 0.42));
      }

      const dx = endX - startX;
      const dy = endY - startY;
      const dist = Math.hypot(dx, dy) || 1;
      const speed = Math.max(w, h) * (0.45 + Math.random() * 0.22); // crosses full map in ~1.5-2.2s

      shootingParticlesRef.current.push({
        x: startX,
        y: startY,
        vx: (dx / dist) * speed,
        vy: (dy / dist) * speed,
        size: lite ? 2.2 : 2.6,
        color: Math.random() > 0.35 ? '#e0f2fe' : '#f5d0fe',
      });
    };

    const initialTimer = setTimeout(spawnCrossMapParticle, 1200);
    const intervalMs = isThinking ? 2200 : lite ? 5200 : 3800;
    const starInterval = setInterval(() => {
      if (document.hidden) return;
      if (Math.random() < (isThinking ? 0.85 : 0.65)) {
        spawnCrossMapParticle();
      }
    }, intervalMs);

    return () => {
      clearTimeout(initialTimer);
      clearInterval(starInterval);
    };
  }, [isThinking, lite]);

  useEffect(() => {
    let lastTime = Date.now();
    let prevFrameTime = performance.now();
    let animationFrameId: number;
    let mouseRafId: number | null = null;
    let latestMouse = { x: 0, y: 0, velocity: 0 };
    let mouseTimeout: ReturnType<typeof setTimeout> | undefined;

    const handleMouseMove = (e: MouseEvent) => {
      if (lite) return;
      const now = Date.now();
      const dt = now - lastTime;
      const dx = e.clientX - lastMousePos.current.x;
      const dy = e.clientY - lastMousePos.current.y;
      const velocity = dt > 0 ? Math.sqrt(dx * dx + dy * dy) / dt : 0;

      if (Math.random() > 0.4) {
        particlesRef.current.push({
          x: e.clientX,
          y: e.clientY,
          vx: (Math.random() - 0.5) * 40,
          vy: (Math.random() - 0.5) * 40,
          life: 0.75,
          maxLife: 0.75,
          size: Math.random() * 1.8 + 0.9,
          color: Math.random() > 0.5 ? '#a855f7' : '#06b6d4',
        });
      }

      latestMouse = { x: e.clientX, y: e.clientY, velocity };
      lastMousePos.current = { x: e.clientX, y: e.clientY };
      lastTime = now;

      if (mouseRafId === null) {
        mouseRafId = requestAnimationFrame(() => {
          mouseRafId = null;
          setMousePos({ x: latestMouse.x, y: latestMouse.y });
          setMouseVelocity(latestMouse.velocity);
        });
      }

      if (mouseTimeout) clearTimeout(mouseTimeout);
      mouseTimeout = setTimeout(() => {
        setMouseVelocity(0);
      }, 100);
    };

    const renderCanvas = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - prevFrameTime) / 1000));
      prevFrameTime = now;

      const canvas = canvasRef.current;
      if (canvas && !document.hidden) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, canvas.width, canvas.height);

          if (suppressSkyRef.current) {
            shootingParticlesRef.current = [];
            particlesRef.current = [];
            animationFrameId = requestAnimationFrame(renderCanvas);
            return;
          }

          // Update & draw shooting star moving particles + micro-particle wake
          for (let i = shootingParticlesRef.current.length - 1; i >= 0; i--) {
            const s = shootingParticlesRef.current[i];
            s.x += s.vx * dt;
            s.y += s.vy * dt;

            // Emit subtle fading wake particles behind the moving particle
            particlesRef.current.push({
              x: s.x + (Math.random() - 0.5) * 2.5,
              y: s.y + (Math.random() - 0.5) * 2.5,
              vx: -s.vx * 0.04 + (Math.random() - 0.5) * 14,
              vy: -s.vy * 0.04 + (Math.random() - 0.5) * 14,
              life: 0.34,
              maxLife: 0.34,
              size: 1.0 + Math.random() * 1.1,
              color: s.color,
            });

            // Soft outer halo particle
            ctx.beginPath();
            ctx.arc(s.x, s.y, s.size * 2.6, 0, Math.PI * 2);
            ctx.fillStyle = s.color;
            ctx.globalAlpha = 0.25;
            ctx.fill();

            // Crisp bright moving particle core
            ctx.beginPath();
            ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2);
            ctx.fillStyle = '#ffffff';
            ctx.globalAlpha = 1;
            ctx.fill();

            // Remove only after passing completely beyond the opposite edge of the map
            if (
              s.x < -40 ||
              s.x > canvas.width + 40 ||
              s.y < -40 ||
              s.y > canvas.height + 40
            ) {
              shootingParticlesRef.current.splice(i, 1);
            }
          }

          // Update & draw dust / wake particles
          for (let i = particlesRef.current.length - 1; i >= 0; i--) {
            const p = particlesRef.current[i];
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.life -= dt;

            if (p.life <= 0) {
              particlesRef.current.splice(i, 1);
            } else {
              ctx.beginPath();
              ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
              ctx.fillStyle = p.color;
              ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
              ctx.fill();
            }
          }
          ctx.globalAlpha = 1;
        }
      }
      animationFrameId = requestAnimationFrame(renderCanvas);
    };

    const handleResize = () => {
      if (canvasRef.current) {
        canvasRef.current.width = window.innerWidth;
        canvasRef.current.height = window.innerHeight;
      }
    };

    if (!lite) {
      window.addEventListener('mousemove', handleMouseMove, { passive: true });
    }
    window.addEventListener('resize', handleResize, { passive: true });
    handleResize();
    animationFrameId = requestAnimationFrame(renderCanvas);

    return () => {
      if (!lite) {
        window.removeEventListener('mousemove', handleMouseMove);
      }
      window.removeEventListener('resize', handleResize);
      if (mouseTimeout) clearTimeout(mouseTimeout);
      if (mouseRafId !== null) cancelAnimationFrame(mouseRafId);
      cancelAnimationFrame(animationFrameId);
    };
  }, [lite]);

  const nearbyStars = useMemo(() => {
    if (lite || mouseVelocity > 0.8 || typeof window === 'undefined') return [];
    const innerWidth = window.innerWidth;
    const innerHeight = window.innerHeight;

    return stars
      .map(s => {
        const x = (s.left / 100) * innerWidth;
        const y = (s.top / 100) * innerHeight;
        const dx = x - mousePos.x;
        const dy = y - mousePos.y;
        const distSq = dx * dx + dy * dy;
        return { ...s, distSq, x, y };
      })
      .filter(s => s.distSq < 22500)
      .sort((a, b) => a.distSq - b.distSq)
      .slice(0, 6);
  }, [lite, mousePos.x, mousePos.y, mouseVelocity, stars]);

  const [isSupernova, setIsSupernova] = useState(false);

  useEffect(() => {
    if (supernovaTrigger > 0) {
      setIsSupernova(true);
      const id = setTimeout(() => setIsSupernova(false), 2400);
      return () => clearTimeout(id);
    }
  }, [supernovaTrigger]);

  // Interstellar Black Hole: WebGL 3D raymarched Gargantua (spawns tiny -> devours 100% stars -> collapses to 0 -> warm supernova)
  useEffect(() => {
    if (!blackHoleSessionActive) return;
    const canvas = blackHoleCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const webglCanvas = blackHoleWebglCanvasRef.current;
    const gl = webglCanvas
      ? (webglCanvas.getContext('webgl', {
          alpha: true,
          premultipliedAlpha: false,
          antialias: false,
          powerPreference: 'high-performance',
        }) as WebGLRenderingContext | null)
      : null;

    let glProgram: WebGLProgram | null = null;
    let glBuf: WebGLBuffer | null = null;
    let glVs: WebGLShader | null = null;
    let glFs: WebGLShader | null = null;
    let uResLoc: WebGLUniformLocation | null = null;
    let uTimeLoc: WebGLUniformLocation | null = null;
    let uCenterLoc: WebGLUniformLocation | null = null;
    let uScaleLoc: WebGLUniformLocation | null = null;
    let uFadeLoc: WebGLUniformLocation | null = null;
    let glReady = false;

    if (gl && webglCanvas) {
      const vsSource = `
        attribute vec2 aPos;
        void main() {
          gl_Position = vec4(aPos, 0.0, 1.0);
        }
      `;
      const fsSource = `
        precision highp float;

        uniform vec2 uRes;
        uniform float uTime;
        uniform vec2 uCenter;
        uniform float uScale;
        uniform float uFade;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }

        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
          for (int i = 0; i < 5; i++) {
            v += a * noise(p);
            p = rot * p * 2.03;
            a *= 0.5;
          }
          return v;
        }

        mat3 lookAt(vec3 ro, vec3 ta) {
          vec3 ww = normalize(ta - ro);
          vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
          vec3 vv = normalize(cross(uu, ww));
          return mat3(uu, vv, ww);
        }

        void main() {
          if (uFade <= 0.002) {
            gl_FragColor = vec4(0.0);
            return;
          }

          float minRes = min(uRes.x, uRes.y);
          vec2 uv = ((gl_FragCoord.xy - uCenter) / max(minRes, 1.0)) / max(uScale, 0.0001);

          vec3 ro = vec3(0.0, 1.35, 9.4);
          vec3 rd = normalize(lookAt(ro, vec3(0.0)) * vec3(uv, 1.55));

          float tilt = -0.18;
          float c = cos(tilt), s = sin(tilt);
          mat2 rotTilt = mat2(c, -s, s, c);
          ro.xy = rotTilt * ro.xy;
          rd.xy = rotTilt * rd.xy;

          float rs = 1.0;
          vec3 pos = ro;
          vec3 dir = rd;

          vec3 accum = vec3(0.0);
          float transmittance = 1.0;
          float minR = 1e9;
          bool hitHorizon = false;

          const int STEPS = 110;
          for (int i = 0; i < STEPS; i++) {
            float r = length(pos);
            minR = min(minR, r);

            if (r < rs * 0.98) {
              transmittance = 0.0;
              hitHorizon = true;
              break;
            }
            if (r > 35.0) break;

            float dt = clamp(r * 0.055, 0.015, 0.45);

            vec3 toCenter = -pos / r;
            float bend = (1.5 * rs * rs) / max(r * r * r, 0.001);
            dir = normalize(dir + toCenter * bend * dt);

            vec3 nextPos = pos + dir * dt;

            float posY0 = pos.y;
            float posY1 = nextPos.y;
            if (posY0 * posY1 <= 0.0 && abs(posY1 - posY0) > 1e-6) {
              float t = abs(posY0) / abs(posY1 - posY0);
              vec3 hit = mix(pos, nextPos, t);
              float rad = length(hit.xz);

              float innerR = rs * 1.45;
              float outerR = rs * 8.5;

              if (rad > innerR && rad < outerR) {
                float radialMask = smoothstep(innerR, innerR + 0.45, rad) *
                                   (1.0 - smoothstep(outerR * 0.45, outerR, rad));

                float angle = atan(hit.z, hit.x);
                float swirlAngle = angle + 6.5 / max(rad, 0.5) - uTime * (1.2 / (0.25 + rad * 0.15));

                vec2 diskCoord = vec2(rad * 1.6, swirlAngle * 2.5);
                float streak = fbm(diskCoord * vec2(1.4, 3.2) + vec2(-uTime * 0.4, 0.0));
                float fine = fbm(diskCoord * vec2(5.0, 8.0));

                float density = radialMask * (0.35 + 1.15 * streak) * (0.65 + 0.5 * fine);

                vec3 tangent = normalize(vec3(-hit.z, 0.0, hit.x));
                float doppler = dot(tangent, -dir) * 0.25;

                float temp = clamp(1.0 - (rad - innerR) / (outerR - innerR) + doppler, 0.0, 1.3);
                vec3 hotCol = vec3(1.0, 0.95, 0.85);
                vec3 midCol = vec3(1.0, 0.58, 0.22);
                vec3 coolCol = vec3(0.65, 0.18, 0.05);

                vec3 diskCol = mix(coolCol, midCol, smoothstep(0.0, 0.65, temp));
                diskCol = mix(diskCol, hotCol, smoothstep(0.65, 1.2, temp));
                diskCol *= (1.1 + doppler * 1.6) * 2.4;

                float alpha = clamp(density * 0.55, 0.0, 0.95);
                accum += transmittance * diskCol * alpha;
                transmittance *= (1.0 - alpha);
              }
            }

            float photonShell = exp(-pow((r - rs * 1.52) / (rs * 0.14), 2.0));
            float shellEmit = photonShell * dt * 0.42;
            accum += transmittance * vec3(1.0, 0.78, 0.52) * shellEmit;
            transmittance *= max(0.0, 1.0 - shellEmit * 0.85);

            pos = nextPos;
          }

          float rimGlow = exp(-max(minR - rs * 1.45, 0.0) * 2.2) * 0.22;
          accum += vec3(1.0, 0.65, 0.3) * rimGlow;

          accum = accum / (1.0 + accum * 0.65);
          accum = pow(max(accum, 0.0), vec3(1.0 / 2.2));

          float glowLum = clamp(max(max(accum.r, accum.g), accum.b) * 1.35, 0.0, 1.0);
          float finalAlpha = hitHorizon ? 1.0 : clamp(max(1.0 - transmittance, glowLum), 0.0, 1.0);

          vec3 outCol = finalAlpha > 0.001 ? accum / max(finalAlpha, 0.25) : vec3(0.0);

          gl_FragColor = vec4(clamp(outCol, 0.0, 1.0), finalAlpha * uFade);
        }
      `;

      const compileShader = (type: number, src: string) => {
        const s = gl.createShader(type);
        if (!s) return null;
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
          gl.deleteShader(s);
          return null;
        }
        return s;
      };

      glVs = compileShader(gl.VERTEX_SHADER, vsSource);
      glFs = compileShader(gl.FRAGMENT_SHADER, fsSource);
      if (glVs && glFs) {
        glProgram = gl.createProgram();
        if (glProgram) {
          gl.attachShader(glProgram, glVs);
          gl.attachShader(glProgram, glFs);
          gl.linkProgram(glProgram);
          if (gl.getProgramParameter(glProgram, gl.LINK_STATUS)) {
            gl.useProgram(glProgram);
            glBuf = gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER, glBuf);
            gl.bufferData(
              gl.ARRAY_BUFFER,
              new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
              gl.STATIC_DRAW
            );
            const aPos = gl.getAttribLocation(glProgram, 'aPos');
            gl.enableVertexAttribArray(aPos);
            gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
            uResLoc = gl.getUniformLocation(glProgram, 'uRes');
            uTimeLoc = gl.getUniformLocation(glProgram, 'uTime');
            uCenterLoc = gl.getUniformLocation(glProgram, 'uCenter');
            uScaleLoc = gl.getUniformLocation(glProgram, 'uScale');
            uFadeLoc = gl.getUniformLocation(glProgram, 'uFade');
            glReady = true;
          }
        }
      }
    }

    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);
    let glDpr = Math.min(window.devicePixelRatio || 1, lite ? 0.85 : 1.25);

    const syncSizes = () => {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
      if (webglCanvas && glReady && gl) {
        glDpr = Math.min(window.devicePixelRatio || 1, lite ? 0.85 : 1.25);
        webglCanvas.width = Math.max(1, Math.floor(width * glDpr));
        webglCanvas.height = Math.max(1, Math.floor(height * glDpr));
        gl.viewport(0, 0, webglCanvas.width, webglCanvas.height);
      }
    };
    syncSizes();
    window.addEventListener('resize', syncSizes);

    interface SkyStarNode {
      x: number;
      y: number;
      prevX: number;
      prevY: number;
      vx: number;
      vy: number;
      size: number;
      alpha: number;
      color: string;
      eaten: boolean;
    }

    interface BurstParticle {
      x: number;
      y: number;
      vx: number;
      vy: number;
      life: number;
      maxLife: number;
      size: number;
      color: string;
    }

    const cxInit = anchorRef.current?.x ?? width / 2;
    const cyInit = anchorRef.current?.y ?? height / 2;
    const warmStarColors = ['#ffffff', '#fffbeb', '#fef3c7', '#fde68a', '#ffffff'];

    // Real sky stars mapped onto canvas for seamless suction into singularity
    const skyStars: SkyStarNode[] = stars.map((s) => {
      const sx = (s.left / 100) * width;
      const sy = (s.top / 100) * height;
      return {
        x: sx,
        y: sy,
        prevX: sx,
        prevY: sy,
        vx: 0,
        vy: 0,
        size: Math.max(1, s.size * 0.72),
        alpha: s.brightness,
        color: s.color === '#dbeafe' || s.color === '#e0e7ff' ? '#ffffff' : s.color,
        eaten: false,
      };
    });

    // Natural cluster near the spawn point so initial 30px suction immediately catches stars
    for (let i = 0; i < 18; i++) {
      const ang = (i / 18) * Math.PI * 2 + Math.random() * 0.35;
      const dist = 14 + Math.random() * 74;
      const sx = cxInit + Math.cos(ang) * dist;
      const sy = cyInit + Math.sin(ang) * dist;
      skyStars.push({
        x: sx,
        y: sy,
        prevX: sx,
        prevY: sy,
        vx: 0,
        vy: 0,
        size: 1.0 + Math.random() * 1.4,
        alpha: 0.75 + Math.random() * 0.25,
        color: warmStarColors[i % warmStarColors.length],
        eaten: false,
      });
    }

    // Pure white/gold/amber/orange explosion streaks — strictly zero blue/cyan/green
    const burstColors = ['#ffffff', '#fffbeb', '#fef08a', '#fde047', '#fdba74', '#fb923c', '#f97316'];
    const burstCount = lite ? 120 : 220;
    const burstParticles: BurstParticle[] = Array.from({ length: burstCount }, () => {
      const angle = Math.random() * Math.PI * 2;
      const speed = 280 + Math.random() * 1080;
      const maxLife = 0.45 + Math.random() * 0.55;
      return {
        x: cxInit,
        y: cyInit,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: maxLife,
        maxLife,
        size: 1.6 + Math.random() * 2.8,
        color: burstColors[Math.floor(Math.random() * burstColors.length)],
      };
    });

    let eatenStarsCount = 0;
    let allStarsSignaled = false;
    let pullRadius = 30; // Starts at 30px, grows +20px per 5 stars eaten
    let smoothCoreR = 2.0; // Starts tiny ("ban đầu kh có gì, nhỏ")
    let shrinkStartTime: number | null = null;
    let shrinkBaseCoreR = 0;
    let explodeStartTime: number | null = null;
    const startTime = performance.now();
    let prevTime = startTime;
    let rafId = 0;

    // Draw tight rotating plasma swirl arcs hugging close around the black hole (NO dot particles)
    const drawAccretionPlaneHalf = (
      isFront: boolean,
      coreR: number,
      spinAngle: number,
      haloIntensity: number
    ) => {
      ctx.save();
      ctx.beginPath();
      if (isFront) {
        ctx.rect(-coreR * 3.0, 0, coreR * 6.0, coreR * 3.0);
      } else {
        ctx.rect(-coreR * 3.0, -coreR * 3.0, coreR * 6.0, coreR * 3.0);
      }
      ctx.clip();

      // Tight warm accretion disk glow hugging close to the event horizon
      const outerR = coreR * 2.12;
      const diskGrad = ctx.createRadialGradient(0, 0, coreR * 1.0, 0, 0, outerR);
      diskGrad.addColorStop(0, `rgba(255, 255, 255, ${(0.95 * haloIntensity).toFixed(2)})`);
      diskGrad.addColorStop(0.28, `rgba(254, 240, 138, ${(0.82 * haloIntensity).toFixed(2)})`);
      diskGrad.addColorStop(0.62, `rgba(251, 146, 60, ${(0.48 * haloIntensity).toFixed(2)})`);
      diskGrad.addColorStop(0.88, `rgba(234, 88, 12, ${(0.14 * haloIntensity).toFixed(2)})`);
      diskGrad.addColorStop(1, 'rgba(234, 88, 12, 0)');
      ctx.beginPath();
      ctx.arc(0, 0, outerR, 0, Math.PI * 2);
      ctx.fillStyle = diskGrad;
      ctx.fill();

      // Asymmetric rotating plasma hotspot lobe so spin direction is unmistakable
      ctx.save();
      ctx.rotate(spinAngle * 1.15);
      const lobeGrad = ctx.createRadialGradient(coreR * 1.32, 0, coreR * 0.08, coreR * 1.32, 0, coreR * 0.88);
      lobeGrad.addColorStop(0, `rgba(255, 255, 255, ${(0.95 * haloIntensity).toFixed(2)})`);
      lobeGrad.addColorStop(0.42, `rgba(254, 240, 138, ${(0.62 * haloIntensity).toFixed(2)})`);
      lobeGrad.addColorStop(1, 'rgba(251, 146, 60, 0)');
      ctx.beginPath();
      ctx.arc(coreR * 1.32, 0, coreR * 0.88, 0, Math.PI * 2);
      ctx.fillStyle = lobeGrad;
      ctx.fill();
      ctx.restore();

      // Differential-speed rotating swirling plasma filaments attached close to the disk
      const bands = [
        { r: coreR * 1.12, w: coreR * 0.16, span: 1.55, speed: 1.65, offset: 0.0, c: `rgba(255, 255, 255, ${(0.96 * haloIntensity).toFixed(2)})` },
        { r: coreR * 1.24, w: coreR * 0.18, span: 1.35, speed: 1.45, offset: 2.3, c: `rgba(255, 251, 235, ${(0.9 * haloIntensity).toFixed(2)})` },
        { r: coreR * 1.4, w: coreR * 0.22, span: 1.65, speed: 1.2, offset: 1.1, c: `rgba(254, 240, 138, ${(0.84 * haloIntensity).toFixed(2)})` },
        { r: coreR * 1.58, w: coreR * 0.22, span: 1.45, speed: 1.0, offset: 3.9, c: `rgba(251, 191, 36, ${(0.7 * haloIntensity).toFixed(2)})` },
        { r: coreR * 1.76, w: coreR * 0.2, span: 1.3, speed: 0.84, offset: 5.0, c: `rgba(249, 115, 22, ${(0.54 * haloIntensity).toFixed(2)})` },
        { r: coreR * 1.94, w: coreR * 0.16, span: 1.15, speed: 0.72, offset: 2.0, c: `rgba(234, 88, 12, ${(0.38 * haloIntensity).toFixed(2)})` },
      ];
      for (const b of bands) {
        const rot = spinAngle * b.speed + b.offset;
        ctx.beginPath();
        ctx.arc(0, 0, b.r, rot, rot + b.span);
        ctx.strokeStyle = b.c;
        ctx.lineWidth = Math.max(1.4, b.w);
        ctx.lineCap = 'round';
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(0, 0, b.r * 0.96, rot + Math.PI * 1.04, rot + Math.PI * 1.04 + b.span * 0.68);
        ctx.strokeStyle = b.c;
        ctx.lineWidth = Math.max(1.1, b.w * 0.78);
        ctx.lineCap = 'round';
        ctx.stroke();
      }

      ctx.restore();
    };

    const frame = (now: number) => {
      rafId = requestAnimationFrame(frame);
      const dt = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
      prevTime = now;

      const elapsed = (now - startTime) / 1000;
      const cx = anchorRef.current?.x ?? width / 2;
      const cy = anchorRef.current?.y ?? height / 2;
      ctx.clearRect(0, 0, width, height);

      if (isExplodingRef.current) {
        if (glReady && gl && webglCanvas) {
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
        }
        if (explodeStartTime === null) {
          explodeStartTime = now;
        }
        const explodeElapsed = (now - explodeStartTime) / 1000;
        const p = Math.min(1, explodeElapsed / 0.85);

        // Blinding white-gold-orange explosion flash (strictly zero blue/green burst particles)
        if (p < 0.56) {
          const flashAlpha = Math.pow(1 - p / 0.56, 1.45);
          const flashGrad = ctx.createRadialGradient(
            cx,
            cy,
            0,
            cx,
            cy,
            Math.max(width, height) * (0.28 + p * 0.98)
          );
          flashGrad.addColorStop(0, `rgba(255, 255, 255, ${flashAlpha})`);
          flashGrad.addColorStop(0.28, `rgba(254, 240, 138, ${(flashAlpha * 0.88).toFixed(2)})`);
          flashGrad.addColorStop(0.65, `rgba(249, 115, 22, ${(flashAlpha * 0.42).toFixed(2)})`);
          flashGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = flashGrad;
          ctx.fillRect(0, 0, width, height);
        }

        // Expanding warm shockwave rings (no blue/cyan)
        const ringR = p * Math.hypot(width, height) * 0.82;
        ctx.beginPath();
        ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255, 251, 235, ${Math.max(0, 1 - p).toFixed(2)})`;
        ctx.lineWidth = Math.max(1.5, 16 * (1 - p));
        ctx.stroke();

        if (p > 0.08) {
          const innerR = (p - 0.08) * Math.hypot(width, height) * 0.64;
          ctx.beginPath();
          ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(251, 146, 60, ${Math.max(0, 0.85 - p).toFixed(2)})`;
          ctx.lineWidth = Math.max(1, 8 * (1 - p));
          ctx.stroke();
        }

        // Warm supernova particles bursting outward
        for (let i = 0; i < burstParticles.length; i++) {
          const bp = burstParticles[i];
          if (bp.life <= 0) continue;
          const prevX = bp.x;
          const prevY = bp.y;
          bp.x += bp.vx * dt;
          bp.y += bp.vy * dt;
          bp.vx *= Math.pow(0.96, dt * 60);
          bp.vy *= Math.pow(0.96, dt * 60);
          bp.life -= dt;

          const alpha = Math.max(0, bp.life / bp.maxLife);
          ctx.beginPath();
          ctx.moveTo(prevX, prevY);
          ctx.lineTo(bp.x, bp.y);
          ctx.strokeStyle = bp.color;
          ctx.globalAlpha = alpha;
          ctx.lineWidth = bp.size;
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        return;
      }

      // Compute pullRadius strictly: starts at 30px, adds 20px each time 5 stars are eaten
      pullRadius = 30 + Math.floor(eatenStarsCount / 5) * 20;
      const minDim = Math.min(width, height);
      const maxCoreR = 20.0;
      const suckBoost = phaseRef.current === 'suck-content' ? 3.0 : 0;
      const targetCoreR = Math.min(
        maxCoreR,
        3.0 + Math.min(17.0, eatenStarsCount * 0.25) + suckBoost
      );
      smoothCoreR += (targetCoreR - smoothCoreR) * Math.min(1, dt * 1.8); // Slower smooth growth

      let coreR = smoothCoreR;
      let spinAngle = elapsed * 1.8; // Slower spin
      let shrinkOpacity = 1;

      // Shrink & collapse phase: black hole and close event horizon shrink smoothly from grown size to 0 and disappear (no supernova)
      if (isShrinkingRef.current) {
        if (shrinkStartTime === null) {
          shrinkStartTime = now;
          shrinkBaseCoreR = Math.max(12, smoothCoreR);
        }
        const sp = Math.min(1, (now - shrinkStartTime) / 480);
        const shrinkCurve = Math.pow(Math.max(0, 1 - sp), 1.45);
        coreR = shrinkBaseCoreR * shrinkCurve;
        spinAngle += sp * 9.0;
        shrinkOpacity = Math.max(0, 1 - Math.pow(sp, 2.0));
        if (coreR <= 0.35 || sp >= 1) {
          // Clean empty blue cosmic background without supernova
          ctx.clearRect(0, 0, width, height);
          if (glReady && gl) {
            gl.clearColor(0, 0, 0, 0);
            gl.clear(gl.COLOR_BUFFER_BIT);
          }
          return;
        }
      }

      const growthRatio = Math.min(1, coreR / maxCoreR);
      ctx.globalAlpha = shrinkOpacity;

      // 1. Tight spacetime warping around the black hole (2D fallback only when WebGL shader is unavailable)
      const warpOuterR = coreR * 2.35;
      if (!glReady) {
        const spaceWarpGrad = ctx.createRadialGradient(cx, cy, coreR * 0.85, cx, cy, warpOuterR);
        spaceWarpGrad.addColorStop(0, 'rgba(0, 0, 0, 0.9)');
        spaceWarpGrad.addColorStop(0.4, 'rgba(7, 5, 16, 0.42)');
        spaceWarpGrad.addColorStop(0.76, 'rgba(251, 146, 60, 0.08)');
        spaceWarpGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = spaceWarpGrad;
        ctx.beginPath();
        ctx.arc(cx, cy, warpOuterR, 0, Math.PI * 2);
        ctx.fill();

        // Warped gravitational lensing ripples tightly curving around the singularity
        for (let w = 0; w < 2; w++) {
          const wavePhase = (elapsed * 0.9 + w * 0.5) % 1;
          const baseR = coreR * 1.12 + (warpOuterR * 0.88 - coreR * 1.12) * wavePhase;
          const waveAlpha = (1 - wavePhase) * (0.28 + growthRatio * 0.14) * shrinkOpacity;
          ctx.beginPath();
          const segs = 48;
          for (let sIdx = 0; sIdx <= segs; sIdx++) {
            const ang = (sIdx / segs) * Math.PI * 2;
            const bend =
              Math.sin(ang * 2 - elapsed * 3.2 + w) * Math.min(10, coreR * 0.12) +
              Math.cos(ang * 3 + elapsed * 2.1) * Math.min(6, coreR * 0.06);
            const rr = baseR + bend;
            const px = cx + Math.cos(ang) * rr;
            const py = cy + Math.sin(ang) * rr;
            if (sIdx === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.strokeStyle = `rgba(255, 244, 214, ${waveAlpha.toFixed(3)})`;
          ctx.lineWidth = 1.15;
          ctx.stroke();
        }
      }

      // 2. Update & consume 100% of real sky stars completely (zero stars remaining)
      if (!isShrinkingRef.current) {
        const completionRatio = skyStars.length > 0 ? eatenStarsCount / skyStars.length : 1;
        for (let i = 0; i < skyStars.length; i++) {
          const st = skyStars[i];
          if (st.eaten) continue;

          const dx = cx - st.x;
          const dy = cy - st.y;
          const dist = Math.hypot(dx, dy) || 0.001;
          const nx = dx / dist;
          const ny = dy / dist;
          const tx = -ny;
          const ty = nx;

          st.prevX = st.x;
          st.prevY = st.y;

          if (dist <= pullRadius) {
            const pullAccel = 220 + (1 - dist / Math.max(1, pullRadius)) * 450 + growthRatio * 200;
            const swirlFactor = dist > coreR * 2.0 ? 0.28 : 0.08;
            st.vx = st.vx * 0.9 + (nx + tx * swirlFactor) * pullAccel * dt * 3.5;
            st.vy = st.vy * 0.9 + (ny + ty * swirlFactor) * pullAccel * dt * 3.5;
            const minPullSpeed = 70 + growthRatio * 120;
            const curSpeed = Math.hypot(st.vx, st.vy);
            if (curSpeed < minPullSpeed) {
              st.vx = (nx + tx * 0.15) * minPullSpeed;
              st.vy = (ny + ty * 0.15) * minPullSpeed;
            }
          } else {
            const warpReach = Math.max(pullRadius * 4.8, 340);
            const distFactor = Math.max(0.24, Math.min(1, warpReach / dist));
            const driftSpeed = (35 + elapsed * 28) * Math.pow(distFactor, 0.72);
            const curveAmt = 0.35 * distFactor;
            st.vx = (nx + tx * curveAmt) * driftSpeed;
            st.vy = (ny + ty * curveAmt) * driftSpeed;
          }

          st.x += st.vx * dt;
          st.y += st.vy * dt;

          // Swallowed cleanly if within core or overshot across core during high speed step
          const distAfter = Math.hypot(cx - st.x, cy - st.y);
          const swallowR = Math.max(coreR * 0.96, 8);
          if (distAfter <= swallowR || dist < Math.hypot(st.vx * dt, st.vy * dt)) {
            st.eaten = true;
            eatenStarsCount += 1;
            continue;
          }

          const speed = Math.hypot(st.vx, st.vy);
          if (speed > 85 && dist <= pullRadius * 1.3) {
            ctx.beginPath();
            ctx.moveTo(st.prevX, st.prevY);
            ctx.lineTo(st.x, st.y);
            ctx.strokeStyle = st.color;
            ctx.globalAlpha = Math.min(1, st.alpha + 0.18);
            ctx.lineWidth = st.size;
            ctx.stroke();
          } else {
            ctx.beginPath();
            ctx.arc(st.x, st.y, st.size, 0, Math.PI * 2);
            ctx.fillStyle = st.color;
            ctx.globalAlpha = st.alpha;
            ctx.fill();
          }
        }
        ctx.globalAlpha = shrinkOpacity;

        if (!allStarsSignaled && eatenStarsCount >= skyStars.length) {
          allStarsSignaled = true;
          onAllStarsConsumedRef.current?.();
        }
      }

      // 3. Render WebGL Interstellar Raymarched Black Hole (with 2D fallback if WebGL is unavailable)
      const haloIntensity = Math.min(1.15, 0.34 + growthRatio * 0.95);
      const tilt = -0.14;

      if (glReady && gl && webglCanvas) {
        const shaderScale = Math.min(1.08, Math.max(0.025, (coreR / Math.max(1, minDim)) * 5.2));
        const shaderFade = Math.min(1, Math.max(0, shrinkOpacity * Math.min(1, (coreR - 0.5) / 8)));
        gl.useProgram(glProgram);
        gl.uniform2f(uResLoc, webglCanvas.width, webglCanvas.height);
        gl.uniform1f(uTimeLoc, elapsed);
        gl.uniform2f(uCenterLoc, cx * glDpr, webglCanvas.height - cy * glDpr);
        gl.uniform1f(uScaleLoc, shaderScale);
        gl.uniform1f(uFadeLoc, shaderFade);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
        ctx.globalAlpha = 1;
        return;
      }

      if (coreR > 2.2) {
        // Fallback 2D warm bloom hugging close around the black hole
        const coronaGrad = ctx.createRadialGradient(cx, cy, coreR * 0.92, cx, cy, coreR * 2.25);
        coronaGrad.addColorStop(0, `rgba(255, 250, 240, ${(0.85 * haloIntensity).toFixed(2)})`);
        coronaGrad.addColorStop(0.32, `rgba(253, 224, 71, ${(0.48 * haloIntensity).toFixed(2)})`);
        coronaGrad.addColorStop(0.65, `rgba(251, 146, 60, ${(0.18 * haloIntensity).toFixed(2)})`);
        coronaGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = coronaGrad;
        ctx.beginPath();
        ctx.arc(cx, cy, coreR * 2.25, 0, Math.PI * 2);
        ctx.fill();

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(tilt);

        // Back half of tight rotating accretion disk
        ctx.save();
        ctx.scale(1, 0.24);
        ctx.shadowColor = 'rgba(251, 146, 60, 0.85)';
        ctx.shadowBlur = Math.min(20, coreR * 0.35);
        drawAccretionPlaneHalf(false, coreR, spinAngle, haloIntensity);
        ctx.restore();

        // Tight upper gravitational-lensing photon arch close to event horizon
        const upperHalo = ctx.createRadialGradient(0, -coreR * 0.04, coreR * 0.98, 0, -coreR * 0.04, coreR * 1.28);
        upperHalo.addColorStop(0, `rgba(255, 255, 255, ${(0.98 * haloIntensity).toFixed(2)})`);
        upperHalo.addColorStop(0.38, `rgba(253, 224, 71, ${(0.72 * haloIntensity).toFixed(2)})`);
        upperHalo.addColorStop(0.76, `rgba(249, 115, 22, ${(0.25 * haloIntensity).toFixed(2)})`);
        upperHalo.addColorStop(1, 'rgba(234, 88, 12, 0)');
        ctx.beginPath();
        ctx.ellipse(0, 0, coreR * 1.22, coreR * 1.26, 0, Math.PI, Math.PI * 2);
        ctx.fillStyle = upperHalo;
        ctx.fill();

        // Tight lower bent light arch under black sphere
        const lowerHalo = ctx.createRadialGradient(0, coreR * 0.04, coreR * 0.98, 0, coreR * 0.04, coreR * 1.2);
        lowerHalo.addColorStop(0, `rgba(255, 247, 237, ${(0.92 * haloIntensity).toFixed(2)})`);
        lowerHalo.addColorStop(0.45, `rgba(251, 146, 60, ${(0.48 * haloIntensity).toFixed(2)})`);
        lowerHalo.addColorStop(1, 'rgba(234, 88, 12, 0)');
        ctx.beginPath();
        ctx.ellipse(0, 0, coreR * 1.16, coreR * 1.16, 0, 0, Math.PI);
        ctx.fillStyle = lowerHalo;
        ctx.fill();

        // Close glowing Event Horizon equatorial line
        const horizonSpan = coreR * 1.72;
        const horizonLineGrad = ctx.createLinearGradient(-horizonSpan, 0, horizonSpan, 0);
        horizonLineGrad.addColorStop(0, 'rgba(251, 146, 60, 0)');
        horizonLineGrad.addColorStop(0.2, `rgba(253, 224, 71, ${(0.74 * haloIntensity).toFixed(2)})`);
        horizonLineGrad.addColorStop(0.5, `rgba(255, 255, 255, ${(0.98 * haloIntensity).toFixed(2)})`);
        horizonLineGrad.addColorStop(0.8, `rgba(253, 224, 71, ${(0.74 * haloIntensity).toFixed(2)})`);
        horizonLineGrad.addColorStop(1, 'rgba(251, 146, 60, 0)');
        ctx.beginPath();
        ctx.moveTo(-horizonSpan, 0);
        ctx.lineTo(horizonSpan, 0);
        ctx.strokeStyle = horizonLineGrad;
        ctx.lineWidth = Math.max(1.1, coreR * 0.048);
        ctx.stroke();

        ctx.restore();
      }

      // 4. Pitch-Black Event Horizon Core (2D fallback)
      ctx.beginPath();
      ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
      ctx.fillStyle = '#000000';
      ctx.fill();

      // 5. Tight Luminous Event Horizon Photon Ring (2D fallback)
      ctx.save();
      ctx.shadowColor = 'rgba(253, 224, 71, 0.92)';
      ctx.shadowBlur = Math.min(14, coreR * 0.3 + 3);
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(1.2, coreR * 1.03), 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 251, 235, ${(0.7 + growthRatio * 0.3).toFixed(2)})`;
      ctx.lineWidth = Math.max(1.0, coreR * 0.055);
      ctx.stroke();
      ctx.restore();

      // 6. Front rotating accretion disk belt sweeping across the black sphere (2D fallback)
      if (coreR > 3.2) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(tilt);
        ctx.scale(1, 0.24);
        ctx.shadowColor = 'rgba(251, 146, 60, 0.9)';
        ctx.shadowBlur = Math.min(18, coreR * 0.35);
        drawAccretionPlaneHalf(true, coreR, spinAngle, haloIntensity);
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      window.removeEventListener('resize', syncSizes);
      cancelAnimationFrame(rafId);
      if (gl) {
        if (glBuf) gl.deleteBuffer(glBuf);
        if (glProgram) gl.deleteProgram(glProgram);
        if (glVs) gl.deleteShader(glVs);
        if (glFs) gl.deleteShader(glFs);
      }
    };
  }, [blackHoleSessionActive, lite, stars]);

  const nebulaColors = isThinking
    ? 'radial-gradient(circle at 20% 30%, rgba(239, 68, 68, 0.22) 0%, transparent 60%), radial-gradient(circle at 80% 70%, rgba(245, 158, 11, 0.22) 0%, transparent 60%)'
    : 'radial-gradient(circle at 20% 30%, rgba(37, 99, 235, 0.32) 0%, transparent 62%), radial-gradient(circle at 80% 70%, rgba(59, 130, 246, 0.26) 0%, transparent 62%), radial-gradient(circle at 50% 45%, rgba(14, 165, 233, 0.14) 0%, transparent 68%)';

  const isStarsRevealing = !blackHoleSessionActive && (skyPhase === 'stars' || skyPhase === 'blue');
  const isBlueSkyActive = !blackHoleSessionActive && skyPhase === 'blue';

  return (
    <div
      className="fixed inset-0 pointer-events-none z-0 overflow-hidden"
      style={{ backgroundColor: '#020308' }}
    >
      {/* Cosmic deep blue gradient fades in gently AFTER stars start emerging and brightening */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: 'radial-gradient(ellipse at bottom, #16274b 0%, #081024 56%, #030611 100%)',
          opacity: isBlueSkyActive ? 1 : 0,
          transition: blackHoleSessionActive ? 'opacity 0.6s ease-out' : 'opacity 3.6s ease-in-out',
          zIndex: 0,
        }}
      />
      <canvas ref={canvasRef} className="absolute inset-0 pointer-events-none z-10" />
      <div
        className={`nebula ${isThinking ? 'animate-nebula-pulse' : ''}`}
        style={{
          background: nebulaColors,
          opacity: isBlueSkyActive ? 1 : 0,
          transition: 'background 1s ease-in-out, opacity 3.8s ease-in-out',
          zIndex: 0,
        }}
      />
      <div
        className={`absolute inset-0 transition-opacity duration-[2200ms] ease-out pointer-events-none ${isSupernova ? 'opacity-100' : 'opacity-0'}`}
        style={{
          background: 'radial-gradient(circle at center, rgba(254, 240, 138, 0.22) 0%, rgba(249, 115, 22, 0.08) 42%, transparent 80%)',
          zIndex: 5,
        }}
      />

      {/* Occasional Sky Constellations (hidden during dark star-birth and black hole sessions) */}
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="fixed inset-0 w-full h-full pointer-events-none z-0"
        aria-hidden="true"
        style={{
          opacity: isBlueSkyActive ? 1 : 0,
          transition: blackHoleSessionActive ? 'none' : 'opacity 2.2s ease-in',
        }}
      >
        {SKY_CONSTELLATIONS.map((c) => {
          const isVisible = activeConstellations.includes(c.name);
          return (
            <g
              key={c.name}
              style={{
                opacity: isVisible ? 0.92 : 0,
                transition: 'opacity 2.2s ease-in-out',
              }}
            >
              {c.edges.map(([a, b], idx) => {
                const p1 = c.points[a];
                const p2 = c.points[b];
                return (
                  <line
                    key={`${c.name}-e-${idx}`}
                    x1={p1[0]}
                    y1={p1[1]}
                    x2={p2[0]}
                    y2={p2[1]}
                    stroke="rgba(165, 180, 252, 0.38)"
                    strokeWidth="0.12"
                    strokeLinecap="round"
                  />
                );
              })}
              {c.points.map(([px, py], idx) => {
                const isAnchor = idx === c.accentIndex;
                return (
                  <g key={`${c.name}-p-${idx}`}>
                    <circle
                      cx={px}
                      cy={py}
                      r={isAnchor ? 0.58 : 0.38}
                      fill="rgba(196, 181, 253, 0.28)"
                    />
                    <circle
                      cx={px}
                      cy={py}
                      r={isAnchor ? 0.25 : 0.18}
                      fill={isAnchor ? '#e0e7ff' : '#ffffff'}
                    />
                  </g>
                );
              })}
            </g>
          );
        })}
      </svg>

      {/* Star field wrapper hides instantaneously when black hole session begins and regrows stars slowly one-by-one */}
      <div
        className="fixed inset-0 pointer-events-none z-0"
        style={{
          opacity: blackHoleSessionActive ? 0 : 1,
          visibility: blackHoleSessionActive ? 'hidden' : 'visible',
          transition: blackHoleSessionActive ? 'none' : 'opacity 0.6s ease-out',
        }}
      >
        {stars.map((star) => {
          const parallaxTransform =
            isWarping || lite
              ? 'translate3d(0, 0, 0)'
              : `translate3d(${(mousePos.x - window.innerWidth / 2) * star.depth * 0.08}px, ${(mousePos.y - window.innerHeight / 2) * star.depth * 0.08}px, 0)`;
          return (
            <div
              key={star.id}
              className="absolute pointer-events-none"
              style={{
                left: `${star.left}%`,
                top: `${star.top}%`,
                opacity: isStarsRevealing ? 1 : 0,
                transform: isStarsRevealing ? `${parallaxTransform} scale(1)` : 'translate3d(0, 0, 0) scale(0.12)',
                transition: isStarsRevealing
                  ? `opacity ${star.appearDuration}s ease-out ${star.appearDelay}s, transform ${star.appearDuration}s cubic-bezier(0.22, 1, 0.36, 1) ${star.appearDelay}s`
                  : 'none',
              }}
            >
              <div
                className={`star ${isWarping ? 'star-warp' : ''}`}
                style={{
                  width: star.size,
                  height: star.size,
                  opacity: star.brightness,
                  background: star.color,
                  ['--duration' as string]: `${star.duration}s`,
                  animationName: isWarping ? 'warp-animation' : isBlueSkyActive ? 'twinkle' : 'none',
                  animationDelay: `${star.delay}s`,
                }}
              />
            </div>
          );
        })}
        {nearbyStars.length > 1 && nearbyStars.map((s1, i) => {
          const s2 = nearbyStars[i + 1];
          if (!s2) return null;
          const dx = s2.x - s1.x;
          const dy = s2.y - s1.y;
          const angle = Math.atan2(dy, dx) * (180 / Math.PI);
          return (
            <div
              key={`line-${i}`}
              className="constellation-line"
              style={{
                left: s1.x,
                top: s1.y,
                width: Math.sqrt(dx * dx + dy * dy),
                transform: `rotate(${angle}deg)`,
                opacity: (1 - Math.sqrt(s1.distSq) / 150) * 0.4,
              }}
            />
          );
        })}
      </div>
      {typeof document !== 'undefined' &&
        blackHoleSessionActive &&
        createPortal(
          <>
            <canvas
              ref={blackHoleWebglCanvasRef}
              className="fixed inset-0 w-full h-full pointer-events-none z-[94]"
              aria-hidden="true"
            />
            <canvas
              ref={blackHoleCanvasRef}
              className="fixed inset-0 w-full h-full pointer-events-none z-[95]"
              aria-hidden="true"
            />
          </>,
          document.body
        )}
      <style>{`
        @keyframes shake {
          0% { transform: translate(1px, 1px) rotate(0deg); }
          10% { transform: translate(-1px, -2px) rotate(-1deg); }
          20% { transform: translate(-3px, 0px) rotate(1deg); }
          30% { transform: translate(3px, 2px) rotate(0deg); }
          40% { transform: translate(1px, -1px) rotate(1deg); }
          50% { transform: translate(-1px, 2px) rotate(-1deg); }
          60% { transform: translate(-3px, 1px) rotate(0deg); }
          70% { transform: translate(3px, 1px) rotate(-1deg); }
          80% { transform: translate(-1px, -1px) rotate(1deg); }
          90% { transform: translate(1px, 2px) rotate(0deg); }
          100% { transform: translate(1px, -2px) rotate(-1deg); }
        }
        @keyframes super-shake {
          0% { transform: translate(0,0) rotate(0deg); }
          25% { transform: translate(-10px, -10px) rotate(-5deg); }
          50% { transform: translate(10px, 10px) rotate(5deg); }
          75% { transform: translate(-10px, 10px) rotate(-5deg); }
          100% { transform: translate(0,0) rotate(0deg); }
        }
        .shake { animation: shake 0.5s; }
        .super-shake { animation: super-shake 0.2s infinite; }
        .white-flash { animation: flash 0.2s ease-out; }
        @keyframes flash { 0% { opacity: 1; } 100% { opacity: 0; } }
        .gravitational-lensing { filter: blur(2px) contrast(1.2); }
        .warp-effect { transform: scale(0.95) skew(2deg, 2deg); }
      `}</style>
    </div>
  );
};

// --- NuclearFallout ---
export type NukeStage =
  | 'idle'
  | 'countdown'
  | 'missile'
  | 'flash'
  | 'tnt-rain'
  | 'explosion'
  | 'emp-blackout'
  | 'aftermath';

export const MINECRAFT_NEW_STARS_URL =
  'https://static.wikia.nocookie.net/minecraft_gamepedia/images/9/94/NewStars.png/revision/latest/scale-to-width-down/1920?cb=20210422231105';

export const WEMMBU_PALETTE = {
  skin: '#8a00d4',
  skinLight: '#a626ee',
  skinDark: '#6900a6',
  skinSide: '#7800ba',
  face: '#1e0a2e',
  crownGold: '#facc15',
  crownMid: '#eab308',
  crownDark: '#ca8a04',
  crownSpike: '#2b0b3f',
  crownGem: '#e838ff',
} as const;

export const CHAOS_CONSTRUCT_AUDIO_URL = '/asset/CHAOS%20CONSTRUCT%20-%20AZALI.mp3';
export const CHAOS_CONSTRUCT_START_SEC = 6;

export const CUTSCENE_TIMING = {
  audioFadeInMs: 4000,
  countdownMs: 9000,
  targetLockSec: 7.0,
  pass1DelaySec: 3.15,
  pass1FlySec: 0.85,
  missileMs: 4000,
  flashMs: 420,
  pass2DelaySec: 1.0,
  pass2FlySec: 0.65,
  apexSpawnSec: 3.4,
  apexBurstSec: 4.9,
  tntFallSec: 1.45,
  tntGroundWaitSec: 2.28,
  tntDropSec: 3.73,
  tntRainTotalMs: 8630,
  whiteFlashHoldSec: 0.35,
  whiteFlashFadeSec: 0.45,
  explosionMs: 5600,
  blackoutMs: 1350,
  fadeInMs: 650,
} as const;

interface NuclearFalloutProps {
  stage: NukeStage;
  onComplete?: () => void;
  onSkip?: () => void;
  skipLabel?: string;
  center?: { x: number; y: number };
  audioCtxRef?: React.RefObject<AudioContext | null>;
}

interface Cam3D {
  x: number;
  y: number;
  z: number;
  yaw: number;
  p: number;
}

interface Pt2D {
  x: number;
  y: number;
  sc: number;
  d: number;
}

interface BoxColors {
  top: string;
  front: string;
  back?: string;
  side: string;
  light?: string;
  bot?: string;
}

interface PilotState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pit: number;
  rol: number;
  trig: boolean;
  swg: number;
  fold: number;
  acc: number;
}

interface WingTrailNode {
  l: { x: number; y: number; z: number };
  r: { x: number; y: number; z: number };
  life: number;
  max: number;
}

interface FuelPlumeNode {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  sz: number;
  life: number;
  max: number;
}

interface TntBlock {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  drag: number;
  grav: number;
  h: number;
  ring: number;
  minY: number;
  delay: number;
}

interface NukeCube {
  role: 'fb' | 'st' | 'sg' | 'cp' | 'rg';
  del: number;
  gd: number;
  life: number;
  sx: number;
  sy: number;
  sz: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  th: number;
  h: number;
  exp: number;
  ih: number;
  heat: number;
  cool: number;
  a: number;
  on: boolean;
}

interface ShockWave3D {
  x: number;
  z: number;
  r: number;
  spd: number;
  a: number;
  w: number;
}

interface PixelStarNode {
  x: number;
  y: number;
  sz: number;
  alpha: number;
  phase: number;
  tint: string;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lPt = (a: Pt2D, b: Pt2D, t: number) => ({
  x: lerp(a.x, b.x, t),
  y: lerp(a.y, b.y, t),
  sc: lerp(a.sc, b.sc, t),
  d: lerp(a.d, b.d, t),
});
const easeBack = (t: number) => {
  const x = Math.max(0, Math.min(1, t));
  const c = 1.70158;
  return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2);
};

// Exact 6-stop volumetric thermal palette from user's Trinity nuke code
export function thermPal(heat: number, a = 1): { top: string; front: string; side: string; bot: string } {
  const st: Array<[number, [number, number, number]]> = [
    [0.0, [215, 222, 232]],
    [0.16, [92, 98, 110]],
    [0.35, [185, 58, 14]],
    [0.55, [249, 115, 22]],
    [0.78, [254, 224, 70]],
    [1.0, [255, 253, 235]],
  ];
  let b: [number, number, number] = st[0][1];
  for (let i = 0; i < st.length - 1; i++) {
    if (heat >= st[i][0] && heat <= st[i + 1][0]) {
      const k = (heat - st[i][0]) / (st[i + 1][0] - st[i][0]);
      b = [
        Math.round(lerp(st[i][1][0], st[i + 1][1][0], k)),
        Math.round(lerp(st[i][1][1], st[i + 1][1][1], k)),
        Math.round(lerp(st[i][1][2], st[i + 1][1][2], k)),
      ];
      break;
    }
  }
  const hot = heat > 0.4;
  const f = (m: number) => {
    const r = Math.min(255, Math.round(b[0] * m));
    const g = Math.min(255, Math.round(b[1] * m));
    const bl = Math.min(255, Math.round(b[2] * m));
    return `rgba(${r},${g},${bl},${a.toFixed(3)})`;
  };
  return {
    top: f(hot ? 1.08 : 1.14),
    front: f(1),
    side: f(hot ? 0.84 : 0.78),
    bot: f(hot ? 1.12 : 0.65),
  };
}

export function buildConcentricTntRingRain(cx = 0, cy = 300, cz = 0): TntBlock[] {
  const list: TntBlock[] = [];
  // Concentric expanding radial rings — evenly distributed & wider spread (378 blocks across 9 rings)
  const ringCount = 9;
  for (let r = 0; r < ringCount; r++) {
    const spd = (24 + r * 32) / 0.24;
    const cnt = Math.floor(14 + r * 7);
    const minY = 64 + r * 12;
    for (let k = 0; k < cnt; k++) {
      const a = (k / cnt) * Math.PI * 2 + r * 0.37;
      list.push({
        x: cx,
        y: cy + r * 10,
        z: cz,
        vx: Math.cos(a) * spd,
        vy: -25 - r * 3,
        vz: Math.sin(a) * spd,
        drag: 3.45,
        grav: 205,
        h: 7.4,
        ring: r,
        minY,
        delay: r * 0.022,
      });
    }
  }
  return list;
}

export function buildThermalMushroomCubes(cx = 0, cz = 0): NukeCube[] {
  const cubes: NukeCube[] = [];
  const addC = (o: Omit<NukeCube, 'x' | 'y' | 'z' | 'h' | 'heat' | 'a' | 'on'>) =>
    cubes.push({ ...o, x: cx, y: o.sy, z: cz, h: 0, heat: o.ih, a: 1, on: false });

  // Fireball core (fb)
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const el = Math.random() * 0.85;
    const r = 6 + Math.random() * 14;
    addC({
      role: 'fb',
      del: 0,
      gd: 0.35,
      life: 2.6,
      sx: cx + Math.cos(a) * r * 0.3,
      sy: 2,
      sz: cz + Math.sin(a) * r * 0.3,
      vx: Math.cos(a) * Math.cos(el) * (35 + Math.random() * 25),
      vy: 18 + Math.sin(el) * 45,
      vz: Math.sin(a) * Math.cos(el) * (35 + Math.random() * 25),
      th: 14 + Math.random() * 6,
      exp: 4.5,
      ih: 1,
      cool: 0.34,
    });
  }
  // Tapered rising stem (st)
  for (let h = 0; h < 22; h++) {
    const del = 0.06 + (h / 22) * 0.72;
    const yb = 8 + h * 10.5;
    const lr = 9 + Math.sin((h / 22) * Math.PI) * 5;
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + h * 0.55;
      const out = (k & 1) === 1 && h > 4;
      addC({
        role: 'st',
        del,
        gd: 0.42,
        life: 6.2 - del * 0.5,
        sx: cx + Math.cos(a) * lr * 0.4,
        sy: yb - 12,
        sz: cz + Math.sin(a) * lr * 0.4,
        vx: Math.cos(a) * 9,
        vy: 34 + (h / 22) * 18,
        vz: Math.sin(a) * 9,
        th: 10.5 + (h / 22) * 3.5,
        exp: 1.8,
        ih: out ? 0.42 : 0.86,
        cool: 0.14,
      });
    }
  }
  // Base surge ring (sg)
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    const del = 0.1 + Math.random() * 0.15;
    addC({
      role: 'sg',
      del,
      gd: 0.5,
      life: 5.5,
      sx: cx + Math.cos(a) * 14,
      sy: 5,
      sz: cz + Math.sin(a) * 14,
      vx: Math.cos(a) * (58 + Math.random() * 28),
      vy: 7 + Math.random() * 10,
      vz: Math.sin(a) * (58 + Math.random() * 28),
      th: 11 + Math.random() * 4,
      exp: 3.2,
      ih: i % 3 === 0 ? 0.62 : 0.22,
      cool: 0.15,
    });
  }
  // Rolling mushroom cap (cp)
  for (let r = 0; r < 6; r++) {
    const rr = r / 5;
    const el = (1 - rr * 1.25) * Math.PI * 0.46;
    const cnt = Math.floor(10 + Math.sin(rr * Math.PI * 0.85) * 18);
    const del = 0.52 + rr * 0.48;
    for (let k = 0; k < cnt; k++) {
      const a = (k / cnt) * Math.PI * 2 + r * 0.35;
      const spd = (32 + Math.cos(el) * 58) * (0.88 + Math.random() * 0.24);
      const hot = rr > 0.45 && (k & 1) === 0;
      addC({
        role: 'cp',
        del,
        gd: 0.65,
        life: 6.6 - del * 0.4,
        sx: cx + Math.cos(a) * 10,
        sy: 185 + Math.sin(el) * 20,
        sz: cz + Math.sin(a) * 10,
        vx: Math.cos(a) * spd,
        vy: 24 + Math.sin(el) * 34,
        vz: Math.sin(a) * spd,
        th: 14.5 + Math.random() * 5.5,
        exp: 3.6,
        ih: hot ? 0.92 : rr < 0.3 ? 0.72 : 0.35,
        cool: 0.13,
      });
    }
  }
  // Wilson condensation ring (rg)
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    addC({
      role: 'rg',
      del: 0.68,
      gd: 0.45,
      life: 3.4,
      sx: cx + Math.cos(a) * 38,
      sy: 142,
      sz: cz + Math.sin(a) * 38,
      vx: Math.cos(a) * 36,
      vy: 14,
      vz: Math.sin(a) * 36,
      th: 6.2,
      exp: 1.6,
      ih: 0.04,
      cool: 0.02,
    });
  }
  return cubes;
}

function makePixelStars(count = 220): PixelStarNode[] {
  const tints = ['#ffffff', '#e0f2fe', '#fef9c3', '#c7d2fe', '#e9d5ff'];
  const stars: PixelStarNode[] = [];
  for (let i = 0; i < count; i++) {
    // Deterministic pseudo-random distribution for consistent crisp Minecraft sky
    const s1 = Math.sin(i * 127.1 + 311.7) * 43758.5453;
    const s2 = Math.sin(i * 269.5 + 183.3) * 43758.5453;
    const s3 = Math.sin(i * 419.2 + 73.1) * 43758.5453;
    const rx = s1 - Math.floor(s1);
    const ry = s2 - Math.floor(s2);
    const rz = s3 - Math.floor(s3);
    stars.push({
      x: rx,
      y: ry,
      sz: rz > 0.88 ? 4 : rz > 0.62 ? 3 : 2,
      alpha: 0.45 + rz * 0.55,
      phase: rz * Math.PI * 2,
      tint: tints[i % tints.length],
    });
  }
  return stars;
}

function quad3D(
  ctx: CanvasRenderingContext2D,
  p1: Pt2D,
  p2: Pt2D,
  p3: Pt2D,
  p4: Pt2D,
  fill: string,
  strk?: string | null
) {
  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.lineTo(p3.x, p3.y);
  ctx.lineTo(p4.x, p4.y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (strk) {
    ctx.strokeStyle = strk;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

function proj3D(wx: number, wy: number, wz: number, cam: Cam3D, W: number, H: number): Pt2D | null {
  const dx = wx - cam.x;
  const dy = wy - cam.y;
  const dz = wz - cam.z;
  const cY = Math.cos(cam.yaw);
  const sY = Math.sin(cam.yaw);
  const rx = dx * cY - dz * sY;
  const rz = dx * sY + dz * cY;
  const cP = Math.cos(cam.p);
  const sP = Math.sin(cam.p);
  const ry = dy * cP - rz * sP;
  const cz = dy * sP + rz * cP;
  if (cz <= 6) return null;
  const sc = (H * 0.85) / cz;
  return { x: W * 0.5 + rx * sc, y: H * 0.54 - ry * sc, sc, d: cz };
}

function oBox3D(
  ctx: CanvasRenderingContext2D,
  cam: Cam3D,
  W: number,
  H: number,
  cx: number,
  cy: number,
  cz: number,
  hx: number,
  hy: number,
  hz: number,
  yaw: number,
  pit: number,
  rol: number,
  col: BoxColors,
  strk?: string | null
) {
  const cyw = Math.cos(yaw);
  const syw = Math.sin(yaw);
  const cp = Math.cos(pit);
  const sp = Math.sin(pit);
  const cr = Math.cos(rol);
  const sr = Math.sin(rol);
  const xf = (lx: number, ly: number, lz: number) => {
    const x1 = lx * cr - ly * sr;
    const y1 = lx * sr + ly * cr;
    const y2 = y1 * cp - lz * sp;
    const z2 = y1 * sp + lz * cp;
    return proj3D(cx + x1 * cyw + z2 * syw, cy + y2, cz - x1 * syw + z2 * cyw, cam, W, H);
  };
  const v = [
    xf(-hx, -hy, -hz),
    xf(hx, -hy, -hz),
    xf(hx, hy, -hz),
    xf(-hx, hy, -hz),
    xf(-hx, -hy, hz),
    xf(hx, -hy, hz),
    xf(hx, hy, hz),
    xf(-hx, hy, hz),
  ];
  if (v.some((p) => !p)) return;
  const pts = v as Pt2D[];
  const faces = [
    { i: [3, 2, 6, 7], c: col.top },
    { i: [0, 1, 5, 4], c: col.bot || col.side },
    { i: [3, 2, 1, 0], c: col.front },
    { i: [6, 7, 4, 5], c: col.back || col.side },
    { i: [7, 3, 0, 4], c: col.side },
    { i: [2, 6, 5, 1], c: col.light || col.front },
  ];
  faces
    .map((f) => ({ ...f, d: f.i.reduce((s, k) => s + pts[k].d, 0) }))
    .sort((a, b) => b.d - a.d)
    .forEach((f) => quad3D(ctx, pts[f.i[0]], pts[f.i[1]], pts[f.i[2]], pts[f.i[3]], f.c, strk));
}

function cVerts3D(wx: number, wy: number, wz: number, h: number, cam: Cam3D, W: number, H: number): Pt2D[] | null {
  const v = [
    proj3D(wx - h, wy - h, wz - h, cam, W, H),
    proj3D(wx + h, wy - h, wz - h, cam, W, H),
    proj3D(wx + h, wy + h, wz - h, cam, W, H),
    proj3D(wx - h, wy + h, wz - h, cam, W, H),
    proj3D(wx - h, wy - h, wz + h, cam, W, H),
    proj3D(wx + h, wy - h, wz + h, cam, W, H),
    proj3D(wx + h, wy + h, wz + h, cam, W, H),
    proj3D(wx - h, wy + h, wz + h, cam, W, H),
  ];
  return v.some((p) => !p) ? null : (v as Pt2D[]);
}

function drawCube3D(
  ctx: CanvasRenderingContext2D,
  cam: Cam3D,
  W: number,
  H: number,
  wx: number,
  wy: number,
  wz: number,
  h: number,
  col: BoxColors,
  strk = 'rgba(0,0,0,0.16)'
) {
  if (h <= 0.2) return;
  const v = cVerts3D(wx, wy, wz, h, cam, W, H);
  if (!v) return;
  if (cam.y < wy - h) quad3D(ctx, v[0], v[1], v[5], v[4], col.bot || col.side, strk);
  if (cam.y > wy + h) quad3D(ctx, v[3], v[2], v[6], v[7], col.top, strk);
  if (cam.z < wz - h) quad3D(ctx, v[3], v[2], v[1], v[0], col.front, strk);
  if (cam.z > wz + h) quad3D(ctx, v[6], v[7], v[4], v[5], col.side, strk);
  if (cam.x < wx - h) quad3D(ctx, v[7], v[3], v[0], v[4], col.side, strk);
  if (cam.x > wx + h) quad3D(ctx, v[2], v[6], v[5], v[1], col.front, strk);
}

function drawTntSide(
  ctx: CanvasRenderingContext2D,
  tl: Pt2D,
  tr: Pt2D,
  br: Pt2D,
  bl: Pt2D,
  sh: number,
  fl: boolean
) {
  const red = fl ? '#ffffff' : `rgb(${(212 * sh) | 0},${(42 * sh) | 0},${(32 * sh) | 0})`;
  quad3D(ctx, tl, tr, br, bl, red, fl ? '#d4d4d8' : 'rgba(70,10,8,0.45)');
  const b1 = lPt(tl, bl, 0.32);
  const b2 = lPt(tr, br, 0.32);
  const b3 = lPt(tr, br, 0.68);
  const b4 = lPt(tl, bl, 0.68);
  const wht = fl ? '#f4f4f5' : `rgb(${(244 * sh) | 0},${(244 * sh) | 0},${(245 * sh) | 0})`;
  quad3D(ctx, b1, b2, b3, b4, wht, null);
  const w = Math.hypot(tr.x - tl.x, tr.y - tl.y);
  if (!fl && w >= 12) {
    ctx.save();
    ctx.translate((b1.x + b2.x + b3.x + b4.x) * 0.25, (b1.y + b2.y + b3.y + b4.y) * 0.25);
    ctx.rotate(Math.atan2(tr.y - tl.y, tr.x - tl.x));
    ctx.scale(1, Math.max(0.35, Math.hypot(bl.x - tl.x, bl.y - tl.y) / Math.max(1, w)));
    ctx.fillStyle = '#111111';
    ctx.font = `900 ${Math.max(7, Math.round(w * 0.34))}px monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TNT', 0, 0.5);
    ctx.restore();
  }
}

function drawTNT3D(
  ctx: CanvasRenderingContext2D,
  cam: Cam3D,
  W: number,
  H: number,
  wx: number,
  wy: number,
  wz: number,
  h: number,
  fl: boolean
) {
  const v = cVerts3D(wx, wy, wz, h, cam, W, H);
  if (!v) return;
  const st = fl ? '#d4d4d8' : '#4a0a07';
  if (cam.y < wy - h) {
    quad3D(ctx, v[0], v[1], v[5], v[4], fl ? '#f4f4f5' : '#991b1b', st);
    // Crisp dark Minecraft TNT bottom grid slats
    if (!fl) {
      const m1 = lPt(v[0], v[1], 0.5);
      const m2 = lPt(v[4], v[5], 0.5);
      const s1 = lPt(v[0], v[4], 0.5);
      const s2 = lPt(v[1], v[5], 0.5);
      ctx.strokeStyle = 'rgba(55,8,6,0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(m1.x, m1.y);
      ctx.lineTo(m2.x, m2.y);
      ctx.moveTo(s1.x, s1.y);
      ctx.lineTo(s2.x, s2.y);
      ctx.stroke();
    }
  }
  if (cam.y > wy + h) {
    quad3D(ctx, v[3], v[2], v[6], v[7], fl ? '#ffffff' : '#d93229', fl ? '#d4d4d8' : '#6e120e');
    if (!fl) {
      const m = lPt(v[3], v[6], 0.5);
      ctx.fillStyle = '#18181b';
      ctx.fillRect(m.x - 2, m.y - 2, 4, 4);
    }
  }
  if (cam.z < wz - h) drawTntSide(ctx, v[3], v[2], v[1], v[0], 1.0, fl);
  if (cam.z > wz + h) drawTntSide(ctx, v[6], v[7], v[4], v[5], 0.85, fl);
  if (cam.x < wx - h) drawTntSide(ctx, v[7], v[3], v[0], v[4], 0.82, fl);
  if (cam.x > wx + h) drawTntSide(ctx, v[2], v[6], v[5], v[1], 0.88, fl);
}

function getTrailPoints(p: PilotState, s = 1.65) {
  const { x, y, z, yaw, pit, fold } = p;
  const cyw = Math.cos(yaw);
  const syw = Math.sin(yaw);
  const cp = Math.cos(pit);
  const sp = Math.sin(pit);
  const att = (lx: number, ly: number, lz: number) => {
    const y2 = ly * cp - lz * sp;
    const z2 = ly * sp + lz * cp;
    return { x: x + lx * cyw + z2 * syw, y: y + y2, z: z - lx * syw + z2 * cyw };
  };
  const tipX = lerp(7.8, 4.2, fold);
  const tipY = lerp(-6.6, -8.4, fold);
  return {
    l: att(-tipX * s, tipY * s, -1.25 * s),
    r: att(tipX * s, tipY * s, -1.25 * s),
    fuel: att(0, -6.5 * s, -1.3 * s),
  };
}

// Exact 5x5 Minecraft firework spark pattern from attached image_6a799a8e.png
export const FIREWORK_PARTICLE_URL = '/assets/aistudio/image_6a799a8e.png';

const FIREWORK_PATTERN_5X5: readonly string[] = [
  '.#.#.',
  '#.#.#',
  '.#.#.',
  '#.#.#',
  '.#.#.',
];

interface FireworkSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  tint: string;
}

function createFireworkParticleCanvas(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 5;
  c.height = 5;
  const g = c.getContext('2d');
  if (!g) return null;
  for (let y = 0; y < 5; y++) {
    for (let x = 0; x < 5; x++) {
      if (FIREWORK_PATTERN_5X5[y][x] === '#') {
        g.fillStyle = (x + y) % 2 === 0 ? '#e5e7eb' : '#cbd5e1';
        g.fillRect(x, y, 1, 1);
      }
    }
  }
  return c;
}

function drawFireworkSpark(
  ctx: CanvasRenderingContext2D,
  sp: FireworkSpark,
  img: HTMLImageElement | null,
  fallbackCanvas: HTMLCanvasElement | null
) {
  const ratio = Math.max(0, sp.life / sp.maxLife);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.globalAlpha = ratio * 0.92;
  const sz = Math.max(6, Math.round(sp.size * (0.65 + (1 - ratio) * 0.55)));
  const dx = Math.round(sp.x - sz * 0.5);
  const dy = Math.round(sp.y - sz * 0.5);
  if (img && img.complete && img.naturalWidth > 0) {
    ctx.drawImage(img, dx, dy, sz, sz);
  } else if (fallbackCanvas) {
    ctx.drawImage(fallbackCanvas, dx, dy, sz, sz);
  } else {
    const cell = sz / 5;
    ctx.fillStyle = sp.tint;
    for (let y = 0; y < 5; y++) {
      for (let x = 0; x < 5; x++) {
        if (FIREWORK_PATTERN_5X5[y][x] === '#') {
          ctx.fillRect(dx + x * cell, dy + y * cell, Math.ceil(cell), Math.ceil(cell));
        }
      }
    }
  }
  ctx.restore();
}

// Crisp pixel-art Minecraft Wemmbu wearing sleek protruding Elytra wings, glowing golden 3-spike crown, holding firework rocket
function drawWemmbuElytra(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  angleRad: number,
  pxScale: number,
  isShadow: boolean,
  armSwing: number,
  nowSec: number
) {
  ctx.save();
  ctx.translate(Math.round(sx), Math.round(sy));
  ctx.rotate(angleRad);
  ctx.imageSmoothingEnabled = false;

  const u = pxScale; // 1 Minecraft pixel unit
  const r = (x: number, y: number, w: number, h: number, fill: string) => {
    ctx.fillStyle = fill;
    ctx.fillRect(Math.round(x * u), Math.round(y * u), Math.round(w * u), Math.round(h * u));
  };

  // Palettes matching attached image_c2409e23.png (and dark silhouette for Act 1)
  const skinMain = isShadow ? '#0f1016' : WEMMBU_PALETTE.skin;
  const skinShade = isShadow ? '#07080c' : WEMMBU_PALETTE.skinDark;
  const skinHi = isShadow ? '#252834' : WEMMBU_PALETTE.skinLight;
  const wingOuter = isShadow ? '#1f232e' : '#475569';
  const wingMid = isShadow ? '#2d3240' : '#64748b';
  const wingHi = isShadow ? '#474e61' : '#94a3b8';
  const wingEdge = isShadow ? '#0b0d12' : '#1e293b';

  // 1. Sleek protruding Minecraft Elytra wings on top/back (drawn first behind torso so 2 crisp wings stick out cleanly!)
  [-1, 1].forEach((side) => {
    const ox = side;
    // Outer silhouette edge tapering backward like real Elytra
    r(ox < 0 ? -13 : 4, -3, 9, 4, wingEdge);
    r(ox < 0 ? -14 : 4, 0, 10, 5, wingEdge);
    r(ox < 0 ? -13 : 4, 4, 9, 5, wingEdge);
    r(ox < 0 ? -11 : 4, 8, 7, 4, wingEdge);
    // Inner slate/charcoal wing feathers
    r(ox < 0 ? -12 : 4, -2, 8, 4, wingHi);
    r(ox < 0 ? -13 : 4, 1, 9, 4, wingMid);
    r(ox < 0 ? -12 : 4, 5, 8, 4, wingOuter);
    r(ox < 0 ? -10 : 4, 8, 6, 3, wingOuter);
    // Inner notch accent stripe matching Minecraft Elytra ribs
    r(ox < 0 ? -8 : 6, 0, 2, 7, wingHi);
    r(ox < 0 ? -11 : 9, 2, 2, 5, wingEdge);
  });

  // 2. Two legs straight behind torso (with crisp center gap/seam)
  r(-4, 7, 3.8, 10, skinMain);
  r(-4, 14, 3.8, 3, skinShade);
  r(0.2, 7, 3.8, 10, skinMain);
  r(0.2, 14, 3.8, 3, skinShade);

  // 3. Torso (Minecraft 8x10)
  r(-4, -2, 8, 9, skinMain);
  r(-4, -2, 1.4, 9, skinHi);
  r(2.6, -2, 1.4, 9, skinShade);

  // 4. Left arm neatly alongside torso
  r(-7.5, -2, 3.5, 9, skinMain);
  r(-7.5, -2, 1.1, 9, skinHi);

  // 5. Right arm holding Minecraft Firework Rocket (swings cleanly at center drop!)
  ctx.save();
  ctx.translate(Math.round(5.7 * u), Math.round(-1 * u));
  ctx.rotate(-armSwing * 0.65);
  r(-1.7, -1, 3.4, 9, skinMain);
  r(0.6, -1, 1.1, 9, skinShade);
  // Firework Rocket held in right hand (red/white striped body + dark tip + tiny glowing spark)
  r(-0.2, -5.5, 2.2, 5.5, '#f8fafc');
  r(-0.2, -4.5, 2.2, 1.2, '#dc2626');
  r(-0.2, -2.3, 2.2, 1.2, '#dc2626');
  r(0.1, -6.7, 1.6, 1.2, '#b91c1c');
  r(0.5, -7.4, 0.8, 0.9, '#fef08a');
  ctx.restore();

  // 6. Crisp Minecraft Square Head (10x10) matching attached image_c2409e23.png
  r(-5, -12, 10, 10, skinMain);
  r(-5, -12, 10, 1.3, skinHi);
  r(3.8, -12, 1.2, 10, skinShade);

  // Wemmbu face (wide dark square eyes + chunky U smile mouth) — crisp & iconic!
  if (!isShadow) {
    // Left & right wide-set square eyes
    r(-4.0, -7.5, 1.4, 1.5, WEMMBU_PALETTE.face);
    r(2.6, -7.5, 1.4, 1.5, WEMMBU_PALETTE.face);
    // U-shaped pixel smile right between eyes
    r(-2.0, -6.3, 1.0, 2.3, WEMMBU_PALETTE.face);
    r(1.0, -6.3, 1.0, 2.3, WEMMBU_PALETTE.face);
    r(-2.0, -4.8, 4.0, 1.1, WEMMBU_PALETTE.face);
  }

  // 7. Bright glowing GOLDEN Wemmbu Crown (exact 3 spikes + magenta center gem from image_c2409e23.png!)
  const pulse = 0.82 + 0.18 * Math.sin(nowSec * 10);
  // Soft stepped pixelated golden glow aura around crown
  ctx.fillStyle = `rgba(250, 204, 21, ${(0.22 * pulse).toFixed(3)})`;
  ctx.fillRect(Math.round(-7.5 * u), Math.round(-16.2 * u), Math.round(15 * u), Math.round(8.2 * u));
  ctx.fillStyle = `rgba(254, 240, 138, ${(0.34 * pulse).toFixed(3)})`;
  ctx.fillRect(Math.round(-6.2 * u), Math.round(-14.9 * u), Math.round(12.4 * u), Math.round(5.6 * u));

  // Crown base golden band across forehead
  r(-5.3, -12.2, 10.6, 2.2, WEMMBU_PALETTE.crownGold);
  r(-5.3, -10.8, 10.6, 0.8, WEMMBU_PALETTE.crownDark);
  // Three crisp raised golden spikes (left, center, right — matches image_c2409e23.png)
  r(-5.3, -14.2, 2.0, 2.2, WEMMBU_PALETTE.crownGold);
  r(-1.3, -14.7, 2.6, 2.7, '#fef08a');
  r(3.3, -14.2, 2.0, 2.2, WEMMBU_PALETTE.crownGold);
  // Bright magenta center jewel right in middle of crown band
  r(-1.3, -12.2, 2.6, 2.0, WEMMBU_PALETTE.crownGem);
  r(-0.7, -11.9, 1.4, 0.9, '#f5d0fe');

  ctx.restore();
}

// Locked camera orientations matching attached image_c13a1949.png (Act 1 side flyby R->L) & image_bfd86778.png (Act 3 underside flyby B->T)
export const WEMMBU_CAMERA_PRESETS = {
  side: {
    label: 'image_c13a1949',
    yaw: 1.48,
    pitch: -0.05,
    distance: 270,
    flyBlend: 1.0,
    wearHelmet: true,
    startNdcX: 1.24,
    endNdcX: -1.24,
    ndcY: 0.42,
  },
  bottom: {
    label: 'image_bfd86778',
    eye: [0, 16 - 245, 24] as readonly [number, number, number],
    target: [0, 16, 0] as readonly [number, number, number],
    up: [0, 0, 1] as readonly [number, number, number],
    flyBlend: 1.0,
    wearHelmet: true,
    ndcX: 0.0,
    startNdcY: -1.28,
    endNdcY: 1.52,
  },
} as const;

interface WemmbuMeshData {
  posBuf: WebGLBuffer | null;
  normBuf: WebGLBuffer | null;
  colBuf: WebGLBuffer | null;
  glintBuf: WebGLBuffer | null;
  count: number;
}

interface WemmbuParticle3D {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  size: number;
}

interface WemmbuContrailPt {
  x: number;
  y: number;
  z: number;
  age: number;
  maxAge: number;
}

// Transparent WebGL 3D Wemmbu Elytra renderer (exact port of user's pasted model: Netherite armor + glint, Totem, Fishing Rod, long Elytra, wingtip contrails, 5x5 left-hand firework sparks — NO buttons, NO grey background, LOCKED pose & camera)
const WemmbuElytraWebGLCanvas: React.FC<{
  mode: 'side' | 'bottom';
  durationSec: number;
  delaySec?: number;
}> = ({ mode, durationSec, delaySec = 0 }) => {
  const glCanvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = glCanvasRef.current;
    if (!canvas) return;
    let gl: WebGLRenderingContext | null = null;
    try {
      gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: true });
    } catch {
      gl = null;
    }
    if (!gl) return;
    const ctxGl = gl;
    canvas.style.visibility = 'hidden';
    canvas.style.opacity = '0';

    let isContextLost = false;
    const onContextLost = (e: Event) => {
      e.preventDefault();
      isContextLost = true;
      canvas.style.visibility = 'hidden';
      canvas.style.opacity = '0';
    };
    const onContextRestored = () => {
      isContextLost = false;
    };
    canvas.addEventListener('webglcontextlost', onContextLost, false);
    canvas.addEventListener('webglcontextrestored', onContextRestored, false);

    const vsSource = `
      attribute vec3 aPosition;
      attribute vec3 aNormal;
      attribute vec3 aColor;
      attribute float aGlint;
      uniform mat4 uMVP;
      uniform mat4 uModel;
      varying vec3 vNormal;
      varying vec3 vColor;
      varying vec3 vLocalPos;
      varying float vGlint;
      void main() {
        gl_Position = uMVP * vec4(aPosition, 1.0);
        vNormal = mat3(uModel) * aNormal;
        vColor = aColor;
        vLocalPos = aPosition;
        vGlint = aGlint;
      }
    `;

    const fsSource = `
      precision mediump float;
      varying vec3 vNormal;
      varying vec3 vColor;
      varying vec3 vLocalPos;
      varying float vGlint;
      uniform float uTime;
      void main() {
        vec3 n = normalize(vNormal);
        vec3 lightDir1 = normalize(vec3(0.55, 0.85, 0.65));
        vec3 lightDir2 = normalize(vec3(-0.6, -0.3, -0.5));
        float diff1 = max(dot(n, lightDir1), 0.0) * 0.42;
        float diff2 = max(dot(n, lightDir2), 0.0) * 0.16;
        float ambient = 0.62;
        vec3 baseColor = vColor * (ambient + diff1 + diff2);
        if (vGlint > 0.5) {
          float diag1 = (vLocalPos.x * 0.35 + vLocalPos.y * 0.42 + vLocalPos.z * 0.35) + uTime * 1.45;
          float diag2 = (vLocalPos.x * -0.25 + vLocalPos.y * 0.30 - vLocalPos.z * 0.25) + uTime * 0.95;
          float wave1 = pow(max(0.0, sin(diag1)), 6.0);
          float wave2 = pow(max(0.0, sin(diag2)), 5.0);
          float shimmer = clamp(wave1 * 0.65 + wave2 * 0.35, 0.0, 1.0);
          vec3 enchantPurple = vec3(0.76, 0.32, 1.0);
          baseColor = mix(baseColor, baseColor + enchantPurple * 0.65, 0.35 + shimmer * 0.65);
        }
        gl_FragColor = vec4(baseColor, 1.0);
      }
    `;

    const pVsSource = `
      attribute vec3 aWorldPos;
      attribute vec2 aCorner;
      attribute vec2 aUV;
      attribute float aSize;
      attribute float aAlpha;
      uniform mat4 uVP;
      uniform vec3 uCamRight;
      uniform vec3 uCamUp;
      varying vec2 vUV;
      varying float vAlpha;
      void main() {
        vec3 pos = aWorldPos + (uCamRight * aCorner.x + uCamUp * aCorner.y) * aSize;
        gl_Position = uVP * vec4(pos, 1.0);
        vUV = aUV;
        vAlpha = aAlpha;
      }
    `;

    const pFsSource = `
      precision mediump float;
      uniform sampler2D uTex;
      varying vec2 vUV;
      varying float vAlpha;
      void main() {
        vec4 texColor = texture2D(uTex, vUV);
        if (texColor.a < 0.05) discard;
        gl_FragColor = vec4(texColor.rgb, texColor.a * vAlpha);
      }
    `;

    const rVsSource = `
      attribute vec3 aPosition;
      attribute float aAlpha;
      uniform mat4 uVP;
      varying float vAlpha;
      void main() {
        gl_Position = uVP * vec4(aPosition, 1.0);
        vAlpha = aAlpha;
      }
    `;

    const rFsSource = `
      precision mediump float;
      varying float vAlpha;
      void main() {
        gl_FragColor = vec4(0.98, 0.99, 1.0, vAlpha);
      }
    `;

    const compileShader = (type: number, src: string) => {
      const s = ctxGl.createShader(type);
      if (!s) return null;
      ctxGl.shaderSource(s, src);
      ctxGl.compileShader(s);
      return s;
    };

    const makeProgram = (vs: string, fs: string) => {
      const prog = ctxGl.createProgram();
      const sV = compileShader(ctxGl.VERTEX_SHADER, vs);
      const sF = compileShader(ctxGl.FRAGMENT_SHADER, fs);
      if (!prog || !sV || !sF) return null;
      ctxGl.attachShader(prog, sV);
      ctxGl.attachShader(prog, sF);
      ctxGl.linkProgram(prog);
      return prog;
    };

    const program = makeProgram(vsSource, fsSource);
    const pProgram = makeProgram(pVsSource, pFsSource);
    const rProgram = makeProgram(rVsSource, rFsSource);
    if (!program || !pProgram || !rProgram) return;

    const grid = [
      [0, 1, 0, 1, 0],
      [1, 2, 1, 2, 1],
      [0, 1, 2, 1, 0],
      [1, 2, 1, 2, 1],
      [0, 1, 0, 1, 0],
    ];
    const texData = new Uint8Array(5 * 5 * 4);
    for (let y = 0; y < 5; y++) {
      for (let x = 0; x < 5; x++) {
        const i = (y * 5 + x) * 4;
        const v = grid[y][x];
        if (v === 0) {
          texData[i] = 0;
          texData[i + 1] = 0;
          texData[i + 2] = 0;
          texData[i + 3] = 0;
        } else if (v === 1) {
          texData[i] = 175;
          texData[i + 1] = 175;
          texData[i + 2] = 185;
          texData[i + 3] = 240;
        } else {
          texData[i] = 255;
          texData[i + 1] = 255;
          texData[i + 2] = 255;
          texData[i + 3] = 255;
        }
      }
    }
    const fireworkTex = ctxGl.createTexture();
    ctxGl.bindTexture(ctxGl.TEXTURE_2D, fireworkTex);
    ctxGl.texImage2D(ctxGl.TEXTURE_2D, 0, ctxGl.RGBA, 5, 5, 0, ctxGl.RGBA, ctxGl.UNSIGNED_BYTE, texData);
    ctxGl.texParameteri(ctxGl.TEXTURE_2D, ctxGl.TEXTURE_MIN_FILTER, ctxGl.NEAREST);
    ctxGl.texParameteri(ctxGl.TEXTURE_2D, ctxGl.TEXTURE_MAG_FILTER, ctxGl.NEAREST);
    ctxGl.texParameteri(ctxGl.TEXTURE_2D, ctxGl.TEXTURE_WRAP_S, ctxGl.CLAMP_TO_EDGE);
    ctxGl.texParameteri(ctxGl.TEXTURE_2D, ctxGl.TEXTURE_WRAP_T, ctxGl.CLAMP_TO_EDGE);

    const mat4Identity = () =>
      new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    const mat4Perspective = (fov: number, aspect: number, near: number, far: number) => {
      const f = 1.0 / Math.tan(fov / 2);
      const nf = 1 / (near - far);
      return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
    };
    const mat4Multiply = (a: Float32Array, b: Float32Array) => {
      const out = new Float32Array(16);
      for (let i = 0; i < 4; i++) {
        for (let j = 0; j < 4; j++) {
          out[j * 4 + i] =
            a[i] * b[j * 4] + a[4 + i] * b[j * 4 + 1] + a[8 + i] * b[j * 4 + 2] + a[12 + i] * b[j * 4 + 3];
        }
      }
      return out;
    };
    const mat4TransformPoint = (m: Float32Array, x: number, y: number, z: number): [number, number, number] => [
      m[0] * x + m[4] * y + m[8] * z + m[12],
      m[1] * x + m[5] * y + m[9] * z + m[13],
      m[2] * x + m[6] * y + m[10] * z + m[14],
    ];
    const mat4Translate = (x: number, y: number, z: number) => {
      const m = mat4Identity();
      m[12] = x;
      m[13] = y;
      m[14] = z;
      return m;
    };
    const mat4RotateX = (rad: number) => {
      const c = Math.cos(rad);
      const s = Math.sin(rad);
      return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]);
    };
    const mat4RotateY = (rad: number) => {
      const c = Math.cos(rad);
      const s = Math.sin(rad);
      return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]);
    };
    const mat4RotateZ = (rad: number) => {
      const c = Math.cos(rad);
      const s = Math.sin(rad);
      return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    };
    const mat4LookAt = (eye: readonly number[], target: readonly number[], up: readonly number[]) => {
      let zx = eye[0] - target[0];
      let zy = eye[1] - target[1];
      let zz = eye[2] - target[2];
      let len = Math.hypot(zx, zy, zz) || 1;
      zx /= len;
      zy /= len;
      zz /= len;
      let xx = up[1] * zz - up[2] * zy;
      let xy = up[2] * zx - up[0] * zz;
      let xz = up[0] * zy - up[1] * zx;
      len = Math.hypot(xx, xy, xz) || 1;
      xx /= len;
      xy /= len;
      xz /= len;
      const yx = zy * xz - zz * xy;
      const yy = zz * xx - zx * xz;
      const yz = zx * xy - zy * xx;
      return new Float32Array([
        xx, yx, zx, 0,
        xy, yy, zy, 0,
        xz, yz, zz, 0,
        -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
        -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
        -(zx * eye[0] + zy * eye[1] + zz * eye[2]),
        1,
      ]);
    };

    const hexToRgb = (hex: number): [number, number, number] => [
      ((hex >> 16) & 255) / 255,
      ((hex >> 8) & 255) / 255,
      (hex & 255) / 255,
    ];

    const C_PURPLE = hexToRgb(0x7c14d4);
    const C_DARK = hexToRgb(0x630eb0);
    const C_EYE = hexToRgb(0x16121a);
    const C_GOLD = hexToRgb(0xd1b92a);
    const C_GEM = hexToRgb(0xd9389c);
    const NTR_PAL: Record<string, [number, number, number]> = {
      '1': hexToRgb(0x282328),
      '2': hexToRgb(0x3a333a),
      '3': hexToRgb(0x4c434c),
      '4': hexToRgb(0x635863),
      '5': hexToRgb(0x786c78),
    };
    const TOTEM_PAL: Record<string, [number, number, number]> = {
      '1': hexToRgb(0x8c4614),
      '2': hexToRgb(0xc47b27),
      '3': hexToRgb(0xe3bd3b),
      '4': hexToRgb(0xf7e87c),
      '5': hexToRgb(0x1ec955),
      '6': hexToRgb(0xe8fff0),
    };
    const C_ROD_DARK = hexToRgb(0x4a3319);
    const C_ROD_LIGHT = hexToRgb(0x876232);
    const C_REEL_TAN = hexToRgb(0xd6c39c);
    const C_LINE_GRAY = hexToRgb(0x6b675e);
    const C_HOOK_WHITE = hexToRgb(0xfff4d4);

    const meshesToDispose: WemmbuMeshData[] = [];
    const createMeshBuilder = () => {
      const positions: number[] = [];
      const normals: number[] = [];
      const colors: number[] = [];
      const glints: number[] = [];
      const addBox = (
        cx: number,
        cy: number,
        cz: number,
        sx: number,
        sy: number,
        sz: number,
        col: [number, number, number],
        hasGlint = 0
      ) => {
        const hx = sx / 2;
        const hy = sy / 2;
        const hz = sz / 2;
        const faces = [
          { n: [0, 0, 1], v: [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]] },
          { n: [0, 0, -1], v: [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz]] },
          { n: [1, 0, 0], v: [[hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz]] },
          { n: [-1, 0, 0], v: [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz]] },
          { n: [0, 1, 0], v: [[-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz], [-hx, hy, -hz]] },
          { n: [0, -1, 0], v: [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz]] },
        ];
        const idx = [0, 1, 2, 0, 2, 3];
        for (const f of faces) {
          for (const i of idx) {
            positions.push(cx + f.v[i][0], cy + f.v[i][1], cz + f.v[i][2]);
            normals.push(f.n[0], f.n[1], f.n[2]);
            colors.push(col[0], col[1], col[2]);
            glints.push(hasGlint);
          }
        }
      };
      const build = (): WemmbuMeshData => {
        const posBuf = ctxGl.createBuffer();
        ctxGl.bindBuffer(ctxGl.ARRAY_BUFFER, posBuf);
        ctxGl.bufferData(ctxGl.ARRAY_BUFFER, new Float32Array(positions), ctxGl.STATIC_DRAW);
        const normBuf = ctxGl.createBuffer();
        ctxGl.bindBuffer(ctxGl.ARRAY_BUFFER, normBuf);
        ctxGl.bufferData(ctxGl.ARRAY_BUFFER, new Float32Array(normals), ctxGl.STATIC_DRAW);
        const colBuf = ctxGl.createBuffer();
        ctxGl.bindBuffer(ctxGl.ARRAY_BUFFER, colBuf);
        ctxGl.bufferData(ctxGl.ARRAY_BUFFER, new Float32Array(colors), ctxGl.STATIC_DRAW);
        const glintBuf = ctxGl.createBuffer();
        ctxGl.bindBuffer(ctxGl.ARRAY_BUFFER, glintBuf);
        ctxGl.bufferData(ctxGl.ARRAY_BUFFER, new Float32Array(glints), ctxGl.STATIC_DRAW);
        const m = { posBuf, normBuf, colBuf, glintBuf, count: positions.length / 3 };
        meshesToDispose.push(m);
        return m;
      };
      return { addBox, build };
    };

    // Body + Netherite belt
    const bodyBuilder = createMeshBuilder();
    bodyBuilder.addBox(0, 0, 0, 8, 12, 4, C_PURPLE, 0);
    bodyBuilder.addBox(0, -4.5, 0, 8.4, 3.0, 4.4, NTR_PAL['3'], 1);
    bodyBuilder.addBox(0, -3.2, 0, 8.5, 0.6, 4.5, NTR_PAL['1'], 1);
    bodyBuilder.addBox(0, -4.4, 2.25, 1.8, 1.3, 0.18, NTR_PAL['4'], 1);
    const bodyMesh = bodyBuilder.build();

    // Head + Wemmbu face
    const headBaseBuilder = createMeshBuilder();
    headBaseBuilder.addBox(0, 4, 0, 8, 8, 8, C_PURPLE, 0);
    const addFacePixel = (px: number, py: number, col: [number, number, number]) => {
      headBaseBuilder.addBox(px - 3.5, 4 + (3.5 - py), 4.02, 1.01, 1.01, 0.06, col, 0);
    };
    addFacePixel(0, 2, C_DARK);
    addFacePixel(1, 3, C_DARK);
    addFacePixel(0, 4, C_EYE);
    addFacePixel(7, 4, C_EYE);
    addFacePixel(3, 5, C_EYE);
    addFacePixel(3, 6, C_EYE);
    addFacePixel(4, 6, C_EYE);
    addFacePixel(5, 5, C_EYE);
    addFacePixel(5, 6, C_EYE);
    const headBaseMesh = headBaseBuilder.build();

    // Netherite Helmet (worn in both locked screenshots)
    const helmetBuilder = createMeshBuilder();
    const helmT = 0.28;
    const helmZ = 4.14;
    const helmX = 4.14;
    const mcHelmetFront = ['12344321', '23455432', '12034021', '12000021', '00000000', '12000021', '11000011', '00000000'];
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const ch = mcHelmetFront[r][c];
        if (ch !== '0') helmetBuilder.addBox(c - 3.5, 4 + (3.5 - r), helmZ, 1.04, 1.04, helmT, NTR_PAL[ch], 1);
      }
    }
    const mcHelmetSide = ['12344321', '23455432', '12344321', '12332211', '12321000', '12210000', '11100000', '00000000'];
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const ch = mcHelmetSide[r][c];
        if (ch === '0') continue;
        const pz = 3.5 - c;
        const py = 4 + (3.5 - r);
        helmetBuilder.addBox(-helmX, py, pz, helmT, 1.04, 1.04, NTR_PAL[ch], 1);
        helmetBuilder.addBox(helmX, py, pz, helmT, 1.04, 1.04, NTR_PAL[ch], 1);
      }
    }
    const mcHelmetBack = ['12344321', '23455432', '12344321', '12233221', '01122110', '00000000', '00000000', '00000000'];
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const ch = mcHelmetBack[r][c];
        if (ch !== '0') helmetBuilder.addBox(c - 3.5, 4 + (3.5 - r), -helmZ, 1.04, 1.04, helmT, NTR_PAL[ch], 1);
      }
    }
    for (let z = 0; z < 8; z++) {
      for (let x = 0; x < 8; x++) {
        const edge = x === 0 || x === 7 || z === 0 || z === 7;
        const mid = x === 3 || x === 4 || z === 3 || z === 4;
        const col = edge ? NTR_PAL['2'] : mid ? NTR_PAL['4'] : NTR_PAL['3'];
        helmetBuilder.addBox(x - 3.5, 8.14, z - 3.5, 1.04, helmT, 1.04, col, 1);
      }
    }
    const helmetMesh = helmetBuilder.build();

    // Crown mesh (kept available matching user's code; hidden while wearing helmet)
    const crownBuilder = createMeshBuilder();
    const addCrownVoxel = (vx: number, vy: number, vz: number, col: [number, number, number]) => {
      crownBuilder.addBox(vx - 3.5, 4 + (vy - 3.5), vz - 3.5, 1.04, 1.04, 1.04, col, 0);
    };
    for (let x = 0; x < 8; x++) addCrownVoxel(x, 6, 8, C_GOLD);
    addCrownVoxel(0, 7, 8, C_GOLD);
    addCrownVoxel(2, 7, 8, C_GOLD);
    addCrownVoxel(3, 7, 8, C_GEM);
    addCrownVoxel(4, 7, 8, C_GEM);
    addCrownVoxel(5, 7, 8, C_GOLD);
    addCrownVoxel(7, 7, 8, C_GOLD);
    [-1, 8].forEach((sideX) => {
      for (let z = 2; z <= 7; z++) addCrownVoxel(sideX, 6, z, C_GOLD);
      addCrownVoxel(sideX, 7, 7, C_GOLD);
      addCrownVoxel(sideX, 7, 4, C_GOLD);
      addCrownVoxel(sideX, 5, 2, C_GOLD);
      addCrownVoxel(sideX, 5, 1, C_GOLD);
      addCrownVoxel(sideX, 4, 1, C_GOLD);
    });
    const crownMesh = crownBuilder.build();

    // Arm
    const armBuilder = createMeshBuilder();
    armBuilder.addBox(0, -5, 0, 4, 12, 4, C_PURPLE, 0);
    const armMesh = armBuilder.build();

    // Totem of Undying (left hand)
    const totemBuilder = createMeshBuilder();
    const tPx = 0.48;
    const totemGrid = [
      '0000111110000',
      '0001344431000',
      '0001334331000',
      '0001563651000',
      '0001554551000',
      '0001234321000',
      '1111233321111',
      '1232234322321',
      '0112233322110',
      '0001233321000',
      '0000123210000',
      '0000122210000',
      '0000011100000',
    ];
    for (let r = 0; r < totemGrid.length; r++) {
      for (let c = 0; c < 13; c++) {
        const ch = totemGrid[r][c];
        if (ch !== '0') totemBuilder.addBox((c - 6) * tPx, (11.5 - r) * tPx, 0, tPx * 1.03, tPx * 1.03, 0.65, TOTEM_PAL[ch], 1);
      }
    }
    const totemMesh = totemBuilder.build();

    // Fishing Rod (right hand)
    const rodBuilder = createMeshBuilder();
    const rPx = 0.72;
    const rodShaft: Array<[number, number, [number, number, number]]> = [
      [0, 0, C_ROD_DARK], [1, 1, C_ROD_DARK], [2, 2, C_ROD_LIGHT], [3, 3, C_ROD_DARK],
      [4, 4, C_ROD_LIGHT], [5, 5, C_ROD_DARK], [6, 6, C_ROD_LIGHT], [7, 7, C_ROD_DARK],
      [8, 8, C_ROD_LIGHT], [9, 9, C_ROD_DARK], [10, 10, C_ROD_LIGHT], [11, 11, C_ROD_DARK],
    ];
    rodShaft.forEach(([sz, sy, col]) => {
      rodBuilder.addBox(0, sy * rPx, sz * rPx, rPx * 1.05, rPx * 1.05, rPx * 1.05, col, 1);
    });
    rodBuilder.addBox(0, 1.4 * rPx, 3.2 * rPx, rPx * 1.6, rPx * 2.1, rPx * 2.1, C_REEL_TAN, 1);
    rodBuilder.addBox(0, 1.4 * rPx, 3.2 * rPx, rPx * 2.1, rPx * 0.8, rPx * 0.8, C_ROD_DARK, 1);
    for (let dy = 1; dy <= 6; dy++) {
      rodBuilder.addBox(0, (11 - dy) * rPx, 11 * rPx, rPx * 0.45, rPx * 1.05, rPx * 0.45, C_LINE_GRAY, 0);
    }
    rodBuilder.addBox(0, 4 * rPx, 10.2 * rPx, rPx * 0.45, rPx * 1.05, rPx * 0.45, C_LINE_GRAY, 0);
    rodBuilder.addBox(0, 3 * rPx, 9.4 * rPx, rPx * 0.45, rPx * 1.05, rPx * 0.45, C_LINE_GRAY, 0);
    rodBuilder.addBox(0, 2 * rPx, 9.0 * rPx, rPx * 0.75, rPx * 0.85, rPx * 0.75, C_HOOK_WHITE, 1);
    rodBuilder.addBox(0, 1.3 * rPx, 8.3 * rPx, rPx * 0.75, rPx * 0.75, rPx * 0.75, C_HOOK_WHITE, 1);
    rodBuilder.addBox(0, 2.0 * rPx, 7.6 * rPx, rPx * 0.75, rPx * 0.85, rPx * 0.75, C_HOOK_WHITE, 1);
    const rodMesh = rodBuilder.build();

    // Leg + Netherite leggings & boots
    const legBuilder = createMeshBuilder();
    legBuilder.addBox(0, -5, 0, 4, 12, 4, C_PURPLE, 0);
    legBuilder.addBox(0, -2.8, 0, 4.4, 7.6, 4.4, NTR_PAL['3'], 1);
    legBuilder.addBox(0, -3.5, 2.25, 2.2, 2.0, 0.18, NTR_PAL['4'], 1);
    legBuilder.addBox(0, -6.4, 0, 4.5, 0.6, 4.5, NTR_PAL['1'], 1);
    legBuilder.addBox(0, -9.1, 0, 4.65, 4.0, 4.65, NTR_PAL['2'], 1);
    legBuilder.addBox(0, -7.4, 0, 4.75, 0.8, 4.75, NTR_PAL['4'], 1);
    legBuilder.addBox(0, -10.4, 0.35, 4.7, 1.4, 5.1, NTR_PAL['3'], 1);
    const legMesh = legBuilder.build();

    // Long Minecraft Elytra wings
    const longWingPattern = [
      '1111111000', '1111111100', '1111111110', '1111111110', '1111111111',
      '1111111111', '1111111111', '1111111111', '1111111111', '1111111111',
      '1111111111', '1111111111', '1111111111', '1111111111', '1111111111',
      '0111111111', '0011111111', '0011111111', '0001111110', '0001111100', '0000111000',
    ];
    const isBorderPixel = (r: number, c: number) => {
      if (r === 0 || r === longWingPattern.length - 1 || c === 0 || c === 9) return true;
      for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const nr = r + dr;
        const nc = c + dc;
        if (nr < 0 || nr >= longWingPattern.length || nc < 0 || nc >= 10 || longWingPattern[nr][nc] === '0') return true;
      }
      return false;
    };
    const getElytraColor = (r: number, c: number): [number, number, number] => {
      if (isBorderPixel(r, c)) return hexToRgb(0x3e4b54);
      const t = r / (longWingPattern.length - 1);
      const centerLight = (1 - Math.abs(c - 4.5) / 5) * 0.14;
      const noise = (((r * 7 + c * 13) % 5) - 2) * 0.015;
      const k = Math.max(0, Math.min(1, t * 0.78 + centerLight + noise));
      return [(0x4b + k * (0x98 - 0x4b)) / 255, (0x5a + k * (0xaa - 0x5a)) / 255, (0x64 + k * (0xb6 - 0x64)) / 255];
    };
    const createWingMesh = (side: number) => {
      const builder = createMeshBuilder();
      const pxSize = 0.92;
      const thickness = 2.0;
      for (let r = 0; r < longWingPattern.length; r++) {
        for (let c = 0; c < 10; c++) {
          if (longWingPattern[r][c] === '0') continue;
          builder.addBox(side * (c - 1.0) * pxSize, -(r + 0.9) * pxSize, -thickness * 0.45, pxSize * 1.03, pxSize * 1.03, thickness, getElytraColor(r, c), 1);
        }
      }
      return builder.build();
    };
    const rightWingMesh = createWingMesh(-1);
    const leftWingMesh = createWingMesh(1);

    const aPosLoc = ctxGl.getAttribLocation(program, 'aPosition');
    const aNormLoc = ctxGl.getAttribLocation(program, 'aNormal');
    const aColLoc = ctxGl.getAttribLocation(program, 'aColor');
    const aGlintLoc = ctxGl.getAttribLocation(program, 'aGlint');
    const uMVPLoc = ctxGl.getUniformLocation(program, 'uMVP');
    const uModelLoc = ctxGl.getUniformLocation(program, 'uModel');
    const uTimeLoc = ctxGl.getUniformLocation(program, 'uTime');

    const pBuffers = {
      worldPos: ctxGl.createBuffer(),
      corner: ctxGl.createBuffer(),
      uv: ctxGl.createBuffer(),
      size: ctxGl.createBuffer(),
      alpha: ctxGl.createBuffer(),
    };
    const pLocs = {
      aWorldPos: ctxGl.getAttribLocation(pProgram, 'aWorldPos'),
      aCorner: ctxGl.getAttribLocation(pProgram, 'aCorner'),
      aUV: ctxGl.getAttribLocation(pProgram, 'aUV'),
      aSize: ctxGl.getAttribLocation(pProgram, 'aSize'),
      aAlpha: ctxGl.getAttribLocation(pProgram, 'aAlpha'),
      uVP: ctxGl.getUniformLocation(pProgram, 'uVP'),
      uCamRight: ctxGl.getUniformLocation(pProgram, 'uCamRight'),
      uCamUp: ctxGl.getUniformLocation(pProgram, 'uCamUp'),
      uTex: ctxGl.getUniformLocation(pProgram, 'uTex'),
    };
    const ribbonPosBuf = ctxGl.createBuffer();
    const ribbonAlphaBuf = ctxGl.createBuffer();
    const rLocs = {
      aPosition: ctxGl.getAttribLocation(rProgram, 'aPosition'),
      aAlpha: ctxGl.getAttribLocation(rProgram, 'aAlpha'),
      uVP: ctxGl.getUniformLocation(rProgram, 'uVP'),
    };

    const drawMesh = (mesh: WemmbuMeshData, modelMat: Float32Array, vpMat: Float32Array) => {
      ctxGl.bindBuffer(ctxGl.ARRAY_BUFFER, mesh.posBuf);
      ctxGl.enableVertexAttribArray(aPosLoc);
      ctxGl.vertexAttribPointer(aPosLoc, 3, ctxGl.FLOAT, false, 0, 0);
      ctxGl.bindBuffer(ctxGl.ARRAY_BUFFER, mesh.normBuf);
      ctxGl.enableVertexAttribArray(aNormLoc);
      ctxGl.vertexAttribPointer(aNormLoc, 3, ctxGl.FLOAT, false, 0, 0);
      ctxGl.bindBuffer(ctxGl.ARRAY_BUFFER, mesh.colBuf);
      ctxGl.enableVertexAttribArray(aColLoc);
      ctxGl.vertexAttribPointer(aColLoc, 3, ctxGl.FLOAT, false, 0, 0);
      ctxGl.bindBuffer(ctxGl.ARRAY_BUFFER, mesh.glintBuf);
      ctxGl.enableVertexAttribArray(aGlintLoc);
      ctxGl.vertexAttribPointer(aGlintLoc, 1, ctxGl.FLOAT, false, 0, 0);
      ctxGl.uniformMatrix4fv(uMVPLoc, false, mat4Multiply(vpMat, modelMat));
      ctxGl.uniformMatrix4fv(uModelLoc, false, modelMat);
      ctxGl.drawArrays(ctxGl.TRIANGLES, 0, mesh.count);
    };

    const particles: WemmbuParticle3D[] = [];
    const rightContrail: WemmbuContrailPt[] = [];
    const leftContrail: WemmbuContrailPt[] = [];
    let spawnAcc = 0;
    const startMs = performance.now();
    let lastMs = startMs;
    let rafId = 0;

    const sidePreset = WEMMBU_CAMERA_PRESETS.side;
    const bottomPreset = WEMMBU_CAMERA_PRESETS.bottom;
    const flyBlend = 1.0;
    const wearHelmet = true;

    const drawContrailRibbon = (list: WemmbuContrailPt[], vpMat: Float32Array, viewMat: Float32Array) => {
      if (list.length < 2) return;
      // Side profile flies along Z (same as camRight), so extrude along camUp for crisp horizontal ribbon; bottom view extrudes along camRight
      const axis =
        mode === 'side' ? [viewMat[1], viewMat[5], viewMat[9]] : [viewMat[0], viewMat[4], viewMat[8]];
      const vertCount = list.length * 2;
      const posData = new Float32Array(vertCount * 3);
      const alphaData = new Float32Array(vertCount);
      for (let i = 0; i < list.length; i++) {
        const pt = list[i];
        const t = pt.age / pt.maxAge;
        const hw = 0.42 * (1.0 - t * 0.72);
        const alpha = Math.max(0, (1.0 - t) * 0.9);
        const base = i * 6;
        posData[base] = pt.x - axis[0] * hw;
        posData[base + 1] = pt.y - axis[1] * hw;
        posData[base + 2] = pt.z - axis[2] * hw;
        posData[base + 3] = pt.x + axis[0] * hw;
        posData[base + 4] = pt.y + axis[1] * hw;
        posData[base + 5] = pt.z + axis[2] * hw;
        alphaData[i * 2] = alpha;
        alphaData[i * 2 + 1] = alpha;
      }
      ctxGl.useProgram(rProgram);
      ctxGl.enable(ctxGl.BLEND);
      ctxGl.blendFunc(ctxGl.SRC_ALPHA, ctxGl.ONE_MINUS_SRC_ALPHA);
      ctxGl.depthMask(false);
      ctxGl.uniformMatrix4fv(rLocs.uVP, false, vpMat);
      ctxGl.bindBuffer(ctxGl.ARRAY_BUFFER, ribbonPosBuf);
      ctxGl.bufferData(ctxGl.ARRAY_BUFFER, posData, ctxGl.DYNAMIC_DRAW);
      ctxGl.enableVertexAttribArray(rLocs.aPosition);
      ctxGl.vertexAttribPointer(rLocs.aPosition, 3, ctxGl.FLOAT, false, 0, 0);
      ctxGl.bindBuffer(ctxGl.ARRAY_BUFFER, ribbonAlphaBuf);
      ctxGl.bufferData(ctxGl.ARRAY_BUFFER, alphaData, ctxGl.DYNAMIC_DRAW);
      ctxGl.enableVertexAttribArray(rLocs.aAlpha);
      ctxGl.vertexAttribPointer(rLocs.aAlpha, 1, ctxGl.FLOAT, false, 0, 0);
      ctxGl.drawArrays(ctxGl.TRIANGLE_STRIP, 0, vertCount);
      ctxGl.depthMask(true);
      ctxGl.disable(ctxGl.BLEND);
    };

    const drawParticles = (dt: number, vpMat: Float32Array, viewMat: Float32Array) => {
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.age += dt;
        if (p.age >= p.maxAge) {
          particles.splice(i, 1);
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.vy -= 1.1 * dt;
      }
      if (particles.length === 0) return;
      const count = particles.length;
      const worldPosArr = new Float32Array(count * 6 * 3);
      const cornerArr = new Float32Array(count * 6 * 2);
      const uvArr = new Float32Array(count * 6 * 2);
      const sizeArr = new Float32Array(count * 6);
      const alphaArr = new Float32Array(count * 6);
      const qc = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]];
      const quv = [[0, 1], [1, 1], [1, 0], [0, 1], [1, 0], [0, 0]];
      for (let i = 0; i < count; i++) {
        const p = particles[i];
        const lr = p.age / p.maxAge;
        const curSize = p.size * (1.0 - lr * 0.45);
        const curAlpha = Math.max(0, 1.0 - Math.pow(lr, 1.55));
        for (let v = 0; v < 6; v++) {
          const idx = i * 6 + v;
          worldPosArr[idx * 3] = p.x;
          worldPosArr[idx * 3 + 1] = p.y;
          worldPosArr[idx * 3 + 2] = p.z;
          cornerArr[idx * 2] = qc[v][0];
          cornerArr[idx * 2 + 1] = qc[v][1];
          uvArr[idx * 2] = quv[v][0];
          uvArr[idx * 2 + 1] = quv[v][1];
          sizeArr[idx] = curSize;
          alphaArr[idx] = curAlpha;
        }
      }
      ctxGl.useProgram(pProgram);
      ctxGl.enable(ctxGl.BLEND);
      ctxGl.blendFunc(ctxGl.SRC_ALPHA, ctxGl.ONE_MINUS_SRC_ALPHA);
      ctxGl.depthMask(false);
      ctxGl.uniformMatrix4fv(pLocs.uVP, false, vpMat);
      ctxGl.uniform3fv(pLocs.uCamRight, [viewMat[0], viewMat[4], viewMat[8]]);
      ctxGl.uniform3fv(pLocs.uCamUp, [viewMat[1], viewMat[5], viewMat[9]]);
      ctxGl.activeTexture(ctxGl.TEXTURE0);
      ctxGl.bindTexture(ctxGl.TEXTURE_2D, fireworkTex);
      ctxGl.uniform1i(pLocs.uTex, 0);
      ctxGl.bindBuffer(ctxGl.ARRAY_BUFFER, pBuffers.worldPos);
      ctxGl.bufferData(ctxGl.ARRAY_BUFFER, worldPosArr, ctxGl.DYNAMIC_DRAW);
      ctxGl.enableVertexAttribArray(pLocs.aWorldPos);
      ctxGl.vertexAttribPointer(pLocs.aWorldPos, 3, ctxGl.FLOAT, false, 0, 0);
      ctxGl.bindBuffer(ctxGl.ARRAY_BUFFER, pBuffers.corner);
      ctxGl.bufferData(ctxGl.ARRAY_BUFFER, cornerArr, ctxGl.DYNAMIC_DRAW);
      ctxGl.enableVertexAttribArray(pLocs.aCorner);
      ctxGl.vertexAttribPointer(pLocs.aCorner, 2, ctxGl.FLOAT, false, 0, 0);
      ctxGl.bindBuffer(ctxGl.ARRAY_BUFFER, pBuffers.uv);
      ctxGl.bufferData(ctxGl.ARRAY_BUFFER, uvArr, ctxGl.DYNAMIC_DRAW);
      ctxGl.enableVertexAttribArray(pLocs.aUV);
      ctxGl.vertexAttribPointer(pLocs.aUV, 2, ctxGl.FLOAT, false, 0, 0);
      ctxGl.bindBuffer(ctxGl.ARRAY_BUFFER, pBuffers.size);
      ctxGl.bufferData(ctxGl.ARRAY_BUFFER, sizeArr, ctxGl.DYNAMIC_DRAW);
      ctxGl.enableVertexAttribArray(pLocs.aSize);
      ctxGl.vertexAttribPointer(pLocs.aSize, 1, ctxGl.FLOAT, false, 0, 0);
      ctxGl.bindBuffer(ctxGl.ARRAY_BUFFER, pBuffers.alpha);
      ctxGl.bufferData(ctxGl.ARRAY_BUFFER, alphaArr, ctxGl.DYNAMIC_DRAW);
      ctxGl.enableVertexAttribArray(pLocs.aAlpha);
      ctxGl.vertexAttribPointer(pLocs.aAlpha, 1, ctxGl.FLOAT, false, 0, 0);
      ctxGl.drawArrays(ctxGl.TRIANGLES, 0, count * 6);
      ctxGl.depthMask(true);
      ctxGl.disable(ctxGl.BLEND);
    };

    const renderFrame = (nowMs: number) => {
      const dt = Math.min(0.05, Math.max(0.008, (nowMs - lastMs) * 0.001));
      lastMs = nowMs;
      const elapsed = (nowMs - startMs) * 0.001;
      const tSec = nowMs * 0.001;

      if (isContextLost) {
        rafId = requestAnimationFrame(renderFrame);
        return;
      }

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
      const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }

      ctxGl.viewport(0, 0, w, h);
      // 100% transparent background — NO grey backdrop, NO buttons
      ctxGl.clearColor(0, 0, 0, 0);
      ctxGl.enable(ctxGl.DEPTH_TEST);
      ctxGl.clear(ctxGl.COLOR_BUFFER_BIT | ctxGl.DEPTH_BUFFER_BIT);

      const flyElapsed = elapsed - delaySec;
      if (flyElapsed < 0) {
        canvas.style.visibility = 'hidden';
        canvas.style.opacity = '0';
        rafId = requestAnimationFrame(renderFrame);
        return;
      }
      canvas.style.visibility = 'visible';
      canvas.style.opacity = '1';

      const prog = Math.min(1.2, flyElapsed / Math.max(0.1, durationSec));
      const proj = mat4Perspective((45 * Math.PI) / 180, w / h, 0.1, 800);

      // Locked camera orientation + dead-straight NDC slide (zero perspective twist)
      let view: Float32Array;
      if (mode === 'side') {
        const d = sidePreset.distance;
        const target = [0, 16, 0];
        const eye = [
          d * Math.cos(sidePreset.pitch) * Math.sin(sidePreset.yaw),
          16 + d * Math.sin(sidePreset.pitch),
          d * Math.cos(sidePreset.pitch) * Math.cos(sidePreset.yaw),
        ];
        view = mat4LookAt(eye, target, [0, 1, 0]);
        const shiftX = lerp(sidePreset.startNdcX, sidePreset.endNdcX, Math.min(1, prog));
        proj[8] = -shiftX;
        proj[9] = -sidePreset.ndcY;
      } else {
        view = mat4LookAt(bottomPreset.eye, bottomPreset.target, bottomPreset.up);
        const shiftY = lerp(bottomPreset.startNdcY, bottomPreset.endNdcY, Math.min(1, prog));
        proj[8] = -bottomPreset.ndcX;
        proj[9] = -shiftY;
      }

      const vp = mat4Multiply(proj, view);
      ctxGl.useProgram(program);
      ctxGl.uniform1f(uTimeLoc, tSec);

      // Exact flying Elytra pose (locked flyBlend = 1.0)
      const hoverY = Math.sin(tSec * 2.6) * 0.55;
      let rootMat = mat4Translate(0, 17 + hoverY, 0);
      rootMat = mat4Multiply(rootMat, mat4RotateX(1.42));

      drawMesh(bodyMesh, mat4Multiply(rootMat, mat4Translate(0, 1, 0)), vp);

      let headMat = mat4Multiply(rootMat, mat4Translate(0, 7, 0));
      headMat = mat4Multiply(headMat, mat4RotateX(-1.12));
      drawMesh(headBaseMesh, headMat, vp);
      drawMesh(wearHelmet ? helmetMesh : crownMesh, headMat, vp);

      // Right arm + Fishing Rod
      let rightArmMat = mat4Multiply(rootMat, mat4Translate(-6, 6, 0));
      rightArmMat = mat4Multiply(rightArmMat, mat4RotateZ(-0.08 * flyBlend));
      rightArmMat = mat4Multiply(rightArmMat, mat4RotateX(-0.35));
      drawMesh(armMesh, rightArmMat, vp);
      let rodMat = mat4Multiply(rightArmMat, mat4Translate(0, -9.6, 1.8));
      rodMat = mat4Multiply(rodMat, mat4RotateX(0.85));
      drawMesh(rodMesh, rodMat, vp);

      // Left arm + Totem of Undying
      let leftArmMat = mat4Multiply(rootMat, mat4Translate(6, 6, 0));
      leftArmMat = mat4Multiply(leftArmMat, mat4RotateZ(0.08 * flyBlend));
      leftArmMat = mat4Multiply(leftArmMat, mat4RotateX(-0.3));
      drawMesh(armMesh, leftArmMat, vp);
      let totemMat = mat4Multiply(leftArmMat, mat4Translate(0, -9.6, 2.0));
      totemMat = mat4Multiply(totemMat, mat4RotateX(1.48));
      totemMat = mat4Multiply(totemMat, mat4RotateY(0.12));
      drawMesh(totemMesh, totemMat, vp);

      // Legs + Netherite pants & boots
      drawMesh(legMesh, mat4Multiply(mat4Multiply(rootMat, mat4Translate(-2, -5, 0)), mat4RotateX(-0.04)), vp);
      drawMesh(legMesh, mat4Multiply(mat4Multiply(rootMat, mat4Translate(2, -5, 0)), mat4RotateX(-0.04)), vp);

      // Long Elytra wings with gentle aerodynamic flap
      const flap = Math.sin(tSec * 4.2) * 0.035;
      let rWingMat = mat4Multiply(rootMat, mat4Translate(-2.2, 5.4, -2.05));
      rWingMat = mat4Multiply(rWingMat, mat4RotateY(-0.08));
      rWingMat = mat4Multiply(rWingMat, mat4RotateZ(-1.15));
      rWingMat = mat4Multiply(rWingMat, mat4RotateX(0.25 + flap));
      drawMesh(rightWingMesh, rWingMat, vp);

      let lWingMat = mat4Multiply(rootMat, mat4Translate(2.2, 5.4, -2.05));
      lWingMat = mat4Multiply(lWingMat, mat4RotateY(0.08));
      lWingMat = mat4Multiply(lWingMat, mat4RotateZ(1.15));
      lWingMat = mat4Multiply(lWingMat, mat4RotateX(0.25 + flap));
      drawMesh(leftWingMesh, lWingMat, vp);

      // Straight wingtip contrail ribbons + left-hand 5x5 firework spark particles
      const rTip = mat4TransformPoint(rWingMat, -4.2, -18.8, -0.9);
      const lTip = mat4TransformPoint(lWingMat, 4.2, -18.8, -0.9);
      const updateTrail = (list: WemmbuContrailPt[], tip: [number, number, number]) => {
        for (let i = list.length - 1; i >= 0; i--) {
          list[i].age += dt;
          list[i].z -= 38 * dt;
          if (list[i].age >= list[i].maxAge) list.splice(i, 1);
        }
        list.unshift({ x: tip[0], y: tip[1], z: tip[2], age: 0, maxAge: 1.0 });
      };
      updateTrail(rightContrail, rTip);
      updateTrail(leftContrail, lTip);

      spawnAcc += dt * 48;
      while (spawnAcc >= 1) {
        spawnAcc -= 1;
        const leftHandEmit = mat4TransformPoint(leftArmMat, 0, -9.8, -0.6);
        particles.push({
          x: leftHandEmit[0] + (Math.random() - 0.5) * 0.55,
          y: leftHandEmit[1] + (Math.random() - 0.5) * 0.55,
          z: leftHandEmit[2] + (Math.random() - 0.5) * 0.55,
          vx: (Math.random() - 0.5) * 1.5,
          vy: (Math.random() - 0.5) * 1.5 - 0.3,
          vz: -24 - Math.random() * 6.0,
          age: 0,
          maxAge: 0.65 + Math.random() * 0.38,
          size: 1.65 + Math.random() * 0.6,
        });
      }

      drawContrailRibbon(rightContrail, vp, view);
      drawContrailRibbon(leftContrail, vp, view);
      drawParticles(dt, vp, view);

      if (flyElapsed < durationSec + 0.6) {
        rafId = requestAnimationFrame(renderFrame);
      } else {
        // Clear & hide the WebGL overlay immediately once Wemmbu finishes flying
        // so an idle transparent WebGL swap-buffer never flashes black over the 2D scene.
        ctxGl.clearColor(0, 0, 0, 0);
        ctxGl.clear(ctxGl.COLOR_BUFFER_BIT | ctxGl.DEPTH_BUFFER_BIT);
        ctxGl.flush();
        canvas.style.visibility = 'hidden';
        canvas.style.opacity = '0';
      }
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => {
      cancelAnimationFrame(rafId);
      canvas.removeEventListener('webglcontextlost', onContextLost, false);
      canvas.removeEventListener('webglcontextrestored', onContextRestored, false);
      canvas.style.visibility = 'hidden';
      canvas.style.opacity = '0';
      if (!ctxGl.isContextLost()) {
        ctxGl.clearColor(0, 0, 0, 0);
        ctxGl.clear(ctxGl.COLOR_BUFFER_BIT | ctxGl.DEPTH_BUFFER_BIT);
        ctxGl.flush();
        meshesToDispose.forEach((m) => {
          if (m.posBuf) ctxGl.deleteBuffer(m.posBuf);
          if (m.normBuf) ctxGl.deleteBuffer(m.normBuf);
          if (m.colBuf) ctxGl.deleteBuffer(m.colBuf);
          if (m.glintBuf) ctxGl.deleteBuffer(m.glintBuf);
        });
        [pBuffers.worldPos, pBuffers.corner, pBuffers.uv, pBuffers.size, pBuffers.alpha, ribbonPosBuf, ribbonAlphaBuf].forEach((b) => {
          if (b) ctxGl.deleteBuffer(b);
        });
        if (fireworkTex) ctxGl.deleteTexture(fireworkTex);
        ctxGl.deleteProgram(program);
        ctxGl.deleteProgram(pProgram);
        ctxGl.deleteProgram(rProgram);
      }
    };
  }, [mode, durationSec, delaySec]);

  return (
    <canvas
      ref={glCanvasRef}
      style={{ visibility: 'hidden', opacity: 0 }}
      className="absolute inset-0 w-full h-full block pointer-events-none"
    />
  );
};

// Authentic Minecraft monochrome stepped-pixel explosion puffs (explosion_0..15 style)
// + jagged black/charcoal & white starburst speckle clusters matching reference sheet.
interface MinecraftExplosionSpriteSet {
  puffCanvases: HTMLCanvasElement[];
  speckleDarkCanvases: HTMLCanvasElement[];
  speckleWhiteCanvas: HTMLCanvasElement;
}

let cachedMcExplosionSprites: MinecraftExplosionSpriteSet | null = null;

export function getMinecraftExplosionSpriteSet(): MinecraftExplosionSpriteSet {
  if (cachedMcExplosionSprites) return cachedMcExplosionSprites;

  const makeCanvas = (size: number) => {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    return c;
  };

  const hash2 = (x: number, y: number, s: number) => {
    const n = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453123;
    return n - Math.floor(n);
  };

  // 6 progressive 16x16 monochrome stepped-octagon puff frames (solid -> scalloped -> dithered -> scattered)
  const puffTones = ['#ffffff', '#ececec', '#d4d4d4', '#b8b8b8', '#969696', '#767676'];
  const puffCanvases: HTMLCanvasElement[] = Array.from({ length: 6 }, (_, frame) => {
    const size = 16;
    const c = makeCanvas(size);
    const ctx = c.getContext('2d');
    if (!ctx) return c;
    ctx.imageSmoothingEnabled = false;
    const cx = 7.5;
    const cy = 7.5;
    const radius = frame <= 1 ? 6.8 : frame <= 3 ? 6.4 : 5.6;
    const erosion = frame * 0.145;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = Math.abs(x - cx);
        const dy = Math.abs(y - cy);
        // Classic Minecraft stepped octagon silhouette (blocky flat edges, cut corners)
        const octDist = Math.max(dx, dy, (dx + dy) * 0.72);
        if (octDist > radius) continue;
        const edgeRatio = octDist / radius;
        const n = hash2(x, y, frame * 11 + 3);
        const checker = (x + y) % 2 === 0;
        if (frame >= 2 && edgeRatio > 0.74 && n < erosion * 1.4) continue;
        if (frame >= 3 && n < erosion * 0.92 && !checker) continue;
        if (frame >= 4 && n < erosion * 1.15) continue;
        if (frame === 5 && octDist < 2.2 && n < 0.75) continue;
        const toneIdx = Math.min(
          puffTones.length - 1,
          Math.max(0, Math.floor((edgeRatio * 0.55 + (1 - n) * 0.25) * 4) + Math.floor(frame * 0.5))
        );
        ctx.fillStyle = puffTones[toneIdx];
        ctx.fillRect(x, y, 1, 1);
      }
    }
    return c;
  });

  // Scattered 8x8 jagged pixel starburst splatter patterns (exact Minecraft smoke/debris specks)
  const darkPatterns: string[][] = [
    [
      '..#..#..',
      '#..##..#',
      '.######.',
      '..####..',
      '.######.',
      '#..##..#',
      '..#..#..',
      '........',
    ],
    [
      '.#...#..',
      '..#.#.#.',
      '###.##..',
      '.#####.#',
      '..####..',
      '.#.##.#.',
      '#...#...',
      '........',
    ],
  ];
  const makeSpeckle = (pattern: string[], primary: string, secondary: string) => {
    const c = makeCanvas(8);
    const ctx = c.getContext('2d');
    if (!ctx) return c;
    ctx.imageSmoothingEnabled = false;
    for (let y = 0; y < pattern.length; y++) {
      for (let x = 0; x < pattern[y].length; x++) {
        if (pattern[y][x] === '#') {
          ctx.fillStyle = (x + y) % 3 === 0 ? secondary : primary;
          ctx.fillRect(x, y, 1, 1);
        }
      }
    }
    return c;
  };

  const speckleDarkCanvases = [
    makeSpeckle(darkPatterns[0], '#141414', '#333333'),
    makeSpeckle(darkPatterns[1], '#1f1f1f', '#424242'),
  ];
  const speckleWhiteCanvas = makeSpeckle(darkPatterns[0], '#ffffff', '#d4d4d4');

  cachedMcExplosionSprites = {
    puffCanvases,
    speckleDarkCanvases,
    speckleWhiteCanvas,
  };
  return cachedMcExplosionSprites;
}

// Real 3D Three.js Minecraft TNT overlay for Act 3 — reuses exact Redstone simulator
// pixel textures (tnt_side, tnt_top, tnt_bottom) + authentic white primed-TNT flash.
const MinecraftTnt3DCanvas: React.FC<{
  tntsRef: React.MutableRefObject<TntBlock[]>;
  stageStartRef: React.MutableRefObject<number>;
  readyRef: React.MutableRefObject<boolean>;
}> = ({ tntsRef, stageStartRef, readyRef }) => {
  const glCanvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = glCanvasRef.current;
    if (!canvas) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: false,
        alpha: true,
        premultipliedAlpha: false,
        preserveDrawingBuffer: true,
        powerPreference: 'high-performance',
      });
    } catch {
      readyRef.current = false;
      return;
    }

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const wInit = Math.max(1, canvas.clientWidth || window.innerWidth || 1280);
    const hInit = Math.max(1, canvas.clientHeight || window.innerHeight || 720);
    renderer.setPixelRatio(dpr);
    renderer.setSize(wInit, hInit, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);

    canvas.style.visibility = 'hidden';
    canvas.style.opacity = '0';

    let isContextLost = false;
    const onContextLost = (e: Event) => {
      e.preventDefault();
      isContextLost = true;
      readyRef.current = false;
      canvas.style.visibility = 'hidden';
      canvas.style.opacity = '0';
    };
    const onContextRestored = () => {
      isContextLost = false;
      readyRef.current = true;
      renderer.setClearColor(0x000000, 0);
    };
    canvas.addEventListener('webglcontextlost', onContextLost, false);
    canvas.addEventListener('webglcontextrestored', onContextRestored, false);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(58, wInit / hInit, 1, 2200);
    // Pull camera back below the burst plane so all 9 evenly-spread concentric 3D rings stay framed cleanly
    camera.position.set(0, -210, 0);
    camera.up.set(0, 0, -1);
    camera.lookAt(0, 285, 0);

    // Crisp moonlight + viewer bounce lighting so TNT sides & bottom slats read sharply
    const hemi = new THREE.HemisphereLight('#c7d9ff', '#3a1d19', 1.45);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight('#fff8eb', 1.85);
    keyLight.position.set(140, -180, 190);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight('#7aa2ff', 0.72);
    rimLight.position.set(-140, 260, -160);
    scene.add(rimLight);

    const tntTex = createMinecraftTntTexturePack(Math.min(4, renderer.capabilities.getMaxAnisotropy?.() || 4), true);
    const boxGeo = new THREE.BoxGeometry(1, 1, 1);

    const makeFaceMat = (map: THREE.CanvasTexture, primed: boolean) =>
      new THREE.MeshStandardMaterial({
        map,
        roughness: 0.72,
        metalness: 0.0,
        ...(primed
          ? {
              color: new THREE.Color('#ffffff'),
              emissive: new THREE.Color('#ffffff'),
              emissiveIntensity: 0.9,
            }
          : {}),
      });

    const normalMats = [
      makeFaceMat(tntTex.side, false),
      makeFaceMat(tntTex.side, false),
      makeFaceMat(tntTex.top, false),
      makeFaceMat(tntTex.bottom, false),
      makeFaceMat(tntTex.side, false),
      makeFaceMat(tntTex.side, false),
    ];
    const primedMats = [
      makeFaceMat(tntTex.side, true),
      makeFaceMat(tntTex.side, true),
      makeFaceMat(tntTex.top, true),
      makeFaceMat(tntTex.bottom, true),
      makeFaceMat(tntTex.side, true),
      makeFaceMat(tntTex.side, true),
    ];

    const apexMesh = new THREE.Mesh(boxGeo, normalMats);
    apexMesh.visible = false;
    scene.add(apexMesh);

    const MAX_RING_TNTS = 420;
    const ringMesh = new THREE.InstancedMesh(boxGeo, normalMats, MAX_RING_TNTS);
    ringMesh.count = 0;
    ringMesh.visible = false;
    ringMesh.frustumCulled = false;
    scene.add(ringMesh);

    // First (apex) TNT explosion particles: exact Minecraft monochrome stepped-pixel puffs
    // + scattered black/charcoal & white starburst speckles (matches reference sheet, zero green screen)
    const expSprites = getMinecraftExplosionSpriteSet();
    const toPixelSpriteTex = (c: HTMLCanvasElement) => {
      const tx = new THREE.CanvasTexture(c);
      tx.magFilter = THREE.NearestFilter;
      tx.minFilter = THREE.NearestFilter;
      tx.generateMipmaps = false;
      tx.colorSpace = THREE.SRGBColorSpace;
      tx.needsUpdate = true;
      return tx;
    };
    const puffTextures = expSprites.puffCanvases.map(toPixelSpriteTex);
    const speckleDarkTextures = expSprites.speckleDarkCanvases.map(toPixelSpriteTex);
    const speckleWhiteTex = toPixelSpriteTex(expSprites.speckleWhiteCanvas);

    const PUFF_COUNT = 28;
    const puffShades = [0xffffff, 0xe8e8e8, 0xd4d4d4, 0xbababa, 0x999999, 0x7d7d7d];
    const puffGroup = new THREE.Group();
    const puffMats: THREE.SpriteMaterial[] = [];
    const puffSeeds = Array.from({ length: PUFF_COUNT }, (_, i) => {
      const mat = new THREE.SpriteMaterial({
        map: puffTextures[0],
        color: puffShades[i % puffShades.length],
        transparent: true,
        opacity: 1,
        depthWrite: false,
      });
      puffMats.push(mat);
      const sp = new THREE.Sprite(mat);
      sp.visible = false;
      puffGroup.add(sp);
      const isCore = i < 10;
      const a = (i * 2.39996) % (Math.PI * 2);
      const spread = isCore ? 18 + Math.random() * 58 : 48 + Math.random() * 110;
      return {
        sprite: sp,
        mat,
        ox: Math.cos(a) * spread,
        oy: (Math.random() - 0.5) * (isCore ? 34 : 65),
        oz: Math.sin(a) * spread,
        driftX: Math.cos(a) * (isCore ? 26 : 55),
        driftZ: Math.sin(a) * (isCore ? 26 : 55),
        baseSize: isCore ? 66 + Math.random() * 68 : 40 + Math.random() * 52,
        delay: isCore ? Math.random() * 0.08 : 0.03 + Math.random() * 0.14,
        life: 0.62 + Math.random() * 0.58,
      };
    });
    scene.add(puffGroup);

    const SPECKLE_COUNT = 54;
    const speckleGroup = new THREE.Group();
    const speckleMats: THREE.SpriteMaterial[] = [];
    const speckleSeeds = Array.from({ length: SPECKLE_COUNT }, (_, i) => {
      const isWhite = i % 5 === 0;
      const mat = new THREE.SpriteMaterial({
        map: isWhite ? speckleWhiteTex : speckleDarkTextures[i % speckleDarkTextures.length],
        color: 0xffffff,
        transparent: true,
        opacity: 1,
        depthWrite: false,
      });
      speckleMats.push(mat);
      const sp = new THREE.Sprite(mat);
      sp.visible = false;
      speckleGroup.add(sp);
      const theta = ((i * 2.39996) % (Math.PI * 2)) + (Math.random() - 0.5) * 0.3;
      const phi = (Math.random() - 0.5) * Math.PI * 0.72;
      const speed = 160 + Math.random() * 290;
      return {
        sprite: sp,
        mat,
        vx: Math.cos(phi) * Math.cos(theta) * speed,
        vy: Math.sin(phi) * speed * 0.75 + 20,
        vz: Math.cos(phi) * Math.sin(theta) * speed,
        size: isWhite ? 14 + Math.random() * 14 : 18 + Math.random() * 26,
        delay: Math.random() * 0.08,
        life: 0.52 + Math.random() * 0.72,
      };
    });
    scene.add(speckleGroup);

    const dummy = new THREE.Object3D();
    const landedStates: Array<{ x: number; y: number; z: number; rx: number; ry: number; rz: number } | null> = [];
    readyRef.current = true;
    let rafId = 0;

    const renderFrame = (now: number) => {
      rafId = requestAnimationFrame(renderFrame);
      if (isContextLost) return;

      const cw = Math.max(1, canvas.clientWidth || window.innerWidth || 1280);
      const ch = Math.max(1, canvas.clientHeight || window.innerHeight || 720);
      const targetW = Math.floor(cw * dpr);
      const targetH = Math.floor(ch * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        renderer.setSize(cw, ch, false);
        camera.aspect = cw / ch;
        camera.updateProjectionMatrix();
      }

      if (stageStartRef.current <= 0) return;
      const elapsed = (now - stageStartRef.current) / 1000;
      const apexActive = elapsed >= CUTSCENE_TIMING.apexSpawnSec && elapsed < CUTSCENE_TIMING.apexBurstSec;
      const tnts = tntsRef.current;
      const burstAge = elapsed - CUTSCENE_TIMING.apexBurstSec;
      const showRings = burstAge >= 0 && tnts.length > 0;
      const showBurstParticles = burstAge >= 0 && burstAge < 1.35;

      if (!apexActive && !showRings && !showBurstParticles) {
        if (canvas.style.visibility !== 'hidden') {
          renderer.clear();
          canvas.style.visibility = 'hidden';
          canvas.style.opacity = '0';
        }
        if (landedStates.length > 0) landedStates.length = 0;
        return;
      }

      canvas.style.visibility = 'visible';
      canvas.style.opacity = '1';

      if (apexActive) {
        const fizzDur = CUTSCENE_TIMING.apexBurstSec - CUTSCENE_TIMING.apexSpawnSec;
        const fizzT = (elapsed - CUTSCENE_TIMING.apexSpawnSec) / fizzDur;
        const popScale = easeBack(Math.min(1, (elapsed - CUTSCENE_TIMING.apexSpawnSec) / 0.16));
        const swell = 1 + Math.pow(fizzT, 2.2) * 0.28;
        const size = 14.5 * popScale * swell * 2.35;
        const blinkFreq = 4.5 + fizzT * 10.5;
        const apexFlash = Math.sin(fizzT * blinkFreq * Math.PI * 2) > 0;
        const bobY = Math.sin(fizzT * Math.PI * 3.5) * 14 - Math.pow(fizzT, 2) * 18;

        apexMesh.visible = true;
        apexMesh.position.set(Math.sin(elapsed * 2.4) * 6, 285 + bobY, 0);
        // Lively continuous 3D spin + tilt so the pixel "TNT" band AND top fuse stay visible
        apexMesh.rotation.set(
          -0.85 + Math.sin(elapsed * 3.1) * 0.28,
          elapsed * 2.4,
          Math.sin(elapsed * 2.3) * 0.22
        );
        apexMesh.scale.setScalar(Math.max(0.01, size));
        apexMesh.material = apexFlash ? primedMats : normalMats;
      } else {
        apexMesh.visible = false;
      }

      // First TNT burst particles: Minecraft monochrome stepped-pixel puffs + scattered dark/white starburst speckles
      if (showBurstParticles) {
        puffGroup.visible = true;
        for (let i = 0; i < PUFF_COUNT; i++) {
          const s = puffSeeds[i];
          const age = burstAge - s.delay;
          if (age < 0 || age >= s.life) {
            s.sprite.visible = false;
            continue;
          }
          const lr = age / s.life;
          const frameIdx = Math.min(puffTextures.length - 1, Math.floor(lr * puffTextures.length));
          const popScale = 0.65 + Math.sin(Math.min(1, lr * 1.45) * Math.PI * 0.5) * 0.55;
          const driftEase = 1 - Math.exp(-age * 2.4);
          s.sprite.visible = true;
          s.sprite.position.set(s.ox + s.driftX * driftEase, 285 + s.oy, s.oz + s.driftZ * driftEase);
          s.sprite.scale.setScalar(s.baseSize * popScale);
          s.mat.map = puffTextures[frameIdx];
          s.mat.opacity = lr > 0.7 ? Math.max(0, (1 - lr) / 0.3) : 1;
        }

        speckleGroup.visible = true;
        for (let i = 0; i < SPECKLE_COUNT; i++) {
          const s = speckleSeeds[i];
          const age = burstAge - s.delay;
          if (age < 0 || age >= s.life) {
            s.sprite.visible = false;
            continue;
          }
          const lr = age / s.life;
          const dragMul = (1 - Math.exp(-age * 2.2)) / 2.2;
          s.sprite.visible = true;
          s.sprite.position.set(
            s.vx * dragMul,
            285 + s.vy * dragMul - 35 * age * age,
            s.vz * dragMul
          );
          s.sprite.scale.setScalar(Math.max(0.1, s.size * (1 - lr * 0.45)));
          s.mat.opacity = lr > 0.65 ? Math.max(0, (1 - lr) / 0.35) : 1;
        }
      } else {
        puffGroup.visible = false;
        speckleGroup.visible = false;
      }

      if (showRings) {
        const ringElapsed = burstAge;
        if (ringElapsed < 0.05 && landedStates.length > 0) landedStates.length = 0;
        const groundWaitT =
          ringElapsed >= CUTSCENE_TIMING.tntFallSec
            ? Math.min(1, (ringElapsed - CUTSCENE_TIMING.tntFallSec) / CUTSCENE_TIMING.tntGroundWaitSec)
            : 0;
        const ringBlinkFreq = 3 + groundWaitT * 9;
        const ringFlash =
          ringElapsed >= CUTSCENE_TIMING.tntFallSec && Math.sin(groundWaitT * ringBlinkFreq * Math.PI * 2) > 0;

        let visibleCount = 0;
        const limit = Math.min(tnts.length, MAX_RING_TNTS);
        for (let i = 0; i < limit; i++) {
          const t = tnts[i];
          if (t.delay > 0) continue;
          const isAirborne = t.y > t.minY + 1;
          const residualSlide = Math.hypot(t.vx, t.vz);
          const isSettled = !isAirborne && (residualSlide <= 1.2 || ringElapsed >= CUTSCENE_TIMING.tntFallSec);
          if (isAirborne) {
            // Spread outward & spin in 3D for ~1.05s-1.35s, then stop rotating upright while falling to lock
            landedStates[i] = null;
            dummy.position.set(t.x, Math.max(32, t.y), t.z);
            const spinStopSec = 1.05 + (i % 6) * 0.06;
            const spinProgress = Math.min(1, ringElapsed / spinStopSec);
            const spinEase = 1 - Math.pow(1 - spinProgress, 2.2);
            const rx = (i % 2 === 0 ? 1 : -1) * Math.PI * 2 * spinEase;
            const ry = (i % 3 === 0 ? 2 : 1) * Math.PI * 2 * spinEase;
            const rz = (i % 2 === 0 ? -1 : 1) * Math.PI * 2 * spinEase;
            dummy.rotation.set(rx, ry, rz);
          } else if (!isSettled) {
            // Brief ground contact slide arrested by landing lock friction before hard position latch
            landedStates[i] = null;
            dummy.position.set(t.x, Math.max(32, t.minY), t.z);
            dummy.rotation.set(0, 0, 0);
          } else {
            // Lock position & upright 2D-like orientation cleanly once landed & friction-settled on the ground
            let landed = landedStates[i];
            if (!landed) {
              landed = {
                x: t.x,
                y: Math.max(32, t.minY),
                z: t.z,
                rx: 0,
                ry: 0,
                rz: 0,
              };
              landedStates[i] = landed;
            }
            dummy.position.set(landed.x, landed.y, landed.z);
            dummy.rotation.set(landed.rx, landed.ry, landed.rz);
          }
          dummy.scale.setScalar(Math.max(0.1, t.h * 2.15));
          dummy.updateMatrix();
          ringMesh.setMatrixAt(visibleCount, dummy.matrix);
          visibleCount += 1;
        }
        ringMesh.count = visibleCount;
        ringMesh.instanceMatrix.needsUpdate = true;
        ringMesh.material = ringFlash ? primedMats : normalMats;
        ringMesh.visible = visibleCount > 0;
      } else {
        ringMesh.visible = false;
        ringMesh.count = 0;
      }

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(renderFrame);

    return () => {
      cancelAnimationFrame(rafId);
      readyRef.current = false;
      canvas.removeEventListener('webglcontextlost', onContextLost, false);
      canvas.removeEventListener('webglcontextrestored', onContextRestored, false);
      canvas.style.visibility = 'hidden';
      canvas.style.opacity = '0';
      if (!renderer.getContext().isContextLost()) {
        renderer.clear();
      }
      boxGeo.dispose();
      normalMats.forEach((m) => m.dispose());
      primedMats.forEach((m) => m.dispose());
      puffMats.forEach((m) => m.dispose());
      speckleMats.forEach((m) => m.dispose());
      puffTextures.forEach((t) => t.dispose());
      speckleDarkTextures.forEach((t) => t.dispose());
      speckleWhiteTex.dispose();
      tntTex.dispose();
      renderer.dispose();
    };
  }, [tntsRef, stageStartRef, readyRef]);

  return (
    <canvas
      ref={glCanvasRef}
      data-testid="minecraft-tnt-3d"
      style={{ visibility: 'hidden', opacity: 0 }}
      className="absolute inset-0 w-full h-full block pointer-events-none"
    />
  );
};

export const NuclearFallout: React.FC<NuclearFalloutProps> = ({
  stage,
  center,
  audioCtxRef: sharedAudioCtxRef,
  onSkip,
  skipLabel = 'SKIP >>',
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const internalAudioCtxRef = useRef<AudioContext | null>(null);
  const detonationBufferRef = useRef<AudioBuffer | null>(null);
  const fizzBufferRef = useRef<AudioBuffer | null>(null);
  const starImgRef = useRef<HTMLImageElement | null>(null);
  const fwImgRef = useRef<HTMLImageElement | null>(null);
  const fwFallbackRef = useRef<HTMLCanvasElement | null>(null);
  const fwSparksRef = useRef<FireworkSpark[]>([]);
  const pixelStarsRef = useRef<PixelStarNode[]>(makePixelStars(220));
  const rafRef = useRef<number | undefined>(undefined);
  const stageStartRef = useRef<number>(0);

  // Mutable 3D cutscene state
  const pilotRef = useRef<PilotState | null>(null);
  const wingTrailsRef = useRef<WingTrailNode[]>([]);
  const fuelPlumeRef = useRef<FuelPlumeNode[]>([]);
  const tntsRef = useRef<TntBlock[]>([]);
  const tntSpawnedRef = useRef<boolean>(false);
  const tnt3dReadyRef = useRef<boolean>(false);
  const nukeCubesRef = useRef<NukeCube[]>([]);
  const wavesRef = useRef<ShockWave3D[]>([]);
  const flashRef = useRef<number>(0);
  const shakeRef = useRef<number>(0);
  const fizzSfxPlayedRef = useRef<boolean>(false);

  const [viewport, setViewport] = useState({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 720,
  });

  useEffect(() => {
    const onResize = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Preload official Minecraft NewStars.png & exact 5x5 firework spark sprite (image_6a799a8e.png)
  useEffect(() => {
    fwFallbackRef.current = createFireworkParticleCanvas();
    if (typeof Image === 'undefined') return;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      starImgRef.current = img;
    };
    img.onerror = () => {
      starImgRef.current = null;
    };
    img.src = MINECRAFT_NEW_STARS_URL;

    const fwImg = new Image();
    fwImg.onload = () => {
      fwImgRef.current = fwImg;
    };
    fwImg.onerror = () => {
      fwImgRef.current = null;
    };
    fwImg.src = FIREWORK_PARTICLE_URL;
  }, []);

  const ensureDetonationBuffer = (ctx: AudioContext): AudioBuffer | null => {
    if (detonationBufferRef.current && detonationBufferRef.current.sampleRate === ctx.sampleRate) {
      return detonationBufferRef.current;
    }
    try {
      const dur = 2.4;
      const sampleLen = Math.floor(ctx.sampleRate * dur);
      const buf = ctx.createBuffer(1, sampleLen, ctx.sampleRate);
      const out = buf.getChannelData(0);
      let hold = 0;
      const holdSamples = 14;
      for (let i = 0; i < sampleLen; i++) {
        if (i % holdSamples === 0) hold = Math.round((Math.random() * 2 - 1) * 4) / 4;
        out[i] = hold * Math.exp(-i / (ctx.sampleRate * 0.78)) * 0.7;
      }
      detonationBufferRef.current = buf;
      return buf;
    } catch {
      return null;
    }
  };

  const ensureFizzBuffer = (ctx: AudioContext): AudioBuffer | null => {
    if (fizzBufferRef.current && fizzBufferRef.current.sampleRate === ctx.sampleRate) {
      return fizzBufferRef.current;
    }
    try {
      const dur = CUTSCENE_TIMING.tntDropSec;
      const sampleLen = Math.floor(ctx.sampleRate * dur);
      const buf = ctx.createBuffer(1, sampleLen, ctx.sampleRate);
      fizzBufferRef.current = buf;
      return buf;
    } catch {
      return null;
    }
  };

  const getAudioCtx = (): AudioContext | null => {
    try {
      const targetRef = sharedAudioCtxRef || internalAudioCtxRef;
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      if (!targetRef.current || targetRef.current.state === 'closed') {
        targetRef.current = new Ctx();
      }
      ensureDetonationBuffer(targetRef.current);
      if (targetRef.current.state === 'suspended') {
        targetRef.current.resume().catch(() => {});
      }
      return targetRef.current;
    } catch {
      return null;
    }
  };

  // Pre-warm AudioContext + pre-bake detonation buffer on mount & first user gesture so SFX fires on frame 0
  useEffect(() => {
    const unlock = () => {
      const ctx = getAudioCtx();
      if (ctx) ensureDetonationBuffer(ctx);
    };
    unlock();
    window.addEventListener('pointerdown', unlock, { passive: true, once: true });
    window.addEventListener('keydown', unlock, { passive: true, once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runWhenAudioRunning = (fn: (ctx: AudioContext) => void) => {
    const ctx = getAudioCtx();
    if (!ctx) return;
    if (ctx.state === 'running') {
      fn(ctx);
    } else if (typeof ctx.resume === 'function') {
      ctx
        .resume()
        .then(() => {
          if (ctx.state === 'running') fn(ctx);
        })
        .catch(() => {});
    }
  };

  const playIncomingSfx = () => {
    runWhenAudioRunning((ctx) => {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(620, now);
      osc.frequency.exponentialRampToValueAtTime(160, now + 0.85);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.055, now + 0.14);
      gain.gain.exponentialRampToValueAtTime(0.003, now + 0.92);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.95);
    });
  };

  const playThermalCrackSfx = () => {
    runWhenAudioRunning((ctx) => {
      const now = ctx.currentTime;
      [0, 0.19].forEach((offset) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(1180, now + offset);
        osc.frequency.exponentialRampToValueAtTime(220, now + offset + 0.12);
        gain.gain.setValueAtTime(0.08, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.13);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + offset);
        osc.stop(now + offset + 0.14);
      });
    });
  };

  const playTntFizzSfx = () => {
    // Cutscene intentionally silent per user request
  };

  const playDetonationSfx = () => {
    runWhenAudioRunning((ctx) => {
      const buf = ensureDetonationBuffer(ctx);
      if (!buf) return;
      const now = ctx.currentTime;
      const dur = 2.4;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(980, now);
      lp.frequency.exponentialRampToValueAtTime(130, now + dur);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.5, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      src.connect(lp);
      lp.connect(gain);
      gain.connect(ctx.destination);
      src.start(now);
    });
  };

  const groundX = center?.x ?? viewport.width / 2;
  const groundY = center?.y ?? viewport.height * 0.85;
  const viewportRef = useRef(viewport);
  const groundXRef = useRef(groundX);
  const groundYRef = useRef(groundY);
  const reticleLockedRef = useRef(false);
  viewportRef.current = viewport;
  groundXRef.current = groundX;
  groundYRef.current = groundY;

  // Keep canvas dimensions synced on resize/zoom without restarting the cutscene animation
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (canvas.width !== viewport.width || canvas.height !== viewport.height) {
      canvas.width = viewport.width;
      canvas.height = viewport.height;
    }
    const ctx = canvas.getContext('2d');
    if (ctx) ctx.imageSmoothingEnabled = false;
  }, [viewport]);

  const drawMinecraftStarrySky = (
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    nowSec: number
  ) => {
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#010207');
    sky.addColorStop(0.55, '#030816');
    sky.addColorStop(1, '#08122b');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    // Pure crisp square Minecraft pixel stars (no stretched texture, no duplicate moons)
    const stars = pixelStarsRef.current;
    for (let i = 0; i < stars.length; i++) {
      const st = stars[i];
      const tw = 0.55 + 0.45 * Math.sin(nowSec * 1.8 + st.phase);
      ctx.globalAlpha = st.alpha * tw;
      ctx.fillStyle = st.tint;
      ctx.fillRect((st.x * W) | 0, (st.y * H) | 0, st.sz, st.sz);
    }
    ctx.globalAlpha = 1;
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (stage === 'idle') {
      pilotRef.current = null;
      wingTrailsRef.current = [];
      fuelPlumeRef.current = [];
      fwSparksRef.current = [];
      tntsRef.current = [];
      nukeCubesRef.current = [];
      wavesRef.current = [];
      flashRef.current = 0;
      shakeRef.current = 0;
      tntSpawnedRef.current = false;
      fizzSfxPlayedRef.current = false;
      reticleLockedRef.current = false;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    const vpNow = viewportRef.current;
    if (canvas.width !== vpNow.width || canvas.height !== vpNow.height) {
      canvas.width = vpNow.width;
      canvas.height = vpNow.height;
    }
    ctx.imageSmoothingEnabled = false;
    stageStartRef.current = performance.now();

    if (stage === 'countdown') {
      reticleLockedRef.current = false;
      // Act 0 (song 10s -> 15s): Rotating square pixel target reticle locking dead-center on chat bar
      pilotRef.current = null;
      wingTrailsRef.current = [];
      fuelPlumeRef.current = [];
      fwSparksRef.current = [];
    } else if (stage === 'missile') {
      wingTrailsRef.current = [];
      fuelPlumeRef.current = [];
      fwSparksRef.current = [];
      // Act 1 (song 15s -> 19s): Tiny fast Wemmbu Elytra zooms across at the END of the segment (18.15s -> 19s)
      pilotRef.current = {
        x: viewport.width + 120,
        y: viewport.height * 0.29,
        z: 0,
        vx: -(viewport.width + 320) / CUTSCENE_TIMING.pass1FlySec,
        vy: 0,
        vz: 0,
        yaw: -Math.PI * 0.5,
        pit: 0,
        rol: 0,
        trig: false,
        swg: 0,
        fold: 0.92,
        acc: 0,
      };
    } else if (stage === 'flash') {
      // Act 2 (19s -> 21s): Double blink at ~20s, transition cut at 21s
    } else if (stage === 'tnt-rain') {
      tntSpawnedRef.current = false;
      fizzSfxPlayedRef.current = false;
      tntsRef.current = [];
      wingTrailsRef.current = [];
      fwSparksRef.current = [];
      // Act 3 (21s -> 28.05s): 1s pause -> 22s Pass 2 Wemmbu bottom->top -> 1s wait -> 1.5s apex TNT fizz -> fall -> 2.0s ground wait
      pilotRef.current = {
        x: viewport.width * 0.5,
        y: viewport.height + 100,
        z: 0,
        vx: 0,
        vy: -(viewport.height * 0.5 + 100) / CUTSCENE_TIMING.pass2FlySec,
        vz: 0,
        yaw: 0,
        pit: -Math.PI * 0.5,
        rol: 0,
        trig: false,
        swg: 0,
        fold: 0.58,
        acc: 0,
      };
    } else if (stage === 'explosion') {
      nukeCubesRef.current = buildThermalMushroomCubes(0, 0);
      wavesRef.current = [
        { x: 0, z: 0, r: 12, spd: 580, a: 0.85, w: 4 },
        { x: 0, z: 0, r: 8, spd: 440, a: 1.0, w: 9 },
        { x: 0, z: 0, r: 4, spd: 310, a: 0.92, w: 6 },
        { x: 0, z: 0, r: 2, spd: 195, a: 0.84, w: 5 },
      ];
      flashRef.current = 1.0;
      shakeRef.current = 46;
    }

    let prevTime = performance.now();

    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.008, (now - prevTime) / 1000));
      prevTime = now;
      const elapsed = (now - stageStartRef.current) / 1000;
      const W = viewportRef.current.width;
      const H = viewportRef.current.height;
      const gx = groundXRef.current;
      const gy = groundYRef.current;
      const nowSec = now * 0.001;

      ctx.save();
      ctx.clearRect(0, 0, W, H);
      ctx.imageSmoothingEnabled = false;

      // ---------- ACT 0 (song 6s -> 15s) & waiting in ACT 1 (15s -> 19s): Rotating square pixel target reticle locked on center of chat bar ----------
      if (stage === 'countdown' || stage === 'missile') {
        const isHoldingForWemmbu = stage === 'missile';
        if (isHoldingForWemmbu || elapsed >= CUTSCENE_TIMING.targetLockSec) {
          reticleLockedRef.current = true;
        }
        const isLocked = reticleLockedRef.current;
        const lockT = isLocked ? 1 : Math.min(1, elapsed / CUTSCENE_TIMING.targetLockSec);
        const easeOut = 1 - Math.pow(1 - lockT, 3);
        const holdSec = isHoldingForWemmbu
          ? CUTSCENE_TIMING.countdownMs / 1000 - CUTSCENE_TIMING.targetLockSec + elapsed
          : elapsed - CUTSCENE_TIMING.targetLockSec;
        const pulse = isLocked ? 1 + Math.sin(holdSec * 4.2) * 0.045 : 1;
        const outerSize = (240 - easeOut * 168) * pulse;
        const innerSize = (130 - easeOut * 92) * (isLocked ? 1 : 0.92 + Math.sin(elapsed * 8) * 0.08);
        const outerAngle = isLocked
          ? Math.PI * 0.25 + Math.sin(holdSec * 0.65) * 0.03
          : (1 - easeOut) * Math.PI * 2.75 + Math.PI * 0.25;
        const innerAngle = isLocked ? 0 : -(1 - easeOut) * Math.PI * 2.0;
        const fadeIn = isLocked ? 1 : Math.min(1, elapsed / 0.35);
        const lockAlpha = isLocked ? 0.88 + Math.sin(holdSec * 6) * 0.1 : 0.55 + easeOut * 0.4;
        const color = isLocked ? `rgba(248, 113, 113, ${(lockAlpha * fadeIn).toFixed(3)})` : `rgba(250, 204, 21, ${(lockAlpha * fadeIn).toFixed(3)})`;
        const strokeAccent = isLocked ? `rgba(254, 240, 138, ${(0.9 * fadeIn).toFixed(3)})` : `rgba(255, 255, 255, ${(0.82 * fadeIn).toFixed(3)})`;

        ctx.save();
        ctx.translate(Math.round(gx), Math.round(gy));

        // Subtle scan ring closing onto chat bar center during 0-5s
        if (!isLocked) {
          const ringHalf = outerSize * 0.72;
          ctx.strokeStyle = `rgba(250, 204, 21, ${(0.28 * (1 - lockT * 0.4) * fadeIn).toFixed(3)})`;
          ctx.lineWidth = 2;
          ctx.strokeRect(-ringHalf, -ringHalf, ringHalf * 2, ringHalf * 2);
        }

        // Outer rotating square target frame
        ctx.save();
        ctx.rotate(outerAngle);
        ctx.strokeStyle = color;
        ctx.lineWidth = isLocked ? 2.5 : 3;
        const oHalf = outerSize * 0.5;
        const corner = Math.max(10, oHalf * 0.36);
        ctx.beginPath();
        // Top-left corner
        ctx.moveTo(-oHalf, -oHalf + corner); ctx.lineTo(-oHalf, -oHalf); ctx.lineTo(-oHalf + corner, -oHalf);
        // Top-right corner
        ctx.moveTo(oHalf - corner, -oHalf); ctx.lineTo(oHalf, -oHalf); ctx.lineTo(oHalf, -oHalf + corner);
        // Bottom-right corner
        ctx.moveTo(oHalf, oHalf - corner); ctx.lineTo(oHalf, oHalf); ctx.lineTo(oHalf - corner, oHalf);
        // Bottom-left corner
        ctx.moveTo(-oHalf + corner, oHalf); ctx.lineTo(-oHalf, oHalf); ctx.lineTo(-oHalf, oHalf - corner);
        ctx.stroke();
        ctx.restore();

        // Inner counter-rotating aiming square
        ctx.save();
        ctx.rotate(innerAngle);
        ctx.strokeStyle = strokeAccent;
        ctx.lineWidth = 2;
        const iHalf = innerSize * 0.5;
        ctx.strokeRect(-iHalf, -iHalf, innerSize, innerSize);
        ctx.restore();

        // Fixed cardinal crosshair ticks pointing to dead center of chat bar
        const tickInner = isLocked ? 6 : 8;
        const tickOuter = isLocked ? 18 : 26 - easeOut * 8;
        ctx.fillStyle = color;
        ctx.fillRect(-1, -tickOuter, 2, tickOuter - tickInner);
        ctx.fillRect(-1, tickInner, 2, tickOuter - tickInner);
        ctx.fillRect(-tickOuter, -1, tickOuter - tickInner, 2);
        ctx.fillRect(tickInner, -1, tickOuter - tickInner, 2);

        // Crisp center target pixel dot
        const dotSz = isLocked ? 4 : 3;
        ctx.fillStyle = isLocked ? '#ef4444' : '#fef08a';
        ctx.fillRect(-Math.floor(dotSz / 2), -Math.floor(dotSz / 2), dotSz, dotSz);

        ctx.restore();
      }

      // ---------- ACT 1 (song 15s -> 19s): Wemmbu flies across at the END of the segment (18.15s -> 19s) ----------
      if (stage === 'missile') {
        const p = pilotRef.current;
        if (p && elapsed >= CUTSCENE_TIMING.pass1DelaySec) {
          p.x += p.vx * dt;
        }
      }

      // ---------- ACT 2 (song 19.00s -> 19.42s): Fast double BLACK blink, then immediate cut to Act 3 ----------
      else if (stage === 'flash') {
        const t = Math.min(1, Math.max(0, elapsed / (CUTSCENE_TIMING.flashMs / 1000)));
        // Blink 1 (0 -> 1 -> 0 in ~118ms), short gap (~84ms), Blink 2 snaps to solid black and cuts straight into Act 3
        const blink1 = t < 0.28 ? Math.sin((t / 0.28) * Math.PI) : 0;
        const blink2 = t >= 0.48 ? Math.min(1, (t - 0.48) / 0.16) : 0;
        const blackAlpha = Math.min(1, Math.max(blink1, blink2));
        if (blackAlpha > 0.01) {
          ctx.fillStyle = `rgba(0, 0, 0, ${blackAlpha.toFixed(3)})`;
          ctx.fillRect(0, 0, W, H);
        }
      }

      // ---------- ACT 3 (21s -> 28.05s): 1s pause -> 22s Wemmbu B->T -> 1s wait -> 1.5s apex TNT fizz -> fall -> 2.0s ground wait ----------
      else if (stage === 'tnt-rain') {
        drawMinecraftStarrySky(ctx, W, H, nowSec);

        // Looking straight UP into empty night sky
        const cam: Cam3D = { x: 0, y: 0, z: 0, yaw: 0, p: Math.PI * 0.5 };

        // Update Wemmbu 2D tracking state starting strictly after pass2DelaySec (t = 22s)
        const p = pilotRef.current;
        if (p && elapsed >= CUTSCENE_TIMING.pass2DelaySec) {
          p.y += p.vy * dt;
        }

        // 1 big center TNT appears cleanly in mid-sky (0.52s -> 1.52s = 1.0s Minecraft fizz) then bursts into concentric rings
        const apexActive = elapsed >= CUTSCENE_TIMING.apexSpawnSec && elapsed < CUTSCENE_TIMING.apexBurstSec;
        if (apexActive) {
          const fizzDur = CUTSCENE_TIMING.apexBurstSec - CUTSCENE_TIMING.apexSpawnSec;
          const fizzT = (elapsed - CUTSCENE_TIMING.apexSpawnSec) / fizzDur;
          const popScale = easeBack(Math.min(1, (elapsed - CUTSCENE_TIMING.apexSpawnSec) / 0.16));
          const swell = 1 + Math.pow(fizzT, 2.2) * 0.24;
          const apexScale = 14.5 * popScale * swell;
          // Accelerating authentic Minecraft primed TNT white blink (no text, no screen freeze)
          const blinkFreq = 4.5 + fizzT * 10.5;
          const apexFlash = Math.sin(fizzT * blinkFreq * Math.PI * 2) > 0;
          if (!tnt3dReadyRef.current) {
            drawTNT3D(ctx, cam, W, H, 0, 285, 0, apexScale, apexFlash);
          }
          // Subtle square pixel fuse spark above fizzing center TNT
          if (apexFlash || fizzT > 0.25) {
            const sparkX = Math.round(W * 0.5 + Math.sin(nowSec * 36) * 4);
            const sparkY = Math.round(H * 0.54 - apexScale * 2.15 - ((nowSec * 52) % 14));
            ctx.fillStyle = apexFlash ? '#fef08a' : '#ffffff';
            ctx.fillRect(sparkX - 2, sparkY - 2, 4, 4);
          }
        }

        // Spawn concentric TNT ring burst right after the 1.0s center fizz finishes
        if (elapsed >= CUTSCENE_TIMING.apexBurstSec && !tntSpawnedRef.current) {
          tntSpawnedRef.current = true;
          tntsRef.current = buildConcentricTntRingRain(0, 285, 0);
        }

        // Classic Minecraft monochrome stepped-pixel explosion puffs + scattered dark/white starburst speckles (2D fallback)
        const burstAge = elapsed - CUTSCENE_TIMING.apexBurstSec;
        if (burstAge >= 0 && burstAge < 1.15 && !tnt3dReadyRef.current) {
          const expSet = getMinecraftExplosionSpriteSet();
          ctx.imageSmoothingEnabled = false;
          const puffCount = 14;
          for (let i = 0; i < puffCount; i++) {
            const ang = (i / puffCount) * Math.PI * 2 + (i % 3) * 0.25;
            const spread = (i % 2 === 0 ? 48 : 112) * Math.min(1, burstAge * 2.2);
            const lr = Math.min(1, burstAge / (0.68 + (i % 4) * 0.12));
            if (lr >= 1) continue;
            const frameIdx = Math.min(expSet.puffCanvases.length - 1, Math.floor(lr * expSet.puffCanvases.length));
            const sz = Math.round((i % 2 === 0 ? 110 : 78) * (0.75 + lr * 0.4));
            const px = Math.round(W * 0.5 + Math.cos(ang) * spread - sz * 0.5);
            const py = Math.round(H * 0.5 + Math.sin(ang) * spread * 0.78 - sz * 0.5);
            ctx.globalAlpha = lr > 0.7 ? Math.max(0, (1 - lr) / 0.3) : 1;
            ctx.drawImage(expSet.puffCanvases[frameIdx], px, py, sz, sz);
          }
          const spCount = 32;
          for (let i = 0; i < spCount; i++) {
            const ang = (i / spCount) * Math.PI * 2 + (i % 5) * 0.14;
            const spd = 190 + (i % 6) * 78;
            const life = 0.65 + (i % 4) * 0.14;
            if (burstAge >= life) continue;
            const lr = burstAge / life;
            const sprite =
              i % 5 === 0
                ? expSet.speckleWhiteCanvas
                : expSet.speckleDarkCanvases[i % expSet.speckleDarkCanvases.length];
            const sz = Math.round((i % 3 === 0 ? 32 : 22) * (1 - lr * 0.4));
            const sx = Math.round(W * 0.5 + Math.cos(ang) * spd * burstAge - sz * 0.5);
            const sy = Math.round(H * 0.5 + Math.sin(ang) * spd * burstAge - sz * 0.5);
            ctx.globalAlpha = lr > 0.65 ? Math.max(0, (1 - lr) / 0.35) : 1;
            ctx.drawImage(sprite, sx, sy, sz, sz);
          }
          ctx.globalAlpha = 1;
        }

        // Update & draw concentric falling TNT blocks hitting ground then waiting 1.5s before detonation (NO freeze, NO text!)
        const tnts = tntsRef.current;
        if (tntSpawnedRef.current) {
          for (let i = 0; i < tnts.length; i++) {
            const t = tnts[i];
            if (t.delay > 0) {
              t.delay -= dt;
              continue;
            }
            if (t.y <= t.minY + 0.5) {
              t.y = t.minY;
              t.vy = 0;
              const lockFriction = Math.exp(-26 * dt);
              t.vx *= lockFriction;
              t.vz *= lockFriction;
              t.x += t.vx * dt;
              t.z += t.vz * dt;
              if (Math.abs(t.vx) < 0.75 && Math.abs(t.vz) < 0.75) {
                t.vx = 0;
                t.vy = 0;
                t.vz = 0;
              }
            } else {
              const alt = Math.max(0, t.y - t.minY);
              const airDrag = Math.exp(-t.drag * dt);
              t.vx *= airDrag;
              t.vz *= airDrag;
              const fallT = Math.min(1, Math.max(0, 1 - alt / 220));
              const gravScale = 0.90 + fallT * 0.95;
              const airVertDrag = Math.exp(-0.35 * dt);
              t.vy = (t.vy - t.grav * gravScale * dt) * airVertDrag;
              if (alt <= 10) {
                const landingFriction = Math.exp(-16 * dt);
                t.vx *= landingFriction;
                t.vz *= landingFriction;
              }
              t.x += t.vx * dt;
              t.z += t.vz * dt;
              t.y = Math.max(t.minY, t.y + t.vy * dt);
              if (t.y <= t.minY + 0.5) {
                t.y = t.minY;
                t.vy = 0;
                const touchFriction = Math.exp(-26 * dt);
                t.vx *= touchFriction;
                t.vz *= touchFriction;
                if (Math.abs(t.vx) < 0.75 && Math.abs(t.vz) < 0.75) {
                  t.vx = 0;
                  t.vy = 0;
                  t.vz = 0;
                }
              }
            }
          }

          // After rings land on ground (~0.75s), wait 1.5s with accelerating primed white blink before detonation
          const ringElapsed = elapsed - CUTSCENE_TIMING.apexBurstSec;
          const groundWaitT =
            ringElapsed >= CUTSCENE_TIMING.tntFallSec
              ? Math.min(1, (ringElapsed - CUTSCENE_TIMING.tntFallSec) / CUTSCENE_TIMING.tntGroundWaitSec)
              : 0;
          const ringBlinkFreq = 3 + groundWaitT * 9;
          const ringFlash =
            ringElapsed >= CUTSCENE_TIMING.tntFallSec && Math.sin(groundWaitT * ringBlinkFreq * Math.PI * 2) > 0;

          if (!tnt3dReadyRef.current) {
            const sorted = tnts
              .map((t) => ({ t, d: t.y }))
              .sort((a, b) => b.d - a.d);
            for (let i = 0; i < sorted.length; i++) {
              const { t } = sorted[i];
              if (t.delay > 0) continue;
              drawTNT3D(ctx, cam, W, H, t.x, t.y, t.z, t.h, ringFlash);
            }
          }
        }

      }

      // ---------- ACT 4–6: Heavy Shake + Long White Flash -> 3D Thermal Mushroom -> Pitch Black -> Fade Back In ----------
      else if (stage === 'explosion' || stage === 'emp-blackout' || stage === 'aftermath') {
        const isExplosion = stage === 'explosion';
        const isBlackout = stage === 'emp-blackout';
        const isFadeIn = stage === 'aftermath';

        // Heavy sustained screen shake during detonation & white flash
        if (isExplosion) {
          shakeRef.current = Math.max(0, shakeRef.current - dt * 22);
        } else {
          shakeRef.current = 0;
        }

        if (shakeRef.current > 0.2) {
          ctx.translate((Math.random() - 0.5) * shakeRef.current, (Math.random() - 0.5) * shakeRef.current);
        }

        const cam: Cam3D = { x: 0, y: 26, z: -290, yaw: 0, p: 0.24 };
        // Scale mushroom cloud growth so it fully rises, billows, glows, cools, and dissipates by song 35.0s
        const blastT = isExplosion ? Math.max(0, elapsed - 0.1) * 1.15 : isBlackout ? 6.325 + elapsed : 7.675 + elapsed;
        const fadeStep = isFadeIn ? 0 : isBlackout ? Math.max(0, 1 - elapsed / (CUTSCENE_TIMING.blackoutMs / 1000)) : 1;

        // Radiant atmospheric fireball glow behind the 3D mushroom cloud
        const coreCenter = proj3D(0, 56, 0, cam, W, H);
        const glowX = coreCenter ? coreCenter.x : W * 0.5;
        const glowY = coreCenter ? coreCenter.y : H * 0.58;
        const glowRadius = Math.max(W, H) * (0.42 + Math.min(0.5, blastT * 0.12));
        const glowAlpha = Math.max(0, (1 - Math.max(0, (blastT - 1.6) / 4.2)) * fadeStep);
        if (glowAlpha > 0.01) {
          const blastGlow = ctx.createRadialGradient(glowX, glowY, 0, glowX, glowY, glowRadius);
          blastGlow.addColorStop(0, `rgba(255, 254, 232, ${(0.82 * glowAlpha).toFixed(3)})`);
          blastGlow.addColorStop(0.18, `rgba(253, 224, 71, ${(0.62 * glowAlpha).toFixed(3)})`);
          blastGlow.addColorStop(0.42, `rgba(249, 115, 22, ${(0.38 * glowAlpha).toFixed(3)})`);
          blastGlow.addColorStop(0.7, `rgba(185, 28, 28, ${(0.18 * glowAlpha).toFixed(3)})`);
          blastGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = blastGlow;
          ctx.fillRect(0, 0, W, H);
        }

        // Expanding glowing spherical shockwave halo bursting across the viewport
        if (blastT > 0 && blastT < 2.6) {
          const domeT = blastT / 2.6;
          const domeR = Math.max(W, H) * (0.08 + Math.pow(domeT, 0.72) * 0.92);
          const domeAlpha = Math.max(0, (1 - domeT) * 0.82 * fadeStep);
          ctx.save();
          ctx.strokeStyle = `rgba(255, 244, 196, ${(domeAlpha * 0.45).toFixed(3)})`;
          ctx.lineWidth = Math.max(6, 26 * (1 - domeT));
          ctx.shadowColor = 'rgba(251, 146, 60, 0.95)';
          ctx.shadowBlur = 28;
          ctx.beginPath();
          ctx.arc(glowX, glowY, domeR, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = `rgba(255, 255, 255, ${(domeAlpha * 0.92).toFixed(3)})`;
          ctx.lineWidth = Math.max(2, 6 * (1 - domeT));
          ctx.beginPath();
          ctx.arc(glowX, glowY, domeR, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        // Ground shockwave rings with radiant golden-white glow
        wavesRef.current = wavesRef.current.filter((sw) => {
          sw.r += sw.spd * dt;
          sw.a -= 0.36 * dt;
          return sw.a > 0;
        });
        for (const sw of wavesRef.current) {
          const ringAlpha = sw.a * fadeStep;
          if (ringAlpha <= 0.01) continue;
          ctx.save();
          ctx.beginPath();
          for (let k = 0; k <= 56; k++) {
            const a = (k / 56) * Math.PI * 2;
            const pt = proj3D(sw.x + Math.cos(a) * sw.r, 4, sw.z + Math.sin(a) * sw.r, cam, W, H);
            if (pt) {
              if (k === 0) ctx.moveTo(pt.x, pt.y);
              else ctx.lineTo(pt.x, pt.y);
            }
          }
          // Soft outer thermal glow ring
          ctx.shadowColor = 'rgba(253, 224, 71, 0.95)';
          ctx.shadowBlur = 22;
          ctx.strokeStyle = `rgba(251, 146, 60, ${(ringAlpha * 0.52).toFixed(3)})`;
          ctx.lineWidth = sw.w * 2.8;
          ctx.stroke();
          // Bright crisp white-hot pressure wave core
          ctx.strokeStyle = `rgba(255, 252, 235, ${ringAlpha.toFixed(3)})`;
          ctx.lineWidth = sw.w;
          ctx.stroke();
          ctx.restore();
        }

        // Update 3D volumetric thermal mushroom cubes
        const cubes = nukeCubesRef.current;
        const drawList: Array<{ c: NukeCube; d: number }> = [];
        for (let i = 0; i < cubes.length; i++) {
          const c = cubes[i];
          const age = blastT - c.del;
          if (age < 0 || age >= c.life) {
            c.h = 0;
            continue;
          }
          if (!c.on) {
            c.on = true;
            c.x = c.sx;
            c.y = c.sy;
            c.z = c.sz;
          }
          c.h = c.th * easeBack(age / c.gd) + Math.max(0, age - c.gd) * c.exp;
          c.vx *= 0.965;
          c.vz *= 0.965;
          c.vy *= 0.972;
          if (c.role === 'cp' && age > 0.7 && Math.hypot(c.x, c.z) > 42) {
            c.vy -= 22 * dt;
          }
          c.x += c.vx * dt;
          c.y += c.vy * dt;
          c.z += c.vz * dt;
          c.heat = Math.max(0.02, c.ih - age * c.cool);
          const lr = 1 - age / c.life;
          c.a = (lr < 0.25 ? lr / 0.25 : c.role === 'rg' ? 0.85 : 1) * fadeStep;
          if (c.h > 0.2 && c.a > 0.02) {
            const p = proj3D(c.x, c.y, c.z, cam, W, H);
            if (p) drawList.push({ c, d: p.d });
          }
        }

        drawList.sort((a, b) => b.d - a.d);
        for (let i = 0; i < drawList.length; i++) {
          const o = drawList[i].c;
          const sk =
            o.heat > 0.55
              ? `rgba(255,240,180,${(o.a * 0.35).toFixed(2)})`
              : `rgba(15,23,42,${(o.a * 0.16).toFixed(2)})`;
          if (o.heat > 0.58 && o.a > 0.25) {
            ctx.shadowColor = o.heat > 0.78 ? 'rgba(255, 247, 173, 0.75)' : 'rgba(249, 115, 22, 0.55)';
            ctx.shadowBlur = 16;
          } else {
            ctx.shadowBlur = 0;
          }
          drawCube3D(ctx, cam, W, H, o.x, o.y, o.z, o.h, thermPal(o.heat, o.a), sk);
        }
        ctx.shadowBlur = 0;

        // Long pure WHITE detonation flash holding solid white before revealing the mushroom cloud
        if (isExplosion) {
          const hold = CUTSCENE_TIMING.whiteFlashHoldSec;
          const fade = CUTSCENE_TIMING.whiteFlashFadeSec;
          const whiteAlpha =
            elapsed < hold ? 1 : elapsed < hold + fade ? 1 - (elapsed - hold) / fade : 0;
          if (whiteAlpha > 0.01) {
            ctx.fillStyle = `rgba(255, 255, 255, ${whiteAlpha.toFixed(3)})`;
            ctx.fillRect(0, 0, W, H);
          }
        }

        // Everything fades smoothly to solid pitch black, then fades back in to reveal cleared UI
        if (isBlackout) {
          const blackAlpha = Math.min(1, elapsed / 0.45);
          ctx.fillStyle = `rgba(0, 0, 0, ${blackAlpha.toFixed(3)})`;
          ctx.fillRect(0, 0, W, H);
        } else if (isFadeIn) {
          const blackAlpha = Math.max(0, 1 - elapsed / (CUTSCENE_TIMING.fadeInMs / 1000));
          if (blackAlpha > 0.01) {
            ctx.fillStyle = `rgba(0, 0, 0, ${blackAlpha.toFixed(3)})`;
            ctx.fillRect(0, 0, W, H);
          }
        }
      }

      ctx.restore();
      rafRef.current = requestAnimationFrame(frame);
    };

    rafRef.current = requestAnimationFrame(frame);
    return () => {
      if (rafRef.current !== undefined) cancelAnimationFrame(rafRef.current);
    };
  }, [stage]);

  return (
    <div
      className={`fixed inset-0 z-[9999] overflow-hidden pointer-events-none transition-opacity duration-300 ${
        stage === 'idle' ? 'opacity-0' : 'opacity-100'
      }`}
    >
      <canvas ref={canvasRef} className="w-full h-full block pixel-canvas" />
      {stage === 'missile' && (
        <WemmbuElytraWebGLCanvas
          key="wemmbu-side"
          mode="side"
          delaySec={CUTSCENE_TIMING.pass1DelaySec}
          durationSec={CUTSCENE_TIMING.pass1FlySec}
        />
      )}
      {stage === 'tnt-rain' && (
        <>
          <MinecraftTnt3DCanvas
            key="minecraft-tnt-3d"
            tntsRef={tntsRef}
            stageStartRef={stageStartRef}
            readyRef={tnt3dReadyRef}
          />
          <WemmbuElytraWebGLCanvas
            key="wemmbu-bottom"
            mode="bottom"
            delaySec={CUTSCENE_TIMING.pass2DelaySec}
            durationSec={CUTSCENE_TIMING.pass2FlySec}
          />
        </>
      )}
    </div>
  );
};

// --- UnlimitedVoidBackground (Theme: ??? / JJK Hollow Purple + Domain Glass Shatter) ---
export type HollowPurplePhase = 'idle' | 'active' | 'nuke' | 'restoring';

export const HOLLOW_PURPLE_AUDIO_URL = "/asset/Gojo's%20maximum%20hollow%20purple%20-%20Hexal.mp3";

export const HOLLOW_PURPLE_TIMELINE = {
  mergeTime: 16.45,
  blastTime: 18.0,
  flashEnd: 19.0,
  vortexStart: 18.85,
  vortexDuration: 2.4,
  restoreTime: 26.0,
  idleTime: 26.85,
} as const;

interface GlassShard {
  cx: number;
  cy: number;
  pts: Array<{ x: number; y: number }>;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vRot: number;
  tilt: number;
  vTilt: number;
  alpha: number;
  tint: string;
  glint: number;
}

interface UnlimitedVoidBackgroundProps {
  hollowTrigger?: number;
  onPhaseChange?: (phase: HollowPurplePhase) => void;
  onClearComplete?: () => void;
  audioRef?: React.RefObject<HTMLAudioElement | null>;
  lite?: boolean;
}

function voidHash2D(x: number, y: number, seed: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

function voidValueNoise2D(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = voidHash2D(ix, iy, seed);
  const b = voidHash2D(ix + 1, iy, seed);
  const c = voidHash2D(ix, iy + 1, seed);
  const d = voidHash2D(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function voidFbm2D(x: number, y: number, seed: number): number {
  let v = 0;
  let amp = 0.5;
  for (let i = 0; i < 4; i++) {
    v += amp * voidValueNoise2D(x, y, seed + i * 13);
    x *= 2.05;
    y *= 2.05;
    amp *= 0.5;
  }
  return v;
}

function createVoidInkStamp(size: number, seed: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  const imgData = ctx.createImageData(size, size);
  const data = imgData.data;
  const half = size * 0.5;

  const centers = [
    { x: half, y: half, rad: size * 0.22 },
    { x: half + (voidHash2D(1, 2, seed) - 0.5) * size * 0.22, y: half + (voidHash2D(2, 3, seed) - 0.5) * size * 0.22, rad: size * 0.16 },
    { x: half + (voidHash2D(3, 4, seed) - 0.5) * size * 0.26, y: half + (voidHash2D(4, 5, seed) - 0.5) * size * 0.26, rad: size * 0.14 },
    { x: half + (voidHash2D(5, 6, seed) - 0.5) * size * 0.30, y: half + (voidHash2D(6, 7, seed) - 0.5) * size * 0.30, rad: size * 0.11 },
    { x: half + (voidHash2D(7, 8, seed) - 0.5) * size * 0.34, y: half + (voidHash2D(8, 9, seed) - 0.5) * size * 0.34, rad: size * 0.09 },
  ];

  const pxScale = 240 / size;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let density = 0;
      for (let k = 0; k < centers.length; k++) {
        const dx = x - centers[k].x;
        const dy = y - centers[k].y;
        const val = Math.max(0, 1.0 - Math.sqrt(dx * dx + dy * dy) / centers[k].rad);
        if (val > density) density = val;
      }
      if (density <= 0.02) continue;

      const nx = x * pxScale;
      const ny = y * pxScale;
      const macroNoise = voidFbm2D(nx * 0.025, ny * 0.025, seed);
      const microGrain = voidHash2D(nx * 0.7, ny * 0.7, seed + 99);
      const sprayNoise = voidValueNoise2D(nx * 0.14, ny * 0.14, seed + 41);
      const field = density * 1.15 + (macroNoise - 0.48) * 0.65 + (sprayNoise - 0.5) * 0.25;

      let alpha = 0;
      if (field > 0.53) {
        alpha = 255;
      } else if (field > 0.41 && microGrain > (0.53 - field) * 6.0) {
        alpha = Math.floor(195 + microGrain * 60);
      }

      if (alpha > 0) {
        const idx = (y * size + x) * 4;
        data[idx] = 255;
        data[idx + 1] = 255;
        data[idx + 2] = 255;
        data[idx + 3] = alpha;
      }
    }
  }
  ctx.putImageData(imgData, 0, 0);

  ctx.strokeStyle = '#ffffff';
  ctx.fillStyle = '#ffffff';
  for (let s = 0; s < 36; s++) {
    const ang = (Math.random() - 0.45) * 1.6;
    const dist = size * 0.18 + Math.random() * size * 0.25;
    const sx = half + Math.cos(ang) * dist;
    const sy = half + Math.sin(ang) * dist;
    const len = 4 + Math.random() * (size * 0.065);
    ctx.lineWidth = 0.7 + Math.random() * 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + Math.cos(ang) * len, sy + Math.sin(ang) * len);
    ctx.stroke();
  }
  return c;
}

function createVoidDryBrush(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  const imgData = ctx.createImageData(w, h);
  const data = imgData.data;

  const angle = -0.38;
  const cosA = Math.cos(-angle);
  const sinA = Math.sin(-angle);
  const halfW = w * 0.5;
  const halfH = h * 0.5;
  const strokeLen = w * 0.48;

  const pxScale = 620 / w;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = x - halfW;
      const dy = y - halfH;
      const rx = dx * cosA - dy * sinA;
      const ry = dx * sinA + dy * cosA;
      if (Math.abs(rx) > strokeLen) continue;

      const t = (rx + strokeLen) / (strokeLen * 2);
      const leftTaper = Math.min(1, Math.max(0, t / 0.28));
      const rightTaper = Math.min(1, Math.max(0, (1 - t) / 0.22));
      const smoothLeftTaper = leftTaper * leftTaper * (3 - 2 * leftTaper);
      const smoothRightTaper = rightTaper * rightTaper * (3 - 2 * rightTaper);
      const halfThickness = smoothLeftTaper * (0.35 + smoothRightTaper * 0.65) * (0.22 + Math.pow(t, 0.85) * 0.78) * (h * 0.066);
      if (halfThickness <= 0.4) continue;

      const distY = Math.abs(ry) / halfThickness;
      if (distY > 1.15) continue;

      const nrx = rx * pxScale;
      const nry = ry * pxScale;
      const bristleFreq = voidValueNoise2D(nrx * 0.018, nry * 0.55, 17);
      const edgeNoise = voidFbm2D(nrx * 0.035, nry * 0.06, 29);
      const grain = voidHash2D(x * 0.85, y * 0.85, 53);
      const density = (1.08 - distY) + (edgeNoise - 0.46) * 0.52 + (bristleFreq - 0.5) * 0.36;

      let alpha = 0;
      if (density > 0.55) {
        alpha = 255;
      } else if (density > 0.44 && grain > (0.55 - density) * 5.0) {
        alpha = 235;
      }

      if (alpha > 0) {
        const idx = (y * w + x) * 4;
        data[idx] = 255;
        data[idx + 1] = 255;
        data[idx + 2] = 255;
        data[idx + 3] = alpha;
      }
    }
  }
  ctx.putImageData(imgData, 0, 0);

  ctx.save();
  ctx.translate(halfW, halfH);
  ctx.rotate(angle);
  ctx.fillStyle = '#ffffff';
  for (let s = 0; s < 22; s++) {
    const sx = -strokeLen * 0.52 + (Math.random() - 0.35) * (w * 0.14);
    const sy = (Math.random() - 0.5) * (h * 0.065);
    const slen = (w * 0.035) + Math.random() * (w * 0.09);
    const hw = 0.4 + Math.random() * 0.9;
    ctx.beginPath();
    ctx.moveTo(sx, sy - hw);
    ctx.lineTo(sx - slen, sy + (Math.random() - 0.5) * 1.8);
    ctx.lineTo(sx, sy + hw);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  return c;
}

function buildDomainGlassShards(w: number, h: number): GlassShard[] {
  const cx = w * 0.5;
  const cy = h * 0.5;
  const maxR = Math.hypot(cx, cy) * 1.15;
  const rings = 5;
  const sectors = 20;
  const grid: Array<Array<{ x: number; y: number }>> = [];

  for (let rIdx = 0; rIdx <= rings; rIdx++) {
    const row: Array<{ x: number; y: number }> = [];
    const baseFrac = rIdx === 0 ? 0.0 : Math.pow(rIdx / rings, 1.08);
    const baseR = baseFrac * maxR;
    for (let sIdx = 0; sIdx < sectors; sIdx++) {
      if (rIdx === 0) {
        row.push({ x: cx, y: cy });
        continue;
      }
      const jitterR = rIdx === rings ? 0 : (Math.random() - 0.5) * (maxR / rings) * 0.42;
      const baseAng = (sIdx / sectors) * Math.PI * 2;
      const jitterAng = (Math.random() - 0.5) * ((Math.PI * 2) / sectors) * 0.38;
      const rr = Math.max(12, baseR + jitterR);
      const ang = baseAng + jitterAng;
      row.push({ x: cx + Math.cos(ang) * rr, y: cy + Math.sin(ang) * rr });
    }
    grid.push(row);
  }

  const tints = [
    'rgba(186, 230, 253, 0.24)',
    'rgba(125, 211, 252, 0.22)',
    'rgba(224, 242, 254, 0.18)',
    'rgba(56, 189, 248, 0.16)',
  ];
  const shards: GlassShard[] = [];

  for (let rIdx = 0; rIdx < rings; rIdx++) {
    for (let sIdx = 0; sIdx < sectors; sIdx++) {
      const sNext = (sIdx + 1) % sectors;
      const p00 = grid[rIdx][sIdx];
      const p01 = grid[rIdx][sNext];
      const p10 = grid[rIdx + 1][sIdx];
      const p11 = grid[rIdx + 1][sNext];

      const rawPolys = rIdx === 0 ? [[p00, p10, p11]] : [[p00, p10, p11, p01]];
      for (const poly of rawPolys) {
        let sx = 0;
        let sy = 0;
        for (const pt of poly) {
          sx += pt.x;
          sy += pt.y;
        }
        const pcx = sx / poly.length;
        const pcy = sy / poly.length;
        const dx = pcx - cx;
        const dy = pcy - cy;
        const dist = Math.hypot(dx, dy) || 1;
        const dirX = dx / dist;
        const dirY = dy / dist;
        const distBoost = 1.15 - Math.min(0.65, dist / maxR);
        const speed = (280 + Math.random() * 580) * distBoost;

        shards.push({
          cx: pcx,
          cy: pcy,
          pts: poly,
          x: 0,
          y: 0,
          vx: dirX * speed + (Math.random() - 0.5) * 140,
          vy: dirY * speed - 60 - Math.random() * 110,
          rot: 0,
          vRot: (Math.random() - 0.5) * 5.8,
          tilt: 0,
          vTilt: (Math.random() - 0.5) * 4.5,
          alpha: 1,
          tint: tints[(rIdx + sIdx) % tints.length],
          glint: 0.45 + Math.random() * 0.55,
        });
      }
    }
  }
  return shards;
}

function getHollowOrbPositions(seqTime: number) {
  const startHalfDist = 0.5;
  const mergeTime = HOLLOW_PURPLE_TIMELINE.mergeTime;
  let bx = -startHalfDist;
  let by = 0.0;
  let rx = startHalfDist;
  let ry = 0.0;

  if (seqTime < 1.0) {
    const t = Math.min(Math.max(seqTime / 0.72, 0.0), 1.0);
    const ease = 1.0 - Math.pow(1.0 - t, 3.2);
    by = -0.88 * (1.0 - ease);
    ry = -0.88;
  } else if (seqTime < 2.0) {
    bx = -startHalfDist;
    by = 0.0;
    const t = Math.min(Math.max((seqTime - 1.0) / 0.72, 0.0), 1.0);
    const ease = 1.0 - Math.pow(1.0 - t, 3.2);
    rx = startHalfDist;
    ry = -0.88 * (1.0 - ease);
  } else if (seqTime <= mergeTime + 0.05) {
    const t = Math.min(Math.max((seqTime - 2.0) / (mergeTime - 2.0), 0.0), 1.0);
    const distEase = 0.42 * Math.pow(t, 1.25) + 0.58 * Math.pow(t, 2.5);
    const curDist = startHalfDist * (1.0 - distEase);
    const theta = 3.2 * Math.pow(t, 1.35) + (24.0 * Math.PI - 3.2) * Math.pow(t, 3.4);
    rx = Math.cos(theta) * curDist;
    ry = Math.sin(theta) * curDist;
    bx = -rx;
    by = -ry;
  } else {
    bx = 0;
    by = 0;
    rx = 0;
    ry = 0;
  }
  return { bx, by, rx, ry };
}

export const UnlimitedVoidBackground: React.FC<UnlimitedVoidBackgroundProps> = ({
  hollowTrigger = 0,
  onPhaseChange,
  onClearComplete,
  audioRef,
  lite = false,
}) => {
  const voidGlCanvasRef = useRef<HTMLCanvasElement>(null);
  const voidInkCanvasRef = useRef<HTMLCanvasElement>(null);
  const hollowGlCanvasRef = useRef<HTMLCanvasElement>(null);
  const shatterCanvasRef = useRef<HTMLCanvasElement>(null);

  const onPhaseChangeRef = useRef(onPhaseChange);
  onPhaseChangeRef.current = onPhaseChange;
  const onClearCompleteRef = useRef(onClearComplete);
  onClearCompleteRef.current = onClearComplete;
  const audioRefStable = useRef(audioRef);
  audioRefStable.current = audioRef;

  const domainStartRef = useRef<number>(typeof performance !== 'undefined' ? performance.now() : 0);
  const domainHiddenRef = useRef<boolean>(false);

  const seqRef = useRef<{
    active: boolean;
    startTime: number;
    bufferingStartNow: number;
    audioLocked: boolean;
    maxSeqTime: number;
    nukeTriggered: boolean;
    restoreTriggered: boolean;
    lastPhase: HollowPurplePhase;
    shards: GlassShard[];
    snapshot: HTMLCanvasElement | null;
    prevNow: number;
  }>({
    active: false,
    startTime: 0,
    bufferingStartNow: 0,
    audioLocked: false,
    maxSeqTime: 0,
    nukeTriggered: false,
    restoreTriggered: false,
    lastPhase: 'idle',
    shards: [],
    snapshot: null,
    prevNow: 0,
  });

  const lastSeenTriggerRef = useRef<number>(hollowTrigger);

  // Trigger Hollow Purple delete sequence strictly when hollowTrigger increments after mount
  useEffect(() => {
    if (hollowTrigger <= 0 || hollowTrigger === lastSeenTriggerRef.current) {
      lastSeenTriggerRef.current = hollowTrigger;
      return;
    }
    lastSeenTriggerRef.current = hollowTrigger;
    const now = performance.now();
    seqRef.current = {
      active: true,
      startTime: now,
      bufferingStartNow: now,
      audioLocked: false,
      maxSeqTime: 0,
      nukeTriggered: false,
      restoreTriggered: false,
      lastPhase: 'active',
      shards: [],
      snapshot: null,
      prevNow: now,
    };
    domainHiddenRef.current = false;
    onPhaseChangeRef.current?.('active');
  }, [hollowTrigger]);

  // Layer 1 & 2: Unlimited Void domain WebGL shader + 2D white ink brush stamps
  useEffect(() => {
    const glCanvas = voidGlCanvasRef.current;
    const inkCanvas = voidInkCanvasRef.current;
    if (!glCanvas || !inkCanvas) return;
    const inkCtx = inkCanvas.getContext('2d');
    if (!inkCtx) return;

    const gl = glCanvas.getContext('webgl', {
      antialias: false,
      preserveDrawingBuffer: true,
    });

    const vsSource = `
      attribute vec2 aPosition;
      varying vec2 vUv;
      void main() {
        vUv = aPosition * 0.5 + 0.5;
        gl_Position = vec4(aPosition, 0.0, 1.0);
      }
    `;

    const fsSource = `
      precision mediump float;
      uniform float uTime;
      uniform vec2 uResolution;
      uniform float uBhScale;
      uniform float uBhTwist;
      uniform float uDustReveal;
      varying vec2 vUv;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float smoothNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.87758, 0.47942, -0.47942, 0.87758);
        for (int i = 0; i < 3; i++) {
          v += a * smoothNoise(p);
          p = rot * p * 2.04 + vec2(1.7, 9.2);
          a *= 0.5;
        }
        return v;
      }

      float silkyFlow(vec2 p, float t) {
        vec2 q = vec2(
          fbm(p + vec2(0.0, 0.0) + t * 0.03),
          fbm(p + vec2(4.2, 1.8) - t * 0.025)
        );
        vec2 r = vec2(
          fbm(p + 2.4 * q + vec2(1.7, 9.2) + t * 0.045),
          fbm(p + 2.4 * q + vec2(8.3, 2.8) - t * 0.035)
        );
        return fbm(p + 2.0 * r);
      }

      void main() {
        float aspectRatio = uResolution.x / max(uResolution.y, 1.0);
        vec2 p = vec2((vUv.x - 0.5) * aspectRatio, vUv.y - 0.5);
        vec2 bhCenter = vec2(-0.115 * aspectRatio, -0.02);
        vec2 d = p - bhCenter;
        float r = length(d);
        float ang = atan(d.y, d.x);

        vec3 col = vec3(0.014, 0.028, 0.048);

        float dustRadiusMask = 1.0 - smoothstep(uDustReveal * 1.55 - 0.35, uDustReveal * 1.55 + 0.35, r);
        float horizontalBand = exp(-pow((d.y - sin(d.x * 1.3) * 0.022) * 6.5, 2.0));
        float mistMask = horizontalBand * dustRadiusMask * uDustReveal;
        if (mistMask > 0.008) {
          float smokeBase = silkyFlow(p * 2.5 - vec2(uTime * 0.04, 0.0), uTime);
          float smokeFine = fbm(p * 7.2 + vec2(-uTime * 0.07, uTime * 0.025));
          float mistDensity = mistMask * pow(smokeBase, 1.2) * (0.65 + 0.55 * smokeFine);
          vec3 mistColor = mix(vec3(0.11, 0.24, 0.36), vec3(0.52, 0.70, 0.84), smoothstep(0.25, 0.78, smokeBase));
          col += mistColor * mistDensity * 1.35;
        }

        float scale = max(0.001, uBhScale);
        float rNorm = r / scale;

        float introFade = 1.0 - smoothstep(0.62, 1.0, uBhScale);
        if (introFade > 0.001) {
          float vortexArms = 0.5 + 0.5 * cos(ang * 3.0 + r * 20.0 - uBhTwist * 2.5);
          float vortexArms2 = 0.5 + 0.5 * sin(ang * 2.0 - r * 14.0 - uBhTwist * 1.9);
          float vortexEnvelope = exp(-r * 4.6) * smoothstep(0.01, 0.12, r);
          float coreGlow = exp(-r * 13.5);
          vec3 vortexCol = vec3(0.32, 0.68, 0.96) * pow(vortexArms, 1.9) * vortexEnvelope * 1.75
                         + vec3(0.82, 0.94, 1.0) * pow(vortexArms2, 2.6) * vortexEnvelope * 1.4
                         + vec3(0.62, 0.88, 1.0) * coreGlow * 1.45;
          col += vortexCol * introFade;
        }

        float coreRadius = 0.192 * scale;
        float outerBoundary = 0.465 * scale;

        float innerFade = smoothstep(coreRadius - 0.004, coreRadius + 0.015 * scale, r);
        float outerFade = 1.0 - smoothstep(coreRadius + 0.10 * scale, outerBoundary, r);
        float diskMask = innerFade * outerFade * smoothstep(0.08, 0.45, uBhScale);

        if (diskMask > 0.003) {
          float spiral = ang + 3.8 / (rNorm + 0.08) - uTime * 0.48 - uBhTwist;
          vec2 flowCoord = vec2(rNorm * 9.5 - uTime * 0.20, sin(spiral) * 1.7 + cos(spiral) * 1.7);
          float silkSwirl = silkyFlow(flowCoord, uTime * 0.3);

          float silkWaves = 0.5 + 0.5 * sin(rNorm * 38.0 - uTime * 0.95 - uBhTwist * 1.5 + silkSwirl * 5.2);
          float combinedSilk = mix(silkSwirl, silkWaves, 0.52);

          vec3 deepSteel = vec3(0.07, 0.18, 0.29);
          vec3 iceBlue = vec3(0.32, 0.52, 0.68);
          vec3 brightIce = vec3(0.86, 0.93, 0.99);

          vec3 diskCol = mix(deepSteel, iceBlue, smoothstep(0.15, 0.50, combinedSilk));
          diskCol = mix(diskCol, brightIce, smoothstep(0.50, 0.86, combinedSilk) * 0.92);

          float ringInner = exp(-abs(rNorm - 0.275) * 80.0 * scale) * (0.5 + 0.5 * sin(ang * 2.0 - uTime * 0.4 - uBhTwist));
          float ringMid = exp(-abs(rNorm - 0.365) * 72.0 * scale) * (0.55 + 0.45 * cos(ang * 2.0 + uTime * 0.3 - uBhTwist * 0.8));
          float ringOuter = exp(-abs(rNorm - 0.445) * 78.0 * scale) * (0.65 + 0.35 * sin(ang - uTime * 0.2 - uBhTwist * 0.5));
          float shells = (ringInner * 0.72 + ringMid * 0.78 + ringOuter * 0.85);

          col += (diskCol * (0.62 + 0.72 * combinedSilk) + brightIce * shells) * diskMask;
        }

        float outerGlow = exp(-max(0.0, r - 0.41 * scale) * 8.5) * 0.237 * uDustReveal;
        col += vec3(0.18, 0.38, 0.56) * outerGlow;

        float insideCore = 1.0 - smoothstep(coreRadius - 0.003, coreRadius + 0.002, r);
        float innerWeakBlue = smoothstep(coreRadius * 0.72, coreRadius * 0.99, r) * insideCore;
        vec3 coreColor = vec3(0.06, 0.16, 0.28) * pow(innerWeakBlue, 1.9) * 0.85;

        col = mix(col, coreColor, insideCore * smoothstep(0.08, 0.34, uBhScale));

        float horizonRim = exp(-abs(r - coreRadius) * 145.0) * smoothstep(0.08, 0.40, uBhScale);
        col += vec3(0.78, 0.92, 1.0) * horizonRim * 1.12;

        gl_FragColor = vec4(col, 1.0);
      }
    `;

    let program: WebGLProgram | null = null;
    let uTimeLoc: WebGLUniformLocation | null = null;
    let uResLoc: WebGLUniformLocation | null = null;
    let uBhScaleLoc: WebGLUniformLocation | null = null;
    let uBhTwistLoc: WebGLUniformLocation | null = null;
    let uDustLoc: WebGLUniformLocation | null = null;
    let quadBuffer: WebGLBuffer | null = null;
    let vs: WebGLShader | null = null;
    let fs: WebGLShader | null = null;
    let webglReady = false;

    const compileShader = (type: number, source: string) => {
      if (!gl) return null;
      const shader = gl.createShader(type);
      if (!shader) return null;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        gl.deleteShader(shader);
        return null;
      }
      return shader;
    };

    if (gl) {
      vs = compileShader(gl.VERTEX_SHADER, vsSource);
      fs = compileShader(gl.FRAGMENT_SHADER, fsSource);
      if (vs && fs) {
        program = gl.createProgram();
        if (program) {
          gl.attachShader(program, vs);
          gl.attachShader(program, fs);
          gl.linkProgram(program);
          if (gl.getProgramParameter(program, gl.LINK_STATUS)) {
            gl.useProgram(program);
            quadBuffer = gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
            gl.bufferData(
              gl.ARRAY_BUFFER,
              new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
              gl.STATIC_DRAW
            );
            const aPosLoc = gl.getAttribLocation(program, 'aPosition');
            gl.enableVertexAttribArray(aPosLoc);
            gl.vertexAttribPointer(aPosLoc, 2, gl.FLOAT, false, 0, 0);
            uTimeLoc = gl.getUniformLocation(program, 'uTime');
            uResLoc = gl.getUniformLocation(program, 'uResolution');
            uBhScaleLoc = gl.getUniformLocation(program, 'uBhScale');
            uBhTwistLoc = gl.getUniformLocation(program, 'uBhTwist');
            uDustLoc = gl.getUniformLocation(program, 'uDustReveal');
            webglReady = true;
          }
        }
      }
    }

    const stampSizeA = lite ? 180 : 240;
    const stampSizeB = lite ? 170 : 220;
    const stampSizeC = lite ? 175 : 230;
    const brushW = lite ? 460 : 620;
    const brushH = lite ? 220 : 300;
    const cacheKey = lite ? 'lite_v4' : 'full_v4';
    const voidStampStore = ((window as unknown as Record<string, unknown>).__voidStampCache ||= {}) as Record<
      string,
      { a: HTMLCanvasElement; b: HTMLCanvasElement; c: HTMLCanvasElement; brush: HTMLCanvasElement }
    >;
    let whiteStampA: HTMLCanvasElement | null = voidStampStore[cacheKey]?.a ?? null;
    let whiteStampB: HTMLCanvasElement | null = voidStampStore[cacheKey]?.b ?? null;
    let whiteStampC: HTMLCanvasElement | null = voidStampStore[cacheKey]?.c ?? null;
    let brushSlashStamp: HTMLCanvasElement | null = voidStampStore[cacheKey]?.brush ?? null;
    let stampsDisposed = false;
    let stampTimerId: number | null = null;

    let width = window.innerWidth || 1280;
    let height = window.innerHeight || 720;
    let longSlashLayer: { img: HTMLCanvasElement; x: number; y: number; scale: number; rot: number; delay: number } | null = null;
    let secondaryInkLayers: Array<{ img: HTMLCanvasElement; x: number; y: number; scale: number; rot: number; delay: number }> = [];
    let bloomSpots: Array<{ x: number; y: number; r: number; delay: number }> = [];
    let orbitParticles: Array<{ angle: number; radius: number; speed: number; size: number; alpha: number; isBlue: boolean }> = [];
    let dustParticles: Array<{ x: number; y: number; vx: number; vy: number; size: number; alpha: number }> = [];
    let sprayParticles: Array<{
      startX: number;
      startY: number;
      x: number;
      y: number;
      vx: number;
      vy: number;
      initVx: number;
      initVy: number;
      driftX: number;
      driftY: number;
      size: number;
      isStreak: boolean;
      alpha: number;
    }> = [];

    const setupSceneLayout = () => {
      const cx = width * (0.5 - 0.115);
      const cy = height * (0.5 + 0.02);
      const corePx = height * 0.192;
      const unit = height / 440;

      orbitParticles = [];
      const orbitCount = lite ? 90 : 180;
      for (let i = 0; i < orbitCount; i++) {
        orbitParticles.push({
          angle: Math.random() * Math.PI * 2,
          radius: corePx * (1.06 + Math.random() * 1.45),
          speed: (0.005 + Math.random() * 0.012) * (Math.random() > 0.2 ? 1 : -0.4),
          size: Math.random() * 2.1 + 0.6,
          alpha: Math.random() * 0.8 + 0.2,
          isBlue: Math.random() > 0.5,
        });
      }

      dustParticles = [];
      const dustCount = lite ? 60 : 120;
      for (let d = 0; d < dustCount; d++) {
        dustParticles.push({
          x: Math.random() * width,
          y: Math.random() * height,
          vx: (Math.random() - 0.3) * 0.4,
          vy: (Math.random() - 0.5) * 0.3,
          size: Math.random() * 1.7 + 0.5,
          alpha: Math.random() * 0.65 + 0.15,
        });
      }

      const sA = 280 / stampSizeA;
      const sB = 260 / stampSizeB;
      const sC = 270 / stampSizeC;
      const sBrush = 860 / brushW;

      if (!whiteStampA || !whiteStampB || !whiteStampC || !brushSlashStamp) {
        longSlashLayer = null;
        secondaryInkLayers = [];
      } else {
        longSlashLayer = {
          img: brushSlashStamp,
          x: width * 0.89,
          y: height * 0.20,
          scale: 0.78 * unit * sBrush,
          rot: 0,
          delay: 1.15,
        };

        const rawSecondary = [
          { img: whiteStampB, x: width * 0.04, y: height * 0.68, scale: 0.76 * unit * sB, rot: -0.35, order: 0 },
          { img: whiteStampA, x: width * 0.11, y: height * 0.94, scale: 0.58 * unit * sA, rot: 0.5, order: 1 },
          { img: whiteStampC, x: width * 0.66, y: height * 0.90, scale: 0.78 * unit * sC, rot: 0.2, order: 2 },
          { img: whiteStampA, x: width * 0.87, y: height * 0.78, scale: 0.70 * unit * sA, rot: -0.55, order: 3 },
          { img: whiteStampA, x: width * 0.05, y: height * 0.22, scale: 0.80 * unit * sA, rot: 0.1, order: 1.5 },
          { img: whiteStampB, x: width * 0.23, y: height * 0.14, scale: 0.32 * unit * sB, rot: 0.4, order: 2.2 },
        ];
        secondaryInkLayers = rawSecondary.map((item) => ({
          ...item,
          delay: 1.85 + item.order * 0.22,
        }));
      }

      // Bloom spots from reference HTML (glow intensity reduced 9% during render)
      bloomSpots = [
        { x: width * 0.89, y: height * 0.22, r: height * 0.17, delay: 1.45 },
        { x: width * 0.06, y: height * 0.66, r: height * 0.12, delay: 2.05 },
        { x: width * 0.68, y: height * 0.89, r: height * 0.13, delay: 2.35 },
      ];

      sprayParticles = [];
      const sprayCount = lite ? 80 : 180;
      for (let i = 0; i < sprayCount; i++) {
        const isFromLeft = i < sprayCount * 0.58;
        const ang = isFromLeft ? (Math.random() - 0.5) * 0.7 : Math.random() * Math.PI * 2;
        const speed = isFromLeft ? 14 + Math.random() * 24 : 5 + Math.random() * 16;
        const sx = isFromLeft ? -Math.random() * 120 : cx + Math.cos(ang) * (corePx * 1.12);
        const sy = isFromLeft ? Math.random() * height : cy + Math.sin(ang) * (corePx * 1.12);
        sprayParticles.push({
          startX: sx,
          startY: sy,
          x: sx,
          y: sy,
          vx: Math.cos(ang) * speed,
          vy: Math.sin(ang) * speed,
          initVx: Math.cos(ang) * speed,
          initVy: Math.sin(ang) * speed,
          driftX: 0.5 + Math.random() * 0.9,
          driftY: -(0.12 + Math.random() * 0.3),
          size: Math.random() * 2.2 + 0.7,
          isStreak: Math.random() > 0.4,
          alpha: Math.random() * 0.75 + 0.2,
        });
      }
    };

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, lite ? 0.72 : 1.0);
      const inkDpr = Math.min(window.devicePixelRatio || 1, lite ? 1.0 : 1.5);
      width = window.innerWidth || 1280;
      height = window.innerHeight || 720;
      glCanvas.width = Math.max(1, Math.floor(width * dpr));
      glCanvas.height = Math.max(1, Math.floor(height * dpr));
      inkCanvas.width = Math.max(1, Math.floor(width * inkDpr));
      inkCanvas.height = Math.max(1, Math.floor(height * inkDpr));
      inkCtx.setTransform(inkDpr, 0, 0, inkDpr, 0, 0);
      inkCtx.imageSmoothingEnabled = true;
      inkCtx.imageSmoothingQuality = 'high';
      if (gl) {
        gl.viewport(0, 0, glCanvas.width, glCanvas.height);
      }
      setupSceneLayout();
    };

    const drawBrushSlashSweep = (
      ctx: CanvasRenderingContext2D,
      layer: { img: HTMLCanvasElement; x: number; y: number; scale: number },
      sweepProgress: number,
      bleedProgress: number
    ) => {
      if (sweepProgress <= 0.01) return;
      const w = layer.img.width * layer.scale * (0.88 + 0.12 * bleedProgress);
      const h = layer.img.height * layer.scale * (0.88 + 0.12 * bleedProgress);
      const ox = (1 - sweepProgress) * -42;
      const oy = (1 - sweepProgress) * 16;
      ctx.save();
      ctx.translate(layer.x, layer.y);
      ctx.beginPath();
      ctx.arc(-w * 0.35, h * 0.12, w * 1.2 * sweepProgress, 0, Math.PI * 2);
      ctx.clip();
      ctx.globalAlpha = Math.min(0.95, sweepProgress * 1.35);
      ctx.drawImage(layer.img, -w / 2 + ox, -h / 2 + oy, w, h);

      // Subtle, crisp dry-brush spine accent (stays compact and strictly clear of the black hole)
      ctx.translate(ox, oy);
      ctx.rotate(-0.38);
      const strokeLen = w * 0.42;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.lineCap = 'round';
      for (let b = 0; b < 7; b++) {
        const bt = 0.24 + (b / 7) * 0.68;
        const brx = -strokeLen + bt * strokeLen * 2;
        const bSide = b % 2 === 0 ? -1 : 1;
        const bHalf = (0.22 + Math.pow(bt, 0.85) * 0.78) * (h * 0.072);
        const bOff = bHalf * (0.55 + voidHash2D(b, 5.2, 71) * 0.45) * bSide;
        const bLen = strokeLen * (0.14 + voidHash2D(b, 9.4, 83) * 0.18);
        ctx.lineWidth = Math.min(2.0, Math.max(0.75, h * (0.004 + voidHash2D(b, 1.3, 41) * 0.005)));
        ctx.beginPath();
        ctx.moveTo(brx - bLen * 0.5, bOff);
        ctx.lineTo(brx + bLen * 0.5, bOff + bSide * h * 0.003);
        ctx.stroke();
      }
      ctx.restore();
    };

    const drawInkWashReveal = (
      ctx: CanvasRenderingContext2D,
      img: HTMLCanvasElement,
      x: number,
      y: number,
      rot: number,
      finalScale: number,
      progress: number,
      bleedProgress: number
    ) => {
      if (progress <= 0.01) return;
      const w = img.width * finalScale;
      const h = img.height * finalScale;
      const maxR = Math.hypot(w, h) * 0.55;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.arc(0, 0, maxR * (0.12 + 0.52 * progress + 0.36 * bleedProgress), 0, Math.PI * 2);
      ctx.clip();
      ctx.globalAlpha = Math.min(1, progress * 1.35);
      ctx.drawImage(img, -w / 2, -h / 2, w, h);
      ctx.restore();
    };

    resize();
    domainStartRef.current = performance.now();
    window.addEventListener('resize', resize);

    // Defer procedural ink stamp rasterization past initial paint so theme switching never freezes UI
    if (!whiteStampA || !whiteStampB || !whiteStampC || !brushSlashStamp) {
      stampTimerId = window.setTimeout(() => {
        if (stampsDisposed) return;
        whiteStampA = createVoidInkStamp(stampSizeA, 1.3);
        whiteStampB = createVoidInkStamp(stampSizeB, 4.7);
        whiteStampC = createVoidInkStamp(stampSizeC, 8.1);
        brushSlashStamp = createVoidDryBrush(brushW, brushH);
        voidStampStore[cacheKey] = {
          a: whiteStampA,
          b: whiteStampB,
          c: whiteStampC,
          brush: brushSlashStamp,
        };
        setupSceneLayout();
      }, 120);
    }

    let rafId = 0;
    let firstDomainFrame = true;
    const render = (now: number) => {
      rafId = requestAnimationFrame(render);
      if (document.hidden) return;

      if (firstDomainFrame) {
        firstDomainFrame = false;
        domainStartRef.current = now;
      }

      if (domainHiddenRef.current) {
        inkCtx.clearRect(0, 0, width, height);
        if (webglReady && gl) {
          gl.clearColor(0.012, 0.027, 0.047, 1.0);
          gl.clear(gl.COLOR_BUFFER_BIT);
        }
        return;
      }

      const elapsedSec = Math.max(0, (now - domainStartRef.current) / 1000);
      const bhRawT = Math.max(0, Math.min(1, elapsedSec / 1.45));
      const easeOutCubic = 1 - Math.pow(1 - bhRawT, 3);
      const easeOutQuart = 1 - Math.pow(1 - bhRawT, 4);
      const bhTwist = (1 - easeOutQuart) * 8.2;
      const bhScale = easeOutCubic;
      const dustProgress = Math.max(0, Math.min(1, (elapsedSec - 0.45) / 1.3));
      const smoothDust = 1 - Math.pow(1 - dustProgress, 2.5);

      if (webglReady && gl && program) {
        gl.viewport(0, 0, glCanvas.width, glCanvas.height);
        gl.useProgram(program);
        gl.uniform1f(uTimeLoc, now * 0.001);
        gl.uniform2f(uResLoc, glCanvas.width, glCanvas.height);
        gl.uniform1f(uBhScaleLoc, bhScale);
        gl.uniform1f(uBhTwistLoc, bhTwist);
        gl.uniform1f(uDustLoc, smoothDust);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }

      inkCtx.clearRect(0, 0, width, height);
      const cx = width * (0.5 - 0.115);
      const cy = height * (0.5 + 0.02);

      if (elapsedSec > 0.35) {
        const ringProgress = Math.min(1, (elapsedSec - 0.35) / 0.85);
        const ringEase = 1 - Math.pow(1 - ringProgress, 3);
        const spinBoost = 1 + (1 - ringEase) * 7.0;

        for (const d of dustParticles) {
          d.x += d.vx;
          d.y += d.vy;
          if (d.x > width + 20) d.x = -20;
          if (d.x < -20) d.x = width + 20;
          if (d.y > height + 20) d.y = -20;
          if (d.y < -20) d.y = height + 20;
          inkCtx.fillStyle = `rgba(226, 232, 240, ${d.alpha * ringEase})`;
          inkCtx.beginPath();
          inkCtx.arc(d.x, d.y, d.size, 0, Math.PI * 2);
          inkCtx.fill();
        }

        for (const op of orbitParticles) {
          op.angle += op.speed * spinBoost;
          const currentR = op.radius * (0.35 + 0.65 * ringEase);
          inkCtx.fillStyle = op.isBlue
            ? `rgba(147, 197, 253, ${op.alpha * ringEase})`
            : `rgba(241, 245, 249, ${op.alpha * ringEase})`;
          inkCtx.beginPath();
          inkCtx.arc(cx + Math.cos(op.angle) * currentR, cy + Math.sin(op.angle) * currentR, op.size, 0, Math.PI * 2);
          inkCtx.fill();
        }
      }

      const easeOutQuartFn = (t: number) => 1 - Math.pow(1 - t, 4);
      const easeOutSineFn = (t: number) => Math.sin((t * Math.PI) / 2);

      if (longSlashLayer && elapsedSec > longSlashLayer.delay) {
        const slashT = elapsedSec - longSlashLayer.delay;
        drawBrushSlashSweep(
          inkCtx,
          longSlashLayer,
          easeOutQuartFn(Math.min(1, slashT / 0.85)),
          easeOutSineFn(Math.min(1, Math.max(0, slashT - 0.2) / 1.8))
        );
      }

      if (elapsedSec > 1.85) {
        for (const s of sprayParticles) {
          s.vx *= 0.945;
          s.vy *= 0.945;
          s.x += s.vx + s.driftX;
          s.y += s.vy + s.driftY;
          if (s.x > width + 80) s.x = -60;
          if (s.y < -60) s.y = height + 60;
          if (s.y > height + 60) s.y = -60;
          inkCtx.globalAlpha = s.alpha;
          if (s.isStreak) {
            inkCtx.strokeStyle = '#ffffff';
            inkCtx.lineWidth = s.size * 0.72;
            inkCtx.lineCap = 'round';
            inkCtx.beginPath();
            inkCtx.moveTo(s.x, s.y);
            inkCtx.lineTo(s.x - (s.vx + s.driftX) * 2.4, s.y - (s.vy + s.driftY) * 2.4);
            inkCtx.stroke();
          } else {
            inkCtx.fillStyle = '#f8fafc';
            inkCtx.beginPath();
            inkCtx.arc(s.x, s.y, s.size, 0, Math.PI * 2);
            inkCtx.fill();
          }
        }
        inkCtx.globalAlpha = 1;

        for (const layer of secondaryInkLayers) {
          const localT = elapsedSec - layer.delay;
          if (localT <= 0) continue;
          const shootProgress = easeOutQuartFn(Math.min(1, localT / 0.85));
          const bleedProgress = easeOutSineFn(Math.min(1, Math.max(0, localT - 0.15) / 2.2));
          drawInkWashReveal(
            inkCtx,
            layer.img,
            layer.x + (1 - shootProgress) * -140,
            layer.y,
            layer.rot,
            layer.scale,
            shootProgress,
            bleedProgress
          );
        }
      }

      inkCtx.save();
      inkCtx.globalCompositeOperation = 'lighter';
      for (const spot of bloomSpots) {
        const bT = Math.max(0, Math.min(1, (elapsedSec - spot.delay) / 1.3));
        if (bT <= 0) continue;
        const bEase = easeOutSineFn(bT);
        const grad = inkCtx.createRadialGradient(spot.x, spot.y, 0, spot.x, spot.y, spot.r * bEase);
        grad.addColorStop(0, `rgba(255, 255, 255, ${0.03 * bEase})`);
        grad.addColorStop(0.45, `rgba(224, 242, 254, ${0.01 * bEase})`);
        grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        inkCtx.fillStyle = grad;
        inkCtx.beginPath();
        inkCtx.arc(spot.x, spot.y, spot.r * bEase, 0, Math.PI * 2);
        inkCtx.fill();
      }
      inkCtx.restore();
    };

    rafId = requestAnimationFrame(render);
    return () => {
      stampsDisposed = true;
      if (stampTimerId !== null) window.clearTimeout(stampTimerId);
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      if (gl) {
        if (quadBuffer) gl.deleteBuffer(quadBuffer);
        if (program) gl.deleteProgram(program);
        if (vs) gl.deleteShader(vs);
        if (fs) gl.deleteShader(fs);
      }
    };
  }, [lite]);

  // Layer 3 & 4: Hollow Purple Lightning & Vortex WebGL shader + Domain Glass Shatter 2D Canvas
  useEffect(() => {
    const hollowCanvas = hollowGlCanvasRef.current;
    const shatterCanvas = shatterCanvasRef.current;
    if (!hollowCanvas || !shatterCanvas) return;
    const shatterCtx = shatterCanvas.getContext('2d');
    if (!shatterCtx) return;

    const gl = hollowCanvas.getContext('webgl', {
      alpha: true,
      premultipliedAlpha: false,
    });

    const vsSource = `
      attribute vec2 a_pos;
      void main() {
        gl_Position = vec4(a_pos, 0.0, 1.0);
      }
    `;

    const fsSource = `
      precision mediump float;
      uniform vec2 u_res;
      uniform float u_time;
      uniform float u_seq;

      #define TRAIL_LEN 26
      uniform vec2 u_blueHist[TRAIL_LEN];
      uniform vec2 u_redHist[TRAIL_LEN];
      uniform float u_blueTrailPow;
      uniform float u_redTrailPow;

      float hash(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 5; i++) {
          v += a * noise(p);
          p = rot * p * 2.04;
          a *= 0.5;
        }
        return v;
      }

      float orbitArcs(float r, float angle, float targetR, float thickness, float speed, float freq, float thresh) {
        float d = abs(r - targetR);
        if (d > thickness * 3.0) return 0.0;
        float radial = smoothstep(thickness, thickness * 0.1, d);
        float a = angle + u_time * speed;
        float n1 = noise(vec2(a * freq, targetR * 42.0));
        float dash = smoothstep(thresh, thresh + 0.07, n1);
        return radial * dash;
      }

      float lightningBolts(float r, float angle, float targetR, float amp, float speed, float sharpness) {
        float t = floor(u_time * speed);
        float n1 = fbm(vec2(angle * 4.5 + t * 2.9, t * 1.7)) - 0.5;
        float n2 = noise(vec2(angle * 19.0 - u_time * 15.0, t)) - 0.5;
        float waveR = targetR + (n1 * 0.85 + n2 * 0.30) * amp;
        float d = abs(r - waveR);
        float mask = smoothstep(0.42, 0.76, noise(vec2(angle * 2.4 + t, t * 2.1)));
        return (sharpness / (d + sharpness)) * mask;
      }

      float sdSegment(vec2 p, vec2 a, vec2 b) {
        vec2 pa = p - a, ba = b - a;
        float h = clamp(dot(pa, ba) / max(dot(ba, ba), 0.0001), 0.0, 1.0);
        return length(pa - ba * h);
      }

      float renderCurvedTrail(vec2 p, vec2 hist[TRAIL_LEN], float power) {
        if (power <= 0.01) return 0.0;
        float acc = 0.0;
        for (int i = 0; i < TRAIL_LEN - 1; i++) {
          vec2 a = hist[i];
          vec2 b = hist[i + 1];
          if (length(b - a) < 0.0005) continue;
          float frac = float(i) / float(TRAIL_LEN - 1);
          float fade = pow(1.0 - frac, 1.55);
          float d = sdSegment(p, a, b);
          float rad = mix(0.088, 0.008, frac);
          float segGlow = exp(-pow(d / max(rad, 0.002), 2.0)) * fade;
          acc = max(acc, segGlow * power);
        }
        return acc * 1.15;
      }

      vec4 drawBlue(vec2 p, float scale) {
        if (scale <= 0.001) return vec4(0.0);
        p /= scale;
        float r = length(p);
        float a = atan(p.y, p.x);
        float coreR = 0.145;
        float shell = smoothstep(coreR + 0.016, coreR - 0.016, r);
        float smoke = fbm(p * 12.0 - u_time * 1.4);
        float coreHot = exp(-r * r * 105.0);
        float halo = exp(-r * 9.0) * 0.85;
        float arcs = 0.0;
        arcs += orbitArcs(r, a, coreR * 0.65, 0.0025, 2.2, 4.0, 0.42) * 0.9;
        arcs += orbitArcs(r, a, coreR * 1.05, 0.0034, -3.0, 5.5, 0.52) * 1.2;
        arcs += orbitArcs(r, a, coreR * 1.15, 0.0028, 3.8, 7.0, 0.56) * 1.0;
        float bolts = lightningBolts(r, a, coreR * 1.05, 0.028, 20.0, 0.0012) * 0.9;
        vec3 col = vec3(0.04, 0.34, 0.92) * (shell * (0.6 + 0.5 * smoke) + halo);
        col += vec3(0.45, 0.88, 1.00) * (arcs + bolts);
        col += vec3(0.92, 0.98, 1.00) * coreHot * 1.45;
        float alpha = clamp(shell * 0.92 + halo * 0.75 + coreHot + arcs + bolts, 0.0, 1.0);
        return vec4(col, alpha);
      }

      vec4 drawRed(vec2 p, float scale) {
        if (scale <= 0.001) return vec4(0.0);
        p /= scale;
        float r = length(p);
        float a = atan(p.y, p.x);
        float coreR = 0.145;
        float shell = smoothstep(coreR + 0.017, coreR - 0.015, r);
        float rim = smoothstep(coreR * 0.55, coreR * 0.96, r) * shell;
        float plasma = fbm(p * 15.0 + u_time * 1.8);
        float coreHot = exp(-r * r * 110.0);
        float halo = exp(-r * 9.0) * 0.85;
        float spikes = noise(vec2(a * 22.0, u_time * 2.5)) * smoothstep(coreR + 0.09, coreR - 0.01, r) * 0.75;
        float bolts = lightningBolts(r, a, coreR * 1.02, 0.027, 22.0, 0.0012) * 1.0;
        vec3 bodyCol = mix(vec3(0.95, 0.08, 0.08), vec3(0.55, 0.01, 0.02), rim * 0.85);
        bodyCol += vec3(0.25, 0.04, 0.04) * plasma;
        vec3 col = bodyCol * shell + vec3(1.0, 0.18, 0.14) * (halo + spikes * 0.7);
        col += vec3(1.0, 0.55, 0.35) * bolts;
        col += vec3(1.0, 0.95, 0.95) * coreHot * 1.4;
        float alpha = clamp(shell * 0.95 + halo * 0.75 + coreHot + bolts + spikes * 0.6, 0.0, 1.0);
        return vec4(col, alpha);
      }

      vec4 drawPurpleCatalyst(vec2 p, vec2 bluePos, vec2 redPos, float pullStrength) {
        if (pullStrength <= 0.001) return vec4(0.0);
        vec2 mid = (bluePos + redPos) * 0.5;
        vec2 dp = p - mid;
        float r = length(dp);
        float ang = atan(dp.y, dp.x);
        float coreSize = mix(0.018, 0.115, pullStrength);
        float starCore = exp(-r * r / max(coreSize * coreSize * 0.35, 0.0001)) * (1.1 + pullStrength * 1.2);
        float purpleHalo = exp(-r * (14.5 - pullStrength * 5.5)) * pullStrength * 1.2;
        float crossAng = ang + u_time * 7.0;
        float starRays = pow(abs(cos(crossAng * 2.0)), 14.0) * exp(-r * 10.5) * pullStrength * 1.4;
        float segDist = sdSegment(p, bluePos, redPos);
        float bridgeWave = (fbm(p * 18.0 - u_time * 4.5) - 0.5) * 0.024;
        float bridge = exp(-abs(segDist + bridgeWave) * 52.0) * pullStrength * 1.15;
        float spark = lightningBolts(r, ang, coreSize * 1.35, 0.035, 24.0, 0.0012) * pullStrength;
        vec3 col = vec3(0.62, 0.14, 0.98) * (purpleHalo + bridge);
        col += vec3(0.95, 0.55, 1.00) * (starRays + spark);
        col += vec3(1.00, 0.94, 1.00) * starCore;
        float alpha = clamp(starCore + purpleHalo * 0.8 + starRays + bridge * 0.8 + spark, 0.0, 1.0);
        return vec4(col, alpha);
      }

      vec4 drawHollowPurpleOrb(vec2 p, float growT) {
        float r = length(p);
        float angle = atan(p.y, p.x);
        float growEase = 1.0 - pow(1.0 - growT, 2.2);
        float shellR = mix(0.16, 0.44, growEase);
        float rimDistort = (fbm(p * 11.0 + u_time * 1.6) - 0.5) * 0.025;
        float curR = shellR + rimDistort;
        float outerMask = smoothstep(curR + 0.028, curR - 0.022, r);
        float innerSphereR = curR * 0.62;
        float innerSphere = smoothstep(innerSphereR + 0.018, innerSphereR - 0.015, r);
        float swirl = angle + 2.2 / (r + 0.25) - u_time * 2.4;
        vec2 swirlUV = vec2(cos(swirl), sin(swirl)) * r * 6.0;
        float liquid = fbm(swirlUV + fbm(swirlUV * 1.5 + u_time * 0.6) * 2.0);
        float glossyWaves = pow(1.0 - abs(liquid * 2.0 - 1.0), 3.2) * outerMask;
        float whiteCore = exp(-r * r / max(curR * curR * 0.14, 0.001)) * 1.45;
        float pinkCoreHalo = exp(-r / max(curR * 0.55, 0.01)) * 0.95;
        float innerRim = exp(-pow((r - innerSphereR) * 32.0, 2.0)) * 0.85;
        float outerRim = exp(-pow((r - curR * 0.94) * 28.0, 2.0)) * 0.75;
        float softAura = exp(-max(r - curR * 0.75, 0.0) * 6.5) * 0.85;
        vec3 deepViolet = vec3(0.32, 0.04, 0.76);
        vec3 vividPurple = vec3(0.66, 0.14, 0.96);
        vec3 orchidPink = vec3(0.92, 0.52, 1.00);
        vec3 pureWhite = vec3(1.00, 0.97, 1.00);
        vec3 col = deepViolet * softAura * 0.9;
        vec3 shellCol = mix(deepViolet, vividPurple, 0.35 + 0.65 * liquid);
        shellCol += orchidPink * (glossyWaves * 0.85 + innerRim + outerRim);
        col = mix(col, shellCol, outerMask);
        col += vividPurple * innerSphere * 0.35;
        col += orchidPink * pinkCoreHalo;
        col += pureWhite * whiteCore;
        float alpha = clamp(outerMask * 0.94 + softAura * 0.75 + pinkCoreHalo * 0.7 + whiteCore, 0.0, 1.0);
        return vec4(col, alpha);
      }

      vec4 drawAftermathVortex(vec2 p, float vTime) {
        if (vTime <= 0.0 || vTime >= 2.4) return vec4(0.0);
        float life = vTime / 2.4;
        float scale = mix(1.0, 0.15, pow(life, 1.8));
        float fade = smoothstep(0.0, 0.18, life) * (1.0 - smoothstep(0.65, 1.0, life));
        p /= max(scale, 0.05);
        float r = length(p);
        float angle = atan(p.y, p.x);
        float spin = -u_time * 5.5;
        float spiralAngle = angle + spin + log(max(r, 0.015)) * 2.6;
        float twoArms = 0.5 + 0.5 * cos(spiralAngle * 2.0);
        float armShape = pow(twoArms, 2.4);
        float swirlNoise = fbm(vec2(spiralAngle * 2.0, r * 14.0 - u_time * 3.0));
        float armMask = armShape * smoothstep(0.24, 0.03, r) * (0.65 + 0.45 * swirlNoise);
        float innerDisk = smoothstep(0.13, 0.03, r) * (0.75 + 0.25 * swirlNoise);
        float hotCore = exp(-r * r * 620.0) * 1.65;
        float coreGlow = exp(-r * 24.0) * 0.95;
        vec3 deepPurple = vec3(0.28, 0.02, 0.68);
        vec3 neonPurple = vec3(0.58, 0.08, 0.98);
        vec3 brightPink = vec3(0.92, 0.55, 1.00);
        vec3 pureWhite = vec3(1.00, 0.98, 1.00);
        vec3 col = mix(deepPurple, neonPurple, armShape) * (armMask * 1.35 + innerDisk * 0.95);
        col += brightPink * coreGlow;
        col += pureWhite * hotCore;
        float alpha = clamp((armMask * 0.95 + innerDisk * 0.9 + coreGlow * 0.8 + hotCore) * fade, 0.0, 1.0);
        return vec4(col * fade, alpha);
      }

      void main() {
        float minRes = max(min(u_res.x, u_res.y), 1.0);
        vec2 uv = (gl_FragCoord.xy - 0.5 * u_res) / minRes;

        float mergeTime = 16.45;
        float blastTime = 18.00;
        float flashEnd = 19.00;

        float blueScale = 0.0;
        float redScale = 0.0;
        float pullStrength = 0.0;

        if (u_seq < 1.0) {
          blueScale = smoothstep(0.0, 0.18, u_seq);
        } else if (u_seq < 2.0) {
          blueScale = 1.0;
          redScale = smoothstep(1.0, 1.18, u_seq);
        } else if (u_seq <= mergeTime + 0.05) {
          float t = clamp((u_seq - 2.0) / (mergeTime - 2.0), 0.0, 1.0);
          float vanish = 1.0 - smoothstep(0.96, 1.0, t);
          blueScale = vanish;
          redScale = vanish;
          pullStrength = smoothstep(0.35, 0.98, t);
        }

        vec2 bluePos = u_blueHist[0];
        vec2 redPos = u_redHist[0];

        float spiralShake = smoothstep(14.0, mergeTime, u_seq) * step(u_seq, mergeTime) * 0.006;
        float growShake = smoothstep(mergeTime, blastTime, u_seq) * step(u_seq, blastTime) * 0.012;
        float blastShake = exp(-max(u_seq - blastTime, 0.0) * 3.5) * step(blastTime, u_seq) * 0.045;
        vec2 shake = vec2(
          hash(vec2(u_time * 85.0, 1.0)) - 0.5,
          hash(vec2(u_time * 85.0, 2.0)) - 0.5
        ) * (spiralShake + growShake + blastShake);

        vec2 p = uv + shake;

        vec4 blueTrailCol = vec4(0.0);
        if (u_blueTrailPow > 0.01 && u_seq <= mergeTime + 0.15) {
          float fadeEnd = 1.0 - smoothstep(mergeTime - 0.15, mergeTime + 0.15, u_seq);
          float bt = renderCurvedTrail(p, u_blueHist, u_blueTrailPow * fadeEnd);
          blueTrailCol = vec4(vec3(0.08, 0.45, 0.98) * bt, clamp(bt * 0.85, 0.0, 1.0));
        }

        vec4 redTrailCol = vec4(0.0);
        if (u_redTrailPow > 0.01 && u_seq <= mergeTime + 0.15) {
          float fadeEnd = 1.0 - smoothstep(mergeTime - 0.15, mergeTime + 0.15, u_seq);
          float rt = renderCurvedTrail(p, u_redHist, u_redTrailPow * fadeEnd);
          redTrailCol = vec4(vec3(1.00, 0.20, 0.16) * rt, clamp(rt * 0.85, 0.0, 1.0));
        }

        vec4 blueCol = drawBlue(p - bluePos, blueScale);
        vec4 redCol = drawRed(p - redPos, redScale);

        vec4 catalystCol = vec4(0.0);
        if (u_seq >= 6.5 && u_seq <= mergeTime + 0.2) {
          float catAlpha = pullStrength * (1.0 - smoothstep(mergeTime - 0.05, mergeTime + 0.2, u_seq));
          catalystCol = drawPurpleCatalyst(p, bluePos, redPos, catAlpha);
        }

        vec4 purpleOrbCol = vec4(0.0);
        if (u_seq >= mergeTime - 0.05 && u_seq < blastTime + 0.05) {
          float growT = clamp((u_seq - mergeTime) / (blastTime - mergeTime), 0.0, 1.0);
          float appear = smoothstep(mergeTime - 0.05, mergeTime + 0.06, u_seq);
          float vanishOnBlast = 1.0 - smoothstep(blastTime - 0.02, blastTime + 0.05, u_seq);
          purpleOrbCol = drawHollowPurpleOrb(p, growT) * appear * vanishOnBlast;
        }

        vec4 vortexCol = vec4(0.0);
        if (u_seq >= blastTime + 0.85) {
          vortexCol = drawAftermathVortex(p, u_seq - (blastTime + 0.85));
        }

        // 1.0s bright porcelain-white (#faf5ff) & vivid purple (#a83dfa) flash behind the shattering glass gaps
        float screenFlash = 0.0;
        vec3 flashColor = vec3(0.98, 0.96, 1.0);
        if (u_seq >= blastTime && u_seq <= flashEnd) {
          float fT = clamp((u_seq - blastTime) / 1.0, 0.0, 1.0);
          float rise = smoothstep(0.0, 0.025, fT);
          float holdFade = fT < 0.22 ? 1.0 : pow(1.0 - (fT - 0.22) / 0.78, 1.45);
          screenFlash = rise * holdFade;
          vec3 porcelainWhite = vec3(0.98, 0.96, 1.0);
          vec3 vividPurple = vec3(0.62, 0.20, 0.96);
          float radial = smoothstep(0.0, 1.15, length(uv));
          flashColor = mix(porcelainWhite, vividPurple, clamp(radial * 0.45 + pow(fT, 0.9) * 0.78, 0.0, 1.0));
        }

        vec3 baseScene = clamp(
          blueTrailCol.rgb + redTrailCol.rgb +
          blueCol.rgb + redCol.rgb +
          catalystCol.rgb + purpleOrbCol.rgb + vortexCol.rgb,
          0.0, 1.0
        );
        float baseAlpha = clamp(
          blueTrailCol.a + redTrailCol.a +
          blueCol.a + redCol.a +
          catalystCol.a + purpleOrbCol.a + vortexCol.a,
          0.0, 1.0
        );

        vec3 finalCol = mix(baseScene, flashColor, screenFlash);
        float finalAlpha = max(baseAlpha, screenFlash);
        gl_FragColor = vec4(finalCol, finalAlpha);
      }
    `;

    let prog: WebGLProgram | null = null;
    let vs: WebGLShader | null = null;
    let fs: WebGLShader | null = null;
    let buf: WebGLBuffer | null = null;
    let uRes: WebGLUniformLocation | null = null;
    let uTime: WebGLUniformLocation | null = null;
    let uSeq: WebGLUniformLocation | null = null;
    let uBlueHist: WebGLUniformLocation | null = null;
    let uRedHist: WebGLUniformLocation | null = null;
    let uBlueTrailPow: WebGLUniformLocation | null = null;
    let uRedTrailPow: WebGLUniformLocation | null = null;
    let glReady = false;

    const compile = (type: number, src: string) => {
      if (!gl) return null;
      const s = gl.createShader(type);
      if (!s) return null;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        gl.deleteShader(s);
        return null;
      }
      return s;
    };

    let glCompiledAttempted = false;
    const ensureHollowGl = () => {
      if (glCompiledAttempted || !gl) return;
      glCompiledAttempted = true;
      vs = compile(gl.VERTEX_SHADER, vsSource);
      fs = compile(gl.FRAGMENT_SHADER, fsSource);
      if (vs && fs) {
        prog = gl.createProgram();
        if (prog) {
          gl.attachShader(prog, vs);
          gl.attachShader(prog, fs);
          gl.linkProgram(prog);
          if (gl.getProgramParameter(prog, gl.LINK_STATUS)) {
            gl.useProgram(prog);
            buf = gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER, buf);
            gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
            const posLoc = gl.getAttribLocation(prog, 'a_pos');
            gl.enableVertexAttribArray(posLoc);
            gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);
            uRes = gl.getUniformLocation(prog, 'u_res');
            uTime = gl.getUniformLocation(prog, 'u_time');
            uSeq = gl.getUniformLocation(prog, 'u_seq');
            uBlueHist = gl.getUniformLocation(prog, 'u_blueHist');
            uRedHist = gl.getUniformLocation(prog, 'u_redHist');
            uBlueTrailPow = gl.getUniformLocation(prog, 'u_blueTrailPow');
            uRedTrailPow = gl.getUniformLocation(prog, 'u_redTrailPow');
            gl.enable(gl.BLEND);
            gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
            gl.viewport(0, 0, hollowCanvas.width, hollowCanvas.height);
            glReady = true;
          }
        }
      }
    };

    const TRAIL_LEN = 26;
    const blueHist = new Float32Array(TRAIL_LEN * 2);
    const redHist = new Float32Array(TRAIL_LEN * 2);

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, lite ? 1 : 1.75);
      const w = window.innerWidth || 1280;
      const h = window.innerHeight || 720;
      hollowCanvas.width = Math.max(1, Math.floor(w * dpr));
      hollowCanvas.height = Math.max(1, Math.floor(h * dpr));
      shatterCanvas.width = w;
      shatterCanvas.height = h;
      if (gl) {
        gl.viewport(0, 0, hollowCanvas.width, hollowCanvas.height);
      }
    };
    resize();
    window.addEventListener('resize', resize);

    const captureDomainSnapshot = (w: number, h: number): HTMLCanvasElement | null => {
      const snapCanvas = document.createElement('canvas');
      snapCanvas.width = w;
      snapCanvas.height = h;
      const sctx = snapCanvas.getContext('2d');
      if (!sctx) return null;
      sctx.fillStyle = '#03070c';
      sctx.fillRect(0, 0, w, h);
      try {
        if (voidGlCanvasRef.current) {
          sctx.drawImage(voidGlCanvasRef.current, 0, 0, w, h);
        }
      } catch {
        // Fallback dark void gradient keeps glass shatter vivid even if WebGL readback fails
        const g = sctx.createRadialGradient(w * 0.38, h * 0.5, 20, w * 0.5, h * 0.5, Math.hypot(w, h) * 0.6);
        g.addColorStop(0, '#16304c');
        g.addColorStop(0.55, '#091526');
        g.addColorStop(1, '#03070c');
        sctx.fillStyle = g;
        sctx.fillRect(0, 0, w, h);
      }
      try {
        if (voidInkCanvasRef.current) {
          sctx.drawImage(voidInkCanvasRef.current, 0, 0, w, h);
        }
      } catch {
        // ignore ink readback issue
      }
      return snapCanvas;
    };

    const initTime = performance.now();
    let rafId = 0;

    const render = (now: number) => {
      rafId = requestAnimationFrame(render);
      const state = seqRef.current;

      if (!state.active) {
        if (glReady && gl) {
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
        }
        shatterCtx.clearRect(0, 0, shatterCanvas.width, shatterCanvas.height);
        return;
      }

      // Lazy-compile heavy Hollow Purple lightning shader only when Delete sequence starts
      ensureHollowGl();

      const elapsed = (now - initTime) * 0.001;
      // Lock animation timeline directly to Hollow Purple audio.currentTime so audio & visuals stay frame-synced
      const audioEl = audioRefStable.current?.current ?? null;
      let seqTime = (now - state.startTime) * 0.001;
      if (audioEl && !audioEl.error && !audioEl.ended) {
        if (!state.audioLocked) {
          if (!audioEl.paused && audioEl.currentTime > 0.005) {
            state.audioLocked = true;
            state.maxSeqTime = audioEl.currentTime;
            seqTime = state.maxSeqTime;
            state.startTime = now - seqTime * 1000;
          } else if (!audioEl.paused && now - state.bufferingStartNow < 650) {
            // Brief frame-0 hold while MP3 buffers its first sample so visuals never jump ahead of sound
            seqTime = 0;
            state.startTime = now;
          }
        } else if (!audioEl.paused && audioEl.readyState >= 2) {
          state.maxSeqTime = Math.max(state.maxSeqTime, audioEl.currentTime);
          seqTime = state.maxSeqTime;
          state.startTime = now - seqTime * 1000;
        } else if (!audioEl.paused && audioEl.readyState < 2) {
          // Hold timeline steady during mid-song buffer underrun so visuals never overtake and kill the MP3 early
          seqTime = state.maxSeqTime;
          state.startTime = now - seqTime * 1000;
        }
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - state.prevNow) * 0.001));
      state.prevNow = now;

      const w = shatterCanvas.width;
      const h = shatterCanvas.height;
      shatterCtx.clearRect(0, 0, w, h);

      // Brief glass fracture lines right before nuke bursts open
      if (seqTime >= HOLLOW_PURPLE_TIMELINE.blastTime - 0.16 && seqTime < HOLLOW_PURPLE_TIMELINE.blastTime) {
        const crackProg = (seqTime - (HOLLOW_PURPLE_TIMELINE.blastTime - 0.16)) / 0.16;
        shatterCtx.save();
        shatterCtx.strokeStyle = `rgba(243, 232, 255, ${0.85 * crackProg})`;
        shatterCtx.lineWidth = 1.6;
        const cx = w * 0.5;
        const cy = h * 0.5;
        for (let i = 0; i < 16; i++) {
          const ang = (i / 16) * Math.PI * 2 + Math.sin(i * 3.7) * 0.12;
          const len = Math.hypot(w, h) * 0.55 * crackProg;
          shatterCtx.beginPath();
          shatterCtx.moveTo(cx, cy);
          const midX = cx + Math.cos(ang + 0.05) * (len * 0.5);
          const midY = cy + Math.sin(ang + 0.05) * (len * 0.5);
          shatterCtx.lineTo(midX, midY);
          shatterCtx.lineTo(cx + Math.cos(ang) * len, cy + Math.sin(ang) * len);
          shatterCtx.stroke();
        }
        shatterCtx.restore();
      }

      // Trigger Hollow Nuke explosion at 18.00s: hide UI + shatter Unlimited Void into glass shards
      if (!state.nukeTriggered && seqTime >= HOLLOW_PURPLE_TIMELINE.blastTime) {
        state.nukeTriggered = true;
        state.snapshot = captureDomainSnapshot(w, h);
        state.shards = buildDomainGlassShards(w, h);
        domainHiddenRef.current = true;
        state.lastPhase = 'nuke';
        onClearCompleteRef.current?.();
        onPhaseChangeRef.current?.('nuke');
      }

      // Render flying glass shards from the shattered Unlimited Void domain
      if (state.nukeTriggered && state.shards.length > 0 && seqTime < HOLLOW_PURPLE_TIMELINE.restoreTime) {
        const afterBlast = seqTime - HOLLOW_PURPLE_TIMELINE.blastTime;
        const globalFade =
          afterBlast < 3.6
            ? 1.0
            : Math.max(0, 1.0 - (afterBlast - 3.6) / 3.4);

        // Only reveal shards after the initial 0.16s blinding peak so the frozen snapshot never leaks before the flashbang
        if (globalFade > 0.01 && afterBlast >= 0.0) {
          for (let i = 0; i < state.shards.length; i++) {
            const sh = state.shards[i];
            sh.x += sh.vx * dt;
            sh.y += sh.vy * dt;
            sh.vy += 420 * dt;
            sh.vx *= Math.pow(0.985, dt * 60);
            sh.rot += sh.vRot * dt;
            sh.tilt += sh.vTilt * dt;

            if (afterBlast < 0.16) continue;

            const scaleX = Math.max(0.18, Math.abs(Math.cos(sh.tilt)));
            shatterCtx.save();
            shatterCtx.globalAlpha = globalFade;
            shatterCtx.translate(sh.cx + sh.x, sh.cy + sh.y);
            shatterCtx.rotate(sh.rot);
            shatterCtx.scale(scaleX, 1);

            shatterCtx.beginPath();
            for (let p = 0; p < sh.pts.length; p++) {
              const px = sh.pts[p].x - sh.cx;
              const py = sh.pts[p].y - sh.cy;
              if (p === 0) shatterCtx.moveTo(px, py);
              else shatterCtx.lineTo(px, py);
            }
            shatterCtx.closePath();

            if (state.snapshot) {
              shatterCtx.save();
              shatterCtx.clip();
              shatterCtx.drawImage(state.snapshot, -sh.cx, -sh.cy, w, h);
              shatterCtx.fillStyle = sh.tint;
              shatterCtx.fill();
              shatterCtx.restore();
            } else {
              shatterCtx.fillStyle = sh.tint;
              shatterCtx.fill();
            }

            // Sharp crystalline glass edge glint (lit with porcelain-white & violet during the 1s flash)
            const shardFlash = afterBlast <= 1.0 ? Math.max(0, 1 - afterBlast) : 0;
            shatterCtx.strokeStyle = shardFlash > 0.02
              ? `rgba(250, 246, 255, ${Math.min(1, 0.82 * sh.glint * globalFade + shardFlash * 0.65).toFixed(2)})`
              : `rgba(240, 249, 255, ${(0.72 * sh.glint * globalFade).toFixed(2)})`;
            shatterCtx.lineWidth = 1.2 + shardFlash * 1.3;
            shatterCtx.stroke();
            shatterCtx.restore();
          }
        }

        // True 1.0s porcelain-white (#fcfaff) & vivid purple (#9333ea) flashbang OVER the shattering shards
        if (afterBlast >= 0 && afterBlast <= 1.0) {
          const fT = afterBlast;
          const rise = Math.min(1, 0.95 + (fT / 0.025) * 0.05);
          const holdFade = fT < 0.22 ? 1.0 : Math.pow(1 - (fT - 0.22) / 0.78, 1.5);
          const bangAlpha = rise * holdFade;
          const pMix = Math.min(1, Math.pow(fT, 0.82) * 0.92);

          shatterCtx.save();
          // Solid porcelain-white core blending to electric purple so it genuinely blinds like a flashbang
          const coreR = Math.round(252 - (252 - 196) * pMix);
          const coreG = Math.round(249 - (249 - 132) * pMix);
          const coreB = 255;
          const edgeR = Math.round(216 - (216 - 147) * pMix);
          const edgeG = Math.round(180 - (180 - 51) * pMix);
          const edgeB = Math.round(254 - (254 - 234) * pMix);

          const grad = shatterCtx.createRadialGradient(
            w * 0.5,
            h * 0.5,
            0,
            w * 0.5,
            h * 0.5,
            Math.hypot(w, h) * 0.68
          );
          grad.addColorStop(0, `rgba(${coreR}, ${coreG}, ${coreB}, ${bangAlpha.toFixed(3)})`);
          grad.addColorStop(0.55, `rgba(${Math.round((coreR + edgeR) * 0.5)}, ${Math.round((coreG + edgeG) * 0.5)}, 255, ${(bangAlpha * 0.98).toFixed(3)})`);
          grad.addColorStop(1, `rgba(${edgeR}, ${edgeG}, ${edgeB}, ${(bangAlpha * 0.96).toFixed(3)})`);
          shatterCtx.fillStyle = grad;
          shatterCtx.fillRect(0, 0, w, h);
          shatterCtx.restore();
        }
      }

      const audioStillPlaying = Boolean(
        audioEl &&
          !audioEl.error &&
          !audioEl.ended &&
          !audioEl.paused &&
          audioEl.duration > 0 &&
          audioEl.currentTime < audioEl.duration - 0.12
      );

      // Restore everything smoothly at second 26.0 (never cut off MP3 if still playing after cold-load stall)
      if (!state.restoreTriggered && seqTime >= HOLLOW_PURPLE_TIMELINE.restoreTime && !audioStillPlaying) {
        state.restoreTriggered = true;
        state.shards = [];
        state.snapshot = null;
        domainHiddenRef.current = false;
        domainStartRef.current = performance.now();
        state.lastPhase = 'restoring';
        onPhaseChangeRef.current?.('restoring');
      }

      if (seqTime >= HOLLOW_PURPLE_TIMELINE.idleTime && !audioStillPlaying) {
        state.active = false;
        state.lastPhase = 'idle';
        onPhaseChangeRef.current?.('idle');
        if (glReady && gl) {
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
        }
        shatterCtx.clearRect(0, 0, w, h);
        return;
      }

      // Update curved trail positions and render Hollow Purple WebGL shader
      let blueSpeed = 0.0;
      let redSpeed = 0.0;
      for (let i = 0; i < TRAIL_LEN; i++) {
        const sampleT = Math.max(0.0, seqTime - i * 0.014);
        const pos = getHollowOrbPositions(sampleT);
        blueHist[i * 2] = pos.bx;
        blueHist[i * 2 + 1] = pos.by;
        redHist[i * 2] = pos.rx;
        redHist[i * 2 + 1] = pos.ry;
        if (i === 1) {
          blueSpeed = Math.hypot(blueHist[0] - pos.bx, blueHist[1] - pos.by) / 0.014;
          redSpeed = Math.hypot(redHist[0] - pos.rx, redHist[1] - pos.ry) / 0.014;
        }
      }

      const blueTrailPow = seqTime < 16.5 ? Math.min(1.5, blueSpeed * 0.55) : 0.0;
      const redTrailPow = seqTime >= 1.0 && seqTime < 16.5 ? Math.min(1.5, redSpeed * 0.55) : 0.0;

      if (glReady && gl && prog) {
        gl.viewport(0, 0, hollowCanvas.width, hollowCanvas.height);
        gl.useProgram(prog);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform2f(uRes, hollowCanvas.width, hollowCanvas.height);
        gl.uniform1f(uTime, elapsed);
        gl.uniform1f(uSeq, seqTime);
        gl.uniform2fv(uBlueHist, blueHist);
        gl.uniform2fv(uRedHist, redHist);
        gl.uniform1f(uBlueTrailPow, blueTrailPow);
        gl.uniform1f(uRedTrailPow, redTrailPow);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    };

    rafId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      if (gl) {
        if (buf) gl.deleteBuffer(buf);
        if (prog) gl.deleteProgram(prog);
        if (vs) gl.deleteShader(vs);
        if (fs) gl.deleteShader(fs);
      }
    };
  }, [lite]);

  return (
    <>
      <canvas
        ref={voidGlCanvasRef}
        className="fixed inset-0 w-screen h-screen pointer-events-none z-0"
        aria-hidden="true"
      />
      <canvas
        ref={voidInkCanvasRef}
        className="fixed inset-0 w-screen h-screen pointer-events-none z-[1]"
        aria-hidden="true"
      />
      <canvas
        ref={hollowGlCanvasRef}
        className="fixed inset-0 w-screen h-screen pointer-events-none z-[9997]"
        aria-hidden="true"
      />
      <canvas
        ref={shatterCanvasRef}
        className="fixed inset-0 w-screen h-screen pointer-events-none z-[9998]"
        aria-hidden="true"
      />
    </>
  );
};

// --- PixelShaderNightSky (Minecraft Shader Night Sky - Ultra Slow, Pure Sky Without Meteors) ---
export const SHADER_MOON_PATTERN: readonly (readonly number[])[] = [
  [1, 1, 2, 2, 2, 2, 2, 2],
  [1, 2, 2, 3, 3, 3, 3, 2],
  [1, 1, 3, 3, 4, 4, 3, 2],
  [1, 1, 3, 4, 4, 4, 3, 2],
  [1, 1, 3, 4, 4, 4, 3, 2],
  [1, 1, 3, 3, 4, 4, 3, 2],
  [1, 1, 2, 3, 3, 3, 3, 2],
  [1, 1, 2, 2, 2, 2, 2, 2],
];

const SHADER_MOON_COLORS: Record<number, string> = {
  1: '#9ec2ff',
  2: '#dcebff',
  3: '#f7faff',
  4: '#fff9e6',
};

interface PixelShaderNightSkyProps {
  lite?: boolean;
}

export const PixelShaderNightSky: React.FC<PixelShaderNightSkyProps> = ({ lite = false }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = (canvas.width = window.innerWidth || 1280);
    let height = (canvas.height = window.innerHeight || 720);
    ctx.imageSmoothingEnabled = false;

    const resize = () => {
      width = canvas.width = window.innerWidth || 1280;
      height = canvas.height = window.innerHeight || 720;
      ctx.imageSmoothingEnabled = false;
    };
    window.addEventListener('resize', resize, { passive: true });

    // 1. Sharp pixel stars on deep night blue sky
    const starCount = lite ? 140 : 260;
    const starColors = ['#ffffff', '#dce8ff', '#fff7d6', '#b8d4ff'];
    const stars = Array.from({ length: starCount }, () => ({
      x: Math.random(),
      y: Math.random() * 0.9,
      size: Math.random() > 0.78 ? 2.2 : 1.3,
      color: starColors[Math.floor(Math.random() * starColors.length)],
      alpha: 0.4 + Math.random() * 0.6,
      speed: 0.0005 + Math.random() * 0.0012,
      phase: Math.random() * Math.PI * 2,
    }));

    // 2. Procedural 3D Minecraft voxel cloud map
    const GRID_X = 72;
    const GRID_Z = 72;
    const cloudGrid = Array.from({ length: GRID_X }, () => new Uint8Array(GRID_Z));
    for (let i = 0; i < 36; i++) {
      let cx = Math.floor(Math.random() * GRID_X);
      let cz = Math.floor(Math.random() * GRID_Z);
      const len = 14 + Math.floor(Math.random() * 22);
      for (let s = 0; s < len; s++) {
        const w = 2 + Math.floor(Math.random() * 3);
        const d = 2 + Math.floor(Math.random() * 3);
        for (let dx = 0; dx < w; dx++) {
          for (let dz = 0; dz < d; dz++) {
            cloudGrid[(cx + dx) % GRID_X][(cz + dz) % GRID_Z] = 1;
          }
        }
        if (Math.random() > 0.35) {
          cx = (cx + (Math.random() > 0.5 ? 1 : -1) + GRID_X) % GRID_X;
        } else {
          cz = (cz + (Math.random() > 0.5 ? 1 : -1) + GRID_Z) % GRID_Z;
        }
      }
    }

    const hasCloud = (gx: number, gz: number) => {
      const ix = ((gx % GRID_X) + GRID_X) % GRID_X;
      const iz = ((gz % GRID_Z) + GRID_Z) % GRID_Z;
      return cloudGrid[ix][iz] === 1;
    };

    let moonProgress = 0.5;
    let cloudOffsetX = 0;

    const drawShaderMoon = (mx: number, my: number) => {
      const cell = Math.max(4, Math.floor(Math.min(width, height) * 0.0052));
      const totalSize = cell * 8;
      const startX = Math.floor(mx - totalSize / 2);
      const startY = Math.floor(my - totalSize / 2);

      // Outer atmospheric blue bloom
      const outerBloom = ctx.createRadialGradient(mx + cell, my, totalSize * 0.2, mx + cell, my, totalSize * 11);
      outerBloom.addColorStop(0, 'rgba(165, 208, 255, 0.52)');
      outerBloom.addColorStop(0.15, 'rgba(85, 140, 245, 0.28)');
      outerBloom.addColorStop(0.4, 'rgba(35, 72, 168, 0.11)');
      outerBloom.addColorStop(1, 'rgba(4, 10, 30, 0)');
      ctx.fillStyle = outerBloom;
      ctx.fillRect(mx - totalSize * 11, my - totalSize * 11, totalSize * 22, totalSize * 22);

      // Inner warm-white glow offset slightly toward right bright core
      const innerBloom = ctx.createRadialGradient(mx + cell * 1.2, my, cell * 0.5, mx + cell * 1.2, my, totalSize * 1.6);
      innerBloom.addColorStop(0, 'rgba(255, 252, 235, 0.92)');
      innerBloom.addColorStop(0.42, 'rgba(210, 232, 255, 0.55)');
      innerBloom.addColorStop(1, 'rgba(130, 180, 255, 0)');
      ctx.fillStyle = innerBloom;
      ctx.fillRect(mx - totalSize * 1.8, my - totalSize * 1.8, totalSize * 3.6, totalSize * 3.6);

      // 8x8 crisp shader moon pixels
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const val = SHADER_MOON_PATTERN[r][c];
          ctx.fillStyle = SHADER_MOON_COLORS[val] || '#dcebff';
          ctx.fillRect(startX + c * cell, startY + r * cell, cell, cell);
        }
      }
    };

    const drawClouds = (moonWorldX: number, moonWorldZ: number) => {
      const tileSize = 18;
      const cloudBottomY = 48;
      const cloudTopY = 53;
      const minZ = 16;
      const maxZ = 250;
      const horizonY = height * 0.72;
      const fov = Math.max(width, height) * 0.62;
      const shiftX = cloudOffsetX % GRID_X;
      const baseTileX = Math.floor(cloudOffsetX);
      const fracX = shiftX - Math.floor(shiftX);
      const halfSpanX = lite ? 12 : 16;
      const zSteps = lite ? 14 : 18;

      const project = (wx: number, wy: number, wz: number) => {
        const inv = fov / wz;
        return {
          x: width * 0.5 + wx * inv,
          y: horizonY - wy * inv,
        };
      };

      const drawQuad = (
        p1: { x: number; y: number },
        p2: { x: number; y: number },
        p3: { x: number; y: number },
        p4: { x: number; y: number },
        fill: string
      ) => {
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.lineTo(p3.x, p3.y);
        ctx.lineTo(p4.x, p4.y);
        ctx.closePath();
        ctx.fill();
      };

      for (let gzIdx = zSteps; gzIdx >= 1; gzIdx--) {
        const wz0 = minZ + ((gzIdx - 1) / zSteps) * (maxZ - minZ);
        const wz1 = wz0 + (maxZ - minZ) / zSteps;
        if (wz0 < minZ) continue;
        const depthFade = Math.max(0, Math.min(1, 1 - (wz0 - minZ) / (maxZ - minZ)));
        const fogAlpha = Math.pow(depthFade, 0.85) * 0.82;
        if (fogAlpha <= 0.04) continue;

        for (let dx = -halfSpanX; dx <= halfSpanX; dx++) {
          const gx = baseTileX + dx;
          if (!hasCloud(gx, gzIdx)) continue;

          const wx0 = (dx - fracX) * tileSize;
          const wx1 = wx0 + tileSize;

          const moonDist = Math.hypot(wx0 * 0.01 - moonWorldX, wz0 * 0.01 - moonWorldZ);
          const moonLight = Math.max(0, Math.min(1, 1 - moonDist / 2.2));

          // Bottom face (cool night indigo, softly silvered near moon)
          const b0 = project(wx0, cloudBottomY, wz0);
          const b1 = project(wx1, cloudBottomY, wz0);
          const b2 = project(wx1, cloudBottomY, wz1);
          const b3 = project(wx0, cloudBottomY, wz1);
          const br = Math.round(42 + moonLight * 98);
          const bg = Math.round(62 + moonLight * 112);
          const bb = Math.round(108 + moonLight * 110);
          drawQuad(b0, b1, b2, b3, `rgba(${br}, ${bg}, ${bb}, ${(fogAlpha * 0.78).toFixed(3)})`);

          // Front vertical face
          if (!hasCloud(gx, gzIdx - 1)) {
            const t0 = project(wx0, cloudTopY, wz0);
            const t1 = project(wx1, cloudTopY, wz0);
            const fr = Math.round(58 + moonLight * 124);
            const fg = Math.round(82 + moonLight * 122);
            const fb = Math.round(134 + moonLight * 96);
            drawQuad(b0, b1, t1, t0, `rgba(${fr}, ${fg}, ${fb}, ${(fogAlpha * 0.88).toFixed(3)})`);
          }

          // Side face facing center camera / moon
          if (wx0 > 0 && !hasCloud(gx - 1, gzIdx)) {
            const t0 = project(wx0, cloudTopY, wz0);
            const t3 = project(wx0, cloudTopY, wz1);
            const sr = Math.round(50 + moonLight * 112);
            const sg = Math.round(72 + moonLight * 118);
            const sb = Math.round(124 + moonLight * 102);
            drawQuad(b0, t0, t3, b3, `rgba(${sr}, ${sg}, ${sb}, ${(fogAlpha * 0.8).toFixed(3)})`);
          } else if (wx1 < 0 && !hasCloud(gx + 1, gzIdx)) {
            const t1 = project(wx1, cloudTopY, wz0);
            const t2 = project(wx1, cloudTopY, wz1);
            const sr = Math.round(50 + moonLight * 112);
            const sg = Math.round(72 + moonLight * 118);
            const sb = Math.round(124 + moonLight * 102);
            drawQuad(b1, t1, t2, b2, `rgba(${sr}, ${sg}, ${sb}, ${(fogAlpha * 0.8).toFixed(3)})`);
          }
        }
      }
    };

    let rafId = 0;
    let prevNow = performance.now();

    const frame = (now: number) => {
      rafId = requestAnimationFrame(frame);
      if (document.hidden) {
        prevNow = now;
        return;
      }

      const dt = Math.min(0.05, Math.max(0.001, (now - prevNow) / 1000));
      prevNow = now;
      const frameScale = dt * 60;

      // Sky gradient (#020512 -> #071330 -> #142a5c -> #26427d)
      const skyGrad = ctx.createLinearGradient(0, 0, 0, height);
      skyGrad.addColorStop(0, '#020512');
      skyGrad.addColorStop(0.35, '#071330');
      skyGrad.addColorStop(0.72, '#142a5c');
      skyGrad.addColorStop(1, '#26427d');
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, width, height);

      // Stars
      for (const s of stars) {
        const twinkle = 0.62 + 0.38 * Math.sin(now * s.speed + s.phase);
        ctx.globalAlpha = s.alpha * twinkle;
        ctx.fillStyle = s.color;
        ctx.fillRect(Math.floor(s.x * width), Math.floor(s.y * height), s.size, s.size);
      }
      ctx.globalAlpha = 1;

      // Ultra-slow single 8x8 shader moon
      moonProgress = (moonProgress + 0.000004 * frameScale) % 1;
      const moonX = width * (0.14 + moonProgress * 0.72);
      const moonY = height * (0.28 - Math.sin(moonProgress * Math.PI) * 0.14);
      drawShaderMoon(moonX, moonY);

      // Ultra-slow 3D Minecraft voxel clouds
      cloudOffsetX += 0.0022 * frameScale;
      const moonNormX = (moonX / Math.max(1, width) - 0.5) * 2.2;
      drawClouds(moonNormX, 1.4);
    };

    rafId = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [lite]);

  return (
    <canvas
      ref={canvasRef}
      data-testid="pixel-shader-night-sky"
      className="fixed inset-0 w-screen h-screen pointer-events-none z-0 pixel-canvas"
      aria-hidden="true"
    />
  );
};


