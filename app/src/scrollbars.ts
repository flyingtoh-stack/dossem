// 본문 스크롤 막대 (Ulysses처럼): 쓰는 동안은 숨기고, 휠·트랙패드로 스크롤하거나 오른쪽 끝에 마우스를 대면 잠깐 보인다.
// 본문 아래(타자기 모드는 위에도) 여백 때문에 글이 짧아도 늘 조금 스크롤되므로,
// 맥에서 마우스를 쓰면 막대가 계속 보이던 것을 숨긴다.
const SEL = '.editor-host .cm-scroller, .glue';
const timers = new WeakMap<Element, number>();

function show(el: Element) {
  if (!el.classList.contains('sb-on')) el.classList.add('sb-on');
  const t = timers.get(el);
  if (t) window.clearTimeout(t);
  timers.set(
    el,
    window.setTimeout(() => {
      el.classList.remove('sb-on');
      timers.delete(el);
    }, 1200),
  );
}

export function installScrollbars() {
  window.addEventListener(
    'wheel',
    (e) => {
      const el = (e.target as Element | null)?.closest?.(SEL);
      if (el) show(el);
    },
    { capture: true, passive: true },
  );
  // 오른쪽 끝 14px에 마우스를 대면 막대를 보여 줘 끌 수 있게
  window.addEventListener(
    'mousemove',
    (e) => {
      const el = (e.target as Element | null)?.closest?.(SEL);
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.right - e.clientX < 14 && el.scrollHeight > el.clientHeight + 1) show(el);
    },
    { passive: true },
  );
}
