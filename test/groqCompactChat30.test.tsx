// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import handler from '../api/index';
import {
  clearProviderCooldowns,
  convertGeminiContentsToGroqMessages,
  estimateGroqMessagesTokens,
  estimateGroqTokens,
  GROQ_CHAT_COMPLETIONS_URL,
  GROQ_EMERGENCY_INPUT_TOKEN_BUDGET,
  GROQ_SAFE_INPUT_TOKEN_BUDGET,
  isPayloadTooLargeFailure,
  isRateLimitOrQuotaFailure,
  isSlotInCooldown,
  markSlotCooldown,
} from '../api/_llmFailover';
import { TheMasterCore } from '../src/lib/shadowBrain';
import { getSystemPrompt, normalizeUserFacingError } from '../src/lib/neuralBridge';
import { brain, clearChatMemory, sendMessageStream } from '../src/masterBrainService';
import { AIMode, Language, Message } from '../src/types';

const ROOT = path.resolve(__dirname, '..');

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function countFilesRecursive(dir: string): number {
  let count = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) count += countFilesRecursive(full);
    else if (entry.isFile()) count += 1;
  }
  return count;
}

async function callLocalApi(
  route: string,
  method = 'GET',
  body?: unknown
): Promise<{ status: number; text: string }> {
  const server = http.createServer((req, res) => {
    void handler(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  try {
    const resp = await fetch(`http://127.0.0.1:${addr.port}${route}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: resp.status, text: await resp.text() };
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function makeRichHistory(turns = 12, blockChars = 1500): Message[] {
  const list: Message[] = [];
  for (let i = 0; i < turns; i++) {
    const isUser = i % 2 === 0;
    const filler = `Phân tích mô phỏng đa tầng lần thứ ${i + 1} về dữ liệu tiếng Việt rất chi tiết. `.repeat(10);
    const bigBlock = `\`\`\`physics\n{"type":"blackhole","preset":"interstellar","notes":"${'x'.repeat(blockChars)}"}\n\`\`\``;
    list.push({
      id: `m-${i}`,
      role: isUser ? 'user' : 'assistant',
      content: isUser ? `Lệnh chat #${i + 1}: ${filler}` : `${filler}\n${bigBlock}`,
      timestamp: Date.now() - (turns - i) * 1000,
    });
  }
  return list;
}

describe('Compact Chat Packet & Multi-Command Groq 413 Prevention (30 tests)', () => {
  const origEnv = { ...process.env };

  beforeEach(() => {
    clearProviderCooldowns();
    clearChatMemory();
    localStorage.clear();
  });

  afterEach(() => {
    clearProviderCooldowns();
    clearChatMemory();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    process.env = { ...origEnv };
  });

  it('01: estimateGroqTokens accurately reflects higher token density for Vietnamese diacritics than ASCII', () => {
    expect(estimateGroqTokens('')).toBe(0);
    const ascii = 'Hello world! Testing compact English chat tokens.';
    const viText = 'Xin chào bạn! Kiểm tra mật độ token tiếng Việt có dấu.';
    expect(estimateGroqTokens(ascii)).toBeGreaterThan(10);
    expect(estimateGroqTokens(viText)).toBeGreaterThan(estimateGroqTokens(ascii));
  });

  it('02: estimateGroqMessagesTokens accounts for wrapper tokens and vision image overhead', () => {
    const textOnly = estimateGroqMessagesTokens([
      { role: 'system', content: 'Bạn là TheMaster.' },
      { role: 'user', content: 'Sao' },
    ]);
    const withImage = estimateGroqMessagesTokens([
      { role: 'system', content: 'Bạn là TheMaster.' },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Sao' },
          { type: 'image_url', image_url: { url: 'data:image/png;base64,AAA' } },
        ],
      },
    ]);
    expect(textOnly).toBeGreaterThan(12);
    expect(textOnly).toBeLessThan(80);
    expect(withImage - textOnly).toBe(320);
  });

  it('03: isPayloadTooLargeFailure detects exact Groq HTTP 413 ITPM error without triggering key cooldown', () => {
    const err413 = Object.assign(
      new Error(
        'Groq HTTP 413: Request too large for model qwen/qwen3.8-27b in organization org_01m9 on input tokens per minute (ITPM): Limit 7000, Requested 11841, please reduce your message size and try again.'
      ),
      { status: 413, code: 413 }
    );
    expect(isPayloadTooLargeFailure(err413)).toBe(true);
    expect(isRateLimitOrQuotaFailure(err413)).toBe(false);
    expect(isPayloadTooLargeFailure(new Error('ITPM Limit 7000, Requested 9200'))).toBe(true);
  });

  it('04: isRateLimitOrQuotaFailure still catches genuine HTTP 429 rate-limit and quota errors', () => {
    const err429 = Object.assign(new Error('Groq HTTP 429: rate_limit_exceeded'), { status: 429, code: 429 });
    expect(isRateLimitOrQuotaFailure(err429)).toBe(true);
    expect(isPayloadTooLargeFailure(err429)).toBe(false);
    expect(isRateLimitOrQuotaFailure({ message: 'tokens per minute limit reached' })).toBe(true);
  });

  it('05: convertGeminiContentsToGroqMessages keeps "Sao" + full Chat system prompt + 15 long turns under 4200 tokens', () => {
    const sysPrompt = getSystemPrompt(
      AIMode.CHAT,
      Language.VIETNAMESE,
      'Strategist',
      'Tóm tắt dài '.repeat(200),
      false,
      1,
      { userPrompt: 'Sao' }
    );
    const turns = Array.from({ length: 14 }, (_, idx) => ({
      role: idx % 2 === 0 ? 'user' : 'model',
      parts: [{ text: `Lịch sử hội thoại chi tiết số ${idx + 1}: ` + 'Nội dung dài tiếng Việt '.repeat(80) }],
    }));
    turns.push({ role: 'user', parts: [{ text: 'Sao' }] });

    const packed = convertGeminiContentsToGroqMessages(turns, sysPrompt);
    const tokens = estimateGroqMessagesTokens(packed);
    expect(tokens).toBeLessThanOrEqual(GROQ_SAFE_INPUT_TOKEN_BUDGET);
    expect(packed[packed.length - 1]).toEqual({ role: 'user', content: 'Sao' });
  });

  it('06: convertGeminiContentsToGroqMessages emergencyTiny compresses 30k prompt + 20k sysPrompt to <= 1800 tokens', () => {
    const hugeSys = 'BẢN SẮC: Bạn là TheMaster.\n' + 'Quy tắc mở rộng rất dài '.repeat(900);
    const hugeTurns = [
      { role: 'user', parts: [{ text: 'Tin cũ '.repeat(1200) }] },
      { role: 'model', parts: [{ text: 'Trả lời cũ '.repeat(1200) }] },
      { role: 'user', parts: [{ text: 'Phân tích nhanh câu hỏi khẩn cấp tiếng Việt. '.repeat(600) }] },
    ];
    const tiny = convertGeminiContentsToGroqMessages(hugeTurns, hugeSys, { emergencyTiny: true });
    const est = estimateGroqMessagesTokens(tiny);
    expect(est).toBeLessThanOrEqual(GROQ_EMERGENCY_INPUT_TOKEN_BUDGET);
    expect(tiny.length).toBeLessThanOrEqual(3);
  });

  it('07: convertGeminiContentsToGroqMessages strips long >=180-char code/sim blocks from older turns', () => {
    const bigBlock = '```physics\n' + 'a'.repeat(400) + '\n```';
    const turns = [
      { role: 'user', parts: [{ text: 'Mô phỏng hố đen' }] },
      { role: 'model', parts: [{ text: `Đây là hộp mô phỏng:\n${bigBlock}\nXong rồi.` }] },
      { role: 'user', parts: [{ text: 'Sao' }] },
    ];
    const packed = convertGeminiContentsToGroqMessages(turns, 'Bạn là TheMaster.');
    const assistantMsg = packed.find((m) => m.role === 'assistant');
    expect(String(assistantMsg?.content)).toContain('[rút gọn block]');
    expect(String(assistantMsg?.content).length).toBeLessThan(260);
  });

  it('08: compactSystemInstructionForGroq preserves MCP_MUSIC, identity & TradingView price line under tight system budget', () => {
    const bloatedSys = [
      'BẢN SẮC: Bạn là TheMaster — trợ lý AI được tạo ra bởi TMkingreal.',
      '- Phát/điều khiển nhạc: [[MCP_MUSIC:{"action":"play","query":"tên bài hát"}]]',
      'Giá realtime TradingView: OANDA:XAUUSD = 2740.50 USD',
      '[QUY TẮC DANH TÍNH]: Luôn là TheMaster.',
      'Giải thích phụ trợ rất dài dòng '.repeat(450),
      '[SUGGESTIONS: gợi ý 1 | gợi ý 2 | gợi ý 3]',
    ].join('\n');
    const packed = convertGeminiContentsToGroqMessages(
      [{ role: 'user', parts: [{ text: 'mở nhạc và xem vàng' }] }],
      bloatedSys,
      { maxSystemTokens: 450, maxTotalTokens: 2000 }
    );
    const sys = String(packed[0].content);
    expect(sys).toContain('TheMaster');
    expect(sys).toContain('MCP_MUSIC');
    expect(sys).toContain('Giá realtime TradingView');
  });

  it('09: convertGeminiContentsToGroqMessages limits images to newest 1 in emergencyTiny mode', () => {
    const imgTurn = (id: string) => ({
      role: 'user',
      parts: [
        { text: `Ảnh ${id}` },
        { inlineData: { mimeType: 'image/png', data: `BASE64_${id}` } },
      ],
    });
    const packed = convertGeminiContentsToGroqMessages(
      [imgTurn('1'), { role: 'model', parts: [{ text: 'ok' }] }, imgTurn('2'), imgTurn('3')],
      'System',
      { emergencyTiny: true, supportsVision: true, maxImages: 1 }
    );
    const serialized = JSON.stringify(packed);
    expect(serialized).not.toContain('BASE64_1');
    expect(serialized).not.toContain('BASE64_2');
    expect(serialized).toContain('BASE64_3');
  });

  it('10: normalizeUserFacingError maps HTTP 413 cleanly in Vietnamese', () => {
    const msg = normalizeUserFacingError('', 413, 'Payload Too Large', Language.VIETNAMESE);
    expect(msg.toLowerCase()).toMatch(/quá lớn|giới hạn|token|nhỏ/);
  });

  it('11: shadowBrain caps currentSummary at 8 [LEARNED:...] lines and getContext().summary body at <= 500 chars', () => {
    const core = new TheMasterCore();
    for (let i = 0; i < 20; i++) {
      core.learnFromAssistant(
        `Phân tích kiến thức rất quan trọng thứ ${i} với nhiều từ khóa chiến lược và thuật toán tối ưu hóa hệ thống phức tạp dài hơn 120 ký tự.`,
        `Câu hỏi nghiên cứu số ${i}`
      );
    }
    const ctx = core.getContext();
    const learnedMatches = ctx.summary.match(/\[LEARNED:/g) || [];
    expect(learnedMatches.length).toBeLessThanOrEqual(8);
    const body = ctx.summary.split('\n').slice(1).join('\n');
    expect(body.length).toBeLessThanOrEqual(500);
  });

  it('12: getSystemPrompt caps [NGỮ CẢNH HỘI THOẠI] to 900 chars outside coding+workspace', () => {
    const hugeSummary = 'TÓM TẮT NGỮ CẢNH SIÊU DÀI '.repeat(120);
    const chatPrompt = getSystemPrompt(AIMode.CHAT, Language.VIETNAMESE, 'User', hugeSummary, false, 1, {
      userPrompt: 'Sao',
    });
    expect(chatPrompt).toContain('[rút gọn ngữ cảnh]');
    expect(chatPrompt.length).toBeLessThan(6500);
  });

  it('13: sendMessageStream for "Sao" in Chat mode with enableWebSearch=true & 12 sim turns sends ultra-tiny packet and disables DeepSearch', async () => {
    let capturedBody: any = null;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: any, init: any) => {
        capturedBody = JSON.parse(init.body);
        const sse = 'data: {"text":"Có chuyện gì thế bạn =))"}\n\ndata: [DONE]\n\n';
        return new Response(
          new ReadableStream({
            start(c) {
              c.enqueue(new TextEncoder().encode(sse));
              c.close();
            },
          }),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
        );
      })
    );

    const history = makeRichHistory(12, 2400);
    let out = '';
    for await (const chunk of sendMessageStream(
      'Sao',
      history,
      AIMode.CHAT,
      Language.VIETNAMESE,
      [],
      undefined,
      false,
      'gemini-3.8-flash',
      true,
      undefined,
      [],
      'project',
      true
    )) {
      out += chunk.text || '';
    }

    expect(out).toContain('Có chuyện gì thế bạn');
    expect(capturedBody).not.toBeNull();
    expect(capturedBody.config.enableDeepSearch).toBe(false);
    expect(capturedBody.contents.length).toBeLessThanOrEqual(7);
    const groqPacked = convertGeminiContentsToGroqMessages(
      capturedBody.contents,
      capturedBody.config.systemInstruction
    );
    const groqTokens = estimateGroqMessagesTokens(groqPacked);
    expect(groqTokens).toBeLessThan(2800);
  });

  it('14: sendMessageStream for music command ("mở nhạc Sơn Tùng") packs compact history & prompt under 3000 tokens', async () => {
    let capturedBody: any = null;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: any, init: any) => {
        capturedBody = JSON.parse(init.body);
        const sse = 'data: {"text":"Đang mở nhạc nhé [[MCP_MUSIC:{\\"action\\":\\"play\\",\\"query\\":\\"Lạc Trôi\\"}]]"}\n\ndata: [DONE]\n\n';
        return new Response(sse, { status: 200 });
      })
    );

    const history = makeRichHistory(10, 1800);
    let out = '';
    for await (const chunk of sendMessageStream('mở nhạc Sơn Tùng', history, AIMode.CHAT, Language.VIETNAMESE)) {
      out += chunk.text || '';
    }
    expect(out).toContain('MCP_MUSIC');
    const groqTokens = estimateGroqMessagesTokens(
      convertGeminiContentsToGroqMessages(capturedBody.contents, capturedBody.config.systemInstruction)
    );
    expect(groqTokens).toBeLessThan(3000);
  });

  it('15: sendMessageStream in AIMode.FAST / Eco trims history to <= 4 prior turns and tiny char budget', async () => {
    let capturedBody: any = null;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: any, init: any) => {
        capturedBody = JSON.parse(init.body);
        return new Response('data: {"text":"Trả lời nhanh!"}\n\ndata: [DONE]\n\n', { status: 200 });
      })
    );

    const history = makeRichHistory(12, 1600);
    let out = '';
    for await (const chunk of sendMessageStream('kể chuyện cười ngắn', history, AIMode.FAST, Language.VIETNAMESE, [], undefined, true)) {
      out += chunk.text || '';
    }
    expect(out).toContain('Trả lời nhanh!');
    expect(capturedBody.contents.length).toBeLessThanOrEqual(5);
  });

  it('16: sendMessageStream in AIMode.MATH keeps equation context compact (< 3800 Groq tokens)', async () => {
    let capturedBody: any = null;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: any, init: any) => {
        capturedBody = JSON.parse(init.body);
        return new Response('data: {"text":"x = 2 hoặc x = 3"}\n\ndata: [DONE]\n\n', { status: 200 });
      })
    );

    const history = makeRichHistory(10, 1400);
    let out = '';
    for await (const chunk of sendMessageStream('Giải phương trình x^2 - 5x + 6 = 0', history, AIMode.MATH, Language.VIETNAMESE)) {
      out += chunk.text || '';
    }
    expect(out).toContain('x = 2');
    const tokens = estimateGroqMessagesTokens(
      convertGeminiContentsToGroqMessages(capturedBody.contents, capturedBody.config.systemInstruction)
    );
    expect(tokens).toBeLessThanOrEqual(GROQ_SAFE_INPUT_TOKEN_BUDGET);
  });

  it('17: sendMessageStream in AIMode.CODE keeps up to 8 prior turns while shrinking huge fenced code blocks', async () => {
    let capturedBody: any = null;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: any, init: any) => {
        capturedBody = JSON.parse(init.body);
        return new Response('data: {"text":"function qs(){}"}\n\ndata: [DONE]\n\n', { status: 200 });
      })
    );

    const history = makeRichHistory(12, 2600);
    let out = '';
    for await (const chunk of sendMessageStream('viết hàm quicksort TypeScript', history, AIMode.CODE, Language.VIETNAMESE)) {
      out += chunk.text || '';
    }
    expect(out).toContain('function qs');
    const tokens = estimateGroqMessagesTokens(
      convertGeminiContentsToGroqMessages(capturedBody.contents, capturedBody.config.systemInstruction, {
        maxTotalTokens: 3800,
        maxSystemTokens: 1050,
        maxChatMessages: 6,
      })
    );
    expect(tokens).toBeLessThanOrEqual(3800);
  });

  it('18: sendMessageStream in AIMode.TRADING packs XAUUSD prompt cleanly without token explosion', async () => {
    let capturedBody: any = null;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: any, init: any) => {
        capturedBody = JSON.parse(init.body);
        return new Response('data: {"text":"Phân tích vàng XAUUSD: xu hướng tăng."}\n\ndata: [DONE]\n\n', { status: 200 });
      })
    );

    const history = makeRichHistory(8, 2200);
    let out = '';
    for await (const chunk of sendMessageStream('phân tích giá vàng XAUUSD', history, AIMode.TRADING, Language.VIETNAMESE)) {
      out += chunk.text || '';
    }
    expect(out).toContain('Phân tích vàng XAUUSD');
    expect(out).toContain('```tradingview');
    const tokens = estimateGroqMessagesTokens(
      convertGeminiContentsToGroqMessages(capturedBody.contents, capturedBody.config.systemInstruction, {
        maxTotalTokens: 3800,
        maxSystemTokens: 1050,
        maxChatMessages: 6,
      })
    );
    expect(tokens).toBeLessThanOrEqual(3800);
  });

  it('19: sendMessageStream on simulation prompt trims massive prior simulation JSON blocks from history', async () => {
    let capturedBody: any = null;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: any, init: any) => {
        capturedBody = JSON.parse(init.body);
        return new Response('data: {"text":"```blackhole\\n{\\"type\\":\\"blackhole\\",\\"preset\\":\\"interstellar\\"}\\n```"}\n\ndata: [DONE]\n\n', { status: 200 });
      })
    );

    const history = makeRichHistory(10, 4000);
    let out = '';
    for await (const chunk of sendMessageStream('mô phỏng hố đen Gargantua', history, AIMode.CHAT, Language.VIETNAMESE)) {
      out += chunk.text || '';
    }
    expect(out).toContain('blackhole');
    const totalClientChars = JSON.stringify(capturedBody.contents).length;
    expect(totalClientChars).toBeLessThan(6500);
  });

  it('20: sendMessageStream in AIMode.DEEP with web search keeps enableDeepSearch=true while pruning client history', async () => {
    let capturedBody: any = null;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: any, init: any) => {
        capturedBody = JSON.parse(init.body);
        return new Response('data: {"text":"So sánh ARM và x86."}\n\ndata: [DONE]\n\n', { status: 200 });
      })
    );

    const history = makeRichHistory(12, 3000);
    let out = '';
    for await (const chunk of sendMessageStream(
      'so sánh kiến trúc ARM và x86',
      history,
      AIMode.DEEP,
      Language.VIETNAMESE,
      [],
      undefined,
      false,
      'gemini-3.8-flash',
      true,
      undefined,
      [],
      'project',
      true
    )) {
      out += chunk.text || '';
    }
    expect(out).toContain('So sánh ARM và x86');
    expect(capturedBody.config.enableDeepSearch).toBe(true);
    expect(JSON.stringify(capturedBody.contents).length).toBeLessThan(10000);
  });

  it('21: Stress test 12 diverse chat commands through /api/v2/kernel/neural-matrix-compute to Groq — zero 413, all < 4200 tokens', async () => {
    process.env.GEMINI_API_KEY = 'gem_cooldown_1';
    process.env.GROQ_API_KEY_1 = 'gsk_stress_1';
    markSlotCooldown({ slotId: 'gemini:1', provider: 'gemini', label: 'gemini' }, 60_000);

    const observedTokens: number[] = [];
    const realFetch = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: any, init?: any) => {
        if (String(input) === GROQ_CHAT_COMPLETIONS_URL) {
          const parsed = JSON.parse(String(init?.body || '{}'));
          const est = estimateGroqMessagesTokens(parsed.messages || []);
          observedTokens.push(est);
          if (est > 7000) {
            return new Response(
              JSON.stringify({
                error: { message: `Request too large for model qwen/qwen3.8-27b on ITPM: Limit 7000, Requested ${est}` },
              }),
              { status: 413 }
            );
          }
          const lastUser = String(parsed.messages[parsed.messages.length - 1]?.content || '').slice(0, 40);
          const sse = `data: ${JSON.stringify({ choices: [{ delta: { content: `OK: ${lastUser}` } }] })}\n\ndata: [DONE]\n\n`;
          return new Response(sse, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
        }
        return realFetch(input, init);
      })
    );

    const commands = [
      { prompt: 'Sao', mode: AIMode.CHAT },
      { prompt: 'Xin chào bạn khỏe không?', mode: AIMode.CHAT },
      { prompt: 'Mấy giờ rồi?', mode: AIMode.FAST },
      { prompt: 'Phát nhạc Lạc Trôi', mode: AIMode.CHAT },
      { prompt: 'Giải toán 2x + 4 = 10', mode: AIMode.MATH },
      { prompt: 'Code python fibonacci', mode: AIMode.CODE },
      { prompt: 'Phân tích tin tức hôm nay', mode: AIMode.CHAT },
      { prompt: 'Mô phỏng hố đen', mode: AIMode.CHAT },
      { prompt: 'Viết một đoạn văn ngắn về mùa thu Hà Nội', mode: AIMode.CREATIVE },
      { prompt: "Dịch 'good morning' sang tiếng Nhật", mode: AIMode.CHAT },
      { prompt: 'Tóm tắt lịch sử Việt Nam ngắn gọn', mode: AIMode.RESEARCH },
      { prompt: 'Cảm ơn nhé!', mode: AIMode.CHAT },
    ];

    const history = makeRichHistory(8, 1200).map((m) => ({
      role: m.role === 'user' ? 'user' : 'model',
      parts: [{ text: m.content }],
    }));

    for (const cmd of commands) {
      const sys = getSystemPrompt(cmd.mode, Language.VIETNAMESE, 'User', 'Ngữ cảnh trước '.repeat(40), false, 1, {
        userPrompt: cmd.prompt,
      });
      const res = await callLocalApi('/api/v2/kernel/neural-matrix-compute', 'POST', {
        contents: [...history, { role: 'user', parts: [{ text: cmd.prompt }] }],
        config: { systemInstruction: sys },
        mode: cmd.mode,
        language: 'Vietnamese',
      });
      expect(res.status).toBe(200);
      expect(res.text).toContain('OK:');
      expect(res.text).not.toContain('413');
    }

    expect(observedTokens).toHaveLength(commands.length);
    for (const t of observedTokens) {
      expect(t).toBeLessThanOrEqual(GROQ_SAFE_INPUT_TOKEN_BUDGET);
    }
  });

  it('22: SSE endpoint automatically recovers from Groq HTTP 413 on attempt 1 with emergencyTiny retry without cooling down key', async () => {
    process.env.GEMINI_API_KEY = 'gem_cooldown_1';
    process.env.GROQ_API_KEY_1 = 'gsk_recover_1';
    markSlotCooldown({ slotId: 'gemini:1', provider: 'gemini', label: 'gemini' }, 60_000);

    const groqAttempts: Array<{ model: string; estTokens: number; reasoning: unknown }> = [];
    const realFetch = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: any, init?: any) => {
        if (String(input) === GROQ_CHAT_COMPLETIONS_URL) {
          const parsed = JSON.parse(String(init?.body || '{}'));
          const est = estimateGroqMessagesTokens(parsed.messages || []);
          groqAttempts.push({ model: parsed.model, estTokens: est, reasoning: parsed.reasoning_effort });
          if (groqAttempts.length === 1) {
            return new Response(
              JSON.stringify({
                error: {
                  message:
                    'Request too large for model qwen/qwen3.8-27b on ITPM: Limit 7000, Requested 11841, please reduce your message size and try again.',
                },
              }),
              { status: 413 }
            );
          }
          const sse = 'data: {"choices":[{"delta":{"content":"Đã tự thu gọn gói tin và trả lời ổn!"}}]}\n\ndata: [DONE]\n\n';
          return new Response(sse, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
        }
        return realFetch(input, init);
      })
    );

    const res = await callLocalApi('/api/v2/kernel/neural-matrix-compute', 'POST', {
      contents: [
        { role: 'user', parts: [{ text: 'Tin dài '.repeat(900) }] },
        { role: 'model', parts: [{ text: 'Đáp dài '.repeat(900) }] },
        { role: 'user', parts: [{ text: 'Sao' }] },
      ],
      language: 'Vietnamese',
    });

    expect(res.status).toBe(200);
    expect(res.text).toContain('Đã tự thu gọn gói tin và trả lời ổn!');
    expect(groqAttempts).toHaveLength(2);
    expect(groqAttempts[0].model).toBe('qwen/qwen3.8-27b');
    expect(groqAttempts[1].model).toBe('qwen/qwen3.8-27b');
    expect(groqAttempts[1].estTokens).toBeLessThanOrEqual(GROQ_EMERGENCY_INPUT_TOKEN_BUDGET);
    expect(groqAttempts[1].estTokens).toBeLessThan(groqAttempts[0].estTokens);
    expect(isSlotInCooldown('groq:1')).toBe(false);
  });

  it('23: Follow-up chat immediately after an HTTP 413 still uses groq:1 (never blacklisted by 413)', async () => {
    process.env.GEMINI_API_KEY = 'gem_cooldown_1';
    process.env.GROQ_API_KEY_1 = 'gsk_primary_1';
    process.env.GROQ_API_KEY_2 = 'gsk_backup_2';
    markSlotCooldown({ slotId: 'gemini:1', provider: 'gemini', label: 'gemini' }, 60_000);

    let callIdx = 0;
    const auths: string[] = [];
    const realFetch = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: any, init?: any) => {
        if (String(input) === GROQ_CHAT_COMPLETIONS_URL) {
          callIdx++;
          auths.push(String(init?.headers?.Authorization || ''));
          if (callIdx === 1) {
            return new Response(JSON.stringify({ error: { message: 'Request too large' } }), { status: 413 });
          }
          return new Response('data: {"choices":[{"delta":{"content":"Groq 1 khỏe!"}}]}\n\ndata: [DONE]\n\n', { status: 200 });
        }
        return realFetch(input, init);
      })
    );

    const first = await callLocalApi('/api/v2/kernel/neural-matrix-compute', 'POST', {
      contents: [{ role: 'user', parts: [{ text: 'Lệnh 1' }] }],
    });
    const second = await callLocalApi('/api/v2/kernel/neural-matrix-compute', 'POST', {
      contents: [{ role: 'user', parts: [{ text: 'Lệnh 2' }] }],
    });

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(auths).toEqual(['Bearer gsk_primary_1', 'Bearer gsk_primary_1', 'Bearer gsk_primary_1']);
    expect(isSlotInCooldown('groq:1')).toBe(false);
  });

  it('24: Persistent 413 on qwen/qwen3.8-27b falls back cleanly to qwen/qwen3-32b and succeeds', async () => {
    process.env.GEMINI_API_KEY = 'gem_cooldown_1';
    process.env.GROQ_API_KEY_1 = 'gsk_model_fb_1';
    markSlotCooldown({ slotId: 'gemini:1', provider: 'gemini', label: 'gemini' }, 60_000);

    const triedModels: string[] = [];
    const realFetch = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: any, init?: any) => {
        if (String(input) === GROQ_CHAT_COMPLETIONS_URL) {
          const parsed = JSON.parse(String(init?.body || '{}'));
          triedModels.push(parsed.model);
          if (parsed.model === 'qwen/qwen3.8-27b') {
            return new Response(JSON.stringify({ error: { message: 'Request too large (413)' } }), { status: 413 });
          }
          return new Response('data: {"choices":[{"delta":{"content":"Fallback 32B thành công!"}}]}\n\ndata: [DONE]\n\n', { status: 200 });
        }
        return realFetch(input, init);
      })
    );

    const res = await callLocalApi('/api/v2/kernel/neural-matrix-compute', 'POST', {
      contents: [{ role: 'user', parts: [{ text: 'Kiểm tra fallback model sau 413' }] }],
    });
    expect(res.status).toBe(200);
    expect(res.text).toContain('Fallback 32B thành công!');
    expect(triedModels).toEqual(['qwen/qwen3.8-27b', 'qwen/qwen3.8-27b', 'qwen/qwen3-32b']);
  });

  it('25: Single-shot /api/v2/kernel/cognitive-tensor automatically retries with emergencyTiny on 413 and returns 200', async () => {
    process.env.GEMINI_API_KEY = 'gem_cooldown_1';
    process.env.GROQ_API_KEY_1 = 'gsk_single_413';
    markSlotCooldown({ slotId: 'gemini:1', provider: 'gemini', label: 'gemini' }, 60_000);

    const tokenCounts: number[] = [];
    const realFetch = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: any, init?: any) => {
        if (String(input) === GROQ_CHAT_COMPLETIONS_URL) {
          const parsed = JSON.parse(String(init?.body || '{}'));
          tokenCounts.push(estimateGroqMessagesTokens(parsed.messages || []));
          if (tokenCounts.length === 1) {
            return new Response(JSON.stringify({ error: { message: 'ITPM limit 7000' } }), { status: 413 });
          }
          return new Response(
            JSON.stringify({
              model: 'qwen/qwen3.8-27b',
              choices: [{ message: { content: 'Single-shot hồi phục 413!' } }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return realFetch(input, init);
      })
    );

    const res = await callLocalApi('/api/v2/kernel/cognitive-tensor', 'POST', {
      contents: [
        { role: 'user', parts: [{ text: 'Hội thoại cũ '.repeat(600) }] },
        { role: 'model', parts: [{ text: 'Trả lời cũ '.repeat(600) }] },
        { role: 'user', parts: [{ text: 'Sao' }] },
      ],
    });
    expect(res.status).toBe(200);
    expect(JSON.parse(res.text).text).toBe('Single-shot hồi phục 413!');
    expect(tokenCounts).toHaveLength(2);
    expect(tokenCounts[1]).toBeLessThanOrEqual(GROQ_EMERGENCY_INPUT_TOKEN_BUDGET);
    expect(isSlotInCooldown('groq:1')).toBe(false);
  });

  it('26: Unrecoverable 413 across all Groq slots returns status 413 with clean Vietnamese message (no billing URL leak)', async () => {
    process.env.GEMINI_API_KEY = 'gem_cooldown_1';
    process.env.GROQ_API_KEY_1 = 'gsk_always_413';
    markSlotCooldown({ slotId: 'gemini:1', provider: 'gemini', label: 'gemini' }, 60_000);

    const realFetch = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: any, init?: any) => {
        if (String(input) === GROQ_CHAT_COMPLETIONS_URL) {
          return new Response(
            JSON.stringify({
              error: {
                message:
                  'Request too large for model qwen/qwen3.8-27b in organization org_secret on ITPM: Limit 7000, Requested 11841. Upgrade to Dev Tier at https://console.groq.com/settings/billing',
              },
            }),
            { status: 413 }
          );
        }
        return realFetch(input, init);
      })
    );

    const res = await callLocalApi('/api/v2/kernel/cognitive-tensor', 'POST', {
      contents: [{ role: 'user', parts: [{ text: 'Test' }] }],
    });
    expect(res.status).toBe(413);
    expect(res.text).toContain('413');
    expect(res.text).not.toContain('console.groq.com');
    expect(res.text).not.toContain('org_secret');
  });

  it('27: Server deduplicates serverTimeNote when client systemInstruction already contains CHUẨN TIẾNG VIỆT & TMkingreal', async () => {
    process.env.GEMINI_API_KEY = 'gem_cooldown_1';
    process.env.GROQ_API_KEY_1 = 'gsk_dedup_1';
    markSlotCooldown({ slotId: 'gemini:1', provider: 'gemini', label: 'gemini' }, 60_000);

    let sentSys = '';
    const realFetch = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: any, init?: any) => {
        if (String(input) === GROQ_CHAT_COMPLETIONS_URL) {
          const parsed = JSON.parse(String(init?.body || '{}'));
          sentSys = String(parsed.messages.find((m: any) => m.role === 'system')?.content || '');
          return new Response('data: {"choices":[{"delta":{"content":"Ok"}}]}\n\ndata: [DONE]\n\n', { status: 200 });
        }
        return realFetch(input, init);
      })
    );

    const clientSys = getSystemPrompt(AIMode.CHAT, Language.VIETNAMESE, 'User', '', false, 1, {
      userPrompt: 'Sao',
    });
    const res = await callLocalApi('/api/v2/kernel/neural-matrix-compute', 'POST', {
      contents: [{ role: 'user', parts: [{ text: 'Sao' }] }],
      config: { systemInstruction: clientSys },
      language: 'Vietnamese',
    });
    expect(res.status).toBe(200);
    expect(sentSys).not.toContain('[CHUẨN CHÍNH TẢ & DIỄN ĐẠT TIẾNG VIỆT]:');
    expect(sentSys).toContain('[THỜI GIAN HỆ THỐNG]');
  });

  it('28: Server injects full Vietnamese quality & TMkingreal rules when client sends empty systemInstruction', async () => {
    process.env.GEMINI_API_KEY = 'gem_cooldown_1';
    process.env.GROQ_API_KEY_1 = 'gsk_empty_sys';
    markSlotCooldown({ slotId: 'gemini:1', provider: 'gemini', label: 'gemini' }, 60_000);

    let sentSys = '';
    const realFetch = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: any, init?: any) => {
        if (String(input) === GROQ_CHAT_COMPLETIONS_URL) {
          const parsed = JSON.parse(String(init?.body || '{}'));
          sentSys = String(parsed.messages.find((m: any) => m.role === 'system')?.content || '');
          return new Response('data: {"choices":[{"delta":{"content":"Ok"}}]}\n\ndata: [DONE]\n\n', { status: 200 });
        }
        return realFetch(input, init);
      })
    );

    const res = await callLocalApi('/api/v2/kernel/neural-matrix-compute', 'POST', {
      contents: [{ role: 'user', parts: [{ text: 'Chào bạn' }] }],
      config: { systemInstruction: '' },
      language: 'Vietnamese',
    });
    expect(res.status).toBe(200);
    expect(sentSys).toContain('CHUẨN CHÍNH TẢ & DIỄN ĐẠT TIẾNG VIỆT');
    expect(sentSys).toContain('TMkingreal');
  });

  it('29: Server shrinks 10x 4000-char multi-turn conversation below 3800 Groq tokens BEFORE hitting Groq API', async () => {
    process.env.GEMINI_API_KEY = 'gem_cooldown_1';
    process.env.GROQ_API_KEY_1 = 'gsk_precompact_1';
    markSlotCooldown({ slotId: 'gemini:1', provider: 'gemini', label: 'gemini' }, 60_000);

    let firstAttemptTokens = 0;
    const realFetch = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: any, init?: any) => {
        if (String(input) === GROQ_CHAT_COMPLETIONS_URL) {
          const parsed = JSON.parse(String(init?.body || '{}'));
          firstAttemptTokens = estimateGroqMessagesTokens(parsed.messages || []);
          return new Response('data: {"choices":[{"delta":{"content":"Rất gọn nhẹ!"}}]}\n\ndata: [DONE]\n\n', { status: 200 });
        }
        return realFetch(input, init);
      })
    );

    const hugeHistory = Array.from({ length: 10 }, (_, idx) => ({
      role: idx % 2 === 0 ? 'user' : 'model',
      parts: [{ text: `Đoạn chat dài thứ ${idx + 1}: ` + 'Tiếng Việt đa âm tiết '.repeat(180) }],
    }));
    const res = await callLocalApi('/api/v2/kernel/neural-matrix-compute', 'POST', {
      contents: [...hugeHistory, { role: 'user', parts: [{ text: 'Tóm lại sao?' }] }],
      language: 'Vietnamese',
    });
    expect(res.status).toBe(200);
    expect(firstAttemptTokens).toBeGreaterThan(100);
    expect(firstAttemptTokens).toBeLessThanOrEqual(3800);
  });

  it('30: Structural integrity scan — src/ has strictly 98 files, no lookbehind regexes added in edited files, and QUY TẮC EMOJI preserved', () => {
    const srcCount = countFilesRecursive(path.join(ROOT, 'src'));
    expect(srcCount).toBe(98);

    const appSource = readRepoFile('api/_app.ts');
    const emojiRuleLiteral = 'QUY TẮC EMOJI]: Trong trò chuyện tự nhiên, có thể điểm xuyết 1–2 text emoticon đơn giản như =)), :)), :D, =D, :)';
    expect(appSource.split(emojiRuleLiteral).length - 1).toBe(2);

    const failoverSource = readRepoFile('api/_llmFailover.ts');
    const masterSource = readRepoFile('src/masterBrainService.ts');
    expect(failoverSource).not.toMatch(/\(\?<=|\(\?<!/);
    expect(masterSource).not.toMatch(/\(\?<=|\(\?<!/);
    expect(brain).toBeDefined();
  });
});
