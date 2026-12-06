// 작은 찾기 창: ⌘O 빠르게 열기 · ⇧⌘F 라이브러리 검색 · ⌘9 마크업 목록 (같은 모양)
import { useEffect, useRef, useState } from 'react';

export interface PaletteItem {
  key: string;
  title: string;
  sub?: string;
}

interface Props {
  placeholder: string;
  load(query: string): Promise<PaletteItem[]>;
  onPick(item: PaletteItem): void;
  onClose(): void;
}

export function Palette({ placeholder, load, onPick, onClose }: Props) {
  const [q, setQ] = useState('');
  const [items, setItems] = useState<PaletteItem[]>([]);
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const seq = useRef(0);

  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    const n = ++seq.current;
    void load(q).then((r) => {
      if (n === seq.current) {
        setItems(r);
        setSel(0);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="palette" role="dialog" aria-label={placeholder} onMouseDown={(e) => e.stopPropagation()}>
        <input
          ref={input}
          value={q}
          placeholder={placeholder}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Escape') onClose();
            else if (e.key === 'ArrowDown') {
              e.preventDefault();
              setSel((s) => Math.min(s + 1, items.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setSel((s) => Math.max(s - 1, 0));
            } else if (e.key === 'Enter' && items[sel]) onPick(items[sel]);
          }}
        />
        <ul role="listbox">
          {items.map((it, i) => (
            <li key={it.key} role="option" aria-selected={i === sel} className={i === sel ? 'sel' : ''} onMouseEnter={() => setSel(i)} onClick={() => onPick(it)}>
              <b>{it.title || '(제목 없음)'}</b>
              {it.sub && <span>{it.sub}</span>}
            </li>
          ))}
          {!items.length && <li className="empty">찾은 것이 없습니다</li>}
        </ul>
      </div>
    </div>
  );
}

/** ⌘9 마크업 목록 */
export const MARKUPS: { key: string; title: string; before: string; after?: string; line?: boolean }[] = [
  { key: 'h1', title: '제목 1', before: '# ', line: true },
  { key: 'h2', title: '제목 2', before: '## ', line: true },
  { key: 'h3', title: '제목 3', before: '### ', line: true },
  { key: 'h4', title: '제목 4', before: '#### ', line: true },
  { key: 'h5', title: '제목 5', before: '##### ', line: true },
  { key: 'h6', title: '제목 6', before: '###### ', line: true },
  { key: 'strong', title: '굵게', before: '**' },
  { key: 'em', title: '기울임', before: '_' },
  { key: 'mark', title: '하이라이트 ::', before: '::' },
  { key: 'del', title: '지울 표시 ||', before: '||' },
  { key: 'comment', title: '인라인 코멘트 ++', before: '++' },
  { key: 'code', title: '코드', before: '`' },
  { key: 'link', title: '링크', before: '[', after: '](https://)' },
  { key: 'fn', title: '각주', before: '^[', after: ']' },
  { key: 'ann', title: '주석', before: '{', after: '}{>>메모<<}' },
  { key: 'image', title: '그림', before: '![설명](', after: ')' },
  { key: 'quote', title: '인용', before: '> ', line: true },
  { key: 'ul', title: '목록 (점)', before: '- ', line: true },
  { key: 'ol', title: '목록 (번호)', before: '1. ', line: true },
  { key: 'cblock', title: '코멘트 블록 %%', before: '%% ', line: true },
  { key: 'hr', title: '구분선', before: '\n----\n', line: true },
  { key: 'toc', title: '목차 (toc)', before: '(toc)\n', line: true },
  { key: 'tbl:rowBelow', title: '표: 아래에 줄 넣기', before: '' },
  { key: 'tbl:colRight', title: '표: 오른쪽에 열 넣기', before: '' },
  { key: 'tbl:delRow', title: '표: 이 줄 지우기', before: '' },
  { key: 'tbl:delCol', title: '표: 이 열 지우기', before: '' },
  { key: 'tbl:caption', title: '표: 표 제목 넣기 (표 아래 ‘: 제목’)', before: '' },
  { key: 'table', title: '표', before: '\n| 제목 | 제목 |\n|---|---|\n| 내용 | 내용 |\n', line: true },
];
