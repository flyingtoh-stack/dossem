// 에디터 실시간 마크업: Rust 해석기(WASM)가 준 결과로 꾸민다. 한글 조합 중에는 다시 해석하지 않는다.
import { Decoration, EditorView, ViewPlugin, WidgetType, keymap, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { Prec, RangeSetBuilder, StateEffect, StateField, type EditorState, type Extension } from '@codemirror/state';
import { attachImageTools, floatSide, splitDest, splitLook, type ImgLook } from './imageTools';
import { MathWidget } from './rich';
import init, { analyze, sentences, text_stats } from './wasm/geulbang_markup_wasm.js';

export interface Stats {
  chars: number;
  charsNoSpace: number;
  words: number;
  sentences: number;
  paragraphs: number;
  manuscriptPages: number;
  readingSeconds: number;
}

type BlockKind = { t: string; level?: number; ordered?: boolean; indent?: number; lang?: string };
interface Span {
  k: string;
  s: number;
  e: number;
  ts: number;
  te: number;
  xs: number | null;
  xe: number | null;
}
export interface Line {
  k: BlockKind;
  s: number;
  e: number;
  cs: number;
  i: Span[];
}

let ready = false;
export const wasmReady = init().then(() => {
  ready = true;
});

export function parse(text: string): Line[] {
  return ready ? (JSON.parse(analyze(text)) as Line[]) : [];
}
export function statsOf(text: string): Stats | null {
  return ready ? (JSON.parse(text_stats(text)) as Stats) : null;
}
export function sentenceRanges(line: string): [number, number][] {
  return ready ? (JSON.parse(sentences(line)) as [number, number][]) : [];
}

const LINE_CLASS: Record<string, string> = {
  paragraph: 'gb-p',
  quote: 'gb-quote',
  listItem: 'gb-li',
  divider: 'gb-hr',
  codeFence: 'gb-codeline',
  code: 'gb-codeline',
  codeFenceEnd: 'gb-codeline',
  commentBlock: 'gb-commentblock',
  rawBlock: 'gb-rawblock',
  toc: 'gb-toc',
  tableRow: 'gb-tr',
  tableSep: 'gb-tr gb-tsep',
};

/** 각주는 작은 동그라미 거품으로 (내용은 마우스를 대면 보임) */
class FootnoteWidget extends WidgetType {
  constructor(readonly note: string) {
    super();
  }
  eq(o: FootnoteWidget) {
    return o.note === this.note;
  }
  toDOM() {
    const el = document.createElement('span');
    el.className = 'gb-fn';
    el.textContent = '◉';
    el.title = this.note;
    return el;
  }
  // 눌러서 각주 편집 창을 열 수 있게 (에디터가 이벤트를 받음)
  ignoreEvent() {
    return false;
  }
}

/** 본문 그림 미리보기 (그림 줄 아래) — 누르면 크기·위치 막대, 모서리 끌어 크기, 잡고 끌어 옮기기 */
class ImageWidget extends WidgetType {
  constructor(
    readonly src: string,
    readonly look: ImgLook,
    readonly onEdit?: (el: HTMLElement) => void,
  ) {
    super();
  }
  eq(o: ImageWidget) {
    return o.src === this.src && o.look.w === this.look.w && o.look.a === this.look.a;
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement('span');
    wrap.className = 'gb-imgprev gb-img';
    wrap.dataset.a = this.look.a ?? 'left';
    // 옆으로 글이 흐르는 그림 (v1: 100%보다 작고 왼쪽·오른쪽)
    const fl = floatSide(this.look);
    if (fl) wrap.dataset.float = fl;
    if (this.look.w) {
      wrap.classList.add('sized');
      wrap.style.width = `${this.look.w}%`;
    }
    wrap.title = '누르면 크기·위치 막대 · 잡고 끌면 옮기기 · 아래 모서리를 끌면 크기';
    const img = document.createElement('img');
    img.src = this.src;
    img.alt = '';
    img.draggable = false;
    img.onerror = () => {
      // 원문을 숨기므로, 못 불러오면 자리 표시를 보여 준다 (눌러서 설명…·지우기)
      wrap.classList.add('broken');
      wrap.dataset.missing = `그림을 찾지 못했습니다 — ${decodeURIComponent(this.src.split('/').pop() ?? '')}`;
    };
    wrap.appendChild(img);
    attachImageTools(view, wrap, this.look, imageRangeAt, this.onEdit);
    return wrap;
  }
  // 그림 위 마우스는 그림 도구가 직접 받는다 (에디터 커서가 움직이지 않게)
  ignoreEvent() {
    return true;
  }
}

/** 그림 미리보기 요소 → 그 그림의 원문 범위와 내용 */
function imageRangeAt(view: EditorView, el: HTMLElement) {
  let pos: number;
  try {
    pos = view.posAtDOM(el);
  } catch {
    return null;
  }
  const line = view.state.doc.lineAt(pos);
  const off = pos - line.from;
  const spans = parse(line.text).flatMap((l) => l.i as unknown as Span[]);
  const sp = spans.filter((x) => x.k === 'image' && x.s <= off && x.e >= off).sort((a, b) => Math.abs(a.e - off) - Math.abs(b.e - off))[0];
  if (!sp) return null;
  const extra = sp.xs != null && sp.xe != null ? line.text.slice(sp.xs, sp.xe) : '';
  const [url, title] = splitDest(extra);
  const { look, caption } = splitLook(title);
  return { from: line.from + sp.s, to: line.from + sp.e, alt: line.text.slice(sp.ts, sp.te), url, look, caption };
}

/** 동영상 미리보기 (![](영상.mp4)) */
class VideoWidget extends WidgetType {
  constructor(readonly src: string) {
    super();
  }
  eq(o: VideoWidget) {
    return o.src === this.src;
  }
  toDOM() {
    const wrap = document.createElement('span');
    wrap.className = 'gb-imgprev gb-video';
    const v = document.createElement('video');
    v.src = this.src;
    v.controls = true;
    v.preload = 'metadata';
    wrap.appendChild(v);
    return wrap;
  }
  ignoreEvent() {
    return true;
  }
}

export interface MarkupOptions {
  /** 그림 경로 → 화면에 보일 주소 (없으면 미리보기 안 함) */
  image?(raw: string): string | null;
  /** 그림 막대의 ‘설명…’ → 그림 편집 창 */
  imageEdit?(el: HTMLElement): void;
}

const syntax = Decoration.mark({ class: 'gb-syntax' });
const hang = Decoration.mark({ class: 'gb-syntax gb-hang' });
const hidden = Decoration.replace({});

function build(view: EditorView, lines: Line[], opts: MarkupOptions): DecorationSet {
  const b = new RangeSetBuilder<Decoration>();
  const doc = view.state.doc;
  const sel = view.state.selection.main;
  const len = doc.length;
  const inSel = (s: number, e: number) => sel.from <= e && sel.to >= s;
  for (const ln of lines) {
    if (ln.e > len) break;
    const cls = ln.k.t === 'heading' ? `gb-h gb-h${ln.k.level}` : LINE_CLASS[ln.k.t];
    if (cls) b.add(ln.s, ln.s, Decoration.line({ class: cls }));
    // 줄 머리 기호 (# , > , - …) 흐리게
    // 제목 기호(#)는 글 칸 왼쪽 바깥에 걸쳐 보이게 (본문과 제목의 첫 글자가 나란히)
    if (ln.cs > ln.s && ln.k.t !== 'code') b.add(ln.s, Math.min(ln.cs, ln.e), ln.k.t === 'heading' && ln.cs < ln.e ? hang : syntax);
    // 글자 마크업 (겹치지 않게 앞에서부터)
    const marks: [number, number, Decoration][] = [];
    for (const m of ln.i) {
      const near = inSel(m.s, m.e);
      if (m.k === 'math' && !near && m.te > m.ts) {
        marks.push([m.s, m.e, Decoration.replace({ widget: new MathWidget(doc.sliceString(m.ts, m.te), false) })]);
        continue;
      }
      if (m.k === 'footnote' && !near) {
        marks.push([m.s, m.e, Decoration.replace({ widget: new FootnoteWidget(doc.sliceString(m.ts, m.te)) })]);
        continue;
      }
      if ((m.k === 'link' || m.k === 'annotation') && !near) {
        // 글만 보이고 주소·메모는 숨김
        marks.push([m.s, m.ts, hidden]);
        marks.push([m.ts, m.te, Decoration.mark({ class: `gb-${m.k}`, attributes: m.xs != null && m.xe != null ? { title: doc.sliceString(m.xs, m.xe) } : {} })]);
        marks.push([m.te, m.e, hidden]);
        continue;
      }
      if (m.k === 'insertion' || m.k === 'deletion') {
        // 수정 모드 표시: 기호는 늘 숨기고 넣은 글(초록 밑줄)·지운 글(빨간 줄)만
        marks.push([m.s, m.ts, hidden]);
        if (m.te > m.ts) marks.push([m.ts, m.te, Decoration.mark({ class: `gb-${m.k}`, attributes: { title: m.k === 'insertion' ? '넣은 글 (수정 모드)' : '지운 글 (수정 모드)' } })]);
        marks.push([m.te, m.e, hidden]);
        continue;
      }
      if (m.k === 'image' && opts.image && m.xs != null && m.xe != null) {
        const [raw, title] = splitDest(doc.sliceString(m.xs, m.xe));
        const src = opts.image(raw);
        if (src) {
          // 원문(![](경로 "w=… a=…"))은 숨기고 그림만 (Ulysses처럼). 고치기는 그림을 눌러 ‘설명…’
          marks.push([m.s, m.e, Decoration.replace({ widget: /\.(mp4|m4v|mov|webm)$/i.test(raw) ? new VideoWidget(src) : new ImageWidget(src, splitLook(title).look, opts.imageEdit) })]);
          continue;
        }
      }
      if (m.ts > m.s) marks.push([m.s, m.ts, syntax]);
      if (m.te > m.ts) marks.push([m.ts, m.te, Decoration.mark({ class: `gb-${m.k}` })]);
      if (m.e > m.te) marks.push([m.te, m.e, syntax]);
    }
    marks.sort((x, y) => x[0] - y[0] || x[2].startSide - y[2].startSide || x[1] - y[1]);
    for (const [s, e, d] of marks) if ((e > s || (e === s && d.spec.widget)) && e <= len) b.add(s, e, d);
  }
  return b.finish();
}

const setLines = StateEffect.define<Line[]>();
const linesStore = StateField.define<Line[]>({
  create: () => [],
  update(v, tr) {
    for (const e of tr.effects) if (e.is(setLines)) return e.value;
    return v;
  },
});

/** 실시간 마크업 플러그인 */
export function liveMarkup(onStats: (s: Stats | null, lines: Line[], text: string) => void, opts: MarkupOptions = {}): Extension {
  const plugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      lines: Line[];
      constructor(view: EditorView) {
        this.lines = parse(view.state.doc.toString());
        this.decorations = build(view, this.lines, opts);
        onStats(statsOf(view.state.doc.toString()), this.lines, view.state.doc.toString());
        if (!ready) void wasmReady.then(() => view.dispatch({ effects: setLines.of(parse(view.state.doc.toString())) }));
      }
      stale = false;
      update(u: ViewUpdate) {
        const forced = u.transactions.some((t) => t.effects.some((e) => e.is(setLines)));
        // 한글 조합 중에는 다시 해석하지 않음 (조합이 끝나면 한 번에).
        // 그동안 꾸밈 위치는 글자 변화에 맞춰 옮겨 두어 엉뚱한 곳이 굵게 보이지 않게 한다.
        // 조합 중에는 꾸밈을 전혀 건드리지 않는다 (0.20.1까지와 같게 — 맥 한글 입력기에서
        // 조합 중 꾸밈이 바뀌면 화면과 글이 한 칸 어긋나 "Invalid position" 오류가 났다)
        if (u.view.composing && !forced) {
          if (u.docChanged) this.stale = true;
          return;
        }
        if (this.stale && !u.docChanged && !forced) {
          // 조합이 끝난 뒤 첫 갱신: 미뤄 둔 해석
          this.stale = false;
          const text = u.state.doc.toString();
          this.lines = parse(text);
          onStats(statsOf(text), this.lines, text);
          this.decorations = build(u.view, this.lines, opts);
          return;
        }
        this.stale = false;
        if (u.docChanged || forced) {
          const text = u.state.doc.toString();
          this.lines = parse(text);
          onStats(statsOf(text), this.lines, text);
        }
        // 커서가 링크·각주 안으로 들어가면 숨긴 부분을 보여 주므로 선택이 바뀌어도 다시 꾸민다
        if (u.docChanged || forced || u.selectionSet) this.decorations = build(u.view, this.lines, opts);
      }
    },
    { decorations: (v) => v.decorations },
  );
  // 조합이 끝난 바로 그때 에디터를 바꾸면(맥 한글: 다음 글자 조합이 곧바로 시작) 위치가 어긋나
  // "Invalid position" 오류가 났다(0.20.2) → 조합 끝 직후에는 손대지 않고, 다음 갱신 때 미뤄 둔 해석을 한다.
  return [linesStore, plugin];
}

/** 지금 글을 다시 해석해 꾸밈을 새로 (도구 막대 마크업 뒤 등) */
export function reparseNow(view: EditorView) {
  view.dispatch({ effects: setLines.of(parse(view.state.doc.toString())) });
}

// ---------- 표: 커서가 밖에 있으면 칸으로 보이고, 들어가면 원문(| 칸 |) ----------
const isRow = (s: string) => {
  const t = s.trim();
  return t.length >= 3 && t.startsWith('|') && t.endsWith('|');
};
const isSep = (s: string) => isRow(s) && s.includes('-') && /^[\s|:\-]+$/.test(s);

/** 표 줄의 칸들 (`\|`는 칸 나눔 아님) */
export function rowCells(line: string): string[] {
  let t = line.trim();
  if (t.startsWith('|')) t = t.slice(1);
  if (t.endsWith('|') && !t.endsWith('\\|')) t = t.slice(0, -1);
  const out: string[] = [];
  let cur = '';
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '\\' && t[i + 1] === '|') {
      cur += '|';
      i++;
    } else if (t[i] === '|') {
      out.push(cur.trim());
      cur = '';
    } else cur += t[i];
  }
  out.push(cur.trim());
  return out;
}

const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** 칸 글의 굵게·기울임·표시·코드만 간단히 */
const cellHtml = (s: string) =>
  escHtml(s)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^\w])_(.+?)_(?!\w)/g, '$1<i>$2</i>')
    .replace(/::(.+?)::/g, '<mark>$1</mark>')
    .replace(/`(.+?)`/g, '<code>$1</code>')
    .replace(/\+\+(.+?)\+\+/g, '')
    .replace(/\|\|(.+?)\|\|/g, '<s>$1</s>')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '<u>$1</u>');

class TableWidget extends WidgetType {
  constructor(
    readonly src: string,
    readonly from: number,
  ) {
    super();
  }
  eq(o: TableWidget) {
    return o.src === this.src && o.from === this.from;
  }
  toDOM(view: EditorView) {
    const lines = this.src.split('\n');
    const head = lines.length > 1 && isSep(lines[1]);
    const aligns = head
      ? rowCells(lines[1]).map((c) => (c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : c.startsWith(':') ? 'left' : ''))
      : [];
    const wrap = document.createElement('div');
    wrap.className = 'gb-table';
    wrap.title = '눌러서 고치기';
    const table = document.createElement('table');
    let off = this.from;
    lines.forEach((l, i) => {
      const at = off;
      off += l.length + 1;
      if (isSep(l)) return;
      const tr = document.createElement('tr');
      rowCells(l).forEach((c, k) => {
        const td = document.createElement(head && i === 0 ? 'th' : 'td');
        td.innerHTML = cellHtml(c) || '&nbsp;';
        if (aligns[k]) td.style.textAlign = aligns[k];
        tr.appendChild(td);
      });
      tr.addEventListener('mousedown', (e) => {
        e.preventDefault();
        // 누른 칸의 글 자리로 커서 (원문이 보이게)
        const cell = (e.target as HTMLElement).closest('td,th');
        const idx = cell ? [...tr.children].indexOf(cell) : 0;
        let p = l.indexOf('|') + 1;
        for (let n = 0; n < idx; n++) p = l.indexOf('|', p) + 1 || p;
        while (l[p] === ' ') p++;
        view.dispatch({ selection: { anchor: Math.min(at + p, view.state.doc.length) } });
        view.focus();
      });
      table.appendChild(tr);
    });
    wrap.appendChild(table);
    return wrap;
  }
  ignoreEvent() {
    return false;
  }
}

function tableDecos(state: EditorState): DecorationSet {
  const b = new RangeSetBuilder<Decoration>();
  const doc = state.doc;
  const sel = state.selection.main;
  let n = 1;
  while (n <= doc.lines) {
    const first = doc.line(n);
    if (!isRow(first.text)) {
      n++;
      continue;
    }
    let last = first;
    while (last.number < doc.lines && isRow(doc.line(last.number + 1).text)) last = doc.line(last.number + 1);
    const inside = sel.from <= last.to && sel.to >= first.from;
    if (!inside && last.number > first.number) b.add(first.from, last.to, Decoration.replace({ widget: new TableWidget(doc.sliceString(first.from, last.to), first.from), block: true }));
    // 표 바로 아래 `: 제목` 줄 → 표 제목 (가운데·작게)
    if (last.number < doc.lines) {
      const cap = doc.line(last.number + 1);
      const m = /^\s*(: |표: )\S/.exec(cap.text);
      if (m) {
        b.add(cap.from, cap.from, Decoration.line({ class: 'gb-tcaption' }));
        b.add(cap.from, cap.from + m[0].length - 1, Decoration.mark({ class: 'gb-syntax' }));
      }
    }
    n = last.number + 1;
  }
  return b.finish();
}

/** 표를 칸으로 보여 주기 (두 줄 이상 이어진 | 줄) */
export const tableView = StateField.define<DecorationSet>({
  create: (s) => tableDecos(s),
  update(v, tr) {
    return tr.docChanged || tr.selection ? tableDecos(tr.state) : v;
  },
  provide: (f) => EditorView.decorations.from(f),
});

/** ↑·↓로 표에 들어가기 (칸 그림은 한 덩어리라 그냥 두면 건너뜀) */
export const tableArrows: Extension = Prec.high(keymap.of([
  { key: 'ArrowUp', run: (v) => enterTable(v, -1) },
  { key: 'ArrowDown', run: (v) => enterTable(v, 1) },
]));

function enterTable(view: EditorView, dir: 1 | -1): boolean {
  const { state } = view;
  const sel = state.selection.main;
  if (!sel.empty) return false;
  const line = state.doc.lineAt(sel.head);
  if (isRow(line.text)) return false;
  const n = line.number + dir;
  if (n < 1 || n > state.doc.lines) return false;
  const target = state.doc.line(n);
  if (!isRow(target.text)) return false;
  const col = Math.min(sel.head - line.from, target.length);
  view.dispatch({ selection: { anchor: target.from + col }, scrollIntoView: true });
  return true;
}

/** 새 표 틀 */
export const TABLE_TEMPLATE = '| 제목 | 제목 |\n|---|---|\n| 내용 | 내용 |\n';

// ---------- 고른 글 안의 빈칸을 점(·)으로 (글자는 그대로 보이게) ----------
const selSpace = Decoration.mark({ class: 'gb-selws' });
export const selectionSpaces: Extension = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet = Decoration.none;
    update(u: ViewUpdate) {
      if (!(u.selectionSet || u.docChanged)) return;
      if (u.view.composing) return;
      const b = new RangeSetBuilder<Decoration>();
      const sel = u.state.selection.main;
      if (!sel.empty && sel.to - sel.from < 20000) {
        const text = u.state.sliceDoc(sel.from, sel.to);
        for (let i = 0; i < text.length; i++) if (text[i] === ' ') b.add(sel.from + i, sel.from + i + 1, selSpace);
      }
      this.decorations = b.finish();
    }
  },
  { decorations: (v) => v.decorations },
);

// ---------- 집중 기능 ----------
export type Highlight = 'off' | 'line' | 'sentence' | 'paragraph';
export type Fixed = 'off' | 'top' | 'middle' | 'bottom' | 'variable';

const dim = Decoration.mark({ class: 'gb-dim' });
const lineMarker = Decoration.line({ class: 'gb-current' });

/** 현재 줄 표시 + 강조(줄·문장·문단만 또렷하게) */
export function focusMode(getHighlight: () => Highlight, getMarker: () => boolean): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet = Decoration.none;
      constructor(view: EditorView) {
        this.decorations = this.make(view);
      }
      update(u: ViewUpdate) {
        if (u.docChanged || u.selectionSet || u.viewportChanged || u.transactions.length) this.decorations = this.make(u.view);
      }
      make(view: EditorView): DecorationSet {
        const b = new RangeSetBuilder<Decoration>();
        const doc = view.state.doc;
        const head = view.state.selection.main.head;
        const line = doc.lineAt(head);
        const mode = getHighlight();
        let keepFrom = line.from;
        let keepTo = line.to;
        if (mode === 'paragraph') {
          // 빈 줄로 나뉜 문단 (한 줄 문단이면 그 줄)
          let a = line.number;
          let z = line.number;
          while (a > 1 && doc.line(a - 1).text.trim()) a--;
          while (z < doc.lines && doc.line(z + 1).text.trim()) z++;
          keepFrom = doc.line(a).from;
          keepTo = doc.line(z).to;
        } else if (mode === 'sentence') {
          const off = head - line.from;
          const r = sentenceRanges(line.text).find(([s, e]) => off >= s && off <= e);
          if (r) {
            keepFrom = line.from + r[0];
            keepTo = line.from + r[1];
          }
        }
        if (getMarker()) b.add(line.from, line.from, lineMarker);
        // 커서가 빈 줄에 있으면 흐리게 하지 않는다 (글 전체가 흐려져 안 보이던 문제)
        if (mode !== 'off' && doc.length > 0 && line.text.trim()) {
          // 범위를 줄 꾸밈과 겹치지 않게 차례로
          const ranges: [number, number][] = [];
          if (keepFrom > 0) ranges.push([0, keepFrom]);
          if (keepTo < doc.length) ranges.push([keepTo, doc.length]);
          const out = new RangeSetBuilder<Decoration>();
          if (getMarker()) out.add(line.from, line.from, lineMarker);
          for (const [s, e] of ranges) if (e > s) out.add(s, e, dim);
          return out.finish();
        }
        return b.finish();
      }
    },
    { decorations: (v) => v.decorations },
  );
}

/** 고정 스크롤(타이프라이터): 지금 줄을 화면 위·가운데·아래에. ‘자유’는 쓸 때만 고정 */
function scrollerOf(view: EditorView): HTMLElement {
  // ‘본문 전체’(붙여 보기)에서는 에디터 바깥 상자가 스크롤된다
  const sc = view.scrollDOM;
  if (sc.scrollHeight > sc.clientHeight + 1) return sc;
  return (view.dom.closest('.glue') as HTMLElement | null) ?? sc;
}
function placeLine(view: EditorView, mode: Fixed, smooth = false) {
  if (mode === 'off') return;
  const head = view.state.selection.main.head;
  const ratio = mode === 'top' ? 0.25 : mode === 'bottom' ? 0.72 : 0.5;
  requestAnimationFrame(() => {
    const coords = view.coordsAtPos(head);
    if (!coords) return;
    const sc = scrollerOf(view);
    const rect = sc.getBoundingClientRect();
    const target = rect.top + sc.clientHeight * ratio;
    const dy = coords.top - target;
    if (Math.abs(dy) < 1) return;
    if (smooth) sc.scrollTo({ top: sc.scrollTop + dy, behavior: 'smooth' });
    else sc.scrollTop += dy;
  });
}
export function fixedScroll(get: () => Fixed): Extension {
  const mode0 = get();
  return [
    // 위·아래에 여백을 두어 글 처음·끝에서도 지금 줄이 정한 자리에 오게 (Ulysses처럼)
    EditorView.editorAttributes.of({ class: mode0 === 'off' ? '' : `gb-tw gb-tw-${mode0}` }),
    // 켜는 순간 지금 줄을 바로 그 자리로
    ViewPlugin.define((view) => {
      if (mode0 !== 'off') setTimeout(() => placeLine(view, get(), true), 30);
      return {};
    }),
    EditorView.updateListener.of((u) => {
      const mode = get();
      if (mode === 'off') return;
      if (!(u.docChanged || (u.selectionSet && mode !== 'variable'))) return;
      if (u.view.composing && !u.docChanged) return;
      placeLine(u.view, mode);
    }),
  ];
}

/** ⌘(Ctrl)+클릭으로 링크 열기 — [글](주소) 또는 맨 주소. 글방 안 링크(시트·.md)도 넘긴다 */
export function linkClick(onOpen: (url: string) => void): Extension {
  return EditorView.domEventHandlers({
    mousedown(e, view) {
      if (!(e.metaKey || e.ctrlKey)) return false;
      const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
      if (pos == null) return false;
      const line = view.state.doc.lineAt(pos);
      const off = pos - line.from;
      const re = /\[[^\]]*\]\(([^)\s]+)[^)]*\)|(https?:\/\/[^\s)]+)/g;
      for (let m = re.exec(line.text); m; m = re.exec(line.text)) {
        if (off >= m.index && off <= m.index + m[0].length) {
          const url = m[1] ?? m[2];
          if (url) {
            e.preventDefault();
            onOpen(url);
            return true;
          }
        }
      }
      return false;
    },
  });
}


// ---------- 한글 조합 중 파란 밑줄 (Ulysses처럼) ----------
// 에디터 상태·꾸밈은 전혀 건드리지 않는다. 브라우저가 실제로 보여 주는 조합 중 글자(DOM)의 위치를 재서
// 화면 맨 위 투명 판에 파란 줄만 그린다 — 맥 한글 입력기와 부딪히지 않게.
class ComposeLine {
  box: HTMLDivElement;
  data = '';
  on = false;
  raf = 0;
  off: (() => void)[] = [];
  constructor(readonly view: EditorView) {
    this.box = document.createElement('div');
    this.box.className = 'gb-compose-box';
    document.body.appendChild(this.box);
    const el = view.contentDOM;
    const add = (t: string, f: (e: Event) => void) => {
      el.addEventListener(t, f, true);
      this.off.push(() => el.removeEventListener(t, f, true));
    };
    add('compositionstart', () => {
      this.on = true;
      this.data = '';
      this.loop();
    });
    add('compositionupdate', (e) => {
      this.on = true;
      this.data = (e as CompositionEvent).data ?? '';
      this.loop();
    });
    add('compositionend', () => this.stop());
    add('blur', () => this.stop());
  }
  loop() {
    if (this.raf) return;
    const tick = () => {
      this.raf = 0;
      if (!this.on) return this.clear();
      this.draw();
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }
  stop() {
    this.on = false;
    this.data = '';
    this.clear();
  }
  clear() {
    if (this.box.firstChild) this.box.replaceChildren();
  }
  /** 조합 중 글자의 화면 위치 */
  rects(): DOMRect[] {
    const sel = document.getSelection();
    if (!sel || !sel.focusNode || !this.view.contentDOM.contains(sel.focusNode)) return [];
    if (!sel.isCollapsed && sel.rangeCount) return [...sel.getRangeAt(0).getClientRects()];
    const n = this.data.length;
    if (!n) return [];
    let node: Node | null = sel.focusNode;
    let off = sel.focusOffset;
    if (node.nodeType !== Node.TEXT_NODE) {
      // 요소 안 위치면 바로 앞 글자 마디의 끝으로
      let c: Node | null = node.childNodes[off - 1] ?? null;
      while (c && c.nodeType !== Node.TEXT_NODE) c = c.lastChild;
      if (!c) return [];
      node = c;
      off = (c as Text).data.length;
    }
    const t = (node as Text).data;
    let start = off - n;
    if (start < 0 || t.slice(start, off) !== this.data) {
      const i = t.lastIndexOf(this.data, off);
      start = i >= 0 ? i : Math.max(0, off - n);
    }
    const r = document.createRange();
    r.setStart(node, start);
    r.setEnd(node, Math.min(t.length, start + n));
    return [...r.getClientRects()];
  }
  draw() {
    const rs = this.rects().filter((r) => r.width > 0);
    const kids = rs.map((r) => {
      const d = document.createElement('div');
      d.style.cssText = `left:${r.left}px;top:${r.bottom - 1}px;width:${r.width}px`;
      return d;
    });
    this.box.replaceChildren(...kids);
  }
  destroy() {
    cancelAnimationFrame(this.raf);
    for (const f of this.off) f();
    this.box.remove();
  }
}
export const composeUnderline: Extension = ViewPlugin.fromClass(ComposeLine);
