// 문단 번호: 빈 줄이 아닌 줄(문단)마다 왼쪽 여백에 번호
import { GutterMarker, gutter } from '@codemirror/view';
import type { Text } from '@codemirror/state';

class Num extends GutterMarker {
  constructor(readonly n: number) {
    super();
  }
  eq(o: Num) {
    return o.n === this.n;
  }
  toDOM() {
    return document.createTextNode(String(this.n));
  }
}

// 문서마다 줄 번호 → 문단 번호 표 (문서가 바뀔 때만 다시)
const cache = new WeakMap<Text, Int32Array>();
function numbers(doc: Text) {
  let t = cache.get(doc);
  if (!t) {
    t = new Int32Array(doc.lines + 1);
    let n = 0;
    let code = false;
    for (let i = 1; i <= doc.lines; i++) {
      const s = doc.line(i).text.trim();
      if (/^(```|~~~)/.test(s)) code = !code;
      t[i] = s && !code && !/^(```|~~~)/.test(s) ? ++n : 0;
    }
    cache.set(doc, t);
  }
  return t;
}

export const paragraphNumbers = gutter({
  class: 'gb-paranum',
  lineMarker(view, line) {
    const ln = view.state.doc.lineAt(line.from).number;
    const n = numbers(view.state.doc)[ln];
    return n ? new Num(n) : null;
  },
  lineMarkerChange: (u) => u.docChanged,
  initialSpacer: () => new Num(999),
});
