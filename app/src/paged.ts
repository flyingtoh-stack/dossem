// 쪽 나누기 (paged.js) — 내보내기 미리보기·양면 보기·PDF 인쇄에서 실제 쪽 모양 그대로
import { Previewer } from 'pagedjs';
import { highlightCodeIn, renderMathIn } from './rich';

let current: { polisher?: { destroy(): void } } | null = null;

/** 앞서 넣은 쪽 꾸밈을 치운다 (화면 다른 곳에 영향 없게) */
export function clearPages() {
  try {
    current?.polisher?.destroy();
  } catch {
    /* 이미 치움 */
  }
  current = null;
}

/** html(내보낸 조각)을 css(쪽·본문 꾸밈)로 쪽을 나눠 target에 그린다. 쪽 수를 돌려준다 */
export async function renderPages(html: string, css: string, target: HTMLElement): Promise<number> {
  clearPages();
  target.innerHTML = '';
  const holder = document.createElement('div');
  holder.innerHTML = html;
  // 그림 크기를 알아야 쪽을 바르게 나눈다
  await Promise.all(
    [...holder.querySelectorAll('img')].map(
      (img) =>
        new Promise((r) => {
          const i = new Image();
          i.onload = i.onerror = r;
          i.src = img.src;
        }),
    ),
  );
  renderMathIn(holder);
  highlightCodeIn(holder);
  const tpl = document.createElement('template');
  tpl.innerHTML = holder.innerHTML;
  const p = new Previewer();
  current = p as unknown as typeof current;
  const flow = await p.preview(tpl.content, [{ 'geulbang-page.css': css }], target);
  return flow.total as number;
}
