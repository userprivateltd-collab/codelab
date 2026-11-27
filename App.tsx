import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Play, Eraser, Copy, Check, Loader2, Link2 } from 'lucide-react';

type Lang = 'python' | 'c' | 'cpp' | 'java' | 'javascript' | 'html' | 'go';
type Codes = Record<Lang, string>;

const LANGUAGES: { id: Lang; label: string; file: string }[] = [
  { id: 'python', label: 'Python', file: 'main.py' },
  { id: 'c', label: 'C', file: 'main.c' },
  { id: 'cpp', label: 'C++', file: 'main.cpp' },
  { id: 'java', label: 'Java', file: 'Main.java' },
  { id: 'javascript', label: 'JavaScript', file: 'main.js' },
  { id: 'html', label: 'HTML', file: 'index.html' },
  { id: 'go', label: 'Go', file: 'main.go' },
];

const SKELETONS: Record<Lang, string> = {
  python: '',
  c: '#include <stdio.h>\n\nint main() {\n    \n    return 0;\n}\n',
  cpp: '#include <iostream>\nusing namespace std;\n\nint main() {\n    \n    return 0;\n}\n',
  java: 'public class Main {\n    public static void main(String[] args) {\n        \n    }\n}\n',
  javascript: '',
  html: '<!DOCTYPE html>\n<html>\n<head>\n</head>\n<body>\n    \n</body>\n</html>\n',
  go: 'package main\n\nfunc main() {\n    \n}\n',
};

function skeletonCursor(lang: Lang): number {
  const skeleton = SKELETONS[lang];
  if (!skeleton) return 0;
  const marker = lang === 'java' ? '\n        \n' : '\n    \n';
  const idx = skeleton.indexOf(marker);
  if (idx === -1) return skeleton.length;
  return idx + 1 + (lang === 'java' ? 8 : 4);
}

type HtmlLogEntry = { id: number; kind: 'log' | 'error'; text: string };

const KEYWORDS: Record<string, string[]> = {
  python: ['print', 'for', 'in', 'if', 'elif', 'else', 'while', 'def', 'return', 'import', 'from', 'as', 'True', 'False', 'None', 'and', 'or', 'not', 'range', 'len', 'input', 'class', 'try', 'except'],
  c: ['int', 'char', 'float', 'double', 'void', 'return', 'if', 'else', 'for', 'while', 'printf', 'scanf', 'include', 'main', 'const'],
  cpp: ['int', 'char', 'float', 'double', 'void', 'return', 'if', 'else', 'for', 'while', 'cout', 'cin', 'endl', 'include', 'using', 'namespace', 'std', 'string', 'main', 'const'],
  java: ['public', 'class', 'static', 'void', 'int', 'String', 'return', 'if', 'else', 'for', 'while', 'System', 'out', 'println', 'print', 'new', 'boolean', 'double', 'char'],
  javascript: ['const', 'let', 'var', 'function', 'return', 'if', 'else', 'for', 'while', 'console', 'log', 'new', 'typeof', 'true', 'false', 'null'],
  html: ['html', 'head', 'body', 'div', 'span', 'button', 'style', 'script'],
  go: ['package', 'import', 'func', 'main', 'fmt', 'Println', 'Print', 'Printf', 'for', 'if', 'else', 'return', 'var', 'const', 'range'],
};

function highlightCode(code: string, lang: Lang) {
  if (!code) return null;
  const kws = KEYWORDS[lang] || [];
  const kwPattern = kws.join('|');
  const re = new RegExp(`(\\/\\/[^\\n]*|#.*|\\/\\*[\\s\\S]*?\\*\\/|"(?:\\\\.|[^"\\\\])*"|'(?:\\\\.|[^'\\\\])*'|\`(?:\\\\.|[^\\\`\\\\])*\`|\\b(?:${kwPattern})\\b|\\b\\d+(?:\\.\\d+)?\\b|\\b[A-Za-z_][A-Za-z0-9_]*\\s*(?=\\())`, 'g');
  const out: any[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  let idx = 0;
  while ((m = re.exec(code)) !== null) {
    if (m.index > last) out.push(<span key={idx++}>{code.slice(last, m.index)}</span>);
    const tok = m[0];
    let color = 'var(--editor-text)';
    if (tok.startsWith('//') || tok.startsWith('#') || tok.startsWith('/*')) color = 'var(--code-gray)';
    else if (tok.startsWith('"') || tok.startsWith("'") || tok.startsWith('`')) color = 'var(--code-green)';
    else if (kws.includes(tok)) color = 'var(--code-blue)';
    else if (/^\d/.test(tok)) color = 'var(--code-yellow)';
    else if (/\(/.test(tok)) color = 'var(--code-pink)';
    out.push(<span key={idx++} style={{ color }}>{tok}</span>);
    last = m.index + tok.length;
    if (tok.length === 0) re.lastIndex++;
  }
  if (last < code.length) out.push(<span key={idx++}>{code.slice(last)}</span>);
  return out;
}

function parseErrorLine(stderr: string): number | null {
  if (!stderr) return null;
  const m = stderr.match(/line\s+(\d+)/i);
  if (m) return parseInt(m[1], 10);
  const m2 = stderr.match(/(?:^|[\s(])(?:[\w.-]+\.(?:py|c|cpp|java|js|go)):(\d+):/);
  if (m2) return parseInt(m2[1], 10);
  const m3 = stderr.match(/:(\d+):/);
  if (m3) return parseInt(m3[1], 10);
  return null;
}
function findMatchingBracket(code: string, pos: number, lang: Lang): { open: number; close: number } | null {
  const pairs: Record<string, string> = { '(': ')', '[': ']', '{': '}', ')': '(', ']': '[', '}': '{' };
  const openSet = new Set(['(', '[', '{']);
  let idx = -1; let ch = '';
  if (pos < code.length && pairs[code[pos]]) { idx = pos; ch = code[pos]; }
  else if (pos > 0 && pairs[code[pos - 1]]) { idx = pos - 1; ch = code[pos - 1]; }
  if (idx < 0) return null;
  const isCode = new Array(code.length).fill(true);
  let i = 0;
  while (i < code.length) {
    if (lang === 'python' && (code.startsWith('"""', i) || code.startsWith("'''", i))) {
      const q = code.slice(i, i + 3); const end = code.indexOf(q, i + 3); const stop = end === -1 ? code.length : end + 3;
      for (let k = i; k < stop; k++) isCode[k] = false; i = stop; continue;
    }
    if (code[i] === '"' || code[i] === "'" || code[i] === '`') {
      const q = code[i]; let j = i + 1;
      while (j < code.length) { if (code[j] === '\\') { j += 2; continue; } if (code[j] === q) break; if (code[j] === '\n' && q !== '`') break; j++; }
      const stop = Math.min(code.length, j + 1); for (let k = i; k < stop; k++) isCode[k] = false; i = stop; continue;
    }
    if (code.startsWith('//', i)) { let j = code.indexOf('\n', i); if (j === -1) j = code.length; for (let k = i; k < j; k++) isCode[k] = false; i = j; continue; }
    if (code.startsWith('/*', i)) { const j = code.indexOf('*/', i + 2); const stop = j === -1 ? code.length : j + 2; for (let k = i; k < stop; k++) isCode[k] = false; i = stop; continue; }
    if (lang === 'python' && code[i] === '#') { let j = code.indexOf('\n', i); if (j === -1) j = code.length; for (let k = i; k < j; k++) isCode[k] = false; i = j; continue; }
    i++;
  }
  if (!isCode[idx]) return null;
  const match = pairs[ch];
  if (openSet.has(ch)) {
    let depth = 0;
    for (let k = idx; k < code.length; k++) { if (!isCode[k]) continue; if (code[k] === ch) depth++; else if (code[k] === match) { depth--; if (depth === 0) return { open: idx, close: k }; } }
  } else {
    let depth = 0;
    for (let k = idx; k >= 0; k--) { if (!isCode[k]) continue; if (code[k] === ch) depth++; else if (code[k] === match) { depth--; if (depth === 0) return { open: k, close: idx }; } }
  }
  return null;
}
const TYPE_WORDS = new Set(['int', 'float', 'double', 'char', 'void', 'long', 'short', 'unsigned', 'signed', 'bool', 'boolean', 'String', 'string', 'byte', 'var', 'let', 'const', 'func', 'package', 'size_t', 'int32', 'int64', 'float64', 'rune']);
function highlightCodeLines(code: string, lang: Lang, brackets: Set<number>): any[][] {
  const lines: any[][] = []; let cur: any[] = []; let key = 0;
  const pushTok = (text: string, start: number, color?: string, italic?: boolean) => {
    if (!text) return;
    let seg = '';
    const flush = () => { if (seg) { cur.push(<span key={key++} style={{ color: color || 'var(--editor-text)', fontStyle: italic ? 'italic' : undefined }}>{seg}</span>); seg = ''; } };
    for (let i = 0; i < text.length; i++) {
      const idx = start + i; const ch = text[i];
      if (ch === '\n') { flush(); lines.push(cur); cur = []; continue; }
      if (brackets.has(idx)) { flush(); cur.push(<span key={key++} style={{ color: color || 'var(--editor-text)', background: '#2563eb', borderRadius: 3, outline: '1px solid #60a5fa' }}>{ch}</span>); continue; }
      seg += ch;
    }
    flush();
  };
  const pushTag = (tag: string, start: number) => {
    let j = 0;
    while (j < tag.length) {
      const ch = tag[j];
      if (ch === '<') { pushTok('<', start + j, '#e6edf3'); j++; if (tag[j] === '/') { pushTok('/', start + j, '#e6edf3'); j++; } continue; }
      if (ch === '>') { pushTok('>', start + j, '#e6edf3'); j++; continue; }
      if (/\s/.test(ch)) { let k = j; while (k < tag.length && /\s/.test(tag[k])) k++; pushTok(tag.slice(j, k), start + j); j = k; continue; }
      if (ch === '/') { pushTok('/', start + j, '#e6edf3'); j++; continue; }
      if (ch === '"' || ch === "'") { let k = j + 1; while (k < tag.length && tag[k] !== ch) k++; const stop = Math.min(tag.length, k + 1); pushTok(tag.slice(j, stop), start + j, '#7ee2a8'); j = stop; continue; }
      if (ch === '=') { pushTok('=', start + j, '#e6edf3'); j++; continue; }
      let k = j; while (k < tag.length && /[A-Za-z0-9_:\-.]/.test(tag[k])) k++;
      if (k === j) { pushTok(ch, start + j, '#e6edf3'); j++; continue; }
      const isTagName = /^<\/?$/.test(tag.slice(0, j));
      pushTok(tag.slice(j, k), start + j, isTagName ? '#c792ea' : '#4ec9b0'); j = k;
    }
  };
  const pushCss = (text: string, start: number) => {
    let j = 0;
    while (j < text.length) {
      const ch = text[j];
      if (/\s/.test(ch)) { let k = j; while (k < text.length && /\s/.test(text[k])) k++; pushTok(text.slice(j, k), start + j); j = k; continue; }
      if (text.startsWith('/*', j)) { const e = text.indexOf('*/', j + 2); const stop = e === -1 ? text.length : e + 2; pushTok(text.slice(j, stop), start + j, '#98a2b3', true); j = stop; continue; }
      if (ch === '"' || ch === "'") { let k = j + 1; while (k < text.length && text[k] !== ch) { if (text[k] === '\\') k++; k++; } const stop = Math.min(text.length, k + 1); pushTok(text.slice(j, stop), start + j, '#7ee2a8'); j = stop; continue; }
      if (/[0-9]/.test(ch)) { const m = /^[0-9]+(?:\.[0-9]+)?(?:%|px|em|rem|vh|vw)?/.exec(text.slice(j)); if (m) { pushTok(m[0], start + j, '#ff9e64'); j += m[0].length; continue; } }
      if (/[A-Za-z_#.]/.test(ch)) {
        let k = j; while (k < text.length && /[A-Za-z0-9_\-#.]/.test(text[k])) k++;
        const word = text.slice(j, k); let look = k; while (look < text.length && /\s/.test(text[look])) look++;
        pushTok(word, start + j, text[look] === ':' ? '#4ec9b0' : '#7cc4ff'); j = k; continue;
      }
      pushTok(ch, start + j, '#e6edf3'); j++;
    }
  };
  let i = 0; let inStyle = false;
  const kws = KEYWORDS[lang] || [];
  while (i < code.length) {
    if (lang === 'html') {
      if (code.startsWith('<!--', i)) { const e = code.indexOf('-->', i + 4); const stop = e === -1 ? code.length : e + 3; pushTok(code.slice(i, stop), i, '#98a2b3', true); i = stop; continue; }
      if (code[i] === '<') {
        const e = code.indexOf('>', i); const stop = e === -1 ? code.length : e + 1; const tag = code.slice(i, stop); const lower = tag.toLowerCase();
        if (/^<\s*style\b/.test(lower)) inStyle = true; if (/^<\s*\/\s*style\b/.test(lower)) inStyle = false;
        pushTag(tag, i); i = stop; continue;
      }
      if (inStyle) { const nxt = code.indexOf('<', i); const stop = nxt === -1 ? code.length : nxt; pushCss(code.slice(i, stop), i); i = stop; continue; }
      const nxt = code.indexOf('<', i); const stop = nxt === -1 ? code.length : nxt; pushTok(code.slice(i, stop), i, '#e6edf3'); i = stop; continue;
    }
    const ch = code[i];
    if (/\s/.test(ch)) { let k = i; while (k < code.length && /\s/.test(code[k])) k++; pushTok(code.slice(i, k), i); i = k; continue; }
    if (code.startsWith('//', i)) { let k = code.indexOf('\n', i); if (k === -1) k = code.length; pushTok(code.slice(i, k), i, '#98a2b3', true); i = k; continue; }
    if (code.startsWith('/*', i)) { const e = code.indexOf('*/', i + 2); const stop = e === -1 ? code.length : e + 2; pushTok(code.slice(i, stop), i, '#98a2b3', true); i = stop; continue; }
    if (lang === 'python' && ch === '#') { let k = code.indexOf('\n', i); if (k === -1) k = code.length; pushTok(code.slice(i, k), i, '#98a2b3', true); i = k; continue; }
    if (ch === '#' && (i === 0 || code[i - 1] === '\n')) { let k = code.indexOf('\n', i); if (k === -1) k = code.length; pushTok(code.slice(i, k), i, '#98a2b3', true); i = k; continue; }
    if (ch === '"' || ch === "'" || ch === '`') {
      if (lang === 'python' && (code.startsWith('"""', i) || code.startsWith("'''", i))) { const q = code.slice(i, i + 3); const e = code.indexOf(q, i + 3); const stop = e === -1 ? code.length : e + 3; pushTok(code.slice(i, stop), i, '#7ee2a8'); i = stop; continue; }
      let k = i + 1; while (k < code.length) { if (code[k] === '\\') { k += 2; continue; } if (code[k] === ch) break; if (code[k] === '\n' && ch !== '`') break; k++; }
      const stop = Math.min(code.length, k + 1); pushTok(code.slice(i, stop), i, ch === "'" ? '#f5a97f' : '#7ee2a8'); i = stop; continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(code[i + 1] || ''))) { const m = /^(?:0x[0-9a-fA-F]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(code.slice(i)); if (m) { pushTok(m[0], i, '#ff9e64'); i += m[0].length; continue; } }
    if (/[A-Za-z_]/.test(ch)) {
      let k = i; while (k < code.length && /[A-Za-z0-9_]/.test(code[k])) k++;
      const word = code.slice(i, k); let look = k; while (look < code.length && /\s/.test(code[look])) look++;
      let color: string | undefined;
      if (kws.includes(word) || word === 'True' || word === 'False' || word === 'None' || word === 'true' || word === 'false' || word === 'null') color = '#c792ea';
      else if (TYPE_WORDS.has(word)) color = '#4ec9b0';
      else if (code[look] === '(') color = '#7cc4ff';
      pushTok(word, i, color); i = k; continue;
    }
    pushTok(ch, i, '#e6edf3'); i++;
  }
  lines.push(cur);
  return lines;
}

// ---------- execution ----------
type ExecResult = { stdout: string; stderr: string; compileStderr?: string; runStderr?: string; exitCode: number; timeMs: number; status: 'success' | 'error' | 'waiting'; route?: string };
type TermEntry = { id: number; kind: 'output' | 'input' | 'error' | 'system'; text: string };
const INPUT_NEEDED = 'This program needs input - add values in the stdin box, separated by spaces / new lines, then Run again.';
function ordinalSuffix(n: number): string {
  if (n % 100 >= 11 && n % 100 <= 13) return `${n}th`;
  if (n % 10 === 1) return `${n}st`;
  if (n % 10 === 2) return `${n}nd`;
  if (n % 10 === 3) return `${n}rd`;
  return `${n}th`;
}
function formatInputNeeded(kind: string, ordinal: number, variable: string | null, given: string[]): string {
  const varPart = variable ? ` for variable '${variable}'` : '';
  const givenPart = given.length ? ` (${given.join(', ')})` : '';
  return `Stopped at ${kind} #${ordinal}${varPart} - you gave ${given.length} value(s)${givenPart}, but the program asked for a ${ordinalSuffix(ordinal)} value, need 1 more. Add it in the stdin box, one per line.`;
}
class InputNeededError extends Error {
  kind: string; ordinal: number; variable: string | null; given: string[];
  constructor(kind: string, ordinal: number, variable: string | null, given: string[]) {
    super(formatInputNeeded(kind, ordinal, variable, given));
    this.name = 'InputNeededError';
    this.kind = kind; this.ordinal = ordinal; this.variable = variable; this.given = given;
  }
}
function targetName(node: any): string | null {
  if (!node || typeof node !== 'object') return null;
  if (node.kind === 'ident' || node.kind === 'pyident') return node.name ?? null;
  if (node.kind === 'unary') return targetName(node.operand);
  if (node.kind === 'index' || node.kind === 'pyindex') return targetName(node.obj);
  if (node.kind === 'member') return node.prop ?? targetName(node.obj);
  if (node.kind === 'pytuple') return node.elems?.length ? targetName(node.elems[0]) : null;
  return null;
}
const MAX_STEPS = 100000;

class ReturnSignal { constructor(public value: any) {} }
class BreakSignal {}
class ContinueSignal {}
function isTruthyC(v: any): boolean {
  if (v === null || v === undefined) return false;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (typeof v === 'string') return v.length !== 0;
  if (Array.isArray(v)) return v.length !== 0;
  return true;
}
function syntaxError(line: number, msg: string): Error {
  return new Error(`Syntax error on line ${line}: ${msg}`);
}
function formatNumberC(v: number): string {
  if (Number.isInteger(v)) return String(v);
  return String(v);
}

// ================= C-LIKE LEXER =================
type CToken = { value: string; line: number; kind: 'num' | 'str' | 'char' | 'ident' | 'op' };
function decodeEscapes(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && i + 1 < s.length) {
      const n = s[i + 1];
      if (n === 'n') out += '\n';
      else if (n === 't') out += '\t';
      else if (n === 'r') out += '\r';
      else if (n === '0') out += '\0';
      else if (n === 'a') out += '\x07';
      else if (n === 'b') out += '\b';
      else if (n === 'f') out += '\f';
      else if (n === 'v') out += '\v';
      else out += n;
      i++;
    } else out += s[i];
  }
  return out;
}
function tokenizeCLike(code: string): CToken[] {
  const toks: CToken[] = [];
  let i = 0; let line = 1;
  const push = (value: string, kind: CToken['kind'], l = line) => toks.push({ value, line: l, kind });
  while (i < code.length) {
    const ch = code[i];
    if (ch === '\n') { line++; i++; continue; }
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\f' || ch === '\v') { i++; continue; }
    if (ch === '/' && code[i + 1] === '/') { while (i < code.length && code[i] !== '\n') i++; continue; }
    if (ch === '/' && code[i + 1] === '*') {
      i += 2;
      while (i < code.length && !(code[i] === '*' && code[i + 1] === '/')) { if (code[i] === '\n') line++; i++; }
      i += 2; continue;
    }
    if (ch === '#' && (i === 0 || code[i - 1] === '\n')) { while (i < code.length && code[i] !== '\n') i++; continue; }
    if (ch === '"' || (ch === 'L' && code[i + 1] === '"')) {
      let startLine = line;
      if (ch === 'L') i++;
      i++; // opening quote
      let raw = '';
      while (i < code.length && code[i] !== '"') {
        if (code[i] === '\n') { line++; raw += '\n'; i++; continue; }
        if (code[i] === '\\' && i + 1 < code.length) { raw += code[i] + code[i + 1]; i += 2; continue; }
        raw += code[i]; i++;
      }
      if (i >= code.length) throw syntaxError(startLine, 'unterminated string');
      i++; // closing
      push(decodeEscapes(raw), 'str', startLine);
      continue;
    }
    if (ch === "'") {
      const startLine = line;
      i++;
      let raw = '';
      while (i < code.length && code[i] !== "'") {
        if (code[i] === '\\' && i + 1 < code.length) { raw += code[i] + code[i + 1]; i += 2; continue; }
        if (code[i] === '\n') throw syntaxError(startLine, 'unterminated character constant');
        raw += code[i]; i++;
      }
      if (i >= code.length) throw syntaxError(startLine, 'unterminated character constant');
      i++;
      push(decodeEscapes(raw), 'char', startLine);
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(code[i + 1] || ''))) {
      let j = i;
      if (code[j] === '0' && (code[j + 1] === 'x' || code[j + 1] === 'X')) {
        j += 2; while (j < code.length && /[0-9a-fA-F]/.test(code[j])) j++;
        const raw = code.slice(i, j); i = j;
        push(String(parseInt(raw, 16)), 'num');
        continue;
      }
      while (j < code.length && /[0-9]/.test(code[j])) j++;
      if (code[j] === '.' && /[0-9]/.test(code[j + 1] || '')) { j++; while (j < code.length && /[0-9]/.test(code[j])) j++; }
      if (code[j] === 'e' || code[j] === 'E') { let k = j + 1; if (code[k] === '+' || code[k] === '-') k++; if (/[0-9]/.test(code[k] || '')) { while (/[0-9]/.test(code[k] || '')) k++; j = k; } }
      let raw = code.slice(i, j);
      while (j < code.length && /[uUlLfF]/.test(code[j])) j++;
      i = j; push(raw, 'num'); continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i; while (j < code.length && /[A-Za-z0-9_]/.test(code[j])) j++;
      push(code.slice(i, j), 'ident'); i = j; continue;
    }
    const three = code.slice(i, i + 3);
    const two = code.slice(i, i + 2);
    if (['<<=', '>>=', '...'].includes(three)) { push(three, 'op'); i += 3; continue; }
    if (['++', '--', '+=', '-=', '*=', '/=', '%=', '==', '!=', '<=', '>=', '&&', '||', '<<', '>>', '->', '::', ':=', '&=', '|=', '^=', '##'].includes(two)) { push(two, 'op'); i += 2; continue; }
    if ('+-*/%<>=!&|^~?:;,.(){}[]'.includes(ch)) { push(ch, 'op'); i++; continue; }
    throw syntaxError(line, `unexpected character '${ch}'`);
  }
  toks.push({ value: '', line, kind: 'op' });
  return toks;
}

// ================= C-LIKE PARSER =================
type AnyNode = any;
const CTYPES = new Set(['int', 'float', 'double', 'char', 'void', 'long', 'short', 'unsigned', 'signed', 'bool', 'boolean', 'string', 'String', 'Scanner', 'byte', 'size_t', 'var', 'const', 'static', 'final', 'public', 'private', 'protected']);
class CLikeParser {
  toks: CToken[]; pos = 0; lang: Lang; disableShift = 0;
  constructor(code: string, lang: Lang) { this.toks = tokenizeCLike(code); this.lang = lang; }
  peek(k = 0) { return this.toks[Math.min(this.pos + k, this.toks.length - 1)]; }
  cur() { return this.toks[this.pos]; }
  next() { const t = this.toks[this.pos]; if (this.pos < this.toks.length - 1) this.pos++; return t; }
  atEOF() { return this.pos >= this.toks.length - 1; }
  check(v: string) { return this.cur().value === v; }
  match(v: string) { if (this.check(v)) { this.next(); return true; } return false; }
  expect(v: string, msg?: string) { if (!this.check(v)) throw syntaxError(this.cur().line, msg || `expected ${v}`); return this.next(); }
  expectIdent(msg = 'expected identifier') { const t = this.cur(); if (t.kind !== 'ident') throw syntaxError(t.line, msg); this.next(); return t.value; }

  parseProgram(): AnyNode {
    const functions = new Map<string, AnyNode>();
    const globals: AnyNode[] = [];
    while (!this.atEOF()) {
      if (this.check(';')) { this.next(); continue; }
      if (this.check('package')) {
        this.next(); if (!this.atEOF()) this.next();
        continue;
      }
      if (this.check('import')) {
        this.next();
        if (this.check('(')) { let d = 0; while (!this.atEOF()) { const v = this.next().value; if (v === '(') d++; else if (v === ')') { d--; if (d <= 0) break; } } }
        else { while (!this.atEOF() && !this.check('func') && !this.check('package') && !this.check('var') && !['func'].includes(this.cur().value)) { const v = this.cur().value; if (v === 'import' || v === 'package') break; this.next(); if (v === 'fmt' || v === 'Scanner') break; } }
        this.match(';');
        continue;
      }
      if (this.check('using')) { while (!this.atEOF() && !this.check(';')) this.next(); this.match(';'); continue; }
      if (this.check('class')) {
        this.next(); this.expectIdent('expected class name');
        // skip extends / implements until {
        while (!this.atEOF() && !this.check('{')) this.next();
        this.expect('{', 'expected {');
        while (!this.atEOF() && !this.check('}')) {
          if (this.check(';')) { this.next(); continue; }
          const member = this.tryParseFunctionOrField();
          if (member) { if (member.kind === 'function') functions.set(member.name, member); else if (member.kind === 'decl') globals.push(member); }
          else break;
        }
        this.expect('}', 'expected }');
        continue;
      }
      const item = this.tryParseFunctionOrField();
      if (item) { if (item.kind === 'function') functions.set(item.name, item); else globals.push(item); }
      else break;
    }
    return { functions, globals };
  }

  // Returns function node, decl node, or null
  tryParseFunctionOrField(): AnyNode | null {
    if (this.atEOF()) return null;
    if (this.check('func')) {
      this.next();
      if (this.check('(')) { let d = 0; while (!this.atEOF()) { const v = this.next().value; if (v === '(') d++; else if (v === ')') { d--; if (d === 0) break; } } }
      const nameTok = this.cur();
      const name = this.expectIdent('expected function name');
      const params = this.parseParamsGo();
      // optional return type(s)
      if (!this.check('{')) {
        if (this.check('(')) { let d = 0; while (!this.atEOF()) { const v = this.next().value; if (v === '(') d++; else if (v === ')') { d--; if (d === 0) break; } } }
        else if (this.cur().kind === 'ident' || this.check('*') || this.check('[')) { this.next(); while (this.check('[')) { this.next(); this.expect(']'); } }
      }
      const body = this.parseBlock();
      return { kind: 'function', name, params, body, line: nameTok.line };
    }
    // modifiers
    while (['public', 'private', 'protected', 'static', 'final', 'abstract', 'override', 'synchronized'].includes(this.cur().value)) this.next();
    // Go var at top / inside
    if (this.check('var')) {
      const decl = this.parseGoVar();
      this.match(';');
      return decl;
    }
    // Lookahead: is this a function? scan for '(' before ';' or '=' at depth 0
    let scan = this.pos; let depth = 0; let isFunc = false;
    while (scan < this.toks.length) {
      const v = this.toks[scan].value;
      if (v === '(') { if (depth === 0) { isFunc = true; break; } depth++; }
      else if (v === ')') depth--;
      else if (v === ';' || v === '=' || v === '{') break;
      scan++;
    }
    if (isFunc) {
      const fn = this.parseFunction();
      return fn;
    }
    // Otherwise declaration
    const decl = this.parseDecl();
    this.match(';');
    return decl;
  }

  parseParamsGo(): { name: string }[] {
    this.expect('(', 'expected (');
    const params: { name: string }[] = [];
    while (!this.atEOF() && !this.check(')')) {
      const name = this.expectIdent('expected parameter name');
      // type: ident / * / [] etc
      if (this.cur().kind === 'ident') this.next();
      while (this.check('[')) { this.next(); if (!this.check(']')) this.parseExpression(); this.expect(']'); }
      if (this.check('*')) this.next();
      params.push({ name });
      if (!this.match(',')) break;
    }
    this.expect(')', 'expected )');
    return params;
  }
  parseParamsC(): { name: string }[] {
    this.expect('(', 'expected (');
    const params: { name: string }[] = [];
    while (!this.atEOF() && !this.check(')')) {
      if (this.check('void') && this.peek(1).value === ')') { this.next(); break; }
      // type tokens
      while (CTYPES.has(this.cur().value) || this.check('*') || this.check('&')) this.next();
      // array suffix that belongs to the type, e.g. String[] args
      while (this.check('[')) { this.next(); this.expect(']', 'expected ]'); }
      // name (may be array)
      let name = '';
      if (this.cur().kind === 'ident') { name = this.next().value; }
      while (this.check('[')) { this.next(); if (!this.check(']')) this.parseExpression(); this.expect(']'); }
      if (name) params.push({ name });
      if (this.check('...')) this.next();
      if (!this.match(',')) break;
    }
    this.expect(')', 'expected )');
    return params;
  }

  parseFunction(): AnyNode {
    const startLine = this.cur().line;
    // return type
    if (CTYPES.has(this.cur().value) || this.cur().kind === 'ident') {
      // consume type (could be multiple words, * , [])
      this.next();
      while (CTYPES.has(this.cur().value) || this.check('*')) this.next();
      while (this.check('[')) { this.next(); this.expect(']'); }
    }
    const nameTok = this.cur();
    const name = this.expectIdent('expected function name');
    let params: { name: string }[] = [];
    if (this.lang === 'go') params = this.parseParamsGo();
    else params = this.parseParamsC();
    // Go trailing return type
    if (this.lang === 'go' && !this.check('{')) {
      if (this.check('(')) { let d = 0; while (!this.atEOF()) { const v = this.next().value; if (v === '(') d++; else if (v === ')') { d--; if (d === 0) break; } } }
      else if (this.cur().kind === 'ident' || this.check('*') || this.check('[')) { this.next(); while (this.check('[')) { this.next(); this.expect(']'); } }
    }
    if (this.check(';')) { this.next(); return { kind: 'function', name, params, body: { kind: 'block', stmts: [] }, line: nameTok.line, prototype: true }; }
    const body = this.parseBlock();
    return { kind: 'function', name, params, body, line: startLine };
  }

  parseGoVar(): AnyNode {
    const line = this.cur().line;
    this.expect('var');
    const declarators: AnyNode[] = [];
    const firstName = this.expectIdent('expected variable name');
    const names = [firstName];
    while (this.match(',')) names.push(this.expectIdent('expected variable name'));
    let typeName = 'int';
    if (this.cur().kind === 'ident' || CTYPES.has(this.cur().value)) { typeName = this.next().value; while (this.check('[')) { this.next(); this.expect(']'); } }
    let init: AnyNode | null = null;
    if (this.match('=')) init = this.parseExpression();
    for (const n of names) declarators.push({ name: n, type: typeName, init, line });
    return { kind: 'decl', declarators, line };
  }

  parseDecl(): AnyNode {
    const line = this.cur().line;
    let typeName = 'int';
    // type: sequence of type words / * / []
    const typeParts: string[] = [];
    while (CTYPES.has(this.cur().value) || this.check('*') || this.check('&')) { typeParts.push(this.next().value); }
    // custom type like MyClass
    if (typeParts.length === 0 && this.cur().kind === 'ident') { typeParts.push(this.next().value); }
    while (this.check('[')) { this.next(); this.expect(']'); typeParts.push('[]'); }
    typeName = typeParts.join(' ') || 'int';
    const declarators: AnyNode[] = [];
    while (true) {
      while (this.check('*') || this.check('&')) this.next();
      const nameTok = this.cur();
      const name = this.expectIdent('expected variable name');
      let arraySize: AnyNode | null = null;
      let isArray = typeName.includes('[]');
      while (this.check('[')) {
        this.next();
        if (!this.check(']')) arraySize = this.parseExpression();
        this.expect(']', 'expected ]');
        isArray = true;
      }
      let init: AnyNode | null = null;
      if (this.match('=')) {
        if (this.check('{')) {
          this.next();
          const elems: AnyNode[] = [];
          while (!this.atEOF() && !this.check('}')) { elems.push(this.parseExpression()); if (!this.match(',')) break; }
          this.expect('}', 'expected }');
          init = { kind: 'arraylit', elems, line };
        } else init = this.parseExpression();
      }
      declarators.push({ name, type: typeName, init, arraySize, isArray, line: nameTok.line });
      if (!this.match(',')) break;
    }
    return { kind: 'decl', declarators, line };
  }

  parseBlock(): AnyNode {
    const line = this.cur().line;
    this.expect('{', 'expected {');
    const stmts: AnyNode[] = [];
    while (!this.atEOF() && !this.check('}')) stmts.push(this.parseStatement());
    this.expect('}', 'expected }');
    return { kind: 'block', stmts, line };
  }

  parseStatement(): AnyNode {
    const tok = this.cur();
    if (this.check('{')) return this.parseBlock();
    if (this.check(';')) { this.next(); return { kind: 'empty', line: tok.line }; }
    if (this.check('if')) {
      if (this.lang === 'go' && this.peek(1).value !== '(') {
        this.next();
        const cond = this.parseExpression();
        const thenB = this.parseStatement();
        let elseB: AnyNode | null = null;
        if (this.match('else')) elseB = this.parseStatement();
        return { kind: 'if', cond, thenB, elseB, line: tok.line };
      }
      return this.parseIf();
    }
    if (this.check('for') && this.lang === 'go' && this.peek(1).value !== '(') {
      this.next();
      if (this.check('{')) { const body = this.parseStatement(); return { kind: 'while', cond: { kind: 'bool', value: true, line: tok.line }, body, line: tok.line }; }
      // Look ahead for a Go range clause:  x := range iter  /  i, v := range iter
      let scan = this.pos; let isRange = false; let scanDepth = 0;
      while (scan < this.toks.length) {
        const v = this.toks[scan].value;
        if (v === '(' || v === '[') scanDepth++;
        else if (v === ')' || v === ']') scanDepth--;
        else if (v === '{' && scanDepth === 0) break;
        else if (v === ';' && scanDepth === 0) break;
        else if (v === 'range' && scanDepth === 0) { isRange = true; break; }
        scan++;
      }
      if (isRange) {
        const targets: string[] = [];
        targets.push(this.expectIdent('expected loop variable'));
        while (this.match(',')) targets.push(this.expectIdent('expected loop variable'));
        this.expect(':=', 'expected :=');
        this.expect('range');
        const iter = this.parseExpression();
        const body = this.parseStatement();
        return { kind: 'gorange', targets, iter, body, line: tok.line };
      }
      // Header contains ';' ?  for init; cond; update { }
      let hasSemi = false; scan = this.pos; scanDepth = 0;
      while (scan < this.toks.length) {
        const v = this.toks[scan].value;
        if (v === '(' || v === '[') scanDepth++;
        else if (v === ')' || v === ']') scanDepth--;
        else if (v === '{' && scanDepth === 0) break;
        else if (v === ';' && scanDepth === 0) { hasSemi = true; break; }
        scan++;
      }
      if (hasSemi) {
        let init: AnyNode | null = null;
        if (!this.check(';')) {
          if (this.check('var')) init = this.parseGoVar();
          else if (this.cur().kind === 'ident' && this.peek(1).value === ':=') { const name = this.next().value; this.next(); const v = this.parseExpression(); init = { kind: 'decl', declarators: [{ name, type: 'int', init: v, line: tok.line }], line: tok.line }; }
          else init = { kind: 'expr', expr: this.parseExpression(), line: tok.line };
        }
        this.expect(';', 'expected ;');
        let cond: AnyNode | null = null;
        if (!this.check(';')) cond = this.parseExpression();
        this.expect(';', 'expected ;');
        let update: AnyNode | null = null;
        if (!this.check('{')) update = { kind: 'expr', expr: this.parseExpression(), line: tok.line };
        const body = this.parseStatement();
        return { kind: 'for', init, cond, update, body, line: tok.line };
      }
      // while-style: for cond { }
      const cond = this.parseExpression();
      const body = this.parseStatement();
      return { kind: 'while', cond, body, line: tok.line };
    }
    if (this.check('while')) {
      this.next(); this.expect('(', 'expected ('); const cond = this.parseExpression(); this.expect(')', 'expected )');
      const body = this.parseStatement(); return { kind: 'while', cond, body, line: tok.line };
    }
    if (this.check('do')) {
      this.next(); const body = this.parseStatement(); this.expect('while', 'expected while'); this.expect('(', 'expected ('); const cond = this.parseExpression(); this.expect(')', 'expected )'); this.match(';'); return { kind: 'dowhile', cond, body, line: tok.line };
    }
    if (this.check('for')) {
      this.next(); this.expect('(', 'expected (');
      let init: AnyNode | null = null;
      if (!this.check(';')) {
        if (this.check('var')) { init = this.parseGoVar(); }
        else if (CTYPES.has(this.cur().value) || (this.cur().kind === 'ident' && CTYPES.has(this.peek(1).value))) { init = this.parseDecl(); }
        else if (this.cur().kind === 'ident' && this.peek(1).value === ':=') {
          const name = this.next().value; this.next(); const v = this.parseExpression(); init = { kind: 'decl', declarators: [{ name, type: 'int', init: v, line: tok.line }], line: tok.line };
        }
        else init = { kind: 'expr', expr: this.parseExpression(), line: tok.line };
        // Go range for: for i, v := range x  or for x in ... handled via init being range?
        if (this.check(',')) { /* for i, v := range */ }
      }
      // Go: for cond { }  (no semicolons) — if we already consumed init as expr and next is ')', treat as while-style
      let cond: AnyNode | null = null; let update: AnyNode | null = null;
      if (this.check(';')) { this.next(); if (!this.check(';')) cond = this.parseExpression(); this.expect(';', 'expected ;'); if (!this.check(')')) update = { kind: 'expr', expr: this.parseExpression(), line: tok.line }; }
      else if (this.check(')')) { cond = init ? (init.kind === 'expr' ? init.expr : null) : null; init = null; }
      else if (this.check(':')) { /* not expected */ }
      this.expect(')', 'expected )');
      const body = this.parseStatement();
      return { kind: 'for', init, cond, update, body, line: tok.line };
    }
    if (this.check('return')) { this.next(); let expr: AnyNode | null = null; if (!this.check(';') && !this.check('}')) expr = this.parseExpression(); this.match(';'); return { kind: 'return', expr, line: tok.line }; }
    if (this.check('break')) { this.next(); this.match(';'); return { kind: 'break', line: tok.line }; }
    if (this.check('continue')) { this.next(); this.match(';'); return { kind: 'continue', line: tok.line }; }
    if (this.check('var')) { const d = this.parseGoVar(); this.match(';'); return d; }
    if (this.check('using')) { while (!this.atEOF() && !this.check(';')) this.next(); this.match(';'); return { kind: 'empty', line: tok.line }; }
    if (this.check('cout')) {
      this.next();
      const parts: AnyNode[] = [];
      while (this.match('<<')) {
        if (this.check('endl')) { this.next(); parts.push({ kind: 'endl', line: tok.line }); continue; }
        this.disableShift++;
        try { parts.push(this.parseExpression()); } finally { this.disableShift--; }
      }
      this.match(';');
      return { kind: 'cout', parts, line: tok.line };
    }
    if (this.check('cin')) {
      this.next();
      const targets: AnyNode[] = [];
      while (this.match('>>')) { targets.push(this.parseUnary()); }
      this.match(';');
      return { kind: 'cin', targets, line: tok.line };
    }
    if (this.check('System')) {
      this.next(); this.expect('.', 'expected .'); this.expectIdent(); this.expect('.', 'expected .');
      const method = this.expectIdent('expected print method');
      this.expect('(', 'expected (');
      const args: AnyNode[] = [];
      while (!this.check(')')) { args.push(this.parseExpression()); if (!this.match(',')) break; }
      this.expect(')', 'expected )'); this.match(';');
      return { kind: 'sysprint', method, args, line: tok.line };
    }
    if (this.check('fmt')) {
      this.next(); this.expect('.', 'expected .'); const method = this.expectIdent('expected fmt method');
      this.expect('(', 'expected (');
      const args: AnyNode[] = [];
      while (!this.check(')')) { args.push(this.parseExpression()); if (!this.match(',')) break; }
      this.expect(')', 'expected )'); this.match(';');
      if (method === 'Scan' || method === 'Scanln' || method === 'Scanf') return { kind: 'goscan', method, args, line: tok.line };
      return { kind: 'fmtprint', method, args, line: tok.line };
    }
    // Go short decl  x := 5
    if (this.cur().kind === 'ident' && this.peek(1).value === ':=') {
      const name = this.next().value; this.next(); const v = this.parseExpression(); this.match(';');
      return { kind: 'decl', declarators: [{ name, type: 'int', init: v, line: tok.line }], line: tok.line };
    }
    // Declaration?
    if (CTYPES.has(this.cur().value) || (this.cur().kind === 'ident' && this.peek(1).kind === 'ident')) {
      // But "x y" could be Go param-like? Inside function, ident ident is a decl (e.g. Scanner sc ... handled, or custom type)
      // Exclude expression like "a b" which is invalid anyway.
      // Also exclude "System ..." already handled, "fmt ..." handled.
      // For Java: "String s = ..." -> first token String is in CTYPES? String is in set, yes.
      const d = this.parseDecl(); this.match(';'); return d;
    }
    // Expression statement
    const expr = this.parseExpression();
    this.match(';');
    return { kind: 'expr', expr, line: tok.line };
  }

  parseIf(): AnyNode {
    const line = this.cur().line;
    this.expect('if'); this.expect('(', 'expected ('); const cond = this.parseExpression(); this.expect(')', 'expected )');
    const thenB = this.parseStatement();
    let elseB: AnyNode | null = null;
    if (this.match('else')) elseB = this.parseStatement();
    return { kind: 'if', cond, thenB, elseB, line };
  }

  parseExpression(): AnyNode { return this.parseAssign(); }
  parseAssign(): AnyNode {
    const left = this.parseConditional();
    const op = this.cur().value;
    if (['=', '+=', '-=', '*=', '/=', '%='].includes(op)) {
      const line = this.cur().line; this.next();
      const right = this.parseAssign();
      return { kind: 'assign', op, left, right, line };
    }
    return left;
  }
  parseConditional(): AnyNode {
    const cond = this.parseLogicalOr();
    if (this.check('?')) { const line = this.cur().line; this.next(); const a = this.parseExpression(); this.expect(':', 'expected :'); const b = this.parseConditional(); return { kind: 'ternary', cond, a, b, line }; }
    return cond;
  }
  parseLogicalOr(): AnyNode {
    let left = this.parseLogicalAnd();
    while (this.check('||')) { const line = this.cur().line; this.next(); const r = this.parseLogicalAnd(); left = { kind: 'bin', op: '||', left, right: r, line }; }
    return left;
  }
  parseLogicalAnd(): AnyNode {
    let left = this.parseEquality();
    while (this.check('&&')) { const line = this.cur().line; this.next(); const r = this.parseEquality(); left = { kind: 'bin', op: '&&', left, right: r, line }; }
    return left;
  }
  parseEquality(): AnyNode {
    let left = this.parseRelational();
    while (this.check('==') || this.check('!=')) { const op = this.next().value; const line = this.cur().line; const r = this.parseRelational(); left = { kind: 'bin', op, left, right: r, line }; }
    return left;
  }
  parseRelational(): AnyNode {
    let left = this.parseShift();
    while (['<', '>', '<=', '>='].includes(this.cur().value)) { const op = this.next().value; const line = this.cur().line; const r = this.parseShift(); left = { kind: 'bin', op, left, right: r, line }; }
    return left;
  }
  parseShift(): AnyNode {
    if (this.disableShift > 0) return this.parseAdditive();
    let left = this.parseAdditive();
    while (this.check('<<') || this.check('>>')) { const op = this.next().value; const line = this.cur().line; const r = this.parseAdditive(); left = { kind: 'bin', op, left, right: r, line }; }
    return left;
  }
  parseAdditive(): AnyNode {
    let left = this.parseMultiplicative();
    while (this.check('+') || this.check('-')) { const op = this.next().value; const line = this.cur().line; const r = this.parseMultiplicative(); left = { kind: 'bin', op, left, right: r, line }; }
    return left;
  }
  parseMultiplicative(): AnyNode {
    let left = this.parseUnary();
    while (this.check('*') || this.check('/') || this.check('%')) { const op = this.next().value; const line = this.cur().line; const r = this.parseUnary(); left = { kind: 'bin', op, left, right: r, line }; }
    return left;
  }
  parseUnary(): AnyNode {
    const t = this.cur();
    if (['!', '-', '+', '++', '--', '&', '*', '~'].includes(t.value)) {
      this.next();
      const operand = this.parseUnary();
      return { kind: 'unary', op: t.value, operand, line: t.line, prefix: true };
    }
    return this.parsePostfix();
  }
  parsePostfix(): AnyNode {
    let expr = this.parsePrimary();
    while (true) {
      if (this.check('[')) { const line = this.cur().line; this.next(); const idx = this.parseExpression(); this.expect(']', 'expected ]'); expr = { kind: 'index', obj: expr, idx, line }; continue; }
      if (this.check('(')) {
        const line = this.cur().line; this.next(); const args: AnyNode[] = [];
        while (!this.check(')')) { args.push(this.parseExpression()); if (!this.match(',')) break; }
        this.expect(')', 'expected )');
        expr = { kind: 'call', callee: expr, args, line }; continue;
      }
      if (this.check('.') || this.check('->')) {
        const line = this.cur().line; this.next(); const prop = this.expectIdent('expected property name');
        if (this.check('(')) {
          this.next(); const args: AnyNode[] = [];
          while (!this.check(')')) { args.push(this.parseExpression()); if (!this.match(',')) break; }
          this.expect(')', 'expected )');
          expr = { kind: 'membercall', obj: expr, method: prop, args, line }; continue;
        }
        expr = { kind: 'member', obj: expr, prop, line }; continue;
      }
      if (this.check('++') || this.check('--')) { const op = this.next().value; expr = { kind: 'unary', op, operand: expr, line: this.cur().line, prefix: false }; continue; }
      break;
    }
    return expr;
  }
  parsePrimary(): AnyNode {
    const t = this.cur();
    if (t.kind === 'num') { this.next(); return { kind: 'num', value: Number(t.value), line: t.line }; }
    if (t.kind === 'str') { this.next(); return { kind: 'str', value: t.value, line: t.line }; }
    if (t.kind === 'char') { this.next(); return { kind: 'char', value: t.value, line: t.line }; }
    if (t.value === 'true' || t.value === 'True') { this.next(); return { kind: 'bool', value: true, line: t.line }; }
    if (t.value === 'false' || t.value === 'False') { this.next(); return { kind: 'bool', value: false, line: t.line }; }
    if (t.value === 'null' || t.value === 'NULL' || t.value === 'nullptr') { this.next(); return { kind: 'null', line: t.line }; }
    if (t.value === 'new') {
      this.next();
      // new Scanner(...) or new int[...] etc
      let typeName = '';
      if (this.cur().kind === 'ident') typeName = this.next().value;
      while (this.check('[')) { this.next(); if (!this.check(']')) this.parseExpression(); this.expect(']', 'expected ]'); typeName += '[]'; }
      if (this.check('(')) { this.next(); const args: AnyNode[] = []; while (!this.check(')')) { args.push(this.parseExpression()); if (!this.match(',')) break; } this.expect(')', 'expected )'); return { kind: 'new', type: typeName, args, line: t.line }; }
      return { kind: 'new', type: typeName, args: [], line: t.line };
    }
    if (t.value === '(') {
      this.next(); const e = this.parseExpression(); this.expect(')', 'expected )'); return e;
    }
    if (t.kind === 'ident') {
      this.next();
      // C++ std::cout etc: :: handling
      if (t.value === 'std' && this.check('::')) { this.next(); const inner = this.expectIdent(); return { kind: 'ident', name: inner, line: t.line }; }
      return { kind: 'ident', name: t.value, line: t.line };
    }
    throw syntaxError(t.line, `expected expression but found '${t.value || 'end of code'}'`);
  }
}

// ================= C-LIKE INTERPRETER =================
class CLikeRuntime {
  stdout = '';
  stdinTokens: string[] = [];
  stdinLines: string[] = [];
  tokenPos = 0; linePos = 0;
  inputRequestCount = 0;
  pendingInputTarget: string | null = null;
  steps = 0;
  functions = new Map<string, AnyNode>();
  scopes: Map<string, any>[] = [];
  tick(line: number) { this.steps++; if (this.steps > MAX_STEPS) throw new Error('Stopped - possible infinite loop'); void line; }
  pushScope() { this.scopes.push(new Map()); }
  popScope() { this.scopes.pop(); }
  define(name: string, val: any) { this.scopes[this.scopes.length - 1].set(name, val); }
  lookup(name: string): any {
    for (let i = this.scopes.length - 1; i >= 0; i--) if (this.scopes[i].has(name)) return this.scopes[i].get(name);
    return undefined;
  }
  assign(name: string, val: any) {
    for (let i = this.scopes.length - 1; i >= 0; i--) if (this.scopes[i].has(name)) { this.scopes[i].set(name, val); return; }
    this.define(name, val);
  }
  has(name: string) { return this.scopes.some(s => s.has(name)); }
  nextToken(kind: string = 'input', variable: string | null = null): string {
    this.inputRequestCount += 1;
    const ordinal = this.inputRequestCount;
    if (this.tokenPos >= this.stdinTokens.length) throw new InputNeededError(kind, ordinal, variable ?? this.pendingInputTarget, this.stdinTokens.slice(0, this.tokenPos));
    return this.stdinTokens[this.tokenPos++];
  }
  nextLine(kind: string = 'input', variable: string | null = null): string {
    this.inputRequestCount += 1;
    const ordinal = this.inputRequestCount;
    if (this.linePos >= this.stdinLines.length) throw new InputNeededError(kind, ordinal, variable ?? this.pendingInputTarget, this.stdinLines.slice(0, this.linePos));
    return this.stdinLines[this.linePos++];
  }
  defaultForType(typeName: string): any {
    const t = (typeName || '').toLowerCase();
    if (t.includes('string') || t.includes('char')) return '';
    if (t.includes('bool')) return false;
    return 0;
  }
  run(program: AnyNode, stdin: string | string[]): string {
    this.functions = program.functions;
    if (Array.isArray(stdin)) {
      this.stdinLines = [...stdin];
      this.stdinTokens = stdin.flatMap(l => l.split(/\s+/).filter(s => s.length > 0));
    } else {
      this.stdinTokens = stdin.split(/\s+/).filter(s => s.length > 0);
      this.stdinLines = stdin === '' ? [] : stdin.split(/\r?\n/);
    }
    // If stdin has content but no trailing newline handling: lines already split; keep as is, strip \r handled.
    this.pushScope();
    for (const g of program.globals) this.execStmt(g);
    const main = this.functions.get('main');
    if (!main) throw syntaxError(1, 'could not find main function');
    this.callFunction('main', []);
    return this.stdout;
  }
  callFunction(name: string, args: any[]): any {
    const fn = this.functions.get(name);
    if (!fn) throw new Error(`Unknown function: ${name}`);
    this.pushScope();
    try {
      fn.params.forEach((p: any, i: number) => this.define(p.name, args[i] !== undefined ? args[i] : 0));
      try { this.execStmt(fn.body); }
      catch (e) { if (e instanceof ReturnSignal) return e.value; throw e; }
      return 0;
    } finally { this.popScope(); }
  }
  execBlock(block: AnyNode) {
    this.pushScope();
    try { for (const s of block.stmts) this.execStmt(s); } finally { this.popScope(); }
  }
  execStmt(node: AnyNode): void {
    this.tick(node?.line || 1);
    switch (node.kind) {
      case 'block': this.execBlock(node); return;
      case 'empty': return;
      case 'decl': {
        for (const d of node.declarators) {
          let val: any;
          if (d.init) {
            const prevPendingDecl = this.pendingInputTarget;
            this.pendingInputTarget = d.name ?? prevPendingDecl;
            try { val = this.eval(d.init); } finally { this.pendingInputTarget = prevPendingDecl; }
          }
          else if (d.isArray) {
            const size = d.arraySize ? Math.trunc(Number(this.eval(d.arraySize))) : 0;
            val = Array.from({ length: Math.max(0, size) }, () => this.defaultForType(d.type));
          } else val = this.defaultForType(d.type);
          // Scanner / new handling: init already evaluated; if type is Scanner keep marker
          if (d.type && String(d.type).includes('Scanner') && val === undefined) val = { __scanner: true };
          if (d.type && String(d.type).includes('Scanner') && typeof val === 'object' && val !== null && !Array.isArray(val) && val.__scanner === undefined && d.init && d.init.kind === 'new') val = { __scanner: true };
          this.define(d.name, val);
        }
        return;
      }
      case 'expr': this.eval(node.expr); return;
      case 'if': {
        if (isTruthyC(this.eval(node.cond))) this.execStmt(node.thenB);
        else if (node.elseB) this.execStmt(node.elseB);
        return;
      }
      case 'while': {
        while (isTruthyC(this.eval(node.cond))) {
          try { this.execStmt(node.body); } catch (e) { if (e instanceof BreakSignal) break; if (e instanceof ContinueSignal) continue; throw e; }
        }
        return;
      }
      case 'dowhile': {
        do {
          try { this.execStmt(node.body); } catch (e) { if (e instanceof BreakSignal) break; if (e instanceof ContinueSignal) { /* fall to cond */ } else throw e; }
        } while (isTruthyC(this.eval(node.cond)));
        return;
      }
      case 'for': {
        this.pushScope();
        try {
          if (node.init) this.execStmt(node.init);
          while (node.cond === null || node.cond === undefined || isTruthyC(this.eval(node.cond))) {
            try { this.execStmt(node.body); } catch (e) { if (e instanceof BreakSignal) break; if (e instanceof ContinueSignal) { /* go to update */ } else throw e; }
            if (node.update) this.execStmt(node.update);
          }
        } finally { this.popScope(); }
        return;
      }
      case 'gorange': {
        const iterVal = this.eval(node.iter);
        let pairs: [any, any][] = [];
        if (typeof iterVal === 'number') { for (let i = 0; i < Math.trunc(iterVal); i++) pairs.push([i, i]); }
        else if (typeof iterVal === 'string') { for (let i = 0; i < iterVal.length; i++) pairs.push([i, iterVal.charAt(i)]); }
        else if (Array.isArray(iterVal)) { iterVal.forEach((v: any, i: number) => pairs.push([i, v])); }
        else if (iterVal && iterVal.__range) { for (let i = iterVal.start; i < iterVal.stop; i += iterVal.step) pairs.push([i, i]); }
        this.pushScope();
        try {
          for (const [idx, val] of pairs) {
            if (node.targets.length === 1) { if (node.targets[0] !== '_') this.assign(node.targets[0], idx); }
            else if (node.targets.length >= 2) { if (node.targets[0] !== '_') this.assign(node.targets[0], idx); if (node.targets[1] !== '_') this.assign(node.targets[1], val); }
            try { this.execStmt(node.body); } catch (e) { if (e instanceof BreakSignal) break; if (e instanceof ContinueSignal) continue; throw e; }
          }
        } finally { this.popScope(); }
        return;
      }
      case 'return': throw new ReturnSignal(node.expr ? this.eval(node.expr) : 0);
      case 'break': throw new BreakSignal();
      case 'continue': throw new ContinueSignal();
      case 'cout': {
        for (const p of node.parts) {
          if (p.kind === 'endl') { this.stdout += '\n'; continue; }
          const v = this.eval(p);
          this.stdout += this.coutString(v);
        }
        return;
      }
      case 'cin': {
        for (const target of node.targets) {
          const tok = this.nextToken('cin', targetName(target) ?? this.pendingInputTarget);
          const cur = this.eval(target);
          let parsed: any = tok;
          if (typeof cur === 'number') { const n = Number(tok); parsed = Number.isNaN(n) ? 0 : n; if (Number.isInteger(cur) && Number.isInteger(n)) parsed = Math.trunc(n); }
          else if (typeof cur === 'string') {
            // char vs string: if target was declared char (single char) we cannot know; keep whole token for string, first char if cur length<=1 and token length>1? Keep token for string vars, but char vars in C++ are single char - if cur is '' we cannot distinguish. Use token as-is; % for char via cin>>char takes one char, but token "hello" -> 'h' would be wrong for string. Heuristic: if variable name was char? Not tracked. Keep token.
            parsed = tok;
          }
          this.assignTo(target, parsed);
        }
        return;
      }
      case 'sysprint': {
        const vals = node.args.map((a: any) => this.eval(a));
        if (node.method === 'println') this.stdout += vals.map((v: any) => this.javaString(v)).join('') + '\n';
        else if (node.method === 'printf') {
          const fmt = vals.length ? String(vals[0]) : '';
          this.stdout += this.printfFormat(fmt, vals.slice(1));
        } else this.stdout += vals.map((v: any) => this.javaString(v)).join('');
        return;
      }
      case 'fmtprint': {
        const vals = node.args.map((a: any) => this.eval(a));
        if (node.method === 'Println') this.stdout += vals.map((v: any) => this.javaString(v)).join(' ') + '\n';
        else if (node.method === 'Printf') { const fmt = vals.length ? String(vals[0]) : ''; this.stdout += this.printfFormat(fmt, vals.slice(1)); }
        else if (node.method === 'Print') this.stdout += vals.map((v: any) => this.javaString(v)).join('');
        else this.stdout += vals.map((v: any) => this.javaString(v)).join('');
        return;
      }
      case 'goscan': {
        for (const arg of node.args) {
          const target = (arg.kind === 'unary' && arg.op === '&') ? arg.operand : arg;
          const tok = this.nextToken('fmt.Scan', targetName(target) ?? this.pendingInputTarget);
          const cur = this.eval(target);
          let parsed: any = tok;
          if (typeof cur === 'number') { const n = Number(tok); parsed = Number.isNaN(n) ? 0 : n; }
          this.assignTo(target, parsed);
        }
        return;
      }
      default: throw syntaxError(node.line || 1, `unsupported statement`);
    }
  }
  coutString(v: any): string {
    if (v === null || v === undefined) return '';
    if (typeof v === 'boolean') return v ? '1' : '0';
    if (typeof v === 'number') return formatNumberC(v);
    if (Array.isArray(v)) return v.join('');
    return String(v);
  }
  javaString(v: any): string {
    if (v === null || v === undefined) return 'null';
    if (typeof v === 'boolean') return v ? 'true' : 'false';
    if (typeof v === 'number') return formatNumberC(v);
    if (Array.isArray(v)) return v.join('');
    return String(v);
  }
  printfFormat(fmt: string, args: any[]): string {
    let out = ''; let ai = 0; let i = 0;
    while (i < fmt.length) {
      if (fmt[i] !== '%') { out += fmt[i]; i++; continue; }
      if (fmt[i + 1] === '%') { out += '%'; i += 2; continue; }
      i++;
      // flags
      let flags = '';
      while (i < fmt.length && '-+ #0'.includes(fmt[i])) { flags += fmt[i]; i++; }
      let width = '';
      while (i < fmt.length && /[0-9]/.test(fmt[i])) { width += fmt[i]; i++; }
      let precision: number | null = null;
      if (fmt[i] === '.') { i++; let p = ''; while (i < fmt.length && /[0-9]/.test(fmt[i])) { p += fmt[i]; i++; } precision = p === '' ? 0 : parseInt(p, 10); }
      // length modifiers
      while (i < fmt.length && 'hlL'.includes(fmt[i])) i++;
      const spec = fmt[i]; i++;
      const arg = args[ai++];
      let piece = '';
      if (spec === 'd' || spec === 'i' || spec === 'u') piece = String(Math.trunc(Number(this.toNum(arg))));
      else if (spec === 'f' || spec === 'F') { const n = Number(this.toNum(arg)); piece = (precision !== null ? n.toFixed(precision) : n.toFixed(6)); }
      else if (spec === 'e' || spec === 'E') { const n = Number(this.toNum(arg)); piece = (precision !== null ? n.toExponential(precision) : n.toExponential(6)); if (spec === 'E') piece = piece.toUpperCase(); }
      else if (spec === 'g' || spec === 'G') { const n = Number(this.toNum(arg)); piece = String(precision !== null ? Number(n.toPrecision(precision)) : n); }
      else if (spec === 'x' || spec === 'X') { piece = Math.trunc(Number(this.toNum(arg))).toString(16); if (spec === 'X') piece = piece.toUpperCase(); }
      else if (spec === 'o') piece = Math.trunc(Number(this.toNum(arg))).toString(8);
      else if (spec === 'c') { if (typeof arg === 'number') piece = String.fromCharCode(Math.trunc(arg)); else if (typeof arg === 'string') piece = arg.charAt(0); else piece = String(arg).charAt(0); }
      else if (spec === 's') { piece = arg === null || arg === undefined ? '(null)' : String(arg); if (precision !== null) piece = piece.slice(0, precision); }
      else piece = '%' + (spec || '');
      if (width) {
        const w = parseInt(width, 10);
        if (piece.length < w) {
          const pad = ' '.repeat(w - piece.length);
          piece = flags.includes('-') ? piece + pad : pad + piece;
        }
      }
      out += piece;
    }
    return out;
  }
  toNum(v: any): number {
    if (typeof v === 'number') return v;
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (typeof v === 'string') { if (v.length === 1) return v.charCodeAt(0); const n = Number(v); return Number.isNaN(n) ? 0 : n; }
    return Number(v) || 0;
  }
  assignTo(target: AnyNode, val: any) {
    if (target.kind === 'ident') { this.assign(target.name, val); return; }
    if (target.kind === 'index') {
      const arr = this.eval(target.obj);
      const idx = Math.trunc(Number(this.eval(target.idx)));
      if (Array.isArray(arr)) arr[idx] = val;
      return;
    }
    if (target.kind === 'member') { /* ignore */ return; }
    // fallback: evaluate and assign if ident-like
    throw new Error('Invalid assignment target');
  }
  eval(node: AnyNode): any {
    this.tick(node?.line || 1);
    switch (node.kind) {
      case 'num': return node.value;
      case 'str': return node.value;
      case 'char': return node.value;
      case 'bool': return node.value;
      case 'null': return null;
      case 'arraylit': return node.elems.map((e: any) => this.eval(e));
      case 'ident': {
        if (node.name === 'endl') return '\n';
        if (node.name === 'System') return { __system: true };
        const v = this.lookup(node.name);
        if (v === undefined) throw syntaxError(node.line, `undefined variable '${node.name}'`);
        return v;
      }
      case 'index': {
        const arr = this.eval(node.obj);
        const idx = this.eval(node.idx);
        if (typeof arr === 'string') return arr.charAt(Math.trunc(Number(idx))) || '';
        if (Array.isArray(arr)) return arr[Math.trunc(Number(idx))];
        throw syntaxError(node.line, 'cannot index this value');
      }
      case 'member': {
        const obj = this.eval(node.obj);
        if (typeof obj === 'string' && node.prop === 'length') return obj.length;
        if (Array.isArray(obj) && node.prop === 'length') return obj.length;
        if (obj && typeof obj === 'object' && node.prop in obj) return obj[node.prop];
        if (typeof obj === 'string' && node.prop === 'length') return obj.length;
        return undefined;
      }
      case 'membercall': {
        const objNode = node.obj;
        // Scanner methods
        if (objNode.kind === 'ident') {
          const objVal = this.lookup(objNode.name);
          if (objVal && objVal.__scanner) {
            if (node.method === 'nextInt') { const t = this.nextToken('Scanner', this.pendingInputTarget); const n = parseInt(t, 10); return Number.isNaN(n) ? 0 : n; }
            if (node.method === 'nextDouble' || node.method === 'nextFloat') { const t = this.nextToken('Scanner', this.pendingInputTarget); const n = parseFloat(t); return Number.isNaN(n) ? 0 : n; }
            if (node.method === 'nextLong') { const t = this.nextToken('Scanner', this.pendingInputTarget); const n = parseInt(t, 10); return Number.isNaN(n) ? 0 : n; }
            if (node.method === 'nextBoolean') { const t = this.nextToken('Scanner', this.pendingInputTarget); return t === 'true'; }
            if (node.method === 'next') return this.nextToken('Scanner', this.pendingInputTarget);
            if (node.method === 'nextLine') return this.nextLine('Scanner', this.pendingInputTarget);
          }
          if (typeof objVal === 'string') {
            if (node.method === 'length') return objVal.length;
            if (node.method === 'charAt') return objVal.charAt(Math.trunc(Number(this.eval(node.args[0]))));
            if (node.method === 'toUpperCase') return objVal.toUpperCase();
            if (node.method === 'toLowerCase') return objVal.toLowerCase();
            if (node.method === 'substring') return objVal.substring(Math.trunc(Number(this.eval(node.args[0]))), node.args[1] ? Math.trunc(Number(this.eval(node.args[1]))) : undefined);
          }
          if (Array.isArray(objVal)) {
            if (node.method === 'length') return objVal.length;
          }
        }
        const obj = this.eval(node.obj);
        if (typeof obj === 'string') {
          if (node.method === 'length') return obj.length;
          if (node.method === 'charAt') return obj.charAt(Math.trunc(Number(this.eval(node.args[0]))));
        }
        if (Array.isArray(obj) && node.method === 'length') return obj.length;
        throw syntaxError(node.line, `unknown method '${node.method}'`);
      }
      case 'unary': {
        if (node.op === '++' || node.op === '--') {
          const cur = this.eval(node.operand);
          const delta = node.op === '++' ? 1 : -1;
          const nv = (typeof cur === 'number' ? cur : this.toNum(cur)) + delta;
          this.assignTo(node.operand, nv);
          return node.prefix ? nv : cur;
        }
        if (node.op === '&') return node.operand; // address: return target node marker via operand (handled by callers that check)
        if (node.op === '*') return this.eval(node.operand);
        const v = this.eval(node.operand);
        if (node.op === '!') return !isTruthyC(v);
        if (node.op === '-') return -this.toNum(v);
        if (node.op === '+') return this.toNum(v);
        if (node.op === '~') return ~Math.trunc(this.toNum(v));
        return v;
      }
      case 'bin': {
        if (node.op === '&&') { const l = this.eval(node.left); if (!isTruthyC(l)) return false; return isTruthyC(this.eval(node.right)); }
        if (node.op === '||') { const l = this.eval(node.left); if (isTruthyC(l)) return true; return isTruthyC(this.eval(node.right)); }
        const l = this.eval(node.left); const r = this.eval(node.right);
        switch (node.op) {
          case '+': if (typeof l === 'string' || typeof r === 'string') return this.javaString(l) + this.javaString(r); return this.toNum(l) + this.toNum(r);
          case '-': return this.toNum(l) - this.toNum(r);
          case '*': return this.toNum(l) * this.toNum(r);
          case '/': { const d = this.toNum(r); if (d === 0) throw new Error('Division by zero'); const a = this.toNum(l); if (Number.isInteger(a) && Number.isInteger(d)) return Math.trunc(a / d); return a / d; }
          case '%': { const d = this.toNum(r); if (d === 0) throw new Error('Division by zero'); return this.toNum(l) % d; }
          case '==': return this.looseEq(l, r);
          case '!=': return !this.looseEq(l, r);
          case '<': return this.compare(l, r) < 0;
          case '>': return this.compare(l, r) > 0;
          case '<=': return this.compare(l, r) <= 0;
          case '>=': return this.compare(l, r) >= 0;
          case '<<': return Math.trunc(this.toNum(l)) << Math.trunc(this.toNum(r));
          case '>>': return Math.trunc(this.toNum(l)) >> Math.trunc(this.toNum(r));
          default: throw syntaxError(node.line, `unsupported operator ${node.op}`);
        }
      }
      case 'ternary': return isTruthyC(this.eval(node.cond)) ? this.eval(node.a) : this.eval(node.b);
      case 'assign': {
        const prevPendingAssign = this.pendingInputTarget;
        this.pendingInputTarget = targetName(node.left) ?? prevPendingAssign;
        let r: any;
        try { r = this.eval(node.right); } finally { this.pendingInputTarget = prevPendingAssign; }
        if (node.op === '=') { this.assignTo(node.left, r); return r; }
        const cur = this.eval(node.left);
        let nv: any = r;
        if (node.op === '+=') nv = (typeof cur === 'string' || typeof r === 'string') ? this.javaString(cur) + this.javaString(r) : this.toNum(cur) + this.toNum(r);
        else if (node.op === '-=') nv = this.toNum(cur) - this.toNum(r);
        else if (node.op === '*=') nv = this.toNum(cur) * this.toNum(r);
        else if (node.op === '/=') nv = this.toNum(cur) / this.toNum(r);
        else if (node.op === '%=') nv = this.toNum(cur) % this.toNum(r);
        this.assignTo(node.left, nv);
        return nv;
      }
      case 'call': {
        const callee = node.callee;
        // printf / scanf / puts etc as ident calls
        if (callee.kind === 'ident') {
          const name = callee.name;
          if (name === 'printf') { const args = node.args.map((a: any) => this.eval(a)); const fmt = args.length ? String(args[0]) : ''; this.stdout += this.printfFormat(fmt, args.slice(1)); return 0; }
          if (name === 'scanf') {
            if (!node.args.length) throw syntaxError(node.line, 'scanf needs a format string');
            const fmt = String(this.eval(node.args[0]));
            const specs: string[] = [];
            for (let i = 0; i < fmt.length; i++) if (fmt[i] === '%' && fmt[i + 1] !== '%') { let j = i + 1; while (j < fmt.length && '0123456789.hlL'.includes(fmt[j])) j++; specs.push(fmt[j] || ''); i = j; }
            specs.forEach((spec, idx) => {
              const argNode = node.args[idx + 1];
              if (!argNode) return;
              const target = (argNode.kind === 'unary' && argNode.op === '&') ? argNode.operand : argNode;
              const tok = this.nextToken('scanf', targetName(target) ?? this.pendingInputTarget);
              let parsed: any = tok;
              if (spec === 'd' || spec === 'i' || spec === 'u' || spec === 'x' || spec === 'o') { const n = spec === 'x' ? parseInt(tok, 16) : parseInt(tok, 10); parsed = Number.isNaN(n) ? 0 : n; }
              else if (spec === 'f' || spec === 'e' || spec === 'g') { const n = parseFloat(tok); parsed = Number.isNaN(n) ? 0 : n; }
              else if (spec === 'c') parsed = tok.charAt(0);
              else if (spec === 's') parsed = tok;
              this.assignTo(target, parsed);
            });
            return specs.length;
          }
          if (name === 'puts') { const args = node.args.map((a: any) => this.eval(a)); this.stdout += (args.length ? this.javaString(args[0]) : '') + '\n'; return 0; }
          if (name === 'putchar') { const a = this.eval(node.args[0]); this.stdout += typeof a === 'number' ? String.fromCharCode(Math.trunc(a)) : String(a).charAt(0); return 0; }
          if (name === 'getchar') { const t = this.nextToken(); return t ? t.charCodeAt(0) : -1; }
          if (name === 'strlen') { const a = this.eval(node.args[0]); return String(a).length; }
          if (name === 'abs' || name === 'fabs') return Math.abs(this.toNum(this.eval(node.args[0])));
          if (name === 'sqrt') return Math.sqrt(this.toNum(this.eval(node.args[0])));
          if (name === 'pow') return Math.pow(this.toNum(this.eval(node.args[0])), this.toNum(this.eval(node.args[1])));
          if (name === 'atoi') return parseInt(String(this.eval(node.args[0])), 10) || 0;
          if (name === 'atof') return parseFloat(String(this.eval(node.args[0]))) || 0;
          if (name === 'toupper') { const a = this.eval(node.args[0]); return typeof a === 'number' ? String.fromCharCode(Math.trunc(a)).toUpperCase().charCodeAt(0) : String(a).toUpperCase(); }
          if (name === 'tolower') { const a = this.eval(node.args[0]); return typeof a === 'number' ? String.fromCharCode(Math.trunc(a)).toLowerCase().charCodeAt(0) : String(a).toLowerCase(); }
          if (name === 'isdigit') { const a = this.eval(node.args[0]); const c = typeof a === 'number' ? String.fromCharCode(Math.trunc(a)) : String(a).charAt(0); return /[0-9]/.test(c) ? 1 : 0; }
          // user function
          if (this.functions.has(name)) { const args = node.args.map((a: any) => this.eval(a)); return this.callFunction(name, args); }
          throw syntaxError(node.line, `unknown function '${name}'`);
        }
        if (callee.kind === 'membercall') {
          // e.g. sc.nextInt() as expression, or fmt.Scan etc.
          const fake: AnyNode = callee;
          return this.eval(fake);
        }
        if (callee.kind === 'member') {
          // System.out.print etc already handled as statement; as expression treat similarly
          return 0;
        }
        throw syntaxError(node.line, 'invalid function call');
      }
      case 'new': {
        if (node.type && node.type.includes('Scanner')) return { __scanner: true };
        return {};
      }
      default: throw syntaxError(node.line || 1, 'unsupported expression');
    }
  }
  looseEq(l: any, r: any): boolean {
    if (typeof l === 'number' && typeof r === 'string' && r.length === 1) return l === r.charCodeAt(0);
    if (typeof r === 'number' && typeof l === 'string' && l.length === 1) return r === l.charCodeAt(0);
    if (typeof l === 'number' && typeof r === 'string') { const n = Number(r); return !Number.isNaN(n) && l === n; }
    if (typeof r === 'number' && typeof l === 'string') { const n = Number(l); return !Number.isNaN(n) && r === n; }
    return l === r;
  }
  compare(l: any, r: any): number {
    if (typeof l === 'string' && typeof r === 'string') return l < r ? -1 : l > r ? 1 : 0;
    if (typeof l === 'string' && l.length === 1 && typeof r === 'number') return l.charCodeAt(0) - r;
    if (typeof r === 'string' && r.length === 1 && typeof l === 'number') return l - r.charCodeAt(0);
    const a = this.toNum(l); const b = this.toNum(r);
    return a < b ? -1 : a > b ? 1 : 0;
  }
}

function runCLike(lang: Lang, code: string, stdin: string | string[]): ExecResult {
  const start = performance.now();
  let rt: CLikeRuntime | null = null;
  try {
    const parser = new CLikeParser(code, lang);
    const program = parser.parseProgram();
    rt = new CLikeRuntime();
    const stdout = rt.run(program, stdin);
    return { stdout, stderr: '', exitCode: 0, timeMs: Math.round(performance.now() - start), status: 'success' };
  } catch (e: any) {
    const msg = String(e?.message || e);
    const partial = rt ? rt.stdout : '';
    if (e instanceof InputNeededError) {
      return { stdout: partial, stderr: '', exitCode: 0, timeMs: Math.round(performance.now() - start), status: 'waiting' };
    }
    return { stdout: partial, stderr: msg, exitCode: 1, timeMs: Math.round(performance.now() - start), status: 'error' };
  }
}

// ================= PYTHON =================
type PyToken = { value: string; line: number; kind: 'num' | 'str' | 'fstr' | 'ident' | 'op'; parts?: any[] };
function tokenizePythonExpr(s: string, lineNo: number): PyToken[] {
  const toks: PyToken[] = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') { i++; continue; }
    if (ch === '#') break;
    // f-string
    if ((ch === 'f' || ch === 'F') && (s[i + 1] === '"' || s[i + 1] === "'")) {
      const quote = s[i + 1];
      const triple = s.slice(i + 1, i + 4) === quote.repeat(3);
      const qlen = triple ? 3 : 1;
      let j = i + 1 + qlen;
      const parts: any[] = []; let buf = '';
      const pushBuf = () => { if (buf) { parts.push({ type: 'text', value: buf }); buf = ''; } };
      while (j < s.length) {
        if (triple && s.slice(j, j + 3) === quote.repeat(3)) { j += 3; break; }
        if (!triple && s[j] === quote) { j++; break; }
        if (s[j] === '\\' && j + 1 < s.length) { buf += s[j] + s[j + 1]; j += 2; continue; }
        if (s[j] === '{') {
          if (s[j + 1] === '{') { buf += '{'; j += 2; continue; }
          pushBuf();
          let depth = 1; let k = j + 1;
          while (k < s.length && depth > 0) { if (s[k] === '{') depth++; else if (s[k] === '}') depth--; k++; }
          const inner = s.slice(j + 1, k - 1);
          const fmtSplit = inner.split(':');
          parts.push({ type: 'expr', expr: fmtSplit[0], fmt: fmtSplit.slice(1).join(':') || null });
          j = k; continue;
        }
        if (s[j] === '}' && s[j + 1] === '}') { buf += '}'; j += 2; continue; }
        buf += s[j]; j++;
      }
      pushBuf();
      toks.push({ value: 'fstr', line: lineNo, kind: 'fstr', parts });
      i = j; continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      const triple = s.slice(i, i + 3) === quote.repeat(3);
      const qlen = triple ? 3 : 1;
      let j = i + qlen; let raw = '';
      while (j < s.length) {
        if (triple && s.slice(j, j + 3) === quote.repeat(3)) { j += 3; break; }
        if (!triple && s[j] === quote) { j++; break; }
        if (s[j] === '\\' && j + 1 < s.length) { raw += s[j] + s[j + 1]; j += 2; continue; }
        raw += s[j]; j++;
      }
      toks.push({ value: decodeEscapes(raw), line: lineNo, kind: 'str' });
      i = j; continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(s[i + 1] || ''))) {
      let j = i;
      while (j < s.length && /[0-9]/.test(s[j])) j++;
      if (s[j] === '.' && /[0-9]/.test(s[j + 1] || '')) { j++; while (j < s.length && /[0-9]/.test(s[j])) j++; }
      if (s[j] === 'e' || s[j] === 'E') { let k = j + 1; if (s[k] === '+' || s[k] === '-') k++; if (/[0-9]/.test(s[k] || '')) { while (/[0-9]/.test(s[k] || '')) k++; j = k; } }
      toks.push({ value: s.slice(i, j), line: lineNo, kind: 'num' });
      i = j; continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i; while (j < s.length && /[A-Za-z0-9_]/.test(s[j])) j++;
      toks.push({ value: s.slice(i, j), line: lineNo, kind: 'ident' });
      i = j; continue;
    }
    const three = s.slice(i, i + 3);
    const two = s.slice(i, i + 2);
    if (['**=', '//='].includes(three)) { toks.push({ value: three, line: lineNo, kind: 'op' }); i += 3; continue; }
    if (['**', '//', '==', '!=', '<=', '>=', '+=', '-=', '*=', '/=', '%=', '->'].includes(two)) { toks.push({ value: two, line: lineNo, kind: 'op' }); i += 2; continue; }
    if ('+-*/%<>=!&|^~?:;,.()[]{}'.includes(ch)) { toks.push({ value: ch, line: lineNo, kind: 'op' }); i++; continue; }
    throw syntaxError(lineNo, `unexpected character '${ch}'`);
  }
  toks.push({ value: '', line: lineNo, kind: 'op' });
  return toks;
}
class PyExprParser {
  toks: PyToken[]; pos = 0;
  constructor(s: string, line: number) { this.toks = tokenizePythonExpr(s, line); }
  cur() { return this.toks[this.pos]; }
  next() { const t = this.toks[this.pos]; if (this.pos < this.toks.length - 1) this.pos++; return t; }
  check(v: string) { return this.cur().value === v; }
  match(v: string) { if (this.check(v)) { this.next(); return true; } return false; }
  expect(v: string) { if (!this.check(v)) throw syntaxError(this.cur().line, `expected ${v}`); return this.next(); }
  parse(): AnyNode { const e = this.parseAssign(); if (this.cur().value !== '') throw syntaxError(this.cur().line, `unexpected '${this.cur().value}'`); return e; }
  parseAssign(): AnyNode {
    const left = this.parseOr();
    const op = this.cur().value;
    if (['=', '+=', '-=', '*=', '/=', '%=', '**=', '//='].includes(op)) { const line = this.cur().line; this.next(); const r = this.parseAssign(); return { kind: 'pyassign', op, left, right: r, line }; }
    return left;
  }
  parseOr(): AnyNode { let l = this.parseAnd(); while (this.check('or')) { const line = this.cur().line; this.next(); const r = this.parseAnd(); l = { kind: 'pybin', op: 'or', left: l, right: r, line }; } return l; }
  parseAnd(): AnyNode { let l = this.parseNot(); while (this.check('and')) { const line = this.cur().line; this.next(); const r = this.parseNot(); l = { kind: 'pybin', op: 'and', left: l, right: r, line }; } return l; }
  parseNot(): AnyNode { if (this.check('not')) { const line = this.cur().line; this.next(); return { kind: 'pyunary', op: 'not', operand: this.parseNot(), line }; } return this.parseComparison(); }
  parseComparison(): AnyNode {
    let left = this.parseAdditive();
    while (true) {
      const v = this.cur().value;
      if (['==', '!=', '<', '>', '<=', '>='].includes(v)) { this.next(); const r = this.parseAdditive(); left = { kind: 'pybin', op: v, left, right: r, line: this.cur().line }; continue; }
      if (v === 'in') { this.next(); const r = this.parseAdditive(); left = { kind: 'pybin', op: 'in', left, right: r, line: this.cur().line }; continue; }
      if (v === 'not' && this.toks[this.pos + 1]?.value === 'in') { this.next(); this.next(); const r = this.parseAdditive(); left = { kind: 'pybin', op: 'not in', left, right: r, line: this.cur().line }; continue; }
      if (v === 'is') { this.next(); let neg = false; if (this.check('not')) { this.next(); neg = true; } const r = this.parseAdditive(); left = { kind: 'pybin', op: neg ? 'is not' : 'is', left, right: r, line: this.cur().line }; continue; }
      break;
    }
    return left;
  }
  parseAdditive(): AnyNode { let l = this.parseMultiplicative(); while (this.check('+') || this.check('-')) { const op = this.next().value; const r = this.parseMultiplicative(); l = { kind: 'pybin', op, left: l, right: r, line: this.cur().line }; } return l; }
  parseMultiplicative(): AnyNode { let l = this.parseUnary(); while (['*', '/', '%', '//'].includes(this.cur().value)) { const op = this.next().value; const r = this.parseUnary(); l = { kind: 'pybin', op, left: l, right: r, line: this.cur().line }; } return l; }
  parseUnary(): AnyNode { if (this.check('-') || this.check('+') || this.check('not')) { const op = this.next().value; return { kind: 'pyunary', op, operand: this.parseUnary(), line: this.cur().line }; } return this.parsePower(); }
  parsePower(): AnyNode { let base = this.parsePostfix(); if (this.check('**')) { this.next(); const exp = this.parseUnary(); return { kind: 'pybin', op: '**', left: base, right: exp, line: this.cur().line }; } return base; }
  parsePostfix(): AnyNode {
    let expr = this.parsePrimary();
    while (true) {
      if (this.check('[')) { const line = this.cur().line; this.next(); if (this.check(':')) { this.next(); let end: AnyNode | null = null; if (!this.check(']')) end = this.parseAssign(); this.expect(']'); expr = { kind: 'pyslice', obj: expr, end, line }; continue; } const idx = this.parseAssign(); if (this.check(':')) { this.next(); let end: AnyNode | null = null; if (!this.check(']')) end = this.parseAssign(); this.expect(']'); expr = { kind: 'pyslice', obj: expr, start: idx, end, line }; continue; } this.expect(']'); expr = { kind: 'pyindex', obj: expr, idx, line }; continue; }
      if (this.check('(')) {
        const line = this.cur().line; this.next(); const args: AnyNode[] = []; const kwargs: { name: string; value: AnyNode }[] = [];
        while (!this.check(')')) {
          if (this.cur().kind === 'ident' && this.toks[this.pos + 1]?.value === '=') { const name = this.next().value; this.next(); kwargs.push({ name, value: this.parseAssign() }); }
          else if (this.check('*')) { this.next(); args.push({ kind: 'pystar', expr: this.parseAssign(), line }); }
          else args.push(this.parseAssign());
          if (!this.match(',')) break;
        }
        this.expect(')'); expr = { kind: 'pycall', callee: expr, args, kwargs, line }; continue;
      }
      if (this.check('.')) { const line = this.cur().line; this.next(); const prop = this.cur().value; this.next(); if (this.check('(')) { this.next(); const args: AnyNode[] = []; const kwargs: any[] = []; while (!this.check(')')) { args.push(this.parseAssign()); if (!this.match(',')) break; } this.expect(')'); expr = { kind: 'pymembercall', obj: expr, method: prop, args, kwargs, line }; continue; } expr = { kind: 'pymember', obj: expr, prop, line }; continue; }
      break;
    }
    return expr;
  }
  parsePrimary(): AnyNode {
    const t = this.cur();
    if (t.kind === 'num') { this.next(); return { kind: 'pynum', value: Number(t.value), line: t.line }; }
    if (t.kind === 'str') { this.next(); return { kind: 'pystr', value: t.value, line: t.line }; }
    if (t.kind === 'fstr') { this.next(); return { kind: 'pyfstr', parts: t.parts, line: t.line }; }
    if (t.value === 'True') { this.next(); return { kind: 'pybool', value: true, line: t.line }; }
    if (t.value === 'False') { this.next(); return { kind: 'pybool', value: false, line: t.line }; }
    if (t.value === 'None') { this.next(); return { kind: 'pynone', line: t.line }; }
    if (t.value === '(') { this.next(); if (this.check(')')) { this.next(); return { kind: 'pytuple', elems: [], line: t.line }; } const e = this.parseAssign(); if (this.check(',')) { const elems = [e]; while (this.match(',')) { if (this.check(')')) break; elems.push(this.parseAssign()); } this.expect(')'); return { kind: 'pytuple', elems, line: t.line }; } this.expect(')'); return e; }
    if (t.value === '[') {
      this.next(); const elems: AnyNode[] = [];
      // list comprehension [expr for x in iter] — basic support
      if (!this.check(']')) {
        const first = this.parseAssign();
        if (this.check('for')) {
          this.next(); const targetTok = this.cur(); this.next(); this.expect('in'); const iter = this.parseAssign(); this.expect(']');
          return { kind: 'pycomp', expr: first, target: targetTok.value, iter, line: t.line };
        }
        elems.push(first);
        while (this.match(',')) { if (this.check(']')) break; elems.push(this.parseAssign()); }
      }
      this.expect(']'); return { kind: 'pylist', elems, line: t.line };
    }
    if (t.value === '{') {
      this.next(); const entries: any[] = [];
      while (!this.check('}')) { const k = this.parseAssign(); this.expect(':'); const v = this.parseAssign(); entries.push({ k, v }); if (!this.match(',')) break; }
      this.expect('}'); return { kind: 'pydict', entries, line: t.line };
    }
    if (t.kind === 'ident') { this.next(); return { kind: 'pyident', name: t.value, line: t.line }; }
    throw syntaxError(t.line, `expected expression but found '${t.value || 'end'}'`);
  }
}
function parsePyExpr(s: string, line: number): AnyNode { return new PyExprParser(s, line).parse(); }

type PyLine = { text: string; indent: number; lineNo: number };
function splitPythonLines(code: string): PyLine[] {
  const rawLines = code.split('\n');
  const joined: { text: string; lineNo: number }[] = [];
  let buf = ''; let bufLine = 1; let depth = 0; let inStr: string | null = null;
  const scanDepth = (s: string) => {
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
      if (c === '"' || c === "'") { inStr = c; continue; }
      if (c === '#') break;
      if (c === '(' || c === '[' || c === '{') depth++;
      if (c === ')' || c === ']' || c === '}') depth--;
    }
  };
  rawLines.forEach((raw, idx) => {
    const lineNo = idx + 1;
    if (buf) { buf += '\n' + raw; scanDepth(raw); if (depth <= 0 && !raw.trimEnd().endsWith('\\')) { joined.push({ text: buf, lineNo: bufLine }); buf = ''; depth = 0; } return; }
    if (raw.trimEnd().endsWith('\\') && !raw.trim().startsWith('#')) { buf = raw.slice(0, raw.lastIndexOf('\\')); bufLine = lineNo; return; }
    scanDepth(raw);
    if (depth > 0) { buf = raw; bufLine = lineNo; return; }
    joined.push({ text: raw, lineNo });
  });
  if (buf) joined.push({ text: buf, lineNo: bufLine });
  const out: PyLine[] = [];
  for (const j of joined) {
    const first = j.text.split('\n')[0];
    const m = first.match(/^(\s*)/);
    const lead = m ? m[1] : '';
    let indent = 0; for (const c of lead) indent += c === '\t' ? 4 : 1;
    const text = first.trim();
    // For joined multi-line, keep full text but use first-line indent; expressions handle newlines via tokenizer ignoring them
    const fullText = j.text.replace(/\n\s*/g, ' ');
    if (text === '' || text.startsWith('#')) continue;
    out.push({ text: fullText.trim(), indent, lineNo: j.lineNo });
  }
  return out;
}
function stripTrailingColon(s: string): { head: string; rest: string } {
  // find colon that ends header: last ':' at depth 0, with optional inline statement after
  let depth = 0; let inStr: string | null = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
    if (c === '"' || c === "'") { inStr = c; continue; }
    if (c === '(' || c === '[' || c === '{') depth++;
    if (c === ')' || c === ']' || c === '}') depth--;
    if (c === ':' && depth === 0) {
      return { head: s.slice(0, i).trim(), rest: s.slice(i + 1).trim() };
    }
  }
  return { head: s.trim(), rest: '' };
}
function parsePySingle(text: string, lineNo: number, indent: number): AnyNode {
  const t = text.trim();
  if (t === 'pass') return { kind: 'pypass', line: lineNo };
  if (t === 'break') return { kind: 'pybreak', line: lineNo };
  if (t === 'continue') return { kind: 'pycontinue', line: lineNo };
  if (t === 'return' || t.startsWith('return ') || t.startsWith('return(')) { const rest = t.slice(6).trim(); return { kind: 'pyreturn', expr: rest ? parsePyExpr(rest, lineNo) : null, line: lineNo }; }
  // assignment detection via tokenizer
  const toks = tokenizePythonExpr(t, lineNo);
  let depth = 0; let assignIdx = -1; let assignOp = '';
  for (let i = 0; i < toks.length; i++) {
    const v = toks[i].value;
    if (v === '(' || v === '[' || v === '{') depth++;
    else if (v === ')' || v === ']' || v === '}') depth--;
    else if (depth === 0 && ['=', '+=', '-=', '*=', '/=', '%=', '**=', '//='].includes(v)) { assignIdx = i; assignOp = v; break; }
  }
  if (assignIdx > 0) {
    // reconstruct LHS/RHS strings from token values is lossy for strings; instead split by scanning original text for operator outside brackets/strings
    let d2 = 0; let ins: string | null = null; let split = -1; let opLen = 1;
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (ins) { if (c === '\\') { i++; continue; } if (c === ins) ins = null; continue; }
      if (c === '"' || c === "'") { ins = c; continue; }
      if (c === '(' || c === '[' || c === '{') d2++;
      else if (c === ')' || c === ']' || c === '}') d2--;
      else if (d2 === 0) {
        const two = t.slice(i, i + 2);
        if (['+=', '-=', '*=', '/=', '%=', '**', '//'].includes(two) && t[i + 2] === '=') { split = i; opLen = 3; break; }
        if (['+=', '-=', '*=', '/=', '%='].includes(two)) { split = i; opLen = 2; break; }
        if (c === '=' && t[i + 1] !== '=' && t[i - 1] !== '=' && t[i - 1] !== '!' && t[i - 1] !== '<' && t[i - 1] !== '>') { split = i; opLen = 1; break; }
      }
    }
    if (split > 0) {
      const lhs = t.slice(0, split).trim(); const rhs = t.slice(split + opLen).trim();
      return { kind: 'pyassign', op: assignOp, left: parsePyExpr(lhs, lineNo), right: parsePyExpr(rhs, lineNo), line: lineNo };
    }
  }
  return { kind: 'pyexpr', expr: parsePyExpr(t, lineNo), line: lineNo };
}
class PyParser {
  lines: PyLine[]; idx = 0;
  constructor(code: string) { this.lines = splitPythonLines(code); }
  parseProgram(): AnyNode { const [stmts] = this.parseBlock(0); return { kind: 'pyblock', stmts, line: 1 }; }
  parseBlock(minIndent: number): [AnyNode[], number] {
    const stmts: AnyNode[] = [];
    while (this.idx < this.lines.length) {
      const ln = this.lines[this.idx];
      if (ln.indent < minIndent) break;
      if (ln.indent > minIndent && stmts.length === 0) { /* first line of block defines indent */ }
      if (ln.indent !== minIndent && stmts.length > 0) {
        if (ln.indent < minIndent) break;
        // unexpected deeper indent — treat as error for clarity
        throw syntaxError(ln.lineNo, 'unexpected indent');
      }
      if (stmts.length === 0) minIndent = ln.indent;
      if (ln.indent !== minIndent) break;
      // compound statements need special handling for elif/else
      const stmt = this.parseStatement();
      if (stmt) stmts.push(stmt);
      // parseStatement advances idx; for if/while/for it consumes elif/else etc.
      if (stmt && (stmt.kind === 'pyif' || stmt.kind === 'pywhile' || stmt.kind === 'pyfor')) {
        // already consumed trailing else
      }
    }
    return [stmts, this.idx];
  }
  // Parse a block whose indent is greater than parentIndent; returns stmts
  parseIndented(parentIndent: number, parentLine: number): AnyNode[] {
    if (this.idx >= this.lines.length) throw syntaxError(parentLine, 'expected an indented block');
    const next = this.lines[this.idx];
    if (next.indent <= parentIndent) throw syntaxError(next.lineNo, 'expected an indented block');
    const [stmts] = this.parseBlock(next.indent);
    return stmts;
  }
  parseInlineOrBlock(headRest: string, parentIndent: number, parentLine: number): AnyNode[] {
    if (headRest) return [parsePySingle(headRest, parentLine, parentIndent)];
    return this.parseIndented(parentIndent, parentLine);
  }
  parseStatement(): AnyNode | null {
    const ln = this.lines[this.idx];
    const t = ln.text;
    if (t.startsWith('if ') || t.startsWith('if(') || t === 'if') {
      const { head, rest } = stripTrailingColon(t);
      if (!head.startsWith('if')) throw syntaxError(ln.lineNo, 'expected if');
      const condSrc = head.slice(2).trim();
      this.idx++;
      const thenB = this.parseInlineOrBlock(rest, ln.indent, ln.lineNo);
      const branches: { cond: AnyNode; body: AnyNode[] }[] = [{ cond: parsePyExpr(condSrc, ln.lineNo), body: thenB }];
      let elseB: AnyNode[] | null = null;
      while (this.idx < this.lines.length) {
        const nxt = this.lines[this.idx];
        if (nxt.indent !== ln.indent) break;
        if (nxt.text.startsWith('elif ') || nxt.text.startsWith('elif(')) {
          const { head: eh, rest: er } = stripTrailingColon(nxt.text);
          const cSrc = eh.slice(4).trim();
          this.idx++;
          const body = this.parseInlineOrBlock(er, nxt.indent, nxt.lineNo);
          branches.push({ cond: parsePyExpr(cSrc, nxt.lineNo), body });
          continue;
        }
        if (nxt.text === 'else:' || nxt.text.startsWith('else:')) {
          const { rest: er } = stripTrailingColon(nxt.text);
          this.idx++;
          elseB = this.parseInlineOrBlock(er, nxt.indent, nxt.lineNo);
          break;
        }
        break;
      }
      return { kind: 'pyif', branches, elseB, line: ln.lineNo };
    }
    if (t.startsWith('while ') || t.startsWith('while(')) {
      const { head, rest } = stripTrailingColon(t);
      const condSrc = head.slice(5).trim();
      this.idx++;
      const body = this.parseInlineOrBlock(rest, ln.indent, ln.lineNo);
      let elseB: AnyNode[] | null = null;
      if (this.idx < this.lines.length && this.lines[this.idx].indent === ln.indent && this.lines[this.idx].text.startsWith('else:')) {
        const { rest: er } = stripTrailingColon(this.lines[this.idx].text);
        this.idx++;
        elseB = this.parseInlineOrBlock(er, ln.indent, ln.lineNo);
      }
      return { kind: 'pywhile', cond: parsePyExpr(condSrc, ln.lineNo), body, elseB, line: ln.lineNo };
    }
    if (t.startsWith('for ') || t.startsWith('for(')) {
      const { head, rest } = stripTrailingColon(t);
      const inner = head.slice(3).trim();
      // split on top-level ' in '
      let depth = 0; let ins: string | null = null; let split = -1;
      for (let i = 0; i < inner.length; i++) {
        const c = inner[i];
        if (ins) { if (c === '\\') { i++; continue; } if (c === ins) ins = null; continue; }
        if (c === '"' || c === "'") { ins = c; continue; }
        if (c === '(' || c === '[' || c === '{') depth++;
        else if (c === ')' || c === ']' || c === '}') depth--;
        else if (depth === 0 && inner.slice(i, i + 4) === ' in ' ) { split = i; break; }
      }
      if (split < 0) throw syntaxError(ln.lineNo, "expected 'in' in for loop");
      const target = inner.slice(0, split).trim();
      const iterSrc = inner.slice(split + 4).trim();
      this.idx++;
      const body = this.parseInlineOrBlock(rest, ln.indent, ln.lineNo);
      let elseB: AnyNode[] | null = null;
      if (this.idx < this.lines.length && this.lines[this.idx].indent === ln.indent && this.lines[this.idx].text.startsWith('else:')) {
        const { rest: er } = stripTrailingColon(this.lines[this.idx].text);
        this.idx++;
        elseB = this.parseInlineOrBlock(er, ln.indent, ln.lineNo);
      }
      return { kind: 'pyfor', target, iter: parsePyExpr(iterSrc, ln.lineNo), body, elseB, line: ln.lineNo };
    }
    if (t.startsWith('def ')) {
      const { head, rest } = stripTrailingColon(t);
      const m = head.match(/^def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\((.*)\)$/);
      if (!m) throw syntaxError(ln.lineNo, 'expected function definition');
      const name = m[1];
      const paramsSrc = m[2].trim();
      const params: { name: string; default: AnyNode | null }[] = [];
      if (paramsSrc) {
        // split commas at depth 0
        const parts: string[] = []; let d = 0; let cur = '';
        for (const c of paramsSrc) { if (c === '(' || c === '[') d++; if (c === ')' || c === ']') d--; if (c === ',' && d === 0) { parts.push(cur); cur = ''; } else cur += c; }
        if (cur.trim()) parts.push(cur);
        for (const p of parts) {
          const eq = p.indexOf('=');
          if (eq >= 0) params.push({ name: p.slice(0, eq).trim(), default: parsePyExpr(p.slice(eq + 1).trim(), ln.lineNo) });
          else params.push({ name: p.trim(), default: null });
        }
      }
      this.idx++;
      const body = rest ? [parsePySingle(rest, ln.lineNo, ln.indent)] : this.parseIndented(ln.indent, ln.lineNo);
      return { kind: 'pydef', name, params, body, line: ln.lineNo };
    }
    if (t === 'else:' || t.startsWith('else:')) throw syntaxError(ln.lineNo, 'else without if / for / while');
    if (t.startsWith('elif ')) throw syntaxError(ln.lineNo, 'elif without if');
    // simple statement
    this.idx++;
    return parsePySingle(t, ln.lineNo, ln.indent);
  }
}

function pyTruthy(v: any): boolean {
  if (v === null || v === undefined) return false;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (typeof v === 'string') return v.length !== 0;
  if (Array.isArray(v)) return v.length !== 0;
  if (v && v.__dict) return Object.keys(v.entries || {}).length !== 0;
  return true;
}
function pyStr(v: any): string {
  if (v === null || v === undefined) return 'None';
  if (typeof v === 'boolean') return v ? 'True' : 'False';
  if (typeof v === 'number') return String(v);
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return '[' + v.map(pyStr).join(', ') + ']';
  if (v && v.__dict) { const ents = Object.entries(v.entries || {}); return '{' + ents.map(([k, val]) => `${pyRepr(k)}: ${pyRepr(val)}`).join(', ') + '}'; }
  if (v && v.__func) return `<function ${v.name}>`;
  if (v && v.__range) return `range(${v.start}, ${v.stop})`;
  return String(v);
}
function pyRepr(v: any): string {
  if (typeof v === 'string') return "'" + v.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
  return pyStr(v);
}
class PyRuntime {
  stdout = ''; stdinLines: string[] = []; linePos = 0; steps = 0;
  inputRequestCount = 0;
  pendingInputTarget: string | null = null;
  scopes: Map<string, any>[] = [];
  tick(line: number) { this.steps++; if (this.steps > MAX_STEPS) throw new Error('Stopped - possible infinite loop'); void line; }
  pushScope() { this.scopes.push(new Map()); }
  popScope() { this.scopes.pop(); }
  define(n: string, v: any) { this.scopes[this.scopes.length - 1].set(n, v); }
  lookup(n: string): any { for (let i = this.scopes.length - 1; i >= 0; i--) if (this.scopes[i].has(n)) return this.scopes[i].get(n); return undefined; }
  assign(n: string, v: any) { for (let i = this.scopes.length - 1; i >= 0; i--) if (this.scopes[i].has(n)) { this.scopes[i].set(n, v); return; } this.define(n, v); }
  run(program: AnyNode, stdin: string | string[]): string {
    this.stdinLines = Array.isArray(stdin) ? [...stdin] : (stdin === '' ? [] : stdin.split(/\r?\n/));
    this.pushScope();
    this.execBlock(program.stmts);
    return this.stdout;
  }
  execBlock(stmts: AnyNode[]) { for (const s of stmts) this.execStmt(s); }
  execStmt(node: AnyNode): void {
    this.tick(node.line || 1);
    switch (node.kind) {
      case 'pyblock': this.execBlock(node.stmts); return;
      case 'pypass': return;
      case 'pybreak': throw new BreakSignal();
      case 'pycontinue': throw new ContinueSignal();
      case 'pyreturn': throw new ReturnSignal(node.expr ? this.eval(node.expr) : null);
      case 'pyexpr': this.eval(node.expr); return;
      case 'pyassign': {
        const prevPendingPyAssign = this.pendingInputTarget;
        this.pendingInputTarget = targetName(node.left) ?? prevPendingPyAssign;
        let r: any;
        try { r = this.eval(node.right); } finally { this.pendingInputTarget = prevPendingPyAssign; }
        if (node.op === '=') { this.assignTo(node.left, r); return; }
        const cur = this.eval(node.left);
        let nv: any = r;
        if (node.op === '+=') nv = (typeof cur === 'string' || typeof r === 'string') ? pyStr(cur) + pyStr(r) : (typeof cur === 'number' ? cur + Number(r) : cur);
        else if (node.op === '-=') nv = Number(cur) - Number(r);
        else if (node.op === '*=') nv = Number(cur) * Number(r);
        else if (node.op === '/=') nv = Number(cur) / Number(r);
        else if (node.op === '%=') nv = Number(cur) % Number(r);
        else if (node.op === '**=') nv = Math.pow(Number(cur), Number(r));
        else if (node.op === '//=') nv = Math.floor(Number(cur) / Number(r));
        this.assignTo(node.left, nv);
        return;
      }
      case 'pyif': {
        for (const b of node.branches) if (pyTruthy(this.eval(b.cond))) { this.execBlock(b.body); return; }
        if (node.elseB) this.execBlock(node.elseB);
        return;
      }
      case 'pywhile': {
        let broke = false;
        while (pyTruthy(this.eval(node.cond))) {
          try { this.execBlock(node.body); } catch (e) { if (e instanceof BreakSignal) { broke = true; break; } if (e instanceof ContinueSignal) continue; throw e; }
        }
        if (!broke && node.elseB) this.execBlock(node.elseB);
        return;
      }
      case 'pyfor': {
        const iterVal = this.eval(node.iter);
        const items = this.iterableToArray(iterVal);
        let broke = false;
        for (const item of items) {
          // target may be tuple "a, b"
          if (node.target.includes(',')) {
            const names = node.target.split(',').map((s: string) => s.trim()).filter(Boolean);
            names.forEach((n: string, i: number) => { const v = Array.isArray(item) ? item[i] : item; this.assign(n, v); });
          } else this.assign(node.target, item);
          try { this.execBlock(node.body); } catch (e) { if (e instanceof BreakSignal) { broke = true; break; } if (e instanceof ContinueSignal) continue; throw e; }
        }
        if (!broke && node.elseB) this.execBlock(node.elseB);
        return;
      }
      case 'pydef': {
        this.define(node.name, { __func: true, name: node.name, params: node.params, body: node.body });
        return;
      }
      default: throw syntaxError(node.line || 1, 'unsupported statement');
    }
  }
  iterableToArray(v: any): any[] {
    if (Array.isArray(v)) return v;
    if (typeof v === 'string') return v.split('');
    if (v && v.__range) { const out: number[] = []; for (let i = v.start; v.stop > v.start ? i < v.stop : i > v.stop; i += v.step) out.push(i); return out; }
    if (v && v.__dict) return Object.keys(v.entries || {});
    throw new Error('Value is not iterable');
  }
  assignTo(target: AnyNode, val: any) {
    if (target.kind === 'pyident') { this.assign(target.name, val); return; }
    if (target.kind === 'pyindex') {
      const obj = this.eval(target.obj); const idx = this.eval(target.idx);
      if (Array.isArray(obj)) obj[Math.trunc(Number(idx))] = val;
      else if (obj && obj.__dict) obj.entries[String(idx)] = val;
      return;
    }
    if (target.kind === 'pytuple') {
      target.elems.forEach((e: any, i: number) => { const v = Array.isArray(val) ? val[i] : val; this.assignTo(e, v); });
      return;
    }
    throw new Error('Invalid assignment target');
  }
  eval(node: AnyNode): any {
    this.tick(node?.line || 1);
    switch (node.kind) {
      case 'pynum': return node.value;
      case 'pystr': return node.value;
      case 'pybool': return node.value;
      case 'pynone': return null;
      case 'pylist': return node.elems.map((e: any) => this.eval(e));
      case 'pytuple': return node.elems.map((e: any) => this.eval(e));
      case 'pydict': { const entries: any = {}; for (const en of node.entries) entries[pyStr(this.eval(en.k))] = this.eval(en.v); return { __dict: true, entries }; }
      case 'pycomp': {
        const iterVal = this.eval(node.iter); const items = this.iterableToArray(iterVal); const out: any[] = [];
        for (const item of items) { this.pushScope(); this.define(node.target, item); try { out.push(this.eval(node.expr)); } finally { this.popScope(); } }
        return out;
      }
      case 'pyfstr': {
        let out = '';
        for (const part of node.parts) {
          if (part.type === 'text') out += decodeEscapes(part.value);
          else {
            const val = this.eval(parsePyExpr(part.expr, node.line));
            let s = part.fmt ? this.applyPyFormat(val, part.fmt) : pyStr(val);
            out += s;
          }
        }
        return out;
      }
      case 'pyident': {
        if (node.name === 'True') return true; if (node.name === 'False') return false; if (node.name === 'None') return null;
        const v = this.lookup(node.name);
        if (v === undefined) throw syntaxError(node.line, `name '${node.name}' is not defined`);
        return v;
      }
      case 'pyindex': {
        const obj = this.eval(node.obj); const idx = this.eval(node.idx);
        if (typeof obj === 'string') return obj.charAt(Math.trunc(Number(idx))) || '';
        if (Array.isArray(obj)) return obj[Math.trunc(Number(idx))];
        if (obj && obj.__dict) return obj.entries[String(idx)];
        throw syntaxError(node.line, 'cannot index this value');
      }
      case 'pyslice': {
        const obj = this.eval(node.obj);
        const start = node.start ? Math.trunc(Number(this.eval(node.start))) : 0;
        const end = node.end ? Math.trunc(Number(this.eval(node.end))) : undefined;
        if (typeof obj === 'string') return obj.slice(start, end);
        if (Array.isArray(obj)) return obj.slice(start, end);
        return obj;
      }
      case 'pymember': {
        const obj = this.eval(node.obj);
        if (typeof obj === 'string' && node.prop === 'length') return obj.length;
        if (Array.isArray(obj) && node.prop === 'length') return obj.length;
        if (obj && obj.__dict && node.prop in obj.entries) return obj.entries[node.prop];
        return undefined;
      }
      case 'pymembercall': {
        const obj = this.eval(node.obj);
        const args = node.args.map((a: any) => this.eval(a));
        if (typeof obj === 'string') {
          if (node.method === 'upper') return obj.toUpperCase();
          if (node.method === 'lower') return obj.toLowerCase();
          if (node.method === 'strip') return obj.trim();
          if (node.method === 'lstrip') return obj.trimStart();
          if (node.method === 'rstrip') return obj.trimEnd();
          if (node.method === 'split') return args.length ? obj.split(String(args[0])) : obj.split(/\s+/).filter(Boolean);
          if (node.method === 'join') return obj.join ? obj.join(String(args[0])) : args[0];
          if (node.method === 'replace') return obj.split(String(args[0])).join(String(args[1]));
          if (node.method === 'format') { let out = obj; args.forEach((a: any) => { out = out.replace(/\{[^}]*\}/, pyStr(a)); }); return out; }
          if (node.method === 'startswith') return obj.startsWith(String(args[0]));
          if (node.method === 'endswith') return obj.endsWith(String(args[0]));
          if (node.method === 'find') return obj.indexOf(String(args[0]));
          if (node.method === 'count') return obj.split(String(args[0])).length - 1;
        }
        if (Array.isArray(obj)) {
          if (node.method === 'append') { obj.push(args[0]); return null; }
          if (node.method === 'pop') return args.length ? obj.splice(Math.trunc(Number(args[0])), 1)[0] : obj.pop();
          if (node.method === 'remove') { const i = obj.indexOf(args[0]); if (i >= 0) obj.splice(i, 1); return null; }
          if (node.method === 'insert') { obj.splice(Math.trunc(Number(args[0])), 0, args[1]); return null; }
          if (node.method === 'extend') { obj.push(...this.iterableToArray(args[0])); return null; }
          if (node.method === 'sort') { obj.sort((a: any, b: any) => (a < b ? -1 : a > b ? 1 : 0)); return null; }
          if (node.method === 'reverse') { obj.reverse(); return null; }
          if (node.method === 'index') return obj.indexOf(args[0]);
          if (node.method === 'count') return obj.filter((x: any) => x === args[0]).length;
          if (node.method === 'copy') return [...obj];
          if (node.method === 'clear') { obj.length = 0; return null; }
          if (node.method === 'join') return obj.map((x: any) => pyStr(x)).join(String(args[0] ?? ''));
        }
        if (obj && obj.__dict) {
          if (node.method === 'get') return obj.entries[String(args[0])] ?? (args[1] ?? null);
          if (node.method === 'keys') return Object.keys(obj.entries);
          if (node.method === 'values') return Object.values(obj.entries);
          if (node.method === 'items') return Object.entries(obj.entries);
        }
        throw syntaxError(node.line, `unknown method '${node.method}'`);
      }
      case 'pyunary': {
        const v = this.eval(node.operand);
        if (node.op === 'not') return !pyTruthy(v);
        if (node.op === '-') return -Number(v);
        if (node.op === '+') return Number(v);
        return v;
      }
      case 'pybin': {
        if (node.op === 'and') { const l = this.eval(node.left); return pyTruthy(l) ? this.eval(node.right) : l; }
        if (node.op === 'or') { const l = this.eval(node.left); return pyTruthy(l) ? l : this.eval(node.right); }
        const l = this.eval(node.left); const r = this.eval(node.right);
        switch (node.op) {
          case '+': if (typeof l === 'string' || typeof r === 'string') return pyStr(l) + pyStr(r); if (Array.isArray(l) && Array.isArray(r)) return [...l, ...r]; return Number(l) + Number(r);
          case '-': return Number(l) - Number(r);
          case '*': if (typeof l === 'string' && typeof r === 'number') return l.repeat(Math.trunc(r)); if (typeof r === 'string' && typeof l === 'number') return r.repeat(Math.trunc(l)); if (Array.isArray(l) && typeof r === 'number') { let out: any[] = []; for (let i = 0; i < Math.trunc(r); i++) out = out.concat(l); return out; } return Number(l) * Number(r);
          case '/': { const d = Number(r); if (d === 0) throw new Error('Division by zero'); return Number(l) / d; }
          case '//': { const d = Number(r); if (d === 0) throw new Error('Division by zero'); return Math.floor(Number(l) / d); }
          case '%': { if (typeof l === 'string') { let out = l; const vals = Array.isArray(r) ? r : [r]; vals.forEach((v: any) => { out = out.replace(/%[sdfr]/, pyStr(v)); }); return out; } return Number(l) % Number(r); }
          case '**': return Math.pow(Number(l), Number(r));
          case '==': return this.pyEq(l, r);
          case '!=': return !this.pyEq(l, r);
          case '<': return this.pyCmp(l, r) < 0;
          case '>': return this.pyCmp(l, r) > 0;
          case '<=': return this.pyCmp(l, r) <= 0;
          case '>=': return this.pyCmp(l, r) >= 0;
          case 'in': if (typeof r === 'string') return r.includes(pyStr(l)); if (Array.isArray(r)) return r.some((x: any) => this.pyEq(x, l)); if (r && r.__dict) return String(l) in r.entries; return false;
          case 'not in': if (typeof r === 'string') return !r.includes(pyStr(l)); if (Array.isArray(r)) return !r.some((x: any) => this.pyEq(x, l)); return true;
          case 'is': return l === r;
          case 'is not': return l !== r;
          default: throw syntaxError(node.line, `unsupported operator ${node.op}`);
        }
      }
      case 'pycall': {
        const callee = node.callee;
        if (callee.kind === 'pyident') {
          const name = callee.name;
          const args = node.args.map((a: any) => this.eval(a));
          if (name === 'print') {
            let sep = ' '; let end = '\n';
            for (const kw of node.kwargs || []) { if (kw.name === 'sep') sep = pyStr(this.eval(kw.value)); if (kw.name === 'end') end = pyStr(this.eval(kw.value)); }
            this.stdout += args.map((a: any) => pyStr(a)).join(sep) + end;
            return null;
          }
          if (name === 'input') {
            if (args.length) this.stdout += pyStr(args[0]);
            this.inputRequestCount += 1;
            const inputOrdinal = this.inputRequestCount;
            if (this.linePos >= this.stdinLines.length) throw new InputNeededError('input', inputOrdinal, this.pendingInputTarget, this.stdinLines.slice(0, this.linePos));
            return this.stdinLines[this.linePos++];
          }
          if (name === 'len') { const v = args[0]; if (typeof v === 'string' || Array.isArray(v)) return v.length; if (v && v.__dict) return Object.keys(v.entries).length; return 0; }
          if (name === 'int') { if (args.length === 0) return 0; const v = args[0]; if (typeof v === 'string') { const n = parseInt(v.trim(), args[1] || 10); return Number.isNaN(n) ? 0 : n; } if (typeof v === 'boolean') return v ? 1 : 0; return Math.trunc(Number(v)); }
          if (name === 'float') { if (args.length === 0) return 0; return Number(args[0]) || 0; }
          if (name === 'str') { if (args.length === 0) return ''; return pyStr(args[0]); }
          if (name === 'bool') return pyTruthy(args[0]);
          if (name === 'list') { if (args.length === 0) return []; return this.iterableToArray(args[0]); }
          if (name === 'range') {
            let start = 0, stop = 0, step = 1;
            if (args.length === 1) stop = Math.trunc(Number(args[0]));
            else if (args.length === 2) { start = Math.trunc(Number(args[0])); stop = Math.trunc(Number(args[1])); }
            else if (args.length >= 3) { start = Math.trunc(Number(args[0])); stop = Math.trunc(Number(args[1])); step = Math.trunc(Number(args[2])); }
            return { __range: true, start, stop, step };
          }
          if (name === 'abs') return Math.abs(Number(args[0]));
          if (name === 'min') { const arr = args.length === 1 && Array.isArray(args[0]) ? args[0] : args; return arr.reduce((a: any, b: any) => (this.pyCmp(a, b) <= 0 ? a : b)); }
          if (name === 'max') { const arr = args.length === 1 && Array.isArray(args[0]) ? args[0] : args; return arr.reduce((a: any, b: any) => (this.pyCmp(a, b) >= 0 ? a : b)); }
          if (name === 'sum') { const arr = this.iterableToArray(args[0]); return arr.reduce((a: any, b: any) => Number(a) + Number(b), 0); }
          if (name === 'sorted') { const arr = [...this.iterableToArray(args[0])]; arr.sort((a: any, b: any) => this.pyCmp(a, b)); return arr; }
          if (name === 'reversed') return [...this.iterableToArray(args[0])].reverse();
          if (name === 'type') return typeof args[0];
          if (name === 'round') return Math.round(Number(args[0]));
          if (name === 'enumerate') { const arr = this.iterableToArray(args[0]); return arr.map((v: any, i: number) => [i, v]); }
          if (name === 'zip') { const arrs = args.map((a: any) => this.iterableToArray(a)); const n = Math.min(...arrs.map((a: any) => a.length)); const out: any[] = []; for (let i = 0; i < n; i++) out.push(arrs.map((a: any) => a[i])); return out; }
          const fn = this.lookup(name);
          if (fn && fn.__func) return this.callPyFunc(fn, args, node.kwargs || []);
          throw syntaxError(node.line, `name '${name}' is not defined`);
        }
        if (callee.kind === 'pymembercall' || callee.kind === 'pymember') return this.eval(callee);
        const fnVal = this.eval(callee);
        if (fnVal && fnVal.__func) { const args = node.args.map((a: any) => this.eval(a)); return this.callPyFunc(fnVal, args, node.kwargs || []); }
        throw syntaxError(node.line, 'value is not callable');
      }
      case 'pystar': return this.eval(node.expr);
      default: throw syntaxError(node.line || 1, 'unsupported expression');
    }
  }
  applyPyFormat(val: any, fmt: string): string {
    // supports .2f, d, s etc
    const m = fmt.match(/^\.?(\d+)?([dfsegg])?$/);
    if (!m) return pyStr(val);
    const prec = m[1] ? parseInt(m[1], 10) : null;
    const spec = m[2] || '';
    if (spec === 'f') return Number(val).toFixed(prec ?? 6);
    if (spec === 'd') return String(Math.trunc(Number(val)));
    return pyStr(val);
  }
  callPyFunc(fn: any, args: any[], kwargs: any[]): any {
    this.pushScope();
    try {
      fn.params.forEach((p: any, i: number) => {
        let v = args[i];
        if (v === undefined) { const kw = kwargs.find((k: any) => k.name === p.name); if (kw) v = this.eval(kw.value); else if (p.default) v = this.eval(p.default); else v = null; }
        this.define(p.name, v);
      });
      try { this.execBlock(fn.body); } catch (e) { if (e instanceof ReturnSignal) return e.value; throw e; }
      return null;
    } finally { this.popScope(); }
  }
  pyEq(l: any, r: any): boolean {
    if (Array.isArray(l) && Array.isArray(r)) return l.length === r.length && l.every((x: any, i: number) => this.pyEq(x, r[i]));
    return l === r;
  }
  pyCmp(l: any, r: any): number {
    if (typeof l === 'string' && typeof r === 'string') return l < r ? -1 : l > r ? 1 : 0;
    const a = Number(l); const b = Number(r);
    return a < b ? -1 : a > b ? 1 : 0;
  }
}
function runPythonLocal(code: string, stdin: string | string[]): ExecResult {
  const start = performance.now();
  let rt: PyRuntime | null = null;
  try {
    const parser = new PyParser(code);
    const program = parser.parseProgram();
    rt = new PyRuntime();
    const stdout = rt.run(program, stdin);
    return { stdout, stderr: '', exitCode: 0, timeMs: Math.round(performance.now() - start), status: 'success' };
  } catch (e: any) {
    const msg = String(e?.message || e);
    const partial = rt ? rt.stdout : '';
    if (e instanceof InputNeededError) {
      return { stdout: partial, stderr: '', exitCode: 0, timeMs: Math.round(performance.now() - start), status: 'waiting' };
    }
    return { stdout: partial, stderr: msg, exitCode: 1, timeMs: Math.round(performance.now() - start), status: 'error' };
  }
}

async function runJavaScriptSandboxed(code: string, stdin: string | string[]): Promise<ExecResult> {
  const start = performance.now();
  const runId = `coderun-js-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const stdinLines = Array.isArray(stdin) ? [...stdin] : (stdin === '' ? [] : stdin.split(/\r?\n/));
  const escapedCode = code.replace(/<\/script/gi, '<\\/script');
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let finished = false;
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.style.display = 'none';
    iframe.setAttribute('aria-hidden', 'true');
    iframe.tabIndex = -1;
    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      window.clearTimeout(timer);
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    };
    const finish = (result: ExecResult) => {
      if (finished) return;
      finished = true;
      cleanup();
      resolve(result);
    };
    const onMessage = (event: MessageEvent) => {
      const data: any = event.data;
      if (!data || data.type !== 'coderun-js' || data.runId !== runId) return;
      if (data.kind === 'log') stdout += String(data.text ?? '') + '\n';
      else if (data.kind === 'error') stderr += String(data.text ?? '') + '\n';
      else if (data.kind === 'done') {
        const timeMs = Math.round(performance.now() - start);
        if (data.needInput) finish({ stdout, stderr: '', exitCode: 0, timeMs, status: 'waiting' });
        else finish({ stdout, stderr, exitCode: stderr ? 1 : 0, timeMs, status: stderr ? 'error' : 'success' });
      }
    };
    window.addEventListener('message', onMessage);
    const timer = window.setTimeout(() => {
      const timeMs = Math.round(performance.now() - start);
      finish({ stdout, stderr: (stderr ? stderr + '\n' : '') + 'Execution timed out after 10 seconds (possible infinite loop).', exitCode: 1, timeMs, status: 'error' });
    }, 10000);
    const srcdoc = `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body><script>
var __stdinLines = ${JSON.stringify(stdinLines)};
var __promptIdx = 0;
function __fmt(v){ if (v === undefined) return 'undefined'; if (v === null) return 'null'; if (typeof v === 'object') { try { return JSON.stringify(v); } catch(e){ return String(v); } } return String(v); }
function __join(args){ return Array.prototype.map.call(args, __fmt).join(' '); }
window.prompt = function(msg){ if (msg !== undefined) { window.parent.postMessage({type:'coderun-js',runId:${JSON.stringify(runId)},kind:'log',text:String(msg)},'*'); } if (__promptIdx >= __stdinLines.length) { throw new Error('__NEED_INPUT__'); } return __stdinLines[__promptIdx++]; };
window.alert = function(msg){ window.parent.postMessage({type:'coderun-js',runId:${JSON.stringify(runId)},kind:'log',text:String(msg)},'*'); };
console.log = function(){ window.parent.postMessage({type:'coderun-js',runId:${JSON.stringify(runId)},kind:'log',text:__join(arguments)},'*'); };
console.info = console.log;
console.warn = function(){ window.parent.postMessage({type:'coderun-js',runId:${JSON.stringify(runId)},kind:'log',text:__join(arguments)},'*'); };
console.error = function(){ window.parent.postMessage({type:'coderun-js',runId:${JSON.stringify(runId)},kind:'error',text:__join(arguments)},'*'); };
window.addEventListener('error', function(e){ window.parent.postMessage({type:'coderun-js',runId:${JSON.stringify(runId)},kind:'error',text:e.message||'Error'},'*'); });
window.addEventListener('unhandledrejection', function(e){ var m = e.reason && e.reason.message ? e.reason.message : String(e.reason); window.parent.postMessage({type:'coderun-js',runId:${JSON.stringify(runId)},kind:'error',text:m},'*'); });
(async function(){ var __needInput=false; try { ${escapedCode} } catch(e){ if (e && e.message === '__NEED_INPUT__') { __needInput=true; } else { window.parent.postMessage({type:'coderun-js',runId:${JSON.stringify(runId)},kind:'error',text:(e && e.stack ? String(e.stack).split('\\n')[0] : String(e))},'*'); } } finally { window.parent.postMessage({type:'coderun-js',runId:${JSON.stringify(runId)},kind:'done',needInput:__needInput},'*'); } })();
<\/script></body></html>`;
    document.body.appendChild(iframe);
    iframe.srcdoc = srcdoc;
  });
}

function injectHtmlForwarder(code: string): string {
  const forwarder = `<script>(function(){var send=function(kind,text){try{window.parent.postMessage({type:'coderun-html',kind:kind,text:String(text)},'*');}catch(e){}};var fmt=function(a){return typeof a==='object'&&a!==null?JSON.stringify(a):String(a);};var join=function(args){return Array.prototype.map.call(args,fmt).join(' ');};var origLog=console.log;console.log=function(){var t=join(arguments);send('log',t);origLog.apply(console,arguments);};console.info=console.log;console.warn=function(){send('log',join(arguments));};console.error=function(){send('error',join(arguments));};window.addEventListener('error',function(e){send('error',e.message||'Error');});window.addEventListener('unhandledrejection',function(e){var m=e.reason&&e.reason.message?e.reason.message:String(e.reason);send('error',m);});})();<\/script>`;
  const headMatch = code.match(/<head[^>]*>/i);
  if (headMatch && headMatch.index !== undefined) {
    const pos = headMatch.index + headMatch[0].length;
    return code.slice(0, pos) + forwarder + code.slice(pos);
  }
  const htmlMatch = code.match(/<html[^>]*>/i);
  if (htmlMatch && htmlMatch.index !== undefined) {
    const pos = htmlMatch.index + htmlMatch[0].length;
    return code.slice(0, pos) + '<head>' + forwarder + '</head>' + code.slice(pos);
  }
  const bodyMatch = code.match(/<body[^>]*>/i);
  if (bodyMatch && bodyMatch.index !== undefined) {
    const pos = bodyMatch.index + bodyMatch[0].length;
    return code.slice(0, pos) + forwarder + code.slice(pos);
  }
  return forwarder + code;
}



const PISTON_RUNTIMES_URL = 'https://emkc.org/api/v2/piston/runtimes';
const PISTON_EXECUTE_URL = 'https://emkc.org/api/v2/piston/execute';
const PISTON_FALLBACK_VERSIONS: Record<string, string> = { c: '10.2.0', 'c++': '10.2.0', java: '15.0.2', go: '1.16.2', python: '3.10.0' };
const PISTON_LANGUAGE: Partial<Record<Lang, string>> = { c: 'c', cpp: 'c++', java: 'java', go: 'go', python: 'python' };
const PISTON_FILE_NAME: Record<Lang, string> = { python: 'main.py', c: 'main.c', cpp: 'main.cpp', java: 'Main.java', javascript: 'main.js', html: 'index.html', go: 'main.go' };
let pistonVersionCache: Record<string, string> | null = null;
let pistonVersionPromise: Promise<Record<string, string>> | null = null;
function isInteractiveCode(code: string): boolean {
  return /scanf|input\s*\(|cin\s*>>|Scanner|nextInt|nextLine|fmt\.Scan|prompt\s*\(/.test(code);
}
async function getPistonVersions(): Promise<Record<string, string>> {
  if (pistonVersionCache) return pistonVersionCache;
  if (!pistonVersionPromise) {
    pistonVersionPromise = (async () => {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 5000);
      try {
        const res = await fetch(PISTON_RUNTIMES_URL, { signal: controller.signal, mode: 'cors', credentials: 'omit' });
        if (!res.ok) throw new Error(`runtimes ${res.status}`);
        const list = await res.json();
        const map: Record<string, string> = {};
        if (Array.isArray(list)) {
          for (const item of list) {
            if (item && typeof item.language === 'string' && typeof item.version === 'string') map[item.language] = item.version;
          }
        }
        pistonVersionCache = map;
        return map;
      } catch {
        return {};
      } finally {
        window.clearTimeout(timer);
      }
    })();
  }
  return pistonVersionPromise;
}
async function runWithPiston(lang: Lang, code: string): Promise<ExecResult | null> {
  const pistonLang = PISTON_LANGUAGE[lang];
  if (!pistonLang) return null;
  try {
    const versions = await getPistonVersions();
    const version = versions[pistonLang] || PISTON_FALLBACK_VERSIONS[pistonLang] || '';
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 10000);
    let response: Response;
    try {
      response = await fetch(PISTON_EXECUTE_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: controller.signal,
        mode: 'cors',
        credentials: 'omit',
        body: JSON.stringify({ language: pistonLang, version, files: [{ name: PISTON_FILE_NAME[lang], content: code }], stdin: '', compile_timeout: 10000, run_timeout: 5000 }),
      });
    } finally {
      window.clearTimeout(timer);
    }
    if (!response.ok) return null;
    const data = await response.json();
    const compileStderr = data?.compile?.stderr ? String(data.compile.stderr) : '';
    if (compileStderr) {
      return { stdout: data?.run?.stdout ? String(data.run.stdout) : '', stderr: compileStderr, exitCode: typeof data?.compile?.code === 'number' ? data.compile.code : 1, timeMs: 0, status: 'error' };
    }
    const runStderr = data?.run?.stderr ? String(data.run.stderr) : '';
    const runStdout = data?.run?.stdout ? String(data.run.stdout) : '';
    const runCode = typeof data?.run?.code === 'number' ? data.run.code : 0;
    return { stdout: runStdout, stderr: runStderr, exitCode: runCode, timeMs: 0, status: runStderr || runCode !== 0 ? 'error' : 'success' };
  } catch {
    return null;
  }
}

function encodeBase64Url(code: string): string {
  const bytes = new TextEncoder().encode(code);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function decodeBase64Url(encoded: string): string | null {
  try {
    let s = encoded.replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    const binary = atob(s);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch { return null; }
}
function parseSharedLink(): { lang: Lang; code: string } | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const langParam = params.get('lang');
    const codeParam = params.get('code');
    if (!langParam || codeParam === null) return null;
    if (!LANGUAGES.some((l) => l.id === langParam)) return null;
    const decoded = decodeBase64Url(codeParam);
    if (decoded === null) return null;
    return { lang: langParam as Lang, code: decoded };
  } catch { return null; }
}

async function callRecordsApi(action: string, args: unknown) {
  const response = await fetch("actions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, args }) });
  if (!response.ok) throw new Error(`Request failed: ${response.status}`);
  const payload = await response.json();
  if (payload && payload.error) throw new Error(String(payload.error));
  return payload.data;
}

export default function App() {
  const [lang, setLang] = useState<Lang>(() => parseSharedLink()?.lang ?? 'python');
  const [codes, setCodes] = useState<Codes>(() => {
    const shared = parseSharedLink();
    const base: Codes = { ...SKELETONS };
    if (shared) base[shared.lang] = shared.code;
    return base;
  });
  const [output, setOutput] = useState<ExecResult | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [isWaiting, setIsWaiting] = useState(false);
  const [terminalEntries, setTerminalEntries] = useState<TermEntry[]>([]);
  const [outputCopied, setOutputCopied] = useState(false);
  const [splitWidth, setSplitWidth] = useState(60);
  const [isDraggingDivider, setIsDraggingDivider] = useState(false);
  const [isDesktop, setIsDesktop] = useState(() => typeof window !== 'undefined' ? window.innerWidth >= 1024 : true);
  const [historyIndex, setHistoryIndex] = useState<number | null>(null);
  const [terminalInput, setTerminalInput] = useState('');
  const [copied, setCopied] = useState(false);
  const [previewCode, setPreviewCode] = useState('');
  const [htmlLogs, setHtmlLogs] = useState<HtmlLogEntry[]>([]);
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const htmlLogIdRef = useRef(0);
  const [engineLabel, setEngineLabel] = useState<string | null>(null);
  const [cursorLine, setCursorLine] = useState(0);
  const [bracketPair, setBracketPair] = useState<{ open: number; close: number } | null>(null);
  const [errorLine, setErrorLine] = useState<number | null>(null);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  const [linkCopied, setLinkCopied] = useState(false);
  const sharedRef = useRef<{ lang: Lang; code: string } | null | undefined>(undefined);
  if (sharedRef.current === undefined) sharedRef.current = parseSharedLink();
  const sharedPendingRef = useRef<boolean>(!!sharedRef.current);


  const code = codes[lang];
  const langMeta = LANGUAGES.find(l => l.id === lang)!;
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const preRef = useRef<HTMLPreElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const terminalInputRef = useRef<HTMLInputElement>(null);
  const submittedLinesRef = useRef<string[]>([]);
  const mainRef = useRef<HTMLElement>(null);
  const entryIdRef = useRef(0);
  const historyRef = useRef<Partial<Record<Lang, string[]>>>({});
  const draftRef = useRef('');
  const dividerDragRef = useRef<{ startX: number; startWidth: number } | null>(null);
  const splitRecordIdRef = useRef<string | null>(null);
  const splitLoadedRef = useRef(false);
  const lastStdoutRef = useRef('');
  const terminalSessionRef = useRef(0);
  const recordIdsRef = useRef<Partial<Record<Lang, string>>>({});
  const loadedRef = useRef(false);
  const saveTimerRef = useRef<number | undefined>(undefined);
  const persistCode = useCallback(async (language: Lang, value: string) => {
    if (sharedPendingRef.current && sharedRef.current && language === sharedRef.current.lang && value === sharedRef.current.code) return;
    const existingId = recordIdsRef.current[language];
    if (!existingId && !value) return;
    if (!existingId && value === SKELETONS[language]) return;
    setSaveStatus('saving');
    const payload = { language, code: value, updatedAt: new Date().toISOString() };
    try {
      if (existingId) {
        await callRecordsApi("records.replace", { collection: "codes", id: existingId, value: payload });
      } else {
        const created = await callRecordsApi("records.create", { collection: "codes", value: payload, idempotency_key: `code-${language}` });
        if (created && created.id) recordIdsRef.current[language] = created.id;
      }
      setSaveStatus('saved');
    } catch (e) {
      try {
        const data = await callRecordsApi("records.list", { collection: "codes" });
        const found = (data?.records ?? []).find((r: any) => r?.value?.language === language);
        if (found) {
          recordIdsRef.current[language] = found.id;
          await callRecordsApi("records.replace", { collection: "codes", id: found.id, value: payload });
          setSaveStatus('saved');
        } else {
          setSaveStatus('failed');
        }
      } catch { setSaveStatus('failed'); /* API unavailable: keep editing locally. */ }
    }
  }, []);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await callRecordsApi("records.list", { collection: "codes" });
        if (cancelled) return;
        const next: Partial<Codes> = {};
        for (const record of data?.records ?? []) {
          const v = record?.value;
          if (v && typeof v.language === 'string' && typeof v.code === 'string' && (v.language as string) in { python: 1, c: 1, cpp: 1, java: 1, javascript: 1, html: 1, go: 1 }) {
            if (!(sharedRef.current && v.language === sharedRef.current.lang)) next[v.language as Lang] = v.code;
            recordIdsRef.current[v.language as Lang] = record.id;
          }
        }
        setCodes(prev => ({ ...prev, ...next }));
      } catch { /* API unavailable in preview: keep editing locally. */ }
      loadedRef.current = true;
    })();
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    if (!loadedRef.current) return;
    window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => { void persistCode(lang, codes[lang]); }, 800);
    return () => window.clearTimeout(saveTimerRef.current);
  }, [codes, lang, persistCode]);

  useEffect(() => {
    document.title = 'CodeRun - Online Compiler';
    const setMeta = (name: string, content: string, attr: 'name' | 'property' = 'name') => {
      let el = document.head.querySelector(`meta[${attr}="${name}"]`) as HTMLMetaElement | null;
      if (!el) { el = document.createElement('meta'); el.setAttribute(attr, name); document.head.appendChild(el); }
      el.content = content;
    };
    setMeta('description', 'Run C, Python, Java, C++, Go, JavaScript, HTML online - no setup, no server.');
    setMeta('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover');
    setMeta('theme-color', '#0f172a');
    let favicon = document.head.querySelector('link[rel="icon"]') as HTMLLinkElement | null;
    if (!favicon) { favicon = document.createElement('link'); favicon.rel = 'icon'; document.head.appendChild(favicon); }
    favicon.href = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='12' fill='%230f172a'/%3E%3Ctext x='32' y='44' font-family='monospace' font-size='36' font-weight='bold' fill='%23ffffff' text-anchor='middle'%3E%3E%3C/text%3E%3C/svg%3E";
  }, []);

  useEffect(() => {
    if (code !== SKELETONS[lang] || !SKELETONS[lang]) return;
    const pos = skeletonCursor(lang);
    const t = window.setTimeout(() => {
      const ta = textareaRef.current;
      if (!ta) return;
      try { ta.selectionStart = ta.selectionEnd = pos; } catch { /* selection unavailable */ }
      setCursorLine(code.slice(0, pos).split('\n').length - 1);
      setBracketPair(findMatchingBracket(code, pos, lang));
    }, 0);
    return () => window.clearTimeout(t);
  }, [lang, code]);

  useEffect(() => {
    const handler = (event: MessageEvent) => {
      const data: any = event.data;
      if (!data || data.type !== 'coderun-html') return;
      const text = String(data.text ?? '');
      const entry: HtmlLogEntry = { id: htmlLogIdRef.current++, kind: data.kind === 'error' ? 'error' : 'log', text: data.kind === 'error' ? 'Error: ' + text : text };
      setHtmlLogs(prev => [...prev.slice(-99), entry]);
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, []);

  useEffect(() => {
    if (isWaiting) {
      const t = window.setTimeout(() => terminalInputRef.current?.focus(), 30);
      return () => window.clearTimeout(t);
    }
  }, [isWaiting]);



  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = () => setIsDesktop(mq.matches);
    onChange();
    if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onChange);
    window.addEventListener('resize', onChange);
    return () => { if (typeof mq.removeEventListener === 'function') mq.removeEventListener('change', onChange); window.removeEventListener('resize', onChange); };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await callRecordsApi("records.list", { collection: "settings" });
        if (cancelled) return;
        const found = (data?.records ?? []).find((r: any) => r?.value?.kind === 'split');
        if (found) {
          if (typeof found.value.codeWidth === 'number') setSplitWidth(Math.min(75, Math.max(30, found.value.codeWidth)));
          splitRecordIdRef.current = found.id;
        }
      } catch { /* API unavailable: keep default split. */ }
      if (!cancelled) splitLoadedRef.current = true;
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!splitLoadedRef.current) return;
    if (!isDesktop) return;
    const timer = window.setTimeout(() => {
      (async () => {
        const payload = { kind: 'split', codeWidth: splitWidth, updatedAt: new Date().toISOString() };
        try {
          if (splitRecordIdRef.current) {
            await callRecordsApi("records.replace", { collection: "settings", id: splitRecordIdRef.current, value: payload });
          } else {
            const created = await callRecordsApi("records.create", { collection: "settings", value: payload, idempotency_key: 'layout-split' });
            if (created && created.id) splitRecordIdRef.current = created.id;
          }
        } catch {
          try {
            const data = await callRecordsApi("records.list", { collection: "settings" });
            const found = (data?.records ?? []).find((r: any) => r?.value?.kind === 'split');
            if (found) {
              splitRecordIdRef.current = found.id;
              await callRecordsApi("records.replace", { collection: "settings", id: found.id, value: payload });
            }
          } catch { /* API unavailable: keep split locally. */ }
        }
      })();
    }, 600);
    return () => window.clearTimeout(timer);
  }, [splitWidth, isDesktop]);

  useEffect(() => {
    if (lang !== 'html') return;
    const t = window.setTimeout(() => setPreviewCode(codes.html), 500);
    return () => window.clearTimeout(t);
  }, [codes.html, lang]);

  // Debounced highlighting: typing stays responsive; highlight work runs 80ms after the last keystroke.
  const [debouncedCode, setDebouncedCode] = useState(code);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedCode(code), 80);
    return () => window.clearTimeout(timer);
  }, [code]);
  const bracketSet = useMemo(() => new Set<number>(bracketPair ? [bracketPair.open, bracketPair.close] : []), [bracketPair]);
  const highlightedLines = useMemo(() => highlightCodeLines(debouncedCode, lang, bracketSet), [debouncedCode, lang, bracketSet]);
  const lineCount = code.split('\n').length;
  const htmlSrcDoc = useMemo(() => (previewCode ? injectHtmlForwarder(previewCode) : '<!DOCTYPE html><html><head></head><body></body></html>'), [previewCode]);

  const syncScroll = () => {
    const ta = textareaRef.current;
    if (!ta) return;
    const top = ta.scrollTop;
    const left = ta.scrollLeft;
    requestAnimationFrame(() => {
      if (preRef.current) { preRef.current.scrollTop = top; preRef.current.scrollLeft = left; }
      if (gutterRef.current) gutterRef.current.scrollTop = top;
    });
  };

  const setCode = (v: string) => { if (sharedRef.current && lang === sharedRef.current.lang) sharedPendingRef.current = false; setErrorLine(null); setCodes(prev => ({ ...prev, [lang]: v })); };
  const updateCursor = useCallback(() => {
    const ta = textareaRef.current; if (!ta) return;
    const pos = ta.selectionStart;
    setCursorLine(code.slice(0, pos).split('\n').length - 1);
    setBracketPair(findMatchingBracket(code, pos, lang));
  }, [code, lang]);
  const applyEdit = (next: string, cursorPos: number) => {
    setCode(next);
    requestAnimationFrame(() => {
      const t = textareaRef.current; if (!t) return; t.focus(); t.selectionStart = t.selectionEnd = cursorPos;
      setCursorLine(next.slice(0, cursorPos).split('\n').length - 1);
      setBracketPair(findMatchingBracket(next, cursorPos, lang));
    });
  };
  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const ta = e.currentTarget; const start = ta.selectionStart; const end = ta.selectionEnd; const value = ta.value;
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run(); return; }
    if (e.key === 'Tab') {
      e.preventDefault();
      if (start !== end) {
        const firstLineStart = value.lastIndexOf('\n', start - 1) + 1;
        const before = value.slice(0, firstLineStart);
        const selected = value.slice(firstLineStart, end);
        const after = value.slice(end);
        const lines = selected.split('\n');
        const newSelected = e.shiftKey
          ? lines.map(l => l.startsWith('  ') ? l.slice(2) : l.startsWith(' ') ? l.slice(1) : l.startsWith('\t') ? l.slice(1) : l).join('\n')
          : lines.map(l => '  ' + l).join('\n');
        const firstLineBeforeCursor = value.slice(firstLineStart, start);
        const removed = e.shiftKey ? (firstLineBeforeCursor.startsWith('  ') ? 2 : firstLineBeforeCursor.startsWith(' ') || firstLineBeforeCursor.startsWith('\t') ? 1 : 0) : 0;
        const next = before + newSelected + after;
        const newStart = start + (e.shiftKey ? -removed : 2);
        const newEnd = end + (newSelected.length - selected.length);
        setCode(next);
        requestAnimationFrame(() => { const t = textareaRef.current; if (t) { t.focus(); t.selectionStart = newStart; t.selectionEnd = newEnd; } });
        return;
      }
      if (e.shiftKey) {
        const lineStart = value.lastIndexOf('\n', start - 1) + 1;
        const lineText = value.slice(lineStart, start);
        const remove = lineText.endsWith('  ') ? 2 : lineText.endsWith(' ') ? 1 : 0;
        if (remove) applyEdit(value.slice(0, start - remove) + value.slice(end), start - remove);
        return;
      }
      applyEdit(value.slice(0, start) + '  ' + value.slice(end), start + 2);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const lineStart = value.lastIndexOf('\n', start - 1) + 1;
      const lineEnd = value.indexOf('\n', start) === -1 ? value.length : value.indexOf('\n', start);
      const beforeCursorLine = value.slice(lineStart, start);
      const indent = (beforeCursorLine.match(/^[ \t]*/) || [''])[0];
      const trimmedBefore = beforeCursorLine.trimEnd();
      const extra = (trimmedBefore.endsWith('{') || trimmedBefore.endsWith(':')) ? '  ' : '';
      let newIndent = indent + extra;
      const afterCursor = value.slice(start, lineEnd);
      if (afterCursor.trimStart().startsWith('}')) newIndent = newIndent.slice(0, Math.max(0, newIndent.length - 2));
      applyEdit(value.slice(0, start) + '\n' + newIndent + value.slice(end), start + 1 + newIndent.length);
      return;
    }
    const pairs: Record<string, string> = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'" };
    const closers = [')', ']', '}', '"', "'"];
    if (closers.includes(e.key) && start === end && value[start] === e.key) { e.preventDefault(); applyEdit(value, start + 1); return; }
    if (pairs[e.key] && start === end) {
      if ((e.key === '"' || e.key === "'") && /[A-Za-z0-9_]/.test(value[start - 1] || '')) return;
      if ((e.key === '"' || e.key === "'") && /[A-Za-z0-9_]/.test(value[start] || '')) return;
      e.preventDefault();
      applyEdit(value.slice(0, start) + e.key + pairs[e.key] + value.slice(end), start + 1);
      return;
    }
    if (e.key === 'Backspace' && start === end && start > 0 && start < value.length) {
      const prev = value[start - 1]; const nextCh = value[start];
      if (pairs[prev] === nextCh) { e.preventDefault(); applyEdit(value.slice(0, start - 1) + value.slice(start + 1), start - 1); return; }
    }
  };

  const handleTab = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const ta = e.currentTarget;
      const start = ta.selectionStart; const end = ta.selectionEnd;
      const next = code.slice(0, start) + '  ' + code.slice(end);
      setCode(next);
      requestAnimationFrame(() => { ta.selectionStart = ta.selectionEnd = start + 2; });
    }
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run(); }
  };

  const appendTerminal = useCallback((kind: TermEntry['kind'], text: string) => {
    if (!text) return;
    setTerminalEntries(prev => {
      if (prev.length === 0) return [{ id: entryIdRef.current++, kind, text }];
      const last = prev[prev.length - 1];
      if ((kind === 'system' || kind === 'error') && !last.text.endsWith('\n')) {
        return [...prev.slice(0, -1), { ...last, text: last.text + '\n' }, { id: entryIdRef.current++, kind, text }];
      }
      if (last.kind === kind && !last.text.endsWith('\n')) {
        return [...prev.slice(0, -1), { ...last, text: last.text + text }];
      }
      return [...prev, { id: entryIdRef.current++, kind, text }];
    });
  }, []);

  const applyResult = useCallback((result: ExecResult) => {
    if (result.status === 'error') setErrorLine(parseErrorLine(result.stderr || ''));
    else setErrorLine(null);
    const prevStdout = lastStdoutRef.current;
    const delta = result.stdout.startsWith(prevStdout) ? result.stdout.slice(prevStdout.length) : result.stdout;
    lastStdoutRef.current = result.stdout;
    setOutput(result);
    if (result.status === 'waiting') {
      if (delta) appendTerminal('output', delta);
      setIsWaiting(true);
      setIsRunning(true);
    } else if (result.status === 'success') {
      if (delta) appendTerminal('output', delta);
      appendTerminal('system', 'Program finished\n');
      setIsWaiting(false);
      setIsRunning(false);
    } else {
      if (delta) appendTerminal('output', delta);
      if (result.stderr) appendTerminal('error', result.stderr.endsWith('\n') ? result.stderr : result.stderr + '\n');
      setIsWaiting(false);
      setIsRunning(false);
    }
  }, [appendTerminal]);

  const attemptRun = useCallback(async (session: number, currentLang: Lang, currentCodes: Codes) => {
    const stdin = [...submittedLinesRef.current];
    try {
      if (currentLang === 'javascript') {
        if (!currentCodes.javascript.trim()) { applyResult({ stdout: '', stderr: 'No code to run.', exitCode: 1, timeMs: 0, status: 'error' }); return; }
        setEngineLabel('Engine: Local (JavaScript)');
        applyResult(await runJavaScriptSandboxed(currentCodes.javascript, stdin));
        return;
      }
      const currentCode = currentCodes[currentLang];
      if (!currentCode.trim()) { applyResult({ stdout: '', stderr: 'No code to run.', exitCode: 1, timeMs: 0, status: 'error' }); return; }
      if (isInteractiveCode(currentCode)) {
        setEngineLabel('Engine: Local interpreter (interactive)');
        applyResult(currentLang === 'python' ? runPythonLocal(currentCode, stdin) : runCLike(currentLang, currentCode, stdin));
        return;
      }
      const pistonResult = await runWithPiston(currentLang, currentCode);
      if (terminalSessionRef.current !== session) return;
      if (pistonResult) {
        setEngineLabel('Engine: Real compiler (Piston)');
        applyResult(pistonResult);
        return;
      }
      setEngineLabel('Engine: Local interpreter (fallback - Piston blocked in this preview, will use real compiler when deployed)');
      const localResult = currentLang === 'python' ? runPythonLocal(currentCode, stdin) : runCLike(currentLang, currentCode, stdin);
      if (localResult.status === 'error' && currentLang !== 'python') {
        applyResult({ ...localResult, stderr: (localResult.stderr ? localResult.stderr + '\n' : '') + 'This code needs the real compiler - deploy to Vercel to run it' });
      } else {
        applyResult(localResult);
      }
    } catch (e: any) {
      if (terminalSessionRef.current !== session) return;
      applyResult({ stdout: lastStdoutRef.current, stderr: String(e?.message || e), exitCode: 1, timeMs: 0, status: 'error' });
    }
    void session;
  }, [applyResult]);

  const run = useCallback(async () => {
    if (isRunning) return;
    setErrorLine(null);
    const session = terminalSessionRef.current + 1;
    terminalSessionRef.current = session;
    submittedLinesRef.current = [];
    lastStdoutRef.current = '';
    setTerminalEntries([]);
    setTerminalInput('');
    setIsRunning(true);
    setIsWaiting(false);
    setOutput(null);
    setEngineLabel(null);
    try {
      if (lang === 'html') {
        if (!codes.html.trim()) {
          setOutput({ stdout: '', stderr: 'No code to run.', exitCode: 1, timeMs: 0, status: 'error' });
          appendTerminal('error', 'No code to run.\n');
          setPreviewCode('');
          setHtmlLogs([]);
        } else {
          setPreviewCode(codes.html);
          setHtmlLogs([]);
          setOutput({ stdout: 'Live preview updated.', stderr: '', exitCode: 0, timeMs: 0, status: 'success' });
          appendTerminal('system', 'Live preview updated.\n');
        }
        setIsRunning(false);
        setIsWaiting(false);
      } else {
        await attemptRun(session, lang, codes);
      }
    } catch (e: any) {
      appendTerminal('error', String(e?.message || e) + '\n');
      setIsWaiting(false);
      setIsRunning(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRunning, lang, codes, attemptRun]);

  const submitTerminalInput = useCallback(async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!isWaiting) return;
    const line = terminalInput;
    const session = terminalSessionRef.current;
    setTerminalInput('');
    setHistoryIndex(null);
    draftRef.current = '';
    if (line.trim()) {
      const hist = historyRef.current[lang] ?? [];
      if (hist[hist.length - 1] !== line) historyRef.current[lang] = [...hist, line].slice(-100);
    }
    appendTerminal('input', `> ${line}\n`);
    submittedLinesRef.current = [...submittedLinesRef.current, line];
    setIsWaiting(false);
    await attemptRun(session, lang, codes);
  }, [isWaiting, terminalInput, lang, codes, attemptRun, appendTerminal]);

  const stopProgram = useCallback(() => {
    if (!isRunning && !isWaiting) return;
    terminalSessionRef.current += 1;
    submittedLinesRef.current = [];
    setIsWaiting(false);
    setIsRunning(false);
    setTerminalInput('');
    setHistoryIndex(null);
    appendTerminal('system', 'Program stopped.\n');
    setOutput(prev => prev ? { ...prev, status: 'error', stderr: 'Program stopped.' } : { stdout: '', stderr: 'Program stopped.', exitCode: 1, timeMs: 0, status: 'error' });
  }, [isRunning, isWaiting, appendTerminal]);

  const clearOutput = () => { setOutput(null); setHtmlLogs([]); setEngineLabel(null); setTerminalEntries([]); setTerminalInput(''); setHistoryIndex(null); setIsWaiting(false); setIsRunning(false); submittedLinesRef.current = []; lastStdoutRef.current = ''; terminalSessionRef.current += 1; };
  const clearCode = () => { setCode(''); };

  const switchLanguage = useCallback(async (nextLang: Lang) => {
    if (nextLang === lang) return;
    window.clearTimeout(saveTimerRef.current);
    await persistCode(lang, codes[lang]);
    setLang(nextLang); setOutput(null); setEngineLabel(null); setTerminalEntries([]); setTerminalInput(''); setHistoryIndex(null); draftRef.current = ''; setIsWaiting(false); setIsRunning(false); setErrorLine(null); setCursorLine(0); setBracketPair(null); submittedLinesRef.current = []; lastStdoutRef.current = ''; terminalSessionRef.current += 1;
  }, [lang, codes, persistCode]);

  const clampSplit = (v: number) => Math.min(75, Math.max(30, v));
  const handleDividerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDesktop) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dividerDragRef.current = { startX: e.clientX, startWidth: splitWidth };
    setIsDraggingDivider(true);
  };
  const handleDividerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dividerDragRef.current;
    if (!drag) return;
    const rect = mainRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    setSplitWidth(clampSplit(((e.clientX - rect.left) / rect.width) * 100));
  };
  const handleDividerPointerUp = () => { dividerDragRef.current = null; setIsDraggingDivider(false); };
  const handleTerminalKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if ((e.ctrlKey || e.metaKey) && (e.key === 'c' || e.key === 'C')) { e.preventDefault(); stopProgram(); return; }
    if (e.key === 'Escape' && isWaiting) { e.preventDefault(); stopProgram(); return; }
    if (e.key === 'ArrowUp') {
      const hist = historyRef.current[lang] ?? [];
      if (!hist.length) return;
      e.preventDefault();
      if (historyIndex === null) draftRef.current = terminalInput;
      const nextIdx = historyIndex === null ? hist.length - 1 : Math.max(0, historyIndex - 1);
      setHistoryIndex(nextIdx);
      setTerminalInput(hist[nextIdx]);
      requestAnimationFrame(() => { const el = terminalInputRef.current; if (el) el.selectionStart = el.selectionEnd = el.value.length; });
      return;
    }
    if (e.key === 'ArrowDown') {
      if (historyIndex === null) return;
      const hist = historyRef.current[lang] ?? [];
      e.preventDefault();
      if (historyIndex >= hist.length - 1) { setHistoryIndex(null); setTerminalInput(draftRef.current); }
      else { const nextIdx = historyIndex + 1; setHistoryIndex(nextIdx); setTerminalInput(hist[nextIdx]); }
      return;
    }
  };
  const copyTerminalOutput = () => {
    const text = terminalEntries.map((entry) => entry.text).join('');
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); setOutputCopied(true); window.setTimeout(() => setOutputCopied(false), 1500); } catch { setOutputCopied(false); }
    document.body.removeChild(ta);
  };

  const copyShareLink = () => {
    const currentCode = codes[lang];
    const encoded = encodeBase64Url(currentCode);
    const url = `${window.location.origin}${window.location.pathname}?lang=${encodeURIComponent(lang)}&code=${encoded}`;
    if (currentCode.length > 6000 || url.length > 8000) {
      const message = 'Code too long for link — use Download to save it instead.';
      setOutput({ stdout: '', stderr: message, exitCode: 1, timeMs: 0, status: 'error' });
      appendTerminal('error', message + '\n');
      setHtmlLogs(prev => [...prev.slice(-99), { id: htmlLogIdRef.current++, kind: 'error' as const, text: message }]);
      return;
    }
    const ta = document.createElement('textarea');
    ta.value = url; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); setLinkCopied(true); window.setTimeout(() => setLinkCopied(false), 2000); } catch { setLinkCopied(false); }
    document.body.removeChild(ta);
  };

  const copyCode = () => {
    const ta = document.createElement('textarea');
    ta.value = code; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); setCopied(true); window.setTimeout(() => setCopied(false), 1600); } catch { setCopied(false); }
    document.body.removeChild(ta);
  };
  const downloadCode = () => {
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = langMeta.file; a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 800);
  };



  void output;

  return (
    <div data-safe-area-inset-root style={{ boxSizing: 'border-box', paddingTop: 'var(--safe-area-inset-top)' }} className="flex h-screen min-h-screen flex-col bg-[var(--bg)] text-[var(--text)] overflow-x-clip">
      <header data-safe-area-sticky-top style={{ top: 'var(--safe-area-inset-top)' }} className="z-30 flex min-h-[52px] shrink-0 items-center border-b border-[var(--border)] bg-[var(--surface)]">
        <div className="flex w-full flex-wrap items-center justify-between gap-2 px-3 py-1">
          <div className="flex items-center gap-3 min-w-0">
            
            <div className="min-w-0">
              <div><h1 className="text-[clamp(15px,4vw,19px)] font-bold leading-none tracking-tight whitespace-nowrap [overflow-wrap:anywhere]">CodeRun</h1></div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="font-mono-code truncate text-[13px] font-medium text-[var(--muted)]" aria-live="polite">{langMeta.file}</span>
            {saveStatus !== 'idle' && <span className="shrink-0 text-[12px] text-[var(--muted)]" aria-live="polite">{saveStatus === 'saving' ? 'Saving...' : saveStatus === 'saved' ? 'Saved' : 'Save failed'}</span>}
            <div className="flex flex-wrap items-center gap-2">
              
              <button onClick={copyShareLink} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[13px] font-medium"><Link2 size={15} /> {linkCopied ? 'Link copied' : 'Copy Link'}</button>
              <button onClick={clearOutput} aria-label="Clear output" title="Clear" className="inline-flex items-center gap-1.5 px-2.5 py-2 sm:px-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[13px] font-medium"><Eraser size={15} /><span className="hidden sm:inline">Clear</span></button>
              <button onClick={copyCode} aria-label="Copy code" title={copied ? 'Copied' : 'Copy code'} className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]">{copied ? <Check size={15} /> : <Copy size={15} />}</button>
              {(isRunning || isWaiting) && (
                <button onClick={stopProgram} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[13px] font-semibold">Stop</button>
              )}
              <button onClick={run} disabled={isRunning} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-2)] disabled:opacity-60 text-white text-[13px] font-semibold">
                {isRunning ? <><Loader2 size={16} className="animate-spin" /> {isWaiting ? 'Waiting for input…' : 'Running…'}</> : <><Play size={16} fill="currentColor" /> Run</>}
              </button>
            </div>
          </div>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-row overflow-hidden">
        <nav aria-label="Languages" className="flex w-[60px] shrink-0 flex-col gap-1 overflow-y-auto border-r border-[var(--border)] bg-[var(--surface)] p-2 md:w-[200px]">
          <p className="hidden shrink-0 px-2 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)] md:block">Languages</p>
          {LANGUAGES.map(l => (
            <button key={l.id} onClick={() => { void switchLanguage(l.id); }} aria-current={lang === l.id ? 'page' : undefined} aria-label={l.label} title={l.label} className={`flex shrink-0 items-center justify-center gap-2 rounded-lg px-2 py-2 text-[13px] font-medium md:justify-start md:px-3 ${lang === l.id ? 'bg-[var(--text)] text-[var(--surface)]' : 'text-[var(--text)] hover:bg-[var(--chrome)]'}`}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m8 6-4 6 4 6" /><path d="m16 6 4 6-4 6" /></svg>
              <span className="hidden md:inline">{l.label}</span>
            </button>
          ))}
        </nav>
        <main ref={mainRef} className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
          <section className="flex min-h-0 flex-1 flex-col overflow-hidden" style={isDesktop ? { width: `${splitWidth}%`, flex: '0 0 auto' } : undefined}>
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--editor-bg)]">
              <div className="flex h-8 shrink-0 items-center px-3 text-[12px] font-medium text-white/60">Code</div>
              <div className="flex min-h-0 flex-1">
                <div ref={gutterRef} className="line-nums shrink-0 w-[44px] py-3 pl-2 pr-2 text-right text-white/30 bg-[var(--editor-bg)] overflow-hidden select-none" aria-hidden="true">
                  {Array.from({ length: lineCount }, (_, i) => (
                    <div key={i} style={{ fontWeight: i === cursorLine ? 700 : 400, color: errorLine === i + 1 ? '#fca5a5' : undefined }}>
                      {errorLine === i + 1 ? <span aria-hidden="true" style={{ display: 'inline-block', width: 6, height: 6, borderRadius: 99, background: '#ef4444', marginRight: 4, verticalAlign: 'middle' }} /> : null}{i + 1}
                    </div>
                  ))}
                </div>
                <div className="relative flex-1 min-w-0 overflow-hidden">
                  <pre ref={preRef} aria-hidden="true" className="editor-pre scroll-thin absolute inset-0 m-0 p-3 overflow-auto text-[var(--editor-text)]">{highlightedLines.map((lineTokens, li) => (
                    <div key={li} style={{ background: errorLine === li + 1 ? 'rgba(239,68,68,0.22)' : li === cursorLine ? 'rgba(255,255,255,0.06)' : 'transparent', minHeight: '1.65em' }}>{lineTokens.length ? lineTokens : ' '}</div>
                  ))}</pre>
                  <textarea
                    ref={textareaRef}
                    value={code}
                    onChange={(e) => { setCode(e.target.value); const pos = e.target.selectionStart; setCursorLine(e.target.value.slice(0, pos).split('\n').length - 1); setBracketPair(findMatchingBracket(e.target.value, pos, lang)); }}
                    onScroll={syncScroll}
                    onSelect={updateCursor}
                    onKeyUp={updateCursor}
                    onClick={updateCursor}
                    onKeyDown={handleEditorKeyDown}
                    spellCheck={false}
                    autoCapitalize="off"
                    autoCorrect="off"
                    aria-label={`Code editor for ${langMeta.file}`}
                    className="editor-textarea scroll-thin absolute inset-0 w-full h-full m-0 p-3 resize-none outline-none border-0"
                    placeholder="// Write your code here"
                  />
                </div>
              </div>
            </div>


          </section>

          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize code and output panes"
            aria-valuenow={Math.round(splitWidth)}
            aria-valuemin={30}
            aria-valuemax={75}
            tabIndex={0}
            onPointerDown={handleDividerPointerDown}
            onPointerMove={handleDividerPointerMove}
            onPointerUp={handleDividerPointerUp}
            onPointerCancel={handleDividerPointerUp}
            onDoubleClick={() => setSplitWidth(60)}
            onKeyDown={(e) => { if (e.key === 'ArrowLeft') setSplitWidth((v) => clampSplit(v - 2)); if (e.key === 'ArrowRight') setSplitWidth((v) => clampSplit(v + 2)); }}
            className={`hidden shrink-0 cursor-col-resize touch-none select-none lg:block ${isDraggingDivider ? 'w-[6px] bg-[var(--accent)]' : 'w-[6px] bg-[var(--border)] hover:bg-[var(--accent)]'}`}
          />

          <aside className="flex min-h-0 w-full flex-1 flex-col overflow-hidden border-t border-[var(--border)] bg-[var(--surface)] lg:w-[38%] lg:flex-none lg:border-l lg:border-t-0" style={isDesktop ? { width: `${100 - splitWidth}%`, flex: '0 0 auto' } : undefined}>
            <div className={lang !== 'html' ? 'flex min-h-0 flex-1 flex-col overflow-hidden' : 'hidden'}>
              <div className="flex h-8 shrink-0 items-center justify-between px-3 text-[12px] font-medium">
                <span className="flex items-center gap-1.5">Output <button onClick={copyTerminalOutput} aria-label="Copy output" title={outputCopied ? 'Copied' : 'Copy output'} className="inline-flex items-center justify-center w-6 h-6 rounded-md border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"><Copy size={13} /></button>{outputCopied && <span className="text-[11px] text-[var(--muted)]">Copied</span>}</span>
                {(isRunning || isWaiting) && <button onClick={stopProgram} className="text-[12px] px-2.5 py-1 rounded-md bg-red-600 text-white font-medium">Stop</button>}
              </div>
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-3">
                {engineLabel && <p className="mb-2 text-[11px] text-[var(--muted)]">{engineLabel}</p>}
                {isWaiting && (
                  <p role="status" className="mt-3 flex items-center gap-2 text-[13px] italic text-[var(--muted)]">Waiting for input...<span className="inline-block w-2 h-4 bg-emerald-500 animate-pulse" aria-hidden="true" /></p>
                )}
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--editor-bg)]">
                  <div className="output-pre font-mono-code text-[13px] leading-relaxed text-white p-3 min-h-0 flex-1 overflow-auto whitespace-pre-wrap" aria-live="polite">{terminalEntries.length ? terminalEntries.map((entry) => (<span key={entry.id} style={{ color: entry.kind === 'input' ? '#4ade80' : entry.kind === 'error' ? '#f87171' : entry.kind === 'system' ? '#9ca3af' : '#e6edf3', fontStyle: entry.kind === 'system' ? 'italic' : undefined }}>{entry.text}</span>)) : (<span style={{ color: '#9ca3af', fontStyle: 'italic' }}>{lang === 'html' ? 'HTML preview is below. Press Run to update it.' : 'No output yet. Press Run or Ctrl / Cmd + Enter.'}</span>)}</div>
                  <form onSubmit={submitTerminalInput} className="flex items-center gap-2 border-t border-white/10 bg-[var(--editor-bg-2)] px-3 py-2">
                    <span className="text-emerald-400 font-mono-code text-[14px] font-bold" aria-hidden="true">&gt;</span>
                    <input
                      ref={terminalInputRef}
                      value={terminalInput}
                      onChange={(e) => { setTerminalInput(e.target.value); setHistoryIndex(null); }}
                      onKeyDown={handleTerminalKeyDown}
                      disabled={!isWaiting}
                      aria-label="Terminal input"
                      placeholder={isWaiting ? 'Type a value and press Enter' : 'Run a program to type here'}
                      className="font-mono-code flex-1 min-w-0 bg-transparent text-white text-[13px] outline-none placeholder:text-white/40 disabled:opacity-60"
                    />
                    <button type="submit" disabled={!isWaiting} className="shrink-0 px-3 py-1.5 rounded-md bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white text-[12px] font-semibold">Send</button>
                  </form>
                </div>
              </div>
            </div>

            <div className={lang === 'html' ? 'flex min-h-0 flex-1 flex-col overflow-hidden' : 'hidden'}>
              <div className="flex min-h-[36px] shrink-0 flex-wrap items-center justify-between gap-2 px-3 py-1 text-[12px] font-medium">
                <span>Live Preview</span>
                <div className="flex items-center gap-1" role="group" aria-label="Preview device size">
                  {([['desktop', 'Desktop'], ['tablet', 'Tablet'], ['mobile', 'Mobile']] as const).map(([value, label]) => (
                    <button key={value} onClick={() => setPreviewDevice(value)} aria-pressed={previewDevice === value} className={`rounded-md px-2.5 py-1 text-[12px] font-medium ${previewDevice === value ? 'bg-[var(--text)] text-[var(--surface)]' : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]'}`}>{label}</button>
                  ))}
                </div>
              </div>
              <div className="flex min-h-0 flex-1 justify-center overflow-auto bg-[var(--chrome)] p-3">
                <div className="flex min-h-full w-full flex-col overflow-hidden rounded-lg border border-[var(--border)] bg-white shadow-sm" style={{ width: previewDevice === 'desktop' ? '100%' : previewDevice === 'tablet' ? '768px' : '375px', maxWidth: '100%' }}>
                  <iframe title="Live HTML preview" sandbox="allow-scripts" srcDoc={htmlSrcDoc} className="block min-h-[220px] w-full flex-1 border-0 bg-white" />
                </div>
              </div>
              <div className="flex h-[168px] shrink-0 flex-col border-t border-[var(--border)] p-3">
                <p className="mb-2 text-[12px] font-semibold">Console</p>
                {htmlLogs.length ? <pre className="output-pre font-mono-code min-h-0 flex-1 overflow-auto rounded-xl bg-[var(--editor-bg)] p-3 text-[12px] leading-relaxed">{htmlLogs.map((entry) => (<span key={entry.id} style={{ color: entry.kind === 'error' ? '#f87171' : '#ffffff', display: 'block' }}>{entry.text}</span>))}</pre> : <p className="text-[13px] text-[var(--muted)]">No console output yet.</p>}
              </div>
            </div>
          </aside>
        </main>
      </div>
    </div>
  );
}
