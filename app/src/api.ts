// 앱 두뇌(Rust) 부르기. Tauri 안이면 진짜 명령, 브라우저 미리보기면 메모리 흉내(시험·화면 확인용).
import { convertFileSrc, invoke } from '@tauri-apps/api/core';

export interface TreeNode {
  path: string;
  name: string;
  icon: string | null;
  children: TreeNode[];
}
export interface ProjectView {
  path: string;
  name: string;
  archived: boolean;
  main: string;
  extras: string;
  groups: TreeNode[];
}
export interface LibraryTree {
  root: string;
  inbox: string;
  notes: string;
  trash: string;
  groups: TreeNode[];
  projects: ProjectView[];
}
export interface SheetRow {
  path: string;
  id: string;
  title: string;
  preview: string;
  created: string;
  modified: string;
  chars: number;
  material: boolean;
  favorite: boolean;
  keywords: string[];
}
export interface SheetDoc {
  path: string;
  info: { id: string; keywords: string[]; material: boolean; favorite: boolean; created: string; modified: string };
  text: string;
}
export interface Found {
  path: string;
  title: string;
  snippet: string;
  score: number;
}

export type GoalKind = 'atLeast' | 'about' | 'atMost';
export type GoalMetric = 'chars' | 'charsNoSpace' | 'words' | 'sentences' | 'paragraphs' | 'manuscriptPages' | 'readingMinutes';
export interface Goal {
  type: GoalKind;
  metric: GoalMetric;
  target: number;
  deadline?: string;
  days?: number[];
}
export interface GoalView {
  goal: Goal;
  current: number;
  target: number;
  ratio: number;
  state: 'below' | 'met' | 'over';
  dailyLeft: number | null;
}

export const inTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export interface Api {
  libraryTree(): Promise<LibraryTree>;
  listSheets(dir: string, deep: boolean): Promise<SheetRow[]>;
  loadSheet(path: string): Promise<SheetDoc>;
  saveSheet(path: string, text: string): Promise<SheetRow>;
  newSheet(group: string, text?: string): Promise<SheetRow>;
  newGroup(parent: string, name: string): Promise<string>;
  newProject(name: string): Promise<string>;
  trashSheet(path: string): Promise<void>;
  restoreSheet(path: string): Promise<string>;
  moveSheet(path: string, group: string): Promise<string>;
  setFlags(path: string, f: { material?: boolean; favorite?: boolean; keywords?: string[] }): Promise<SheetRow>;
  quickOpen(query: string): Promise<Found[]>;
  search(query: string): Promise<Found[]>;
  exportSheets(paths: string[], format: 'md' | 'txt' | 'html', title: string): Promise<string>;
  saveFileAs(content: string, defaultName: string, ext: string): Promise<boolean>;
  setGoal(path: string, goal: Goal | null): Promise<SheetRow>;
  goalView(path: string): Promise<GoalView | null>;
  splitSheet(path: string, at: number): Promise<SheetRow>;
  mergeSheets(paths: string[]): Promise<SheetRow>;
  // 외부 폴더·파일 (마크다운 문서 그 자리에서 열고 고치기)
  externalTree(): Promise<TreeNode[]>;
  addExternal(folder: string): Promise<void>;
  removeExternal(folder: string): Promise<void>;
  listFiles(dir: string, deep: boolean): Promise<SheetRow[]>;
  newFile(dir: string, text?: string): Promise<SheetRow>;
  trashFile(path: string): Promise<void>;
  openFile(path: string): Promise<string>;
  importToInbox(path: string): Promise<SheetRow>;
  pickFolder(): Promise<string | null>;
  pickFiles(): Promise<string[]>;
  newFolder(parent: string, name: string): Promise<string>;
  // 필터
  listFilters(): Promise<Filter[]>;
  saveFilter(filter: Filter): Promise<Filter>;
  deleteFilter(id: string): Promise<void>;
  runFilter(id: string): Promise<SheetRow[]>;
  openUrl(url: string): Promise<void>;
  fileSrc(path: string): string;
  // 업데이트
  appVersion(): Promise<string>;
  checkUpdate(): Promise<UpdateInfo>;
  installUpdate(assetUrl: string, shaUrl: string): Promise<void>;
}

export type FilterRule =
  | { t: 'text'; query: string; negate: boolean }
  | { t: 'keyword'; keyword: string; negate: boolean }
  | { t: 'createdWithin'; days: number }
  | { t: 'modifiedWithin'; days: number }
  | { t: 'material'; is: boolean }
  | { t: 'favorite'; is: boolean }
  | { t: 'hasComments'; is: boolean }
  | { t: 'hasNotes'; is: boolean }
  | { t: 'hasImages'; is: boolean };
export interface Filter {
  id: string;
  name: string;
  matchAll: boolean;
  rules: FilterRule[];
}
export const RECENT_FILTER = 'builtin:recent';
export const FAVORITES_FILTER = 'builtin:favorites';

export interface UpdateInfo {
  current: string;
  latest: string | null;
  available: boolean;
  notes: string;
  assetUrl: string | null;
  shaUrl: string | null;
}

export const isTextFile = (p: string) => /\.(md|markdown|txt|text)$/i.test(p);

const tauriApi: Api = {
  libraryTree: () => invoke('library_tree'),
  listSheets: (dir, deep) => invoke('list_sheets', { dir, deep }),
  loadSheet: (path) => invoke('load_sheet', { path }),
  saveSheet: (path, text) => invoke('save_sheet', { path, text }),
  newSheet: (group, text) => invoke('new_sheet', { group, text: text ?? null }),
  newGroup: (parent, name) => invoke('new_group', { parent, name }),
  newProject: (name) => invoke('new_project', { name }),
  trashSheet: (path) => invoke('trash_sheet', { path }),
  restoreSheet: (path) => invoke('restore_sheet', { path }),
  moveSheet: (path, group) => invoke('move_sheet', { path, group }),
  setFlags: (path, f) => invoke('set_flags', { path, material: f.material ?? null, favorite: f.favorite ?? null, keywords: f.keywords ?? null }),
  quickOpen: (query) => invoke('quick_open', { query }),
  search: (query) => invoke('search', { query }),
  exportSheets: (paths, format, title) => invoke('export_sheets', { paths, format, title }),
  saveFileAs: async (content, defaultName, ext) => {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const path = await save({ defaultPath: defaultName, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
    if (!path) return false;
    await invoke('write_file', { path, content });
    return true;
  },
  setGoal: (path, goal) => invoke('set_goal', { path, goal }),
  goalView: (path) => invoke('goal_view', { path }),
  splitSheet: (path, at) => invoke('split_sheet', { path, at }),
  mergeSheets: (paths) => invoke('merge_sheets', { paths }),
  externalTree: () => invoke('external_tree'),
  addExternal: (folder) => invoke('add_external', { folder }),
  removeExternal: (folder) => invoke('remove_external', { folder }),
  listFiles: (dir, deep) => invoke('list_files', { dir, deep }),
  newFile: (dir, text) => invoke('new_file', { dir, text: text ?? null }),
  trashFile: (path) => invoke('trash_file', { path }),
  openFile: (path) => invoke('open_file', { path }),
  importToInbox: (path) => invoke('import_to_inbox', { path }),
  pickFolder: async () => {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const r = await open({ directory: true, multiple: false, title: '마크다운 폴더 고르기' });
    return typeof r === 'string' ? r : null;
  },
  pickFiles: async () => {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const r = await open({ multiple: true, title: '열 문서 고르기', filters: [{ name: '마크다운·텍스트', extensions: ['md', 'markdown', 'txt', 'text'] }] });
    return Array.isArray(r) ? r : typeof r === 'string' ? [r] : [];
  },
  newFolder: (parent, name) => invoke('new_folder', { parent, name }),
  listFilters: () => invoke('list_filters'),
  saveFilter: (filter) => invoke('save_filter', { filter }),
  deleteFilter: (id) => invoke('delete_filter', { id }),
  runFilter: (id) => invoke('run_filter', { id }),
  openUrl: async (url) => {
    const { openUrl } = await import('@tauri-apps/plugin-opener');
    await openUrl(url);
  },
  fileSrc: (path) => convertFileSrc(path),
  appVersion: () => invoke('app_version'),
  checkUpdate: () => invoke('check_update'),
  installUpdate: (assetUrl, shaUrl) => invoke('install_update', { assetUrl, shaUrl }),
};

// ---------- 브라우저 미리보기용 메모리 흉내 ----------
function memoryApi(): Api {
  type Sheet = { path: string; group: string; id: string; text: string; created: string; modified: string; material: boolean; favorite: boolean; keywords: string[]; order: number };
  const now = () => new Date().toISOString();
  let n = 0;
  const sheets = new Map<string, Sheet>();
  const goals = new Map<string, Goal | null>();
  const filters = new Map<string, Filter>();
  const tree: LibraryTree = {
    root: '/lib',
    inbox: '/lib/notes/inbox',
    notes: '/lib/notes',
    trash: '/lib/trash',
    groups: [{ path: '/lib/notes/g1', name: '수필', icon: null, children: [] }],
    projects: [{ path: '/lib/projects/p1', name: '장편소설', archived: false, main: '/lib/projects/p1/main', extras: '/lib/projects/p1/extras', groups: [] }],
  };
  const add = (group: string, text: string) => {
    const id = `s${++n}`;
    const s: Sheet = { path: `${group}/${id}.gbsheet`, group, id, text, created: now(), modified: now(), material: false, favorite: false, keywords: [], order: -n };
    sheets.set(s.path, s);
    return s;
  };
  add(tree.inbox, '# 글방 v2에 오신 것을 환영합니다\n\n**굵게**, _기울임_, ::표시::, ||지울 글||, ++코멘트++ 를 써 보세요.\n\n- 목록\n- 이어 쓰기\n\n> 인용\n\n[링크](https://example.com) 와 각주^[각주 내용] 그리고 {주석}{>>메모<<}.');
  add(tree.inbox, '# 바다\n\n파도가 친다. 바다는 넓다. 갈매기가 운다.');
  add('/lib/projects/p1/main', '# 1장\n\n이야기가 시작된다.');
  const plain = (t: string) => t.replace(/[#*_:|+>`]/g, '').trim();
  const row = (s: Sheet): SheetRow => {
    const lines = s.text.split('\n').map(plain).filter(Boolean);
    return { path: s.path, id: s.id, title: lines[0] ?? '', preview: lines.slice(1).join(' ').slice(0, 140), created: s.created, modified: s.modified, chars: [...s.text].length, material: s.material, favorite: s.favorite, keywords: s.keywords };
  };
  const get = (p: string) => {
    const s = sheets.get(p);
    if (!s) throw new Error('시트를 찾을 수 없음');
    return s;
  };
  const findGroup = (nodes: TreeNode[], p: string): TreeNode | undefined => {
    for (const x of nodes) {
      if (x.path === p) return x;
      const c = findGroup(x.children, p);
      if (c) return c;
    }
  };
  return {
    libraryTree: async () => structuredClone(tree),
    listSheets: async (dir, deep) => [...sheets.values()].filter((s) => (deep ? s.group.startsWith(dir) : s.group === dir)).sort((a, b) => a.order - b.order).map(row),
    loadSheet: async (p) => {
      const s = get(p);
      return { path: p, info: { id: s.id, keywords: s.keywords, material: s.material, favorite: s.favorite, created: s.created, modified: s.modified }, text: s.text };
    },
    saveSheet: async (p, text) => {
      const s = get(p);
      if (s.text !== text) Object.assign(s, { text, modified: now() });
      return row(s);
    },
    newSheet: async (g, text) => row(add(g, text ?? '')),
    newGroup: async (parent, name) => {
      const node = { path: `${parent}/g${++n}`, name, icon: null, children: [] };
      const proj = tree.projects.find((p) => p.main === parent);
      if (parent === tree.notes) tree.groups.push(node);
      else if (proj) proj.groups.push(node);
      else findGroup([...tree.groups, ...tree.projects.flatMap((p) => p.groups)], parent)?.children.push(node);
      return node.path;
    },
    newProject: async (name) => {
      const p = `/lib/projects/p${++n}`;
      tree.projects.push({ path: p, name, archived: false, main: `${p}/main`, extras: `${p}/extras`, groups: [] });
      return p;
    },
    trashSheet: async (p) => {
      const s = get(p);
      s.group = tree.trash;
    },
    restoreSheet: async (p) => {
      get(p).group = tree.inbox;
      return p;
    },
    moveSheet: async (p, g) => {
      get(p).group = g;
      return p;
    },
    setFlags: async (p, f) => {
      const s = get(p);
      if (f.material !== undefined) s.material = f.material;
      if (f.favorite !== undefined) s.favorite = f.favorite;
      if (f.keywords) s.keywords = f.keywords;
      return row(s);
    },
    quickOpen: async (q) => [...sheets.values()].filter((s) => s.group !== tree.trash).map(row).filter((r) => r.title.includes(q) || !q).map((r) => ({ path: r.path, title: r.title, snippet: r.preview, score: 1 })),
    search: async (q) => [...sheets.values()].filter((s) => s.group !== tree.trash && q && s.text.includes(q)).map(row).map((r) => ({ path: r.path, title: r.title, snippet: r.preview, score: 1 })),
    exportSheets: async (paths) => paths.map((p) => get(p).text).join('\n\n'),
    saveFileAs: async () => true,
    setGoal: async (p, goal) => {
      goals.set(p, goal);
      return row(get(p));
    },
    goalView: async (p) => {
      const g = goals.get(p);
      if (!g) return null;
      const current = [...get(p).text].length;
      const ratio = current / Math.max(1, g.target);
      return { goal: g, current, target: g.target, ratio, state: ratio >= 1 ? 'met' : 'below', dailyLeft: null };
    },
    splitSheet: async (p, at) => {
      const s = get(p);
      const tail = s.text.slice(at).replace(/^\n+/, '');
      s.text = s.text.slice(0, at).trimEnd();
      const n2 = add(s.group, tail);
      n2.order = s.order + 0.5;
      return row(n2);
    },
    externalTree: async () => [],
    addExternal: async () => {},
    removeExternal: async () => {},
    listFiles: async () => [],
    newFile: async () => {
      throw new Error('미리보기에서는 파일을 만들 수 없습니다');
    },
    trashFile: async () => {},
    openFile: async (p) => p,
    importToInbox: async () => row(add(tree.inbox, '')),
    pickFolder: async () => null,
    pickFiles: async () => [],
    newFolder: async (p, n) => `${p}/${n}`,
    listFilters: async () => [...filters.values()],
    saveFilter: async (f) => {
      const g = { ...f, id: f.id || `f${++n}` };
      filters.set(g.id, g);
      return g;
    },
    deleteFilter: async (id) => void filters.delete(id),
    runFilter: async (id) =>
      [...sheets.values()]
        .filter((s) => s.group !== tree.trash)
        .filter((s) => (id === 'builtin:favorites' ? s.favorite : id === 'builtin:recent' ? true : (filters.get(id)?.rules ?? []).some((r) => r.t === 'text' && s.text.includes(r.query))))
        .map(row),
    openUrl: async (u) => void window.open(u, '_blank'),
    fileSrc: (p) => p,
    appVersion: async () => '미리보기',
    checkUpdate: async () => ({ current: '미리보기', latest: null, available: false, notes: '', assetUrl: null, shaUrl: null }),
    installUpdate: async () => {},
    mergeSheets: async (paths) => {
      const [first, ...rest] = paths.map(get);
      first.text = [first.text.trimEnd(), ...rest.map((r) => r.text.trimStart())].join('\n\n');
      rest.forEach((r) => (r.group = tree.trash));
      return row(first);
    },
  };
}

export const api: Api = inTauri ? tauriApi : memoryApi();
