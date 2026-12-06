// 수정 모드 (Ulysses ‘수정 모드’): 켜 두면 고친 곳을 표시로 남긴다.
//   넣은 글 → {++글++}, 지운 글 → {--글--}  (일반 마크다운 확장 CriticMarkup 꼴)
// 나중에 하나씩 또는 모두 ‘받기/버리기’. 내보내기에서는 받은 것으로 나간다.
import { EditorState, Transaction, type Extension, type TransactionSpec } from '@codemirror/state';
import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';

type Span = { kind: 'ins' | 'del'; s: number; ts: number; te: number; e: number };
const RE = /\{\+\+([\s\S]*?)\+\+\}|\{--([\s\S]*?)--\}/g;

/** 한 줄(또는 글 전체) 안의 고친 곳들 (위치는 base 더함) */
export function spansOf(text: string, base = 0): Span[] {
  const out: Span[] = [];
  RE.lastIndex = 0;
  for (let m = RE.exec(text); m; m = RE.exec(text)) {
    const s = base + m.index;
    out.push({ kind: m[0].startsWith('{++') ? 'ins' : 'del', s, ts: s + 3, te: s + m[0].length - 3, e: s + m[0].length });
  }
  return out;
}

const lineSpans = (st: EditorState, pos: number) => {
  const l = st.doc.lineAt(pos);
  return spansOf(l.text, l.from);
};
const hasMarker = (t: string) => /\{\+\+|\+\+\}|\{--|--\}/.test(t);

/** 한 번의 입력·지우기를 고친 곳 표시로 바꾼다 (못 하면 null = 그대로) */
function track(tr: Transaction): TransactionSpec | null {
  const st = tr.startState;
  const chs: { a: number; b: number; ins: string }[] = [];
  tr.changes.iterChanges((a, b, _fa, _fb, ins) => chs.push({ a, b, ins: ins.toString() }));
  if (chs.length !== 1) return null;
  const { a, b, ins } = chs[0];
  const event = tr.isUserEvent('delete.forward') ? 'fwd' : tr.isUserEvent('delete') ? 'back' : 'input';
  // 줄을 넘는 것·줄바꿈은 그대로 둔다
  if (ins.includes('\n') || st.doc.lineAt(a).number !== st.doc.lineAt(b).number) return null;
  const spans = lineSpans(st, a);
  const insAt = (p: number) => spans.find((x) => x.kind === 'ins' && p >= x.s && p <= x.e);
  const delAt = (p: number) => spans.find((x) => x.kind === 'del' && p > x.s && p < x.e);

  // ① 넣기
  if (a === b && ins) {
    const sp = insAt(a);
    if (sp) {
      const p = a <= sp.ts ? sp.ts : a >= sp.te ? sp.te : a;
      return { changes: { from: p, insert: ins }, selection: { anchor: p + ins.length }, scrollIntoView: true };
    }
    const d = delAt(a);
    const p = d ? d.e : a;
    return { changes: { from: p, insert: `{++${ins}++}` }, selection: { anchor: p + 3 + ins.length }, scrollIntoView: true };
  }

  const old = st.sliceDoc(a, b);
  // 넣은 글 안에서 지우기·바꾸기는 그냥 (빈 표시는 없앰)
  const inner = spans.find((x) => x.kind === 'ins' && a >= x.ts && b <= x.te);
  if (inner) {
    const left = st.sliceDoc(inner.ts, a) + ins + st.sliceDoc(b, inner.te);
    if (!left) return { changes: { from: inner.s, to: inner.e, insert: '' }, selection: { anchor: inner.s } };
    return null;
  }

  // ② 바꾸기 (고른 글 위에 쓰기)
  if (ins) {
    if (hasMarker(old)) return null;
    const rep = `{--${old}--}{++${ins}++}`;
    return { changes: { from: a, to: b, insert: rep }, selection: { anchor: a + rep.length - 3 }, scrollIntoView: true };
  }

  // ③ 지우기: 한 글자(⌫·⌦)면 표시를 건너뛰어 ‘보이는 글자’를 지운 표시로
  if (b - a > 1 || hasMarker(old)) {
    if (event !== 'input' && b - a > 1 && !hasMarker(old)) {
      return { changes: { from: a, to: b, insert: `{--${old}--}` }, selection: { anchor: a } };
    }
    if (!hasMarker(old)) return null;
  }
  const line = st.doc.lineAt(a);
  const cur = st.selection.main.head;
  if (event === 'back') {
    let p = cur;
    for (let guard = 0; guard < 6; guard++) {
      const d = spans.find((x) => x.kind === 'del' && p > x.s && p <= x.e);
      if (d) {
        p = d.s;
        continue;
      }
      const i = spans.find((x) => x.kind === 'ins' && p > x.s && p <= x.e);
      if (i) {
        if (p > i.ts && i.te > i.ts) {
          // 넣은 글의 마지막 글자 지우기
          const q = Math.min(p, i.te);
          if (i.te - i.ts === 1) return { changes: { from: i.s, to: i.e, insert: '' }, selection: { anchor: i.s } };
          return { changes: { from: q - 1, to: q }, selection: { anchor: q - 1 } };
        }
        p = i.s;
        continue;
      }
      break;
    }
    if (p <= line.from) return { selection: { anchor: p } };
    const c = st.sliceDoc(p - 1, p);
    const next = spans.find((x) => x.kind === 'del' && x.s === p);
    if (next) return { changes: { from: p - 1, to: next.ts, insert: `{--${c}` }, selection: { anchor: p - 1 } };
    return { changes: { from: p - 1, to: p, insert: `{--${c}--}` }, selection: { anchor: p - 1 } };
  }
  // ⌦ 앞으로 지우기
  let p = cur;
  for (let guard = 0; guard < 6; guard++) {
    const d = spans.find((x) => x.kind === 'del' && p >= x.s && p < x.e);
    if (d) {
      p = d.e;
      continue;
    }
    const i = spans.find((x) => x.kind === 'ins' && p >= x.s && p < x.e);
    if (i) {
      if (p < i.te && i.te > i.ts) {
        const q = Math.max(p, i.ts);
        if (i.te - i.ts === 1) return { changes: { from: i.s, to: i.e, insert: '' }, selection: { anchor: i.s } };
        return { changes: { from: q, to: q + 1 }, selection: { anchor: q } };
      }
      p = i.e;
      continue;
    }
    break;
  }
  if (p >= line.to) return { selection: { anchor: p } };
  const c = st.sliceDoc(p, p + 1);
  const prev = spans.find((x) => x.kind === 'del' && x.e === p);
  if (prev) return { changes: { from: prev.te, to: p + 1, insert: `${c}--}` }, selection: { anchor: prev.te + 1 + 3 } };
  return { changes: { from: p, to: p + 1, insert: `{--${c}--}` }, selection: { anchor: p + 7 } };
}

/** 수정 모드 확장 (켤 때만 넣는다) */
export function revisionMode(): Extension {
  const filter = EditorState.transactionFilter.of((tr) => {
    if (!tr.docChanged || tr.isUserEvent('input.type.compose')) return tr;
    if (!tr.isUserEvent('input') && !tr.isUserEvent('delete')) return tr;
    const spec = track(tr);
    if (!spec) return tr;
    return [{ ...spec, userEvent: tr.annotation(Transaction.userEvent) ?? 'input' }];
  });
  // 한글 조합: 조합이 끝난 뒤 넣은 글을 표시로 감싼다
  const ime = ViewPlugin.fromClass(
    class {
      range: { from: number; to: number } | null = null;
      update(u: ViewUpdate) {
        for (const tr of u.transactions) {
          if (this.range) this.range = { from: tr.changes.mapPos(this.range.from, -1), to: tr.changes.mapPos(this.range.to, 1) };
          if (tr.docChanged && tr.isUserEvent('input.type.compose')) {
            tr.changes.iterChanges((_a, _b, fb, tb) => {
              this.range = this.range ? { from: Math.min(this.range.from, fb), to: Math.max(this.range.to, tb) } : { from: fb, to: tb };
            });
          }
        }
        if (this.range && !u.view.composing) {
          const r = this.range;
          this.range = null;
          const v = u.view;
          queueMicrotask(() => {
            if (v.composing) return;
            const st = v.state;
            if (r.to <= r.from || r.to > st.doc.length) return;
            const sp = lineSpans(st, r.from).find((x) => x.kind === 'ins' && r.from >= x.ts && r.to <= x.te);
            if (sp) return;
            const t = st.sliceDoc(r.from, r.to);
            if (!t || t.includes('\n') || hasMarker(t)) return;
            v.dispatch({ changes: { from: r.from, to: r.to, insert: `{++${t}++}` }, selection: { anchor: r.to + 3 }, userEvent: 'input.revision' });
          });
        }
      }
    },
  );
  return [filter, ime];
}

/** 고친 곳 받기·버리기 (span 하나 또는 전부) */
export function resolveSpans(view: EditorView, accept: boolean, only?: Span) {
  const doc = view.state.doc.toString();
  const list = only ? [only] : spansOf(doc);
  if (!list.length) return 0;
  const changes = list.map((x) => {
    const inner = doc.slice(x.ts, x.te);
    const keep = (x.kind === 'ins') === accept;
    return { from: x.s, to: x.e, insert: keep ? inner : '' };
  });
  view.dispatch({ changes, userEvent: 'revision.resolve' });
  return list.length;
}

/** 커서가 있는(또는 맞닿은) 고친 곳 */
export function spanAtCursor(view: EditorView): Span | null {
  const st = view.state;
  const p = st.selection.main.head;
  return lineSpans(st, p).find((x) => p >= x.s && p <= x.e) ?? null;
}

/** 다음·이전 고친 곳으로 (그 글을 고름) */
export function stepSpan(view: EditorView, dir: 1 | -1): boolean {
  const st = view.state;
  const p = st.selection.main.head;
  const all = spansOf(st.doc.toString());
  const t = dir === 1 ? all.find((x) => x.s > p) ?? all[0] : [...all].reverse().find((x) => x.e < p) ?? all[all.length - 1];
  if (!t) return false;
  view.dispatch({ selection: { anchor: t.ts, head: t.te }, scrollIntoView: true });
  view.focus();
  return true;
}
