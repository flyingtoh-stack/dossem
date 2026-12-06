// 수식 보이기 · 코드 구문 강조 · 서식 있는 글 붙여넣기 → 마크다운
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { RangeSetBuilder, StateField, type EditorState } from '@codemirror/state';
import { classHighlighter, highlightTree } from '@lezer/highlight';
import type { Parser } from '@lezer/common';
import katex from 'katex';
import TurndownService from 'turndown';
import { parser as jsParser } from '@lezer/javascript';
import { parser as pyParser } from '@lezer/python';
import { parser as rustParser } from '@lezer/rust';
import { parser as cssParser } from '@lezer/css';
import { parser as htmlParser } from '@lezer/html';
import { parser as jsonParser } from '@lezer/json';
import { parser as javaParser } from '@lezer/java';
import { parser as cppParser } from '@lezer/cpp';
import { parser as goParser } from '@lezer/go';

// ---------- 수식 ----------
export function renderMath(tex: string, display: boolean): string {
  return katex.renderToString(tex, { throwOnError: false, displayMode: display, output: 'html' });
}

export class MathWidget extends WidgetType {
  constructor(
    readonly tex: string,
    readonly display: boolean,
  ) {
    super();
  }
  eq(o: MathWidget) {
    return o.tex === this.tex && o.display === this.display;
  }
  toDOM() {
    const el = document.createElement(this.display ? 'div' : 'span');
    el.className = this.display ? 'gb-math-block' : 'gb-math-inline';
    el.innerHTML = renderMath(this.tex, this.display);
    el.title = '눌러서 수식 고치기';
    return el;
  }
  ignoreEvent() {
    return false;
  }
}

/** $$ … $$ 수식 덩어리 (한 줄 또는 여러 줄). 커서가 밖에 있으면 그려서 보인다 */
function mathBlocks(state: EditorState): DecorationSet {
  const b = new RangeSetBuilder<Decoration>();
  const doc = state.doc;
  const sel = state.selection.main;
  let inCode = false;
  for (let n = 1; n <= doc.lines; n++) {
    const line = doc.line(n);
    const t = line.text.trim();
    if (/^(```|~~~)/.test(t)) inCode = !inCode;
    if (inCode || !t.startsWith('$$')) continue;
    let last = line;
    let tex: string;
    if (t.length > 4 && t.endsWith('$$')) tex = t.slice(2, -2);
    else if (t === '$$') {
      let m = n + 1;
      while (m <= doc.lines && doc.line(m).text.trim() !== '$$') m++;
      if (m > doc.lines) continue;
      last = doc.line(m);
      tex = doc.sliceString(doc.line(n + 1).from, doc.line(m - 1).to);
      n = m;
    } else continue;
    const inside = sel.from <= last.to && sel.to >= line.from;
    if (!inside && tex.trim()) b.add(line.from, last.to, Decoration.replace({ widget: new MathWidget(tex.trim(), true), block: true }));
  }
  return b.finish();
}

export const mathView = StateField.define<DecorationSet>({
  create: (s) => mathBlocks(s),
  update(v, tr) {
    return tr.docChanged || tr.selection ? mathBlocks(tr.state) : v;
  },
  provide: (f) => EditorView.decorations.from(f),
});

/** 인쇄(PDF) 화면 안의 수식 그리기 */
export function renderMathIn(root: HTMLElement) {
  root.querySelectorAll<HTMLElement>('.math').forEach((el) => {
    const t = el.textContent ?? '';
    const display = el.classList.contains('display');
    const m = display ? /^\\\[([\s\S]*)\\\]$/.exec(t) : /^\\\(([\s\S]*)\\\)$/.exec(t);
    el.innerHTML = renderMath(m ? m[1] : t, display);
  });
  root.querySelectorAll<HTMLElement>('p').forEach((p) => {
    const t = (p.textContent ?? '').trim();
    if (t.length > 4 && t.startsWith('$$') && t.endsWith('$$')) {
      p.outerHTML = `<div class="math-block">${renderMath(t.slice(2, -2), true)}</div>`;
    }
  });
}

// ---------- 코드 구문 강조 ----------
const ts = jsParser.configure({ dialect: 'ts jsx' });
const LANGS: Record<string, Parser> = {
  js: jsParser.configure({ dialect: 'jsx' }),
  javascript: jsParser.configure({ dialect: 'jsx' }),
  jsx: jsParser.configure({ dialect: 'jsx' }),
  ts,
  typescript: ts,
  tsx: ts,
  py: pyParser,
  python: pyParser,
  rs: rustParser,
  rust: rustParser,
  css: cssParser,
  html: htmlParser,
  xml: htmlParser,
  json: jsonParser,
  java: javaParser,
  c: cppParser,
  cpp: cppParser,
  'c++': cppParser,
  go: goParser,
};
export const codeLanguages = Object.keys(LANGS);

function codeDecos(view: EditorView): DecorationSet {
  const b = new RangeSetBuilder<Decoration>();
  const doc = view.state.doc;
  const { from: vFrom, to: vTo } = view.viewport;
  let n = 1;
  while (n <= doc.lines) {
    const open = doc.line(n);
    const m = /^\s*(```|~~~)\s*([\w+#-]+)?/.exec(open.text);
    if (!m) {
      n++;
      continue;
    }
    let e = n + 1;
    while (e <= doc.lines && !doc.line(e).text.trim().startsWith(m[1])) e++;
    const parser = LANGS[(m[2] ?? '').toLowerCase()];
    if (parser && e > n + 1) {
      const from = doc.line(n + 1).from;
      const to = doc.line(Math.min(e - 1, doc.lines)).to;
      if (to >= vFrom && from <= vTo) {
        const code = doc.sliceString(from, to);
        highlightTree(parser.parse(code), classHighlighter, (a, z, cls) => b.add(from + a, from + z, Decoration.mark({ class: cls })));
      }
    }
    n = e + 1;
  }
  return b.finish();
}

export const codeHighlight = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(v: EditorView) {
      this.decorations = codeDecos(v);
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.viewportChanged) this.decorations = codeDecos(u.view);
    }
  },
  { decorations: (v) => v.decorations },
);

// ---------- 서식 있는 글 → 마크다운 ----------
export interface MarkSet {
  bold: string;
  italic: string;
  mark: string;
  del: string;
}
export const DEFAULT_MARKS: MarkSet = { bold: '**', italic: '_', mark: '::', del: '||' };

export function htmlToMarkdown(html: string, marks: MarkSet = DEFAULT_MARKS): string {
  const td = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-', codeBlockStyle: 'fenced', emDelimiter: marks.italic === '*' ? '*' : '_', strongDelimiter: marks.bold === '__' ? '__' : '**', hr: '----' });
  // 글방에서는 기호 앞에 \ 를 붙이지 않는다 (붙여 넣은 글을 그대로)
  td.escape = (s: string) => s;
  td.remove(['script', 'style', 'meta', 'title']);
  td.addRule('mark', { filter: ['mark'], replacement: (c) => (c.trim() ? `${marks.mark}${c}${marks.mark}` : c) });
  td.addRule('del', { filter: (n) => ['DEL', 'S', 'STRIKE'].includes(n.nodeName), replacement: (c) => (c.trim() ? `${marks.del}${c}${marks.del}` : c) });
  td.addRule('li', {
    filter: 'li',
    replacement: (content, node) => {
      const c = content.replace(/^\n+/, '').replace(/\n+$/, '\n').replace(/\n/gm, '\n  ');
      const parent = node.parentNode as HTMLElement | null;
      let prefix = '- ';
      if (parent?.nodeName === 'OL') {
        const start = Number(parent.getAttribute('start') ?? 1);
        prefix = `${start + Array.prototype.indexOf.call(parent.children, node)}. `;
      }
      return prefix + c + (node.nextSibling && !c.endsWith('\n') ? '\n' : '');
    },
  });
  td.addRule('table', {
    filter: ['table'],
    replacement: (_c, node) => {
      const rows = Array.from((node as HTMLElement).getElementsByTagName('tr')).map((tr) => Array.from(tr.childNodes).filter((c) => c.nodeName === 'TH' || c.nodeName === 'TD').map((c) => (c.textContent ?? '').replace(/\s+/g, ' ').replace(/\|/g, '/').trim()));
      if (!rows.length) return '';
      const w = Math.max(...rows.map((r) => r.length));
      const line = (r: string[]) => `| ${[...r, ...Array(w - r.length).fill('')].join(' | ')} |`;
      return `\n\n${[line(rows[0]), `|${'---|'.repeat(w)}`, ...rows.slice(1).map(line)].join('\n')}\n\n`;
    },
  });
  return td
    .turndown(html)
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 붙여 넣을 HTML이 글자 꾸밈·구조를 담고 있는지 (그냥 글이면 바꾸지 않음) */
export function htmlHasFormatting(html: string): boolean {
  return /<(b|strong|i|em|h[1-6]|ul|ol|li|a\s|table|blockquote|pre|code|mark|del|s|strike|img)\b/i.test(html);
}

/** 내보낸 HTML 속 코드(<pre><code class="language-…">)에 색 — 미리보기·PDF용 */
export function highlightCodeIn(root: HTMLElement) {
  root.querySelectorAll<HTMLElement>('pre code[class*="language-"]').forEach((el) => {
    const lang = /language-([\w+#-]+)/.exec(el.className)?.[1]?.toLowerCase() ?? '';
    const parser = LANGS[lang];
    if (!parser) return;
    const code = el.textContent ?? '';
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    let out = '';
    let pos = 0;
    highlightTree(parser.parse(code), classHighlighter, (a, z, cls) => {
      if (a < pos) return;
      out += esc(code.slice(pos, a)) + `<span class="${cls}">${esc(code.slice(a, z))}</span>`;
      pos = z;
    });
    el.innerHTML = out + esc(code.slice(pos));
  });
}
