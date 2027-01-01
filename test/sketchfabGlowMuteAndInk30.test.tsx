// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { render, fireEvent, waitFor, cleanup } from '@testing-library/react';
import http from 'http';
import fs from 'fs';
import path from 'path';
import handler from '../api/index';
import ChatInput from '../src/components/ChatInput';
import { Model3DPanel } from '../src/components/Model3DPanel';
import { AIMode, Language, Theme } from '../src/types';

const ROOT = process.cwd();
const readRepo = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

const makeChatInputProps = (
  overrides: Partial<React.ComponentProps<typeof ChatInput>> = {}
): React.ComponentProps<typeof ChatInput> => ({
  input: '',
  suggestion: '',
  isThinking: false,
  isRecording: false,
  isTranscribing: false,
  micError: null,
  readAloudEnabled: false,
  isSpeaking: false,
  isFocused: false,
  theme: Theme.DARK,
  mode: AIMode.CHAT,
  language: Language.ENGLISH,
  attachments: [],
  t: {
    clearInput: 'Clear',
    commandPlaceholder: 'Type command',
    placeholder: 'Ask anything',
    micListening: '',
    micTranscribing: '',
    sendMessage: 'Send',
    readAloudEnable: 'Enable read aloud',
    readAloudEnabled: 'Read aloud enabled',
    readAloudStop: 'Stop speaking',
  } as any,
  modeStyles: {},
  mentionMenu: null,
  mentionIndex: 0,
  magicChips: [],
  typingParticles: [],
  tiltStyle: {},
  chatMousePos: { x: 0, y: 0 },
  wpm: 0,
  isCyberpunkDeleting: false,
  isMatrixFading: false,
  isClearingText: false,
  isClearLocked: false,
  isBlackHoleActive: false,
  isSucking: false,
  isExploding: false,
  onInputChange: vi.fn(),
  onInputKeyDown: vi.fn(),
  onSend: vi.fn(),
  onClear: vi.fn(),
  onAttachImageClick: vi.fn(),
  onAttachMediaClick: vi.fn(),
  onAttachFileClick: vi.fn(),
  onAttachFolderClick: vi.fn(),
  onToggleRecording: vi.fn(),
  onToggleReadAloud: vi.fn(),
  onStopSpeaking: vi.fn(),
  onChangeNarratorVoice: vi.fn(),
  onFocus: vi.fn(),
  onBlur: vi.fn(),
  onRemoveAttachment: vi.fn(),
  onSuggestionClick: vi.fn(),
  onMentionSelect: vi.fn(),
  nukeConversation: vi.fn(),
  chatBarRef: React.createRef<HTMLDivElement>() as React.RefObject<HTMLDivElement>,
  textareaRef: React.createRef<HTMLTextAreaElement>() as React.RefObject<HTMLTextAreaElement>,
  replyTo: null,
  onCancelReply: vi.fn(),
  ...overrides,
  onShowTools: overrides.onShowTools ?? vi.fn(),
});

async function callApi(route: string): Promise<{ status: number; json: any }> {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      (handler as any)(req, res);
    });
    server.listen(0, '127.0.0.1', async () => {
      const addr = server.address() as any;
      try {
        const resp = await fetch(`http://127.0.0.1:${addr.port}${route}`);
        const json = await resp.json().catch(() => null);
        resolve({ status: resp.status, json });
      } catch (err) {
        reject(err);
      } finally {
        server.close();
      }
    });
  });
}

describe('Gojo MP3 Cutoff Fix + Glow Bubble + Mute Narrator + Void Ink + Sketchfab (30 tests)', () => {
  const realFetch = globalThis.fetch;
  const origToken = process.env.SKETCHFAB_API_TOKEN;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = realFetch;
    if (origToken === undefined) delete process.env.SKETCHFAB_API_TOKEN;
    else process.env.SKETCHFAB_API_TOKEN = origToken;
  });

  // 1..6: Gojo MP3 early-cutoff fix
  it('01: App.tsx stopHollowAudio refuses to interrupt actively playing MP3 unless force=true', () => {
    const app = readRepo('src/App.tsx');
    expect(app).toContain('const stopHollowAudio = useCallback((force = false) =>');
    expect(app).toContain('if (!force && !audio.ended && !audio.paused && audio.currentTime > 0.05)');
  });

  it('02: App.tsx forces stopHollowAudio(true) only on unmount or leaving Theme.UNKNOWN', () => {
    const app = readRepo('src/App.tsx');
    const forceCalls = (app.match(/stopHollowAudio\(true\)/g) || []).length;
    expect(forceCalls).toBe(2);
  });

  it('03: App.tsx guards audio.load() on readyState === 0 and currentTime reset on > 0.01', () => {
    const app = readRepo('src/App.tsx');
    expect(app).toContain("if (typeof audio.load === 'function' && audio.readyState === 0)");
    expect(app).toContain('if (audio.readyState >= 1 && audio.currentTime > 0.01)');
  });

  it('04: App.tsx retries play() once on transient AbortError during cold-load buffering', () => {
    const app = readRepo('src/App.tsx');
    expect(app).toContain("err?.name === 'AbortError' && !audio.ended");
  });

  it('05: AmbientEffects holds seqTime steady during mid-song buffer underrun (readyState < 2)', () => {
    const amb = readRepo('src/components/AmbientEffects.tsx');
    expect(amb).toContain('else if (!audioEl.paused && audioEl.readyState < 2)');
    expect(amb).toContain('seqTime = state.maxSeqTime;');
  });

  it('06: AmbientEffects blocks restoring/idle transition while Gojo MP3 is still playing', () => {
    const amb = readRepo('src/components/AmbientEffects.tsx');
    expect(amb).toContain('const audioStillPlaying = Boolean(');
    expect(amb).toContain('seqTime >= HOLLOW_PURPLE_TIMELINE.restoreTime && !audioStillPlaying');
    expect(amb).toContain('seqTime >= HOLLOW_PURPLE_TIMELINE.idleTime && !audioStillPlaying');
  });

  // 7..10: .glow-bubble hover transition & subtle neon glow
  it('07: .cyberpunk .glow-bubble configures smooth transform & glow transition', () => {
    const css = readRepo('src/index.css');
    expect(css).toContain('transition: transform 0.28s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.28s ease, border-color 0.28s ease;');
    expect(css).toContain('will-change: transform;');
  });

  it('08: .cyberpunk .glow-bubble:hover applies scale(1.012) and subtle neon shadow', () => {
    const css = readRepo('src/index.css');
    expect(css).toContain('transform: scale(1.012);');
    expect(css).toContain('box-shadow: 0 0 18px rgba(217, 70, 239, 0.26), 0 0 36px rgba(56, 189, 248, 0.16);');
  });

  // 9..12: Hide narrator picker (LookOut3D v) when speaker is muted
  it('09: ChatInput hides narrator-picker-btn when readAloudEnabled=false and isSpeaking=false', () => {
    const { queryByTestId } = render(
      <ChatInput {...makeChatInputProps({ readAloudEnabled: false, isSpeaking: false })} />
    );
    expect(queryByTestId('narrator-picker-btn')).toBeNull();
  });

  it('10: ChatInput shows narrator-picker-btn when readAloudEnabled=true', () => {
    const { queryByTestId } = render(
      <ChatInput {...makeChatInputProps({ readAloudEnabled: true, isSpeaking: false })} />
    );
    expect(queryByTestId('narrator-picker-btn')).not.toBeNull();
  });

  it('11: ChatInput shows narrator-picker-btn when isSpeaking=true', () => {
    const { queryByTestId } = render(
      <ChatInput {...makeChatInputProps({ readAloudEnabled: false, isSpeaking: true })} />
    );
    expect(queryByTestId('narrator-picker-btn')).not.toBeNull();
  });

  it('12: ChatInput closes narrator modal automatically when speaker turns off', () => {
    const { getByTestId, queryByTestId, rerender } = render(
      <ChatInput {...makeChatInputProps({ readAloudEnabled: true, isSpeaking: false })} />
    );
    fireEvent.click(getByTestId('narrator-picker-btn'));
    expect(queryByTestId('narrator-picker-modal')).not.toBeNull();
    rerender(<ChatInput {...makeChatInputProps({ readAloudEnabled: false, isSpeaking: false })} />);
    expect(queryByTestId('narrator-picker-modal')).toBeNull();
    expect(queryByTestId('narrator-picker-btn')).toBeNull();
  });

  // 13..17: UnlimitedVoidBackground sleek ink slash clear of the black hole
  it('13: UnlimitedVoidBackground removes oversized jagged h*0.132 polygon slab', () => {
    expect(readRepo('src/components/AmbientEffects.tsx')).not.toContain('h * 0.132');
  });

  it('14: UnlimitedVoidBackground places sleek lengthened ink slash in upper-right space and scales down surrounding ink', () => {
    const src = readRepo('src/components/AmbientEffects.tsx');
    expect(src).toContain('x: width * 0.89,');
    expect(src).toContain('y: height * 0.20,');
    expect(src).toContain('scale: 0.78 * unit * sBrush,');
    expect(src).toContain('scale: 0.76 * unit * sB,');
    expect(src).toContain('scale: 0.58 * unit * sA,');
    expect(src).toContain('scale: 0.32 * unit * sB,');
  });

  it('15: UnlimitedVoidBackground extends dry brush strokeLen to w * 0.48 and slims halfThickness to h * 0.066 with right taper', () => {
    const src = readRepo('src/components/AmbientEffects.tsx');
    expect(src).toContain('const strokeLen = w * 0.48;');
    expect(src).toContain('(h * 0.066)');
    expect(src).toContain('const rightTaper =');
  });

  it('16: UnlimitedVoidBackground uses high-quality smoothing & bumps stamp cache to v4', () => {
    const src = readRepo('src/components/AmbientEffects.tsx');
    expect(src).toContain("inkCtx.imageSmoothingQuality = 'high';");
    expect(src).toContain("const cacheKey = lite ? 'lite_v4' : 'full_v4';");
  });

  it('17: UnlimitedVoidBackground caps dry-brush spine stroke width to 2.0px', () => {
    expect(readRepo('src/components/AmbientEffects.tsx')).toContain('Math.min(2.0, Math.max(0.75,');
  });

  // 18..23: Backend Sketchfab API proxy routes
  it('18: GET /api/sketchfab/search rejects empty query with 400', async () => {
    const res = await callApi('/api/sketchfab/search?q=');
    expect(res.status).toBe(400);
    expect(res.json?.ok).toBe(false);
  });

  it('19: GET /api/sketchfab/search ranks by viewCount + likeCount*25 and auto-picks bestUid', async () => {
    delete process.env.SKETCHFAB_API_TOKEN;
    globalThis.fetch = vi.fn(async (input: any) => {
      if (String(input).startsWith('https://api.sketchfab.com/v3/search')) {
        return new Response(
          JSON.stringify({
            results: [
              { uid: 'aaaa1111bbbb2222cccc3333dddd4444', name: 'Low', viewCount: 100, likeCount: 2, isDownloadable: true },
              { uid: '9999aaaa8888bbbb7777cccc6666dddd', name: 'TopGT', viewCount: 15000, likeCount: 900, isDownloadable: true },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return realFetch(input);
    }) as any;

    const res = await callApi('/api/sketchfab/search?q=car');
    expect(res.status).toBe(200);
    expect(res.json?.bestUid).toBe('9999aaaa8888bbbb7777cccc6666dddd');
    expect(res.json?.models[0]?.embedUrl).toBe(
      'https://sketchfab.com/models/9999aaaa8888bbbb7777cccc6666dddd/embed?autostart=1&ui_infos=0&ui_controls=0&ui_settings=0&ui_inspector=0&ui_ar=0&ui_vr=0&ui_help=0&ui_hint=0&ui_watermark=0&ui_watermark_link=0&ui_annotations=0&ui_stop=0'
    );
  });

  it('20: GET /api/sketchfab/search supports sort=likes', async () => {
    globalThis.fetch = vi.fn(async (input: any) => {
      const url = String(input);
      if (url.startsWith('https://api.sketchfab.com/v3/search')) {
        expect(url).toContain('sort_by=-likeCount');
        return new Response(
          JSON.stringify({
            results: [
              { uid: '11111111111111111111111111111111', name: 'Views', viewCount: 9000, likeCount: 2 },
              { uid: '22222222222222222222222222222222', name: 'Likes', viewCount: 1000, likeCount: 500 },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return realFetch(input);
    }) as any;

    const res = await callApi('/api/sketchfab/search?q=dragon&sort=likes');
    expect(res.status).toBe(200);
    expect(res.json?.bestUid).toBe('22222222222222222222222222222222');
  });

  it('21: GET /api/sketchfab/search strips bad UIDs, javascript: thumbnails, and spoofed hosts', async () => {
    globalThis.fetch = vi.fn(async (input: any) => {
      if (String(input).startsWith('https://api.sketchfab.com/v3/search')) {
        return new Response(
          JSON.stringify({
            results: [
              { uid: '../evil', name: 'Bad' },
              {
                uid: 'abcdef0123456789abcdef0123456789',
                name: 'Safe',
                viewerUrl: 'https://evil.example/x',
                thumbnails: { images: [{ width: 320, url: 'javascript:alert(1)' }] },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return realFetch(input);
    }) as any;

    const res = await callApi('/api/sketchfab/search?q=robot');
    expect(res.status).toBe(200);
    expect(res.json?.models.length).toBe(1);
    expect(res.json?.models[0]?.thumbnailUrl).toBeNull();
    expect(res.json?.models[0]?.viewerUrl).toBe('https://sketchfab.com/models/abcdef0123456789abcdef0123456789');
  });

  it('22: GET /api/sketchfab/download/:uid validates UID and reports missing server token', async () => {
    delete process.env.SKETCHFAB_API_TOKEN;
    const bad = await callApi('/api/sketchfab/download/bad-uid');
    expect(bad.status).toBe(400);
    const noTok = await callApi('/api/sketchfab/download/abcdef0123456789abcdef0123456789');
    expect(noTok.status).toBe(400);
    expect(noTok.json?.tokenRequired).toBe(true);
  });

  it('23: GET /api/sketchfab/download/:uid forwards server token and blocks private IPs', async () => {
    process.env.SKETCHFAB_API_TOKEN = 'secret-test-tok';
    let authHdr = '';
    globalThis.fetch = vi.fn(async (input: any, init?: any) => {
      if (String(input).startsWith('https://api.sketchfab.com/v3/models/')) {
        authHdr = String(init?.headers?.Authorization || '');
        return new Response(
          JSON.stringify({
            glb: { url: 'https://downloads.sketchfab.com/ok.glb', expires: 300 },
            gltf: { url: 'https://127.0.0.1/no.zip', expires: 300 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return realFetch(input);
    }) as any;

    const res = await callApi('/api/sketchfab/download/abcdef0123456789abcdef0123456789');
    expect(res.status).toBe(200);
    expect(authHdr).toBe('Token secret-test-tok');
    expect(res.json?.glbUrl).toBe('https://downloads.sketchfab.com/ok.glb');
    expect(res.json?.gltfUrl).toBeNull();
    expect(JSON.stringify(res.json)).not.toContain('secret-test-tok');
  });

  // 24..28: Model3DPanel UI integration
  it('24: Model3DPanel renders pure canvas without search bar, text chrome, or API key UI on 4D shapes', () => {
    const { queryByTestId } = render(
      <Model3DPanel config='{"title":"Sports Car","category":"shape_4d","model4d":{"shape":"tesseract"}}' />
    );
    expect(queryByTestId('themaster-3d-bar')).toBeNull();
    expect(queryByTestId('sketchfab-toggle-btn')).toBeNull();
    expect(queryByTestId('sketchfab-search-bar')).toBeNull();
  });

  it('25: Model3DPanel keeps 4D shape simulation on local engine without auto-searching Sketchfab', () => {
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as any;
    render(<Model3DPanel config='{"title":"Katana","category":"shape_4d","model4d":{"shape":"tesseract"}}' />);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('26: Standard 3D model auto-picks top Sketchfab model and mounts sandboxed iframe + hover download/play icons', async () => {
    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          ok: true,
          tokenConfigured: true,
          bestUid: '1234567890abcdef1234567890abcdef',
          models: [
            {
              uid: '1234567890abcdef1234567890abcdef',
              name: 'Top Dragon',
              author: 'Art',
              viewCount: 42000,
              likeCount: 3100,
              commentCount: 5,
              faceCount: 1000,
              vertexCount: 500,
              isDownloadable: true,
              thumbnailUrl: null,
              viewerUrl: 'https://sketchfab.com/models/1234567890abcdef1234567890abcdef',
              embedUrl: 'https://sketchfab.com/models/1234567890abcdef1234567890abcdef/embed?autostart=1&ui_infos=0&ui_controls=0',
              popularityScore: 119500,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    ) as any;

    const { getByTestId, queryByTestId } = render(
      <Model3DPanel config='{"title":"Dragon","parts":[]}' />
    );
    await waitFor(() => expect(queryByTestId('sketchfab-viewer-wrap')).not.toBeNull());
    expect(getByTestId('sketchfab-download-btn')).toBeTruthy();
    expect(getByTestId('sketchfab-play-btn')).toBeTruthy();
    expect(getByTestId('sketchfab-viewer-wrap').querySelector('iframe')?.getAttribute('src')).toContain(
      '1234567890abcdef1234567890abcdef'
    );
  });

  it('27: Failed Sketchfab search falls back silently to local 3D simulation without error chrome', async () => {
    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({ ok: false, error: 'Sketchfab error (502).' }),
        { status: 502, headers: { 'Content-Type': 'application/json' } }
      )
    ) as any;

    const { queryByTestId } = render(
      <Model3DPanel config='{"title":"Car","parts":[]}' />
    );
    await waitFor(() => expect((globalThis.fetch as any).mock.calls.length).toBeGreaterThan(0));
    expect(queryByTestId('sketchfab-viewer-wrap')).toBeNull();
    expect(queryByTestId('sketchfab-back-local-btn')).toBeNull();
  });

  it('28: .env.example declares SKETCHFAB_API_TOKEN placeholder without hardcoded secret', () => {
    expect(readRepo('.env.example')).toMatch(/^SKETCHFAB_API_TOKEN=$/m);
  });

  // 29..30: Repo invariants
  it('29: Zero regex lookbehinds introduced in modified src/ and api/ files', () => {
    for (const rel of ['src/App.tsx', 'src/components/ChatInput.tsx', 'src/components/AmbientEffects.tsx', 'src/components/Model3DPanel.tsx', 'api/_app.ts']) {
      expect(readRepo(rel)).not.toContain('(?<');
    }
  });

  it('30: src/ strictly keeps 98 files', () => {
    expect(walkFiles(path.join(ROOT, 'src')).length).toBe(98);
  });
});
