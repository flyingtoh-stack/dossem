// 본문 스크롤 막대 (Ulysses처럼): 글이 창보다 길어 실제로 넘칠 때만 보인다.
// 본문 위·아래 여백(마지막 줄을 가운데까지 올려 쓰는 자리, 타자기 모드 여백)은 빼고 따진다 —
// 그 여백 때문에 짧은 글에서도 막대가 보이던 것을 없앤다.
const SEL = '.editor-host .cm-scroller, .glue';

/** 여백을 뺀 실제 글 높이가 보이는 높이보다 큰가 */
export function needsScroll(scrollHeight: number, padTop: number, padBottom: number, clientHeight: number): boolean {
  return scrollHeight - padTop - padBottom > clientHeight + 1;
}

function check() {
  for (const el of document.querySelectorAll<HTMLElement>(SEL)) {
    const cs = getComputedStyle(el);
    const need = needsScroll(el.scrollHeight, parseFloat(cs.paddingTop) || 0, parseFloat(cs.paddingBottom) || 0, el.clientHeight);
    if (el.classList.contains('sb-need') !== need) el.classList.toggle('sb-need', need);
  }
}

let queued = false;
function soon() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    check();
  });
}

export function installScrollbars() {
  for (const t of ['input', 'keyup', 'paste', 'cut', 'drop', 'click', 'resize']) window.addEventListener(t, soon, { passive: true, capture: true });
  // 시트를 바꾸거나 글꼴·크기가 바뀌는 경우도 놓치지 않게 가끔 확인 (가벼움)
  window.setInterval(check, 700);
}
