import React from 'react';
import SyntaxHighlighter from 'react-syntax-highlighter/dist/esm/prism-light';
import vscDarkPlus from 'react-syntax-highlighter/dist/esm/styles/prism/vsc-dark-plus';

import python from 'react-syntax-highlighter/dist/esm/languages/prism/python';
import javascript from 'react-syntax-highlighter/dist/esm/languages/prism/javascript';
import jsx from 'react-syntax-highlighter/dist/esm/languages/prism/jsx';
import typescript from 'react-syntax-highlighter/dist/esm/languages/prism/typescript';
import tsx from 'react-syntax-highlighter/dist/esm/languages/prism/tsx';
import markup from 'react-syntax-highlighter/dist/esm/languages/prism/markup';
import css from 'react-syntax-highlighter/dist/esm/languages/prism/css';
import scss from 'react-syntax-highlighter/dist/esm/languages/prism/scss';
import json from 'react-syntax-highlighter/dist/esm/languages/prism/json';
import bash from 'react-syntax-highlighter/dist/esm/languages/prism/bash';
import c from 'react-syntax-highlighter/dist/esm/languages/prism/c';
import cpp from 'react-syntax-highlighter/dist/esm/languages/prism/cpp';
import csharp from 'react-syntax-highlighter/dist/esm/languages/prism/csharp';
import java from 'react-syntax-highlighter/dist/esm/languages/prism/java';
import go from 'react-syntax-highlighter/dist/esm/languages/prism/go';
import rust from 'react-syntax-highlighter/dist/esm/languages/prism/rust';
import php from 'react-syntax-highlighter/dist/esm/languages/prism/php';
import ruby from 'react-syntax-highlighter/dist/esm/languages/prism/ruby';
import swift from 'react-syntax-highlighter/dist/esm/languages/prism/swift';
import kotlin from 'react-syntax-highlighter/dist/esm/languages/prism/kotlin';
import sql from 'react-syntax-highlighter/dist/esm/languages/prism/sql';
import yaml from 'react-syntax-highlighter/dist/esm/languages/prism/yaml';
import toml from 'react-syntax-highlighter/dist/esm/languages/prism/toml';
import markdown from 'react-syntax-highlighter/dist/esm/languages/prism/markdown';
import diff from 'react-syntax-highlighter/dist/esm/languages/prism/diff';
import docker from 'react-syntax-highlighter/dist/esm/languages/prism/docker';
import graphql from 'react-syntax-highlighter/dist/esm/languages/prism/graphql';
import lua from 'react-syntax-highlighter/dist/esm/languages/prism/lua';
import dart from 'react-syntax-highlighter/dist/esm/languages/prism/dart';
import r from 'react-syntax-highlighter/dist/esm/languages/prism/r';
import ini from 'react-syntax-highlighter/dist/esm/languages/prism/ini';
import powershell from 'react-syntax-highlighter/dist/esm/languages/prism/powershell';
import latex from 'react-syntax-highlighter/dist/esm/languages/prism/latex';
import regex from 'react-syntax-highlighter/dist/esm/languages/prism/regex';
import makefile from 'react-syntax-highlighter/dist/esm/languages/prism/makefile';
import arduino from 'react-syntax-highlighter/dist/esm/languages/prism/arduino';
import batch from 'react-syntax-highlighter/dist/esm/languages/prism/batch';
import http from 'react-syntax-highlighter/dist/esm/languages/prism/http';
import nginx from 'react-syntax-highlighter/dist/esm/languages/prism/nginx';
import objectivec from 'react-syntax-highlighter/dist/esm/languages/prism/objectivec';
import perl from 'react-syntax-highlighter/dist/esm/languages/prism/perl';
import scala from 'react-syntax-highlighter/dist/esm/languages/prism/scala';
import elixir from 'react-syntax-highlighter/dist/esm/languages/prism/elixir';
import haskell from 'react-syntax-highlighter/dist/esm/languages/prism/haskell';
import solidity from 'react-syntax-highlighter/dist/esm/languages/prism/solidity';
import zig from 'react-syntax-highlighter/dist/esm/languages/prism/zig';
import verilog from 'react-syntax-highlighter/dist/esm/languages/prism/verilog';
import matlab from 'react-syntax-highlighter/dist/esm/languages/prism/matlab';

let languagesRegistered = false;

function registerCommonPrismLanguages() {
  if (languagesRegistered) return;
  languagesRegistered = true;

  const entries: Array<[string, unknown]> = [
    ['markup', markup],
    ['python', python],
    ['javascript', javascript],
    ['jsx', jsx],
    ['typescript', typescript],
    ['tsx', tsx],
    ['css', css],
    ['scss', scss],
    ['json', json],
    ['bash', bash],
    ['c', c],
    ['cpp', cpp],
    ['csharp', csharp],
    ['java', java],
    ['go', go],
    ['rust', rust],
    ['php', php],
    ['ruby', ruby],
    ['swift', swift],
    ['kotlin', kotlin],
    ['sql', sql],
    ['yaml', yaml],
    ['toml', toml],
    ['markdown', markdown],
    ['diff', diff],
    ['docker', docker],
    ['graphql', graphql],
    ['lua', lua],
    ['dart', dart],
    ['r', r],
    ['ini', ini],
    ['powershell', powershell],
    ['latex', latex],
    ['regex', regex],
    ['makefile', makefile],
    ['arduino', arduino],
    ['batch', batch],
    ['http', http],
    ['nginx', nginx],
    ['objectivec', objectivec],
    ['perl', perl],
    ['scala', scala],
    ['elixir', elixir],
    ['haskell', haskell],
    ['solidity', solidity],
    ['zig', zig],
    ['verilog', verilog],
    ['matlab', matlab],
  ];

  for (const [name, grammar] of entries) {
    SyntaxHighlighter.registerLanguage(name, grammar);
  }
}

registerCommonPrismLanguages();

const LANGUAGE_ALIAS_MAP: Record<string, string> = {
  py: 'python',
  py3: 'python',
  python3: 'python',
  pyw: 'python',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  node: 'javascript',
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  html: 'markup',
  html5: 'markup',
  htm: 'markup',
  sim_3d: 'markup',
  sim3d: 'markup',
  sim_html: 'markup',
  live_sim: 'markup',
  canvas_3d: 'markup',
  xml: 'markup',
  svg: 'markup',
  vue: 'markup',
  svelte: 'markup',
  glsl: 'c',
  hlsl: 'cpp',
  wgsl: 'rust',
  css3: 'css',
  sass: 'scss',
  jsonc: 'json',
  json5: 'json',
  sh: 'bash',
  shell: 'bash',
  zsh: 'bash',
  fish: 'bash',
  console: 'bash',
  terminal: 'bash',
  'c++': 'cpp',
  cc: 'cpp',
  cxx: 'cpp',
  h: 'c',
  hpp: 'cpp',
  hxx: 'cpp',
  ino: 'arduino',
  cs: 'csharp',
  'c#': 'csharp',
  dotnet: 'csharp',
  golang: 'go',
  rs: 'rust',
  rb: 'ruby',
  kt: 'kotlin',
  kts: 'kotlin',
  yml: 'yaml',
  md: 'markdown',
  mdx: 'markdown',
  dockerfile: 'docker',
  gql: 'graphql',
  ps1: 'powershell',
  pwsh: 'powershell',
  bat: 'batch',
  cmd: 'batch',
  tex: 'latex',
  make: 'makefile',
  mk: 'makefile',
  objc: 'objectivec',
  pl: 'perl',
  ex: 'elixir',
  exs: 'elixir',
  hs: 'haskell',
  sol: 'solidity',
  sv: 'verilog',
  conf: 'ini',
  cfg: 'ini',
  env: 'ini',
  dotenv: 'ini',
  properties: 'ini',
  pgsql: 'sql',
  postgres: 'sql',
  postgresql: 'sql',
  mysql: 'sql',
  sqlite: 'sql',
  plain: 'text',
  plaintext: 'text',
  txt: 'text',
  code: 'text',
};

const REGISTERED_LANGUAGES = new Set([
  'python', 'javascript', 'jsx', 'typescript', 'tsx', 'markup', 'css', 'scss',
  'json', 'bash', 'c', 'cpp', 'csharp', 'java', 'go', 'rust', 'php', 'ruby',
  'swift', 'kotlin', 'sql', 'yaml', 'toml', 'markdown', 'diff', 'docker',
  'graphql', 'lua', 'dart', 'r', 'ini', 'powershell', 'latex', 'regex',
  'makefile', 'arduino', 'batch', 'http', 'nginx', 'objectivec', 'perl',
  'scala', 'elixir', 'haskell', 'solidity', 'zig', 'verilog', 'matlab', 'text',
]);

export function normalizeSyntaxLanguage(language?: string): string {
  const raw = String(language || '').trim().toLowerCase();
  if (!raw) return 'text';
  const mapped = LANGUAGE_ALIAS_MAP[raw] || raw;
  return REGISTERED_LANGUAGES.has(mapped) ? mapped : 'text';
}

export const JETBRAINS_MONO_FONT =
  '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

const customTheme: Record<string, React.CSSProperties> = {
  ...vscDarkPlus,
  'pre[class*="language-"]': {
    ...(vscDarkPlus['pre[class*="language-"]'] || {}),
    fontFamily: JETBRAINS_MONO_FONT,
  },
  'code[class*="language-"]': {
    ...(vscDarkPlus['code[class*="language-"]'] || {}),
    fontFamily: JETBRAINS_MONO_FONT,
  },
  function: {
    color: '#facc15',
  },
  'class-name': {
    color: '#34d399',
  },
  keyword: {
    color: '#60a5fa',
  },
  string: {
    color: '#fb923c',
  },
  comment: {
    color: '#71717a',
    fontStyle: 'italic',
  },
  linenumber: {
    color: '#555555',
    fontStyle: 'normal',
  },
  'react-syntax-highlighter-line-number': {
    color: '#555555',
    fontStyle: 'normal',
  },
};

const getSyntaxTheme = (appTheme?: string): Record<string, React.CSSProperties> => {
  switch (appTheme) {
    case 'matrix':
      return {
        ...customTheme,
        keyword: { color: '#00ff00', fontWeight: 'bold' },
        string: { color: '#008f11' },
        comment: { color: '#15803d', fontStyle: 'italic' },
        function: { color: '#00cc00' },
        'class-name': { color: '#00ff41' },
        operator: { color: '#00ff41' },
      };
    case 'cyberpunk':
      return {
        ...customTheme,
        keyword: { color: '#fdf500', fontWeight: 'bold' },
        string: { color: '#ff00ff' },
        comment: { color: '#00ff9f', fontStyle: 'italic' },
        function: { color: '#3700ff' },
        'class-name': { color: '#ff0055' },
      };
    case 'light':
      return {
        ...customTheme,
      };
    default:
      return customTheme;
  }
};

export interface LazySyntaxHighlighterProps {
  language: string;
  appTheme?: string;
  code: string;
  showLineNumbers?: boolean;
  lineNumberStyle?: React.CSSProperties;
  customStyle?: React.CSSProperties;
}

const LazySyntaxHighlighter: React.FC<LazySyntaxHighlighterProps> = ({
  language,
  appTheme,
  code,
  showLineNumbers = true,
  lineNumberStyle,
  customStyle,
}) => {
  const resolvedLang = normalizeSyntaxLanguage(language);
  const mergedLineNumberStyle: React.CSSProperties = {
    fontStyle: 'normal',
    fontFamily: JETBRAINS_MONO_FONT,
    color: '#555555',
    ...lineNumberStyle,
  };

  return (
    <SyntaxHighlighter
      language={resolvedLang}
      style={getSyntaxTheme(appTheme)}
      showLineNumbers={showLineNumbers}
      lineNumberStyle={mergedLineNumberStyle}
      customStyle={{
        background: 'transparent',
        ...customStyle,
        fontFamily: JETBRAINS_MONO_FONT,
      }}
      codeTagProps={{
        className: 'tm-code-font',
        style: {
          fontFamily: JETBRAINS_MONO_FONT,
        },
      }}
    >
      {code}
    </SyntaxHighlighter>
  );
};

export default LazySyntaxHighlighter;
