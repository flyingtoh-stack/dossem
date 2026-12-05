// 대시보드의 시트 부속: 노트 · 책갈피 · 첨부파일 · 유입 링크 · 쓰기 기록 그래프 · 만든 날
import { useEffect, useState } from 'react';
import { api, type DayCount, type Extras, type Found } from './api';
import { confirmAsk } from './Dialog';

type SetX = (x: Extras) => void;

export function NotesBox({ path, x, setX }: { path: string; x: Extras; setX: SetX }) {
  return (
    <div className="notes">
      {x.notes.map((n) => (
        <div key={n.id} className="note">
          <textarea
            defaultValue={n.text}
            placeholder="노트"
            rows={Math.min(8, Math.max(2, n.text.split('\n').length))}
            onBlur={(e) => e.target.value !== n.text && void api.updateNote(path, n.id, e.target.value).then(setX)}
          />
          <button
            className="x"
            title="노트 지우기"
            onClick={async () => {
              if (!n.text.trim() || (await confirmAsk('이 노트를 지울까요?'))) setX(await api.deleteNote(path, n.id));
            }}
          >
            ✕
          </button>
        </div>
      ))}
      <button className="link" onClick={() => void api.addNote(path, '').then(setX)}>
        ＋ 노트 붙이기
      </button>
    </div>
  );
}

export function BookmarksBox({ path, x, setX, line, text, onGo }: { path: string; x: Extras; setX: SetX; line(): string; text(): string; onGo(at: number): void }) {
  const t = text();
  return (
    <div>
      <ul className="items">
        {x.bookmarks.map((b) => {
          const at = t.indexOf(b.anchor);
          return (
            <li key={b.id} className={at < 0 ? 'gone' : ''} title={at < 0 ? '그 줄을 찾을 수 없습니다 (고쳐졌거나 지워짐)' : b.anchor}>
              <span className="go" onClick={() => at >= 0 && onGo(at)}>
                🔖 {b.label}
              </span>
              <button className="x" title="책갈피 지우기" onClick={() => void api.deleteBookmark(path, b.id).then(setX)}>
                ✕
              </button>
            </li>
          );
        })}
        {!x.bookmarks.length && <li className="empty small">책갈피 없음</li>}
      </ul>
      <button
        className="link"
        onClick={() => {
          const l = line().trim();
          if (!l) return;
          const label = l.replace(/^[#>\-*+\s]+|\d+\.\s/g, '').slice(0, 40) || l.slice(0, 40);
          void api.addBookmark(path, label, l).then(setX);
        }}
      >
        ＋ 지금 줄에 책갈피
      </button>
    </div>
  );
}

const size = (n: number) => (n < 1024 ? `${n}B` : n < 1048576 ? `${Math.round(n / 1024)}KB` : `${(n / 1048576).toFixed(1)}MB`);

export function AttachBox({ path, x, setX, say }: { path: string; x: Extras; setX: SetX; say(m: string): void }) {
  return (
    <div>
      <ul className="items">
        {x.attachments.map((a) => (
          <li key={a.name}>
            <span className="go" title="기본 앱으로 열기" onClick={() => void api.openPath(a.path).catch((e) => say(String(e)))}>
              {a.image ? (
                <img className="thumb" src={api.fileSrc(a.path)} alt="" />
              ) : (
                '📎'
              )}{' '}
              {a.name} <small>{size(a.size)}</small>
            </span>
            <button
              className="x"
              title="떼기 (휴지통으로)"
              onClick={async () => {
                if (await confirmAsk(`‘${a.name}’을(를) 뗄까요? (휴지통으로 갑니다)`)) setX(await api.detachFile(path, a.name));
              }}
            >
              ✕
            </button>
          </li>
        ))}
        {!x.attachments.length && <li className="empty small">첨부파일 없음 — 참고 자료·그림을 붙여 두세요</li>}
      </ul>
      <button
        className="link"
        onClick={async () => {
          const fs = await api.pickAnyFiles();
          if (fs.length) setX(await api.attachFiles(path, fs));
        }}
      >
        ＋ 파일 붙이기
      </button>
    </div>
  );
}

export function BacklinksBox({ path, onOpen }: { path: string; onOpen(p: string): void }) {
  const [list, setList] = useState<Found[] | null>(null);
  useEffect(() => {
    let live = true;
    setList(null);
    void api
      .backlinks(path)
      .then((l) => live && setList(l))
      .catch(() => live && setList([]));
    return () => {
      live = false;
    };
  }, [path]);
  if (!list) return <p className="empty small">찾는 중…</p>;
  return (
    <ul className="items">
      {list.map((f) => (
        <li key={f.path}>
          <span className="go" title={f.snippet} onClick={() => onOpen(f.path)}>
            ↩ {f.title || '제목 없음'}
          </span>
        </li>
      ))}
      {!list.length && <li className="empty small">이 글을 가리키는 링크가 없습니다</li>}
    </ul>
  );
}

/** 최근 쓰기 기록 막대 그래프 (하루 늘어난 글자 수) */
export function HistoryChart({ days = 30, refresh = 0 }: { days?: number; refresh?: number }) {
  const [data, setData] = useState<DayCount[]>([]);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    void api.writingHistory(days).then(setData);
  }, [days, refresh]);
  if (!data.length) return null;
  const W = 240;
  const H = 72;
  const gap = 2;
  const bw = (W - gap * (data.length - 1)) / data.length;
  const max = Math.max(1, ...data.map((d) => d.count));
  const total = data.reduce((a, d) => a + Math.max(0, d.count), 0);
  const written = data.filter((d) => d.count > 0).length;
  const h = hover != null ? data[hover] : null;
  return (
    <div className="hist">
      <div className="hist-head">
        {h ? (
          <span>
            {h.date.slice(5).replace('-', '월 ')}일 · <b>{h.count.toLocaleString()}</b>자
          </span>
        ) : (
          <span>
            최근 {days}일 · <b>{total.toLocaleString()}</b>자 · {written}일 씀
          </span>
        )}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`최근 ${days}일 쓰기 기록`} onMouseLeave={() => setHover(null)}>
        <line x1={0} x2={W} y1={H - 0.5} y2={H - 0.5} className="hist-base" />
        {data.map((d, i) => {
          const v = Math.max(0, d.count);
          const bh = v ? Math.max(2, (v / max) * (H - 4)) : 0;
          const x = i * (bw + gap);
          return (
            <g key={d.date} onMouseEnter={() => setHover(i)}>
              <rect x={x} y={0} width={bw + gap} height={H} fill="transparent" />
              {bh > 0 && <path className={`hist-bar${hover === i ? ' on' : ''}`} d={bar(x, H - bh, bw, bh)} />}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** 위 모서리만 둥근 막대 (바닥에 붙음) */
function bar(x: number, y: number, w: number, h: number) {
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/** 만든 날 고치기 */
export function CreatedEdit({ value, onSet }: { value: string; onSet(d: string): Promise<void> }) {
  const d = value.slice(0, 10);
  return <input className="date-edit" type="date" value={d} title="만든 날 고치기" onChange={(e) => e.target.value && void onSet(e.target.value)} />;
}
