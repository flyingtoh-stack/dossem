// 글방 아이콘 — 직접 그린 선 아이콘 (20×20 격자). 다른 앱의 아이콘을 쓰지 않는다.
import type { ReactNode } from 'react';

const P: Record<string, ReactNode> = {
  // 화면 단추
  backlib: <path d="M10.5 4.5L5 10l5.5 5.5 M15.5 4.5L10 10l5.5 5.5" />,
  newgroup: (
    <>
      <path d="M2.5 5.5V15a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1V7.5a1 1 0 0 0-1-1H9.5L8 4.5H3.5a1 1 0 0 0-1 1z" />
      <path d="M5.5 11h3.5 M5.5 13.5h6" />
      <circle cx="15.5" cy="5" r="3.2" fill="currentColor" stroke="none" />
      <path d="M15.5 3.4v3.2 M13.9 5h3.2" stroke="var(--btn-bg-solid, #fff)" strokeWidth="1.3" />
    </>
  ),
  sidebar: <path d="M2.5 4.5a1.5 1.5 0 0 1 1.5-1.5h12a1.5 1.5 0 0 1 1.5 1.5v11a1.5 1.5 0 0 1-1.5 1.5H4a1.5 1.5 0 0 1-1.5-1.5z M7.5 3v14 M4.3 6h1.6 M4.3 8.5h1.6" />,
  panel: <path d="M2.5 4.5a1.5 1.5 0 0 1 1.5-1.5h12a1.5 1.5 0 0 1 1.5 1.5v11a1.5 1.5 0 0 1-1.5 1.5H4a1.5 1.5 0 0 1-1.5-1.5z M12.5 3v14 M14.1 6h1.6 M14.1 8.5h1.6" />,
  filter: <path d="M3 5.5h14 M5.5 10h9 M8 14.5h4" />,
  compose: <path d="M15.5 11.5V16a1 1 0 0 1-1 1h-10a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1H9 M14.3 2.7l3 3-7 7H7.3v-3z" />,
  search: <path d="M8.8 15a6.2 6.2 0 1 0 0-12.4 6.2 6.2 0 0 0 0 12.4z M13.3 13.3L17.5 17.5" />,
  link: <path d="M8.2 11.8l3.6-3.6 M6.4 8.9L4.6 10.7a3 3 0 0 0 4.2 4.2l1.8-1.8 M13.6 11.1l1.8-1.8a3 3 0 0 0-4.2-4.2L9.4 6.9" />,
  share: <path d="M10 12.5V2.5 M6.5 6L10 2.5 13.5 6 M5 9H4a1 1 0 0 0-1 1v6.5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V10a1 1 0 0 0-1-1h-1" />,
  publish: <path d="M10 13V3 M6.5 6.5L10 3l3.5 3.5 M4 13.5v2.5a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-2.5" />,
  open: <path d="M2.5 15.5v-11a1 1 0 0 1 1-1h4l1.5 1.5h6a1 1 0 0 1 1 1V8 M2.5 15.5L5 9h13l-2.5 6.5z" />,
  cloud: <path d="M5.5 15.5a3.8 3.8 0 0 1-.4-7.6 5 5 0 0 1 9.6-1.2 3.9 3.9 0 0 1 .8 8.8z" />,
  inbox: <path d="M2.5 11.5l2.2-7.2a1 1 0 0 1 1-.8h8.6a1 1 0 0 1 1 .8l2.2 7.2v4a1 1 0 0 1-1 1H3.5a1 1 0 0 1-1-1z M2.5 11.5h4.2l1 2h4.6l1-2h4.2" />,
  chart: <path d="M3 3v14h14 M5.5 13l3.5-4 3 2.5 4.5-6 M13.5 5.5h3v3" />,
  exportdoc: <path d="M5 2.5h6.5l3.5 3.5v11a.5.5 0 0 1-.5.5h-9.5a.5.5 0 0 1-.5-.5v-14a.5.5 0 0 1 .5-.5z M11.5 2.5V6h3.5 M10 15V9 M7.5 11.5L10 9l2.5 2.5" />,
  more: (
    <>
      <circle cx="10" cy="10" r="7.5" />
      <circle cx="6.8" cy="10" r=".9" fill="currentColor" stroke="none" />
      <circle cx="10" cy="10" r=".9" fill="currentColor" stroke="none" />
      <circle cx="13.2" cy="10" r=".9" fill="currentColor" stroke="none" />
    </>
  ),
  target: (
    <>
      <circle cx="10" cy="10" r="7.5" />
      <circle cx="10" cy="10" r="4.3" />
      <circle cx="10" cy="10" r="1.3" fill="currentColor" stroke="none" />
    </>
  ),
  spell: <path d="M2.5 15.5L6.3 5h.4l3.8 10.5 M3.9 12h5.2 M11.5 12.3l2.3 2.4 4.2-5" />,
  trash: <path d="M3.5 5.5h13 M8 5.5V3.5h4v2 M5 5.5l.8 11a1 1 0 0 0 1 .9h6.4a1 1 0 0 0 1-.9l.8-11 M8.3 8.5v6 M11.7 8.5v6" />,
  gear: (
    <>
      <circle cx="10" cy="10" r="2.6" />
      <path d="M10 2.5v2 M10 15.5v2 M2.5 10h2 M15.5 10h2 M4.7 4.7l1.4 1.4 M13.9 13.9l1.4 1.4 M4.7 15.3l1.4-1.4 M13.9 6.1l1.4-1.4" />
      <circle cx="10" cy="10" r="5.4" />
    </>
  ),
  grid: <path d="M3.5 3.5h5v5h-5z M11.5 3.5h5v5h-5z M3.5 11.5h5v5h-5z M11.5 11.5h5v5h-5z" />,
  linechart: <path d="M2.5 14.5l4.5-5 3.5 3 6.5-7.5 M5.5 9.5l1.5-0.5" />,
  listicon: <path d="M3 5h.01 M6.5 5h11 M3 10h.01 M6.5 10h11 M3 15h.01 M6.5 15h11" />,
  images: <path d="M5.5 5.5V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-1.5 M2.5 8a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-10a1 1 0 0 1-1-1z M2.5 14.5l3.5-3.5 3 3 2-2 3.5 3.5 M6.5 10.5h.01" />,
  comment: <path d="M3 4.5a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v8.5a1 1 0 0 1-1 1H9l-4 3v-3H4a1 1 0 0 1-1-1z M6.5 7.5h7 M6.5 10.5h4.5" />,
  sliders: <path d="M3.5 6h8 M15 6h1.5 M3.5 14h2 M9 14h7.5 M13.2 4v4 M7.2 12v4" />,
  plusc: (
    <>
      <circle cx="10" cy="10" r="7.5" />
      <path d="M10 6.5v7 M6.5 10h7" />
    </>
  ),
  star: <path d="M10 2.5l2.3 4.8 5.2.7-3.8 3.6.9 5.2L10 14.3l-4.6 2.5.9-5.2-3.8-3.6 5.2-.7z" />,
  // 그룹 아이콘
  sheets: <path d="M7 2.5h6l3.5 3.5v8.5a.5.5 0 0 1-.5.5H7a.5.5 0 0 1-.5-.5V3a.5.5 0 0 1 .5-.5z M13 2.5V6h3.5 M4 5.5v11a1 1 0 0 0 1 1h8.5 M9 9h5 M9 11.5h5" />,
  doc: <path d="M5 2.5h6.5L15 6v11a.5.5 0 0 1-.5.5h-9a.5.5 0 0 1-.5-.5V3a.5.5 0 0 1 .5-.5z M11.5 2.5V6H15 M7.5 9.5h5 M7.5 12h5 M7.5 14.5h3" />,
  folder: <path d="M2.5 5.5V15a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1V7.5a1 1 0 0 0-1-1H9.5L8 4.5H3.5a1 1 0 0 0-1 1z" />,
  book: <path d="M3 4a1 1 0 0 1 1-1h4.5A1.5 1.5 0 0 1 10 4.5V17a1.5 1.5 0 0 0-1.5-1.5H4a1 1 0 0 1-1-1z M17 4a1 1 0 0 0-1-1h-4.5A1.5 1.5 0 0 0 10 4.5V17a1.5 1.5 0 0 1 1.5-1.5H16a1 1 0 0 0 1-1z" />,
  heart: <path d="M10 16.5s-6.5-3.8-6.5-8.3A3.6 3.6 0 0 1 10 6a3.6 3.6 0 0 1 6.5 2.2c0 4.5-6.5 8.3-6.5 8.3z" />,
  bulb: <path d="M7.5 14.5h5 M8 17h4 M10 2.5a5 5 0 0 0-3 9c.6.5 1 1.2 1 2v1h4v-1c0-.8.4-1.5 1-2a5 5 0 0 0-3-9z" />,
  flag: <path d="M4.5 17.5V3 M4.5 3.5h10l-2 3.5 2 3.5h-10" />,
  pen: <path d="M13 3l4 4-9.5 9.5H3.5v-4z M11 5l4 4" />,
  bookmark: <path d="M5.5 2.5h9a.5.5 0 0 1 .5.5v14.5L10 14l-5 3.5V3a.5.5 0 0 1 .5-.5z" />,
  calendar: <path d="M3 5.5a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1V16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z M3 8.5h14 M6.5 2.5v4 M13.5 2.5v4" />,
  people: <path d="M7.5 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M2 17a5.5 5.5 0 0 1 11 0 M13.5 3.2a3 3 0 0 1 0 5.6 M15 11.7a5.5 5.5 0 0 1 3 5.3" />,
  globe: <path d="M10 17.5a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15z M2.5 10h15 M10 2.5c2 2 3 4.5 3 7.5s-1 5.5-3 7.5c-2-2-3-4.5-3-7.5s1-5.5 3-7.5z" />,
  music: <path d="M7.5 15V4.5l9-2V13 M7.5 15a2.3 2.3 0 1 1-4.6 0 2.3 2.3 0 0 1 4.6 0z M16.5 13a2.3 2.3 0 1 1-4.6 0 2.3 2.3 0 0 1 4.6 0z" />,
  camera: <path d="M2.5 7a1 1 0 0 1 1-1h3l1.5-2h4l1.5 2h3a1 1 0 0 1 1 1v8.5a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1z M10 14a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" />,
  tag: <path d="M2.5 3.5v5.6l8.4 8.4 6.6-6.6-8.4-8.4H3.5a1 1 0 0 0-1 1z M6.5 7.5a1 1 0 1 0 0-2 1 1 0 0 0 0 2z" />,
  archive: <path d="M2.5 4a1 1 0 0 1 1-1h13a1 1 0 0 1 1 1v2.5h-15z M3.5 6.5V16a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V6.5 M8 10h4" />,
  leaf: <path d="M4 16c0-7 4.5-12 13-12.5C16.5 12 11 16 4 16z M4 16l7-7" />,
  coffee: <path d="M3.5 7.5h11v5a4 4 0 0 1-4 4h-3a4 4 0 0 1-4-4z M14.5 9h1.5a2 2 0 0 1 0 4h-1.5 M7 2.5v2.5 M10 2.5v2.5" />,
};

export function Ico({ name, size = 19 }: { name: string; size?: number }) {
  return (
    <svg className="ico" width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {P[name] ?? P.doc}
    </svg>
  );
}

/** 그룹에 고를 수 있는 아이콘 (앞의 둘은 바로 보이고, 나머지는 ⋯ 안에) */
export const GROUP_ICONS = ['sheets', 'folder', 'doc', 'book', 'star', 'heart', 'bulb', 'flag', 'pen', 'bookmark', 'calendar', 'people', 'globe', 'music', 'camera', 'tag', 'archive', 'leaf', 'coffee', 'inbox'];

/** 그룹 색 12가지 (이름 → 색). 'none'은 기본 글자색 */
export const GROUP_COLORS: [string, string][] = [
  ['white', '#f2f2f2'],
  ['red', '#e5534b'],
  ['orange', '#f0883e'],
  ['yellow', '#e3b341'],
  ['green', '#57ab5a'],
  ['teal', '#39c5cf'],
  ['blue', '#4184e4'],
  ['indigo', '#7d7ff0'],
  ['purple', '#b867e6'],
  ['pink', '#ec5b7a'],
  ['brown', '#b08868'],
  ['gray', '#9a9aa2'],
];

export const colorOf = (name?: string | null) => GROUP_COLORS.find(([n]) => n === name)?.[1];
