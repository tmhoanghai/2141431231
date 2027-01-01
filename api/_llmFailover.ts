import type { GoogleGenAI } from "@google/genai";

export type LlmProviderKind = 'gemini' | 'groq';

export interface LlmKeySlot {
  slotId: string;
  provider: LlmProviderKind;
  label: string;
  apiKey: string;
  index: number;
}

export interface CooldownEntry {
  slotId: string;
  provider: LlmProviderKind;
  label: string;
  cooldownUntil: number;
  status: number;
  reason: string;
}

export interface GroqMessagePart {
  type: 'text' | 'image_url';
  text?: string;
  image_url?: { url: string };
}

export interface GroqChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | GroqMessagePart[];
}

export const DEFAULT_GROQ_MODEL = 'qwen/qwen3.8-27b';
export const PRIMARY_GEMINI_MODEL = 'gemini-3.8-flash';
export const GEMINI_QUOTA_FALLBACK_MODEL = 'gemini-3-flash-preview';
export const GROQ_VISION_MODEL = 'meta-llama/llama-4-scout-17b-16e-instruct';
export const GROQ_VISION_MODELS = [
  'meta-llama/llama-4-scout-17b-16e-instruct',
  'qwen/qwen3.8-27b',
];
export const GROQ_FALLBACK_MODELS = [
  'qwen/qwen3.8-27b',
  'qwen/qwen3-32b',
];
export const GROQ_CHAT_COMPLETIONS_URL = 'https://api.groq.com/openai/v1/chat/completions';

const DEFAULT_RATE_LIMIT_COOLDOWN_MS = 60_000;
const INVALID_KEY_COOLDOWN_MS = 300_000;
const MIN_COOLDOWN_MS = 2_000;
const MAX_COOLDOWN_MS = 300_000;

const slotCooldownMap = new Map<string, CooldownEntry>();

function parseKeyList(raw?: string): string[] {
  if (!raw) return [];
  return String(raw)
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export function resolveGroqModel(): string {
  return DEFAULT_GROQ_MODEL;
}

export function getGroqModelCandidates(options?: { hasImages?: boolean }): string[] {
  if (options?.hasImages) {
    return [...GROQ_VISION_MODELS];
  }
  return [...GROQ_FALLBACK_MODELS];
}

const MAX_GROQ_KEYS = 2;

/**
 * Resolves ordered failover key slots:
 *   Gemini key 1 -> Gemini key 2 (etc.) -> Groq 1 -> Groq 2 (strictly 2 Groq keys max)
 * Deduplicates identical keys while preserving explicit slot order.
 */
export function resolveLlmKeySlots(
  env: Record<string, string | undefined> = process.env
): LlmKeySlot[] {
  const slots: LlmKeySlot[] = [];

  const geminiCandidates = [
    ...parseKeyList(env.GEMINI_API_KEY),
    ...parseKeyList(env.GEMINI_API_KEY_1),
    ...parseKeyList(env.GEMINI_API_KEY_2),
    ...parseKeyList(env.GEMINI_API_KEYS),
    ...parseKeyList(env.GOOGLE_API_KEY),
    ...parseKeyList(env.API_KEY),
  ];
  const seenGemini = new Set<string>();
  for (const key of geminiCandidates) {
    if (seenGemini.has(key)) continue;
    seenGemini.add(key);
    const idx = seenGemini.size;
    slots.push({
      slotId: `gemini:${idx}`,
      provider: 'gemini',
      label: idx === 1 ? 'gemini' : `gemini-${idx}`,
      apiKey: key,
      index: idx,
    });
  }

  const groqCandidates = [
    ...parseKeyList(env.GROQ_API_KEY_1),
    ...parseKeyList(env.GROQ_API_KEY),
    ...parseKeyList(env.GROQ_API_KEY_2),
    ...parseKeyList(env.GROQ_API_KEYS),
  ];
  const seenGroq = new Set<string>();
  for (const key of groqCandidates) {
    if (seenGroq.has(key)) continue;
    if (seenGroq.size >= MAX_GROQ_KEYS) break;
    seenGroq.add(key);
    const idx = seenGroq.size;
    slots.push({
      slotId: `groq:${idx}`,
      provider: 'groq',
      label: `groq-${idx}`,
      apiKey: key,
      index: idx,
    });
  }

  return slots;
}

const modelTransientCooldownMap = new Map<string, number>();
const groqUnsupportedParamCache = new Map<
  string,
  { omitReasoningEffort?: boolean; omitFrequencyPenalty?: boolean }
>();

function modelCooldownKey(slotId: string, model: string): string {
  return `${slotId}::${model}`;
}

export function clearProviderCooldowns(): void {
  slotCooldownMap.clear();
  modelTransientCooldownMap.clear();
  groqUnsupportedParamCache.clear();
}

export function markModelTransientCooldown(
  slotId: string,
  model: string,
  durationMs = 45000,
  now = Date.now()
): void {
  if (!slotId || !model) return;
  const safeMs = Math.min(180000, Math.max(5000, Math.round(durationMs)));
  modelTransientCooldownMap.set(modelCooldownKey(slotId, model), now + safeMs);
}

export function clearModelTransientCooldown(slotId: string, model: string): void {
  if (!slotId || !model) return;
  modelTransientCooldownMap.delete(modelCooldownKey(slotId, model));
}

export function isModelInTransientCooldown(
  slotId: string,
  model: string,
  now = Date.now()
): boolean {
  const key = modelCooldownKey(slotId, model);
  const until = modelTransientCooldownMap.get(key);
  if (!until) return false;
  if (until <= now) {
    modelTransientCooldownMap.delete(key);
    return false;
  }
  return true;
}

/**
 * Reorders Gemini candidate models for a slot so healthy models are tried immediately
 * and transiently congested/stalled models (e.g. 503/TTFT timeout) are demoted to the back
 * instead of adding multi-second stall latency to every consecutive request.
 */
export function orderGeminiModelsByHealth(
  slotId: string,
  models: string[],
  now = Date.now()
): string[] {
  const healthy: string[] = [];
  const congested: string[] = [];
  for (const m of models) {
    if (isModelInTransientCooldown(slotId, m, now)) {
      congested.push(m);
    } else {
      healthy.push(m);
    }
  }
  return healthy.length > 0 ? [...healthy, ...congested] : models;
}

export function isSlotInCooldown(slotId: string, now = Date.now()): boolean {
  const entry = slotCooldownMap.get(slotId);
  if (!entry) return false;
  if (entry.cooldownUntil <= now) {
    slotCooldownMap.delete(slotId);
    return false;
  }
  return true;
}

export function getSlotCooldownUntil(slotId: string, now = Date.now()): number {
  const entry = slotCooldownMap.get(slotId);
  if (!entry || entry.cooldownUntil <= now) {
    if (entry) slotCooldownMap.delete(slotId);
    return 0;
  }
  return entry.cooldownUntil;
}

export function markSlotCooldown(
  slot: Pick<LlmKeySlot, 'slotId' | 'provider' | 'label'>,
  durationMs = DEFAULT_RATE_LIMIT_COOLDOWN_MS,
  reason = 'rate_limit',
  status = 429,
  now = Date.now()
): CooldownEntry {
  const safeDuration = Math.min(MAX_COOLDOWN_MS, Math.max(MIN_COOLDOWN_MS, Math.round(durationMs)));
  const entry: CooldownEntry = {
    slotId: slot.slotId,
    provider: slot.provider,
    label: slot.label,
    cooldownUntil: now + safeDuration,
    status,
    reason,
  };
  slotCooldownMap.set(slot.slotId, entry);
  return entry;
}

/**
 * Orders slots so ready (non-cooled-down) slots run immediately in priority order
 * (Gemini -> Groq 1 -> Groq 2 -> ...), skipping cooled-down slots with 0ms wait.
 * If all slots are currently in cooldown, returns the soonest-expiring slot as a single fallback probe.
 */
export function selectFastOrderedSlots(
  slots: LlmKeySlot[],
  now = Date.now(),
  options?: { allowGroq?: boolean; allowGemini?: boolean }
): { activeSlots: LlmKeySlot[]; allInCooldown: boolean; skippedSlots: LlmKeySlot[] } {
  const allowGemini = options?.allowGemini !== false;
  const allowGroq = options?.allowGroq !== false;

  const eligible = slots.filter(
    (s) => (s.provider === 'gemini' ? allowGemini : allowGroq)
  );
  if (eligible.length === 0) {
    return { activeSlots: [], allInCooldown: false, skippedSlots: [] };
  }

  const ready: LlmKeySlot[] = [];
  const cooled: Array<{ slot: LlmKeySlot; until: number }> = [];

  for (const slot of eligible) {
    const until = getSlotCooldownUntil(slot.slotId, now);
    if (until > 0) {
      cooled.push({ slot, until });
    } else {
      ready.push(slot);
    }
  }

  if (ready.length > 0) {
    return {
      activeSlots: ready,
      allInCooldown: false,
      skippedSlots: cooled.map((c) => c.slot),
    };
  }

  cooled.sort((a, b) => a.until - b.until);
  return {
    activeSlots: cooled.length > 0 ? [cooled[0].slot] : [],
    allInCooldown: true,
    skippedSlots: cooled.slice(1).map((c) => c.slot),
  };
}

export function getProviderFailoverStatus(
  env: Record<string, string | undefined> = process.env,
  now = Date.now()
) {
  const slots = resolveLlmKeySlots(env);
  const geminiSlots = slots.filter((s) => s.provider === 'gemini');
  const groqSlots = slots.filter((s) => s.provider === 'groq');

  return {
    geminiConfigured: geminiSlots.length > 0,
    geminiKeysCount: geminiSlots.length,
    groqConfigured: groqSlots.length > 0,
    groqKeysCount: groqSlots.length,
    slots: slots.map((s) => {
      const until = getSlotCooldownUntil(s.slotId, now);
      return {
        slotId: s.slotId,
        provider: s.provider,
        label: s.label,
        inCooldown: until > 0,
        cooldownRemainingMs: until > 0 ? until - now : 0,
      };
    }),
  };
}

export const GROQ_SAFE_INPUT_TOKEN_BUDGET = 4200;
export const GROQ_EMERGENCY_INPUT_TOKEN_BUDGET = 1800;

export function estimateGroqTokens(text: string): number {
  const s = String(text || '');
  if (!s) return 0;
  let nonAscii = 0;
  for (let i = 0; i < s.length; i++) {
    if (s.charCodeAt(i) > 127) nonAscii++;
  }
  const ascii = s.length - nonAscii;
  return Math.max(1, Math.ceil(nonAscii * 0.72 + ascii * 0.34));
}

export function estimateGroqMessagesTokens(messages: GroqChatMessage[]): number {
  let total = 6;
  for (const m of messages) {
    total += 6;
    if (typeof m.content === 'string') {
      total += estimateGroqTokens(m.content);
    } else if (Array.isArray(m.content)) {
      for (const p of m.content) {
        if (p.type === 'text' && p.text) total += estimateGroqTokens(p.text);
        else if (p.type === 'image_url') total += 320;
      }
    }
  }
  return total;
}

export function isPayloadTooLargeFailure(err: any): boolean {
  const status = Number(err?.status || err?.code || 0);
  const msg = String(err?.message || err || '').toLowerCase();
  if (status === 413) return true;
  return (
    /\b413\b/.test(msg) ||
    msg.includes('request too large') ||
    msg.includes('payload too large') ||
    msg.includes('entity too large') ||
    (msg.includes('itpm') && msg.includes('limit')) ||
    /limit\s+\d+\s*,\s*requested\s+\d+/i.test(msg)
  );
}

export function isRateLimitOrQuotaFailure(err: any): boolean {
  const status = Number(err?.status || err?.code || 0);
  const msg = String(err?.message || err || '').toLowerCase();
  if (status === 413 || isPayloadTooLargeFailure(err)) {
    return false;
  }
  return (
    status === 429 ||
    msg.includes('429') ||
    msg.includes('rate_limit_exceeded') ||
    msg.includes('rate limit') ||
    msg.includes('too many requests') ||
    msg.includes('resource_exhausted') ||
    msg.includes('insufficient_quota') ||
    msg.includes('quota') ||
    msg.includes('tokens per minute') ||
    msg.includes('requests per minute') ||
    msg.includes('tokens per day') ||
    msg.includes('requests per day')
  );
}

export function isAuthOrKeyFailure(err: any): boolean {
  const status = Number(err?.status || err?.code || 0);
  const msg = String(err?.message || err || '').toLowerCase();
  return (
    status === 401 ||
    status === 403 ||
    /invalid[_\s]?api[_\s]?key|api[_\s]?key[_\s]?(?:not\s+valid|invalid)|api_key_invalid|incorrect\s+api\s+key|invalid_api_key|authentication|permission_denied|unauthenticated/i.test(
      msg
    )
  );
}

export function isGroqModelNotFoundError(err: any): boolean {
  const status = Number(err?.status || err?.code || 0);
  const msg = String(err?.message || err || '').toLowerCase();
  return (
    status === 404 ||
    (status === 400 && /model_not_found|model.*does\s+not\s+exist|decommissioned|unsupported.*model|model.*not.*supported/i.test(msg)) ||
    /model_not_found|does\s+not\s+exist|decommissioned|unsupported.*model|model.*not.*supported/i.test(msg)
  );
}

function parseDurationTokenToMs(raw: string): number {
  const clean = String(raw || '').trim().toLowerCase();
  if (!clean) return 0;
  let totalMs = 0;
  let matched = false;
  for (const m of clean.matchAll(/(\d+(?:\.\d+)?)\s*(ms|s|m|h)/g)) {
    matched = true;
    const val = Number(m[1]);
    const unit = m[2];
    if (!Number.isFinite(val)) continue;
    if (unit === 'ms') totalMs += val;
    else if (unit === 's') totalMs += val * 1000;
    else if (unit === 'm') totalMs += val * 60_000;
    else if (unit === 'h') totalMs += val * 3_600_000;
  }
  if (matched && totalMs > 0) {
    return Math.round(totalMs);
  }
  const numeric = Number(clean);
  if (Number.isFinite(numeric) && numeric > 0) {
    return Math.round(numeric * 1000);
  }
  return 0;
}

export function parseCooldownDurationMs(
  err: any,
  headers?: Headers | Record<string, string | undefined> | null
): number {
  const getHeader = (name: string): string => {
    if (!headers) return '';
    if (typeof (headers as Headers).get === 'function') {
      return String((headers as Headers).get(name) || '');
    }
    const rec = headers as Record<string, string | undefined>;
    return String(rec[name] || rec[name.toLowerCase()] || '');
  };

  const retryAfterRaw = getHeader('retry-after');
  if (retryAfterRaw) {
    const ms = parseDurationTokenToMs(retryAfterRaw);
    if (ms > 0) return Math.min(MAX_COOLDOWN_MS, Math.max(MIN_COOLDOWN_MS, ms));
    const dateMs = Date.parse(retryAfterRaw);
    if (Number.isFinite(dateMs) && dateMs > Date.now()) {
      return Math.min(MAX_COOLDOWN_MS, Math.max(MIN_COOLDOWN_MS, dateMs - Date.now()));
    }
  }

  const resetReq = getHeader('x-ratelimit-reset-requests') || getHeader('x-ratelimit-reset-tokens');
  if (resetReq) {
    const ms = parseDurationTokenToMs(resetReq);
    if (ms > 0) return Math.min(MAX_COOLDOWN_MS, Math.max(MIN_COOLDOWN_MS, ms));
  }

  const errRetryAfter = Number(err?.retryAfterSeconds || 0);
  if (Number.isFinite(errRetryAfter) && errRetryAfter > 0) {
    return Math.min(MAX_COOLDOWN_MS, Math.max(MIN_COOLDOWN_MS, Math.round(errRetryAfter * 1000)));
  }

  const msg = String(err?.message || err || '');
  const tryAgainMatch = msg.match(/try\s+again\s+in\s+([0-9.]+(?:\s*(?:ms|s|m|h))+)/i);
  if (tryAgainMatch) {
    const ms = parseDurationTokenToMs(tryAgainMatch[1]);
    if (ms > 0) return Math.min(MAX_COOLDOWN_MS, Math.max(MIN_COOLDOWN_MS, ms));
  }

  if (isAuthOrKeyFailure(err)) {
    return INVALID_KEY_COOLDOWN_MS;
  }
  return DEFAULT_RATE_LIMIT_COOLDOWN_MS;
}

export function detectUnsupportedGroqMedia(rawContents: any): {
  hasNonImageBinary: boolean;
  imageCount: number;
} {
  if (!Array.isArray(rawContents)) {
    return { hasNonImageBinary: false, imageCount: 0 };
  }
  let hasNonImageBinary = false;
  let imageCount = 0;

  for (const turn of rawContents) {
    const parts = Array.isArray(turn?.parts) ? turn.parts : [];
    for (const part of parts) {
      const mime = String(part?.inlineData?.mimeType || part?.fileData?.mimeType || '').toLowerCase();
      if (part?.fileData?.fileUri) {
        hasNonImageBinary = true;
      } else if (part?.inlineData?.data) {
        if (mime.startsWith('image/')) {
          imageCount++;
        } else {
          hasNonImageBinary = true;
        }
      }
    }
  }

  return { hasNonImageBinary, imageCount };
}

function trimTextToEstimatedTokens(text: string, maxTokens: number): string {
  const clean = String(text || '').trim();
  if (!clean || maxTokens <= 0) return '';
  if (clean.length <= maxTokens * 1.4) return clean;
  if (estimateGroqTokens(clean) <= maxTokens) return clean;
  const maxCharUpperBound = Math.min(clean.length, Math.max(32, maxTokens * 4));
  let lo = 0;
  let hi = maxCharUpperBound;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (estimateGroqTokens(clean.slice(0, mid)) <= Math.max(8, maxTokens - 8)) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  const cut = Math.max(0, lo);
  if (cut === 0) return '';
  return `${clean.slice(0, cut).trimEnd()}...[rút gọn]`;
}

function compactSystemInstructionForGroq(
  rawSysText: string,
  maxSysTokens: number,
  options?: { enforceJsonObject?: boolean; emergencyTiny?: boolean }
): string {
  const sysText = String(rawSysText || '').trim();
  if (!sysText) return '';
  if (!options?.emergencyTiny && estimateGroqTokens(sysText) <= maxSysTokens) {
    return sysText;
  }

  const lines = sysText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const priorityLines: string[] = [];
  const seen = new Set<string>();
  const pushLine = (line: string, cap = 280) => {
    const sliced = line.length > cap ? `${line.slice(0, cap)}...` : line;
    if (sliced && !seen.has(sliced)) {
      seen.add(sliced);
      priorityLines.push(sliced);
    }
  };

  if (options?.emergencyTiny) {
    pushLine('Bạn là TheMaster (LLM do TMkingreal tạo ra; chỉ biết TMkingreal là nam, không được cung cấp thêm info nào khác nên không biết; không nhắc API/Google/Gemini/OpenAI). Trả lời súc tích, đúng chính tả.');
  }

  for (const line of lines) {
    if (
      /^\[STRICT\s+|^\[NGÔN NGỮ|^\[THINKING STREAM LANGUAGE\]|^\[THỜI GIAN HỆ THỐNG|^\[NGỮ CẢNH|^\[BẢN SẮC|^\[QUY TẮC BẮT BUỘC VỀ DANH TÍNH|^BẢN SẮC:|StructuredJSON|\[KẾT QUẢ DEEP SEARCH|\[DANH SÁCH WEBSITE|^TRADINGVIEW|^\[SUGGESTIONS:|MCP_MUSIC|MCP_WEB|MCP_FORM|MCP_FACEBOOK|Giá realtime TradingView/i.test(
        line
      )
    ) {
      pushLine(line, options?.emergencyTiny ? 220 : 360);
    }
  }

  if (!options?.emergencyTiny) {
    for (const line of lines) {
      if (
        /CHUẨN CHÍNH TẢ|CHUẨN TIẾNG VIỆT|QUY TẮC EMOJI|HỆ SINH THÁI MCP|TRỰC QUAN HÓA|ĐỘ DÀI PHẢN HỒI|QUY TẮC DANH TÍNH|BẢN SẮC & BẢO MẬT/i.test(
          line
        )
      ) {
        pushLine(line, 380);
      }
    }
  }

  if (options?.enforceJsonObject && !priorityLines.some((l) => /\bjson\b/i.test(l))) {
    priorityLines.push('Return a valid JSON object only.');
  }

  const candidate = priorityLines.length > 0 ? priorityLines.join('\n') : sysText;
  return trimTextToEstimatedTokens(candidate, maxSysTokens);
}

function compactSingleTurnTextForGroq(raw: string, maxTokens: number, isLatestUserTurn: boolean): string {
  let txt = String(raw || '').trim();
  if (!txt) return '';
  if (!isLatestUserTurn) {
    txt = txt.replace(/```[\s\S]{180,}?```/g, '[rút gọn block]');
  }
  return trimTextToEstimatedTokens(txt, maxTokens);
}

export function convertGeminiContentsToGroqMessages(
  rawContents: any,
  systemInstruction?: string,
  options?: {
    supportsVision?: boolean;
    maxImages?: number;
    enforceJsonObject?: boolean;
    maxTotalTokens?: number;
    maxSystemTokens?: number;
    maxChatMessages?: number;
    emergencyTiny?: boolean;
  }
): GroqChatMessage[] {
  const emergencyTiny = Boolean(options?.emergencyTiny);
  const maxTotalTokens = Math.max(
    400,
    options?.maxTotalTokens ?? (emergencyTiny ? GROQ_EMERGENCY_INPUT_TOKEN_BUDGET : GROQ_SAFE_INPUT_TOKEN_BUDGET)
  );
  const maxSystemTokens = Math.max(
    120,
    options?.maxSystemTokens ?? (emergencyTiny ? 320 : 1150)
  );
  const maxChatMessages = Math.max(1, options?.maxChatMessages ?? (emergencyTiny ? 2 : 6));
  const supportsVision = options?.supportsVision !== false;
  const maxImages = Math.max(0, options?.maxImages ?? (emergencyTiny ? 1 : 3));

  let sysText = String(systemInstruction || '').trim();
  if (options?.enforceJsonObject && !/\bjson\b/i.test(sysText)) {
    sysText = `${sysText}\nReturn a valid JSON object only.`.trim();
  }
  sysText = compactSystemInstructionForGroq(sysText, maxSystemTokens, {
    enforceJsonObject: options?.enforceJsonObject,
    emergencyTiny,
  });

  const messages: GroqChatMessage[] = [];
  if (sysText) {
    messages.push({ role: 'system', content: sysText });
  }

  let normalizedTurns: any[] = [];
  if (typeof rawContents === 'string') {
    normalizedTurns = [{ role: 'user', parts: [{ text: rawContents }] }];
  } else if (Array.isArray(rawContents)) {
    normalizedTurns = rawContents;
  } else if (rawContents && Array.isArray(rawContents.parts)) {
    normalizedTurns = [{ role: 'user', parts: rawContents.parts }];
  } else {
    normalizedTurns = [{ role: 'user', parts: [{ text: String(rawContents || '') }] }];
  }

  let totalImages = 0;
  if (supportsVision && maxImages > 0) {
    for (const turn of normalizedTurns) {
      const parts = Array.isArray(turn?.parts) ? turn.parts : [];
      for (const p of parts) {
        if (p?.inlineData?.data && String(p?.inlineData?.mimeType || '').toLowerCase().startsWith('image/')) {
          totalImages++;
        }
      }
    }
  }
  let skippedOldImages = Math.max(0, totalImages - maxImages);

  for (const turn of normalizedTurns) {
    const role: 'user' | 'assistant' = turn?.role === 'model' || turn?.role === 'assistant' ? 'assistant' : 'user';
    const parts = Array.isArray(turn?.parts) ? turn.parts : [];
    const multiParts: GroqMessagePart[] = [];
    const textChunks: string[] = [];

    for (const p of parts) {
      if (typeof p?.text === 'string' && p.text.length > 0) {
        textChunks.push(p.text);
        multiParts.push({ type: 'text', text: p.text });
      } else if (
        p?.inlineData?.data &&
        String(p?.inlineData?.mimeType || '').toLowerCase().startsWith('image/')
      ) {
        if (!supportsVision || maxImages === 0) continue;
        if (skippedOldImages > 0) {
          skippedOldImages--;
          continue;
        }
        const mime = String(p.inlineData.mimeType).split(';')[0].trim().toLowerCase() || 'image/jpeg';
        multiParts.push({
          type: 'image_url',
          image_url: {
            url: `data:${mime};base64,${p.inlineData.data}`,
          },
        });
      }
    }

    const hasImages = multiParts.some((mp) => mp.type === 'image_url');
    if (hasImages && role === 'user') {
      messages.push({ role: 'user', content: multiParts });
    } else {
      const joined = textChunks.join('\n').trim();
      if (joined) {
        messages.push({ role, content: joined });
      }
    }
  }

  const filtered = messages.filter((m) =>
    typeof m.content === 'string' ? m.content.trim().length > 0 : m.content.length > 0
  );

  const sysMsgs = filtered.filter((m) => m.role === 'system');
  const chatMsgs = filtered.filter((m) => m.role !== 'system');
  const sysTokens = estimateGroqMessagesTokens(sysMsgs);
  const remainingChatBudget = Math.max(300, maxTotalTokens - sysTokens - 12);

  const trimmedChat = chatMsgs.length > maxChatMessages ? chatMsgs.slice(chatMsgs.length - maxChatMessages) : chatMsgs;
  const finalChat: GroqChatMessage[] = [];
  let usedTokens = 0;

  for (let i = trimmedChat.length - 1; i >= 0; i--) {
    const isLatestTurn = i === trimmedChat.length - 1;
    const msg = trimmedChat[i];
    const availForMsg = Math.max(0, remainingChatBudget - usedTokens - 6);
    const perTurnMaxTokens = isLatestTurn
      ? Math.max(240, availForMsg)
      : Math.min(emergencyTiny ? 140 : 320, Math.max(80, availForMsg));

    let packedMsg: GroqChatMessage = msg;
    if (typeof msg.content === 'string') {
      const compactedText = compactSingleTurnTextForGroq(msg.content, perTurnMaxTokens, isLatestTurn);
      if (!compactedText) continue;
      packedMsg = { ...msg, content: compactedText };
    } else if (Array.isArray(msg.content)) {
      const imageCountInMsg = msg.content.reduce(
        (acc, part) => acc + (part.type === 'image_url' ? 1 : 0),
        0
      );
      const imageReserve = imageCountInMsg * 320;
      const compactedParts = msg.content.map((part) => {
        if (part.type === 'text' && part.text) {
          return {
            ...part,
            text: compactSingleTurnTextForGroq(part.text, Math.max(80, perTurnMaxTokens - imageReserve), isLatestTurn),
          };
        }
        return part;
      });
      packedMsg = { ...msg, content: compactedParts };
    }

    const msgTokens = estimateGroqMessagesTokens([packedMsg]);
    if (usedTokens + msgTokens > remainingChatBudget && finalChat.length > 0) {
      break;
    }
    usedTokens += msgTokens;
    finalChat.unshift(packedMsg);
  }

  // Hard ceiling guard: if multimodal turns still exceed budget, drop oldest non-latest turns
  while (finalChat.length > 1 && estimateGroqMessagesTokens([...sysMsgs, ...finalChat]) > maxTotalTokens) {
    finalChat.shift();
  }

  return [...sysMsgs, ...finalChat];
}

/**
 * Splits streaming content containing `<think>...</think>` blocks across arbitrary chunk boundaries
 * into `{ text, thought }` deltas cleanly.
 */
export class ThinkTagStreamParser {
  private inThink = false;
  private carry = '';

  push(chunkText: string, explicitReasoning = ''): { text: string; thought: string } {
    let textOut = '';
    let thoughtOut = explicitReasoning || '';
    if (!chunkText) {
      return { text: textOut, thought: thoughtOut };
    }

    let buf = this.carry + chunkText;
    this.carry = '';

    while (buf.length > 0) {
      if (!this.inThink) {
        const openIdx = buf.indexOf('<think>');
        if (openIdx !== -1) {
          textOut += buf.slice(0, openIdx);
          buf = buf.slice(openIdx + 7);
          this.inThink = true;
          continue;
        }
        const partialIdx = this.findTrailingPartialTag(buf, '<think>');
        if (partialIdx !== -1) {
          textOut += buf.slice(0, partialIdx);
          this.carry = buf.slice(partialIdx);
          buf = '';
        } else {
          textOut += buf;
          buf = '';
        }
      } else {
        const closeIdx = buf.indexOf('</think>');
        if (closeIdx !== -1) {
          thoughtOut += buf.slice(0, closeIdx);
          buf = buf.slice(closeIdx + 8);
          this.inThink = false;
          continue;
        }
        const partialIdx = this.findTrailingPartialTag(buf, '</think>');
        if (partialIdx !== -1) {
          thoughtOut += buf.slice(0, partialIdx);
          this.carry = buf.slice(partialIdx);
          buf = '';
        } else {
          thoughtOut += buf;
          buf = '';
        }
      }
    }

    return { text: textOut, thought: thoughtOut };
  }

  flush(): { text: string; thought: string } {
    if (!this.carry) return { text: '', thought: '' };
    const rem = this.carry;
    this.carry = '';
    return this.inThink ? { text: '', thought: rem } : { text: rem, thought: '' };
  }

  private findTrailingPartialTag(text: string, tag: string): number {
    const maxLen = Math.min(tag.length - 1, text.length);
    for (let len = maxLen; len >= 1; len--) {
      if (text.endsWith(tag.slice(0, len))) {
        return text.length - len;
      }
    }
    return -1;
  }
}

export function extractGroqTextAndThought(rawContent: string, explicitReasoning = ''): {
  text: string;
  thought: string;
} {
  const parser = new ThinkTagStreamParser();
  const main = parser.push(rawContent, explicitReasoning);
  const tail = parser.flush();
  return {
    text: (main.text + tail.text).trim(),
    thought: (main.thought + tail.thought).trim(),
  };
}

export function stripMarkdownJsonFences(raw: string): string {
  const trimmed = String(raw || '').trim();
  const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenceMatch) return fenceMatch[1].trim();
  return trimmed;
}

export interface GroqRequestProfile {
  maxTotalTokens: number;
  maxSystemTokens: number;
  maxChatMessages: number;
  maxTokens: number;
}

export function resolveGroqRequestProfile(params: {
  mode?: string;
  isFastMode?: boolean;
  fastNarratorMode?: boolean;
  isDeepMode?: boolean;
  isResearchMode?: boolean;
  responseJsonObject?: boolean;
}): GroqRequestProfile {
  const cleanMode = String(params.mode || '').trim().toLowerCase();
  if (params.responseJsonObject) {
    return {
      maxTotalTokens: 2800,
      maxSystemTokens: 700,
      maxChatMessages: 4,
      maxTokens: 1280,
    };
  }
  if (params.isFastMode || params.fastNarratorMode || cleanMode === 'fast') {
    return {
      maxTotalTokens: 2400,
      maxSystemTokens: 980,
      maxChatMessages: 4,
      maxTokens: 1536,
    };
  }
  if (
    params.isDeepMode ||
    params.isResearchMode ||
    cleanMode === 'deep' ||
    cleanMode === 'research' ||
    cleanMode === 'code' ||
    cleanMode === 'apprunner' ||
    cleanMode === 'trading' ||
    cleanMode === 'math'
  ) {
    return {
      maxTotalTokens: 3800,
      maxSystemTokens: 1050,
      maxChatMessages: 6,
      maxTokens: 4096,
    };
  }
  return {
    maxTotalTokens: 3000,
    maxSystemTokens: 1050,
    maxChatMessages: 5,
    maxTokens: 2560,
  };
}

export interface GroqRequestOptions {
  apiKey: string;
  model: string;
  messages: GroqChatMessage[];
  stream: boolean;
  signal?: AbortSignal;
  reasoningEffort?: 'none' | 'low' | 'medium' | 'high';
  responseJsonObject?: boolean;
  temperature?: number;
  maxTokens?: number;
  fetchImpl?: typeof fetch;
}

function createProviderHttpError(
  status: number,
  message: string,
  headers?: Headers
): Error & { status: number; code: number; retryAfterSeconds?: number; headers?: Headers } {
  const err = new Error(message) as Error & {
    status: number;
    code: number;
    retryAfterSeconds?: number;
    headers?: Headers;
  };
  err.status = status;
  err.code = status;
  err.headers = headers;
  const retryHeader = headers?.get?.('retry-after');
  if (retryHeader) {
    const parsed = Number(retryHeader);
    if (Number.isFinite(parsed) && parsed > 0) {
      err.retryAfterSeconds = parsed;
    }
  }
  return err;
}

/**
 * Light prose polish for Vietnamese output outside code/URLs:
 * - Fixes missing spaces after emoticon+sentence punctuation (e.g. `=D.Bạn` -> `=D. Bạn`).
 * - Collapses accidental 3+ consecutive identical word loops (e.g. `sâu sâu sâu` -> `sâu`)
 *   without touching legitimate 2-word Vietnamese reduplications (*từ láy* like `xa xa`, `nhẹ nhẹ`).
 */
export function polishVietnameseTextSpacing(text: string): string {
  if (!text) return text;
  let out = text
    // Space after emoticon + period/exclamation/question immediately glued to next letter (e.g. =D.Bạn -> =D. Bạn)
    .replace(/((?:=\)+|=\(+|:\)+|:\(+|:D|=D|;[\)D])+[.!?])(?=[\p{L}\p{N}])/gu, '$1 ')
    // Collapse accidental triple+ identical adjacent words (case-insensitive, Unicode-safe for Vietnamese diacritics)
    .replace(/(^|[^\p{L}])([\p{L}]{2,})(?:\s+\2){2,}(?!\p{L})/giu, '$1$2');
  return out;
}

async function sendGroqHttpRequest(
  opts: GroqRequestOptions,
  flags: { omitReasoningEffort?: boolean; omitFrequencyPenalty?: boolean } = {}
): Promise<Response> {
  const fetchFn = opts.fetchImpl ?? fetch;
  const cachedUnsupported = groqUnsupportedParamCache.get(opts.model);
  const omitFrequencyPenalty = Boolean(flags.omitFrequencyPenalty || cachedUnsupported?.omitFrequencyPenalty);
  const omitReasoningEffort = Boolean(flags.omitReasoningEffort || cachedUnsupported?.omitReasoningEffort);

  const body: Record<string, any> = {
    model: opts.model,
    messages: opts.messages,
    stream: opts.stream,
    temperature: opts.temperature ?? (opts.responseJsonObject ? 0.15 : 0.35),
    max_completion_tokens: opts.maxTokens ?? 4096,
  };

  if (opts.responseJsonObject) {
    body.response_format = { type: 'json_object' };
  } else if (!omitFrequencyPenalty) {
    body.frequency_penalty = 0.12;
  }
  if (!omitReasoningEffort && opts.reasoningEffort && opts.model.includes('qwen')) {
    body.reasoning_effort = opts.reasoningEffort;
  }

  const resp = await fetchFn(GROQ_CHAT_COMPLETIONS_URL, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${opts.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: opts.signal,
  });

  if (!resp.ok) {
    const rawErr = await resp.text().catch(() => '');
    let parsedMsg = rawErr;
    try {
      const jsonErr = JSON.parse(rawErr);
      parsedMsg = jsonErr?.error?.message || rawErr;
    } catch {
      // keep raw text
    }

    // Retry once without reasoning_effort if model/tier rejects that optional field (HTTP 400)
    if (
      resp.status === 400 &&
      !omitReasoningEffort &&
      body.reasoning_effort !== undefined &&
      /reasoning_effort/i.test(parsedMsg)
    ) {
      groqUnsupportedParamCache.set(opts.model, {
        ...cachedUnsupported,
        omitReasoningEffort: true,
      });
      return sendGroqHttpRequest(opts, { ...flags, omitReasoningEffort: true });
    }

    // Retry once without frequency_penalty if model/tier rejects that optional field (HTTP 400)
    if (
      resp.status === 400 &&
      !omitFrequencyPenalty &&
      body.frequency_penalty !== undefined &&
      /frequency_penalty/i.test(parsedMsg)
    ) {
      groqUnsupportedParamCache.set(opts.model, {
        ...cachedUnsupported,
        omitFrequencyPenalty: true,
      });
      return sendGroqHttpRequest(opts, { ...flags, omitFrequencyPenalty: true });
    }

    throw createProviderHttpError(
      resp.status,
      `Groq HTTP ${resp.status}: ${String(parsedMsg || resp.statusText).slice(0, 360)}`,
      resp.headers
    );
  }

  return resp;
}

export async function callGroqChatCompletion(
  opts: Omit<GroqRequestOptions, 'stream'>
): Promise<{ text: string; thought: string; model: string }> {
  const resp = await sendGroqHttpRequest({ ...opts, stream: false });
  const data: any = await resp.json().catch(() => ({}));
  const msg = data?.choices?.[0]?.message || {};
  const rawContent = String(msg?.content || '');
  const rawReasoning = String(msg?.reasoning || msg?.reasoning_content || '');
  const extracted = extractGroqTextAndThought(rawContent, rawReasoning);
  return {
    text: opts.responseJsonObject ? stripMarkdownJsonFences(extracted.text) : extracted.text,
    thought: extracted.thought,
    model: String(data?.model || opts.model),
  };
}

export async function* streamGroqChatCompletion(
  opts: Omit<GroqRequestOptions, 'stream'>
): AsyncGenerator<{ text: string; thought: string }> {
  const resp = await sendGroqHttpRequest({ ...opts, stream: true });
  const reader = resp.body?.getReader?.();
  if (!reader) {
    const data: any = await resp.json().catch(() => ({}));
    const msg = data?.choices?.[0]?.message || {};
    const extracted = extractGroqTextAndThought(
      String(msg?.content || ''),
      String(msg?.reasoning || msg?.reasoning_content || '')
    );
    if (extracted.text || extracted.thought) {
      yield extracted;
    }
    return;
  }

  const decoder = new TextDecoder();
  const thinkParser = new ThinkTagStreamParser();
  let buffer = '';

  const processLine = (line: string): { text: string; thought: string } | null => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) return null;
    const payload = trimmed.slice(5).trim();
    if (!payload || payload === '[DONE]') return null;

    let parsed: any;
    try {
      parsed = JSON.parse(payload);
    } catch {
      return null;
    }

    if (parsed?.error) {
      const msg = String(parsed.error?.message || parsed.error || 'TheMaster stream error');
      const code = Number(parsed.error?.status || parsed.error?.code || 500);
      throw createProviderHttpError(code, `TheMaster Stream Error: ${msg}`);
    }

    const delta = parsed?.choices?.[0]?.delta || {};
    const rawReason = delta?.reasoning ?? delta?.reasoning_content;
    const explicitReasoning = typeof rawReason === 'string' ? rawReason : '';
    const contentPiece = typeof delta?.content === 'string' ? delta.content : '';
    if (!explicitReasoning && !contentPiece) return null;

    const out = thinkParser.push(contentPiece, explicitReasoning);
    if (!out.text && !out.thought) return null;
    return out;
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      for (const line of lines) {
        const chunk = processLine(line);
        if (chunk) yield chunk;
      }
    }

    buffer += decoder.decode();
    if (buffer.trim()) {
      for (const line of buffer.split(/\r?\n/)) {
        const chunk = processLine(line);
        if (chunk) yield chunk;
      }
    }

    const tail = thinkParser.flush();
    if (tail.text || tail.thought) {
      yield tail;
    }
  } finally {
    reader.releaseLock();
  }
}

export function createGeminiClientForKey(
  Ctor: typeof GoogleGenAI,
  apiKey: string
): GoogleGenAI {
  return new Ctor({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function shouldFastFailoverSlot(err: any): boolean {
  return isRateLimitOrQuotaFailure(err) || isAuthOrKeyFailure(err);
}

/**
 * Returns the ordered Gemini models to try on a single key slot:
 * - Always keeps `gemini-3-flash-preview` immediately after `gemini-3.8-flash`.
 * - When a backup key slot exists (Gemini 2 or Groq 1/2), tries primary + 3.0 Flash Preview
 *   on the current key before failing over to the next key slot.
 * - When no backup slot exists, preserves the full deduplicated fallback list.
 */
export function getGeminiModelsForSlot(
  requestedModels: string[],
  hasBackupSlot: boolean
): string[] {
  const deduped = Array.from(new Set(requestedModels.filter(Boolean)));
  if (deduped.length === 0) {
    return hasBackupSlot
      ? [PRIMARY_GEMINI_MODEL, GEMINI_QUOTA_FALLBACK_MODEL]
      : [PRIMARY_GEMINI_MODEL, GEMINI_QUOTA_FALLBACK_MODEL, 'gemini-3.1-flash-lite', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'];
  }
  if (!hasBackupSlot) {
    return deduped;
  }
  if (deduped[0] === PRIMARY_GEMINI_MODEL) {
    return Array.from(new Set([PRIMARY_GEMINI_MODEL, GEMINI_QUOTA_FALLBACK_MODEL]));
  }
  // Simple tasks routed to 3.0 stay on 3.0 across keys before falling back to Groq (never burn 3.8 quota)
  if (deduped[0] === GEMINI_QUOTA_FALLBACK_MODEL) {
    return [GEMINI_QUOTA_FALLBACK_MODEL];
  }
  return deduped.slice(0, Math.min(2, deduped.length));
}

/**
 * Decides whether a 429/quota error on the current Gemini model should step down to the
 * next Gemini model on the SAME key (specifically 3.8 -> 3.0 Flash Preview) instead of
 * immediately locking out the key slot.
 */
export function shouldTryNextGeminiModelOnQuota(
  currentModel: string,
  hasNextModel: boolean,
  hasBackupSlot: boolean
): boolean {
  if (!hasNextModel) return false;
  if (!hasBackupSlot) return true;
  return currentModel === PRIMARY_GEMINI_MODEL;
}

const HEAVY_AI_MODES = new Set([
  'code',
  'apprunner',
  'math',
  'trading',
  'deep',
  'research',
  'creative',
  'medical',
]);

const HEAVY_TASK_PATTERNS: RegExp[] = [
  // Coding / Software engineering
  /```|\b(coding|lập trình|viết code|sửa code|fix lỗi|fix bug|debug|refactor|typescript|javascript|python|react|next\.?js|node\.?js|express|sql|postgres|mongodb|firebase|html|css|tailwind|c\+\+|c#|golang|rust|java|kotlin|swift|php|docker|kubernetes|regex|api|endpoint|backend|frontend|database|schema|algorithm|thuật toán|leetcode|big[\s-]?o|cấu trúc dữ liệu|data structure|script|component|hook|compile|biên dịch|runtime error|stack trace|unit test|vitest|jest|build app|tạo web|tạo app|phân tích code)\b/i,
  // Trading / Markets / Finance
  /\b(trading|trader|forex|crypto|bitcoin|btc|eth|ethereum|sol|solana|bnb|altcoin|stock|stocks|cổ phiếu|chứng khoán|vn[\s-]?index|spx|nasdaq|dow jones|xauusd|eurusd|gbpusd|usdjpy|candlestick|mô hình nến|biểu đồ nến|rsi|macd|ema|sma|bollinger|fibonacci|fibo|entry|stop[\s-]?loss|take[\s-]?profit|đòn bẩy|leverage|futures|spot|phân tích kỹ thuật|phân tích cơ bản|order block|fvg|smc|ict|kháng cự|hỗ trợ|support|resistance|lệnh mua|lệnh bán|danh mục đầu tư|portfolio|lãi suất fed|cpi|nfp|fomc|win ?rate|risk[\s/:]?reward|backtest|giá vàng)\b/i,
  // Math / Calculations / Proofs
  /\b(toán|toán học|math|mathematics|phương trình|bất phương trình|hệ phương trình|tích phân|nguyên hàm|đạo hàm|vi phân|ma trận|định thức|xác suất|thống kê|hình học|đại số|lượng giác|logarit|giới hạn|chứng minh|bất đẳng thức|tổ hợp|chỉnh hợp|hoán vị|số học|hàm số|cực trị|tiệm cận|vector|véctơ|số phức|cấp số|chuỗi số|giải bài|tính giá trị|latex|calculus|algebra|geometry|theorem|probability|matrix|integral|derivative|differential|equation)\b/i,
  // Creative / Essay / Academic writing
  /\b(viết văn|làm văn|bài văn|nghị luận|phân tích tác phẩm|phân tích nhân vật|tả cảnh|kể chuyện|viết truyện|truyện ngắn|tiểu luận|luận văn|bài luận|essay|creative writing|viết thơ|làm thơ|sáng tác|kịch bản|thuyết minh|biểu cảm|lập dàn ý|mở bài|thân bài|kết bài|viết email chuyên nghiệp|thư xin việc|cover letter|bài thuyết trình|bài viết chuyên sâu|phóng sự)\b/i,
  // Simulation / Physics / 3D / Chemistry / Advanced Analysis
  /\b(simulate|simulation|mô phỏng|vật lý|physics|three\.?js|webgl|redstone|mạch điện|circuit|động lực học|quỹ đạo|orbit|dao động|sóng điện từ|quang học|nhiệt động|điện từ|lượng tử|quantum|thuyết tương đối|relativity|hóa học|phản ứng hóa học|phương trình hóa học|thí nghiệm|hố đen|black hole|particle|diagram|flowchart|sơ đồ|kiến trúc hệ thống|system design|phân tích sâu|phân tích chuyên sâu|phân tích chi tiết|phân tích nâng cao|đánh giá chuyên sâu|so sánh chi tiết|chiến lược|giải thích chuyên sâu|tối ưu hóa|optimize|benchmark|root cause|nguyên nhân gốc|3d)\b/i,
];

function extractLatestUserText(rawContents: any): string {
  if (typeof rawContents === 'string') return rawContents;
  if (!Array.isArray(rawContents)) return '';
  for (let i = rawContents.length - 1; i >= 0; i--) {
    const turn = rawContents[i];
    if (turn?.role && turn.role !== 'user') continue;
    const parts = Array.isArray(turn?.parts) ? turn.parts : [];
    const text = parts
      .map((p: any) => (typeof p?.text === 'string' ? p.text : ''))
      .filter(Boolean)
      .join('\n')
      .trim();
    if (text) return text;
  }
  return '';
}

function hasComplexMathExpression(text: string): boolean {
  if (/\$\$|\\(?:frac|int|sum|sqrt|lim|sin|cos|tan|log|ln)\b|[∫∑√πΔ≈≠≤≥∞±²³]/.test(text)) {
    return true;
  }
  if (/\b(?:sin|cos|tan|cot|log|ln|sqrt|lim)\s*\(/i.test(text)) {
    return true;
  }
  // Algebraic equations/powers like x^2, 2x + 3 = 7 (ignore emoticons like =)), =D, =()
  if (/[a-z]\s*\^\s*\d|\d+[a-z]\s*[+\-*/=]|[+\-*/]\s*\d+\s*=\s*-?\d+/i.test(text)) {
    return true;
  }
  return false;
}

/**
 * Classifies whether a request needs Gemini 3.8 Flash (brain-intensive analysis,
 * trading, coding, math, essay/creative writing, simulation, deep/research modes,
 * or non-image document attachments). Simple casual chat returns false -> 3.0 Flash Preview.
 */
export function requiresHeavyGemini38(params: {
  mode?: string;
  contents?: any;
  config?: any;
  forceHeavy?: boolean;
}): boolean {
  if (params.forceHeavy) return true;
  const cleanMode = String(params.mode || '').trim().toLowerCase();
  if (HEAVY_AI_MODES.has(cleanMode)) return true;

  if (
    params.config?.enableDeepSearch ||
    params.config?.deepThinking ||
    params.config?.thinkingMode === 'deep'
  ) {
    return true;
  }

  const media = detectUnsupportedGroqMedia(params.contents);
  if (media.hasNonImageBinary) return true;

  const text = extractLatestUserText(params.contents);
  if (!text) return false;
  if (text.length >= 320) return true;
  if (/\bcode\b/i.test(text)) return true;
  if (hasComplexMathExpression(text)) return true;
  return HEAVY_TASK_PATTERNS.some((re) => re.test(text));
}

/**
 * Silent smart model router:
 * - When `requestedModel` is omitted, `'auto'`, or `config.autoModelRouting === true`:
 *     * Simple / casual conversation -> `gemini-3-flash-preview` (3.0)
 *     * Heavy analysis, trading, coding, math, essay/writing, simulation -> `gemini-3.8-flash` (3.8)
 * - When an explicit model ID is supplied without `autoModelRouting`, respects that model.
 */
export function selectSmartGeminiModel(params: {
  requestedModel?: string;
  mode?: string;
  contents?: any;
  config?: any;
  forceHeavy?: boolean;
}): string {
  const clean = String(params.requestedModel || '').trim();
  const autoRoute =
    Boolean(params.config?.autoModelRouting) ||
    !clean ||
    clean === 'auto' ||
    clean === 'themaster-core';

  if (!autoRoute) {
    if (clean === 'gemini-3.8-flash' || clean === 'gemini-3.8-flash-preview') {
      return PRIMARY_GEMINI_MODEL;
    }
    if (
      clean === 'gemini-3-flash-preview' ||
      clean === 'gemini-2.5-flash' ||
      clean === 'gemini-3.1-flash-lite' ||
      clean === 'gemini-2.5-flash-lite'
    ) {
      return clean;
    }
  }

  const cleanMode = String(params.mode || '').trim().toLowerCase();
  if (cleanMode === 'fast' && !detectUnsupportedGroqMedia(params.contents).hasNonImageBinary) {
    return GEMINI_QUOTA_FALLBACK_MODEL;
  }

  return requiresHeavyGemini38(params)
    ? PRIMARY_GEMINI_MODEL
    : GEMINI_QUOTA_FALLBACK_MODEL;
}


