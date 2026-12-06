// 거품 편집 창 (Ulysses 방식): 링크·각주·주석·그림 거품을 누르면 작은 창이 떠서 내용을 고친다.
import { useEffect, useRef, useState } from 'react';
import { EditorView } from '@codemirror/view';
import { parse } from './markup';
import { imageMarkup, splitDest, splitLook, type ImgLook } from './imageTools';

export type BubbleKind = 'link' | 'footnote' | 'annotation' | 'image';
export interface BubbleInfo {
  kind: BubbleKind;
  from: number;
  to: number;
  x: number;
  y: number;
  text: string;
  url: string;
  title: string;
  note: string;
  /** 그림 크기·위치 (그림만) */
  look?: ImgLook;
}

type Sp = { k: string; s: number; e: number; ts: number; te: number; xs: number | null; xe: number | null };

/** 거품을 눌렀을 때 그 마크업 정보 (거품이 아니면 null) */
export function bubbleAt(view: EditorView, target: HTMLElement): BubbleInfo | null {
  const t = target.closest('.gb-link, .gb-annotation, .gb-fn, .gb-imgprev') as HTMLElement | null;
  if (!t || t.classList.contains('gb-video')) return null;
  const kind: BubbleKind = t.classList.contains('gb-fn') ? 'footnote' : t.classList.contains('gb-imgprev') ? 'image' : t.classList.contains('gb-link') ? 'link' : 'annotation';
  let pos: number;
  try {
    pos = view.posAtDOM(t);
  } catch {
    return null;
  }
  const line = view.state.doc.lineAt(pos);
  const off = pos - line.from;
  const spans = parse(line.text).flatMap((l) => l.i as unknown as Sp[]);
  const sp = spans.filter((x) => x.k === kind && x.s <= off && x.e >= off).sort((a, b) => a.e - a.s - (b.e - b.s))[0];
  if (!sp) return null;
  // 커서가 그 안에 있어 원문이 보이는 중이면 거품이 아님 (보통 클릭)
  const sel = view.state.selection.main;
  if (kind !== 'image' && sel.from <= line.from + sp.e && sel.to >= line.from + sp.s) return null;
  const src = line.text;
  const inner = src.slice(sp.ts, sp.te);
  const extra = sp.xs != null && sp.xe != null ? src.slice(sp.xs, sp.xe) : '';
  const [url, title0] = kind === 'link' || kind === 'image' ? splitDest(extra) : ['', ''];
  // 그림은 제목 자리 맨 앞의 크기·위치(w=50 a=center)를 따로 두고 캡션만 보여 준다
  const { look, caption } = kind === 'image' ? splitLook(title0) : { look: undefined, caption: title0 };
  const title = caption;
  const r = t.getBoundingClientRect();
  return {
    kind,
    from: line.from + sp.s,
    to: line.from + sp.e,
    x: r.left,
    y: r.bottom,
    text: kind === 'footnote' ? '' : inner,
    url,
    title,
    note: kind === 'footnote' ? inner : kind === 'annotation' ? extra : '',
    look,
  };
}

const NAMES: Record<BubbleKind, string> = { link: '링크', footnote: '각주', annotation: '주석', image: '그림' };

export function BubblePop({ info, onApply, onRemove, onOpen, onClose }: { info: BubbleInfo; onApply(markup: string): void; onRemove(keep: string): void; onOpen(url: string): void; onClose(): void }) {
  const [f, setF] = useState(info);
  const first = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  useEffect(() => {
    setF(info);
    setTimeout(() => {
      const el = first.current;
      if (!el) return;
      el.focus();
      const n = el.value.length;
      el.setSelectionRange(n, n);
    }, 0);
  }, [info]);
  const dest = (u: string, t: string) => (t.trim() ? `${u.trim()} "${t.trim().replace(/"/g, "'")}"` : u.trim());
  const build = () =>
    f.kind === 'link'
      ? `[${f.text}](${dest(f.url, f.title)})`
      : f.kind === 'image'
        ? imageMarkup(f.text, f.url.trim(), f.look ?? {}, f.title)
        : f.kind === 'footnote'
          ? `^[${f.note}]`
          : `{${f.text}}{>>${f.note}<<}`;
  const apply = () => {
    // 새 링크인데 주소를 비워 두면 아무것도 바꾸지 않음
    if ((f.kind === 'link' || f.kind === 'image') && !f.url.trim()) return onClose();
    onApply(build());
    onClose();
  };
  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') onClose();
    if (e.key === 'Enter' && !e.shiftKey && !(e.nativeEvent as KeyboardEvent).isComposing) {
      e.preventDefault();
      apply();
    }
  };
  const field = (label: string, k: 'text' | 'url' | 'title' | 'note', ph: string, firstOne = false, area = false) => (
    <label className="bp-row">
      <span>{label}</span>
      {area ? (
        <textarea ref={firstOne ? first : undefined} rows={3} value={f[k]} placeholder={ph} onChange={(e) => setF({ ...f, [k]: e.target.value })} onKeyDown={key} />
      ) : (
        <input ref={firstOne ? first : undefined} value={f[k]} placeholder={ph} onChange={(e) => setF({ ...f, [k]: e.target.value })} onKeyDown={key} />
      )}
    </label>
  );
  const left = Math.max(8, Math.min(info.x, window.innerWidth - 340));
  const top = Math.min(info.y + 6, window.innerHeight - 240);
  return (
    <div className="ctx-back" onMouseDown={onClose}>
      <div className="bubble-pop" style={{ left, top }} onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label={NAMES[info.kind]}>
        <b className="bp-title">{NAMES[info.kind]}</b>
        {f.kind === 'link' && (
          <>
            {field('주소', 'url', 'https://', true)}
            {field('글', 'text', '보이는 글')}
            {field('제목', 'title', '마우스를 올리면 보이는 설명 (없어도 됨)')}
          </>
        )}
        {f.kind === 'image' && (
          <>
            {field('주소', 'url', '그림 파일·주소', true)}
            {field('설명', 'text', '그림 설명 (대체 글)')}
            {field('제목', 'title', '캡션 (없어도 됨)')}
          </>
        )}
        {f.kind === 'footnote' && field('각주', 'note', '각주 내용', true, true)}
        {f.kind === 'annotation' && (
          <>
            {field('주석', 'note', '주석 내용', true, true)}
            {field('글', 'text', '주석을 단 글')}
          </>
        )}
        <div className="bp-btns">
          {(f.kind === 'link' || f.kind === 'image') && f.url.trim() && (
            <button onClick={() => onOpen(f.url.trim())}>열기</button>
          )}
          <button className="danger-btn" onClick={() => (onRemove(f.kind === 'link' || f.kind === 'annotation' ? f.text : ''), onClose())}>
            {f.kind === 'link' ? '링크 풀기' : f.kind === 'annotation' ? '주석 풀기' : '지우기'}
          </button>
          <span className="grow" />
          <button onClick={onClose}>취소</button>
          <button className="primary" onClick={apply}>
            적용
          </button>
        </div>
      </div>
    </div>
  );
}
