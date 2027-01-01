import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import {
  applyWorkspaceFileChanges,
  cleanWorkspacePath,
  resolveWorkspaceFilePath,
  revertWorkspaceFileOperation,
} from '../src/lib/workspaceOps';
import { extractFilePatchesFromMarkdown } from '../src/lib/filePatcher';
import type { WorkspaceFile } from '../src/types';

function mkFile(path: string, content: string): WorkspaceFile {
  return {
    path,
    name: path.split('/').pop() || path,
    mimeType: 'text/plain',
    size: content.length,
    content,
    isBinary: false,
  };
}

describe('AI Bug-Fix & Live Chat Patch Visibility (30 tests)', () => {
  const sampleFiles: WorkspaceFile[] = [
    mkFile('index.html', '<html>\n<body>\n<script>\nconst x = 1;\n</script>\n</body>\n</html>'),
    mkFile('src/App.tsx', 'export function App() {\n  return <div>Hello</div>;\n}\n'),
    mkFile('src/components/Button.tsx', 'export const Button = () => <button>Go</button>;\n'),
    mkFile('src/utils/index.ts', 'export const util = 1;\n'),
    mkFile('src/components/index.ts', 'export const comp = 2;\n'),
    mkFile('styles/main.css', 'body { color: white; }\n'),
  ];

  // 1-8: cleanWorkspacePath normalization
  it('1: strips leading ./ from path', () => {
    expect(cleanWorkspacePath('./src/App.tsx')).toBe('src/App.tsx');
  });
  it('2: strips leading / from path', () => {
    expect(cleanWorkspacePath('/src/App.tsx')).toBe('src/App.tsx');
  });
  it('3: normalizes Windows backslashes', () => {
    expect(cleanWorkspacePath('src\\components\\Button.tsx')).toBe('src/components/Button.tsx');
  });
  it('4: strips trailing :line number suffix', () => {
    expect(cleanWorkspacePath('index.html:101')).toBe('index.html');
  });
  it('5: strips trailing :line:col suffix', () => {
    expect(cleanWorkspacePath('src/App.tsx:42:15')).toBe('src/App.tsx');
  });
  it('6: strips git a/ and b/ diff prefixes', () => {
    expect(cleanWorkspacePath('a/src/App.tsx')).toBe('src/App.tsx');
    expect(cleanWorkspacePath('b/index.html')).toBe('index.html');
  });
  it('7: strips markdown backticks, quotes, and stars', () => {
    expect(cleanWorkspacePath('`src/App.tsx`')).toBe('src/App.tsx');
    expect(cleanWorkspacePath('"**src/App.tsx**"')).toBe('src/App.tsx');
  });
  it('8: strips trailing punctuation (colon, comma, semicolon)', () => {
    expect(cleanWorkspacePath('index.html:')).toBe('index.html');
    expect(cleanWorkspacePath('src/App.tsx,')).toBe('src/App.tsx');
    expect(cleanWorkspacePath('styles/main.css;')).toBe('styles/main.css');
  });

  // 9-16: resolveWorkspaceFilePath robustness
  it('9: matches exact path', () => {
    expect(resolveWorkspaceFilePath(sampleFiles, 'src/App.tsx')).toBe('src/App.tsx');
  });
  it('10: matches case-insensitively', () => {
    expect(resolveWorkspaceFilePath(sampleFiles, 'SRC/app.tsx')).toBe('src/App.tsx');
  });
  it('11: matches unique basename when directory omitted', () => {
    expect(resolveWorkspaceFilePath(sampleFiles, 'Button.tsx')).toBe('src/components/Button.tsx');
  });
  it('12: strips explicit workspaceName/ prefix', () => {
    expect(resolveWorkspaceFilePath(sampleFiles, 'my-game/src/App.tsx', 'my-game')).toBe('src/App.tsx');
  });
  it('13: strips hallucinated single top-level folder prefix without workspaceName', () => {
    expect(resolveWorkspaceFilePath(sampleFiles, 'project-copy/styles/main.css')).toBe('styles/main.css');
  });
  it('14: resolves unique basename even with wrong nested directory prefix', () => {
    expect(resolveWorkspaceFilePath(sampleFiles, 'wrong/nested/dir/Button.tsx')).toBe('src/components/Button.tsx');
  });
  it('15: combines Windows backslash + workspaceName + :line:col', () => {
    expect(resolveWorkspaceFilePath(sampleFiles, 'my-app\\src\\App.tsx:2:9', 'my-app')).toBe('src/App.tsx');
  });
  it('16: does not mis-resolve ambiguous duplicate basenames (index.ts)', () => {
    expect(resolveWorkspaceFilePath(sampleFiles, 'index.ts')).toBe('index.ts');
    expect(resolveWorkspaceFilePath(sampleFiles, 'utils/index.ts')).toBe('src/utils/index.ts');
    expect(resolveWorkspaceFilePath(sampleFiles, 'components/index.ts')).toBe('src/components/index.ts');
  });

  // 17-22: extractFilePatchesFromMarkdown & applyWorkspaceFileChanges
  it('17: extracts PATCH_FILE header with :line suffix and Windows slashes', () => {
    const md = [
      'PATCH_FILE: my-game\\index.html:101',
      '```diff',
      '<<<<<<< SEARCH',
      'const x = 1;',
      '=======',
      'const x = 2;',
      '>>>>>>> REPLACE',
      '```',
    ].join('\n');
    const patches = extractFilePatchesFromMarkdown(md);
    expect(patches).toHaveLength(1);
    expect(patches[0].path).toBe('my-game/index.html');
  });
  it('18: applies surgical patch when path includes workspaceName prefix', () => {
    const md = [
      'PATCH_FILE: my-game/src/App.tsx:2',
      '```diff',
      '<<<<<<< SEARCH',
      'return <div>Hello</div>;',
      '=======',
      'return <div>Fixed!</div>;',
      '>>>>>>> REPLACE',
      '```',
    ].join('\n');
    const patches = extractFilePatchesFromMarkdown(md);
    const res = applyWorkspaceFileChanges(sampleFiles, [], [], patches, 'my-game');
    expect(res.updatedPaths).toEqual(['src/App.tsx']);
    expect(res.nextFiles.find(f => f.path === 'src/App.tsx')?.content).toContain('Fixed!');
    expect(res.operations[0].action).toBe('edit');
    expect(res.operations[0].addedLines).toBeGreaterThan(0);
    expect(res.operations[0].removedLines).toBeGreaterThan(0);
  });
  it('19: applies unified diff with +++ b/ prefix cleanly', () => {
    const md = [
      '```diff',
      '--- a/styles/main.css',
      '+++ b/styles/main.css',
      '@@ -1,1 +1,1 @@',
      '-body { color: white; }',
      '+body { color: #e2e8f0; }',
      '```',
    ].join('\n');
    const patches = extractFilePatchesFromMarkdown(md);
    const res = applyWorkspaceFileChanges(sampleFiles, [], [], patches);
    expect(res.updatedPaths).toEqual(['styles/main.css']);
    expect(res.nextFiles.find(f => f.path === 'styles/main.css')?.content).toContain('#e2e8f0');
  });
  it('20: applies full FILENAME replacement with workspaceName prefix without duplicating file', () => {
    const res = applyWorkspaceFileChanges(
      sampleFiles,
      [{ path: 'my-game/index.html', content: '<html><body>Fixed</body></html>' }],
      [],
      [],
      'my-game'
    );
    expect(res.updatedPaths).toEqual(['index.html']);
    expect(res.nextFiles).toHaveLength(sampleFiles.length);
    expect(res.nextFiles.find(f => f.path === 'index.html')?.content).toBe('<html><body>Fixed</body></html>');
  });
  it('21: deletes file resolved via workspaceName prefix and records oldContent for Undo', () => {
    const res = applyWorkspaceFileChanges(sampleFiles, [], ['my-game/styles/main.css'], [], 'my-game');
    expect(res.nextFiles.some(f => f.path === 'styles/main.css')).toBe(false);
    expect(res.operations[0].action).toBe('delete');
    expect(res.operations[0].oldContent).toContain('color: white');
  });
  it('22: revertWorkspaceFileOperation restores exact original file after edit patch', () => {
    const md = [
      'PATCH_FILE: my-game/index.html',
      '```diff',
      '<<<<<<< SEARCH',
      'const x = 1;',
      '=======',
      'const x = 99;',
      '>>>>>>> REPLACE',
      '```',
    ].join('\n');
    const patches = extractFilePatchesFromMarkdown(md);
    const res = applyWorkspaceFileChanges(sampleFiles, [], [], patches, 'my-game');
    const undone = revertWorkspaceFileOperation(res.nextFiles, res.operations[0]);
    expect(undone.reverted).toBe(true);
    expect(undone.nextFiles.find(f => f.path === 'index.html')?.content).toContain('const x = 1;');
  });

  // 23-30: Source wiring verification for live chat fix display & modal integration
  const appSrc = readFileSync('src/App.tsx', 'utf8');
  const wsModalSrc = readFileSync('src/components/WorkspaceRunnerModal.tsx', 'utf8');

  it('23: WorkspaceRunnerModal imports resolveWorkspaceFilePath', () => {
    expect(wsModalSrc).toContain("import { resolveWorkspaceFilePath } from '../lib/workspaceOps'");
  });
  it('24: WorkspaceRunnerModal Fix vào folder button immediately reveals chat bar', () => {
    expect(wsModalSrc).toMatch(/triggerInPlaceAutoFix\(\s*fmtText\(uiWs\.errorPromptAsk[\s\S]*?,\s*true\s*\)/);
    expect(wsModalSrc).toContain('if (openChatImmediately)');
    expect(wsModalSrc).toContain('void onAutoFixWorkspace(instruction, recentErrs)');
  });
  it('25: Console cat/open and rm resolve normalized paths via resolveWorkspaceFilePath', () => {
    expect(wsModalSrc).toContain('const resolvedArg = resolveWorkspaceFilePath(files, argRest, workspaceName);');
    expect(wsModalSrc).toContain('const resolvedDel = resolveWorkspaceFilePath(files, argRest, workspaceName);');
  });
  it('26: handleAutoFixWorkspaceInPlace immediately posts a live assistant message in chat', () => {
    expect(appSrc).toContain('const fixMsgId = `fix-${Date.now()}`;');
    expect(appSrc).toContain('const upsertFixMessage =');
  });
  it('27: handleAutoFixWorkspaceInPlace passes exact workspace file list to AI prompt', () => {
    expect(appSrc).toContain('Exact workspace file paths (use these exact paths in PATCH_FILE or FILENAME):');
  });
  it('28: handleAutoFixWorkspaceInPlace retries once when AI omits patch/file blocks', () => {
    expect(appSrc).toContain('Your previous response did not produce an applicable file edit for folder');
  });
  it('29: handleAutoFixWorkspaceInPlace delegates patching to applyWorkspaceFileChanges with stagedPatches and workspaceName', () => {
    expect(appSrc).toMatch(/applyWorkspaceFileChanges\(\s*baselineFiles,\s*Array\.from\(stagedApplyMap\.values\(\)\),\s*Array\.from\(stagedDeletes\),\s*stagedPatches,\s*workspaceName\s*\)/);
  });
  it('30: handleAutoFixWorkspaceInPlace displays unmatched path diagnostics in chat instead of silently returning []', () => {
    expect(appSrc).toContain('Chưa áp dụng được bản vá vì không khớp đường dẫn tệp');
    expect(appSrc).toContain('fileOps: enrichedOps');
  });
});
