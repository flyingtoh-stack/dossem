// 앱 두뇌(Rust) 부르기. Tauri 안이면 진짜 명령, 브라우저 미리보기면 메모리 흉내(시험·화면 확인용).
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { renderPages } from "./paged";

export interface TreeNode {
  path: string;
  name: string;
  icon: string | null;
  color?: string | null;
  children: TreeNode[];
}
export interface ProjectView {
  path: string;
  name: string;
  icon?: string | null;
  color?: string | null;
  archived: boolean;
  main: string;
  extras: string;
  templates: string;
  groups: TreeNode[];
}
export interface LibraryTree {
  root: string;
  inbox: string;
  inboxCount: number;
  trashCount: number;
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
  /** 목표 진행 0~1 (목표 없으면 없음) */
  goal?: number | null;
}
export interface SheetDoc {
  path: string;
  info: {
    id: string;
    keywords: string[];
    material: boolean;
    favorite: boolean;
    created: string;
    modified: string;
    published?: PublishRecord[];
  };
  text: string;
}
export interface Found {
  path: string;
  title: string;
  snippet: string;
  score: number;
}

export type GoalKind = "atLeast" | "about" | "atMost";
export type GoalMetric =
  | "chars"
  | "charsNoSpace"
  | "words"
  | "sentences"
  | "paragraphs"
  | "manuscriptPages"
  | "readingMinutes";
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
  state: "below" | "met" | "over";
  dailyLeft: number | null;
}

export interface Note {
  id: string;
  text: string;
  created: string;
}
export interface Bookmark {
  id: string;
  label: string;
  anchor: string;
}
export interface Attachment {
  name: string;
  path: string;
  size: number;
  image: boolean;
}
export interface Extras {
  notes: Note[];
  bookmarks: Bookmark[];
  attachments: Attachment[];
}
export interface ProjectStats {
  sheets: number;
  chars: number;
  charsNoSpace: number;
  words: number;
  manuscriptPages: number;
  readingSeconds: number;
  goal: GoalView | null;
}
export interface DayCount {
  date: string;
  count: number;
}
export const SHEET_LINK = "geulbang://sheet/";
export interface ExportStyle {
  id: string;
  name: string;
  font: "serif" | "sans" | "mono";
  size: number;
  lineHeight: number;
  paraGap: number;
  indent: number;
  justify: boolean;
  centerHeadings: boolean;
  margin: number;
  builtin: boolean;
  /** 용지 A4·A5·B5·letter */
  paper?: string;
  /** 머리글 ({제목}·{저자}) */
  header?: string;
  pageNumbers?: boolean;
  /** 양면 인쇄 (안쪽 여백 넓게) */
  mirror?: boolean;
  /** 낱말 끊기 (하이픈) */
  hyphenate?: boolean;
}
export type PublishKind = "wordPress" | "ghost" | "microBlog";
/** 교정 결과 한 가지 */
export interface ProofIssue {
  original: string;
  suggestion: string;
  reason: string;
  /** 맞춤법·띄어쓰기·문법·표현 */
  kind: string;
  /** 글방 자체 검사(연결 없이)인지 */
  local?: boolean;
}
export type AiKind = "polish" | "shorter" | "longer" | "simpler" | "formal" | "casual" | "summary" | "continue" | "title" | "custom";

export interface PublishAccount {
  id: string;
  kind: PublishKind;
  name: string;
  url: string;
  user: string;
}
export interface PublishReq {
  account: string;
  paths: string[];
  title: string;
  draft: boolean;
  tags: string[];
  /** WordPress 분류 */
  categories?: string[];
  /** 예약 게시 (YYYY-MM-DDTHH:MM:SS) */
  date?: string | null;
  /** 전에 올린 글 고치기 (WordPress) */
  update?: boolean;
}
export interface PublishRecord {
  account: string;
  site: string;
  url?: string | null;
  postId?: number | null;
  date: string;
  draft: boolean;
  scheduled?: string | null;
}

export const inTauri =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export interface Api {
  libraryTree(): Promise<LibraryTree>;
  listSheets(dir: string, deep: boolean): Promise<SheetRow[]>;
  loadSheet(path: string): Promise<SheetDoc>;
  saveSheet(path: string, text: string): Promise<SheetRow>;
  newSheet(group: string, text?: string): Promise<SheetRow>;
  newGroup(
    parent: string,
    name: string,
    icon?: string,
    color?: string | null,
  ): Promise<string>;
  updateGroup(
    path: string,
    name: string,
    icon: string,
    color: string | null,
  ): Promise<void>;
  newProject(name: string): Promise<string>;
  /** 휴지통으로 — 휴지통 안 자리를 돌려줌 (되돌리기에 씀) */
  trashSheet(path: string): Promise<string>;
  restoreSheet(path: string): Promise<string>;
  moveSheet(path: string, group: string): Promise<string>;
  /** 쓰기 도구: 연결 열쇠(키체인) */
  aiHasKey(): Promise<boolean>;
  /** 옮기기: 폴더·그룹 → 프로젝트, 프로젝트 파일 주고받기 */
  importFolderProject(folder: string): Promise<string>;
  groupToProject(group: string): Promise<string>;
  exportProject(project: string, dest: string): Promise<void>;
  importProject(file: string): Promise<string>;
  /** 백업 되살리기 */
  backupList(): Promise<{ ts: number; size: number }[]>;
  backupSheets(ts: number): Promise<{ path: string; title: string; preview: string; modified: string; place: string }[]>;
  backupTake(paths: string[]): Promise<number>;
  backupFolder(ts: number): Promise<string>;
  /** 그룹 목표·키워드 */
  setGroupGoal(group: string, goal: Goal | null): Promise<void>;
  setGroupKeywords(group: string, keywords: string[]): Promise<void>;
  groupMeta(group: string): Promise<{ keywords: string[]; goal: GoalView | null }>;
  /** 스타일 파일 주고받기 */
  exportStyleFile(id: string, dest: string): Promise<void>;
  importStyleFile(file: string): Promise<ExportStyle>;
  /** 만든 그림 저장 */
  writeBytes(dest: string, b64: string): Promise<void>;
  /** 키워드 관리자 */
  allKeywords(): Promise<{ name: string; count: number }[]>;
  renameKeyword(from: string, to: string): Promise<number>;
  deleteKeyword(name: string): Promise<number>;
  aiSetKey(key: string): Promise<void>;
  aiDeleteKey(): Promise<void>;
  aiTool(kind: AiKind, text: string, instruction?: string): Promise<string>;
  aiProofread(text: string): Promise<ProofIssue[]>;
  /** 끌어 옮기기: group 안 before 앞(없으면 맨 뒤)으로. 새 경로 */
  placeSheet(path: string, group: string, before?: string): Promise<string>;
  /** 그룹을 parent 안 before 앞으로. 새 경로 */
  placeGroup(path: string, parent: string, before?: string): Promise<string>;
  setFlags(
    path: string,
    f: { material?: boolean; favorite?: boolean; keywords?: string[] },
  ): Promise<SheetRow>;
  quickOpen(query: string): Promise<Found[]>;
  search(query: string): Promise<Found[]>;
  exportSheets(
    paths: string[],
    format: "md" | "txt" | "html" | "fragment",
    title: string,
    style?: string,
  ): Promise<string>;
  /** DOCX·ePub: 저장할 곳을 묻고 파일로 (취소하면 false) */
  exportFile(
    paths: string[],
    format: "docx" | "epub" | "rtf" | "textpack",
    title: string,
    style?: string,
    author?: string,
    cover?: string,
  ): Promise<boolean>;
  exportStyles(): Promise<ExportStyle[]>;
  saveExportStyle(style: ExportStyle): Promise<ExportStyle>;
  deleteExportStyle(id: string): Promise<void>;
  styleCss(style: ExportStyle, scope: string): Promise<string>;
  /** HTML을 인쇄 창으로 (Mac: ‘PDF로 저장’) */
  printHtml(html: string, style?: string, title?: string, author?: string): Promise<void>;
  /** 쪽 꾸밈(paged.js): 용지·여백·머리글·쪽 번호 + 본문 */
  pageCss(style: string, title: string, author: string): Promise<string>;
  saveFileAs(
    content: string,
    defaultName: string,
    ext: string,
  ): Promise<boolean>;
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
  trashFile(path: string): Promise<string>;
  openFile(path: string): Promise<string>;
  /** 공유용 임시 파일로 내보내기 → 경로 */
  exportTemp(paths: string[], format: string, title: string, style: string, author?: string, cover?: string): Promise<string>;
  /** 맥 공유 대상 (AirDrop·메시지·메모…) */
  shareTargets(path: string): Promise<{ id: number; title: string }[]>;
  sharePerform(path: string, id: number): Promise<void>;
  shareMail(path: string): Promise<void>;
  /** 다른 앱(카탈로그 등)에서 끌어 온 그림을 맥 끌기 클립보드에서 꺼냄 */
  dragGrab(): Promise<{ files: string[]; urls: string[]; types: string[] }>;
  /** 웹 주소의 그림 받아 오기 → 임시 파일 */
  fetchImage(url: string): Promise<string>;
  /** 맥 기본 공유 메뉴 (파일 하나, 창 안 x·y 자리) */
  sharePicker(path: string, x: number, y: number): Promise<void>;
  /** 프로젝트를 .gbproject로 묶어 맥 기본 공유 메뉴로 */
  shareProject(project: string, name: string, x: number, y: number): Promise<void>;
  /** 이 파일을 열 수 있는 앱들 */
  openWithApps(path: string): Promise<{ name: string; path: string }[]>;
  openWith(path: string, app: string): Promise<void>;
  /** ‘파일 열기’ 목록에서 빼기 (파일은 그대로) */
  closeFile(path: string): Promise<void>;
  /** ‘파일 열기’에 모인 파일들 */
  openedRows(): Promise<SheetRow[]>;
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
  // 노트·책갈피·첨부·그림·링크
  sheetExtras(path: string): Promise<Extras>;
  addNote(path: string, text: string): Promise<Extras>;
  updateNote(path: string, id: string, text: string): Promise<Extras>;
  deleteNote(path: string, id: string): Promise<Extras>;
  addBookmark(path: string, label: string, anchor: string): Promise<Extras>;
  deleteBookmark(path: string, id: string): Promise<Extras>;
  setCreated(path: string, when: string): Promise<void>;
  attachFiles(path: string, files: string[]): Promise<Extras>;
  detachFile(path: string, name: string): Promise<Extras>;
  pickAnyFiles(): Promise<string[]>;
  saveImage(path: string, name: string, data: Blob): Promise<string>;
  copyImage(path: string, src: string): Promise<string>;
  backlinks(path: string): Promise<Found[]>;
  resolveLink(from: string, url: string): Promise<string | null>;
  projectStats(project: string): Promise<ProjectStats>;
  setProjectGoal(project: string, goal: Goal | null): Promise<ProjectStats>;
  writingHistory(days: number): Promise<DayCount[]>;
  openPath(path: string): Promise<void>;
  // 발행 (비밀은 키체인)
  publishAccounts(): Promise<PublishAccount[]>;
  saveAccount(account: PublishAccount, secret: string): Promise<PublishAccount>;
  deleteAccount(id: string): Promise<void>;
  verifyAccount(id: string): Promise<string>;
  publish(req: PublishReq): Promise<{ url: string | null; images: number }>;
  openPreviousVersions(): Promise<void>;
  installedFonts(): Promise<{ label: string; family: string }[]>;
  runningReadonly(): Promise<boolean>;
  /** Finder에서 열어 달라고 온 파일들 */
  takeOpenedFiles(): Promise<string[]>;
  emptyTrash(): Promise<number>;
  duplicateSheet(path: string): Promise<SheetRow>;
  projectExportStyle(project: string): Promise<string | null>;
  setProjectExportStyle(project: string, style: string): Promise<void>;
  backupNow(): Promise<void>;
  openBackups(): Promise<void>;
  // 프로젝트 메뉴·템플릿
  /** 프로젝트 이름·아이콘·색 */
  setProjectLook(project: string, name: string, icon: string | null, color: string | null): Promise<void>;
  renameProject(project: string, name: string): Promise<void>;
  setProjectArchived(project: string, archived: boolean): Promise<void>;
  templates(project: string): Promise<SheetRow[]>;
  newFromTemplate(template: string, group: string): Promise<SheetRow>;
  // 업데이트
  appVersion(): Promise<string>;
  checkUpdate(): Promise<UpdateInfo>;
  installUpdate(assetUrl: string, shaUrl: string): Promise<void>;
}

export type FilterRule =
  | { t: "text"; query: string; negate: boolean }
  | { t: "keyword"; keyword: string; negate: boolean }
  | { t: "createdWithin"; days: number }
  | { t: "modifiedWithin"; days: number }
  | { t: "material"; is: boolean }
  | { t: "favorite"; is: boolean }
  | { t: "hasComments"; is: boolean }
  | { t: "hasNotes"; is: boolean }
  | { t: "hasImages"; is: boolean };
export interface Filter {
  id: string;
  name: string;
  matchAll: boolean;
  rules: FilterRule[];
  /** 범위: 이 그룹·프로젝트 안만 (비면 전체) */
  scope?: string | null;
}
export const RECENT_FILTER = "builtin:recent";
export const FAVORITES_FILTER = "builtin:favorites";

export interface UpdateInfo {
  current: string;
  latest: string | null;
  available: boolean;
  notes: string;
  assetUrl: string | null;
  shaUrl: string | null;
}

export const isTextFile = (p: string) => /\.(md|markdown|txt|text)$/i.test(p);

/** 고른 내보내기 스타일을 인쇄 칸에 */
function setPrintStyle(css: string) {
  let el = document.getElementById("print-style") as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement("style");
    el.id = "print-style";
    document.head.appendChild(el);
  }
  el.textContent = css;
}

/** 그림 경로(절대 경로)를 화면에서 읽을 주소로 */
export function withAssetSrc(html: string, src: (abs: string) => string) {
  return html.replace(/<img src="(\/[^"]+)"/g, (_, p: string) => `<img src="${src(p.replace(/&amp;/g, "&"))}"`);
}
export const assetSrc = (p: string) => (inTauri ? convertFileSrc(p) : p);

/** 쪽 나눈 인쇄 칸 (화면에는 안 보이고 인쇄할 때만) */
function pagedRoot() {
  let el = document.getElementById("paged-root");
  if (!el) {
    el = document.createElement("div");
    el.id = "paged-root";
    document.body.appendChild(el);
  }
  return el;
}

/** 인쇄용 칸 채우기 (화면에는 안 보이고 인쇄할 때만 나옴) */
function fillPrintRoot(html: string, src: (abs: string) => string) {
  let el = document.getElementById("print-root");
  if (!el) {
    el = document.createElement("div");
    el.id = "print-root";
    document.body.appendChild(el);
  }
  el.innerHTML = html.replace(
    /<img src="(\/[^"]+)"/g,
    (_, p: string) => `<img src="${src(p.replace(/&amp;/g, "&"))}"`,
  );
}

/** 그림 바이트 → base64 (큰 그림도 끊어서) */
async function toBase64(b: Blob): Promise<string> {
  const bytes = new Uint8Array(await b.arrayBuffer());
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

const tauriApi: Api = {
  libraryTree: () => invoke("library_tree"),
  listSheets: (dir, deep) => invoke("list_sheets", { dir, deep }),
  loadSheet: (path) => invoke("load_sheet", { path }),
  saveSheet: (path, text) => invoke("save_sheet", { path, text }),
  newSheet: (group, text) => invoke("new_sheet", { group, text: text ?? null }),
  newGroup: (parent, name, icon, color) =>
    invoke("new_group", {
      parent,
      name,
      icon: icon ?? null,
      color: color ?? null,
    }),
  updateGroup: (path, name, icon, color) =>
    invoke("update_group", { path, name, icon, color }),
  newProject: (name) => invoke("new_project", { name }),
  trashSheet: (path) => invoke("trash_sheet", { path }),
  restoreSheet: (path) => invoke("restore_sheet", { path }),
  moveSheet: (path, group) => invoke("move_sheet", { path, group }),
  aiHasKey: () => invoke("ai_has_key"),
  allKeywords: () => invoke("all_keywords"),
  setGroupGoal: (group, goal) => invoke("set_group_goal", { group, goal }),
  setGroupKeywords: (group, keywords) => invoke("set_group_keywords", { group, keywords }),
  groupMeta: (group) => invoke("group_meta", { group }),
  exportStyleFile: (id, dest) => invoke("export_style_file", { id, dest }),
  importStyleFile: (file) => invoke("import_style_file", { file }),
  writeBytes: (dest, b64) => invoke("write_bytes", { dest, b64 }),
  importFolderProject: (folder) => invoke("import_folder_project", { folder }),
  groupToProject: (group) => invoke("group_to_project", { group }),
  exportProject: (project, dest) => invoke("export_project", { project, dest }),
  importProject: (file) => invoke("import_project", { file }),
  backupList: () => invoke("backup_list"),
  backupSheets: (ts) => invoke("backup_sheets", { ts }),
  backupTake: (paths) => invoke("backup_take", { paths }),
  backupFolder: (ts) => invoke("backup_folder", { ts }),
  renameKeyword: (from, to) => invoke("rename_keyword", { from, to }),
  deleteKeyword: (name) => invoke("delete_keyword", { name }),
  aiSetKey: (key) => invoke("ai_set_key", { key }),
  aiDeleteKey: () => invoke("ai_delete_key"),
  aiTool: (kind, text, instruction) => invoke("ai_tool", { req: { kind, text, instruction: instruction ?? "" } }),
  aiProofread: (text) => invoke("ai_proofread", { text }),
  placeSheet: (path, group, before) =>
    invoke("place_sheet", { path, group, before: before ?? null }),
  placeGroup: (path, parent, before) =>
    invoke("place_group", { path, parent, before: before ?? null }),
  setFlags: (path, f) =>
    invoke("set_flags", {
      path,
      material: f.material ?? null,
      favorite: f.favorite ?? null,
      keywords: f.keywords ?? null,
    }),
  quickOpen: (query) => invoke("quick_open", { query }),
  search: (query) => invoke("search", { query }),
  exportSheets: (paths, format, title, style) =>
    invoke("export_sheets", { paths, format, title, style }),
  exportStyles: () => invoke("export_styles"),
  saveExportStyle: (style) => invoke("save_export_style", { style }),
  deleteExportStyle: (id) => invoke("delete_export_style", { id }),
  styleCss: (style, scope) => invoke("style_css", { style, scope }),
  saveFileAs: async (content, defaultName, ext) => {
    const { save } = await import("@tauri-apps/plugin-dialog");
    const path = await save({
      defaultPath: defaultName,
      filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
    });
    if (!path) return false;
    await invoke("write_file", { path, content });
    return true;
  },
  exportFile: async (paths, format, title, style, author, cover) => {
    const { save } = await import("@tauri-apps/plugin-dialog");
    const dest = await save({
      defaultPath: `${title}.${format}`,
      filters: [
        {
          name: ({ docx: "Word 문서", epub: "ePub 전자책", rtf: "RTF 서식 있는 글", textpack: "TextBundle" } as Record<string, string>)[format] ?? format,
          extensions: [format],
        },
      ],
    });
    if (!dest) return false;
    await invoke("export_file", {
      paths,
      format,
      title,
      dest,
      style,
      author: author ?? null,
      cover: cover ?? null,
    });
    return true;
  },
  printHtml: async (html, style, title, author) => {
    // 쪽 나누기(paged.js)로 실제 쪽 모양 그대로 — 머리글·쪽 번호·양면·용지
    const css = await invoke<string>("page_css", { style: style ?? "", title: title ?? "", author: author ?? "" });
    setPrintStyle("");
    fillPrintRoot("", (p) => p);
    await renderPages(withAssetSrc(html, (p) => convertFileSrc(p)), css, pagedRoot());
    await invoke("print_page");
  },
  pageCss: (style, title, author) => invoke("page_css", { style, title, author }),
  setGoal: (path, goal) => invoke("set_goal", { path, goal }),
  goalView: (path) => invoke("goal_view", { path }),
  splitSheet: (path, at) => invoke("split_sheet", { path, at }),
  mergeSheets: (paths) => invoke("merge_sheets", { paths }),
  externalTree: () => invoke("external_tree"),
  addExternal: (folder) => invoke("add_external", { folder }),
  removeExternal: (folder) => invoke("remove_external", { folder }),
  listFiles: (dir, deep) => invoke("list_files", { dir, deep }),
  newFile: (dir, text) => invoke("new_file", { dir, text: text ?? null }),
  trashFile: (path) => invoke("trash_file", { path }),
  openFile: (path) => invoke("open_file", { path }),
  closeFile: (path) => invoke("close_file", { path }),
  exportTemp: (paths, format, title, style, author, cover) => invoke("export_temp", { paths, format, title, style, author: author ?? null, cover: cover ?? null }),
  shareTargets: (path) => invoke("share_targets", { path }),
  sharePerform: (path, id) => invoke("share_perform", { path, id }),
  shareMail: (path) => invoke("share_mail", { path }),
  dragGrab: () => invoke("drag_grab"),
  fetchImage: (url) => invoke("fetch_image", { url }),
  sharePicker: (path, x, y) => invoke("share_picker", { path, x, y }),
  shareProject: (project, name, x, y) => invoke("share_project", { project, name, x, y }),
  openWithApps: (path) => invoke("open_with_apps", { path }),
  openWith: (path, app) => invoke("open_with", { path, app }),
  openedRows: () => invoke("opened_rows"),
  importToInbox: (path) => invoke("import_to_inbox", { path }),
  pickFolder: async () => {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const r = await open({
      directory: true,
      multiple: false,
      title: "마크다운 폴더 고르기",
    });
    return typeof r === "string" ? r : null;
  },
  pickFiles: async () => {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const r = await open({
      multiple: true,
      title: "열 문서 고르기",
      filters: [
        {
          name: "마크다운·텍스트",
          extensions: ["md", "markdown", "txt", "text"],
        },
      ],
    });
    return Array.isArray(r) ? r : typeof r === "string" ? [r] : [];
  },
  newFolder: (parent, name) => invoke("new_folder", { parent, name }),
  listFilters: () => invoke("list_filters"),
  saveFilter: (filter) => invoke("save_filter", { filter }),
  deleteFilter: (id) => invoke("delete_filter", { id }),
  runFilter: (id) => invoke("run_filter", { id }),
  openUrl: async (url) => {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url);
  },
  fileSrc: (path) => convertFileSrc(path),
  sheetExtras: (path) => invoke("sheet_extras", { path }),
  addNote: (path, text) => invoke("add_note", { path, text }),
  updateNote: (path, id, text) => invoke("update_note", { path, id, text }),
  deleteNote: (path, id) => invoke("delete_note", { path, id }),
  addBookmark: (path, label, anchor) =>
    invoke("add_bookmark", { path, label, anchor }),
  deleteBookmark: (path, id) => invoke("delete_bookmark", { path, id }),
  setCreated: (path, when) => invoke("set_created", { path, when }),
  attachFiles: (path, files) => invoke("attach_files", { path, files }),
  detachFile: (path, name) => invoke("detach_file", { path, name }),
  pickAnyFiles: async () => {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const r = await open({ multiple: true, title: "붙일 파일 고르기" });
    return Array.isArray(r) ? r : typeof r === "string" ? [r] : [];
  },
  saveImage: async (path, name, data) =>
    invoke("save_image", { path, name, data: await toBase64(data) }),
  copyImage: (path, src) => invoke("copy_image", { path, src }),
  backlinks: (path) => invoke("backlinks", { path }),
  resolveLink: (from, url) => invoke("resolve_link", { from, url }),
  projectStats: (project) => invoke("project_stats", { project }),
  setProjectGoal: (project, goal) =>
    invoke("set_project_goal", { project, goal }),
  writingHistory: (days) => invoke("writing_history", { days }),
  openPath: (path) => invoke("open_path", { path }),
  publishAccounts: () => invoke("publish_accounts"),
  saveAccount: (account, secret) => invoke("save_account", { account, secret }),
  deleteAccount: (id) => invoke("delete_account", { id }),
  verifyAccount: (id) => invoke("verify_account", { id }),
  publish: (req) => invoke("publish_sheets", { req }),
  openPreviousVersions: () => invoke("open_previous_versions"),
  installedFonts: () => invoke("installed_fonts"),
  runningReadonly: () => invoke("running_readonly"),
  takeOpenedFiles: () => invoke("take_opened_files"),
  emptyTrash: () => invoke("empty_trash"),
  duplicateSheet: (path) => invoke("duplicate_sheet", { path }),
  projectExportStyle: (project) => invoke("project_export_style", { project }),
  setProjectExportStyle: (project, style) =>
    invoke("set_project_export_style", { project, style }),
  backupNow: () => invoke("backup_now"),
  openBackups: () => invoke("open_backups"),
  setProjectLook: (project, name, icon, color) =>
    invoke("set_project_look", { project, name, icon, color }),
  renameProject: (project, name) => invoke("rename_project", { project, name }),
  setProjectArchived: (project, archived) =>
    invoke("set_project_archived", { project, archived }),
  templates: (project) => invoke("templates", { project }),
  newFromTemplate: (template, group) =>
    invoke("new_from_template", { template, group }),
  appVersion: () => invoke("app_version"),
  checkUpdate: () => invoke("check_update"),
  installUpdate: (assetUrl, shaUrl) =>
    invoke("install_update", { assetUrl, shaUrl }),
};

// ---------- 브라우저 미리보기용 메모리 흉내 ----------
function memoryApi(): Api {
  type Sheet = {
    path: string;
    group: string;
    id: string;
    text: string;
    created: string;
    modified: string;
    material: boolean;
    favorite: boolean;
    keywords: string[];
    order: number;
  };
  const now = () => new Date().toISOString();
  let n = 0;
  const sheets = new Map<string, Sheet>();
  const goals = new Map<string, Goal | null>();
  const filters = new Map<string, Filter>();
  const extras = new Map<string, Extras>();
  const pubAccounts: PublishAccount[] = [];
  const memStyles: ExportStyle[] = [];
  const MEMO_STYLES: ExportStyle[] = [
    {
      id: "builtin:serif",
      name: "기본 명조",
      font: "serif",
      size: 11,
      lineHeight: 1.85,
      paraGap: 0.7,
      indent: 0,
      justify: false,
      centerHeadings: false,
      margin: 25,
      builtin: true,
    },
    {
      id: "builtin:book",
      name: "책",
      font: "serif",
      size: 10.5,
      lineHeight: 1.8,
      paraGap: 0,
      indent: 1,
      justify: true,
      centerHeadings: true,
      margin: 22,
      builtin: true,
    },
  ];
  const ex = (p: string) => {
    if (!extras.has(p))
      extras.set(p, { notes: [], bookmarks: [], attachments: [] });
    return extras.get(p)!;
  };
  const tree: LibraryTree = {
    root: "/lib",
    inbox: "/lib/notes/inbox",
    inboxCount: 2,
    trashCount: 0,
    notes: "/lib/notes",
    trash: "/lib/trash",
    groups: [{ path: "/lib/notes/g1", name: "수필", icon: null, children: [] }],
    projects: [
      {
        path: "/lib/projects/p1",
        name: "장편소설",
        archived: false,
        main: "/lib/projects/p1/main",
        extras: "/lib/projects/p1/extras",
        templates: "/lib/projects/p1/templates",
        groups: [],
      },
    ],
  };
  const add = (group: string, text: string) => {
    const id = `s${++n}`;
    const s: Sheet = {
      path: `${group}/${id}.gbsheet`,
      group,
      id,
      text,
      created: now(),
      modified: now(),
      material: false,
      favorite: false,
      keywords: [],
      order: -n,
    };
    sheets.set(s.path, s);
    return s;
  };
  add(
    tree.inbox,
    "# 글방 v2에 오신 것을 환영합니다\n\n**굵게**, _기울임_, ::표시::, ||지울 글||, ++코멘트++ 를 써 보세요.\n\n- 목록\n- 이어 쓰기\n\n> 인용\n\n[링크](https://example.com) 와 각주^[각주 내용] 그리고 {주석}{>>메모<<}.",
  );
  add(tree.inbox, "# 바다\n\n파도가 친다. 바다는 넓다. 갈매기가 운다.");
  add("/lib/projects/p1/main", "# 1장\n\n이야기가 시작된다.");
  const plain = (t: string) => t.replace(/[#*_:|+>`]/g, "").trim();
  const row = (s: Sheet): SheetRow => {
    const lines = s.text.split("\n").map(plain).filter(Boolean);
    return {
      path: s.path,
      id: s.id,
      title: lines[0] ?? "",
      preview: lines.slice(1).join(" ").slice(0, 140),
      created: s.created,
      modified: s.modified,
      chars: [...s.text].length,
      material: s.material,
      favorite: s.favorite,
      keywords: s.keywords,
    };
  };
  const get = (p: string) => {
    const s = sheets.get(p);
    if (!s) throw new Error("시트를 찾을 수 없음");
    return s;
  };
  const findGroup = (nodes: TreeNode[], p: string): TreeNode | undefined => {
    for (const x of nodes) {
      if (x.path === p) return x;
      const c = findGroup(x.children, p);
      if (c) return c;
    }
  };
  const memo: Api = {
    libraryTree: async () => structuredClone(tree),
    listSheets: async (dir, deep) =>
      [...sheets.values()]
        .filter((s) => (deep ? s.group.startsWith(dir) : s.group === dir))
        .sort((a, b) => a.order - b.order)
        .map(row),
    loadSheet: async (p) => {
      const s = get(p);
      return {
        path: p,
        info: {
          id: s.id,
          keywords: s.keywords,
          material: s.material,
          favorite: s.favorite,
          created: s.created,
          modified: s.modified,
        },
        text: s.text,
      };
    },
    saveSheet: async (p, text) => {
      const s = get(p);
      if (s.text !== text) Object.assign(s, { text, modified: now() });
      return row(s);
    },
    newSheet: async (g, text) => row(add(g, text ?? "")),
    newGroup: async (parent, name, icon, color) => {
      const node: TreeNode = {
        path: `${parent}/g${++n}`,
        name,
        icon: icon ?? null,
        color: color ?? null,
        children: [],
      };
      const proj = tree.projects.find((p) => p.main === parent);
      if (parent === tree.notes) tree.groups.push(node);
      else if (proj) proj.groups.push(node);
      else
        findGroup(
          [...tree.groups, ...tree.projects.flatMap((p) => p.groups)],
          parent,
        )?.children.push(node);
      return node.path;
    },
    updateGroup: async (path, name, icon, color) => {
      const g = findGroup(
        [...tree.groups, ...tree.projects.flatMap((p) => p.groups)],
        path,
      );
      if (g) Object.assign(g, { name, icon, color });
    },
    newProject: async (name) => {
      const p = `/lib/projects/p${++n}`;
      tree.projects.push({
        path: p,
        name,
        archived: false,
        main: `${p}/main`,
        extras: `${p}/extras`,
        templates: `${p}/templates`,
        groups: [],
      });
      return p;
    },
    trashSheet: async (p) => {
      const s = get(p);
      s.group = tree.trash;
      return p;
    },
    restoreSheet: async (p) => {
      get(p).group = tree.inbox;
      return p;
    },
    aiHasKey: async () => false,
    importFolderProject: async () => {
      throw new Error("미리보기에서는 폴더를 가져올 수 없습니다");
    },
    groupToProject: async (g) => g,
    exportProject: async () => {},
    importProject: async () => {
      throw new Error("미리보기에서는 가져올 수 없습니다");
    },
    backupList: async () => [],
    backupSheets: async () => [],
    backupTake: async () => 0,
    backupFolder: async () => "",
    setGroupGoal: async () => {},
    setGroupKeywords: async () => {},
    groupMeta: async () => ({ keywords: [], goal: null }),
    exportStyleFile: async () => {},
    importStyleFile: async () => {
      throw new Error("미리보기에서는 가져올 수 없습니다");
    },
    writeBytes: async () => {},
    allKeywords: async () => {
      const m = new Map<string, number>();
      for (const s of sheets.values()) if (s.group !== tree.trash) for (const k of s.keywords) m.set(k, (m.get(k) ?? 0) + 1);
      return [...m].map(([name, count]) => ({ name, count }));
    },
    renameKeyword: async (from, to) => {
      let n = 0;
      for (const s of sheets.values())
        if (s.keywords.includes(from)) {
          s.keywords = [...new Set(s.keywords.map((k) => (k === from ? to.trim() : k)))];
          n++;
        }
      return n;
    },
    deleteKeyword: async (name) => {
      let n = 0;
      for (const s of sheets.values())
        if (s.keywords.includes(name)) {
          s.keywords = s.keywords.filter((k) => k !== name);
          n++;
        }
      return n;
    },
    aiSetKey: async () => {
      throw new Error("미리보기에서는 연결 열쇠를 저장할 수 없습니다");
    },
    aiDeleteKey: async () => {},
    aiTool: async () => {
      throw new Error("미리보기에서는 쓰기 도구를 쓸 수 없습니다");
    },
    aiProofread: async () => [],
    moveSheet: async (p, g) => {
      get(p).group = g;
      return p;
    },
    placeSheet: async (p, g, before) => {
      const s = get(p);
      s.group = g;
      const sib = [...sheets.values()]
        .filter((x) => x.group === g && x !== s)
        .sort((a, b) => a.order - b.order);
      const i = before ? sib.findIndex((x) => x.path === before) : -1;
      const idx = i < 0 ? sib.length : i;
      const prev = idx > 0 ? sib[idx - 1].order : (sib[0]?.order ?? 0) - 2;
      const next = idx < sib.length ? sib[idx].order : prev + 2;
      s.order = (prev + next) / 2;
      return p;
    },
    placeGroup: async (p, parent, before) => {
      const lists: TreeNode[][] = [
        tree.groups,
        ...tree.projects.map((x) => x.groups),
      ];
      const walk = (l: TreeNode[]): TreeNode[] | null => {
        if (l.some((x) => x.path === p)) return l;
        for (const x of l) {
          const r = walk(x.children);
          if (r) return r;
        }
        return null;
      };
      const find = (l: TreeNode[]): TreeNode | null => {
        for (const x of l) {
          if (x.path === parent) return x;
          const r = find(x.children);
          if (r) return r;
        }
        return null;
      };
      const from = lists.map(walk).find(Boolean);
      if (!from) throw new Error("그룹을 찾을 수 없습니다");
      const node = from.splice(
        from.findIndex((x) => x.path === p),
        1,
      )[0];
      const to =
        parent === tree.notes
          ? tree.groups
          : (tree.projects.find((x) => x.main === parent)?.groups ??
            lists.map(find).find(Boolean)?.children);
      if (!to) throw new Error("그 자리에는 그룹을 둘 수 없습니다");
      const i = before ? to.findIndex((x) => x.path === before) : -1;
      to.splice(i < 0 ? to.length : i, 0, node);
      return p;
    },
    setFlags: async (p, f) => {
      const s = get(p);
      if (f.material !== undefined) s.material = f.material;
      if (f.favorite !== undefined) s.favorite = f.favorite;
      if (f.keywords) s.keywords = f.keywords;
      return row(s);
    },
    quickOpen: async (q) =>
      [...sheets.values()]
        .filter((s) => s.group !== tree.trash)
        .map(row)
        .filter((r) => r.title.includes(q) || !q)
        .map((r) => ({
          path: r.path,
          title: r.title,
          snippet: r.preview,
          score: 1,
        })),
    search: async (q) =>
      [...sheets.values()]
        .filter((s) => s.group !== tree.trash && q && s.text.includes(q))
        .map(row)
        .map((r) => ({
          path: r.path,
          title: r.title,
          snippet: r.preview,
          score: 1,
        })),
    exportSheets: async (paths) => paths.map((p) => get(p).text).join("\n\n"),
    exportFile: async () => false,
    exportStyles: async () => [...MEMO_STYLES, ...memStyles],
    saveExportStyle: async (s) => {
      const t = {
        ...s,
        id: s.builtin || !s.id ? `st${++n}` : s.id,
        builtin: false,
      };
      memStyles.splice(
        0,
        memStyles.length,
        ...memStyles.filter((x) => x.id !== t.id),
        t,
      );
      return t;
    },
    deleteExportStyle: async (id) => {
      memStyles.splice(
        0,
        memStyles.length,
        ...memStyles.filter((x) => x.id !== id),
      );
    },
    styleCss: async (s, scope) =>
      `${scope}{font-family:${s.font === "sans" ? "sans-serif" : s.font === "mono" ? "monospace" : "serif"};font-size:${s.size}pt;line-height:${s.lineHeight};text-align:${s.justify ? "justify" : "left"}}${scope} p{margin:0 0 ${s.paraGap}em;text-indent:${s.indent}em}${scope} h1,${scope} h2{text-align:${s.centerHeadings ? "center" : "left"}}`,
    printHtml: async (html) => {
      setPrintStyle("");
      fillPrintRoot("", (p) => p);
      await renderPages(html, "@page{size:210mm 297mm;margin:25mm;@bottom-center{content:counter(page)}}", pagedRoot());
      window.print();
    },
    pageCss: async () => "@page{size:210mm 297mm;margin:25mm;@bottom-center{content:counter(page)}}",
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
      return {
        goal: g,
        current,
        target: g.target,
        ratio,
        state: ratio >= 1 ? "met" : "below",
        dailyLeft: null,
      };
    },
    splitSheet: async (p, at) => {
      const s = get(p);
      const tail = s.text.slice(at).replace(/^\n+/, "");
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
      throw new Error("미리보기에서는 파일을 만들 수 없습니다");
    },
    trashFile: async (p) => p,
    openFile: async (p) => p,
    closeFile: async () => {},
    exportTemp: async () => "/tmp/글.md",
    shareTargets: async () => [],
    sharePerform: async () => {},
    shareMail: async () => {},
    dragGrab: async () => ({ files: [], urls: [], types: [] }),
    fetchImage: async () => {
      throw new Error("맥 앱에서만 됩니다");
    },
    sharePicker: async () => {
      throw new Error("공유 메뉴는 맥 앱에서만 됩니다");
    },
    shareProject: async () => {
      throw new Error("공유 메뉴는 맥 앱에서만 됩니다");
    },
    openWithApps: async () => [],
    openWith: async () => {},
    openedRows: async () => [],
    importToInbox: async () => row(add(tree.inbox, "")),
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
        .filter((s) =>
          id === "builtin:favorites"
            ? s.favorite
            : id === "builtin:recent"
              ? true
              : (filters.get(id)?.rules ?? []).some(
                  (r) => r.t === "text" && s.text.includes(r.query),
                ),
        )
        .map(row),
    openUrl: async (u) => void window.open(u, "_blank"),
    fileSrc: (p) => p,
    sheetExtras: async (p) => ex(p),
    addNote: async (p, text) => (
      ex(p).notes.push({ id: `n${++n}`, text, created: now() }),
      ex(p)
    ),
    updateNote: async (p, id, text) => (
      ex(p).notes.forEach((x) => x.id === id && (x.text = text)),
      ex(p)
    ),
    deleteNote: async (p, id) => (
      (ex(p).notes = ex(p).notes.filter((x) => x.id !== id)),
      ex(p)
    ),
    addBookmark: async (p, label, anchor) => (
      ex(p).bookmarks.some((b) => b.anchor === anchor) ||
        ex(p).bookmarks.push({ id: `b${++n}`, label, anchor }),
      ex(p)
    ),
    deleteBookmark: async (p, id) => (
      (ex(p).bookmarks = ex(p).bookmarks.filter((x) => x.id !== id)),
      ex(p)
    ),
    setCreated: async (p, when) =>
      void (get(p).created = when.length === 10 ? `${when}T00:00:00Z` : when),
    attachFiles: async (p) => ex(p),
    detachFile: async (p) => ex(p),
    pickAnyFiles: async () => [],
    saveImage: async (_p, name, data) => URL.createObjectURL(data) || name,
    copyImage: async (_p, src) => src,
    backlinks: async (p) => {
      const me = sheets.get(p);
      return me
        ? [...sheets.values()]
            .filter(
              (s) =>
                s.path !== p && s.text.includes(`geulbang://sheet/${me.id}`),
            )
            .map(row)
            .map((r) => ({
              path: r.path,
              title: r.title,
              snippet: r.preview,
              score: 0,
            }))
        : [];
    },
    resolveLink: async (_f, url) =>
      [...sheets.values()].find((s) => url === `geulbang://sheet/${s.id}`)
        ?.path ?? null,
    projectStats: async (proj) => {
      const ts = [...sheets.values()]
        .filter((s) => s.group.startsWith(`${proj}/main`) && !s.material)
        .map((s) => s.text);
      const chars = ts.reduce((a, t) => a + [...t].length, 0);
      const g = goals.get(proj) ?? null;
      return {
        sheets: ts.length,
        chars,
        charsNoSpace: chars,
        words: ts.join(" ").split(/\s+/).filter(Boolean).length,
        manuscriptPages: Math.ceil(chars / 200),
        readingSeconds: Math.round((chars / 500) * 60),
        goal: g
          ? {
              goal: g,
              current: chars,
              target: g.target,
              ratio: chars / g.target,
              state: chars >= g.target ? "met" : "below",
              dailyLeft: null,
            }
          : null,
      };
    },
    setProjectGoal: async (proj, g) => {
      goals.set(proj, g);
      return memo.projectStats(proj);
    },
    writingHistory: async (days) =>
      Array.from({ length: days }, (_, i) => {
        const d = new Date(Date.now() - (days - 1 - i) * 86400000);
        return {
          date: d.toISOString().slice(0, 10),
          count: i === days - 1 ? 0 : Math.round(Math.abs(Math.sin(i)) * 800),
        };
      }),
    openPath: async () => {},
    publishAccounts: async () => [...pubAccounts],
    saveAccount: async (a) => {
      const b = {
        ...a,
        id: a.id || `a${++n}`,
        name: a.name || a.url || "micro.blog",
      };
      pubAccounts.splice(
        0,
        pubAccounts.length,
        ...pubAccounts.filter((x) => x.id !== b.id),
        b,
      );
      return b;
    },
    deleteAccount: async (id) => {
      pubAccounts.splice(
        0,
        pubAccounts.length,
        ...pubAccounts.filter((x) => x.id !== id),
      );
    },
    verifyAccount: async () => "미리보기에서는 연결하지 않습니다",
    publish: async () => {
      throw new Error("미리보기에서는 발행할 수 없습니다");
    },
    openPreviousVersions: async () => {},
    runningReadonly: async () => false,
    takeOpenedFiles: async () => [],
    emptyTrash: async () => {
      const gone = [...sheets.values()].filter((s) => s.group === tree.trash);
      gone.forEach((s) => sheets.delete(s.path));
      return gone.length;
    },
    duplicateSheet: async (p) => row(add(get(p).group, get(p).text)),
    projectExportStyle: async () => null,
    setProjectExportStyle: async () => {},
    backupNow: async () => {},
    openBackups: async () => {},
    installedFonts: async () => [
      { label: "Georgia", family: "Georgia" },
      { label: "Times New Roman", family: "Times New Roman" },
    ],
    setProjectLook: async () => {},
    renameProject: async (proj, name) => {
      const p = tree.projects.find((x) => x.path === proj);
      if (p) p.name = name;
    },
    setProjectArchived: async (proj, a) => {
      const p = tree.projects.find((x) => x.path === proj);
      if (p) p.archived = a;
    },
    templates: async (proj) =>
      [...sheets.values()]
        .filter((s) => s.group === `${proj}/templates`)
        .map(row),
    newFromTemplate: async (tpl, group) =>
      row(
        add(
          group,
          get(tpl).text.replace(
            "{{날짜}}",
            new Date().toISOString().slice(0, 10),
          ),
        ),
      ),
    appVersion: async () => "미리보기",
    checkUpdate: async () => ({
      current: "미리보기",
      latest: null,
      available: false,
      notes: "",
      assetUrl: null,
      shaUrl: null,
    }),
    installUpdate: async () => {},
    mergeSheets: async (paths) => {
      const [first, ...rest] = paths.map(get);
      first.text = [
        first.text.trimEnd(),
        ...rest.map((r) => r.text.trimStart()),
      ].join("\n\n");
      rest.forEach((r) => (r.group = tree.trash));
      return row(first);
    },
  };
  return memo;
}

export const api: Api = inTauri ? tauriApi : memoryApi();
