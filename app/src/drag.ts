// 끌어서 옮기기 (마우스로 직접 — 파일 끌어 놓기와 부딪치지 않게 브라우저 끌기 기능은 쓰지 않는다)
// 놓을 수 있는 곳은 data-drop 속성으로 표시한다:
//   data-drop="sheet"  data-path  data-next   … 시트 목록 줄 (위·아래 절반으로 앞·뒤)
//   data-drop="group"  data-path  data-parent data-next … 사이드바 그룹 (위 30% 앞, 아래 30% 뒤, 가운데 안으로)
//   data-drop="box"    data-path  … 시트만 받는 곳 (문서함·본문 전체·추가자료·마크다운 폴더)

export type DragKind = "sheet" | "group";
export interface DropResult {
  /** 시트를 이 그룹·폴더 안으로 (before: 이 시트 앞, 없으면 맨 뒤) */
  into?: { group: string; before?: string };
  /** 그룹을 parent 안 before 앞으로 */
  group?: { parent: string; before?: string };
}

let suppressClick = false;
/** 끌기가 끝난 직후 생기는 클릭은 무시 */
export const dragJustEnded = () => suppressClick;

function clear() {
  document
    .querySelectorAll(".drop-into,.drop-before,.drop-after")
    .forEach((el) =>
      el.classList.remove("drop-into", "drop-before", "drop-after"),
    );
}

/** 마우스를 누른 곳에서 5px 넘게 움직이면 끌기 시작 */
export function beginDrag(
  e: React.MouseEvent,
  kind: DragKind,
  paths: string[],
  label: string,
  onDrop: (r: DropResult) => void,
) {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
  // 맥(WebKit)이 글자 고르기·자체 끌기(그림·글 끌기)를 시작하면 마우스 이동이 우리에게 오지 않는다 → 막는다
  e.preventDefault();
  window.getSelection()?.removeAllRanges();
  const x0 = e.clientX;
  const y0 = e.clientY;
  let ghost: HTMLDivElement | null = null;
  let result: DropResult | null = null;

  const move = (ev: MouseEvent) => {
    if (!ghost) {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
      ghost = document.createElement("div");
      ghost.className = "drag-ghost";
      ghost.textContent =
        paths.length > 1 ? `${label} 외 ${paths.length - 1}개` : label;
      document.body.appendChild(ghost);
      document.body.classList.add("dragging");
    }
    ghost.style.transform = `translate(${ev.clientX + 12}px, ${ev.clientY + 10}px)`;
    clear();
    result = null;
    const el = (
      document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null
    )?.closest<HTMLElement>("[data-drop]");
    if (!el) return;
    const d = el.dataset;
    const path = d.path ?? "";
    if (paths.includes(path)) return;
    const r = el.getBoundingClientRect();
    const f = (ev.clientY - r.top) / r.height;
    if (kind === "sheet") {
      if (d.drop === "sheet") {
        const group = d.group ?? "";
        if (!group) return;
        if (f < 0.5) {
          el.classList.add("drop-before");
          result = { into: { group, before: path } };
        } else {
          el.classList.add("drop-after");
          result = { into: { group, before: d.next || undefined } };
        }
      } else if (d.drop === "group" || d.drop === "box") {
        el.classList.add("drop-into");
        result = { into: { group: path } };
      }
    } else if (kind === "group" && d.drop === "group") {
      if (paths.some((p) => path.startsWith(`${p}/`))) return; // 자기 안으로는 안 됨
      if (f < 0.3) {
        el.classList.add("drop-before");
        result = { group: { parent: d.parent ?? "", before: path } };
      } else if (f > 0.7) {
        el.classList.add("drop-after");
        result = {
          group: { parent: d.parent ?? "", before: d.next || undefined },
        };
      } else {
        el.classList.add("drop-into");
        result = { group: { parent: path } };
      }
    } else if (kind === "group" && d.drop === "box" && d.container === "1") {
      el.classList.add("drop-into");
      result = { group: { parent: path } };
    }
  };

  const up = () => {
    window.removeEventListener("mousemove", move);
    window.removeEventListener("mouseup", up);
    clear();
    if (ghost) {
      ghost.remove();
      document.body.classList.remove("dragging");
      suppressClick = true;
      setTimeout(() => (suppressClick = false), 0);
      if (result) onDrop(result);
    }
  };
  window.addEventListener("mousemove", move);
  window.addEventListener("mouseup", up);
}
