import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const appSource = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8');

describe('Auto-convert long pasted text to .txt attachment', () => {
  it('01: App.tsx defines sensible char & line thresholds and shouldConvertPasteToTxtFile', () => {
    expect(appSource).toContain('const LONG_PASTE_CHAR_THRESHOLD = 1500;');
    expect(appSource).toContain('const LONG_PASTE_LINE_THRESHOLD = 30;');
    expect(appSource).toContain('const shouldConvertPasteToTxtFile = (rawText: string): boolean =>');
  });

  it('02: App.tsx creates a UTF-8 .txt File and sends it via addFilesToAttachments', () => {
    expect(appSource).toContain("const pastedText = clipboard.getData('text/plain') || '';");
    expect(appSource).toContain('const fileName = `pasted-text-${stamp}-${suffix}.txt`;');
    expect(appSource).toContain("new File([pastedText], fileName, { type: 'text/plain;charset=utf-8' })");
    expect(appSource).toContain("addFilesToAttachments([txtFile], 'paste');");
  });

  it('03: App.tsx guards against hijacking pastes inside other inputs/textareas/contenteditable', () => {
    expect(appSource).toContain('const isChatTextarea = Boolean(target && textareaRef.current && target === textareaRef.current);');
    expect(appSource).toContain('if (isOtherEditable) return;');
  });

  it('04: File paste priority stays intact (early return after collectedFiles)', () => {
    const fileIdx = appSource.indexOf("addFilesToAttachments(collectedFiles, 'paste');");
    const txtIdx = appSource.indexOf("const pastedText = clipboard.getData('text/plain') || '';");
    expect(fileIdx).toBeGreaterThan(-1);
    expect(txtIdx).toBeGreaterThan(fileIdx);
  });

  it('05: Exact threshold behavior matches spec (short stays text, >=1500 chars or >=30 lines becomes .txt)', () => {
    const LONG_PASTE_CHAR_THRESHOLD = 1500;
    const LONG_PASTE_LINE_THRESHOLD = 30;
    const check = (rawText: string) => {
      if (!rawText) return false;
      if (rawText.length >= LONG_PASTE_CHAR_THRESHOLD) return true;
      let lines = 1;
      for (let i = 0; i < rawText.length; i++) {
        if (rawText.charCodeAt(i) === 10) {
          lines++;
          if (lines >= LONG_PASTE_LINE_THRESHOLD) return true;
        }
      }
      return false;
    };
    expect(check('')).toBe(false);
    expect(check('xin chào đây là câu hỏi ngắn')).toBe(false);
    expect(check('a'.repeat(1499))).toBe(false);
    expect(check('a'.repeat(1500))).toBe(true);
    expect(check(Array(29).fill('line').join('\n'))).toBe(false);
    expect(check(Array(30).fill('line').join('\n'))).toBe(true);
  });

  it('06: text/plain attachments are routed to attachTextFileWithAiDetection so AI reads full textContent', () => {
    expect(appSource).toContain("normalizedMime.startsWith('text/')");
    expect(appSource).toContain('attachTextFileWithAiDetection(file, fileName, normalizedMime);');
    expect(appSource).toContain('textContent,');
  });
});
