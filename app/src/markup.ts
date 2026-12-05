// 에디터 실시간 마크업: Rust 해석기(WASM)가 준 결과로 꾸민다. 한글 조합 중에는 다시 해석하지 않는다.
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { RangeSetBuilder, StateEffect, StateField, type Extension } from '@codemirror/state';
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
}

/** 본문 그림 미리보기 (그림 줄 아래) */
class ImageWidget extends WidgetType {
  constructor(readonly src: string) {
    super();
  }
  eq(o: ImageWidget) {
    return o.src === this.src;
  }
  toDOM() {
    const wrap = document.createElement('span');
    wrap.className = 'gb-imgprev';
    const img = document.createElement('img');
    img.src = this.src;
    img.alt = '';
    img.onerror = () => wrap.classList.add('broken');
    wrap.appendChild(img);
    return wrap;
  }
  ignoreEvent() {
    return false;
  }
}

export interface MarkupOptions {
  /** 그림 경로 → 화면에 보일 주소 (없으면 미리보기 안 함) */
  image?(raw: string): string | null;
}

const syntax = Decoration.mark({ class: 'gb-syntax' });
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
    if (ln.cs > ln.s && ln.k.t !== 'code') b.add(ln.s, Math.min(ln.cs, ln.e), syntax);
    // 글자 마크업 (겹치지 않게 앞에서부터)
    const marks: [number, number, Decoration][] = [];
    for (const m of ln.i) {
      const near = inSel(m.s, m.e);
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
      if (m.k === 'image' && opts.image && m.xs != null && m.xe != null) {
        const raw = doc.sliceString(m.xs, m.xe).split(' "')[0].trim();
        const src = opts.image(raw);
        if (src) marks.push([m.e, m.e, Decoration.widget({ widget: new ImageWidget(src), side: 1 })]);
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
      update(u: ViewUpdate) {
        const forced = u.transactions.some((t) => t.effects.some((e) => e.is(setLines)));
        // 한글 조합 중에는 다시 해석하지 않음 (조합이 끝나면 한 번에)
        if (u.view.composing && !forced) return;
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
  return [linesStore, plugin];
}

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
        if (mode !== 'off' && doc.length > 0) {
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
export function fixedScroll(get: () => Fixed): Extension {
  return EditorView.updateListener.of((u) => {
    const mode = get();
    if (mode === 'off') return;
    if (!(u.docChanged || (u.selectionSet && mode !== 'variable'))) return;
    if (u.view.composing && !u.docChanged) return;
    const head = u.state.selection.main.head;
    const ratio = mode === 'top' ? 0.25 : mode === 'bottom' ? 0.72 : 0.5;
    requestAnimationFrame(() => {
      const coords = u.view.coordsAtPos(head);
      const sc = u.view.scrollDOM;
      if (!coords) return;
      const rect = sc.getBoundingClientRect();
      const target = rect.top + sc.clientHeight * ratio;
      sc.scrollTop += coords.top - target;
    });
  });
}

/** ⌘(Ctrl)+클릭으로 링크 열기 — [글](주소) 또는 맨 주소 */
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
          if (/^https?:|^mailto:/.test(url)) {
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
