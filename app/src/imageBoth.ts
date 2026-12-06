// 가운데 그림 + 양옆 글 (a=both) — 도쌤 글방 v1에서 옮김.
// 한 줄의 글이 가운데 그림을 건너뛰어 흐를 수는 없으므로, 잡지처럼 그림 옆의 문단을 두 단(왼쪽 | 그림 | 오른쪽)으로 나눈다.
// 그림 높이만큼의 문단만 나누고(실제 높이를 재서 정함), 그 아래는 다시 한 줄 전체로.
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { StateEffect, type Range } from '@codemirror/state';
import { splitLook } from './imageTools';

const relayout = StateEffect.define<null>();
const BOTH_RE = /!\[[^\]\n]*\]\([^)\s]+\s+"[^"\n]*\ba=both\b[^"\n]*"\)/;

class BothLayout {
  decorations: DecorationSet;
  /** 그림 줄 번호 → 옆에 둘 문단 수·모자란 높이 */
  fit = new Map<number, { k: number; pad: number }>();
  tries = 0;
  constructor(view: EditorView) {
    this.decorations = this.build(view);
    this.schedule(view);
  }
  update(u: ViewUpdate) {
    const forced = u.transactions.some((t) => t.effects.some((e) => e.is(relayout)));
    if (u.docChanged) {
      this.fit.clear();
      this.tries = 0;
    }
    if (u.docChanged || u.viewportChanged || u.geometryChanged || forced) {
      this.decorations = this.build(u.view);
      if (!forced || this.tries < 6) this.schedule(u.view);
    }
  }
  build(view: EditorView): DecorationSet {
    const out: Range<Decoration>[] = [];
    const doc = view.state.doc;
    for (const { from, to } of view.visibleRanges) {
      for (let pos = from; pos <= to; ) {
        const line = doc.lineAt(pos);
        const m = BOTH_RE.exec(line.text);
        if (m) {
          const w = splitLook(/"([^"]*)"/.exec(m[0])?.[1] ?? '').look.w ?? 40;
          out.push(Decoration.line({ class: 'gb-img-both-line' }).range(line.from));
          const f = this.fit.get(line.number) ?? { k: 3, pad: 0 };
          const gap = `calc(${w}% + 1.6em)`;
          for (let i = 1; i <= f.k && line.number + i <= doc.lines; i++) {
            const l = doc.line(line.number + i);
            const last = i === f.k || line.number + i === doc.lines;
            out.push(Decoration.line({ attributes: { class: 'gb-wrap-both', style: `column-gap: ${gap};${last && f.pad > 0 ? ` padding-bottom: ${Math.ceil(f.pad)}px;` : ''}` } }).range(l.from));
          }
        }
        pos = line.to + 1;
      }
    }
    return Decoration.set(out, true);
  }
  /** 그림 높이를 재서 옆에 둘 문단 수를 정한다 (바뀌면 다시 그림) */
  schedule(view: EditorView) {
    view.requestMeasure({
      key: this,
      read: (v) => {
        let changed = false;
        const next = new Map<number, { k: number; pad: number }>();
        for (const el of v.contentDOM.querySelectorAll<HTMLElement>('.gb-img[data-a="both"]')) {
          let n: number;
          try {
            n = v.state.doc.lineAt(v.posAtDOM(el)).number;
          } catch {
            continue;
          }
          const H = el.getBoundingClientRect().height + 8;
          let sum = 0;
          let k = 0;
          for (let i = n + 1; i <= v.state.doc.lines && sum < H; i++) {
            const lineEl = v.domAtPos(v.state.doc.line(i).from).node;
            const le = (lineEl instanceof HTMLElement ? lineEl : lineEl.parentElement)?.closest('.cm-line') as HTMLElement | null;
            if (!le) break;
            sum += le.getBoundingClientRect().height - (parseFloat(le.style.paddingBottom) || 0);
            k++;
          }
          const f = { k: Math.max(1, k), pad: Math.max(0, H - sum) };
          next.set(n, f);
          const old = this.fit.get(n);
          if (!old || old.k !== f.k || Math.abs(old.pad - f.pad) > 3) changed = true;
        }
        if (changed) this.fit = next;
        return changed;
      },
      write: (changed, v) => {
        if (!changed) return;
        this.tries++;
        window.setTimeout(() => v.dispatch({ effects: relayout.of(null) }), 0);
      },
    });
  }
}

export const imageBothLayout = ViewPlugin.fromClass(BothLayout, { decorations: (v) => v.decorations });
