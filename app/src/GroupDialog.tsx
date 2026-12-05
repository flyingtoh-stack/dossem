// 새 그룹 / 그룹 편집: 이름 · 색상 12가지 · 아이콘 (앞의 둘 + ⋯ 더 보기)
import { useEffect, useRef, useState } from 'react';
import { GROUP_COLORS, GROUP_ICONS, Ico } from './Icons';

export interface GroupDraft {
  name: string;
  color: string | null;
  icon: string;
}

interface Props {
  title: string;
  value: GroupDraft;
  onDone(g: GroupDraft): void;
  onCancel(): void;
}

export function GroupDialog({ title, value, onDone, onCancel }: Props) {
  const [g, setG] = useState<GroupDraft>(value);
  const [more, setMore] = useState(!['sheets', 'folder'].includes(value.icon));
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    requestAnimationFrame(() => input.current?.select());
  }, []);
  const quick = ['sheets', 'folder'];
  return (
    <div className="overlay" onMouseDown={onCancel}>
      <form
        className="panel group-dialog"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === 'Escape' && onCancel()}
        onSubmit={(e) => {
          e.preventDefault();
          if (g.name.trim()) onDone({ ...g, name: g.name.trim() });
        }}
      >
        <h2>{title}</h2>
        <label className="gd-name">
          <span>이름:</span>
          <input ref={input} value={g.name} onChange={(e) => setG({ ...g, name: e.target.value })} />
        </label>
        <div className="gd-body">
          <div className="gd-colors">
            <span>색상:</span>
            <div className="gd-swatches">
              {GROUP_COLORS.map(([n, hex]) => (
                <button
                  type="button"
                  key={n}
                  className={`gd-swatch${(g.color ?? 'white') === n ? ' on' : ''}`}
                  style={{ background: hex }}
                  title={n}
                  onClick={() => setG({ ...g, color: n === 'white' ? null : n })}
                />
              ))}
            </div>
          </div>
          <div className="gd-sep" />
          <div className="gd-icons">
            <span>아이콘:</span>
            <div className="gd-quick">
              {quick.map((ic) => (
                <button type="button" key={ic} className={`gd-icon${g.icon === ic ? ' on' : ''}`} onClick={() => setG({ ...g, icon: ic })} title={ic === 'sheets' ? '시트' : '폴더'}>
                  <Ico name={ic} size={26} />
                </button>
              ))}
              <button type="button" className={`gd-icon${!quick.includes(g.icon) ? ' on' : ''}`} onClick={() => setMore((m) => !m)} title="다른 아이콘">
                {quick.includes(g.icon) ? <Ico name="more" size={26} /> : <Ico name={g.icon} size={26} />}
              </button>
            </div>
          </div>
        </div>
        {more && (
          <div className="gd-grid">
            {GROUP_ICONS.map((ic) => (
              <button type="button" key={ic} className={`gd-icon small${g.icon === ic ? ' on' : ''}`} onClick={() => setG({ ...g, icon: ic })}>
                <Ico name={ic} size={20} />
              </button>
            ))}
          </div>
        )}
        <div className="gd-foot">
          <button type="button" onClick={onCancel}>
            취소
          </button>
          <button type="submit" className="primary" disabled={!g.name.trim()}>
            완료
          </button>
        </div>
      </form>
    </div>
  );
}
