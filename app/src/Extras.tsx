// 대시보드의 시트 부속: 노트 · 책갈피 · 첨부파일 · 유입 링크 · 쓰기 기록 그래프 · 만든 날
import { useEffect, useState, type ReactNode } from 'react';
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

/** 프로젝트 목표 팝업 (Ulysses처럼 [목표] [역사] 두 탭) */
export function GoalPop({ tab: tab0, current, unit, goalText, ratio, onEdit, onShare, onClose, editor }: { tab: 'goal' | 'history'; current: number; unit: string; goalText: string | null; ratio: number | null; onEdit(): void; onShare(): void; onClose(): void; editor?: ReactNode }) {
  const [tab, setTab] = useState(tab0);
  const [data, setData] = useState<DayCount[]>([]);
  useEffect(() => setTab(tab0), [tab0]);
  useEffect(() => {
    void api.writingHistory(30).then(setData).catch(() => setData([]));
  }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  const r = Math.max(0, Math.min(1, ratio ?? 0));
  const a = r * 2 * Math.PI;
  // 원 둘레 위 진행 점
  const R = 86;
  const dx = 100 + R * Math.sin(a);
  const dy = 100 - R * Math.cos(a);
  const counts = data.map((d) => Math.max(0, d.count));
  const today = counts[counts.length - 1] ?? 0;
  const wrote = counts.filter((c) => c > 0);
  const avg = wrote.length ? Math.round(wrote.reduce((x, y) => x + y, 0) / wrote.length) : 0;
  const best = wrote.length ? Math.max(...wrote) : 0;
  // 이번 주 (월요일부터)
  const dow = (new Date().getDay() + 6) % 7;
  const week = counts.slice(-(dow + 1)).reduce((x, y) => x + y, 0);
  const last14 = counts.slice(-14);
  const max = Math.max(1, ...last14);
  const num = (n: number) => (n ? `${n.toLocaleString()} ${unit}` : '–');
  return (
    <div className="ctx-back" onMouseDown={onClose}>
      <div className="goal-pop" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="목표">
        <div className="gp-tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'goal'} className={tab === 'goal' ? 'on' : ''} onClick={() => setTab('goal')}>
            목표
          </button>
          <button role="tab" aria-selected={tab === 'history'} className={tab === 'history' ? 'on' : ''} onClick={() => setTab('history')}>
            역사
          </button>
        </div>
        {tab === 'goal' ? (
          editor ? (
            <div className="gp-editor">{editor}</div>
          ) : (
            <>
              <svg className="gp-ring" viewBox="0 0 200 200" width="190" height="190" aria-label={ratio == null ? '목표 없음' : `${Math.round(r * 100)}%`}>
                <circle cx="100" cy="100" r="96" className="gp-disc" />
                {ratio != null && r > 0 && r < 1 && <path d={`M100 100 L100 ${100 - 96} A96 96 0 ${r > 0.5 ? 1 : 0} 1 ${100 + 96 * Math.sin(a)} ${100 - 96 * Math.cos(a)} Z`} className="gp-fill" />}
                {ratio != null && r >= 1 && <circle cx="100" cy="100" r="96" className="gp-fill" />}
                {ratio != null && <circle cx={dx} cy={dy} r="9" className="gp-dot" />}
                <text x="100" y="72" textAnchor="middle" className="gp-small">
                  현재
                </text>
                <text x="100" y="118" textAnchor="middle" className="gp-big">
                  {current.toLocaleString()}
                </text>
                <text x="100" y="146" textAnchor="middle" className="gp-small">
                  {unit}
                </text>
              </svg>
              {goalText ? (
                <p className="gp-goal">
                  {goalText}
                  <button className="link" onClick={onEdit}>
                    목표 바꾸기
                  </button>
                </p>
              ) : (
                <button className="link gp-set" onClick={onEdit}>
                  ◎ 목표 정하기
                </button>
              )}
              <button className="link gp-share" onClick={onShare}>
                진행 상황 공유…
              </button>
            </>
          )
        ) : (
          <>
            <svg className="gp-bars" viewBox="0 0 280 90" width="100%" height="90" aria-label="최근 14일 쓰기 기록">
              {[0.25, 0.5, 0.75].map((f) => (
                <line key={f} x1="0" x2="280" y1={90 * f} y2={90 * f} className="gp-grid" />
              ))}
              {last14.map((c, i) => {
                const w = 280 / 14 - 4;
                const h = c ? Math.max(3, (c / max) * 86) : 0;
                return h ? <rect key={i} x={i * (280 / 14) + 2} y={90 - h} width={w} height={h} rx="2" className={i === last14.length - 1 ? 'gp-bar today' : 'gp-bar'} /> : null;
              })}
            </svg>
            <dl className="gp-hist">
              <dt className="today">오늘</dt>
              <dd className="today">{num(today)}</dd>
              <dt>일 평균</dt>
              <dd>{num(avg)}</dd>
              <dt>일간 베스트</dt>
              <dd>{num(best)}</dd>
              <dt>이번 주</dt>
              <dd>
                {num(week)}
                <button className="gp-share-ico" title="진행 상황 공유" onClick={onShare}>
                  <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M10 2.5v10M6.5 6 10 2.5 13.5 6M5 9.5H4v8h12v-8h-1" />
                  </svg>
                </button>
              </dd>
            </dl>
          </>
        )}
      </div>
    </div>
  );
}
