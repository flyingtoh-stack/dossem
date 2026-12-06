// 에디터: CodeMirror 6 + 실시간 마크업(Rust WASM) + 집중 기능 + 자동 저장(한글 조합 중에는 미룸)
import { useEffect, useImperativeHandle, useRef, useState, type Ref, type MouseEvent as RMouseEvent } from 'react';
import { BubblePop, bubbleAt, type BubbleInfo } from './Bubble';
import { revisionMode, resolveSpans, spanAtCursor, stepSpan } from './revision';
import { EditorState, Compartment, type Extension } from '@codemirror/state';
import { EditorView, keymap, drawSelection, placeholder } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { searchKeymap, search, openSearchPanel } from '@codemirror/search';
import { parse, reparseNow, composeUnderline, liveMarkup, focusMode, fixedScroll, linkClick, tableView, tableArrows, selectionSpaces, type Highlight, type Fixed, type Stats, type Line } from './markup';
import { paragraphNumbers } from './paragraphs';
import { imageBothLayout } from './imageBoth';
import { codeHighlight, htmlHasFormatting, htmlToMarkdown, mathView, type MarkSet } from './rich';

export interface EditorPrefs {
  highlight: Highlight;
  marker: boolean;
  fixed: Fixed;
  /** 서식 있는 글을 붙여 넣으면 마크다운으로 */
  pasteMd?: boolean;
  /** 굵게·기울임·하이라이트·지움 표시 */
  marks?: MarkSet;
  /** 문단 번호 (왼쪽 여백) */
  paraNumbers?: boolean;
}

export interface EditorHandle {
  wrap(before: string, after?: string): void;
  insert(text: string): void;
  /** 화면 좌표(x,y) 자리의 줄 앞·뒤에 넣기 (끌어 놓은 그림). 에디터 밖이면 false */
  insertAt(x: number, y: number, text: string): boolean;
  goto(pos: number): void;
  focus(): void;
  flush(): Promise<void>;
  /** 커서가 있는 줄 글 */
  currentLine(): string;
  /** 표: 줄·열 넣기·지우기 */
  tableOp(op: 'rowBelow' | 'colRight' | 'delRow' | 'delCol' | 'caption'): boolean;
  text(): string;
  /** 고른 글 (없으면 빈 글, 자리는 커서) */
  selection(): { from: number; to: number; text: string };
  /** 커서가 있는 문단(줄) */
  paragraph(): { from: number; to: number; text: string };
  /** 링크 (⌘K): 링크 편집 창을 연다 — 링크 안이면 그 링크, 아니면 고른 글(또는 커서 낱말)로 새 링크 */
  link(): void;
  /** 수정 모드: 다음·이전 고친 곳 */
  revStep(dir: 1 | -1): boolean;
  /** 수정 모드: 받기(true)·버리기(false) — all이면 전부, 아니면 커서 자리 것. 처리한 수 */
  revResolve(accept: boolean, all: boolean): number;
  /** 문단 마크업(제목·인용·목록…)을 고른 줄들의 맨 앞에 — 같은 것이면 풀기 (Ulysses 방식) */
  lineFormat(prefix: string): void;
  /** 커서 앞 글 (최대 n자) */
  before(n: number): string;
  replaceRange(from: number, to: number, text: string): void;
  /** 글에서 처음 나오는 것을 바꾸기 / 고르기 */
  replaceFirst(find: string, to: string): boolean;
  selectFirst(find: string): boolean;
  /** 찾기·바꾸기 칸 열기 */
  openFind(): void;
}

interface Props {
  path: string;
  text: string;
  prefs: EditorPrefs;
  onSave(path: string, text: string): Promise<void>;
  onStats(s: Stats | null, lines: Line[], text: string): void;
  onCursor(pos: number): void;
  /** 그림 경로 → 화면 주소 */
  imageSrc?(raw: string): string | null;
  onOpenUrl?(url: string): void;
  /** 고른 글이 있는지 (마크업 막대) */
  onSelection?(has: boolean): void;
  /** 고른 글 (없으면 빈 글) — 대시보드 ‘고른 글 / 전체’ 통계 */
  onSelectionText?(text: string): void;
  /** 글자를 쳤을 때 (도구 막대 숨기기) */
  onTyping?(): void;
  /** 붙여 넣은 그림 저장 → 본문에 넣을 경로 (못 하면 null) */
  onPasteImage?(file: File): Promise<string | null>;
  /** 열 때 에디터로 초점을 옮길지 (목록에서 고를 때는 목록에 둠) */
  focusOnOpen?(): boolean;
  /** 수정 모드 (고친 곳을 표시로 남김) */
  revision?: boolean;
  handle?: Ref<EditorHandle>;
}

const tableLine = (s: string) => {
  const x = s.trim();
  return x.length >= 2 && x.startsWith('|') && x.endsWith('|');
};

/** 표 안에서 Tab·⇧Tab: 다음·앞 칸으로 (끝 칸에서 Tab이면 새 줄) */
function tableTab(dir: 1 | -1) {
  return (view: EditorView): boolean => {
    const { state } = view;
    const sel = state.selection.main;
    const line = state.doc.lineAt(sel.head);
    if (!tableLine(line.text)) return false;
    const off = sel.head - line.from;
    const pipes: number[] = [];
    for (let i = 0; i < line.text.length; i++) if (line.text[i] === '|' && line.text[i - 1] !== '\\') pipes.push(i);
    const cur = pipes.filter((p) => p < off).length - 1; // 지금 칸 번호
    const target = cur + dir;
    const go = (ln: typeof line, idx: number) => {
      const ps: number[] = [];
      for (let i = 0; i < ln.text.length; i++) if (ln.text[i] === '|' && ln.text[i - 1] !== '\\') ps.push(i);
      if (idx < 0 || idx >= ps.length - 1) return false;
      let a = ps[idx] + 1;
      let b = ps[idx + 1];
      while (a < b && ln.text[a] === ' ') a++;
      while (b > a && ln.text[b - 1] === ' ') b--;
      if (a === b) a = b = Math.min(ps[idx] + 2, ps[idx + 1]); // 빈 칸: 앞 빈칸 하나 뒤
      view.dispatch({ selection: { anchor: ln.from + a, head: ln.from + b }, scrollIntoView: true });
      return true;
    };
    if (go(line, target)) return true;
    // 줄 끝·처음을 넘으면 다음·앞 줄 (구분 줄은 건너뜀)
    let n = line.number + dir;
    while (n >= 1 && n <= state.doc.lines) {
      const ln = state.doc.line(n);
      if (!tableLine(ln.text)) break;
      if (!/^[\s|:\-]+$/.test(ln.text)) {
        const cnt = ln.text.split('|').length - 3;
        return go(ln, dir === 1 ? 0 : Math.max(0, cnt));
      }
      n += dir;
    }
    if (dir === 1) return tableEnter(view, true);
    return true;
  };
}

/** 표 안에서 ⏎ (Ulysses 방식)
 *  - 머리 줄에서: 구분 줄(|---|)과 빈 줄을 함께 넣고 첫 칸으로
 *  - 내용 줄에서(커서가 어디 있든): 같은 칸 수의 새 줄을 아래에 넣고 첫 칸으로
 *  - 빈 줄에서: 그 빈 줄을 지우고 표 밖 새 문단으로 (표에서 빠져나오기) */
function tableEnter(view: EditorView, force = false): boolean {
  const { state } = view;
  const sel = state.selection.main;
  const line = state.doc.lineAt(sel.head);
  if (!tableLine(line.text)) return false;
  const isSepLine = (t: string) => /^[\s|:\-]+$/.test(t) && t.includes('-');
  if (isSepLine(line.text)) return false;
  const cells = Math.max(1, rowCellCount(line.text));
  const empty = line.text.trim().replace(/\\\|/g, 'x').split('|').slice(1, -1).every((c) => !c.trim());
  // (Tab으로 넘어온 것은 빠져나가지 않고 새 줄만)
  if (empty && !force) {
    // 빈 줄 지우고 표 아래 빈 문단
    const prev = line.number > 1 ? state.doc.line(line.number - 1) : null;
    const from = prev ? prev.to : line.from;
    view.dispatch({ changes: { from, to: line.to, insert: '\n\n' }, selection: { anchor: from + 2 }, scrollIntoView: true });
    return true;
  }
  const prev = line.number > 1 ? state.doc.line(line.number - 1).text : '';
  const next = line.number < state.doc.lines ? state.doc.line(line.number + 1).text : '';
  const header = !tableLine(prev) && !isSepLine(next);
  const sepRow = `\n|${'---|'.repeat(cells)}`;
  const row = `\n|${'  |'.repeat(cells)}`;
  const ins = header ? sepRow + row : row;
  const at = line.to + ins.length - row.length + 3;
  view.dispatch({ changes: { from: line.to, insert: ins }, selection: { anchor: at }, scrollIntoView: true });
  return true;
}

/** 표 줄의 칸 수 (`\|`는 칸 나눔 아님) */
function rowCellCount(t: string): number {
  return t.trim().replace(/\\\|/g, 'x').split('|').length - 2;
}

/** 한글 조합 중이면 끝낸다 (맥: 마지막 글자가 조합 중으로 남아 있으면 도구 막대 마크업이 덮이거나 안 보임) */
function endCompose(v: EditorView) {
  if (!v.composing) return;
  v.contentDOM.blur();
  v.focus();
}

/** 목록 이어 쓰기: 목록 줄에서 ⏎ 하면 같은 기호로 다음 줄, 빈 항목에서 ⏎ 하면 목록 끝 */
function continueList(view: EditorView): boolean {
  const { state } = view;
  const sel = state.selection.main;
  if (!sel.empty) return false;
  const line = state.doc.lineAt(sel.head);
  const m = /^(\s*)([-*+]|\d+\.)\s(.*)$/.exec(line.text);
  if (!m) return false;
  if (!m[3].trim()) {
    view.dispatch({ changes: { from: line.from, to: line.to, insert: '' } });
    return true;
  }
  const marker = /\d+\./.test(m[2]) ? `${parseInt(m[2], 10) + 1}.` : m[2];
  const ins = `\n${m[1]}${marker} `;
  view.dispatch({ changes: { from: sel.head, insert: ins }, selection: { anchor: sel.head + ins.length }, scrollIntoView: true });
  return true;
}

export function Editor({ path, text, prefs, onSave, onStats, onCursor, imageSrc, onOpenUrl, onSelection, onSelectionText, onTyping, onPasteImage, focusOnOpen, revision, handle }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const focusComp = useRef(new Compartment());
  const revComp = useRef(new Compartment());
  const revRef = useRef(!!revision);
  revRef.current = !!revision;
  const pending = useRef<{ timer: number; path: string } | null>(null);
  const saveRef = useRef(onSave);
  saveRef.current = onSave;
  const statsRef = useRef(onStats);
  statsRef.current = onStats;
  const cursorRef = useRef(onCursor);
  cursorRef.current = onCursor;
  const [bubble, setBubble] = useState<BubbleInfo | null>(null);
  const bubbleRef = useRef(setBubble);
  const extra = useRef({ imageSrc, onOpenUrl, onSelection, onSelectionText, onTyping, onPasteImage, focusOnOpen });
  extra.current = { imageSrc, onOpenUrl, onSelection, onSelectionText, onTyping, onPasteImage, focusOnOpen };

  const flush = async () => {
    const v = view.current;
    const p = pending.current;
    if (!v || !p) return;
    window.clearTimeout(p.timer);
    pending.current = null;
    await saveRef.current(p.path, v.state.doc.toString());
  };

  const schedule = (v: EditorView, forPath: string) => {
    if (pending.current) window.clearTimeout(pending.current.timer);
    const tick = () => {
      // 한글 조합 중이면 끝날 때까지 미룬다
      if (v.composing) {
        pending.current = { timer: window.setTimeout(tick, 300), path: forPath };
        return;
      }
      pending.current = null;
      void saveRef.current(forPath, v.state.doc.toString());
    };
    pending.current = { timer: window.setTimeout(tick, 400), path: forPath };
  };

  const focusExt = (): Extension => [focusMode(() => prefsRef.current.highlight, () => prefsRef.current.marker), fixedScroll(() => prefsRef.current.fixed), prefsRef.current.paraNumbers ? paragraphNumbers : []];

  // 시트가 바뀌면 새 상태로 (앞 시트는 먼저 저장)
  useEffect(() => {
    const el = host.current!;
    const state = EditorState.create({
      doc: text,
      extensions: [
        history(),
        drawSelection(),
        EditorView.lineWrapping,
        placeholder('여기에 쓰세요 — 첫 줄이 제목이 됩니다 (# 을 앞에 붙이면 큰 제목)'),
        search({ top: true }),
        EditorState.phrases.of({
          Find: '찾기',
          Replace: '바꾸기',
          next: '다음',
          previous: '이전',
          all: '모두',
          'match case': '대소문자 구분',
          regexp: '정규식',
          'by word': '단어 전체',
          replace: '바꾸기',
          'replace all': '모두 바꾸기',
          close: '닫기',
          'current match': '지금 찾은 것',
          'on line': '줄',
          'Go to line': '줄로 가기',
          go: '가기',
        }),
        keymap.of([{ key: 'Enter', run: (v) => tableEnter(v) || continueList(v) }, { key: 'Tab', run: tableTab(1) }, { key: 'Shift-Tab', run: tableTab(-1) }, indentWithTab, ...defaultKeymap, ...historyKeymap, ...searchKeymap]),
        liveMarkup((s, l, t) => statsRef.current(s, l, t), {
          image: (raw) => extra.current.imageSrc?.(raw) ?? null,
          // 그림 막대의 ‘설명…’ → 그림 편집 창
          imageEdit: (el) => {
            const v = view.current;
            const b = v && bubbleAt(v, el);
            if (b) bubbleRef.current(b);
          },
        }),
        linkClick((u) => extra.current.onOpenUrl?.(u)),
        composeUnderline,
        imageBothLayout,
        // 거품(링크·각주·주석·그림)을 누르면 편집 창
        EditorView.domEventHandlers({
          mousedown(e, v) {
            if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
            const b = bubbleAt(v, e.target as HTMLElement);
            if (!b) return false;
            e.preventDefault();
            bubbleRef.current(b);
            return true;
          },
        }),
        tableView,
        tableArrows,
        mathView,
        codeHighlight,
        selectionSpaces,
        EditorView.domEventHandlers({
          // 그림 붙여 넣기 → 시트 그림 폴더에 저장하고 ![](경로) 넣기
          paste(e, v) {
            const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
            const save = extra.current.onPasteImage;
            const html = e.clipboardData?.getData('text/html') ?? '';
            if (!files.length && html && prefsRef.current.pasteMd !== false && htmlHasFormatting(html)) {
              // 서식 있는 글(웹·워드 등) → 마크다운
              const md = htmlToMarkdown(html, prefsRef.current.marks);
              if (!md) return false;
              e.preventDefault();
              const r = v.state.selection.main;
              v.dispatch({ changes: { from: r.from, to: r.to, insert: md }, selection: { anchor: r.from + md.length }, scrollIntoView: true });
              return true;
            }
            if (!files.length || !save) return false;
            e.preventDefault();
            const at = v.state.selection.main.from;
            void (async () => {
              let ins = '';
              for (const f of files) {
                const ref = await save(f);
                if (ref) ins += `![](${ref})\n`;
              }
              if (ins && view.current === v) {
                const pos = Math.min(at, v.state.doc.length);
                v.dispatch({ changes: { from: pos, insert: ins }, selection: { anchor: pos + ins.length } });
              }
            })();
            return true;
          },
        }),
        focusComp.current.of(focusExt()),
        revComp.current.of(revRef.current ? revisionMode() : []),
        EditorView.contentAttributes.of({ spellcheck: 'true', lang: 'ko', autocorrect: 'on' }),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) {
            schedule(u.view, path);
            extra.current.onTyping?.();
          }
          if (u.selectionSet || u.docChanged) {
            cursorRef.current(u.state.selection.main.head);
            extra.current.onSelection?.(!u.state.selection.main.empty);
            if (!u.view.composing) {
              const m = u.state.selection.main;
              extra.current.onSelectionText?.(m.empty ? '' : u.state.sliceDoc(m.from, m.to));
            }
          }
        }),
      ],
    });
    const v = new EditorView({ state, parent: el });
    view.current = v;
    // 화면이 다 그려진 뒤 초점 (Safari 엔진은 바로 부르면 무시하기도 함). 목록에서 고른 경우는 목록에 둠
    if (extra.current.focusOnOpen?.() !== false) {
      v.focus();
      requestAnimationFrame(() => {
        if (view.current === v && !v.hasFocus) v.focus();
      });
    }
    return () => {
      // 떠나기 전에 남은 저장
      const p = pending.current;
      if (p) {
        window.clearTimeout(p.timer);
        pending.current = null;
        void saveRef.current(p.path, v.state.doc.toString());
      }
      v.destroy();
      view.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  // 집중 설정이 바뀌면 다시 꾸미기
  useEffect(() => {
    view.current?.dispatch({ effects: focusComp.current.reconfigure(focusExt()) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs.highlight, prefs.marker, prefs.fixed, prefs.paraNumbers]);

  useImperativeHandle(handle, () => ({
    wrap(before, after = before) {
      // 켜고 끄기: 고른 글(또는 커서)이 이미 그 표시 안에 있으면 표시를 지우고, 아니면 감싼다
      const v = view.current;
      if (!v) return;
      endCompose(v);
      // 바꾼 뒤 꾸밈을 바로 새로 (조합 상태가 남아 있어도 굵게·기울임이 보이게)
      setTimeout(() => view.current === v && reparseNow(v), 0);
      const st = v.state;
      const sel = st.selection.main;
      const line = st.doc.lineAt(sel.from);
      const lt = line.text;
      const fromOff = sel.from - line.from;
      const toOff = Math.min(sel.to, line.to) - line.from;
      const bl = before.length;
      const al = after.length;
      const inner = st.sliceDoc(sel.from, sel.to);
      // ① 고른 글 자체가 표시를 품고 있음: **글** → 글
      if (inner.length >= bl + al && inner.startsWith(before) && inner.endsWith(after) && !inner.slice(bl, inner.length - al).includes(before)) {
        const body = inner.slice(bl, inner.length - al);
        v.dispatch({ changes: { from: sel.from, to: sel.to, insert: body }, selection: { anchor: sel.from, head: sel.from + body.length } });
        v.focus();
        return;
      }
      // ② 커서·고른 글을 둘러싼 같은 표시 찾기 — 마크업 분석으로 ‘진짜 그 표시’인 구간만 (파일 이름의 _ 같은 것은 건드리지 않음)
      const spans: { s: number; e: number; ts: number; te: number }[] = [];
      const walk = (xs: { s: number; e: number; ts: number; te: number; i?: unknown }[]) => xs.forEach((x) => (spans.push(x), Array.isArray(x.i) && walk(x.i as typeof xs)));
      for (const ln of parse(lt)) walk(ln.i);
      const hit = spans
        .filter((x) => x.s <= fromOff && x.e >= toOff && x.ts === x.s + bl && x.te === x.e - al && lt.startsWith(before, x.s) && lt.slice(x.e - al, x.e) === after)
        .sort((p, q) => p.e - p.s - (q.e - q.s))[0];
      if (hit) {
        const a = line.from + hit.s;
        const b = line.from + hit.te;
        v.dispatch({
          changes: [
            { from: a, to: a + bl, insert: '' },
            { from: b, to: b + al, insert: '' },
          ],
          selection: { anchor: Math.max(a, sel.from - bl), head: Math.max(a, Math.min(sel.to, b) - bl) },
        });
        v.focus();
        return;
      }
      // ③ 고른 글이 없고 커서가 낱말 안에 있으면 그 낱말을 감싼다 (Ulysses처럼)
      if (sel.empty) {
        const w = /[\p{L}\p{N}]/u;
        let x = fromOff;
        let y = fromOff;
        while (x > 0 && w.test(lt[x - 1])) x--;
        while (y < lt.length && w.test(lt[y])) y++;
        if (x < fromOff && fromOff < y) {
          const word = lt.slice(x, y);
          const a = line.from + x;
          v.dispatch({ changes: { from: a, to: line.from + y, insert: before + word + after }, selection: { anchor: sel.from + bl } });
          v.focus();
          return;
        }
      }
      // ④ 감싸기 (고른 글이 없으면 빈 표시 쌍 사이에 커서)
      v.dispatch({ changes: { from: sel.from, to: sel.to, insert: before + inner + after }, selection: { anchor: sel.from + bl, head: sel.from + bl + inner.length } });
      v.focus();
    },
    insert(t) {
      const v = view.current;
      if (!v) return;
      const sel = v.state.selection.main;
      v.dispatch({ changes: { from: sel.from, to: sel.to, insert: t }, selection: { anchor: sel.from + t.length } });
      v.focus();
    },
    insertAt(x, y, t) {
      const v = view.current;
      if (!v) return false;
      const r = v.scrollDOM.getBoundingClientRect();
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) return false;
      const pos = v.posAtCoords({ x, y }, false);
      const line = v.state.doc.lineAt(pos);
      const body = t.replace(/\n+$/, '');
      // 빈 줄이면 그 줄에, 아니면 놓은 곳이 줄 위쪽 절반이면 그 줄 앞, 아래쪽이면 뒤에 새 줄로
      let from = line.from;
      let insert = body;
      if (line.text.trim()) {
        const top = v.lineBlockAt(line.from);
        const before = y < v.documentTop + top.top + top.height / 2;
        from = before ? line.from : line.to;
        insert = before ? `${body}\n` : `\n${body}`;
      }
      v.dispatch({ changes: { from, to: line.text.trim() ? from : line.to, insert }, selection: { anchor: from + insert.length }, scrollIntoView: true, userEvent: 'input.drop' });
      v.focus();
      return true;
    },
    goto(pos) {
      const v = view.current;
      if (!v) return;
      v.dispatch({ selection: { anchor: Math.min(pos, v.state.doc.length) }, scrollIntoView: true });
      v.focus();
    },
    focus: () => view.current?.focus(),
    flush,
    currentLine() {
      const v = view.current;
      return v ? v.state.doc.lineAt(v.state.selection.main.head).text : '';
    },
    text: () => view.current?.state.doc.toString() ?? '',
    selection() {
      const v = view.current;
      if (!v) return { from: 0, to: 0, text: '' };
      const r = v.state.selection.main;
      return { from: r.from, to: r.to, text: v.state.sliceDoc(r.from, r.to) };
    },
    link() {
      const v = view.current;
      if (!v) return;
      endCompose(v);
      const st = v.state;
      const sel = st.selection.main;
      const line = st.doc.lineAt(sel.head);
      const lt = line.text;
      const off = sel.head - line.from;
      type Sp = { k: string; s: number; e: number; ts: number; te: number; xs: number | null; xe: number | null };
      const spans = parse(lt).flatMap((l) => l.i as unknown as Sp[]);
      const hit = spans.filter((x) => x.k === 'link' && x.s <= off && x.e >= off).sort((p, q) => p.e - p.s - (q.e - q.s))[0];
      const at = v.coordsAtPos(sel.from) ?? v.coordsAtPos(sel.head);
      const pos = { x: at?.left ?? 200, y: at?.bottom ?? 200 };
      if (hit) {
        const inside = hit.xs != null && hit.xe != null ? lt.slice(hit.xs, hit.xe) : '';
        const m = /^\s*(\S+)(?:\s+"(.*)")?\s*$/.exec(inside);
        setBubble({ kind: 'link', from: line.from + hit.s, to: line.from + hit.e, ...pos, text: lt.slice(hit.ts, hit.te), url: m ? m[1] : inside, title: m?.[2] ?? '', note: '' });
        return;
      }
      let from = sel.from;
      let to = sel.to;
      if (sel.empty) {
        const w = /[\p{L}\p{N}]/u;
        let x = off;
        let y = off;
        while (x > 0 && w.test(lt[x - 1])) x--;
        while (y < lt.length && w.test(lt[y])) y++;
        from = line.from + x;
        to = line.from + y;
      }
      setBubble({ kind: 'link', from, to, ...pos, text: st.sliceDoc(from, to), url: '', title: '', note: '' });
    },
    revStep(dir) {
      const v = view.current;
      return v ? stepSpan(v, dir) : false;
    },
    revResolve(accept, all) {
      const v = view.current;
      if (!v) return 0;
      if (all) return resolveSpans(v, accept);
      const sp = spanAtCursor(v);
      if (!sp) return 0;
      resolveSpans(v, accept, sp);
      v.focus();
      return 1;
    },
    lineFormat(prefix) {
      const v = view.current;
      if (!v) return;
      endCompose(v);
      setTimeout(() => view.current === v && reparseNow(v), 0);
      const st = v.state;
      const sel = st.selection.main;
      const a = st.doc.lineAt(sel.from).number;
      const z = st.doc.lineAt(sel.to).number;
      const head = /^(#{1,6} ?(?=[^#])|#{1,6} ?$|> |[-*+] |\d+\. |%% )/;
      const first = st.doc.line(a).text.match(head)?.[0] ?? '';
      // `##제목`(빈칸 없음)도 같은 제목으로 보고 풀기
      const same = first.trim() === prefix.trim() || (/^\d+\. $/.test(prefix) && /^\d+\. $/.test(first));
      const changes = [];
      let n = 1;
      for (let i = a; i <= z; i++) {
        const ln = st.doc.line(i);
        const cur = ln.text.match(head)?.[0] ?? '';
        const next = same ? '' : /^\d+\. $/.test(prefix) ? `${n++}. ` : prefix;
        changes.push({ from: ln.from, to: ln.from + cur.length, insert: next });
      }
      v.dispatch({ changes, scrollIntoView: true });
      v.focus();
    },
    paragraph() {
      const v = view.current;
      if (!v) return { from: 0, to: 0, text: '' };
      const l = v.state.doc.lineAt(v.state.selection.main.head);
      return { from: l.from, to: l.to, text: l.text };
    },
    before(n) {
      const v = view.current;
      if (!v) return '';
      const h = v.state.selection.main.head;
      return v.state.sliceDoc(Math.max(0, h - n), h);
    },
    replaceRange(from, to, t) {
      const v = view.current;
      if (!v) return;
      const len = v.state.doc.length;
      const a = Math.min(from, len);
      const b = Math.min(Math.max(to, a), len);
      v.dispatch({ changes: { from: a, to: b, insert: t }, selection: { anchor: a, head: a + t.length }, scrollIntoView: true });
      v.focus();
    },
    replaceFirst(find, to) {
      const v = view.current;
      if (!v || !find) return false;
      const i = v.state.doc.toString().indexOf(find);
      if (i < 0) return false;
      v.dispatch({ changes: { from: i, to: i + find.length, insert: to }, selection: { anchor: i, head: i + to.length }, scrollIntoView: true });
      return true;
    },
    openFind() {
      const v = view.current;
      if (v) openSearchPanel(v);
    },
    selectFirst(find) {
      const v = view.current;
      if (!v || !find) return false;
      const i = v.state.doc.toString().indexOf(find);
      if (i < 0) return false;
      v.dispatch({ selection: { anchor: i, head: i + find.length }, scrollIntoView: true });
      v.focus();
      return true;
    },
    tableOp(op) {
      const v = view.current;
      if (!v) return false;
      const st = v.state;
      const head = st.selection.main.head;
      const cur = st.doc.lineAt(head);
      if (!tableLine(cur.text)) return false;
      // 표 범위
      let a = cur.number;
      let z = cur.number;
      while (a > 1 && tableLine(st.doc.line(a - 1).text)) a--;
      while (z < st.doc.lines && tableLine(st.doc.line(z + 1).text)) z++;
      // 표 제목: 표 바로 아래 `: 제목` 줄 (이미 있으면 그 글을 고름)
      if (op === 'caption') {
        const end = st.doc.line(z);
        const nx = z < st.doc.lines ? st.doc.line(z + 1) : null;
        if (nx && /^\s*(: |표: )/.test(nx.text)) {
          const at = nx.from + nx.text.indexOf(': ') + 2;
          v.dispatch({ selection: { anchor: at, head: nx.to }, scrollIntoView: true });
        } else {
          const ins = '\n: 표 제목';
          v.dispatch({ changes: { from: end.to, insert: ins }, selection: { anchor: end.to + 3, head: end.to + ins.length }, scrollIntoView: true });
        }
        v.focus();
        return true;
      }
      const cellsOf = (s: string) => s.trim().replace(/^\|/, '').replace(/\|$/, '').split('|');
      const isSep = (s: string) => /^[\s|:\-]+$/.test(s);
      // 커서가 있는 칸 번호
      const before = cur.text.slice(0, head - cur.from);
      const col = Math.max(0, (before.match(/\|/g) ?? []).length - 1);
      if (op === 'rowBelow' || op === 'delRow') {
        if (op === 'rowBelow') {
          const n = cellsOf(cur.text).length;
          const ins = `\n|${'  |'.repeat(n)}`;
          v.dispatch({ changes: { from: cur.to, insert: ins }, selection: { anchor: cur.to + 3 } });
        } else {
          if (isSep(cur.text)) return false;
          const from = cur.number > 1 ? st.doc.line(cur.number - 1).to : cur.from;
          const to = cur.number > 1 ? cur.to : Math.min(st.doc.length, cur.to + 1);
          v.dispatch({ changes: { from, to, insert: '' } });
        }
        v.focus();
        return true;
      }
      const changes = [];
      for (let n = a; n <= z; n++) {
        const ln = st.doc.line(n);
        const cells = cellsOf(ln.text);
        if (op === 'colRight') cells.splice(col + 1, 0, isSep(ln.text) ? '---' : '  ');
        else if (cells.length > 1) cells.splice(col, 1);
        changes.push({ from: ln.from, to: ln.to, insert: `|${cells.join('|')}|` });
      }
      v.dispatch({ changes });
      v.focus();
      return true;
    },
  }));

  useEffect(() => {
    view.current?.dispatch({ effects: revComp.current.reconfigure(revision ? revisionMode() : []) });
  }, [revision]);

  // 글 아래 빈 곳을 눌러도 바로 쓸 수 있게: 끝에 커서를 두고 초점
  const focusEnd = (e: RMouseEvent) => {
    const v = view.current;
    if (!v) return;
    const t = e.target as HTMLElement;
    if (t.closest('.cm-content')) return;
    e.preventDefault();
    v.dispatch({ selection: { anchor: v.state.doc.length }, scrollIntoView: true });
    v.focus();
  };

  return (
    <>
      <div className="editor-host" ref={host} onMouseDown={focusEnd} />
      {bubble && (
        <BubblePop
          info={bubble}
          onApply={(m) => {
            const v = view.current;
            if (!v) return;
            v.dispatch({ changes: { from: bubble.from, to: bubble.to, insert: m } });
            v.focus();
          }}
          onRemove={(keep) => {
            const v = view.current;
            if (!v) return;
            v.dispatch({ changes: { from: bubble.from, to: bubble.to, insert: keep }, selection: { anchor: bubble.from + keep.length } });
            v.focus();
          }}
          onOpen={(u) => extra.current.onOpenUrl?.(u)}
          onClose={() => setBubble(null)}
        />
      )}
    </>
  );
}
