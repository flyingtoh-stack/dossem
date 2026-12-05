// 글방 v2 화면: 라이브러리 │ 시트 목록 │ 에디터 │ 대시보드 — 첫 화면은 ‘메모’와 ‘프로젝트’ 두 묶음만.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, inTauri, type Goal, type GoalView, type LibraryTree, type SheetRow, type TreeNode, type ProjectView } from './api';
import { Editor, type EditorHandle, type EditorPrefs } from './Editor';
import { Palette, MARKUPS } from './Palette';
import type { Line, Stats } from './markup';

type Panes = 3 | 2 | 1;
type Place = { kind: 'group'; path: string; name: string; deep?: boolean } | { kind: 'trash'; path: string; name: string };

const PREFS_KEY = 'gb.prefs.v1';
interface Prefs extends EditorPrefs {
  fontSize: number;
  lineWidth: number;
  theme: 'system' | 'light' | 'dark';
}
const DEFAULT_PREFS: Prefs = { highlight: 'off', marker: false, fixed: 'off', fontSize: 17, lineWidth: 38, theme: 'system' };

function loadPrefs(): Prefs {
  try {
    return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') };
  } catch {
    return DEFAULT_PREFS;
  }
}

function fmtDate(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const today = new Date();
  return d.toDateString() === today.toDateString() ? d.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });
}

function mmss(sec: number) {
  return sec < 60 ? `${sec}초` : `${Math.round(sec / 60)}분`;
}

export function App() {
  const [tree, setTree] = useState<LibraryTree | null>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const [project, setProject] = useState<ProjectView | null>(null);
  const [rows, setRows] = useState<SheetRow[]>([]);
  const [current, setCurrent] = useState<{ path: string; text: string } | null>(null);
  const [panes, setPanes] = useState<Panes>(3);
  const [dash, setDash] = useState(false);
  const [hideUI, setHideUI] = useState(false);
  const [stats, setStats] = useState<Stats | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [docText, setDocText] = useState('');
  const [cursor, setCursor] = useState(0);
  const [palette, setPalette] = useState<null | 'open' | 'search' | 'markup'>(null);
  const [settings, setSettings] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  const [filter, setFilter] = useState('');
  const [toast, setToast] = useState('');
  const [collapsed, setCollapsed] = useState<{ memo: boolean; projects: boolean }>({ memo: false, projects: false });
  const [picked, setPicked] = useState<string[]>([]);
  const [goalView, setGoalView] = useState<GoalView | null>(null);
  const [sort, setSort] = useState<Record<string, 'manual' | 'modified' | 'created' | 'title'>>(() => {
    try {
      return JSON.parse(localStorage.getItem('gb.sort.v1') ?? '{}');
    } catch {
      return {};
    }
  });
  const editor = useRef<EditorHandle>(null);

  const say = (m: string) => {
    setToast(m);
    window.setTimeout(() => setToast(''), 2600);
  };

  useEffect(() => {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    document.documentElement.dataset.theme = prefs.theme;
    document.documentElement.style.setProperty('--font-size', `${prefs.fontSize}px`);
    document.documentElement.style.setProperty('--line-width', `${prefs.lineWidth}em`);
  }, [prefs]);

  const reloadTree = useCallback(async () => {
    const t = await api.libraryTree();
    setTree(t);
    return t;
  }, []);

  const reloadRows = useCallback(async (p: Place | null = place) => {
    if (!p) return;
    setRows(await api.listSheets(p.path, p.kind === 'group' && !!p.deep));
  }, [place]);

  // 첫 화면: 문서함
  useEffect(() => {
    void reloadTree().then((t) => setPlace({ kind: 'group', path: t.inbox, name: '문서함' }));
  }, [reloadTree]);

  useEffect(() => {
    void reloadRows();
  }, [reloadRows]);

  // Finder에서 연 .md 파일
  useEffect(() => {
    if (!inTauri) return;
    let off: (() => void) | undefined;
    void import('@tauri-apps/api/event').then(({ listen }) =>
      listen<string>('sheet-imported', (e) => {
        void reloadTree().then((t) => {
          setPlace({ kind: 'group', path: t.inbox, name: '문서함' });
          void open(e.payload);
          say('파일을 문서함으로 가져왔습니다');
        });
      }).then((f) => (off = f)),
    );
    return () => off?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const open = async (path: string) => {
    await editor.current?.flush();
    const d = await api.loadSheet(path);
    setCurrent({ path: d.path, text: d.text });
  };

  const save = useCallback(async (path: string, text: string) => {
    try {
      const r = await api.saveSheet(path, text);
      setRows((rs) => rs.map((x) => (x.path === r.path ? r : x)));
    } catch (e) {
      say(`저장하지 못했습니다: ${e}`);
    }
  }, []);

  const newSheet = async () => {
    if (!place || place.kind === 'trash') return say('그룹을 먼저 고르세요');
    await editor.current?.flush();
    const r = await api.newSheet(place.path);
    setRows((rs) => [r, ...rs]);
    setCurrent({ path: r.path, text: '' });
  };

  const newGroup = async () => {
    const name = window.prompt('새 그룹 이름');
    if (!name?.trim() || !tree) return;
    const parent = project ? project.main : tree.notes;
    await api.newGroup(parent, name);
    const t = await reloadTree();
    if (project) setProject(t.projects.find((p) => p.path === project.path) ?? null);
  };

  const newProject = async () => {
    const name = window.prompt('새 프로젝트 이름');
    if (!name?.trim()) return;
    await api.newProject(name);
    await reloadTree();
  };

  const trashCurrent = async () => {
    if (!current) return;
    await editor.current?.flush();
    await api.trashSheet(current.path);
    setCurrent(null);
    await reloadRows();
    say('휴지통으로 옮겼습니다');
  };

  const toggleFlag = async (k: 'material' | 'favorite') => {
    if (!current) return;
    const r = rows.find((x) => x.path === current.path);
    const updated = await api.setFlags(current.path, { [k]: !(r?.[k] ?? false) });
    setRows((rs) => rs.map((x) => (x.path === updated.path ? updated : x)));
  };

  const doExport = async (format: 'md' | 'txt' | 'html', scope: 'sheet' | 'group') => {
    await editor.current?.flush();
    const paths = scope === 'sheet' && current ? [current.path] : rows.map((r) => r.path);
    if (!paths.length) return say('내보낼 시트가 없습니다');
    const title = scope === 'sheet' ? (rows.find((r) => r.path === current?.path)?.title ?? '글') : (place?.name ?? '글');
    const content = await api.exportSheets(paths, format, title);
    const ok = await api.saveFileAs(content, `${title}.${format}`, format);
    if (ok) say('내보냈습니다');
    setExportOpen(false);
  };

  // 단축키 (Ulysses와 같은 키)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      const mod = e.metaKey || e.ctrlKey;
      if (e.key === 'Escape') {
        if (palette || settings || exportOpen) {
          setPalette(null);
          setSettings(false);
          setExportOpen(false);
        } else if (hideUI) setHideUI(false);
        return;
      }
      if (!mod) return;
      const k = e.key.toLowerCase();
      const hit = (f: () => void) => {
        e.preventDefault();
        f();
      };
      if (k === '1') hit(() => (setPanes(3), setHideUI(false)));
      else if (k === '2') hit(() => (setPanes(2), setHideUI(false)));
      else if (k === '3') hit(() => setPanes(1));
      else if (k === '4') hit(() => setDash((d) => !d));
      else if (k === '.') hit(() => setHideUI((h) => !h));
      else if (k === 'n' && !e.shiftKey) hit(() => void newSheet());
      else if (k === 'o') hit(() => setPalette('open'));
      else if (k === 'f' && e.shiftKey) hit(() => setPalette('search'));
      else if (k === '9') hit(() => setPalette('markup'));
      else if (k === 'e' && e.shiftKey) hit(() => setExportOpen(true));
      else if (k === 'b' && current) hit(() => editor.current?.wrap('**'));
      else if (k === 'i' && current) hit(() => editor.current?.wrap('_'));
      else if (k === 'k' && current) hit(() => editor.current?.wrap('[', '](https://)'));
      else if (k === ',') hit(() => setSettings((s) => !s));
      else if (k === 'j' && picked.length > 1) hit(() => void mergePicked());
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  const sortMode = (place && sort[place.path]) || 'manual';
  const visibleRows = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const list = q ? rows.filter((r) => `${r.title} ${r.preview} ${r.keywords.join(' ')}`.toLowerCase().includes(q)) : [...rows];
    if (sortMode === 'modified') list.sort((a, b) => b.modified.localeCompare(a.modified));
    else if (sortMode === 'created') list.sort((a, b) => b.created.localeCompare(a.created));
    else if (sortMode === 'title') list.sort((a, b) => a.title.localeCompare(b.title, 'ko'));
    return list;
  }, [rows, filter, sortMode]);

  const setSortMode = (m: 'manual' | 'modified' | 'created' | 'title') => {
    if (!place) return;
    const next = { ...sort, [place.path]: m };
    setSort(next);
    localStorage.setItem('gb.sort.v1', JSON.stringify(next));
  };

  // 목표 상태 (시트가 바뀌거나 저장될 때)
  useEffect(() => {
    if (!current) return setGoalView(null);
    void api.goalView(current.path).then(setGoalView);
  }, [current, rows]);

  const mergePicked = async () => {
    if (picked.length < 2) return;
    await editor.current?.flush();
    const ordered = visibleRows.filter((r) => picked.includes(r.path)).map((r) => r.path);
    const r = await api.mergeSheets(ordered);
    setPicked([]);
    await reloadRows();
    await open(r.path);
    say(`시트 ${ordered.length}개를 합쳤습니다`);
  };

  const splitHere = async () => {
    if (!current) return;
    await editor.current?.flush();
    const r = await api.splitSheet(current.path, cursor);
    await reloadRows();
    await open(r.path);
    say('커서 자리에서 나눴습니다');
  };

  const outline = useMemo(() => lines.filter((l) => l.k.t === 'heading'), [lines]);
  const currentRow = rows.find((r) => r.path === current?.path);
  const showLib = !hideUI && panes === 3;
  const showList = !hideUI && panes >= 2;
  const showDash = !hideUI && dash;

  const pick = (p: Place) => {
    setPlace(p);
    setFilter('');
  };

  const Tree = ({ nodes, depth }: { nodes: TreeNode[]; depth: number }) => (
    <>
      {nodes.map((n) => (
        <div key={n.path}>
          <button className={`row${place?.path === n.path ? ' sel' : ''}`} style={{ paddingLeft: 12 + depth * 14 }} onClick={() => pick({ kind: 'group', path: n.path, name: n.name })}>
            <span className="ico">▢</span>
            {n.name}
          </button>
          {n.children.length > 0 && <Tree nodes={n.children} depth={depth + 1} />}
        </div>
      ))}
    </>
  );

  return (
    <div className={`app${hideUI ? ' hide-ui' : ''}`} data-panes={panes}>
      <div className="titlebar" data-tauri-drag-region />
      {showLib && tree && (
        <aside className="lib" aria-label="라이브러리">
          {project ? (
            <>
              <button className="back" onClick={() => (setProject(null), pick({ kind: 'group', path: tree.inbox, name: '문서함' }))}>
                ‹ 라이브러리
              </button>
              <div className="section">{project.name}</div>
              <button className={`row${place?.path === project.main ? ' sel' : ''}`} onClick={() => pick({ kind: 'group', path: project.main, name: project.name, deep: true })}>
                <span className="ico">❏</span>본문 전체
              </button>
              <Tree nodes={project.groups} depth={1} />
              <button className={`row${place?.path === project.extras ? ' sel' : ''}`} onClick={() => pick({ kind: 'group', path: project.extras, name: '추가 항목' })}>
                <span className="ico">◇</span>추가 항목
              </button>
            </>
          ) : (
            <>
              <div className="section" onClick={() => setCollapsed((c) => ({ ...c, memo: !c.memo }))}>
                메모 <span className="chev">{collapsed.memo ? '▸' : '▾'}</span>
              </div>
              {!collapsed.memo && (
                <>
                  <button className={`row${place?.path === tree.inbox ? ' sel' : ''}`} onClick={() => pick({ kind: 'group', path: tree.inbox, name: '문서함' })}>
                    <span className="ico">⌂</span>문서함
                  </button>
                  <Tree nodes={tree.groups} depth={0} />
                </>
              )}
              <div className="section" onClick={() => setCollapsed((c) => ({ ...c, projects: !c.projects }))}>
                프로젝트 <span className="chev">{collapsed.projects ? '▸' : '▾'}</span>
              </div>
              {!collapsed.projects &&
                tree.projects
                  .filter((p) => !p.archived)
                  .map((p) => (
                    <button key={p.path} className="row" onClick={() => (setProject(p), pick({ kind: 'group', path: p.main, name: p.name, deep: true }))}>
                      <span className="ico">❏</span>
                      {p.name}
                    </button>
                  ))}
            </>
          )}
          <div className="lib-foot">
            <button title="새 그룹" onClick={() => void newGroup()}>
              ＋ 그룹
            </button>
            {!project && (
              <button title="새 프로젝트" onClick={() => void newProject()}>
                ＋ 프로젝트
              </button>
            )}
            <span className="grow" />
            <button title="휴지통" onClick={() => pick({ kind: 'trash', path: tree.trash, name: '휴지통' })}>
              🗑
            </button>
            <button title="설정 (⌘,)" onClick={() => setSettings(true)}>
              ⚙
            </button>
          </div>
        </aside>
      )}

      {showList && (
        <section className="list" aria-label="시트 목록">
          <header>
            <input className="filter" placeholder={`${place?.name ?? ''} 안에서 찾기`} value={filter} onChange={(e) => setFilter(e.target.value)} />
            <select className="sort" title="정렬" value={sortMode} onChange={(e) => setSortMode(e.target.value as typeof sortMode)}>
              <option value="manual">수동</option>
              <option value="modified">고친 날</option>
              <option value="created">만든 날</option>
              <option value="title">제목</option>
            </select>
            {place?.kind === 'group' && (
              <button className="icon" title="새 시트 (⌘N)" onClick={() => void newSheet()}>
                ✎
              </button>
            )}
          </header>
          <div className="rows">
            {visibleRows.map((r) => (
              <button
                key={r.path}
                className={`sheet${current?.path === r.path ? ' sel' : ''}${picked.includes(r.path) ? ' picked' : ''}${r.material ? ' material' : ''}`}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey) {
                    const base = picked.length ? picked : current ? [current.path] : [];
                    setPicked(base.includes(r.path) ? base.filter((x) => x !== r.path) : [...base, r.path]);
                    return;
                  }
                  setPicked([]);
                  void open(r.path);
                }}
              >
                <b>{r.title || '(제목 없음)'}</b>
                {r.preview && <span className="pv">{r.preview}</span>}
                <span className="meta">
                  {fmtDate(r.modified)}
                  {r.favorite && ' ★'}
                  {r.keywords.map((k) => (
                    <i key={k}>{k}</i>
                  ))}
                </span>
                {place?.kind === 'trash' && (
                  <span
                    className="restore"
                    onClick={(e) => {
                      e.stopPropagation();
                      void api.restoreSheet(r.path).then(() => (void reloadRows(), say('되살렸습니다')));
                    }}
                  >
                    되살리기
                  </span>
                )}
              </button>
            ))}
            {picked.length > 1 && (
              <div className="picked-bar">
                {picked.length}개 고름
                <button onClick={() => void mergePicked()}>합치기 (⌘J)</button>
                <button onClick={() => setPicked([])}>취소</button>
              </div>
            )}
            {!visibleRows.length && <p className="empty">{place?.kind === 'trash' ? '휴지통이 비었습니다' : '시트 없음 — ⌘N 으로 새 시트'}</p>}
          </div>
        </section>
      )}

      <main className="edit">
        {!hideUI && (
          <div className="toolbar">
            <button title="굵게 (⌘B)" onClick={() => editor.current?.wrap('**')}>
              <b>B</b>
            </button>
            <button title="기울임 (⌘I)" onClick={() => editor.current?.wrap('_')}>
              <i>I</i>
            </button>
            <button title="링크 (⌘K)" onClick={() => editor.current?.wrap('[', '](https://)')}>
              🔗
            </button>
            <button title="마크업 목록 (⌘9)" onClick={() => setPalette('markup')}>
              ¶
            </button>
            <span className="grow" />
            <button title="빠르게 열기 (⌘O)" onClick={() => setPalette('open')}>
              ⌕
            </button>
            <button title="내보내기 (⇧⌘E)" onClick={() => setExportOpen(true)}>
              ⇪
            </button>
            <button title="대시보드 (⌘4)" className={dash ? 'on' : ''} onClick={() => setDash((d) => !d)}>
              ▤
            </button>
          </div>
        )}
        {current ? (
          <Editor
            key={current.path}
            path={current.path}
            text={current.text}
            prefs={prefs}
            onSave={save}
            onStats={(s, l, t) => {
              setStats(s);
              setLines(l);
              setDocText(t);
            }}
            onCursor={setCursor}
            handle={editor}
          />
        ) : (
          <div className="blank">시트를 고르거나 ⌘N 으로 새로 쓰세요</div>
        )}
        {current && stats && !hideUI && (
          <div className="counter" title="글자 · 어절 · 원고지">
            {stats.chars.toLocaleString()}자 · {stats.words.toLocaleString()}어절 · 원고지 {stats.manuscriptPages}매
          </div>
        )}
      </main>

      {showDash && current && (
        <aside className="dash" aria-label="대시보드">
          <h3>진행</h3>
          {stats && (
            <dl className="stats">
              <dt>글자</dt>
              <dd>{stats.chars.toLocaleString()}</dd>
              <dt>공백 뺀 글자</dt>
              <dd>{stats.charsNoSpace.toLocaleString()}</dd>
              <dt>어절</dt>
              <dd>{stats.words.toLocaleString()}</dd>
              <dt>문장</dt>
              <dd>{stats.sentences}</dd>
              <dt>문단</dt>
              <dd>{stats.paragraphs}</dd>
              <dt>원고지</dt>
              <dd>{stats.manuscriptPages}매</dd>
              <dt>읽기 시간</dt>
              <dd>{mmss(stats.readingSeconds)}</dd>
            </dl>
          )}
          <GoalBox
            view={goalView}
            onSet={async (g) => {
              await api.setGoal(current.path, g);
              setGoalView(await api.goalView(current.path));
            }}
          />
          <h3>아웃라인</h3>
          <ul className="outline">
            {outline.map((h) => (
              <li key={h.s} className={`lv${h.k.level}${cursor >= h.s ? ' passed' : ''}`} onClick={() => editor.current?.goto(h.cs)}>
                {docText.slice(h.cs, h.e).replace(/[*_:|+`]/g, '') || '제목'}
              </li>
            ))}
            {!outline.length && <li className="empty">제목(#)이 없습니다</li>}
          </ul>
          <h3>시트</h3>
          <div className="flags">
            <label>
              <input type="checkbox" checked={!!currentRow?.favorite} onChange={() => void toggleFlag('favorite')} /> 즐겨찾기
            </label>
            <label>
              <input type="checkbox" checked={!!currentRow?.material} onChange={() => void toggleFlag('material')} /> 추가자료 (통계·내보내기 제외)
            </label>
          </div>
          <KeywordBox row={currentRow} onChange={(r) => setRows((rs) => rs.map((x) => (x.path === r.path ? r : x)))} />
          <button className="link" onClick={() => void splitHere()}>
            커서 자리에서 나누기
          </button>
          <button className="danger" onClick={() => void trashCurrent()}>
            휴지통으로
          </button>
        </aside>
      )}

      {palette === 'open' && (
        <Palette
          placeholder="시트 제목 (초성도 됨: ㅂㄷ → 바다)"
          load={async (q) => (await api.quickOpen(q)).map((f) => ({ key: f.path, title: f.title, sub: f.snippet }))}
          onPick={(it) => (setPalette(null), void open(it.key))}
          onClose={() => setPalette(null)}
        />
      )}
      {palette === 'search' && (
        <Palette
          placeholder="라이브러리 전체에서 찾기"
          load={async (q) => (q.trim() ? (await api.search(q)).map((f) => ({ key: f.path, title: f.title, sub: f.snippet })) : [])}
          onPick={(it) => (setPalette(null), void open(it.key))}
          onClose={() => setPalette(null)}
        />
      )}
      {palette === 'markup' && (
        <Palette
          placeholder="마크업 (글자를 쳐서 고르기)"
          load={async (q) => MARKUPS.filter((m) => m.title.includes(q.trim())).map((m) => ({ key: m.key, title: m.title, sub: `${m.before}${m.after ?? (m.line ? '' : m.before)}` }))}
          onPick={(it) => {
            setPalette(null);
            const m = MARKUPS.find((x) => x.key === it.key)!;
            if (m.line) editor.current?.insert(m.before);
            else editor.current?.wrap(m.before, m.after ?? m.before);
          }}
          onClose={() => setPalette(null)}
        />
      )}

      {settings && (
        <div className="overlay" onMouseDown={() => setSettings(false)}>
          <div className="panel" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="설정">
            <h2>설정</h2>
            <label>
              글자 크기 <input type="range" min={13} max={26} value={prefs.fontSize} onChange={(e) => setPrefs({ ...prefs, fontSize: +e.target.value })} /> {prefs.fontSize}px
            </label>
            <label>
              행 폭 <input type="range" min={24} max={60} value={prefs.lineWidth} onChange={(e) => setPrefs({ ...prefs, lineWidth: +e.target.value })} /> {prefs.lineWidth}em
            </label>
            <label>
              테마
              <select value={prefs.theme} onChange={(e) => setPrefs({ ...prefs, theme: e.target.value as Prefs['theme'] })}>
                <option value="system">시스템 따라</option>
                <option value="light">밝게</option>
                <option value="dark">어둡게</option>
              </select>
            </label>
            <h3>집중</h3>
            <label>
              강조
              <select value={prefs.highlight} onChange={(e) => setPrefs({ ...prefs, highlight: e.target.value as Prefs['highlight'] })}>
                <option value="off">끔</option>
                <option value="line">줄만 또렷하게</option>
                <option value="sentence">문장만 또렷하게</option>
                <option value="paragraph">문단만 또렷하게</option>
              </select>
            </label>
            <label>
              고정 스크롤
              <select value={prefs.fixed} onChange={(e) => setPrefs({ ...prefs, fixed: e.target.value as Prefs['fixed'] })}>
                <option value="off">끔</option>
                <option value="top">위</option>
                <option value="middle">가운데</option>
                <option value="bottom">아래</option>
                <option value="variable">자유 (쓸 때만 고정)</option>
              </select>
            </label>
            <label>
              <input type="checkbox" checked={prefs.marker} onChange={(e) => setPrefs({ ...prefs, marker: e.target.checked })} /> 현재 줄 표시
            </label>
            <p className="hint">⌘1 3칸 · ⌘2 2칸 · ⌘3 에디터만 · ⌘4 대시보드 · ⌘. 화면 숨기기 · ⌘O 빠르게 열기 · ⇧⌘F 검색 · ⌘9 마크업 · ⇧⌘E 내보내기</p>
          </div>
        </div>
      )}

      {exportOpen && (
        <div className="overlay" onMouseDown={() => setExportOpen(false)}>
          <div className="panel" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="내보내기">
            <h2>내보내기</h2>
            <p className="hint">코멘트·지울 표시·추가자료는 빠집니다.</p>
            {(['sheet', 'group'] as const).map((scope) => (
              <div key={scope} className="export-row">
                <b>{scope === 'sheet' ? '이 시트' : `‘${place?.name ?? ''}’ 전체`}</b>
                <button disabled={scope === 'sheet' && !current} onClick={() => void doExport('html', scope)}>
                  HTML
                </button>
                <button disabled={scope === 'sheet' && !current} onClick={() => void doExport('md', scope)}>
                  Markdown
                </button>
                <button disabled={scope === 'sheet' && !current} onClick={() => void doExport('txt', scope)}>
                  텍스트
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}


function KeywordBox({ row, onChange }: { row?: SheetRow; onChange(r: SheetRow): void }) {
  const [v, setV] = useState('');
  if (!row) return null;
  const set = async (keywords: string[]) => onChange(await api.setFlags(row.path, { keywords }));
  return (
    <div className="keywords">
      {row.keywords.map((k) => (
        <span key={k} className="kw">
          {k}
          <button aria-label={`${k} 빼기`} onClick={() => void set(row.keywords.filter((x) => x !== k))}>
            ×
          </button>
        </span>
      ))}
      <input
        placeholder="키워드 붙이기"
        value={v}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing && v.trim()) {
            void set([...row.keywords, v.trim()]);
            setV('');
          }
        }}
      />
    </div>
  );
}

const METRICS: [Goal['metric'], string][] = [
  ['chars', '글자'],
  ['charsNoSpace', '공백 뺀 글자'],
  ['words', '어절'],
  ['sentences', '문장'],
  ['paragraphs', '문단'],
  ['manuscriptPages', '원고지(매)'],
  ['readingMinutes', '읽기 시간(분)'],
];
const DAYS = ['월', '화', '수', '목', '금', '토', '일'];

function GoalBox({ view, onSet }: { view: GoalView | null; onSet(g: Goal | null): Promise<void> }) {
  const [edit, setEdit] = useState(false);
  const [g, setG] = useState<Goal>({ type: 'atLeast', metric: 'chars', target: 3000, days: [] });
  useEffect(() => {
    if (view) setG(view.goal);
  }, [view]);
  if (!edit && !view)
    return (
      <>
        <h3>목표</h3>
        <button className="link" onClick={() => setEdit(true)}>
          ◎ 목표 정하기
        </button>
      </>
    );
  if (!edit && view) {
    const pct = Math.min(100, Math.round(view.ratio * 100));
    const label = METRICS.find((m) => m[0] === view.goal.metric)?.[1] ?? '';
    return (
      <>
        <h3>목표</h3>
        <div className={`goal ${view.state}`} onClick={() => setEdit(true)} title="눌러서 고치기">
          <div className="bar">
            <i style={{ width: `${pct}%` }} />
          </div>
          <span>
            {view.current.toLocaleString()} / {view.target.toLocaleString()} {label} ({pct}%)
            {view.state === 'over' && ' — 넘었습니다'}
          </span>
          {view.goal.deadline && <span className="sub">마감 {view.goal.deadline}{view.dailyLeft != null ? ` · 오늘 ${view.dailyLeft.toLocaleString()} 더` : ''}</span>}
        </div>
      </>
    );
  }
  return (
    <>
      <h3>목표</h3>
      <div className="goal-edit">
        <select value={g.type} onChange={(e) => setG({ ...g, type: e.target.value as Goal['type'] })}>
          <option value="atLeast">최소</option>
          <option value="about">약</option>
          <option value="atMost">최대</option>
        </select>
        <input type="number" min={1} value={g.target} onChange={(e) => setG({ ...g, target: Math.max(1, +e.target.value) })} />
        <select value={g.metric} onChange={(e) => setG({ ...g, metric: e.target.value as Goal['metric'] })}>
          {METRICS.map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
        <label>
          마감 <input type="date" value={g.deadline ?? ''} onChange={(e) => setG({ ...g, deadline: e.target.value || undefined })} />
        </label>
        <div className="days">
          {DAYS.map((d, i) => (
            <label key={d}>
              <input
                type="checkbox"
                checked={(g.days ?? []).includes(i + 1)}
                onChange={(e) => setG({ ...g, days: e.target.checked ? [...(g.days ?? []), i + 1].sort() : (g.days ?? []).filter((x) => x !== i + 1) })}
              />
              {d}
            </label>
          ))}
        </div>
        <div className="row-btns">
          <button onClick={() => void onSet(g).then(() => setEdit(false))}>저장</button>
          {view && <button onClick={() => void onSet(null).then(() => setEdit(false))}>목표 지우기</button>}
          <button onClick={() => setEdit(false)}>취소</button>
        </div>
      </div>
    </>
  );
}
