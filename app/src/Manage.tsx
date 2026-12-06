// 키워드 관리자 · 도움말 · 테마 고르기·만들기 · 도구 막대 편집
import { useEffect, useState } from 'react';
import { api, inTauri } from './api';
import { ask, confirmAsk } from './Dialog';

// ---------- 키워드 관리자 ----------
export function KeywordManager({ onClose, onChanged, say }: { onClose(): void; onChanged(): void; say(m: string): void }) {
  const [list, setList] = useState<{ name: string; count: number }[] | null>(null);
  const [q, setQ] = useState('');
  const load = () =>
    void api
      .allKeywords()
      .then(setList)
      .catch((e) => say(String(e)));
  useEffect(load, []);

  const rename = async (name: string) => {
    const to = await ask(`‘${name}’ 키워드의 새 이름 (이미 있는 이름이면 합칩니다)`, name);
    if (!to || to.trim() === name) return;
    const n = await api.renameKeyword(name, to);
    say(`${n}개 시트의 키워드를 바꿨습니다`);
    load();
    onChanged();
  };
  const remove = async (name: string, count: number) => {
    if (!(await confirmAsk(`‘${name}’ 키워드를 ${count}개 시트에서 모두 뺄까요?`))) return;
    const n = await api.deleteKeyword(name);
    say(`${n}개 시트에서 뺐습니다`);
    load();
    onChanged();
  };
  const shown = (list ?? []).filter((k) => k.name.toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="panel kw-manager" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="키워드 관리">
        <h2>키워드</h2>
        <input className="kw-find" placeholder="키워드 찾기" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        {list && !list.length && <p className="hint">아직 키워드가 없습니다. 대시보드 › 개요 › 키워드 ⊕ 로 붙입니다.</p>}
        <ul className="kw-list">
          {shown.map((k) => (
            <li key={k.name}>
              <span className="kw-chip">{k.name}</span>
              <span className="kw-n">{k.count}개 시트</span>
              <span className="grow" />
              <button onClick={() => void rename(k.name)}>이름 바꾸기</button>
              <button className="danger" onClick={() => void remove(k.name, k.count)}>
                지우기
              </button>
            </li>
          ))}
        </ul>
        <div className="row-btns">
          <button onClick={onClose}>닫기</button>
        </div>
      </div>
    </div>
  );
}

// ---------- 도움말 ----------
const KEYS: [string, string][] = [
  ['⌘N', '새 시트'],
  ['⌘O', '빠르게 열기'],
  ['⇧⌘O', '마크다운 파일 열기'],
  ['⌘F', '시트 안에서 찾기·바꾸기'],
  ['⇧⌘F', '라이브러리 전체에서 찾기'],
  ['⌘B · ⌘I · ⌘K', '굵게 · 기울임 · 링크'],
  ['⌘9', '마크업 목록'],
  ['⌘1 · ⌘2 · ⌘3', '세 칸 · 두 칸 · 에디터만'],
  ['⌘4', '대시보드'],
  ['⌘.', '집중 (화면 정리)'],
  ['⌘+ · ⌘− · ⌘0', '글자 크게 · 작게 · 원래대로'],
  ['⌘[ · ⌘]', '뒤로 · 앞으로'],
  ['⇧⌘E', '내보내기'],
  ['⌘J', '고른 시트 합치기'],
  ['⌘,', '설정'],
  ['⌫', '고른 시트를 휴지통으로 (⌘Z 되돌리기)'],
  ['⌘-클릭', '시트·그룹 여러 개 고르기 (붙여 보기·합쳐 보기)'],
  ['⌥-클릭', '시트를 옆에 열기 (나눈 편집 화면)'],
];
const TIPS: [string, string][] = [
  ['시트와 그룹', '모든 글은 라이브러리에 시트로 저장됩니다. 그룹은 끌어서 순서를 바꾸거나 다른 그룹 안으로 넣을 수 있습니다.'],
  ['마크업', '# 제목, **굵게**, _기울임_, ::하이라이트::, ||지운 글||, ++코멘트++, `코드`, [링크](주소), ^[각주], $수식$. 설정 › 마크업에서 다른 표시를 고를 수 있습니다.'],
  ['붙여 보기', '시트 목록에서 ⌘-클릭으로 여러 시트를 고르면 한 화면에 이어서 보이고 고칠 수 있습니다.'],
  ['목표', '대시보드 › 진행 › 목표 단추로 글자 수·마감을 정합니다. 프로젝트 머리의 동그라미가 진행을 보여 줍니다.'],
  ['쓰기 도구·교정', '✦ 단추로 다듬기·요약·이어 쓰기, 대시보드 › 교정 탭으로 맞춤법 검사. 설정 › 쓰기 도구에서 Claude 연결 열쇠를 넣습니다.'],
  ['내보내기', 'PDF·워드·ePub·HTML·마크다운·텍스트. 스타일을 고르고 내 스타일을 만들 수 있습니다.'],
  ['백업', '1시간마다 자동 백업, 업데이트 전에도 백업합니다. 설정 › 백업에서 백업 폴더를 열고 되살릴 수 있습니다.'],
];

export function HelpDialog({ onClose, keysOnly }: { onClose(): void; keysOnly?: boolean }) {
  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="panel help" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="도움말">
        <h2>{keysOnly ? '단축키' : '글방 도움말'}</h2>
        {!keysOnly &&
          TIPS.map(([t, d]) => (
            <div key={t} className="help-tip">
              <b>{t}</b>
              <p>{d}</p>
            </div>
          ))}
        {!keysOnly && <h3>단축키</h3>}
        <table className="help-keys">
          <tbody>
            {KEYS.map(([k, d]) => (
              <tr key={k}>
                <td>
                  <kbd>{k}</kbd>
                </td>
                <td>{d}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="row-btns">
          <button onClick={onClose}>닫기</button>
        </div>
      </div>
    </div>
  );
}

// ---------- 테마 ----------
export interface ThemeColors {
  bg: string;
  lib: string;
  text: string;
  accent: string;
  mark: string;
  syntax: string;
  dark: boolean;
}
export const THEMES: Record<string, { name: string; c: ThemeColors }> = {
  paper: { name: '종이', c: { bg: '#fdfcf8', lib: '#f1eee6', text: '#2b2a27', accent: '#9a5b2e', mark: '#ffe9a8', syntax: '#c2bcb0', dark: false } },
  sepia: { name: '세피아', c: { bg: '#f4ecd8', lib: '#e9dfc6', text: '#4a3b2a', accent: '#8b5a2b', mark: '#f0d78c', syntax: '#b5a588', dark: false } },
  forest: { name: '숲', c: { bg: '#f6f8f4', lib: '#e6ece3', text: '#243127', accent: '#3d7a4f', mark: '#e8f0a0', syntax: '#a9b8ac', dark: false } },
  contrast: { name: '또렷하게', c: { bg: '#ffffff', lib: '#efefef', text: '#000000', accent: '#0047ab', mark: '#ffeb3b', syntax: '#6b6b6b', dark: false } },
  night: { name: '밤바다', c: { bg: '#15202b', lib: '#10181f', text: '#dfe6ec', accent: '#5fa8d3', mark: '#4a4a1e', syntax: '#4e6070', dark: true } },
  ink: { name: '먹', c: { bg: '#141414', lib: '#0c0c0c', text: '#e8e6e3', accent: '#d4a35a', mark: '#5c4a1a', syntax: '#55524d', dark: true } },
};
const VARS = ['--bg', '--lib', '--list', '--line', '--text', '--muted', '--accent', '--accent-soft', '--sel', '--mark', '--syntax', '--comment'];

/** 테마 색을 화면에 (null이면 기본 테마로 되돌림). 어두운지 돌려준다 */
export function applyTheme(c: ThemeColors | null): boolean | null {
  const r = document.documentElement.style;
  for (const v of VARS) r.removeProperty(v);
  if (!c) return null;
  const mix = (a: string, p: number, b: string) => `color-mix(in srgb, ${a} ${p}%, ${b})`;
  const set: Record<string, string> = {
    '--bg': c.bg,
    '--lib': c.lib,
    '--list': mix(c.lib, 50, c.bg),
    '--line': mix(c.text, 14, c.bg),
    '--text': c.text,
    '--muted': mix(c.text, 55, c.bg),
    '--accent': c.accent,
    '--accent-soft': mix(c.accent, 18, c.bg),
    '--sel': c.accent,
    '--mark': c.mark,
    '--syntax': c.syntax,
    '--comment': mix(c.accent, 60, c.text),
  };
  for (const [k, v] of Object.entries(set)) r.setProperty(k, v);
  return c.dark;
}

const FIELDS: [keyof Omit<ThemeColors, 'dark'>, string][] = [
  ['bg', '바탕'],
  ['text', '글자'],
  ['accent', '강조색'],
  ['lib', '사이드바'],
  ['mark', '하이라이트'],
  ['syntax', '마크업 기호'],
];

export function ThemeSettings({ name, custom, onChange }: { name: string; custom: ThemeColors | null; onChange(name: string, custom: ThemeColors | null): void }) {
  const base = custom ?? THEMES.paper.c;
  return (
    <>
      <div className="theme-row">
        {[['default', '기본'], ...Object.entries(THEMES).map(([k, t]) => [k, t.name]), ['custom', '내 테마']].map(([k, label]) => {
          const c = k === 'custom' ? base : THEMES[k]?.c;
          return (
            <button key={k} className={`theme-sw${name === k ? ' on' : ''}`} onClick={() => onChange(k, k === 'custom' ? base : custom)} title={label}>
              <span className="sw" style={c ? { background: c.bg, color: c.text, borderColor: c.accent } : undefined}>
                가
              </span>
              {label}
            </button>
          );
        })}
      </div>
      {name === 'custom' && (
        <div className="theme-edit">
          {FIELDS.map(([k, label]) => (
            <label key={k}>
              <input type="color" value={base[k]} onChange={(e) => onChange('custom', { ...base, [k]: e.target.value })} />
              {label}
            </label>
          ))}
          <label>
            <input type="checkbox" checked={base.dark} onChange={(e) => onChange('custom', { ...base, dark: e.target.checked })} /> 어두운 테마
          </label>
          <div className="row-btns">
            {Object.entries(THEMES).map(([k, t]) => (
              <button key={k} onClick={() => onChange('custom', { ...t.c })}>
                {t.name}에서 시작
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

// ---------- 도구 막대 편집 ----------
export const TOOLS: [string, string][] = [
  ['nav', '뒤로·앞으로'],
  ['quick', '빠르게 열기'],
  ['ai', '쓰기 도구 ✦'],
  ['revision', '수정 모드'],
  ['typewriter', '타자기 모드'],
  ['font', '글꼴 (가)'],
  ['bold', '굵게'],
  ['italic', '기울임'],
  ['link', '링크'],
  ['markup', '마크업 목록 ¶'],
  ['export', '내보내기'],
  ['publish', '발행'],
  ['dash', '대시보드'],
];
export function ToolbarSettings({ hidden, onChange }: { hidden: string[]; onChange(h: string[]): void }) {
  return (
    <div className="tool-grid">
      {TOOLS.map(([id, label]) => (
        <label key={id}>
          <input type="checkbox" checked={!hidden.includes(id)} onChange={(e) => onChange(e.target.checked ? hidden.filter((x) => x !== id) : [...hidden, id])} /> {label}
        </label>
      ))}
    </div>
  );
}

export const isMacApp = inTauri && navigator.platform.toLowerCase().includes('mac');

// ---------- 백업 되살리기 ----------
const when = (ts: number) => new Date(ts * 1000).toLocaleString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit' });
const mb = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);

export function BackupDialog({ onClose, onTaken, say }: { onClose(): void; onTaken(): void; say(m: string): void }) {
  const [list, setList] = useState<{ ts: number; size: number }[] | null>(null);
  const [ts, setTs] = useState<number | null>(null);
  const [sheets, setSheets] = useState<{ path: string; title: string; preview: string; modified: string; place: string }[] | null>(null);
  const [pick, setPick] = useState<string[]>([]);
  const [q, setQ] = useState('');
  useEffect(() => {
    void api
      .backupList()
      .then(setList)
      .catch((e) => say(String(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const open = (t: number) => {
    setTs(t);
    setSheets(null);
    setPick([]);
    void api
      .backupSheets(t)
      .then(setSheets)
      .catch((e) => say(String(e)));
  };
  const shown = (sheets ?? []).filter((x) => `${x.title} ${x.preview} ${x.place}`.toLowerCase().includes(q.trim().toLowerCase()));
  const take = async () => {
    const n = await api.backupTake(pick);
    say(`${n}개 시트를 문서함에 사본으로 되살렸습니다`);
    setPick([]);
    onTaken();
  };
  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="panel backup-dlg" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="백업 되살리기">
        <h2>백업 되살리기</h2>
        <p className="hint small">지금 글은 그대로 두고, 고른 시트를 문서함에 사본으로 되살립니다.</p>
        <div className="bk-cols">
          <ul className="bk-list">
            {list && !list.length && <li className="hint">백업이 아직 없습니다 (1시간마다 자동으로 만듭니다)</li>}
            {list?.map((b) => (
              <li key={b.ts} className={ts === b.ts ? 'on' : ''} onClick={() => open(b.ts)}>
                <b>{when(b.ts)}</b>
                <span>{mb(b.size)}</span>
              </li>
            ))}
          </ul>
          <div className="bk-sheets">
            {ts === null ? (
              <p className="hint">왼쪽에서 백업을 고르세요.</p>
            ) : !sheets ? (
              <p className="hint">백업을 여는 중…</p>
            ) : (
              <>
                <input className="kw-find" placeholder="시트 찾기" value={q} onChange={(e) => setQ(e.target.value)} />
                <ul>
                  {shown.map((x) => (
                    <li key={x.path}>
                      <label>
                        <input type="checkbox" checked={pick.includes(x.path)} onChange={(e) => setPick((p) => (e.target.checked ? [...p, x.path] : p.filter((y) => y !== x.path)))} />
                        <span>
                          <b>{x.title || '(빈 시트)'}</b>
                          <i>{x.place}</i>
                          <small>{x.preview}</small>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>
        <div className="row-btns">
          {ts !== null && (
            <button onClick={() => void api.backupFolder(ts).then((p) => api.openPath(p)).catch((e) => say(String(e)))}>이 백업 폴더 열기</button>
          )}
          <span className="grow" />
          <button onClick={onClose}>닫기</button>
          <button className="primary" disabled={!pick.length} onClick={() => void take()}>
            {pick.length ? `${pick.length}개 문서함으로 되살리기` : '되살리기'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------- 글꼴 창 (도구 막대 ‘가’) ----------
export function FontPop({ x, font, size, lineHeight, paraSpace, lineWidth, headingSize, headingFont, fonts, fontCss, onChange, onClose }: { x: number; font: string; size: number; lineHeight: number; paraSpace: number; lineWidth: number; headingSize: string; headingFont: string; fonts: { label: string; family: string }[] | null; fontCss(f: string): string; onChange(p: { font?: string; fontSize?: number; lineHeight?: number; paraSpace?: number; lineWidth?: number; headingSize?: string; headingFont?: string }): void; onClose(): void }) {
  const [q, setQ] = useState('');
  // 본문·제목 중 무엇을 고칠지 (같은 글꼴 목록을 함께 씀 — 설정이 두 벌로 복잡해지지 않게)
  const [part, setPart] = useState<'body' | 'heading'>('body');
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  const base: [string, string][] = [
    ['serif', '명조 (바탕)'],
    ['sans', '고딕'],
    ['mono', '고정폭'],
    ['ggbatang', '경기천년바탕'],
    ['ggtitle', '경기천년제목'],
  ];
  const sys = (fonts ?? []).filter((f) => f.label.toLowerCase().includes(q.trim().toLowerCase()));
  const cur = part === 'body' ? font : headingFont;
  const pick = (k: string) => onChange(part === 'body' ? { font: k } : { headingFont: k });
  const step = (label: string, value: string, minus: () => void, plus: () => void) => (
    <div className="fp-step">
      <span>{label}</span>
      <button onClick={minus} aria-label={`${label} 줄이기`}>
        −
      </button>
      <b>{value}</b>
      <button onClick={plus} aria-label={`${label} 늘리기`}>
        +
      </button>
    </div>
  );
  const row = (k: string, label: string) => (
    <button key={k} className={cur === k ? 'on' : ''} style={{ fontFamily: k ? fontCss(k) : undefined }} onClick={() => pick(k)}>
      {cur === k ? '✓ ' : ''}
      {label}
      <span>가나다 Abc</span>
    </button>
  );
  return (
    <div className="ctx-back" onMouseDown={onClose}>
      <div className="font-pop" style={{ left: Math.max(8, Math.min(x - 150, window.innerWidth - 330)) }} onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="글꼴">
        <div className="fp-head">
          <div className="fp-tabs" role="tablist">
            <button role="tab" aria-selected={part === 'body'} className={part === 'body' ? 'on' : ''} onClick={() => setPart('body')}>
              본문
            </button>
            <button role="tab" aria-selected={part === 'heading'} className={part === 'heading' ? 'on' : ''} onClick={() => setPart('heading')}>
              제목 (#)
            </button>
          </div>
          <span className="grow" />
          <button onClick={onClose} aria-label="닫기">
            ✕
          </button>
        </div>
        <div className="fp-list">
          {part === 'heading' && row('', '본문과 같게')}
          {base.map(([k, label]) => row(k, label))}
          <input className="fp-find" placeholder={fonts ? `설치된 글꼴 ${fonts.length}개에서 찾기` : '설치된 글꼴 읽는 중…'} value={q} onChange={(e) => setQ(e.target.value)} />
          {sys.slice(0, 200).map((f) => row(`sys:${f.family}`, f.label))}
        </div>
        {part === 'body' ? (
          <div className="fp-steps">
            {step('크기', `${size}`, () => onChange({ fontSize: Math.max(10, size - 1) }), () => onChange({ fontSize: Math.min(30, size + 1) }))}
            {step('줄 간격', lineHeight.toFixed(2), () => onChange({ lineHeight: Math.max(1.1, +(lineHeight - 0.05).toFixed(2)) }), () => onChange({ lineHeight: Math.min(3, +(lineHeight + 0.05).toFixed(2)) }))}
            {step('문단 간격', `${paraSpace.toFixed(1)}`, () => onChange({ paraSpace: Math.max(0, +(paraSpace - 0.1).toFixed(1)) }), () => onChange({ paraSpace: Math.min(2, +(paraSpace + 0.1).toFixed(1)) }))}
            {step('행 폭', `${lineWidth}em`, () => onChange({ lineWidth: Math.max(24, lineWidth - 2) }), () => onChange({ lineWidth: Math.min(60, lineWidth + 2) }))}
          </div>
        ) : (
          <div className="fp-heading">
            <span>크기</span>
            <div className="fp-sizes">
              {['S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL'].map((k) => (
                <button key={k} className={headingSize === k ? 'on' : ''} onClick={() => onChange({ headingSize: k })} title={`# 제목 크기 ${k} (## ### 은 차례로 작게)`}>
                  {k}
                </button>
              ))}
            </div>
          </div>
        )}
        <p className="hint small">{part === 'body' ? '본문 글꼴·크기·줄 간격입니다 (제목은 그대로, ⌘+ ⌘− 로도 크기 조절).' : '# 제목 글꼴·크기입니다. ## ### 은 차례로 작아집니다.'} 내보내기는 내보내기 › 스타일에서 정합니다.</p>
      </div>
    </div>
  );
}

// ---------- ¶ 문단 메뉴 (Ulysses처럼 간단히: 제목 1~6 · 목록 · 인용, 아래 ‘추가 기능 ▸’) ----------
export function ParaMenu({ x, y, current, extras, onPick, onClose }: { x: number; y: number; current: string; extras: { key: string; title: string }[]; onPick(key: string): void; onClose(): void }) {
  const [more, setMore] = useState(false);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  const left = Math.max(8, Math.min(x - 20, window.innerWidth - 470));
  const item = (key: string, label: string) => (
    <button key={key} className={current === key ? 'on' : ''} onMouseEnter={() => setMore(false)} onClick={() => onPick(key)}>
      <span className="pm-mark">{current === key ? '—' : ''}</span>
      {label}
    </button>
  );
  return (
    <div className="ctx-back" onMouseDown={onClose}>
      <div className="para-menu" style={{ left, top: y }} onMouseDown={(e) => (e.preventDefault(), e.stopPropagation())} role="menu" aria-label="문단 서식">
        {[1, 2, 3, 4, 5, 6].map((n) => item(`h${n}`, `제목 ${n}`))}
        <div className="ctx-sep" />
        {item('ul', '순서없는 목록')}
        {item('ol', '순서있는 목록')}
        {item('quote', '블록 인용')}
        <div className="ctx-sep" />
        <button className={`pm-more${more ? ' on' : ''}`} onMouseEnter={() => setMore(true)} onClick={() => setMore((m) => !m)}>
          <span className="pm-mark" />
          추가 기능
          <span className="grow" />▸
        </button>
        {more && (
          <div className="para-sub" role="menu" aria-label="추가 기능">
            {extras.map((it) => (
              <button key={it.key} onClick={() => onPick(it.key)}>
                {it.title}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
