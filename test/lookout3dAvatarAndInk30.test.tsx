// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { render, fireEvent, waitFor, cleanup } from '@testing-library/react';
import http from 'http';
import fs from 'fs';
import path from 'path';
import handler from '../api/index';
import ChatInput from '../src/components/ChatInput';
import {
  NARRATOR_VOICES,
  resolveNarratorForText,
} from '../src/lib/narratorVoices';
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

const EXPECTED_LOOKOUT_PFP =
  "https://static.wikia.nocookie.net/lookout3dpedia/images/a/a4/LookOut3D%27s_PFP.webp/revision/latest/scale-to-width/360?cb=20260214191046";

const makeChatInputProps = (
  overrides: Partial<React.ComponentProps<typeof ChatInput>> = {}
): React.ComponentProps<typeof ChatInput> => ({
  input: '',
  suggestion: '',
  isThinking: false,
  isRecording: false,
  isTranscribing: false,
  micError: null,
  readAloudEnabled: true,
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
  isToolsMenuOpen: false,
  onInputChange: vi.fn(),
  onInputKeyDown: vi.fn(),
  onSend: vi.fn(),
  onClear: vi.fn(),
  onToggleRecording: vi.fn(),
  onToggleReadAloud: vi.fn(),
  onStopSpeaking: vi.fn(),
  onFocus: vi.fn(),
  onBlur: vi.fn(),
  onRemoveAttachment: vi.fn(),
  onSuggestionClick: vi.fn(),
  onMentionSelect: vi.fn(),
  nukeConversation: vi.fn(),
  chatBarRef: { current: null } as React.RefObject<HTMLDivElement>,
  textareaRef: { current: null } as React.RefObject<HTMLTextAreaElement>,
  replyTo: null,
  onCancelReply: vi.fn(),
  onShowTools: vi.fn(),
  isEcoMode: false,
  onToggleEco: vi.fn(),
  chargeProgress: 0,
  startCharge: vi.fn(),
  endCharge: vi.fn(),
  onOpenPromptBuilder: vi.fn(),
  narratorVoice: 'lookout3d',
  preferredEnglishNarrator: 'lookout3d',
  preferredJapaneseNarrator: 'gojo_satoru',
  onChangeNarratorVoice: vi.fn(),
  ...overrides,
});

const realFetch = globalThis.fetch;

async function callApi(routePath: string) {
  const server = http.createServer((req, res) => {
    handler(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  try {
    const resp = await realFetch(`http://127.0.0.1:${address.port}${routePath}`);
    const ab = await resp.arrayBuffer();
    const buffer = Buffer.from(ab);
    let json: any = null;
    try {
      json = JSON.parse(buffer.toString('utf8'));
    } catch {
      json = null;
    }
    return { status: resp.status, headers: resp.headers, buffer, json };
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('LookOut3D Wikia PFP Proxy & Fallback + Void Ink Sizing (30 tests)', () => {
  beforeEach(() => {
    globalThis.fetch = realFetch;
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = realFetch;
    vi.restoreAllMocks();
  });

  // 1..5: LookOut3D preset contract
  it('01: NARRATOR_VOICES.lookout3d uses the exact Wikia LookOut3D PFP URL', () => {
    expect(NARRATOR_VOICES.lookout3d.avatarUrl).toBe(EXPECTED_LOOKOUT_PFP);
  });

  it('02: LookOut3D preset preserves Fish Audio reference and English metadata', () => {
    expect(NARRATOR_VOICES.lookout3d.id).toBe('lookout3d');
    expect(NARRATOR_VOICES.lookout3d.name).toBe('LookOut3D');
    expect(NARRATOR_VOICES.lookout3d.lang).toBe('en');
    expect(NARRATOR_VOICES.lookout3d.fishReferenceId).toBe('16749e5a6bfc4b32b5a7f913acf902f4');
  });

  it('03: resolveNarratorForText returns LookOut3D with its PFP URL when selected', () => {
    const preset = resolveNarratorForText('lookout3d', 'Hello builders!', 'en');
    expect(preset.id).toBe('lookout3d');
    expect(preset.avatarUrl).toBe(EXPECTED_LOOKOUT_PFP);
  });

  it('04: All 5 narrators define HTTPS avatarUrl values', () => {
    for (const id of ['lookout3d', 'mitsuri', 'grox', 'gojo_satoru', 'villager'] as const) {
      expect(NARRATOR_VOICES[id].avatarUrl).toMatch(/^https:\/\//);
    }
  });

  it('05: api/_app.ts maps lookout3d to exact Wikia URL with lookout3dpedia Fandom Referer', () => {
    const apiSrc = readRepo('api/_app.ts');
    expect(apiSrc).toContain(EXPECTED_LOOKOUT_PFP);
    expect(apiSrc).toContain('referer: "https://lookout3dpedia.fandom.com/"');
  });

  // 6..15: Backend /api/narrator-avatar/:id proxy endpoint
  it('06: GET /api/narrator-avatar/unknown rejects non-allowlisted IDs with 404 (no SSRF)', async () => {
    const res = await callApi('/api/narrator-avatar/http%3A%2F%2F169.254.169.254');
    expect(res.status).toBe(404);
    expect(res.json?.ok).toBe(false);
  });

  it('07: GET /api/narrator-avatar/mitsuri fetches allowlisted Pinterest avatar and returns image bytes', async () => {
    let seenUrl = '';
    let seenReferer = '';
    globalThis.fetch = vi.fn(async (input: any, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('http://127.0.0.1:')) return realFetch(input, init);
      seenUrl = url;
      seenReferer = String((init?.headers as Record<string, string>)?.Referer || '');
      return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), {
        status: 200,
        headers: { 'Content-Type': 'image/jpeg' },
      });
    }) as any;

    const res = await callApi('/api/narrator-avatar/mitsuri');
    expect(res.status).toBe(200);
    expect(seenUrl).toContain('pinimg.com');
    expect(seenReferer).toBe('https://www.pinterest.com/');
    expect(res.headers.get('content-type')).toBe('image/jpeg');
    expect(res.headers.get('cross-origin-resource-policy')).toBe('cross-origin');
  });

  it('08: GET /api/narrator-avatar/grox caches valid response in memory to skip repeat upstream fetch', async () => {
    let fetchCount = 0;
    globalThis.fetch = vi.fn(async (input: any, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('http://127.0.0.1:')) return realFetch(input, init);
      fetchCount += 1;
      return new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), {
        status: 200,
        headers: { 'Content-Type': 'image/png' },
      });
    }) as any;

    const first = await callApi('/api/narrator-avatar/grox');
    const second = await callApi('/api/narrator-avatar/grox');
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(fetchCount).toBe(1);
    expect(second.headers.get('cache-control')).toContain('max-age=86400');
  });

  it('09: GET /api/narrator-avatar/villager rejects non-image HTML challenge and tries wsrv fallback', async () => {
    const calledUrls: string[] = [];
    globalThis.fetch = vi.fn(async (input: any, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('http://127.0.0.1:')) return realFetch(input, init);
      calledUrls.push(url);
      if (calledUrls.length === 1) {
        return new Response('<html>CF Challenge</html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      }
      return new Response(new Uint8Array([0x52, 0x49, 0x46, 0x46]), {
        status: 200,
        headers: { 'Content-Type': 'image/webp' },
      });
    }) as any;

    const res = await callApi('/api/narrator-avatar/villager');
    expect(res.status).toBe(200);
    expect(calledUrls).toHaveLength(2);
    expect(calledUrls[1]).toContain('https://wsrv.nl/?url=');
    expect(res.headers.get('content-type')).toBe('image/webp');
  });

  it('10: GET /api/narrator-avatar/gojo_satoru returns 502 if both upstream and wsrv fail', async () => {
    globalThis.fetch = vi.fn(async (input: any, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('http://127.0.0.1:')) return realFetch(input, init);
      return new Response('Forbidden', { status: 403, headers: { 'Content-Type': 'text/html' } });
    }) as any;

    const res = await callApi('/api/narrator-avatar/gojo_satoru');
    expect(res.status).toBe(502);
    expect(res.json?.ok).toBe(false);
  });

  it('11: GET /api/narrator-avatar/lookout3d sends Fandom Referer and Sec-Fetch-Dest image headers', async () => {
    let seenHeaders: Record<string, string> = {};
    globalThis.fetch = vi.fn(async (input: any, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('http://127.0.0.1:')) return realFetch(input, init);
      seenHeaders = (init?.headers as Record<string, string>) || {};
      return new Response(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x01]), {
        status: 200,
        headers: { 'Content-Type': 'image/webp' },
      });
    }) as any;

    const res = await callApi('/api/narrator-avatar/lookout3d');
    expect(res.status).toBe(200);
    expect(seenHeaders.Referer).toBe('https://lookout3dpedia.fandom.com/');
    expect(seenHeaders['Sec-Fetch-Dest']).toBe('image');
    expect(res.headers.get('content-type')).toBe('image/webp');
  });

  it('12: GET /api/narrator-avatar/lookout3d trims uppercase/whitespace ID normalization cleanly', async () => {
    // Cache hit from test 11 proves case-insensitive normalization works without hitting upstream
    globalThis.fetch = vi.fn(async (input: any, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('http://127.0.0.1:')) return realFetch(input, init);
      throw new Error('Should have served from cache');
    }) as any;

    const res = await callApi('/api/narrator-avatar/%20LookOut3D%20');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/webp');
  });

  it('13: api/_app.ts caps narrator avatar payload at 5MB', () => {
    expect(readRepo('api/_app.ts')).toContain('ab.byteLength > 5 * 1024 * 1024');
  });

  it('14: api/_app.ts requires image/* content-type before caching narrator avatar', () => {
    expect(readRepo('api/_app.ts')).toContain("if (!ct.startsWith('image/')) return null;");
  });

  it('15: api/_app.ts includes all 5 narrator IDs in NARRATOR_AVATAR_SOURCES allowlist', () => {
    const apiSrc = readRepo('api/_app.ts');
    for (const id of ['lookout3d:', 'mitsuri:', 'grox:', 'gojo_satoru:', 'villager:']) {
      expect(apiSrc).toContain(id);
    }
  });

  // 16..22: ChatInput narrator picker UI multi-stage avatar fallback
  it('16: ChatInput initially renders LookOut3D card img with exact Wikia PFP URL and referrerPolicy=no-referrer', () => {
    const { getByTestId } = render(<ChatInput {...makeChatInputProps()} />);
    fireEvent.click(getByTestId('narrator-picker-btn'));
    const card = getByTestId('narrator-card-lookout3d');
    const img = card.querySelector('img');
    expect(img).not.toBeNull();
    expect(img?.getAttribute('src')).toBe(EXPECTED_LOOKOUT_PFP);
    expect(img?.getAttribute('referrerpolicy') || img?.getAttribute('referrerPolicy')).toBe('no-referrer');
  });

  it('17: First img error on LookOut3D switches cleanly to same-origin /api/narrator-avatar/lookout3d', () => {
    const { getByTestId } = render(<ChatInput {...makeChatInputProps()} />);
    fireEvent.click(getByTestId('narrator-picker-btn'));
    const card = getByTestId('narrator-card-lookout3d');
    const img0 = card.querySelector('img')!;
    fireEvent.error(img0);
    const img1 = card.querySelector('img');
    expect(img1).not.toBeNull();
    expect(img1?.getAttribute('src')).toBe('/api/narrator-avatar/lookout3d');
    expect(img1?.getAttribute('referrerpolicy')).toBeNull();
  });

  it('18: Second img error on /api/narrator-avatar/lookout3d falls back to clean text label', () => {
    const { getByTestId } = render(<ChatInput {...makeChatInputProps()} />);
    fireEvent.click(getByTestId('narrator-picker-btn'));
    const card = getByTestId('narrator-card-lookout3d');
    fireEvent.error(card.querySelector('img')!);
    fireEvent.error(card.querySelector('img')!);
    expect(card.querySelector('img')).toBeNull();
    expect(card.textContent).toContain('LookOut3D');
  });

  it('19: Avatar error on LookOut3D stays isolated and keeps Mitsuri & Grox external URLs intact', () => {
    const { getByTestId } = render(<ChatInput {...makeChatInputProps()} />);
    fireEvent.click(getByTestId('narrator-picker-btn'));
    const lookoutCard = getByTestId('narrator-card-lookout3d');
    fireEvent.error(lookoutCard.querySelector('img')!);
    expect(lookoutCard.querySelector('img')?.getAttribute('src')).toBe('/api/narrator-avatar/lookout3d');
    expect(getByTestId('narrator-card-mitsuri').querySelector('img')?.getAttribute('src')).toBe(
      NARRATOR_VOICES.mitsuri.avatarUrl
    );
    expect(getByTestId('narrator-card-grox').querySelector('img')?.getAttribute('src')).toBe(
      NARRATOR_VOICES.grox.avatarUrl
    );
  });

  it('20: Selecting LookOut3D card calls onChangeNarratorVoice("lookout3d") and closes modal', async () => {
    const onChange = vi.fn();
    const { getByTestId, queryByTestId } = render(
      <ChatInput {...makeChatInputProps({ narratorVoice: 'grox', onChangeNarratorVoice: onChange })} />
    );
    fireEvent.click(getByTestId('narrator-picker-btn'));
    fireEvent.click(getByTestId('narrator-card-lookout3d'));
    expect(onChange).toHaveBeenCalledWith('lookout3d');
    await waitFor(() => expect(queryByTestId('narrator-picker-modal')).toBeNull());
  });

  it('21: ChatInput encodes narrator id in /api/narrator-avatar fallback URL', () => {
    const src = readRepo('src/components/ChatInput.tsx');
    expect(src).toContain('`/api/narrator-avatar/${encodeURIComponent(id)}`');
  });

  it('22: ChatInput preserves active narrator preview name on picker button', () => {
    const { getByTestId } = render(<ChatInput {...makeChatInputProps({ narratorVoice: 'lookout3d' })} />);
    expect(getByTestId('narrator-picker-btn').textContent).toContain('LookOut3D');
  });

  // 23..28: UnlimitedVoidBackground ink sizing & proportions
  it('23: UnlimitedVoidBackground extends createVoidDryBrush strokeLen to w * 0.48', () => {
    expect(readRepo('src/components/AmbientEffects.tsx')).toContain('const strokeLen = w * 0.48;');
  });

  it('24: UnlimitedVoidBackground slims dry brush halfThickness to h * 0.066 for a sleeker slash', () => {
    expect(readRepo('src/components/AmbientEffects.tsx')).toContain('* (h * 0.066);');
  });

  it('25: UnlimitedVoidBackground lengthens upper-right longSlashLayer to scale 0.78 at (0.89, 0.20)', () => {
    const src = readRepo('src/components/AmbientEffects.tsx');
    expect(src).toContain('x: width * 0.89,');
    expect(src).toContain('y: height * 0.20,');
    expect(src).toContain('scale: 0.78 * unit * sBrush,');
  });

  it('26: UnlimitedVoidBackground widens brush sweep clip arc to w * 1.2 so extended tip stays unclipped', () => {
    expect(readRepo('src/components/AmbientEffects.tsx')).toContain('ctx.arc(-w * 0.35, h * 0.12, w * 1.2 * sweepProgress');
  });

  it('27: UnlimitedVoidBackground shrinks all 6 surrounding ink splotches (~25% smaller)', () => {
    const src = readRepo('src/components/AmbientEffects.tsx');
    expect(src).toContain('scale: 0.76 * unit * sB');
    expect(src).toContain('scale: 0.58 * unit * sA');
    expect(src).toContain('scale: 0.78 * unit * sC');
    expect(src).toContain('scale: 0.70 * unit * sA');
    expect(src).toContain('scale: 0.80 * unit * sA');
    expect(src).toContain('scale: 0.32 * unit * sB');
    expect(src).toContain('r: height * 0.12');
    expect(src).toContain('r: height * 0.13');
  });

  it('28: UnlimitedVoidBackground bumps procedural stamp cache key to v4', () => {
    expect(readRepo('src/components/AmbientEffects.tsx')).toContain("const cacheKey = lite ? 'lite_v4' : 'full_v4';");
  });

  // 29..30: Global safety invariants
  it('29: Zero regex lookbehinds introduced in src/ and api/', () => {
    for (const file of [...walkFiles(path.join(ROOT, 'src')), ...walkFiles(path.join(ROOT, 'api'))]) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content).not.toContain('(?<');
    }
  });

  it('30: src/ strictly keeps 98 files', () => {
    expect(walkFiles(path.join(ROOT, 'src')).length).toBe(98);
  });
});
