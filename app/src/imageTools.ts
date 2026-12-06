// 본문 그림 다루기 (도쌤 글방 v1의 그림 기능을 옮김)
// 그림을 누르면 막대: 크기(−/+, 25·50·75·100%) · 위치(◧ 왼쪽+글 오른쪽 · ↔ 가운데 한 줄 · ▣ 가운데+글 양옆 · ◨ 오른쪽+글 왼쪽)
// · 위·아래로 · 설명 · 삭제. 네 모서리 손잡이를 끌면 크기, 그림을 잡고 끌면 파란 줄이 놓일 자리를 보여 주며 옮긴다.
// 크기·위치는 Markdown 제목 자리 맨 앞에 적는다: ![설명](그림.png "w=50 a=center 캡션") — 다른 앱에서도 깨지지 않음.
import type { EditorView } from '@codemirror/view';

/** both = 가운데에 두고 글이 양옆을 채움 (옆 문단이 두 단으로 나뉨) */
export type ImgAlign = 'left' | 'center' | 'right' | 'both';
export interface ImgLook {
  w?: number;
  a?: ImgAlign;
}

/** 제목 자리 → (모양, 캡션) */
export function splitLook(title: string): { look: ImgLook; caption: string } {
  const look: ImgLook = {};
  const words = title.trim().split(/\s+/).filter(Boolean);
  while (words.length) {
    const [k, v] = words[0].split('=');
    if (k === 'w' && Number(v) > 0) look.w = Math.max(10, Math.min(100, Math.round(Number(v))));
    else if (k === 'a' && (v === 'left' || v === 'center' || v === 'right' || v === 'both')) look.a = v;
    else if (k === 'a' && (v === 'wrap-left' || v === 'wrap-right')) look.a = v === 'wrap-left' ? 'left' : 'right';
    else break;
    words.shift();
  }
  return { look, caption: words.join(' ') };
}

/** (모양, 캡션) → 제목 자리 글 ('' 이면 제목 없음) */
export function joinLook(look: ImgLook, caption: string): string {
  const t = [look.w && look.w !== 100 ? `w=${look.w}` : '', look.a && look.a !== 'left' ? `a=${look.a}` : '', caption.trim().replace(/"/g, "'")].filter(Boolean);
  return t.join(' ');
}

/** 주소 안쪽 `주소 "제목"` 나누기 */
export function splitDest(inside: string): [string, string] {
  const m = /^\s*(\S+)(?:\s+"(.*)")?\s*$/.exec(inside);
  return m ? [m[1], m[2] ?? ''] : [inside.trim(), ''];
}

/** 100%보다 작고 가운데가 아니면 글이 그림 옆으로 흐른다 (v1과 같음) */
export function floatSide(o: ImgLook): 'left' | 'right' | null {
  if (o.a === 'center' || o.a === 'both' || (o.w ?? 100) >= 100) return null;
  return o.a === 'right' ? 'right' : 'left';
}

export function imageMarkup(alt: string, url: string, look: ImgLook, caption: string): string {
  const t = joinLook(look, caption);
  return `![${alt}](${url}${t ? ` "${t}"` : ''})`;
}

const SNAP = [25, 33, 50, 66, 75, 100];
export function snapWidth(pct: number): number {
  const p = Math.max(10, Math.min(100, Math.round(pct)));
  return SNAP.find((x) => Math.abs(x - p) <= 2) ?? p;
}

/**
 * 그림(원문 from~to)을 lineNo 번째 줄의 앞(before) 또는 뒤로 옮긴 새 문서.
 * 그림만 있던 줄이면 줄째로 옮기고, 글 가운데 있던 그림은 그림만 빼서 자기 줄로.
 */
export function moveImageText(doc: string, from: number, to: number, lineNo: number, before: boolean, replacement?: string): { doc: string; at: number } | null {
  const lines = doc.split('\n');
  const starts: number[] = [];
  let acc = 0;
  for (const l of lines) {
    starts.push(acc);
    acc += l.length + 1;
  }
  const lineOf = (pos: number) => {
    let i = starts.length - 1;
    while (i > 0 && starts[i] > pos) i--;
    return i;
  };
  const text = doc.slice(from, to);
  const src = lineOf(from);
  const whole = lines[src].trim() === text;
  const tgt = Math.max(0, Math.min(lines.length - 1, lineNo - 1));
  if (whole && (tgt === src || (before && tgt === src + 1) || (!before && tgt === src - 1))) {
    if (replacement === undefined || replacement === text) return null;
    return { doc: doc.slice(0, from) + replacement + doc.slice(to), at: from };
  }
  const out = lines.slice();
  let t = tgt;
  if (whole) {
    out.splice(src, 1);
    if (src < t) t--;
  } else {
    out[src] = (lines[src].slice(0, from - starts[src]) + lines[src].slice(to - starts[src])).replace(/\s{2,}/g, ' ');
  }
  const idx = before ? t : t + 1;
  out.splice(idx, 0, replacement ?? text);
  return { doc: out.join('\n'), at: out.slice(0, idx).reduce((n, l) => n + l.length + 1, 0) };
}

type Range = { from: number; to: number; alt: string; url: string; look: ImgLook; caption: string };
type FindRange = (view: EditorView, el: HTMLElement) => Range | null;

let active: HTMLElement | null = null;
let activeDelete: (() => void) | null = null;
function deactivate() {
  active?.classList.remove('active');
  active = null;
  activeDelete = null;
}
if (typeof document !== 'undefined') {
  document.addEventListener('mousedown', (e) => {
    if (active && !active.contains(e.target as Node)) deactivate();
  });
  // 그림을 고른 채 ⌫·Delete = 그 그림 지우기, Esc = 선택 풀기
  document.addEventListener(
    'keydown',
    (e) => {
      if (!active || e.isComposing || e.keyCode === 229) return;
      if (!active.isConnected) return deactivate();
      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        e.stopPropagation();
        const del = activeDelete;
        deactivate();
        del?.();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        deactivate();
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key.length === 1) deactivate();
    },
    true,
  );
}

/** 바뀐 곳만 바꾸기 (되돌리기 한 번에) */
function applyDoc(view: EditorView, next: string, at: number) {
  const cur = view.state.doc.toString();
  let a = 0;
  while (a < cur.length && a < next.length && cur[a] === next[a]) a++;
  let b = 0;
  while (b < cur.length - a && b < next.length - a && cur[cur.length - 1 - b] === next[next.length - 1 - b]) b++;
  view.dispatch({ changes: { from: a, to: cur.length - b, insert: next.slice(a, next.length - b) }, selection: { anchor: Math.min(at, next.length) }, userEvent: 'move.image', scrollIntoView: true });
}

/** 그림 미리보기에 막대·손잡이·끌어 옮기기를 붙인다 */
export function attachImageTools(view: EditorView, wrap: HTMLElement, look: ImgLook, findRange: FindRange, onEdit?: (el: HTMLElement) => void) {
  const range = () => findRange(view, wrap);
  const commit = (patch: ImgLook) => {
    const r = range();
    if (!r) return;
    const insert = imageMarkup(r.alt, r.url, { ...r.look, ...patch }, r.caption);
    view.dispatch({ changes: { from: r.from, to: r.to, insert }, userEvent: 'input' });
  };
  const remove = () => {
    const r = range();
    if (!r) return;
    const line = view.state.doc.lineAt(r.from);
    const whole = line.text.trim() === view.state.sliceDoc(r.from, r.to);
    view.dispatch({ changes: whole ? { from: line.from, to: Math.min(line.to + 1, view.state.doc.length) } : { from: r.from, to: r.to }, userEvent: 'delete' });
    view.focus();
  };
  const moveTo = (lineNo: number, before: boolean, replacement?: string) => {
    const r = range();
    if (!r) return;
    const out = moveImageText(view.state.doc.toString(), r.from, r.to, lineNo, before, replacement);
    if (out) applyDoc(view, out.doc, out.at);
  };
  const shift = (dir: -1 | 1) => {
    const r = range();
    if (!r) return;
    const doc = view.state.doc;
    let n = doc.lineAt(r.from).number + dir;
    while (n >= 1 && n <= doc.lines && !doc.line(n).text.trim()) n += dir;
    if (n < 1 || n > doc.lines) return;
    moveTo(n, dir < 0);
  };

  // 막대
  const bar = document.createElement('span');
  bar.className = 'gb-img-bar';
  const btn = (label: string, title: string, on: () => void, pressed = false) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.title = title;
    b.setAttribute('aria-label', title);
    if (pressed) b.classList.add('on');
    b.addEventListener('mousedown', (e) => (e.preventDefault(), e.stopPropagation()));
    b.addEventListener('pointerdown', (e) => e.stopPropagation());
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      on();
    });
    bar.appendChild(b);
  };
  const sep = () => bar.appendChild(Object.assign(document.createElement('i'), { className: 'sep' }));
  const cur = look.w ?? 100;
  const al = look.a ?? 'left';
  btn('−', '5% 작게', () => commit({ w: Math.max(10, cur - 5) }));
  bar.appendChild(Object.assign(document.createElement('span'), { className: 'pct', textContent: `${cur}%` }));
  btn('+', '5% 크게', () => commit({ w: Math.min(100, cur + 5) }));
  for (const w of [25, 50, 75, 100]) btn(String(w), `크기 ${w}%`, () => commit({ w }), cur === w);
  sep();
  // v1과 같게: 옆에 두면 100%일 때 50%로, 양옆 글은 40%로
  const alignTo = (a: ImgAlign) => commit({ a, ...(a === 'both' && cur > 60 ? { w: 40 } : a !== 'center' && a !== 'both' && cur >= 100 ? { w: 50 } : {}) });
  const ALIGNS: [ImgAlign, string, string][] = [
    ['left', '◧', '왼쪽 — 글이 그림 오른쪽으로 흐름'],
    ['center', '↔', '가운데 — 그림만 한 줄에'],
    ['both', '▣', '가운데 — 글이 양옆을 채움 (옆 문단이 두 단으로 나뉨)'],
    ['right', '◨', '오른쪽 — 글이 그림 왼쪽으로 흐름'],
  ];
  for (const [a, label, title] of ALIGNS) btn(label, title, () => alignTo(a), al === a);
  sep();
  btn('↑', '한 문단 위로', () => shift(-1));
  btn('↓', '한 문단 아래로', () => shift(1));
  sep();
  if (onEdit) btn('설명', '그림 설명·캡션·주소 고치기', () => onEdit(wrap));
  btn('삭제', '그림 지우기 (⌫ · ⌘Z로 되돌리기)', remove);
  wrap.appendChild(bar);

  // 크기 손잡이 (아래 두 모서리)
  const badge = document.createElement('span');
  badge.className = 'gb-img-size';
  wrap.appendChild(badge);
  for (const corner of ['nw', 'ne', 'sw', 'se'] as const) {
    const grip = document.createElement('span');
    grip.className = `gb-img-grip ${corner}`;
    grip.title = '끌어서 크기 바꾸기';
    grip.addEventListener('mousedown', (e) => (e.preventDefault(), e.stopPropagation()));
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      grip.setPointerCapture(e.pointerId);
      const full = (wrap.closest('.cm-content') as HTMLElement | null)?.getBoundingClientRect().width || wrap.getBoundingClientRect().width;
      const start = wrap.getBoundingClientRect().width;
      const x0 = e.clientX;
      const sign = corner.endsWith('w') ? -1 : 1;
      const center = wrap.dataset.a === 'center' || wrap.dataset.a === 'both';
      const pct = (ev: PointerEvent) => snapWidth(((start + (ev.clientX - x0) * sign * (center ? 2 : 1)) / full) * 100);
      wrap.classList.add('resizing', 'sized');
      const move = (ev: PointerEvent) => {
        const p = pct(ev);
        wrap.style.width = `${p}%`;
        badge.textContent = `${p}%`;
      };
      const up = (ev: PointerEvent) => {
        grip.removeEventListener('pointermove', move);
        grip.removeEventListener('pointerup', up);
        grip.removeEventListener('pointercancel', up);
        wrap.classList.remove('resizing');
        const p = pct(ev);
        if (p !== (look.w ?? 100)) commit({ w: p });
      };
      grip.addEventListener('pointermove', move);
      grip.addEventListener('pointerup', up);
      grip.addEventListener('pointercancel', up);
    });
    wrap.appendChild(grip);
  }

  // 누르면 막대, 잡고 끌면 옮기기
  wrap.addEventListener('mousedown', (e) => {
    if ((e.target as HTMLElement).closest('.gb-img-bar, .gb-img-grip')) return;
    e.preventDefault();
  });
  wrap.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('.gb-img-bar, .gb-img-grip')) return;
    if (active !== wrap) {
      deactivate();
      active = wrap;
      wrap.classList.add('active');
    }
    activeDelete = remove;
    if (!view.hasFocus) view.focus();
    if (e.pointerType === 'touch') return;
    e.preventDefault();
    drag(e);
  });

  const drag = (e: PointerEvent) => {
    const x0 = e.clientX;
    const y0 = e.clientY;
    let moving = false;
    let lastY = y0;
    let target: { line: number; before: boolean; side: ImgAlign } | null = null;
    let ghost: HTMLElement | null = null;
    let marker: HTMLElement | null = null;
    let raf = 0;
    const scroller = (): HTMLElement => (view.scrollDOM.scrollHeight > view.scrollDOM.clientHeight + 1 ? view.scrollDOM : ((view.dom.closest('.glue') as HTMLElement | null) ?? view.scrollDOM));
    const place = (x: number, y: number) => {
      const rect = view.contentDOM.getBoundingClientRect();
      const block = view.lineBlockAtHeight(Math.max(0, y - view.documentTop));
      const line = view.state.doc.lineAt(block.from);
      const before = y < view.documentTop + block.top + block.height / 2;
      const rel = (x - rect.left) / Math.max(1, rect.width);
      const side: ImgAlign = rel < 0.3 ? 'left' : rel > 0.7 ? 'right' : 'both';
      target = { line: line.number, before, side };
      const my = view.documentTop + (before ? block.top : block.bottom);
      const w = Math.max(40, rect.width);
      const part = side === 'both' ? w * 0.4 : w * 0.45;
      marker!.style.left = `${side === 'right' ? rect.left + w - part : side === 'both' ? rect.left + (w - part) / 2 : rect.left}px`;
      marker!.style.width = `${part}px`;
      marker!.style.top = `${my - 2}px`;
      marker!.dataset.label = side === 'left' ? '◧ 왼쪽에 · 글이 오른쪽을 채움' : side === 'right' ? '◨ 오른쪽에 · 글이 왼쪽을 채움' : '▣ 가운데에 · 글이 양옆을 채움';
      ghost!.style.left = `${x + 14}px`;
      ghost!.style.top = `${y + 14}px`;
    };
    const autoscroll = () => {
      const sc = scroller();
      const s = sc.getBoundingClientRect();
      const edge = 48;
      if (lastY < s.top + edge) sc.scrollTop -= Math.ceil((s.top + edge - lastY) / 4);
      else if (lastY > s.bottom - edge) sc.scrollTop += Math.ceil((lastY - (s.bottom - edge)) / 4);
      raf = requestAnimationFrame(autoscroll);
    };
    const move = (ev: PointerEvent) => {
      lastY = ev.clientY;
      if (!moving) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
        moving = true;
        deactivate();
        wrap.classList.add('moving');
        document.body.classList.add('gb-img-moving');
        ghost = document.createElement('div');
        ghost.className = 'gb-img-ghost';
        const img = wrap.querySelector('img');
        if (img?.src) ghost.appendChild(Object.assign(document.createElement('img'), { src: img.src }));
        marker = document.createElement('div');
        marker.className = 'gb-img-drop';
        document.body.append(ghost, marker);
        raf = requestAnimationFrame(autoscroll);
      }
      place(ev.clientX, ev.clientY);
    };
    const end = (ok: boolean) => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onCancel, true);
      window.removeEventListener('keydown', onKey, true);
      cancelAnimationFrame(raf);
      ghost?.remove();
      marker?.remove();
      wrap.classList.remove('moving');
      document.body.classList.remove('gb-img-moving');
      const t = target as { line: number; before: boolean; side: ImgAlign } | null;
      if (ok && moving && t) {
        const r = range();
        if (r) {
          // 옆에 두면 글이 옆을 채우도록 (100%면 절반, 양옆이면 40%)
          const o: ImgLook = { ...r.look, a: t.side };
          if (t.side === 'both' && (o.w ?? 100) > 60) o.w = 40;
          else if (t.side !== 'both' && (o.w ?? 100) >= 100) o.w = 50;
          moveTo(t.line, t.before, imageMarkup(r.alt, r.url, o, r.caption));
        }
      }
    };
    const onUp = () => end(true);
    const onCancel = () => end(false);
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        end(false);
      }
    };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onCancel, true);
    window.addEventListener('keydown', onKey, true);
  };
}
