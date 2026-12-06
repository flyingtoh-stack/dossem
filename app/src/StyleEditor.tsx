// 내보내기 스타일 편집: 값을 바꾸면 오른쪽 견본이 바로 바뀐다. 기본 스타일을 고치면 ‘내 스타일’로 따로 저장.
import { useEffect, useState } from 'react';
import { api, type ExportStyle } from './api';
import { confirmAsk } from './Dialog';

const SAMPLE = `<h1>첫째 장</h1><p>바람이 불었다. 창밖의 나무가 천천히 흔들리고, 오래된 시계가 열두 번 울렸다. 그는 펜을 내려놓고 <mark>마지막 문장</mark>을 다시 읽었다.</p><p>글은 아직 끝나지 않았다. 그러나 오늘은 여기까지면 충분했다.<sup>1</sup></p><blockquote><p>쓰는 사람은 매일 조금씩 쓴다.</p></blockquote><h2>둘째 마당</h2><p>다음 날 아침, 그는 새 공책을 펼쳤다.</p>`;

interface Props {
  value: ExportStyle;
  onSaved(s: ExportStyle): void;
  onDeleted(id: string): void;
  onClose(): void;
  say(m: string): void;
}

export function StyleEditor({ value, onSaved, onDeleted, onClose, say }: Props) {
  const [s, setS] = useState<ExportStyle>(value.builtin ? { ...value, name: `${value.name} (내 스타일)` } : value);
  const [css, setCss] = useState('');
  useEffect(() => {
    void api.styleCss(s, '.style-preview').then(setCss);
  }, [s]);
  const num = (k: keyof ExportStyle, label: string, min: number, max: number, step: number, unit: string) => (
    <label className="se-row">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={s[k] as number} onChange={(e) => setS({ ...s, [k]: Number(e.target.value) })} />
      <b>
        {s[k] as number}
        {unit}
      </b>
    </label>
  );
  const save = async () => {
    try {
      const saved = await api.saveExportStyle(s);
      onSaved(saved);
      say(`‘${saved.name}’ 스타일을 저장했습니다`);
    } catch (e) {
      say(String(e));
    }
  };
  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="panel style-editor" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="내보내기 스타일 편집">
        <h2>내보내기 스타일</h2>
        <div className="se-body">
          <div className="se-form">
            <label className="se-row">
              <span>이름</span>
              <input value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} />
            </label>
            <label className="se-row">
              <span>글꼴</span>
              <select value={s.font} onChange={(e) => setS({ ...s, font: e.target.value as ExportStyle['font'] })}>
                <option value="serif">명조</option>
                <option value="sans">고딕</option>
                <option value="mono">고정폭 (타자기)</option>
              </select>
            </label>
            {num('size', '글자 크기', 8, 16, 0.5, 'pt')}
            {num('lineHeight', '줄 간격', 1.2, 2.8, 0.05, '배')}
            {num('paraGap', '문단 사이', 0, 2, 0.1, '줄')}
            {num('indent', '첫 줄 들여쓰기', 0, 3, 0.5, '자')}
            {num('margin', '쪽 여백', 10, 40, 1, 'mm')}
            <label className="se-row">
              <span>양쪽 맞춤</span>
              <input type="checkbox" checked={s.justify} onChange={(e) => setS({ ...s, justify: e.target.checked })} />
            </label>
            <label className="se-row">
              <span>제목 가운데</span>
              <input type="checkbox" checked={s.centerHeadings} onChange={(e) => setS({ ...s, centerHeadings: e.target.checked })} />
            </label>
            <label className="se-row">
              <span>용지</span>
              <select value={s.paper ?? 'A4'} onChange={(e) => setS({ ...s, paper: e.target.value })}>
                <option value="A4">A4</option>
                <option value="A5">A5 (작은 책)</option>
                <option value="B5">B5</option>
                <option value="letter">레터</option>
              </select>
            </label>
            <label className="se-row">
              <span>머리글</span>
              <input value={s.header ?? ''} placeholder="{제목} · {저자} (비우면 없음)" onChange={(e) => setS({ ...s, header: e.target.value })} />
            </label>
            <label className="se-row">
              <span>쪽 번호</span>
              <input type="checkbox" checked={!!s.pageNumbers} onChange={(e) => setS({ ...s, pageNumbers: e.target.checked })} />
            </label>
            <label className="se-row">
              <span>양면 인쇄 (안쪽 여백 넓게)</span>
              <input type="checkbox" checked={!!s.mirror} onChange={(e) => setS({ ...s, mirror: e.target.checked })} />
            </label>
            <label className="se-row">
              <span>낱말 끊기 (영문 하이픈)</span>
              <input type="checkbox" checked={!!s.hyphenate} onChange={(e) => setS({ ...s, hyphenate: e.target.checked })} />
            </label>
            {value.builtin && <p className="hint small">기본 스타일은 그대로 두고, 고친 것은 ‘내 스타일’로 따로 저장합니다.</p>}
          </div>
          <div className="se-paper">
            <style>{css}</style>
            <div className="style-preview" dangerouslySetInnerHTML={{ __html: SAMPLE }} />
          </div>
        </div>
        <div className="dialog-btns">
          {!value.builtin && (
            <button
              className="danger-btn"
              onClick={async () => {
                if (!(await confirmAsk(`‘${value.name}’ 스타일을 지울까요?`))) return;
                await api.deleteExportStyle(value.id);
                onDeleted(value.id);
              }}
            >
              지우기
            </button>
          )}
          <span className="grow" />
          <button onClick={onClose}>취소</button>
          <button className="primary" onClick={() => void save()}>
            저장
          </button>
        </div>
      </div>
    </div>
  );
}
