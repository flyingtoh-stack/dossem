// 글방 v2 화면 — Ulysses와 같은 배치: 라이브러리 │ 시트 목록 │ 에디터 │ 대시보드.
// 아직 동작하지 않는 기능은 보라색 점선(‘준비 중’)으로 보이고, 누르면 어느 단계에서 만들지 알려 준다.
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { DEFAULT_MARKS, type MarkSet } from "./rich";
import {
  KeywordManager,
  HelpDialog,
  ThemeSettings,
  ToolbarSettings,
  THEMES,
  BackupDialog,
  FontPop,
  ParaMenu,
  applyTheme,
  type ThemeColors,
} from "./Manage";
import { ExportPreview } from "./ExportPreview";
import { WritingTools, ProofPanel, AiKeySettings } from "./Writing";
import { beginDrag, dragJustEnded, type DropResult } from "./drag";
import {
  api,
  inTauri,
  isTextFile,
  FAVORITES_FILTER,
  RECENT_FILTER,
  SHEET_LINK,
  type ExportStyle,
  type Extras,
  type ProjectStats,
  type Filter,
  type FilterRule,
  type Goal,
  type GoalView,
  type PublishRecord,
  type LibraryTree,
  type SheetRow,
  type TreeNode,
  type ProjectView,
  type UpdateInfo,
} from "./api";
import { Editor, type EditorHandle, type EditorPrefs } from "./Editor";
import { Palette, MARKUPS } from "./Palette";
import {
  rowCells,
  statsOf,
  TABLE_TEMPLATE,
  type Line,
  type Stats,
} from "./markup";
import { DialogHost, ask, confirmAsk } from "./Dialog";
import { PublishPanel, AccountSettings } from "./Publish";
import { StyleEditor } from "./StyleEditor";
import { Ico, colorOf } from "./Icons";
import { GroupDialog, type GroupDraft } from "./GroupDialog";
import {
  AttachBox,
  BacklinksBox,
  BookmarksBox,
  CreatedEdit,
  HistoryChart,
  GoalPop,
  NotesBox,
} from "./Extras";

type Panes = 3 | 2 | 1;
type Place =
  | {
      kind: "group";
      path: string;
      name: string;
      deep?: boolean;
      multi?: string[];
      /** 즐겨찾기만 (프로젝트 즐겨찾기) */
      fav?: boolean;
    }
  | { kind: "trash"; path: string; name: string }
  /** Ulysses ‘파일 열기’: 따로 연 .md 파일들 */
  | { kind: "opened"; path: string; name: string }
  | { kind: "external"; path: string; name: string; deep?: boolean }
  | { kind: "filter"; path: string; name: string };

/** 초 → ‘3분 20초’ */
function fmtSecs(t: number): string {
  const m = Math.floor(t / 60);
  const sec = t % 60;
  return m ? `${m}분${sec ? ` ${sec}초` : ""}` : `${sec}초`;
}

/** 공용 오른쪽 클릭 메뉴 한 줄 (label 없으면 구분선) */
type MenuItem = { label?: string; run?: () => unknown; danger?: boolean; off?: boolean; key?: string };

/** ‘파일 열기’ 자리 표시 */
const OPENED = "opened:";

/** 새 창에서 연 시트 (없으면 주 창) */
const SOLO = new URLSearchParams(location.search).get("sheet");

const PREFS_KEY = "gb.prefs.v1";
interface Prefs extends EditorPrefs {
  fontSize: number;
  lineHeight: number;
  previewLines: number;
  libW: number;
  listW: number;
  dashW: number;
  lineWidth: number;
  theme: "system" | "light" | "dark";
  counter: "chars" | "words" | "pages";
  dashParts: Record<string, boolean>;
  /** serif·sans·mono, 또는 설치된 글꼴 `sys:가족이름` */
  font: string;
  paraSpace: number;
  indent: number;
  caret: number;
  autoHideToolbar: boolean;
  imagePreview: boolean;
  themeName?: string;
  customTheme?: ThemeColors | null;
  /** 도구 막대에서 숨긴 단추 */
  hiddenTools?: string[];
  sectionOrder?: string[];
  /** 어두운 테마에서도 에디터는 밝게 */
  editorLight?: boolean;
  /** 그림 미리보기 높이(줄 수, 0이면 제한 없음)·흑백 */
  imgLines?: number;
  imgGray?: boolean;
  /** 반투명 사이드바 (맥) */
  vibrant?: boolean;
  /** 타자기 모드 끔 (켜면 강조·고정 스크롤 설정대로) */
  typewriterOff?: boolean;
  /** 제목 크기 (Ulysses 테마의 S~4XL) */
  headingSize?: HeadingSize;
  /** 제목 글꼴 (비우면 본문과 같게) */
  headingFont?: string;
  /** 0.20.4 크기 맞춤을 한 번 했는가 */
  sized2004?: boolean;
  uly2008?: boolean;
  lw2012?: boolean;
  dim2005?: boolean;
}
type HeadingSize = "S" | "M" | "L" | "XL" | "2XL" | "3XL" | "4XL" | "5XL";
/** 제목 1 크기 배수 (2·3·4~6 단계는 차례로 작게) */
const HEADING_SCALE: Record<HeadingSize, number> = { S: 1.25, M: 1.45, L: 1.7, XL: 1.95, "2XL": 2.2, "3XL": 2.5, "4XL": 2.8, "5XL": 3.45 };
const DEFAULT_PREFS: Prefs = {
  highlight: "off",
  marker: false,
  fixed: "off",
  fontSize: 15,
  lineHeight: 1.8,
  previewLines: 2,
  libW: 220,
  listW: 280,
  dashW: 270,
  lineWidth: 38,
  theme: "system",
  counter: "chars",
  dashParts: {
    progress: true,
    dates: false,
    keywords: true,
    outline: true,
    links: true,
    footnotes: true,
    media: true,
    annotations: true,
  },
  font: "serif",
  paraSpace: 0,
  indent: 0,
  caret: 2,
  autoHideToolbar: true,
  imagePreview: true,
  pasteMd: true,
  marks: DEFAULT_MARKS,
  themeName: "default",
  customTheme: null,
  hiddenTools: [],
};
const FONTS = {
  serif: "'Noto Serif KR', 'AppleMyungjo', 'Nanum Myeongjo', serif",
  sans: "-apple-system, 'Apple SD Gothic Neo', 'Pretendard', 'Noto Sans KR', sans-serif",
  mono: "ui-monospace, 'SF Mono', Menlo, 'D2Coding', monospace",
  /** 경기천년체 — 앱에 들어 있음 (styles.css @font-face) */
  ggbatang: "'GyeonggiBatang', '경기천년바탕', 'Noto Serif KR', 'AppleMyungjo', serif",
  ggtitle: "'GyeonggiTitleM', '경기천년제목', -apple-system, 'Apple SD Gothic Neo', sans-serif",
};

/** 글꼴 설정 → CSS (설치된 글꼴이면 그 글꼴 먼저, 없으면 명조로) */
function fontCss(f: string): string {
  if (f.startsWith("sys:"))
    return `"${f.slice(4).replace(/"/g, "")}", ${FONTS.serif}`;
  return FONTS[f as keyof typeof FONTS] ?? FONTS.serif;
}

function loadPrefs(): Prefs {
  try {
    const v = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}");
    // 0.20.4: 도쌤 요청 — 본문 13, 제목은 고딕 굵게·크게(Ulysses 참조 크기)로 한 번 맞춤
    // 0.20.5: 강조(흐리게)가 모르게 켜져 글이 안 보이던 것 — 한 번 끔 (필요하면 다시 켜기)
    if (!v.dim2005) {
      v.highlight = "off";
      v.dim2005 = true;
    }
    // 0.20.12: 도쌤 요청 — 행 폭이 넓어 글이 한쪽으로 쏠려 보이던 것, 한 번 기본(38em)으로
    if (!v.lw2012) {
      if (v.lineWidth && v.lineWidth > 44) v.lineWidth = 38;
      v.lw2012 = true;
    }
    // 0.20.8: 도쌤 요청 — Ulysses 화면을 재서 본문 크기(15)·줄 간격(1.8)·문단 간격(0)·제목 크기(5XL)를 한 번 맞춤
    if (!v.uly2008) {
      if (!v.fontSize || v.fontSize <= 13) v.fontSize = 15;
      v.lineHeight = 1.8;
      v.paraSpace = 0;
      v.headingSize = "5XL";
      v.uly2008 = true;
      v.sized2004 = true;
    }
    if (!v.sized2004) {
      v.fontSize = 13;
      v.headingSize = v.headingSize && v.headingSize !== "XL" ? v.headingSize : "4XL";
      v.headingFont = v.headingFont || "sans";
      v.sized2004 = true;
    }
    return {
      ...DEFAULT_PREFS,
      ...v,
      dashParts: { ...DEFAULT_PREFS.dashParts, ...(v.dashParts ?? {}) },
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

/** 준비 중 기능 → 만들 단계 */
const TODO_STAGE: Record<string, string> = {
  "쓰기 도구(AI)": "M7 교정·AI",
  "iCloud 동기화": "M8 동기화·iPad",
};

function fmtDate(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const today = new Date();
  return d.toDateString() === today.toDateString()
    ? d.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString("ko-KR", { month: "long", day: "numeric" });
}
const mmss = (sec: number) =>
  sec < 60 ? `${sec}초` : `${Math.round(sec / 60)}분`;

export function App() {
  const [tree, setTree] = useState<LibraryTree | null>(null);
  const [ext, setExt] = useState<TreeNode[]>([]);
  const [place, setPlace] = useState<Place | null>(null);
  const [project, setProject] = useState<ProjectView | null>(null);
  const [rows, setRows] = useState<SheetRow[]>([]);
  const [current, setCurrent] = useState<{ path: string; text: string } | null>(
    null,
  );
  const [panes, setPanes] = useState<Panes>(SOLO ? 1 : 3);
  const [dash, setDash] = useState(false);
  const [dashTab, setDashTab] = useState<
    "overview" | "progress" | "outline" | "media" | "notes" | "proof"
  >("overview");
  /** 쓰기 도구 창 · 연결 열쇠가 있는지 (모르면 null) */
  const [aiOpen, setAiOpen] = useState(false);
  /** 키워드 관리자 · 도움말(단축키만) 창 */
  const [kwOpen, setKwOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState<null | "all" | "keys">(null);
  const [bkOpen, setBkOpen] = useState(false);
  /** 설정 창 탭 */
  const [sTab, setSTab] = useState<"general" | "library" | "editor" | "look" | "markup" | "ai" | "accounts" | "backup">("editor");
  /** 내보내기 창: 형식·범위 */
  const [exFormat, setExFormat] = useState<"pdf" | "docx" | "epub" | "rtf" | "html" | "md" | "textpack" | "txt">(() => {
    try {
      const v = localStorage.getItem("gb.exFormat") ?? "";
      return (["pdf", "docx", "epub", "rtf", "html", "md", "textpack", "txt"].includes(v) ? v : "pdf") as "pdf";
    } catch {
      return "pdf";
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("gb.exFormat", exFormat);
    } catch {
      /* 괜찮음 */
    }
  }, [exFormat]);
  const [exScope, setExScope] = useState<"sheet" | "group">("sheet");
  /** ePub 표지 그림 */
  const [cover, setCover] = useState("");
  const [aiKey, setAiKey] = useState<boolean | null>(null);
  useEffect(() => {
    void api
      .aiHasKey()
      .then(setAiKey)
      .catch(() => setAiKey(false));
  }, []);
  const [dashMenu, setDashMenu] = useState(false);
  const [hideUI, setHideUI] = useState(false);
  const [stats, setStats] = useState<Stats | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [docText, setDocText] = useState("");
  const [cursor, setCursor] = useState(0);
  const [palette, setPalette] = useState<null | "open" | "search" | "markup">(
    null,
  );
  const [settings, setSettings] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  /** 내보내기: 간단(Ulysses식, 기본) ↔ 고급 */
  const [exAdv, setExAdv] = useState<boolean>(() => {
    try {
      return localStorage.getItem("gb.exAdv") === "1";
    } catch {
      return false;
    }
  });
  const setExAdvKeep = (v: boolean) => {
    setExAdv(v);
    try {
      localStorage.setItem("gb.exAdv", v ? "1" : "0");
    } catch {
      /* 저장소 못 씀 */
    }
  };
  const [exMore, setExMore] = useState(false);
  /** 공유: 임시로 내보낸 파일·공유 대상·열 앱 */
  const [share, setShare] = useState<null | { path: string; targets: { id: number; title: string }[]; apps: { name: string; path: string }[] }>(null);
  const [shareBusy, setShareBusy] = useState(false);
  const [openWithOpen, setOpenWithOpen] = useState(false);
  const [exStylePop, setExStylePop] = useState(false);
  /** 내보내기 창을 앱 창 가득 (초록 단추) */
  const [exZoom, setExZoom] = useState(false);
  // 내보내기 미리보기 밤(어둡게) — Ulysses처럼 쪽 자체를 어둡게 (기억)
  const [pvDark, setPvDarkRaw] = useState(() => {
    try {
      return localStorage.getItem("gb.pvDark") === "1";
    } catch {
      return false;
    }
  });
  const setPvDark = (f: (x: boolean) => boolean) =>
    setPvDarkRaw((x) => {
      const v = f(x);
      try {
        localStorage.setItem("gb.pvDark", v ? "1" : "0");
      } catch {
        /* 저장 못 해도 화면은 바뀜 */
      }
      return v;
    });
  /** 내보내기 창 위 발행 계정 탭 */
  const [pubAccounts, setPubAccounts] = useState<{ id: string; name: string }[]>([]);
  const [publishAccount, setPublishAccount] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (exportOpen) void api.publishAccounts().then(setPubAccounts).catch(() => setPubAccounts([]));
  }, [exportOpen]);
  // 내보내기 창을 열 때: 열린 시트가 없으면 그룹 전체로
  useEffect(() => {
    if (exportOpen) setExScope(current ? "sheet" : "group");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exportOpen]);
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  /** 굵게·기울임·하이라이트·지움 표시 (설정 › 마크업) */
  const mk: MarkSet = { ...DEFAULT_MARKS, ...prefs.marks };
  const [filter, setFilter] = useState("");
  const [filterOn, setFilterOn] = useState(false);
  /** 목록 안 찾기 범위 (Ulysses: 전체 ▾) */
  const [filterScope, setFilterScope] = useState<"all" | "title" | "text" | "keywords">("all");
  /** 목록 안 키워드 거르기 (꼬리표 단추) */
  const [filterKw, setFilterKw] = useState<string | null>(null);
  const [kwPop, setKwPop] = useState(false);
  /** 본문까지 찾은 결과 (경로) */
  const [textHits, setTextHits] = useState<Set<string> | null>(null);
  /** 공용 오른쪽 클릭 메뉴 (라이브러리 항목·에디터) */
  const [menu, setMenu] = useState<null | { x: number; y: number; items: MenuItem[] }>(null);
  const showMenu = (e: React.MouseEvent, items: MenuItem[]) => {
    e.preventDefault();
    e.stopPropagation();
    setMenu({ x: e.clientX, y: e.clientY, items });
  };
  /** 다른 그룹으로 옮길 시트들 (그룹 고르기 창) */
  const [movePick, setMovePick] = useState<string[] | null>(null);
  /** 목록 빈 곳 오른쪽 클릭 메뉴 (새 시트·정렬) */
  const [listCtx, setListCtx] = useState<{ x: number; y: number } | null>(null);
  const [toast, setToast] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [picked, setPicked] = useState<string[]>([]);
  const [goalView, setGoalView] = useState<GoalView | null>(null);
  const [version, setVersion] = useState("");
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  const [updating, setUpdating] = useState<"idle" | "checking" | "installing">(
    "idle",
  );
  const [sort, setSort] = useState<
    Record<string, "manual" | "modified" | "created" | "title">
  >(() => {
    try {
      return JSON.parse(localStorage.getItem("gb.sort.v1") ?? "{}");
    } catch {
      return {};
    }
  });
  const [filters, setFilters] = useState<Filter[]>([]);
  const [filterEdit, setFilterEdit] = useState<Filter | null>(null);
  const [hasSel, setHasSel] = useState(false);
  const [typing, setTyping] = useState(false);
  const [extras, setExtras] = useState<Extras | null>(null);
  const [docInfo, setDocInfo] = useState<{
    id: string;
    created: string;
    modified: string;
    published?: PublishRecord[];
  } | null>(null);
  const [projStats, setProjStats] = useState<ProjectStats | null>(null);
  /** 프로젝트 목표 팝업 (Ulysses: [목표] [역사]) */
  const [goalPop, setGoalPop] = useState<null | { tab: "goal" | "history"; edit?: boolean }>(null);
  const [projPop, setProjPop] = useState<null | "stats" | "history" | "menu">(
    null,
  );
  const [templates, setTemplates] = useState<SheetRow[]>([]);
  const [tplMenu, setTplMenu] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [goalOpen, setGoalOpen] = useState(false);
  const [gctx, setGctx] = useState<null | {
    x: number;
    y: number;
    node: TreeNode;
  }>(null);
  const [selStats, setSelStats] = useState<Stats | null>(null);
  /** ¶ 문단 메뉴 (열린 자리) */
  const [paraMenu, setParaMenu] = useState<{ x: number; y: number } | null>(null);
  /** 수정 모드 (고친 곳 표시) */
  const [revision, setRevision] = useState(false);
  /** 위쪽 카운터를 누르면 뜨는 통계 창 (Ulysses) */
  const [statPop, setStatPop] = useState(false);
  const [ctx, setCtx] = useState<null | {
    x: number;
    y: number;
    row: SheetRow;
  }>(null);
  const [groupDlg, setGroupDlg] = useState<
    | null
    | { mode: "new"; parent: string; draft: GroupDraft }
    | { mode: "edit"; path: string; draft: GroupDraft }
    | { mode: "project"; path: string; draft: GroupDraft }
  >(null);
  const [notice, setNotice] = useState("");
  const [undo, setUndo] = useState<{ paths: string[]; label: string } | null>(
    null,
  );
  const undoTimer = useRef(0);
  const listRef = useRef<HTMLDivElement>(null);
  const libRef = useRef<HTMLElement>(null);
  // 목록에서 고른 시트는 열어도 초점을 목록에 둔다 (⌫로 지우기·↑↓로 옮기기)
  const listFocusOpen = useRef(false);
  const [sysFonts, setSysFonts] = useState<
    { label: string; family: string }[] | null
  >(null);
  /** 도구 막대 글꼴 창 (열린 자리 x) */
  const [fontPop, setFontPop] = useState<number | null>(null);
  useEffect(() => {
    if ((settings || fontPop !== null) && !sysFonts)
      void api
        .installedFonts()
        .then(setSysFonts)
        .catch(() => setSysFonts([]));
  }, [settings, sysFonts, fontPop]);
  // 마크다운 폴더에서 펼친 하위 폴더 (처음엔 모두 접힘)
  const [openDirs, setOpenDirs] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem("gb.openDirs.v1") ?? "{}");
    } catch {
      return {};
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("gb.openDirs.v1", JSON.stringify(openDirs));
    } catch {
      /* 괜찮음 */
    }
  }, [openDirs]);
  const [styles, setStyles] = useState<ExportStyle[]>([]);
  const [styleId, setStyleId] = useState<string>(() => {
    try {
      // 0.20.8: 도쌤 요청 — 내보내기를 Ulysses 기본 PDF처럼 (고딕·검은 글씨) 한 번 맞춤
      if (!localStorage.getItem("gb.ex2008")) {
        localStorage.setItem("gb.ex2008", "1");
        localStorage.setItem("gb.exportStyle", "builtin:sans");
      }
      return localStorage.getItem("gb.exportStyle") ?? "builtin:sans";
    } catch {
      return "builtin:sans";
    }
  });
  const [styleEdit, setStyleEdit] = useState<ExportStyle | null>(null);
  const [author, setAuthor] = useState(() => {
    try {
      return localStorage.getItem("gb.author") ?? "";
    } catch {
      return "";
    }
  });
  // 프로젝트를 열고 내보내기를 열면 그 프로젝트가 기억한 스타일로
  useEffect(() => {
    if (exportOpen && project)
      void api.projectExportStyle(project.path).then((s) => s && setStyleId(s));
  }, [exportOpen, project]);
  const pickStyle = (id: string) => {
    setStyleId(id);
    if (project) void api.setProjectExportStyle(project.path, id);
  };
  /** 클립보드로: 서식 있는 글(HTML+글)·Markdown */
  const copyAs = async (
    kind: "rich" | "md" | "html",
    scope: "sheet" | "group",
  ) => {
    await editor.current?.flush();
    const paths =
      scope === "sheet" && current ? [current.path] : rows.map((r) => r.path);
    if (!paths.length) return say("복사할 시트가 없습니다");
    try {
      if (kind === "md")
        await navigator.clipboard.writeText(
          await api.exportSheets(paths, "md", "", styleId),
        );
      else {
        const html = await api.exportSheets(paths, "fragment", "", styleId);
        if (kind === "html") await navigator.clipboard.writeText(html);
        else {
          const text = await api.exportSheets(paths, "txt", "", styleId);
          await navigator.clipboard.write([
            new ClipboardItem({
              "text/html": new Blob([html], { type: "text/html" }),
              "text/plain": new Blob([text], { type: "text/plain" }),
            }),
          ]);
        }
      }
      say("복사했습니다 — 다른 앱에 붙여 넣으세요");
      setExportOpen(false);
    } catch (e) {
      say(`복사하지 못했습니다: ${e}`);
    }
  };
  useEffect(() => {
    if (exportOpen) void api.exportStyles().then(setStyles);
  }, [exportOpen]);
  useEffect(() => {
    try {
      localStorage.setItem("gb.exportStyle", styleId);
    } catch {
      /* 저장 못 해도 괜찮음 */
    }
  }, [styleId]);
  const back = useRef<string[]>([]);
  const fwd = useRef<string[]>([]);
  const editor = useRef<EditorHandle>(null);
  /** 나눈 편집 화면 (오른쪽) */
  const [side, setSide] = useState<{ path: string; text: string } | null>(null);
  const sideEditor = useRef<EditorHandle>(null);
  /** 붙여 보기: 여러 시트를 한 화면에 */
  const [glueDocs, setGlueDocs] = useState<{ path: string; text: string }[]>(
    [],
  );
  const glueRefs = useRef(new Map<string, EditorHandle | null>());
  const flushAll = async () => {
    await editor.current?.flush();
    await sideEditor.current?.flush();
    await Promise.all([...glueRefs.current.values()].map((h) => h?.flush()));
  };

  const say = (m: string) => {
    setToast(m);
    window.setTimeout(() => setToast(""), 2800);
  };
  const todo = (name: string) =>
    say(
      `‘${name}’은(는) 준비 중입니다 — ${TODO_STAGE[name] ?? "다음 단계"}에서 만듭니다`,
    );

  // 쓰는 동안 도구 막대 숨기기 → 마우스를 움직이면 다시
  useEffect(() => {
    if (!typing) return;
    const show = () => setTyping(false);
    window.addEventListener("mousemove", show, { once: true });
    return () => window.removeEventListener("mousemove", show);
  }, [typing]);

  // 어떤 오류든 화면 아래에 보이게 (Mac에서만 나는 문제를 찾기 위해)
  useEffect(() => {
    // 오류 위치(코드 줄)도 두세 줄 함께 — 다음에 원인을 바로 찾게
    const where = (err: unknown) => {
      const st = (err as Error | undefined)?.stack ?? "";
      const lines = st
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l && !/^(Error|RangeError|TypeError)/.test(l))
        .slice(0, 3)
        .map((l) => l.replace(/\(?(?:https?|tauri|asset):\/\/[^/]+\//g, "").replace(/\?[^:)]*/g, ""));
      return lines.length ? `\n  ↳ ${lines.join("\n  ↳ ")}` : "";
    };
    const onErr = (e: ErrorEvent) =>
      setErrors((x) => [...x.slice(-4), `${String(e.message || e.error)}${where(e.error)}`]);
    const onRej = (e: PromiseRejectionEvent) =>
      setErrors((x) => [...x.slice(-4), `${String(e.reason?.message ?? e.reason)}${where(e.reason)}`]);
    window.addEventListener("error", onErr);
    window.addEventListener("unhandledrejection", onRej);
    return () => {
      window.removeEventListener("error", onErr);
      window.removeEventListener("unhandledrejection", onRej);
    };
  }, []);

  useEffect(() => {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    // 테마: 고른 테마 색이 있으면 그것, 없으면 밝게·어둡게·시스템 따라
    const preset =
      prefs.themeName === "custom"
        ? (prefs.customTheme ?? null)
        : (THEMES[prefs.themeName ?? ""]?.c ?? null);
    const dark = applyTheme(preset);
    document.documentElement.dataset.theme =
      dark === null ? prefs.theme : dark ? "dark" : "light";
    document.documentElement.style.setProperty("--img-max", prefs.imgLines ? `calc(${prefs.imgLines} * var(--font-size) * var(--line-height, 1.85))` : "none");
    document.documentElement.classList.toggle("img-gray", !!prefs.imgGray);
    document.documentElement.classList.toggle("vibrant", !!prefs.vibrant && inTauri);
    document.documentElement.style.setProperty(
      "--font-size",
      `${prefs.fontSize}px`,
    );
    document.documentElement.style.setProperty(
      "--line-height",
      String(prefs.lineHeight),
    );
    document.documentElement.style.setProperty(
      "--preview-lines",
      String(prefs.previewLines),
    );
    document.documentElement.dataset.preview = String(prefs.previewLines);
    document.documentElement.style.setProperty("--lib-w", `${prefs.libW}px`);
    document.documentElement.style.setProperty("--list-w", `${prefs.listW}px`);
    document.documentElement.style.setProperty("--dash-w", `${prefs.dashW}px`);
    document.documentElement.style.setProperty(
      "--line-width",
      `${prefs.lineWidth}em`,
    );
    document.documentElement.style.setProperty(
      "--editor-font",
      fontCss(prefs.font),
    );
    document.documentElement.style.setProperty(
      "--para-space",
      `${prefs.paraSpace}em`,
    );
    {
      // 제목 크기·글꼴 (Ulysses: 테마에서 제목 크기 S~4XL)
      const f = HEADING_SCALE[prefs.headingSize ?? "4XL"];
      const st = document.documentElement.style;
      st.setProperty("--h1", `${f}em`);
      // Ulysses 화면을 재 보니 ## 제목 ≈ 본문 2배, # 제목 ≈ 3.4배
      st.setProperty("--h2", `${(1 + (f - 1) * 0.43).toFixed(3)}em`);
      st.setProperty("--h3", `${(1 + (f - 1) * 0.24).toFixed(3)}em`);
      st.setProperty("--h4", `${(1 + (f - 1) * 0.1).toFixed(3)}em`);
      st.setProperty("--heading-font", prefs.headingFont ? fontCss(prefs.headingFont) : "inherit");
    }
    document.documentElement.style.setProperty("--indent", `${prefs.indent}em`);
    document.documentElement.style.setProperty("--caret", `${prefs.caret}px`);
  }, [prefs]);

  const reloadTree = useCallback(async () => {
    const [t, x, f] = await Promise.all([
      api.libraryTree(),
      api.externalTree(),
      api.listFilters(),
    ]);
    setTree(t);
    setExt(x);
    setFilters(f);
    return t;
  }, []);

  const reloadRows = useCallback(
    async (p: Place | null = place) => {
      if (!p) return;
      const list =
        p.kind === "group" && p.multi
          ? (
              await Promise.all(p.multi.map((g) => api.listSheets(g, false)))
            ).flat()
          : p.kind === "external"
            ? await api.listFiles(p.path, !!p.deep)
            : p.kind === "filter"
              ? await api.runFilter(p.path)
              : p.kind === "opened"
                ? await api.openedRows()
                : await api.listSheets(p.path, p.kind === "group" && !!p.deep);
      setRows(p.kind === "group" && p.fav ? list.filter((r) => r.favorite) : list);
    },
    [place],
  );

  // 사이드바·시트 목록에서 WebKit 자체 끌기(HTML 끌어 놓기)가 시작되지 않게 — 우리 끌어 옮기기만
  useEffect(() => {
    const f = (e: DragEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.(".lib, .list")) e.preventDefault();
    };
    document.addEventListener("dragstart", f);
    return () => document.removeEventListener("dragstart", f);
  }, []);

  // 웹 기본 오른쪽 클릭 메뉴(뒤로·새로고침·요소 검사)는 띄우지 않는다 — 입력칸만 맥 기본 메뉴
  useEffect(() => {
    const f = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select")) return;
      e.preventDefault();
    };
    document.addEventListener("contextmenu", f);
    return () => document.removeEventListener("contextmenu", f);
  }, []);

  // 첫 화면: 문서함 + 버전 + 업데이트 확인(조용히)
  useEffect(() => {
    void reloadTree().then((t) =>
      setPlace({ kind: "group", path: t.inbox, name: "문서함" }),
    );
    void api.appVersion().then(setVersion);
    if (SOLO) {
      // 새 창: 그 시트 하나만
      void api
        .loadSheet(SOLO)
        .then((d) => setCurrent({ path: d.path, text: d.text }))
        .catch((e) => setNotice(`시트를 열 수 없습니다: ${e}`));
      return;
    }
    // 나눈 편집 화면 되살리기
    try {
      const sp = localStorage.getItem("gb.side");
      if (sp)
        void api
          .loadSheet(sp)
          .then((d) => setSide({ path: d.path, text: d.text }))
          .catch(() => localStorage.removeItem("gb.side"));
    } catch {
      /* 저장소 못 씀 */
    }
    void api.runningReadonly().then((ro) => {
      if (ro)
        setNotice(
          "지금 글방이 .dmg 안이나 맥의 임시 자리에서 실행 중이라 업데이트할 수 없습니다. 앱을 종료하고 Finder에서 「글방 v2」를 ‘응용 프로그램’ 폴더로 끌어 넣은 뒤 거기서 여세요. (업데이트 단추를 누르면 응용 프로그램 폴더에 새로 설치해 줍니다)",
        );
    });
    if (inTauri)
      void api
        .checkUpdate()
        .then(setUpdate)
        .catch(() => {});
  }, [reloadTree]);

  useEffect(() => {
    void reloadRows();
  }, [reloadRows]);

  const open = async (path: string, fromHistory = false) => {
    await flushAll();
    if (side?.path === path) closeSide();
    const d = await api.loadSheet(path);
    if (!fromHistory && current && current.path !== path) {
      back.current.push(current.path);
      fwd.current = [];
    }
    setCurrent({ path: d.path, text: d.text });
    setDocInfo({
      id: d.info.id,
      created: d.info.created,
      modified: d.info.modified,
      published: d.info.published,
    });
  };

  /** 옆에 열기 (나눈 편집 화면) */
  const openSide = async (path: string) => {
    if (current?.path === path)
      return say("이미 왼쪽 편집 화면에 열려 있습니다");
    await flushAll();
    try {
      const d = await api.loadSheet(path);
      setSide({ path: d.path, text: d.text });
      try {
        localStorage.setItem("gb.side", d.path);
      } catch {
        /* 저장소 못 씀 */
      }
    } catch (e) {
      say(`열 수 없습니다: ${e}`);
    }
  };
  function closeSide() {
    setSide(null);
    try {
      localStorage.removeItem("gb.side");
    } catch {
      /* 저장소 못 씀 */
    }
  }
  /** 왼쪽·오른쪽 바꾸기 */
  const swapSide = async () => {
    if (!side || !current) return;
    await flushAll();
    const left = current.path;
    const right = side.path;
    const [l, r] = await Promise.all([
      api.loadSheet(right),
      api.loadSheet(left),
    ]);
    setCurrent({ path: l.path, text: l.text });
    setDocInfo({
      id: l.info.id,
      created: l.info.created,
      modified: l.info.modified,
    });
    setSide({ path: r.path, text: r.text });
    try {
      localStorage.setItem("gb.side", r.path);
    } catch {
      /* 저장소 못 씀 */
    }
  };

  /** 새 창에서 열기 */
  const openWindow = async (path: string) => {
    await flushAll();
    const url = `index.html?sheet=${encodeURIComponent(path)}`;
    if (!inTauri) return void window.open(url, "_blank");
    const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
    const w = new WebviewWindow(`sheet-${Date.now()}`, {
      url,
      title: rows.find((r) => r.path === path)?.title || "글방 v2",
      width: 860,
      height: 780,
      minWidth: 420,
      minHeight: 360,
      titleBarStyle: "overlay",
      hiddenTitle: true,
    });
    void w.once("tauri://error", (e) =>
      say(`새 창을 열지 못했습니다: ${JSON.stringify(e.payload)}`),
    );
  };

  const goBack = () => {
    const p = back.current.pop();
    if (!p || !current) return;
    fwd.current.push(current.path);
    void open(p, true);
  };
  const goFwd = () => {
    const p = fwd.current.pop();
    if (!p || !current) return;
    back.current.push(current.path);
    void open(p, true);
  };

  const openExternalFile = async (file: string) => {
    try {
      await api.openFile(file);
      // Ulysses처럼: 라이브러리 맨 위 ‘파일 열기’를 고르고 그 목록에 이 파일이 보이게 (프로젝트 안에 있었으면 밖으로)
      setProject(null);
      const p: Place = { kind: "opened", path: OPENED, name: "파일 열기" };
      setPlace(p);
      await reloadRows(p);
      await open(file);
    } catch (e) {
      say(String(e));
    }
  };

  // Finder에서 연 .md 파일 → 그 자리에서 열기
  const openExtRef = useRef(openExternalFile);
  openExtRef.current = openExternalFile;
  useEffect(() => {
    if (!inTauri || SOLO) return;
    let off: (() => void) | undefined;
    // Finder에서 연 파일: 앱이 켜지면서 온 것도 놓치지 않게 ‘가져가기’로 받는다
    const take = async () => {
      const files = await api.takeOpenedFiles().catch(() => [] as string[]);
      const last = files[files.length - 1];
      if (last) await openExtRef.current(last);
    };
    void import("@tauri-apps/api/event").then(({ listen }) =>
      listen("file-opened", () => void take()).then((f) => {
        off = f;
        void take();
      }),
    );
    return () => off?.();
  }, []);

  const save = useCallback(async (path: string, text: string) => {
    try {
      const r = await api.saveSheet(path, text);
      setRows((rs) => rs.map((x) => (x.path === r.path ? r : x)));
    } catch (e) {
      say(`저장하지 못했습니다: ${e}`);
    }
  }, []);

  const newSheet = async () => {
    if (place?.kind === "opened" && tree) {
      // 파일 열기에서 ⌘N → 문서함에 새 시트
      const p: Place = { kind: "group", path: tree.inbox, name: "문서함" };
      setPlace(p);
      await editor.current?.flush();
      const r = await api.newSheet(tree.inbox);
      await reloadRows(p);
      void reloadTree();
      if (current) back.current.push(current.path);
      setCurrent({ path: r.path, text: "" });
      setDocInfo({ id: r.id, created: r.created, modified: r.modified });
      return;
    }
    if (!place || place.kind === "trash" || place.kind === "filter")
      return say(
        "그룹을 먼저 고르세요 (필터·휴지통에는 새 시트를 만들 수 없음)",
      );
    await editor.current?.flush();
    try {
      const r =
        place.kind === "external"
          ? await api.newFile(place.path)
          : await api.newSheet(place.path);
      setRows((rs) => [r, ...rs]);
      void reloadTree();
      if (current) back.current.push(current.path);
      setCurrent({ path: r.path, text: "" });
      setDocInfo({ id: r.id, created: r.created, modified: r.modified });
    } catch (e) {
      say(String(e));
    }
  };

  const newGroup = (parent?: string) => {
    if (!tree) return;
    setGroupDlg({
      mode: "new",
      parent: parent ?? (project ? project.main : tree.notes),
      draft: { name: "새로운 그룹", color: null, icon: "sheets" },
    });
  };

  const editGroup = (n: TreeNode) =>
    setGroupDlg({
      mode: "edit",
      path: n.path,
      draft: { name: n.name, color: n.color ?? null, icon: n.icon ?? "sheets" },
    });

  const finishGroup = async (g: GroupDraft) => {
    const d = groupDlg;
    setGroupDlg(null);
    if (!d) return;
    try {
      if (d.mode === "new")
        await api.newGroup(d.parent, g.name, g.icon, g.color);
      else if (d.mode === "project")
        await api.setProjectLook(d.path, g.name, g.icon, g.color);
      else await api.updateGroup(d.path, g.name, g.icon, g.color);
      const t = await reloadTree();
      if (project)
        setProject(t.projects.find((p) => p.path === project.path) ?? null);
      if (d.mode === "edit" && place?.path === d.path)
        setPlace({ ...place, name: g.name });
    } catch (e) {
      say(String(e));
    }
  };

  const newProject = async () => {
    const name = await ask("새 프로젝트 이름");
    if (!name?.trim()) return;
    await api.newProject(name);
    await reloadTree();
  };

  const addFolder = async () => {
    const f = await api.pickFolder();
    if (!f) return;
    await api.addExternal(f);
    await reloadTree();
    setPlace({ kind: "external", path: f, name: f.split(/[/\\]/).pop() ?? f });
    say("폴더를 붙였습니다 — 안의 .md 파일을 그 자리에서 고칩니다");
  };

  const openFiles = async () => {
    let fs: string[] = [];
    try {
      fs = await api.pickFiles();
    } catch (e) {
      return say(`파일 고르는 창을 열지 못했습니다: ${e}`);
    }
    // 여러 개를 골라도 모두 ‘파일 열기’에 넣고 첫 파일을 연다
    for (const f of fs.slice(1).reverse()) await api.openFile(f).catch(() => "");
    if (fs.length) await openExternalFile(fs[0]);
  };

  const saveFilter = async (f: Filter) => {
    try {
      const saved = await api.saveFilter(f);
      setFilterEdit(null);
      await reloadTree();
      pick({ kind: "filter", path: saved.id, name: saved.name });
      await reloadRows({ kind: "filter", path: saved.id, name: saved.name });
    } catch (e) {
      say(String(e));
    }
  };

  const deleteFilter = async (id: string) => {
    if (!(await confirmAsk("이 필터를 지울까요? (시트는 그대로 남습니다)")))
      return;
    await api.deleteFilter(id);
    await reloadTree();
    if (tree) pick({ kind: "group", path: tree.inbox, name: "문서함" });
  };

  const newSubfolder = async (parent: string) => {
    const name = await ask("새 폴더 이름");
    if (!name?.trim()) return;
    try {
      await api.newFolder(parent, name);
      await reloadTree();
    } catch (e) {
      say(String(e));
    }
  };

  const detachFolder = async (folder: string) => {
    if (
      !(await confirmAsk(
        "사이드바에서 이 폴더를 뺄까요? (폴더와 파일은 그대로 남습니다)",
      ))
    )
      return;
    await api.removeExternal(folder);
    await reloadTree();
    if (tree) pick({ kind: "group", path: tree.inbox, name: "문서함" });
  };

  const imageSrc = (raw: string): string | null => {
    if (!prefs.imagePreview || !current) return null;
    if (/^(https?:|data:)/.test(raw)) return raw;
    const base = isTextFile(current.path)
      ? current.path.replace(/[/\\][^/\\]+$/, "")
      : current.path;
    const abs = raw.startsWith("/") ? raw : `${base}/${decodeURI(raw)}`;
    return api.fileSrc(abs);
  };

  /** 휴지통으로 (여러 개 가능). 아래에 ‘되돌리기’ 알림 */
  const deleteSheets = async (paths: string[]) => {
    if (!paths.length || place?.kind === "trash") return;
    // ‘파일 열기’에서는 파일을 지우지 않고 목록에서만 뺀다 (Ulysses ✕)
    if (place?.kind === "opened") {
      for (const p of paths) await api.closeFile(p);
      if (current && paths.includes(current.path)) setCurrent(null);
      setPicked([]);
      await reloadRows();
      return say(paths.length > 1 ? `${paths.length}개를 ‘파일 열기’에서 뺐습니다 (파일은 그대로)` : "‘파일 열기’에서 뺐습니다 (파일은 그대로)");
    }
    await editor.current?.flush();
    const order = visibleRows.map((r) => r.path);
    const lastIdx = Math.max(...paths.map((p) => order.indexOf(p)));
    const next =
      order.slice(lastIdx + 1).find((p) => !paths.includes(p)) ??
      [...order.slice(0, lastIdx)].reverse().find((p) => !paths.includes(p));
    const done: string[] = [];
    try {
      for (const p of paths)
        done.push(
          isTextFile(p) ? await api.trashFile(p) : await api.trashSheet(p),
        );
    } catch (e) {
      say(`지우지 못했습니다: ${e}`);
    }
    setPicked([]);
    if (current && paths.includes(current.path)) {
      if (next) {
        listFocusOpen.current = true;
        await open(next, true);
      } else setCurrent(null);
    }
    await reloadRows();
    void reloadTree();
    listRef.current?.focus();
    if (done.length) {
      setUndo({
        paths: done,
        label:
          done.length > 1
            ? `${done.length}개를 휴지통으로 옮겼습니다`
            : "휴지통으로 옮겼습니다",
      });
      window.clearTimeout(undoTimer.current);
      undoTimer.current = window.setTimeout(() => setUndo(null), 12000);
    }
  };

  /** 끌어 옮긴 시트들 놓기 (자리 바꾸기·다른 그룹으로·휴지통으로) */
  const dropSheets = async (paths: string[], r: DropResult) => {
    if (!r.into) return;
    const { group } = r.into;
    if (group === tree?.trash) return void deleteSheets(paths);
    await editor.current?.flush();
    let before = r.into.before;
    if (before && paths.includes(before)) {
      const order = visibleRows.map((x) => x.path);
      before = order
        .slice(order.indexOf(before))
        .find((x) => !paths.includes(x));
    }
    const cur = current?.path;
    let newCur: string | undefined;
    let moved = 0;
    try {
      for (const p of paths) {
        const np = await api.placeSheet(p, group, before);
        if (p === cur) newCur = np;
        if (np !== p) moved++;
      }
    } catch (e) {
      say(`옮기지 못했습니다: ${e}`);
    }
    setPicked([]);
    await reloadRows();
    void reloadTree();
    if (newCur && newCur !== cur) await open(newCur, true);
    if (moved) say(moved > 1 ? `${moved}개를 옮겼습니다` : "옮겼습니다");
  };

  /** 끌어 옮긴 그룹 놓기 (순서 바꾸기·다른 그룹 안으로) */
  const dropGroup = async (path: string, r: DropResult) => {
    if (!r.group) return;
    await editor.current?.flush();
    try {
      const np = await api.placeGroup(path, r.group.parent, r.group.before);
      await reloadTree();
      if (np !== path) {
        const fix = (x: string) =>
          x === path || x.startsWith(`${path}/`)
            ? np + x.slice(path.length)
            : x;
        if (place && fix(place.path) !== place.path)
          setPlace({ ...place, path: fix(place.path) } as Place);
        if (current && fix(current.path) !== current.path)
          await open(fix(current.path), true);
      }
    } catch (e) {
      say(`옮기지 못했습니다: ${e}`);
    }
  };

  /** ⌘-클릭으로 그룹 여러 개를 함께 보기 */
  const groupName = (path: string) => {
    const walk = (l: TreeNode[]): string | undefined => {
      for (const n of l) {
        if (n.path === path) return n.name;
        const r = walk(n.children);
        if (r) return r;
      }
    };
    return (
      (tree &&
        walk([...tree.groups, ...tree.projects.flatMap((x) => x.groups)])) ??
      ""
    );
  };
  const toggleGroup = (n: TreeNode) => {
    if (place?.kind !== "group")
      return pick({ kind: "group", path: n.path, name: n.name });
    const cur = place.multi ?? [place.path];
    const next = cur.includes(n.path)
      ? cur.filter((x) => x !== n.path)
      : [...cur, n.path];
    if (!next.length) return;
    setPicked([]);
    setPlace(
      next.length > 1
        ? {
            kind: "group",
            path: next[0],
            name: `그룹 ${next.length}개`,
            multi: next,
          }
        : { kind: "group", path: next[0], name: groupName(next[0]) },
    );
  };

  /** 칸 폭 끌기 (사이드바·시트 목록·대시보드) */
  const startResize = (
    e: React.MouseEvent,
    key: "libW" | "listW" | "dashW",
    dir: 1 | -1,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const x0 = e.clientX;
    const w0 = prefs[key];
    const [min, max] =
      key === "libW" ? [170, 380] : key === "listW" ? [200, 480] : [220, 420];
    const move = (ev: MouseEvent) =>
      setPrefs((p) => ({
        ...p,
        [key]: Math.round(
          Math.min(max, Math.max(min, w0 + dir * (ev.clientX - x0))),
        ),
      }));
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      document.body.classList.remove("resizing");
    };
    document.body.classList.add("resizing");
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  const emptyTrash = async () => {
    if (
      !(await confirmAsk(
        "휴지통을 비울까요? 안의 시트·파일이 영구히 지워지며 되돌릴 수 없습니다. (자동 백업에는 남아 있습니다)",
      ))
    )
      return;
    const n = await api.emptyTrash();
    setCurrent(null);
    await reloadRows();
    say(`${n}개를 영구히 지웠습니다`);
  };

  const duplicateSheet = async (path: string) => {
    const r = await api.duplicateSheet(path);
    await reloadRows();
    await open(r.path);
    say("복제했습니다");
  };

  const undoDelete = async () => {
    if (!undo) return;
    const back: string[] = [];
    for (const p of undo.paths)
      back.push(await api.restoreSheet(p).catch(() => ""));
    setUndo(null);
    await reloadRows();
    void reloadTree();
    const first = back.find(Boolean);
    if (first) {
      listFocusOpen.current = true;
      await open(first, true);
    }
    listRef.current?.focus();
    say("되살렸습니다");
  };

  const trashCurrent = async () => {
    if (current) await deleteSheets([current.path]);
  };

  /** 목록 키보드: ⌫·Delete 지우기, ↑↓ 옮기기, ⏎ 쓰기로, 글자를 치면 쓰기로 */
  const onListKey = (e: React.KeyboardEvent) => {
    if (
      e.target !== e.currentTarget &&
      (e.target as HTMLElement).closest(
        "input,textarea,select,[contenteditable]",
      )
    )
      return;
    const order = visibleRows.map((r) => r.path);
    const at = current ? order.indexOf(current.path) : -1;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && undo) {
      e.preventDefault();
      void undoDelete();
    } else if (e.key === "Backspace" || e.key === "Delete") {
      e.preventDefault();
      void deleteSheets(picked.length ? picked : current ? [current.path] : []);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const n =
        order[
          Math.min(
            order.length - 1,
            Math.max(0, at + (e.key === "ArrowDown" ? 1 : -1)),
          )
        ];
      if (n && n !== current?.path) {
        setPicked([]);
        listFocusOpen.current = true;
        void open(n);
      }
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      libRef.current?.focus();
    } else if (e.key === "Enter" || e.key === "ArrowRight") {
      e.preventDefault();
      editor.current?.focus();
    } else if (e.key === "Escape") setPicked([]);
    else if (
      e.key.length === 1 &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey &&
      current
    ) {
      // 글자를 치기 시작하면 에디터로 (그 글자도 에디터에 들어감)
      editor.current?.focus();
    }
  };

  const toggleFlag = async (k: "material" | "favorite") => {
    if (!current || isTextFile(current.path)) return;
    const r = rows.find((x) => x.path === current.path);
    const updated = await api.setFlags(current.path, {
      [k]: !(r?.[k] ?? false),
    });
    setRows((rs) => rs.map((x) => (x.path === updated.path ? updated : x)));
  };

  // 시트 부속 (노트·책갈피·첨부) 읽기
  useEffect(() => {
    setExtras(null);
    if (!current) return;
    let live = true;
    void api
      .sheetExtras(current.path)
      .then((x) => live && setExtras(x))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [current?.path]);

  // 프로젝트 통계 (프로젝트를 열었을 때, 글이 저장될 때마다)
  useEffect(() => {
    if (!project) return setProjStats(null);
    void api
      .projectStats(project.path)
      .then(setProjStats)
      .catch(() => setProjStats(null));
  }, [project, rows]);

  // 프로젝트 템플릿 목록 (템플릿 그룹에서 고치면 다시)
  useEffect(() => {
    if (!project) return setTemplates([]);
    void api
      .templates(project.path)
      .then(setTemplates)
      .catch(() => setTemplates([]));
  }, [project, place?.path === project?.templates ? rows : null]);

  const newFromTemplate = async (tpl: SheetRow) => {
    setTplMenu(false);
    if (!place || place.kind !== "group") return say("그룹을 먼저 고르세요");
    await editor.current?.flush();
    const r = await api.newFromTemplate(tpl.path, place.path);
    await reloadRows();
    if (current) back.current.push(current.path);
    setCurrent({ path: r.path, text: (await api.loadSheet(r.path)).text });
    setDocInfo({ id: r.id, created: r.created, modified: r.modified });
  };

  /** 공유 (Ulysses ••• › 공유…): 맥 기본 공유 메뉴 — AirDrop·Mail·메시지·메모·카카오톡… · 복사하기 · 확장 프로그램 편집 */
  const shareProject = async (p: { path: string; name: string }, x: number, y: number) => {
    try {
      await editor.current?.flush();
      await api.shareProject(p.path, p.name, x, y);
    } catch (e) {
      say(`공유하지 못했습니다: ${e}`);
    }
  };
  const shareSheet = async (path: string, title: string, x: number, y: number) => {
    try {
      await editor.current?.flush();
      const file = isTextFile(path) ? path : await api.exportTemp([path], "md", title, styleId);
      await api.sharePicker(file, x, y);
    } catch (e) {
      say(`공유하지 못했습니다: ${e}`);
    }
  };


  const archiveProject = async (path: string, archived: boolean) => {
    setProjPop(null);
    await api.setProjectArchived(path, archived);
    const t = await reloadTree();
    if (archived && project?.path === path) {
      setProject(null);
      pick({ kind: "group", path: t.inbox, name: "문서함" });
      say("보관함으로 옮겼습니다 — 사이드바 프로젝트 아래 ‘보관함’에 있습니다");
    } else if (!archived) say("보관함에서 꺼냈습니다");
  };

  /** 링크 열기: 글방 안 시트·.md면 여기서, 아니면 브라우저 */
  const openLink = async (url: string) => {
    try {
      const inner = current ? await api.resolveLink(current.path, url) : null;
      if (inner) return void (await open(inner));
      if (url.startsWith(SHEET_LINK))
        return say("링크한 시트를 찾을 수 없습니다 (지워졌거나 휴지통에 있음)");
      if (/^(https?:|mailto:)/.test(url)) return void (await api.openUrl(url));
      say(`열 수 없는 링크: ${url}`);
    } catch (e) {
      say(String(e));
    }
  };

  /** 붙여 넣거나 끌어 온 그림 저장 */
  const pasteImage = async (f: File): Promise<string | null> => {
    if (!current) return null;
    try {
      const ext = (f.type.split("/")[1] ?? "png")
        .replace("jpeg", "jpg")
        .replace("svg+xml", "svg");
      const name =
        f.name && f.name !== "image.png"
          ? f.name
          : `그림-${new Date().toISOString().slice(0, 19).replace(/[-:T]/g, "")}.${ext}`;
      return await api.saveImage(current.path, name, f);
    } catch (e) {
      say(`그림을 저장하지 못했습니다: ${e}`);
      return null;
    }
  };

  const insertImages = async () => {
    if (!current) return;
    const { open: pick } = await import("@tauri-apps/plugin-dialog").catch(
      () => ({ open: null }),
    );
    if (!pick) return say("미리보기에서는 그림 파일을 고를 수 없습니다");
    const r = await pick({
      multiple: true,
      title: "넣을 그림 고르기",
      filters: [
        {
          name: "그림",
          extensions: ["png", "jpg", "jpeg", "gif", "webp", "svg", "heic"],
        },
      ],
    });
    const files = Array.isArray(r) ? r : typeof r === "string" ? [r] : [];
    let ins = "";
    for (const f of files)
      ins += `![](${await api.copyImage(current.path, f)})\n`;
    if (ins) editor.current?.insert(ins);
  };

  const copyLink = async () => {
    if (!current) return;
    const title =
      (docText.split("\n").find((l) => l.trim()) ?? "글")
        .replace(/^#+\s*/, "")
        .trim() || "글";
    const url = isTextFile(current.path)
      ? encodeURI(current.path.split(/[/\\]/).pop() ?? "")
          .replace(/\(/g, "%28")
          .replace(/\)/g, "%29")
      : `${SHEET_LINK}${docInfo?.id ?? ""}`;
    const md = `[${title}](${url})`;
    try {
      await navigator.clipboard.writeText(md);
      say(
        "링크를 복사했습니다 — 다른 글에 붙여 넣고 ⌘+클릭하면 이 글이 열립니다",
      );
    } catch {
      await ask("이 링크를 복사해 쓰세요", md);
    }
  };

  const setCreated = async (d: string) => {
    if (!current) return;
    try {
      await api.setCreated(current.path, d);
      const doc = await api.loadSheet(current.path);
      setDocInfo({
        id: doc.info.id,
        created: doc.info.created,
        modified: doc.info.modified,
      });
      await reloadRows();
    } catch (e) {
      say(String(e));
    }
  };

  // 창에 파일을 끌어 놓기: 그림은 커서 자리에, .md는 그 자리에서 열기
  const dropRef = useRef<(paths: string[], at?: { x: number; y: number }) => void>(() => {});
  dropRef.current = (paths: string[], at?: { x: number; y: number }) => {
    void (async () => {
      // 파일 경로 없이 온 끌기 (도쌤 카탈로그·Safari·Chrome 등): 맥 끌기 클립보드에서 그림을 꺼낸다
      if (!paths.length) {
        if (!current) return say("그림을 넣을 시트를 먼저 여세요");
        const g = await api.dragGrab();
        let files = g.files;
        if (!files.length)
          for (const u of g.urls) {
            try {
              files = [await api.fetchImage(u)];
              break;
            } catch {
              /* 다음 주소 */
            }
          }
        if (!files.length)
          return say(
            `끌어 온 그림을 받지 못했습니다. 그 앱에서 그림을 복사(⌘C)한 뒤 본문에 ⌘V로 붙여 넣어 주세요. [받은 형식: ${g.types.slice(0, 8).join(", ") || "없음"}]`,
          );
        paths = files;
      }
      const imgs = paths.filter((p) =>
        /\.(png|jpe?g|gif|webp|svg|heic|bmp)$/i.test(p),
      );
      const texts = paths.filter((p) => isTextFile(p));
      const docs = paths.filter((p) => /\.(docx|rtf|html?)$/i.test(p));
      const projects = paths.filter((p) => /\.gbproject$/i.test(p));
      if (projects.length) {
        for (const f of projects) await importProjectFile(f);
        return;
      }
      if (docs.length) return void (await importDocs(docs));
      if (imgs.length && current) {
        let ins = "";
        for (const f of imgs)
          ins += `![](${await api.copyImage(current.path, f)})\n`;
        // 놓은 자리(줄 앞·뒤)에, 에디터 밖에 놓았으면 커서 자리에
        if (!at || !editor.current?.insertAt(at.x, at.y, ins))
          editor.current?.insert(ins);
        say(`그림 ${imgs.length}개를 넣었습니다 — 그림을 누르면 크기·위치를 바꿀 수 있습니다`);
      } else if (texts.length) {
        // 끌어 놓은 .md 파일은 모두 ‘파일 열기’에 넣고 첫 파일을 연다
        for (const f of texts.slice(1).reverse()) await api.openFile(f).catch(() => "");
        await openExternalFile(texts[0]);
      }
      else if (paths.length && current) {
        setExtras(await api.attachFiles(current.path, paths));
        say("첨부파일로 붙였습니다 (대시보드 › 개요)");
      }
    })().catch((e) => say(String(e)));
  };
  useEffect(() => {
    if (!inTauri) return;
    let off: (() => void) | undefined;
    void import("@tauri-apps/api/webview").then(({ getCurrentWebview }) =>
      getCurrentWebview()
        .onDragDropEvent((e) => {
          if (e.payload.type === "drop") {
            // 놓은 위치 (물리 픽셀 → 화면 좌표)
            // 맥은 위치가 이미 화면 좌표(포인트)로 온다. 다른 OS는 물리 픽셀 → 나눔
            const r = /Mac/i.test(navigator.userAgent) ? 1 : window.devicePixelRatio || 1;
            const p = e.payload.position;
            dropRef.current(e.payload.paths, p ? { x: p.x / r, y: p.y / r } : undefined);
          }
        })
        .then((f) => (off = f)),
    );
    return () => off?.();
  }, []);

  /** 내보내기 미리보기 대상 */
  const exTarget = () => {
    const paths = exScope === "sheet" && current ? [current.path] : rows.slice(0, 3).map((r) => r.path);
    const title = exScope === "sheet" && current ? (rows.find((r) => r.path === current.path)?.title ?? "글") : (place?.name ?? "글");
    return { paths, title, more: exScope === "group" && rows.length > 3 };
  };
  const doExport = async (
    format: "md" | "txt" | "html" | "pdf" | "docx" | "epub" | "rtf" | "textpack",
    scope: "sheet" | "group",
  ) => {
    await editor.current?.flush();
    const paths =
      scope === "sheet" && current ? [current.path] : rows.map((r) => r.path);
    if (!paths.length) return say("내보낼 시트가 없습니다");
    const title =
      scope === "sheet"
        ? (rows.find((r) => r.path === current?.path)?.title ?? "글")
        : project && place?.path === project.main
          ? project.name
          : (place?.name ?? "글");
    try {
      if (format === "pdf") {
        setExportOpen(false);
        await api.printHtml(
          await api.exportSheets(paths, "fragment", title, styleId),
          styleId,
          title,
          author,
        );
        return;
      }
      if (format === "docx" || format === "epub" || format === "rtf" || format === "textpack") {
        if (await api.exportFile(paths, format, title, styleId, author, format === "epub" ? cover : undefined))
          say("내보냈습니다");
      } else {
        const content = await api.exportSheets(paths, format, title, styleId);
        if (await api.saveFileAs(content, `${title}.${format}`, format))
          say("내보냈습니다");
      }
      setExportOpen(false);
    } catch (e) {
      say(`내보내지 못했습니다: ${e}`);
    }
  };

  const checkUpdate = async () => {
    setUpdating("checking");
    try {
      const u = await api.checkUpdate();
      setUpdate(u);
      if (!u.available) say(`최신 버전입니다 (${u.current})`);
    } catch (e) {
      say(String(e));
    } finally {
      setUpdating("idle");
    }
  };

  const installUpdate = async () => {
    if (!update?.assetUrl || !update.shaUrl) return;
    await editor.current?.flush();
    setUpdating("installing");
    try {
      await api.installUpdate(update.assetUrl, update.shaUrl);
    } catch (e) {
      setUpdating("idle");
      say(String(e));
    }
  };

  const sortMode = (place && sort[place.path]) || "manual";
  const sortRev = !!(place && sort[`rev:${place.path}`]);
  const visibleRows = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const hay = (r: SheetRow) =>
      filterScope === "title"
        ? r.title
        : filterScope === "keywords"
          ? r.keywords.join(" ")
          : `${r.title} ${r.preview} ${r.keywords.join(" ")}`;
    let list = q
      ? rows.filter(
          (r) =>
            (filterScope !== "text" && hay(r).toLowerCase().includes(q)) ||
            ((filterScope === "all" || filterScope === "text") &&
              !!textHits?.has(r.path)),
        )
      : [...rows];
    if (filterKw) list = list.filter((r) => r.keywords.includes(filterKw));
    if (sortMode === "modified")
      list.sort((a, b) => b.modified.localeCompare(a.modified));
    else if (sortMode === "created")
      list.sort((a, b) => b.created.localeCompare(a.created));
    else if (sortMode === "title")
      list.sort((a, b) => a.title.localeCompare(b.title, "ko"));
    if (sortRev) list.reverse();
    return list;
  }, [rows, filter, sortMode, sortRev, filterScope, filterKw, textHits]);
  // 본문까지 찾기: 라이브러리 찾기 결과에서 이 목록에 있는 것만
  useEffect(() => {
    const q = filter.trim();
    if (!q || filterScope === "title" || filterScope === "keywords") return setTextHits(null);
    let off = false;
    const t = setTimeout(() => {
      void api
        .search(q)
        .then((fs) => !off && setTextHits(new Set(fs.map((f) => f.path))))
        .catch(() => !off && setTextHits(null));
    }, 180);
    return () => {
      off = true;
      clearTimeout(t);
    };
  }, [filter, filterScope]);

  /** 수동 정렬·찾기 없음·한 그룹일 때만 끌어서 순서 바꾸기 */
  const reorderable =
    place?.kind === "group" &&
    !place.multi &&
    sortMode === "manual" &&
    !sortRev &&
    !filter.trim() &&
    !filterKw;
  const rowGroup = (path: string) =>
    place?.kind === "group" && !place.deep && !place.multi
      ? place.path
      : path.slice(0, path.lastIndexOf("/"));

  /** 붙여 보기: 고른 시트(목록 순서) */
  const glueKey =
    picked.length > 1 && place?.kind !== "trash"
      ? visibleRows
          .filter((r) => picked.includes(r.path))
          .map((r) => r.path)
          .join("\n")
      : "";
  useEffect(() => {
    let off = false;
    void (async () => {
      if (!glueKey) {
        if (!glueRefs.current.size) return;
        // 붙여 보기를 끝낼 때: 남은 저장 → 지금 시트를 다시 읽어 옴
        await Promise.all(
          [...glueRefs.current.values()].map((h) => h?.flush()),
        );
        if (off) return;
        glueRefs.current.clear();
        setGlueDocs([]);
        if (current) {
          const d = await api.loadSheet(current.path).catch(() => null);
          if (d && !off) setCurrent({ path: d.path, text: d.text });
        }
        return;
      }
      await editor.current?.flush();
      await Promise.all([...glueRefs.current.values()].map((h) => h?.flush()));
      const ds = await Promise.all(
        glueKey.split("\n").map((p) => api.loadSheet(p)),
      );
      if (!off) setGlueDocs(ds.map((d) => ({ path: d.path, text: d.text })));
    })();
    return () => {
      off = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [glueKey]);

  const setSortMode = (m: "manual" | "modified" | "created" | "title") => {
    if (!place) return;
    const next = { ...sort, [place.path]: m };
    setSort(next);
    localStorage.setItem("gb.sort.v1", JSON.stringify(next));
  };
  const toggleSortRev = () => {
    if (!place) return;
    const next = { ...sort, [`rev:${place.path}`]: !sortRev } as typeof sort;
    setSort(next);
    localStorage.setItem("gb.sort.v1", JSON.stringify(next));
  };
  const SORTS: ["manual" | "modified" | "created" | "title", string][] = [
    ["manual", "수동"],
    ["created", "만든 날"],
    ["modified", "고친 날"],
    ["title", "제목"],
  ];

  useEffect(() => {
    if (!current || isTextFile(current.path)) return setGoalView(null);
    void api.goalView(current.path).then(setGoalView);
  }, [current, rows]);

  const mergePicked = async () => {
    if (picked.length < 2) return;
    await editor.current?.flush();
    const ordered = visibleRows
      .filter((r) => picked.includes(r.path))
      .map((r) => r.path);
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
    say("커서 자리에서 나눴습니다");
  };

  // 단축키 (Ulysses와 같은 키)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      const mod = e.metaKey || e.ctrlKey;
      if (e.key === "Escape") {
        if (palette || settings || exportOpen || dashMenu) {
          setPalette(null);
          setSettings(false);
          setExportOpen(false);
          setDashMenu(false);
        } else if (hideUI) setHideUI(false);
        return;
      }
      if (!mod) return;
      const k = e.key.toLowerCase();
      const id =
        k === "=" || k === "+"
          ? "zoomIn"
          : k === "-"
            ? "zoomOut"
            : k === "0"
              ? "zoomReset"
              : k === "t" && e.ctrlKey && e.metaKey
                ? "typewriter"
              : k === "r" && e.shiftKey
                ? "revision"
              : k === "1"
                ? "panes3"
                : k === "2"
                  ? "panes2"
                  : k === "3"
                    ? "panes1"
                    : k === "4"
                      ? "dash"
                      : k === "."
                        ? "hideUI"
                        : k === "n" && !e.shiftKey
                          ? "newSheet"
                          : k === "o" && e.shiftKey
                            ? "openFiles"
                            : k === "o"
                              ? "quickOpen"
                              : k === "f" && e.shiftKey
                                ? "search"
                                : k === "9"
                                  ? "markup"
                                  : k === "e" && e.shiftKey
                                    ? "export"
                                    : k === "b" && current
                                      ? "bold"
                                      : k === "i" && current
                                        ? "italic"
                                        : k === "k" && current
                                          ? "link"
                                          : k === ","
                                            ? "settings"
                                            : k === "j" && picked.length > 1
                                              ? "merge"
                                              : k === "["
                                                ? "back"
                                                : k === "]"
                                                  ? "fwd"
                                                  : k === "?" ||
                                                      (k === "/" && e.shiftKey)
                                                    ? "help"
                                                    : null;
      if (!id) return;
      e.preventDefault();
      act(id);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  /** 가져오기·내보내기 (파일·폴더·프로젝트) */
  const importDocs = async (files?: string[]) => {
    let list = files;
    if (!list) {
      const { open: pickFiles } = await import("@tauri-apps/plugin-dialog");
      const r = await pickFiles({ multiple: true, filters: [{ name: "글 파일", extensions: ["docx", "rtf", "html", "htm", "md", "markdown", "txt"] }] });
      list = !r ? [] : Array.isArray(r) ? r : [r];
    }
    if (!list.length) return;
    try {
      for (const f of list) await api.importToInbox(f);
      await reloadTree();
      pick({ kind: "group", path: tree?.inbox ?? "", name: "문서함" });
      say(`${list.length}개를 문서함으로 가져왔습니다`);
    } catch (e) {
      say(`가져오지 못했습니다: ${e}`);
    }
  };
  const openProjectAt = async (dir: string, msg: string) => {
    const t = await reloadTree();
    const p = t.projects.find((x) => x.path === dir);
    if (p) {
      setProject(p);
      pick({ kind: "group", path: p.main, name: p.name, deep: true });
    }
    say(msg);
  };
  const importFolder = async () => {
    const { open: pickDir } = await import("@tauri-apps/plugin-dialog");
    const d = await pickDir({ directory: true });
    if (typeof d !== "string") return;
    try {
      await openProjectAt(await api.importFolderProject(d), "폴더를 프로젝트로 가져왔습니다 (하위 폴더 → 그룹)");
    } catch (e) {
      say(String(e));
    }
  };
  const importProjectFile = async (file?: string) => {
    let f = file;
    if (!f) {
      const { open: pickFiles } = await import("@tauri-apps/plugin-dialog");
      const r = await pickFiles({ filters: [{ name: "글방 프로젝트", extensions: ["gbproject"] }] });
      if (typeof r !== "string") return;
      f = r;
    }
    try {
      await openProjectAt(await api.importProject(f), "프로젝트를 가져왔습니다");
    } catch (e) {
      say(String(e));
    }
  };
  const exportProjectFile = async () => {
    if (!project) return say("프로젝트를 먼저 여세요");
    await editor.current?.flush();
    const { save } = await import("@tauri-apps/plugin-dialog");
    const dest = await save({ defaultPath: `${project.name}.gbproject`, filters: [{ name: "글방 프로젝트", extensions: ["gbproject"] }] });
    if (!dest) return;
    try {
      await api.exportProject(project.path, dest);
      say("프로젝트를 파일로 내보냈습니다 — 다른 맥의 글방에서 ‘프로젝트 파일 가져오기’로 엽니다");
    } catch (e) {
      say(String(e));
    }
  };
  const groupToProject = async (path: string) => {
    if (!(await confirmAsk("이 그룹을 프로젝트로 만들까요? 안의 시트·하위 그룹이 프로젝트 본문으로 옮겨집니다."))) return;
    try {
      await flushAll();
      await openProjectAt(await api.groupToProject(path), "프로젝트로 만들었습니다");
    } catch (e) {
      say(String(e));
    }
  };

  /** 메뉴·단축키가 하는 일 (같은 일이 0.3초 안에 두 번 오면 한 번만 — 맥 메뉴와 단축키가 함께 올 수 있음) */
  const lastAct = useRef({ id: "", t: 0 });
  const act = (id: string) => {
    const now = performance.now();
    if (lastAct.current.id === id && now - lastAct.current.t < 300) return;
    lastAct.current = { id, t: now };
    switch (id) {
      case "zoomIn":
        return setPrefs((p) => ({
          ...p,
          fontSize: Math.min(30, p.fontSize + 1),
        }));
      case "zoomOut":
        return setPrefs((p) => ({
          ...p,
          fontSize: Math.max(11, p.fontSize - 1),
        }));
      case "zoomReset":
        return setPrefs((p) => ({ ...p, fontSize: 13 }));
      case "panes3":
        return (setPanes(3), setHideUI(false));
      case "panes2":
        return (setPanes(2), setHideUI(false));
      case "panes1":
        return setPanes(1);
      case "dash":
        return setDash((d) => !d);
      case "hideUI":
        return setHideUI((h) => !h);
      case "revision":
        return setRevision((r) => {
          say(r ? "수정 모드를 껐습니다 (표시된 고친 곳은 남아 있습니다)" : "수정 모드: 고친 곳이 초록(넣음)·빨강(지움)으로 남습니다");
          return !r;
        });
      case "revAcceptAll":
        return void say(`${editor.current?.revResolve(true, true) ?? 0}곳을 받았습니다`);
      case "revRejectAll":
        return void say(`${editor.current?.revResolve(false, true) ?? 0}곳을 버렸습니다`);
      case "typewriter":
        return setPrefs((p) => {
          const on = !p.typewriterOff && (p.fixed !== "off" || p.highlight !== "off");
          if (on) return { ...p, typewriterOff: true };
          // 켤 때 고정 스크롤(가운데) + 현재 줄 표시. 흐리게(강조)는 설정에서 고른 때만
          return {
            ...p,
            typewriterOff: false,
            fixed: p.fixed === "off" ? "middle" : p.fixed,
            marker: true,
          };
        });
      case "newSheet":
        return void newSheet();
      case "newGroup":
        return newGroup();
      case "newWindow":
        return current ? void openWindow(current.path) : undefined;
      case "openFiles":
        return void openFiles();
      case "quickOpen":
        return setPalette("open");
      case "search":
        return setPalette("search");
      case "find":
        return editor.current?.openFind();
      case "markup":
        return setPalette("markup");
      case "export":
        return setExportOpen(true);
      case "bold":
        return editor.current?.wrap(mk.bold);
      case "italic":
        return editor.current?.wrap(mk.italic);
      case "link":
        return editor.current?.link();
      case "settings":
        return setSettings((x) => !x);
      case "checkUpdate":
        return (setSTab("general"), setSettings(true));
      case "merge":
        return void mergePicked();
      case "back":
        return goBack();
      case "fwd":
        return goFwd();
      case "ai":
        return current ? setAiOpen((o) => !o) : undefined;
      case "proof":
        return (setDash(true), setDashTab("proof"));
      case "keywords":
        return setKwOpen(true);
      case "help":
        return setHelpOpen("all");
      case "shortcuts":
        return setHelpOpen("keys");
      case "importFiles": return void importDocs();
      case "importFolder": return void importFolder();
      case "importProject": return void importProjectFile();
      case "exportProject": return void exportProjectFile();
      case "restoreBackup": return setBkOpen(true);
      case "trash":
        return void deleteSheets(
          picked.length ? picked : current ? [current.path] : [],
        );
      case "duplicate":
        return current && !isTextFile(current.path) ? void duplicateSheet(current.path) : undefined;
      case "split":
        return current ? void splitHere() : undefined;
      case "favorite":
      case "material":
        if (!current || isTextFile(current.path)) return;
        return void (async () => {
          const row = rows.find((r) => r.path === current.path);
          const u = await api.setFlags(current.path, { [id]: !row?.[id] });
          setRows((rs) => rs.map((x) => (x.path === u.path ? u : x)));
          say(id === "favorite" ? (u.favorite ? "즐겨찾기에 넣었습니다" : "즐겨찾기에서 뺐습니다") : u.material ? "추가자료로 바꿨습니다" : "추가자료를 풀었습니다");
        })();
      case "copyLink":
        return void copyLink();
      case "sortRev":
        return toggleSortRev();
      case "nextSheet":
        return stepSheet(1);
      case "prevSheet":
        return stepSheet(-1);
      case "goInbox":
        return tree ? (setProject(null), pick({ kind: "group", path: tree.inbox, name: "문서함" })) : undefined;
      case "goOpened":
        return (setProject(null), pick({ kind: "opened", path: OPENED, name: "파일 열기" }));
      case "goAll":
        return (setProject(null), pick({ kind: "filter", path: "builtin:all", name: "모두" }));
      case "goTrash":
        return tree ? (setProject(null), pick({ kind: "trash", path: tree.trash, name: "휴지통" })) : undefined;
      default:
        if (id.startsWith("mk:")) return applyMarkup(id.slice(3));
        if (id.startsWith("sort:")) return setSortMode(id.slice(5) as "manual");
    }
  };
  /** 마크업 넣기 (⌘9 목록·서식 메뉴·오른쪽 클릭 공용) */
  const applyMarkup = (key: string) => {
    const m = MARKUPS.find((x) => x.key === key);
    if (!m || !editor.current) return;
    if (m.key.startsWith("tbl:")) {
      if (!editor.current.tableOp(m.key.slice(4) as "rowBelow"))
        say("표 안에 커서를 두고 쓰세요");
      return;
    }
    if (["h1", "h2", "h3", "h4", "h5", "h6", "quote", "ul", "ol", "cblock"].includes(m.key))
      return editor.current.lineFormat(m.before);
    if (m.key === "strong") return editor.current.wrap(mk.bold);
    if (m.key === "em") return editor.current.wrap(mk.italic);
    if (m.key === "mark") return editor.current.wrap(mk.mark);
    if (m.key === "del") return editor.current.wrap(mk.del);
    if (m.line) editor.current.insert(m.before);
    else editor.current.wrap(m.before, m.after ?? m.before);
  };
  /** 옆 시트로 (이동 메뉴) */
  const stepSheet = (d: 1 | -1) => {
    const i = visibleRows.findIndex((r) => r.path === current?.path);
    const r = visibleRows[i < 0 ? 0 : i + d];
    if (r) void open(r.path);
  };
  // 맥 메뉴 막대에서 고른 것
  const actRef = useRef(act);
  actRef.current = act;
  useEffect(() => {
    if (!inTauri) return;
    let off: (() => void) | undefined;
    void import("@tauri-apps/api/event").then(({ listen }) =>
      listen<string>("menu", (e) => actRef.current(e.payload)).then(
        (f) => (off = f),
      ),
    );
    return () => off?.();
  }, []);
  const tb = (id: string) => !(prefs.hiddenTools ?? []).includes(id);

  /** 반투명 사이드바: 맥 창 효과(사이드바 재질) 켜고 끄기 */
  useEffect(() => {
    if (!inTauri) return;
    void import("@tauri-apps/api/window").then(async ({ getCurrentWindow, Effect, EffectState }) => {
      const w = getCurrentWindow();
      try {
        if (prefs.vibrant) await w.setEffects({ effects: [Effect.Sidebar], state: EffectState.FollowsWindowActiveState });
        else await w.clearEffects();
      } catch {
        /* 맥이 아니거나 지원 안 함 — 그대로 */
      }
    });
  }, [prefs.vibrant]);

  /** 손쉬운 사용: 아이콘만 있는 단추에 이름(aria-label)을 붙여 VoiceOver가 읽게 */
  useEffect(() => {
    const label = (root: ParentNode) =>
      root.querySelectorAll<HTMLElement>("button[title]:not([aria-label])").forEach((b) => {
        if (!b.textContent?.trim() || b.textContent.trim().length <= 2) b.setAttribute("aria-label", b.title);
      });
    label(document);
    const mo = new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => n instanceof HTMLElement && label(n))));
    mo.observe(document.body, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, []);

  /** 지금 고른 그룹의 목표·키워드 (목록 머리) */
  const [gMeta, setGMeta] = useState<{ keywords: string[]; goal: GoalView | null } | null>(null);
  const isRealGroup = place?.kind === "group" && !place.multi && !place.fav && !!tree && place.path !== tree.inbox && (tree.notes ? place.path.startsWith(tree.notes) : false) || (place?.kind === "group" && !place.multi && !place.fav && !!project && place.path.startsWith(project.main) && place.path !== project.main);
  useEffect(() => {
    if (!isRealGroup || !place) return setGMeta(null);
    void api
      .groupMeta(place.path)
      .then(setGMeta)
      .catch(() => setGMeta(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [place?.path, isRealGroup, rows]);
  const editGroupKeywords = async (path: string) => {
    const m = await api.groupMeta(path).catch(() => null);
    const v = await ask("그룹 키워드 (쉼표로 나눔) — 필터에서 안의 시트 모두에 붙은 것으로 봅니다", (m?.keywords ?? []).join(", "));
    if (v === null) return;
    await api.setGroupKeywords(path, v.split(/[,，]/).map((x) => x.trim()).filter(Boolean));
    if (place?.path === path) setGMeta(await api.groupMeta(path));
    say("그룹 키워드를 저장했습니다");
  };
  const editGroupGoal = async (path: string) => {
    const m = await api.groupMeta(path).catch(() => null);
    const v = await ask("그룹 목표 글자 수 (하위 그룹 포함, 비우면 목표 없음)", m?.goal ? String(m.goal.target) : "");
    if (v === null) return;
    const n = Number(v.replace(/[^0-9]/g, ""));
    await api.setGroupGoal(path, n > 0 ? { type: "atLeast", metric: "chars", target: n } as Goal : null);
    if (place?.path === path) setGMeta(await api.groupMeta(path));
    say(n > 0 ? `그룹 목표: ${n.toLocaleString()}자` : "그룹 목표를 지웠습니다");
  };

  /** 키워드 자동 완성: 프로젝트 안에서는 그 프로젝트 키워드만, 밖에서는 라이브러리 전체 */
  const [kwPool, setKwPool] = useState<string[]>([]);
  useEffect(() => {
    const p = project ? api.listSheets(project.main, true).then((rs) => rs.flatMap((r) => r.keywords)) : api.allKeywords().then((l) => l.map((k) => k.name));
    void p.then((l) => setKwPool([...new Set(l)].sort())).catch(() => {});
  }, [project, rows]);

  /** 진행 이미지 (공유용 PNG) */
  const progressImage = async (mode: "copy" | "save") => {
    const c = document.createElement("canvas");
    c.width = 1200;
    c.height = 630;
    const g = c.getContext("2d")!;
    const cs = getComputedStyle(document.documentElement);
    const col = (v: string, d: string) => cs.getPropertyValue(v).trim() || d;
    g.fillStyle = col("--bg", "#fbfaf7");
    g.fillRect(0, 0, 1200, 630);
    const accent = col("--accent", "#2f6f73");
    const text = col("--text", "#24272c");
    const muted = col("--muted", "#8a8f98");
    const title = rows.find((r) => r.path === current?.path)?.title || place?.name || "글";
    const ratio = goalView ? Math.min(1, goalView.ratio) : null;
    // 링
    g.lineWidth = 34;
    g.strokeStyle = "rgba(127,127,127,.18)";
    g.beginPath();
    g.arc(300, 315, 170, 0, Math.PI * 2);
    g.stroke();
    if (ratio !== null) {
      g.strokeStyle = ratio >= 1 ? "#3aa45b" : accent;
      g.lineCap = "round";
      g.beginPath();
      g.arc(300, 315, 170, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
      g.stroke();
    }
    g.fillStyle = text;
    g.textAlign = "center";
    g.font = "bold 64px -apple-system, 'Apple SD Gothic Neo', sans-serif";
    g.fillText(ratio !== null ? `${Math.round(ratio * 100)}%` : `${(stats?.chars ?? 0).toLocaleString()}`, 300, 335);
    g.font = "28px -apple-system, 'Apple SD Gothic Neo', sans-serif";
    g.fillStyle = muted;
    g.fillText(ratio !== null ? "목표" : "글자", 300, 380);
    g.textAlign = "left";
    g.fillStyle = text;
    g.font = "bold 52px 'AppleMyungjo', 'Noto Serif KR', serif";
    g.fillText(title.length > 16 ? `${title.slice(0, 16)}…` : title, 560, 250);
    g.font = "34px -apple-system, 'Apple SD Gothic Neo', sans-serif";
    g.fillStyle = muted;
    g.fillText(`${(stats?.chars ?? 0).toLocaleString()}자 · ${(stats?.words ?? 0).toLocaleString()}어절`, 560, 320);
    if (goalView) g.fillText(`목표 ${goalView.target.toLocaleString()} · 지금 ${goalView.current.toLocaleString()}`, 560, 372);
    g.font = "26px -apple-system, 'Apple SD Gothic Neo', sans-serif";
    g.fillText(`${new Date().toLocaleDateString("ko-KR")} · 글방`, 560, 470);
    const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), "image/png"));
    try {
      if (mode === "copy") {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        return say("진행 이미지를 복사했습니다 — 메시지·SNS에 붙여 넣으세요");
      }
      const { save } = await import("@tauri-apps/plugin-dialog");
      const dest = await save({ defaultPath: `${title} 진행.png`, filters: [{ name: "PNG 그림", extensions: ["png"] }] });
      if (!dest) return;
      const b64 = c.toDataURL("image/png").split(",")[1];
      await api.writeBytes(dest, b64);
      say("진행 이미지를 저장했습니다");
    } catch (e) {
      say(`만들지 못했습니다: ${e}`);
    }
  };
  /** 사이드바 섹션 순서 (설정 › 사이드바) */
  const SECTIONS: [string, string][] = [
    ["memo", "메모"],
    ["projects", "프로젝트"],
    ["ext", "마크다운 폴더"],
    ["filters", "필터"],
  ];
  const secList = [...(prefs.sectionOrder ?? []).filter((x) => SECTIONS.some(([k]) => k === x)), ...SECTIONS.map(([k]) => k).filter((k) => !(prefs.sectionOrder ?? []).includes(k))];
  const secOrder = (id: string) => secList.indexOf(id);
  const moveSection = (id: string, d: -1 | 1) => {
    const l = [...secList];
    const i = l.indexOf(id);
    const j = i + d;
    if (j < 0 || j >= l.length) return;
    [l[i], l[j]] = [l[j], l[i]];
    setPrefs({ ...prefs, sectionOrder: l });
  };

  // 대시보드용: 문서 안 항목들
  const items = useMemo(() => {
    const pickK = (k: string) =>
      lines.flatMap((l) =>
        l.i
          .filter((m) => m.k === k)
          .map((m) => ({
            at: m.ts,
            text: docText.slice(m.ts, m.te),
            extra:
              m.xs != null && m.xe != null ? docText.slice(m.xs, m.xe) : "",
          })),
      );
    return {
      headings: lines
        .filter((l) => l.k.t === "heading")
        .map((h) => ({
          at: h.cs,
          level: h.k.level ?? 1,
          text: docText.slice(h.cs, h.e).replace(/[*_:|+`]/g, ""),
        })),
      links: pickK("link"),
      images: pickK("image"),
      footnotes: pickK("footnote"),
      notes: [
        ...pickK("comment"),
        ...pickK("annotation"),
        ...pickK("mark"),
        ...pickK("delete"),
      ],
      commentBlocks: lines
        .filter((l) => l.k.t === "commentBlock")
        .map((l) => ({ at: l.cs, text: docText.slice(l.cs, l.e), extra: "" })),
      tables: lines
        .filter(
          (l, i) =>
            l.k.t === "tableRow" &&
            lines[i - 1]?.k.t !== "tableRow" &&
            lines[i - 1]?.k.t !== "tableSep",
        )
        .map((l) => {
          let rows = 0;
          for (
            let k = lines.indexOf(l);
            k < lines.length &&
            (lines[k].k.t === "tableRow" || lines[k].k.t === "tableSep");
            k++
          )
            if (lines[k].k.t === "tableRow") rows++;
          const head = rowCells(docText.slice(l.s, l.e));
          return {
            at: l.s,
            text: head.join(" · ").replace(/[*_:|+`]/g, "") || "표",
            extra: `${head.length}칸 × ${rows}줄`,
          };
        }),
    };
  }, [lines, docText]);

  const currentRow = rows.find((r) => r.path === current?.path);
  const showLib = !hideUI && panes === 3;
  const showList = !hideUI && panes >= 2;
  const showDash = !hideUI && dash && !!current;
  const isFile = !!current && isTextFile(current.path);
  /** 이 글의 고친 곳 수 (수정 모드 표시) */
  const revCount = (docText.match(/\{\+\+[\s\S]*?\+\+\}|\{--[\s\S]*?--\}/g) ?? []).length;
  /** 타자기 모드가 꺼져 있으면 강조·고정 스크롤 없이 */
  const twOn = !prefs.typewriterOff && (prefs.fixed !== "off" || prefs.highlight !== "off");
  const edPrefs = useMemo(
    () => (prefs.typewriterOff ? { ...prefs, fixed: "off" as const, highlight: "off" as const, marker: false } : prefs),
    [prefs],
  );
  const counterText = stats
    ? prefs.counter === "chars"
      ? `${stats.chars.toLocaleString()} 글자`
      : prefs.counter === "words"
        ? `${stats.words.toLocaleString()} 어절`
        : `원고지 ${stats.manuscriptPages}매`
    : "";

  const pick = (p: Place) => {
    setPlace(p);
    setFilter("");
    setFilterKw(null);
    setKwPop(false);
    setPicked([]);
  };

  // 펼침 상태: 마크다운 폴더는 처음에 접힘, 그룹은 처음에 펼침
  const openKey = (n: TreeNode) =>
    n.icon === "folder" &&
    !n.color &&
    ext.some((r) => n.path.startsWith(r.path))
      ? n.path
      : `g:${n.path}`;
  const isOpen = (n: TreeNode) => {
    const k = openKey(n);
    return k.startsWith("g:") ? openDirs[k] !== false : !!openDirs[k];
  };

  const Tree = ({
    nodes,
    depth,
    kind,
    parent = "",
  }: {
    nodes: TreeNode[];
    depth: number;
    kind: "group" | "external";
    parent?: string;
  }) => (
    <>
      {nodes.map((n, i) => (
        <div key={n.path}>
          <div className={`row-wrap${kind === "external" ? " ext" : ""}`}>
            {n.children.length > 0 && (
              <button
                className="disclose"
                style={{ left: depth * 14 }}
                title={isOpen(n) ? "접기" : "하위 펼치기"}
                onClick={() =>
                  setOpenDirs((o) => ({ ...o, [openKey(n)]: !isOpen(n) }))
                }
              >
                {isOpen(n) ? "⌄" : "›"}
              </button>
            )}
            <button
              className={`row${place?.path === n.path || (place?.kind === "group" && place.multi?.includes(n.path)) ? " sel" : ""}`}
              style={{ paddingLeft: 10 + depth * 14 + 8 }}
              title={
                kind === "group"
                  ? "끌어서 옮기기 · ⌘-클릭: 여러 그룹 함께 보기 · 오른쪽 클릭: 그룹 편집"
                  : n.path
              }
              data-drop={kind === "group" ? "group" : "box"}
              data-path={n.path}
              data-parent={parent}
              data-next={nodes[i + 1]?.path ?? ""}
              onMouseDown={(e) =>
                kind === "group" &&
                beginDrag(
                  e,
                  "group",
                  [n.path],
                  n.name,
                  (r) => void dropGroup(n.path, r),
                )
              }
              onClick={(e) => {
                if (dragJustEnded()) return;
                if (kind === "group" && (e.metaKey || e.ctrlKey))
                  return toggleGroup(n);
                pick({
                  kind,
                  path: n.path,
                  name: n.name,
                  ...(kind === "external" ? { deep: true } : {}),
                });
              }}
              onContextMenu={(e) => {
                if (kind === "external")
                  return showMenu(e, [
                    { label: "새 폴더…", run: () => newSubfolder(n.path) },
                    ...(depth === 0
                      ? [{}, { label: "사이드바에서 빼기 (폴더는 그대로)", run: () => detachFolder(n.path) }]
                      : []),
                  ]);
                if (kind !== "group") return;
                e.preventDefault();
                setGctx({ x: e.clientX, y: e.clientY, node: n });
              }}
              onDoubleClick={() => kind === "group" && editGroup(n)}
            >
              <span
                className="gico"
                style={{
                  color: kind === "group" ? colorOf(n.color) : undefined,
                }}
              >
                <Ico
                  name={kind === "external" ? "folder" : (n.icon ?? "sheets")}
                  size={20}
                />
              </span>
              <span className="nm">{n.name}</span>
            </button>
            {kind === "external" && (
              <span className="row-acts">
                <button
                  title="새 하위 폴더"
                  onClick={() => void newSubfolder(n.path)}
                >
                  ＋
                </button>
                {depth === 0 && (
                  <button
                    title="사이드바에서 빼기"
                    onClick={() => void detachFolder(n.path)}
                  >
                    ✕
                  </button>
                )}
              </span>
            )}
          </div>
          {n.children.length > 0 && isOpen(n) && (
            <Tree
              nodes={n.children}
              depth={depth + 1}
              kind={kind}
              parent={n.path}
            />
          )}
        </div>
      ))}
    </>
  );

  const Section = ({
    id,
    title,
    children,
    extra,
  }: {
    id: string;
    title: string;
    children: ReactNode;
    extra?: ReactNode;
  }) => (
    <>
      <div className="section">
        <span onClick={() => setCollapsed((c) => ({ ...c, [id]: !c[id] }))}>
          {title}
        </span>
        <span className="sec-tools">
          {extra}
          <button
            className="chev"
            onClick={() => setCollapsed((c) => ({ ...c, [id]: !c[id] }))}
            aria-label={collapsed[id] ? "펼치기" : "접기"}
          >
            {collapsed[id] ? "›" : "⌄"}
          </button>
        </span>
      </div>
      {!collapsed[id] && children}
    </>
  );

  return (
    <div className={`app${hideUI ? " hide-ui" : ""}`} data-panes={panes}>
      <div className="titlebar" data-tauri-drag-region />

      {showLib && tree && (
        <aside
          className="lib"
          aria-label="라이브러리"
          ref={libRef}
          tabIndex={-1}
          style={{ position: "relative" }}
          onMouseDown={(e) => {
            if (!(e.target as HTMLElement).closest("input,select,textarea"))
              requestAnimationFrame(() => libRef.current?.focus());
          }}
          onKeyDown={(e) => {
            // ↑↓: 파란 블록(고른 줄)을 위아래로, ⏎·→: 시트 목록으로
            if (e.target !== e.currentTarget) return;
            const rows = [
              ...(libRef.current?.querySelectorAll<HTMLButtonElement>(
                "button.row",
              ) ?? []),
            ].filter((b) => !b.closest(".todo"));
            const at = rows.findIndex((b) => b.classList.contains("sel"));
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              const n =
                rows[
                  Math.min(
                    rows.length - 1,
                    Math.max(0, at + (e.key === "ArrowDown" ? 1 : -1)),
                  )
                ];
              if (n && n !== rows[at]) {
                n.click();
                n.scrollIntoView({ block: "nearest" });
                requestAnimationFrame(() => libRef.current?.focus());
              }
            } else if (e.key === "Enter" || e.key === "ArrowRight") {
              e.preventDefault();
              listRef.current?.focus();
            }
          }}
        >
          <div
            className="resizer"
            title="끌어서 폭 바꾸기"
            onMouseDown={(e) => startResize(e, "libW", 1)}
          />
          <div className="lib-top" data-tauri-drag-region>
            {/* Ulysses처럼 창 단추는 왼쪽, 단추들은 사이드바 오른쪽 끝에 */}
            <span className="grow" data-tauri-drag-region />
            {project && (
              <button
                className="cbtn"
                title="라이브러리로"
                onClick={() => (
                  setProject(null),
                  pick({ kind: "group", path: tree.inbox, name: "문서함" })
                )}
              >
                <Ico name="backlib" />
              </button>
            )}
            <button className="cbtn" title="새 그룹" onClick={() => newGroup()}>
              <Ico name="newgroup" />
            </button>
            <button
              className="cbtn"
              title="사이드바 숨기기 (⌘2)"
              onClick={() => setPanes(2)}
            >
              <Ico name="sidebar" />
            </button>
          </div>

          {project ? (
            <>
              <div className="proj-head">
                <h1 title="⋯ › 이름 바꾸기">{project.name}</h1>
                <button
                  className="proj-goal"
                  title="프로젝트 목표·쓰기 기록"
                  onClick={() => (setProjPop(null), setGoalPop((x) => (x ? null : { tab: "goal" })))}
                >
                  <Ico name="target" size={19} />
                  <span className="pg-text">{projGoalText(projStats)}</span>
                  <ProgressRing ratio={projStats?.goal?.ratio ?? null} />
                </button>
                <div className="proj-tools">
                  <button
                    title="쓰기 기록 (역사)"
                    className={goalPop?.tab === "history" ? "on" : ""}
                    onClick={() => (setProjPop(null), setGoalPop((x) => (x?.tab === "history" ? null : { tab: "history" })))}
                  >
                    <Ico name="chart" size={21} />
                  </button>
                  <button
                    title="프로젝트 내보내기 (⇧⌘E)"
                    onClick={() => setExportOpen(true)}
                  >
                    <Ico name="exportdoc" size={21} />
                  </button>
                  <button
                    title="프로젝트 메뉴"
                    className={projPop === "menu" ? "on" : ""}
                    onClick={() =>
                      setProjPop((x) => (x === "menu" ? null : "menu"))
                    }
                  >
                    <Ico name="more" size={21} />
                  </button>
                </div>
              </div>
              {projPop && (
                <div className="proj-pop">
                  {projPop === "stats" && projStats && (
                    <>
                      <dl className="stats">
                        <dt>시트</dt>
                        <dd>{projStats.sheets}</dd>
                        <dt>글자</dt>
                        <dd>{projStats.chars.toLocaleString()}</dd>
                        <dt>공백 뺀 글자</dt>
                        <dd>{projStats.charsNoSpace.toLocaleString()}</dd>
                        <dt>어절</dt>
                        <dd>{projStats.words.toLocaleString()}</dd>
                        <dt>원고지</dt>
                        <dd>{projStats.manuscriptPages}매</dd>
                        <dt>읽기 시간</dt>
                        <dd>{mmss(projStats.readingSeconds)}</dd>
                      </dl>
                      <p className="hint small">
                        본문 전체 (추가자료 시트는 빼고)
                      </p>
                      <GoalBox
                        view={projStats.goal}
                        onSet={async (g) =>
                          setProjStats(
                            await api.setProjectGoal(project.path, g),
                          )
                        }
                      />
                    </>
                  )}
                  {projPop === "history" && <HistoryChart days={30} />}
                  {projPop === "menu" && (
                    <div className="menu-list">
                      <button
                        onClick={() => (
                          setProjPop(null),
                          setGroupDlg({
                            mode: "project",
                            path: project.path,
                            draft: { name: project.name, icon: project.icon ?? "book", color: project.color ?? null },
                          })
                        )}
                      >
                        프로젝트 편집…
                      </button>
                      <button
                        onClick={() => (
                          setProjPop(null),
                          newGroup(project.main)
                        )}
                      >
                        새 그룹…
                      </button>
                      <button
                        onClick={() => (setProjPop(null), setExportOpen(true))}
                      >
                        내보내기…
                      </button>
                      <button
                        onClick={() => (setProjPop(null), void exportProjectFile())}
                      >
                        프로젝트 파일로 내보내기…
                      </button>
                      <button
                        onClick={() =>
                          void archiveProject(project.path, !project.archived)
                        }
                      >
                        {project.archived
                          ? "보관함에서 꺼내기"
                          : "보관함으로 옮기기"}
                      </button>
                      <div className="ctx-sep" />
                      <button
                        className="share-item"
                        onClick={(e) => {
                          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                          setProjPop(null);
                          void shareProject(project, r.left + 12, r.bottom);
                        }}
                      >
                        공유…
                      </button>
                    </div>
                  )}
                </div>
              )}
              <button
                className={`row${place?.path === project.main && !(place.kind === "group" && place.fav) ? " sel" : ""}`}
                data-drop="box"
                data-path={project.main}
                data-container="1"
                onClick={() =>
                  pick({
                    kind: "group",
                    path: project.main,
                    name: project.name,
                    deep: true,
                  })
                }
              >
                <Ico name="book" />
                <span className="nm">본문 전체</span>
              </button>
              <Tree
                nodes={project.groups}
                depth={0}
                kind="group"
                parent={project.main}
              />
              <button
                className={`row${place?.kind === "group" && place.fav && place.path === project.main ? " sel" : ""}`}
                title="이 프로젝트 안의 즐겨찾기 시트"
                onClick={() => pick({ kind: "group", path: project.main, name: `${project.name} · 즐겨찾기`, deep: true, fav: true })}
              >
                <Ico name="star" />
                <span className="nm">즐겨찾기</span>
              </button>
              <div className="section">
                <span>추가자료</span>
              </div>
              <button
                className={`row${place?.path === project.extras ? " sel" : ""}`}
                data-drop="box"
                data-path={project.extras}
                onClick={() =>
                  pick({
                    kind: "group",
                    path: project.extras,
                    name: "추가자료",
                  })
                }
              >
                <Ico name="doc" />
                <span className="nm">추가자료</span>
              </button>
              <button
                className={`row${place?.path === project.templates ? " sel" : ""}`}
                data-drop="box"
                data-path={project.templates}
                title="새 시트를 이 글로 시작할 수 있습니다 ({{날짜}}는 오늘 날짜로)"
                onClick={() =>
                  pick({
                    kind: "group",
                    path: project.templates,
                    name: "템플릿",
                  })
                }
              >
                <Ico name="folder" />
                <span className="nm">템플릿</span>
                {templates.length > 0 && (
                  <span className="count">{templates.length}</span>
                )}
              </button>
            </>
          ) : (
            <div className="lib-sections">
              <div className="lib-sec" style={{ order: -1 }}>
                <button
                  className={`row opened-row${place?.kind === "opened" ? " sel" : ""}`}
                  title="따로 연 마크다운 파일들 (⇧⌘O로 열기)"
                  onContextMenu={(e) =>
                    showMenu(e, [
                      { label: "마크다운 파일 열기…", key: "⇧⌘O", run: openFiles },
                      {},
                      {
                        label: "목록 모두 비우기 (파일은 그대로)",
                        run: async () => {
                          for (const r of await api.openedRows()) await api.closeFile(r.path);
                          if (current && isTextFile(current.path)) setCurrent(null);
                          if (place?.kind === "opened") void reloadRows();
                        },
                      },
                    ])
                  }
                  onClick={async () => {
                    pick({ kind: "opened", path: OPENED, name: "파일 열기" });
                    // 연 파일이 하나도 없으면 바로 파일 고르는 창 (누르면 무언가 일어나게)
                    if (!(await api.openedRows().catch(() => [])).length) void openFiles();
                  }}
                >
                  <Ico name="open" />
                  <span className="nm">파일 열기</span>
                </button>
              </div>
              <div className="lib-sec" style={{ order: secOrder("memo") }}>
              <Section id="memo" title="메모">
                <button
                  className={`row${place?.kind === "filter" && place.path === "builtin:all" ? " sel" : ""}`}
                  onContextMenu={(e) => showMenu(e, [{ label: "새 필터…", run: () => setFilterEdit({ id: "", name: "", matchAll: true, rules: [{ t: "text", query: "", negate: false }] }) }])}
                  onClick={() =>
                    pick({ kind: "filter", path: "builtin:all", name: "모두" })
                  }
                >
                  <Ico name="sheets" />
                  <span className="nm">모두</span>
                </button>
                <button
                  className={`row${place?.path === tree.inbox ? " sel" : ""}`}
                  data-drop="box"
                  data-path={tree.inbox}
                  onContextMenu={(e) =>
                    showMenu(e, [
                      {
                        label: "새 시트",
                        key: "⌘N",
                        run: async () => {
                          const p: Place = { kind: "group", path: tree.inbox, name: "문서함" };
                          setPlace(p);
                          const r = await api.newSheet(tree.inbox);
                          await reloadRows(p);
                          void reloadTree();
                          setCurrent({ path: r.path, text: "" });
                        },
                      },
                      { label: "새 그룹…", run: () => newGroup() },
                      {},
                      {
                        label: "문서함 내보내기…",
                        run: () => {
                          pick({ kind: "group", path: tree.inbox, name: "문서함" });
                          setCurrent(null);
                          setExportOpen(true);
                        },
                      },
                    ])
                  }
                  onClick={() =>
                    pick({ kind: "group", path: tree.inbox, name: "문서함" })
                  }
                >
                  <Ico name="inbox" />
                  <span className="nm">문서함</span>
                  {tree.inboxCount > 0 && (
                    <span className="count">{tree.inboxCount}</span>
                  )}
                </button>
                <Tree
                  nodes={tree.groups}
                  depth={0}
                  kind="group"
                  parent={tree.notes}
                />
              </Section>
              </div>
              <div className="lib-sec" style={{ order: secOrder("projects") }}>
              <Section
                id="projects"
                title="프로젝트"
                extra={
                  <button
                    className="mini"
                    title="새 프로젝트"
                    onClick={() => void newProject()}
                  >
                    ＋
                  </button>
                }
              >
                {tree.projects
                  .filter((p) => !p.archived)
                  .map((p) => (
                    <button
                      key={p.path}
                      className="row"
                      data-drop="box"
                      data-path={p.main}
                      data-container="1"
                      onContextMenu={(e) =>
                        showMenu(e, [
                          { label: "열기", run: () => (setProject(p), pick({ kind: "group", path: p.main, name: p.name, deep: true })) },
                          {
                            label: "이름·아이콘·색…",
                            run: () =>
                              setGroupDlg({
                                mode: "project",
                                path: p.path,
                                draft: { name: p.name, icon: p.icon ?? "book", color: p.color ?? null },
                              }),
                          },
                          { label: "공유…", run: () => void shareProject(p, e.clientX, e.clientY) },
                          {},
                          { label: "보관함으로", run: () => archiveProject(p.path, true) },
                        ])
                      }
                      onClick={() => (
                        setProject(p),
                        pick({
                          kind: "group",
                          path: p.main,
                          name: p.name,
                          deep: true,
                        })
                      )}
                    >
                      <span className="gico" style={{ color: colorOf(p.color) }}>
                        <Ico name={p.icon ?? "book"} />
                      </span>
                      <span className="nm">{p.name}</span>
                    </button>
                  ))}
                {!tree.projects.length && (
                  <p className="hint pad">
                    ＋ 로 책·논문 같은 프로젝트를 만드세요
                  </p>
                )}
                {tree.projects.some((p) => p.archived) && (
                  <>
                    <button
                      className="row sub"
                      onClick={() => setShowArchived((x) => !x)}
                    >
                      <Ico name="folder" />
                      <span className="nm">
                        보관함 ({tree.projects.filter((p) => p.archived).length}
                        )
                      </span>
                      <span className="count">{showArchived ? "▾" : "▸"}</span>
                    </button>
                    {showArchived &&
                      tree.projects
                        .filter((p) => p.archived)
                        .map((p) => (
                          <div key={p.path} className="row-wrap">
                            <button
                              className="row dim"
                              style={{ paddingLeft: 28 }}
                              onClick={() => (
                                setProject(p),
                                pick({
                                  kind: "group",
                                  path: p.main,
                                  name: p.name,
                                  deep: true,
                                })
                              )}
                            >
                              <Ico name="book" />
                              <span className="nm">{p.name}</span>
                            </button>
                            <span
                              className="row-acts"
                              style={{ display: "inline-flex" }}
                            >
                              <button
                                title="보관함에서 꺼내기"
                                onClick={() =>
                                  void archiveProject(p.path, false)
                                }
                              >
                                ↑
                              </button>
                            </span>
                          </div>
                        ))}
                  </>
                )}
              </Section>
              </div>
              <div className="lib-sec" style={{ order: secOrder("ext") }}>
              <Section
                id="ext"
                title="마크다운 폴더"
                extra={
                  <button
                    className="mini"
                    title="폴더 붙이기"
                    onClick={() => void addFolder()}
                  >
                    ＋
                  </button>
                }
              >
                <Tree nodes={ext} depth={0} kind="external" />
                {!ext.length && (
                  <button className="row add" onClick={() => void addFolder()}>
                    <Ico name="folder" />
                    <span className="nm">폴더 붙이기…</span>
                  </button>
                )}
              </Section>
              </div>
              <div className="lib-sec" style={{ order: secOrder("filters") }}>
              <Section
                id="filters"
                title="필터"
                extra={
                  <button
                    className="mini"
                    title="새 필터"
                    onClick={() =>
                      setFilterEdit({
                        id: "",
                        name: "",
                        matchAll: true,
                        rules: [{ t: "text", query: "", negate: false }],
                      })
                    }
                  >
                    ＋
                  </button>
                }
              >
                {[
                  { id: RECENT_FILTER, name: "최근 7일" },
                  { id: FAVORITES_FILTER, name: "즐겨찾기" },
                  ...filters,
                ].map((f) => (
                  <button
                    key={f.id}
                    className={`row${place?.kind === "filter" && place.path === f.id ? " sel" : ""}`}
                    onContextMenu={(e) =>
                      showMenu(
                        e,
                        f.id.startsWith("builtin:")
                          ? [{ label: "새 필터…", run: () => setFilterEdit({ id: "", name: "", matchAll: true, rules: [{ t: "text", query: "", negate: false }] }) }]
                          : [
                              { label: "필터 고치기…", run: () => setFilterEdit(filters.find((x) => x.id === f.id) ?? null) },
                              {},
                              { label: "필터 지우기", danger: true, run: () => deleteFilter(f.id) },
                            ],
                      )
                    }
                    onClick={() =>
                      pick({ kind: "filter", path: f.id, name: f.name })
                    }
                  >
                    <Ico
                      name={
                        f.id === FAVORITES_FILTER
                          ? "star"
                          : f.id === "builtin:all"
                            ? "sheets"
                            : "filter"
                      }
                    />
                    <span className="nm">{f.name}</span>
                  </button>
                ))}
                <button
                  className={`row${place?.kind === "trash" ? " sel" : ""}`}
                  title="휴지통 (시트를 끌어 놓으면 지움)"
                  onContextMenu={(e) =>
                    showMenu(e, [
                      { label: "휴지통 비우기…", danger: true, off: !tree.trashCount, run: emptyTrash },
                    ])
                  }
                  data-drop="box"
                  data-path={tree.trash}
                  onClick={() =>
                    pick({ kind: "trash", path: tree.trash, name: "휴지통" })
                  }
                >
                  <Ico name="trash" />
                  <span className="nm">휴지통</span>
                  {tree.trashCount > 0 && (
                    <span className="count">{tree.trashCount}</span>
                  )}
                </button>
              </Section>
              </div>
              <div className="lib-sec" style={{ order: 99 }}><Todo name="iCloud 동기화" onTodo={todo}>
                <span className="row">
                  <Ico name="cloud" />
                  <span className="nm">iCloud 동기화</span>
                </span>
              </Todo></div>
            </div>
          )}

          <div className="lib-foot">
            <button title="설정 (⌘,)" onClick={() => setSettings(true)}>
              <Ico name="gear" size={18} />
            </button>
            <span className="grow" />
            {update?.available ? (
              <button
                className="update-badge"
                onClick={() => void installUpdate()}
                disabled={updating !== "idle"}
              >
                {updating === "installing"
                  ? "업데이트 중…"
                  : `↑ ${update.latest} 업데이트`}
              </button>
            ) : (
              <button
                className="ver"
                title="업데이트 확인"
                onClick={() => void checkUpdate()}
                disabled={updating !== "idle"}
              >
                {updating === "checking" ? "확인 중…" : `v${version}`}
              </button>
            )}
          </div>
        </aside>
      )}

      {showList && (
        <section className="list" aria-label="시트 목록">
          <div
            className="resizer"
            title="끌어서 폭 바꾸기"
            onMouseDown={(e) => startResize(e, "listW", 1)}
          />
          <div className="list-top" data-tauri-drag-region>
            {panes < 3 && <span className="traffic-space" />}
            {/* 사이드바를 접었을 때 다시 펴는 단추 (Ulysses처럼 창 단추 옆) */}
            {panes < 3 && !hideUI && (
              <button className="tb" title="사이드바 보기 (⌘1)" onClick={() => setPanes(3)}>
                <Ico name="sidebar" />
              </button>
            )}
            <span className="grow" data-tauri-drag-region />
            <button
              className={`tb${filterOn ? " on" : ""}`}
              title="이 목록에서 찾기·거르기"
              onClick={() =>
                setFilterOn((f) => {
                  if (f) {
                    setFilter("");
                    setFilterKw(null);
                    setKwPop(false);
                  }
                  return !f;
                })
              }
            >
              <Ico name="filter" />
            </button>
            {project &&
              templates.length > 0 &&
              place?.kind === "group" &&
              place.path !== project.templates && (
                <span className="tpl-wrap">
                  <button
                    className="tb"
                    title="템플릿으로 새 시트"
                    onClick={() => setTplMenu((x) => !x)}
                  >
                    ⧉
                  </button>
                  {tplMenu && (
                    <div className="menu-list pop">
                      {templates.map((tp) => (
                        <button
                          key={tp.path}
                          onClick={() => void newFromTemplate(tp)}
                        >
                          {tp.title || "제목 없는 템플릿"}
                        </button>
                      ))}
                    </div>
                  )}
                </span>
              )}
            {place?.kind !== "trash" && place?.kind !== "filter" && (
              <button
                className="tb"
                title="새 시트 (⌘N)"
                onClick={() => void newSheet()}
              >
                <Ico name="compose" />
              </button>
            )}
          </div>
          {filterOn && (
            <div className="list-find">
              <span className="find-box">
                <select
                  value={filterScope}
                  title="어디에서 찾을지"
                  onChange={(e) => setFilterScope(e.target.value as typeof filterScope)}
                >
                  <option value="all">전체</option>
                  <option value="title">제목</option>
                  <option value="text">본문</option>
                  <option value="keywords">키워드</option>
                </select>
                <input
                  autoFocus
                  placeholder="검색"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  onKeyDown={(e) => e.key === "Escape" && (setFilter(""), setFilterOn(false))}
                />
              </span>
              <span className="kw-wrap">
                <button
                  className={`tb kw-btn${filterKw ? " on" : ""}`}
                  title={filterKw ? `키워드 ‘${filterKw}’ (눌러서 바꾸기)` : "키워드로 거르기"}
                  onClick={() => setKwPop((x) => !x)}
                >
                  <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
                    <path d="M3 10.6V4.2c0-.7.5-1.2 1.2-1.2h6.4l6.1 6.1c.5.5.5 1.2 0 1.7l-5.9 5.9c-.5.5-1.2.5-1.7 0z" />
                    <circle cx="6.6" cy="6.6" r="1.2" />
                  </svg>
                </button>
                {kwPop && (
                  <div className="menu-list pop kw-pop">
                    {filterKw && (
                      <button onClick={() => (setFilterKw(null), setKwPop(false))}>✕ 키워드 거르기 풀기</button>
                    )}
                    {[...new Set(rows.flatMap((r) => r.keywords))].sort((a, b) => a.localeCompare(b, "ko")).map((k) => (
                      <button key={k} className={filterKw === k ? "on" : ""} onClick={() => (setFilterKw(k), setKwPop(false))}>
                        {filterKw === k ? "✓ " : ""}
                        {k}
                      </button>
                    ))}
                    {!rows.some((r) => r.keywords.length) && <p className="hint pad">이 목록에는 키워드가 없습니다</p>}
                  </div>
                )}
              </span>
            </div>
          )}
          <div className="list-head">
            <h2>{place?.name}</h2>
            {place?.kind === "opened" && (
              <button className="tb open-more" title="마크다운 파일 열기 (⇧⌘O)" onClick={() => void openFiles()}>
                ＋ 파일 열기…
              </button>
            )}
            {filterKw && (
              <button className="kw-chip" title="키워드 거르기 풀기" onClick={() => setFilterKw(null)}>
                {filterKw} ✕
              </button>
            )}
            {gMeta?.goal && (
              <span className="group-goal" title={`그룹 목표 ${gMeta.goal.target.toLocaleString()}자`}>
                <span className={`goal-ring${gMeta.goal.ratio >= 1 ? " done" : ""}`} style={{ ["--p" as string]: `${Math.min(1, gMeta.goal.ratio) * 360}deg` }} />
                {Math.round(gMeta.goal.ratio * 100)}%
              </span>
            )}
            {place?.kind === "filter" && !place.path.startsWith("builtin:") && (
              <>
                <button
                  className="tb"
                  title="필터 고치기"
                  onClick={() =>
                    setFilterEdit(
                      filters.find((f) => f.id === place.path) ?? null,
                    )
                  }
                >
                  ✎
                </button>
                <button
                  className="tb"
                  title="필터 지우기"
                  onClick={() => void deleteFilter(place.path)}
                >
                  🗑
                </button>
              </>
            )}
            {place?.kind === "trash" && (
              <button
                className="tb"
                title="휴지통 비우기 (되돌릴 수 없음)"
                onClick={() => void emptyTrash()}
              >
                <Ico name="trash" size={17} />
              </button>
            )}
          </div>
          <div
            className="rows"
            ref={listRef}
            tabIndex={0}
            onKeyDown={onListKey}
            onMouseDown={() =>
              requestAnimationFrame(() => listRef.current?.focus())
            }
            onContextMenu={(e) => {
              if ((e.target as HTMLElement).closest(".sheet")) return;
              e.preventDefault();
              setListCtx({ x: e.clientX, y: e.clientY });
            }}
          >
            {visibleRows.map((r, i) => (
              <button
                key={r.path}
                className={`sheet${current?.path === r.path ? " sel" : ""}${picked.includes(r.path) ? " picked" : ""}${r.material ? " material" : ""}`}
                data-drop={reorderable ? "sheet" : undefined}
                data-path={r.path}
                data-group={rowGroup(r.path)}
                data-next={
                  visibleRows[i + 1] &&
                  rowGroup(visibleRows[i + 1].path) === rowGroup(r.path)
                    ? visibleRows[i + 1].path
                    : ""
                }
                onMouseDown={(e) => {
                  if (place?.kind === "trash") return;
                  const paths = picked.includes(r.path)
                    ? visibleRows
                        .filter((x) => picked.includes(x.path))
                        .map((x) => x.path)
                    : [r.path];
                  beginDrag(
                    e,
                    "sheet",
                    paths,
                    r.title || "(빈 시트)",
                    (res) => void dropSheets(paths, res),
                  );
                }}
                onClick={(e) => {
                  if (dragJustEnded()) return;
                  if (e.altKey) return void openSide(r.path);
                  if (e.metaKey || e.ctrlKey || e.shiftKey) {
                    const base = picked.length
                      ? picked
                      : current
                        ? [current.path]
                        : [];
                    setPicked(
                      base.includes(r.path)
                        ? base.filter((x) => x !== r.path)
                        : [...base, r.path],
                    );
                    return;
                  }
                  setPicked([]);
                  listFocusOpen.current = true;
                  void open(r.path);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setCtx({ x: e.clientX, y: e.clientY, row: r });
                }}
              >
                {place?.kind === "opened" ? (
                  <>
                    {/* Ulysses ‘파일 열기’: 파일 이름 한 줄 + 어디 있는 파일인지 */}
                    <b className="fname" title={r.path}>
                      {r.path.split(/[/\\]/).pop()}
                    </b>
                    <span className="fdir" title={r.path}>
                      {r.path
                        .replace(/[/\\][^/\\]+$/, "")
                        .replace(/^\/Users\/[^/]+/, "~")}
                    </span>
                    <span
                      className="fclose"
                      title="‘파일 열기’에서 빼기 (파일은 그대로)"
                      onClick={(e) => {
                        e.stopPropagation();
                        void api.closeFile(r.path).then(() => {
                          if (current?.path === r.path) setCurrent(null);
                          void reloadRows();
                        });
                      }}
                    >
                      ✕
                    </span>
                  </>
                ) : (
                  <>
                <b>{r.title || "(빈 시트)"}</b>
                {r.preview && <span className="pv">{r.preview}</span>}
                <span className="meta">
                  {r.goal != null && (
                    <span className={`goal-ring${r.goal >= 1 ? " done" : ""}`} title={`목표 ${Math.round(r.goal * 100)}%`} style={{ ["--p" as string]: `${Math.min(1, r.goal) * 360}deg` }} />
                  )}
                  {fmtDate(r.modified)}
                  {r.favorite && " ★"}
                  {r.keywords.map((k) => (
                    <i key={k}>{k}</i>
                  ))}
                </span>
                  </>
                )}
                {place?.kind === "trash" && (
                  <span
                    className="restore"
                    onClick={(e) => {
                      e.stopPropagation();
                      void api
                        .restoreSheet(r.path)
                        .then(() => (void reloadRows(), say("되살렸습니다")));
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
            {!visibleRows.length && (
              <p className="empty">
                {place?.kind === "trash"
                  ? "휴지통이 비었습니다"
                  : place?.kind === "opened"
                    ? "연 파일이 없습니다 — 위 ‘＋ 파일 열기…’ 또는 ⇧⌘O, Finder에서 .md 파일을 끌어 놓아도 됩니다"
                    : place?.kind === "external"
                    ? ".md 파일이 없습니다 — ⌘N 으로 새 글"
                    : "시트 없음 — ⌘N 으로 새 시트"}
              </p>
            )}
          </div>
        </section>
      )}

      <main className={`edit${side && current && glueDocs.length < 2 ? " split" : ""}${prefs.editorLight ? " edit-light" : ""}`}
      >
        {!hideUI && (
          <div
            className={`toolbar${typing && prefs.autoHideToolbar ? " fade" : ""}`}
            data-tauri-drag-region
            onMouseDown={(e) => {
              // 단추를 눌러도 에디터의 초점과 고른 글이 그대로 남게 (맥에서 B·I·링크가 고른 글을 잃던 문제)
              if ((e.target as HTMLElement).closest("button")) e.preventDefault();
            }}
          >
            {panes < 2 && <span className="traffic-space" />}
            {/* 에디터만 보일 때: 사이드바·시트 목록 다시 보기 */}
            {panes < 2 && !hideUI && (
              <button className="tbtn" title="사이드바·시트 목록 보기 (⌘1)" onClick={() => setPanes(3)}>
                <Ico name="sidebar" />
              </button>
            )}
            {tb("nav") && (
              <span className="tgroup">
                <button
                  title="뒤로 (⌘[)"
                  disabled={!back.current.length}
                  onClick={goBack}
                >
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 20 20"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M12.5 4.5L7 10l5.5 5.5" />
                  </svg>
                </button>
                <button
                  title="앞으로 (⌘])"
                  disabled={!fwd.current.length}
                  onClick={goFwd}
                >
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 20 20"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M7.5 4.5L13 10l-5.5 5.5" />
                  </svg>
                </button>
              </span>
            )}
            {tb("quick") && (
              <button
                className="tbtn"
                title="빠르게 열기 (⌘O)"
                onClick={() => setPalette("open")}
              >
                <Ico name="search" />
              </button>
            )}
            <span className="grow" data-tauri-drag-region />
            {tb("ai") && (
              <button
                className={`tbtn ai-btn${aiOpen ? " on" : ""}`}
                title="쓰기 도구 — 다듬기·요약·이어 쓰기 (Claude)"
                onClick={() => setAiOpen((o) => !o)}
                disabled={!current || glueDocs.length > 1}
              >
                ✦
              </button>
            )}
            {tb("revision") && (
              <button
                className={`tbtn rev-btn${revision ? " on" : ""}`}
                title={`수정 모드 ${revision ? "끄기" : "켜기"} (⇧⌘R) — 고친 곳을 표시로 남김`}
                onClick={() => act("revision")}
              >
                <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 16.5h4.5L16 8a2.1 2.1 0 0 0-3-3l-8.5 8.5z" />
                  <path d="M11.5 6.5l3 3" />
                </svg>
              </button>
            )}
            {tb("typewriter") && (
              <button
                className={`tbtn tw-btn${twOn ? " on" : ""}`}
                title={`타자기 모드 ${twOn ? "끄기" : "켜기"} (⌃⌘T)`}
                onClick={() => act("typewriter")}
              >
                <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="2.5" y="8" width="15" height="8" rx="1.6" />
                  <path d="M6 8V3.5h8V8M5.5 11h1M9 11h2M13.5 11h1M7 13.5h6" />
                </svg>
              </button>
            )}
            {(tb("font") ||
              tb("bold") ||
              tb("italic") ||
              tb("link") ||
              tb("markup")) && (
              <span className="tgroup">
                {tb("font") && (
                  <button
                    className={`font-btn${fontPop !== null ? " on" : ""}`}
                    title="글꼴 · 크기 · 줄 높이"
                    onClick={(e) => {
                      const r = e.currentTarget.getBoundingClientRect();
                      setFontPop((x) =>
                        x === null ? r.left + r.width / 2 : null,
                      );
                    }}
                  >
                    가
                  </button>
                )}
                {tb("bold") && (
                  <button
                    title="굵게 (⌘B)"
                    onClick={() => editor.current?.wrap(mk.bold)}
                  >
                    <b>B</b>
                  </button>
                )}
                {tb("italic") && (
                  <button
                    title="기울임 (⌘I)"
                    onClick={() => editor.current?.wrap(mk.italic)}
                  >
                    <i>I</i>
                  </button>
                )}
                {tb("link") && (
                  <button
                    title="링크 (⌘K)"
                    onClick={() => editor.current?.link()}
                  >
                    <Ico name="link" />
                  </button>
                )}
                {tb("markup") && (
                  <button
                    title="문단 서식 — 제목·목록·인용 (전체 마크업 목록은 ⌘9)"
                    onClick={(e) => {
                      const r = e.currentTarget.getBoundingClientRect();
                      setParaMenu((m) => (m ? null : { x: r.left, y: r.bottom + 6 }));
                    }}
                    className="pilcrow"
                  >
                    ¶
                  </button>
                )}
              </span>
            )}
            {(tb("export") || tb("publish")) && (
              <span className="tgroup">
                {tb("export") && (
                  <button
                    title="내보내기 (⇧⌘E)"
                    onClick={() => setExportOpen(true)}
                  >
                    <Ico name="share" />
                  </button>
                )}
                {tb("publish") && (
                  <button
                    title="발행 (WordPress·Ghost·Micro.blog)"
                    onClick={() => setPublishOpen(true)}
                  >
                    <Ico name="publish" />
                  </button>
                )}
              </span>
            )}
            {!showDash && tb("dash") && (
              <button
                className="tbtn"
                title="대시보드 (⌘4)"
                onClick={() => setDash(true)}
              >
                <Ico name="panel" />
              </button>
            )}
          </div>
        )}
        {aiOpen && current && glueDocs.length < 2 && (
          <WritingTools
            editor={editor}
            hasKey={aiKey}
            onSettings={() => (setAiOpen(false), setSTab("ai"), setSettings(true))}
            onClose={() => setAiOpen(false)}
            say={say}
          />
        )}
        {glueDocs.length > 1 ? (
          <div className="glue" aria-label="붙여 보기">
            <div className="glue-head">
              붙여 보기 · 시트 {glueDocs.length}개
            </div>
            {glueDocs.map((d, i) => (
              <div key={d.path} className="glue-part">
                {i > 0 && <div className="glue-sep" />}
                <Editor
                  path={d.path}
                  text={d.text}
                  prefs={edPrefs}
                  onSave={save}
                  onStats={() => {}}
                  onCursor={() => {}}
                  imageSrc={imageSrc}
                  onOpenUrl={(u) => void openLink(u)}
                  onPasteImage={pasteImage}
                  focusOnOpen={() => false}
                  handle={(h) => {
                    if (h) glueRefs.current.set(d.path, h);
                  }}
                />
              </div>
            ))}
          </div>
        ) : current ? (
          <>
            {stats && !hideUI && (
              <button
                className={`counter-top${statPop ? " on" : ""}`}
                title="통계 보기"
                onClick={() => setStatPop((x) => !x)}
              >
                {counterText}
              </button>
            )}
            {isFile && <div className="file-bar">📄 {current.path}</div>}
            {(revision || revCount > 0) && !hideUI && (
              <div className={`rev-bar${revision ? "" : " off"}`}>
                <b>{revision ? "✎ 수정 모드" : "고친 곳 표시가 남아 있음"}</b>
                <span>· 고친 곳 {revCount}</span>
                <span className="grow" />
                {revCount > 0 && (
                  <>
                    <button title="이전 고친 곳" onClick={() => editor.current?.revStep(-1)}>
                      ◀
                    </button>
                    <button title="다음 고친 곳" onClick={() => editor.current?.revStep(1)}>
                      ▶
                    </button>
                    <button className="ok" title="커서 자리의 고친 곳 받기" onClick={() => !editor.current?.revResolve(true, false) && say("커서를 고친 곳에 두세요 (◀ ▶로 이동)")}>
                      받기
                    </button>
                    <button className="no" title="커서 자리의 고친 곳 버리기" onClick={() => !editor.current?.revResolve(false, false) && say("커서를 고친 곳에 두세요 (◀ ▶로 이동)")}>
                      버리기
                    </button>
                    <button className="ok" onClick={() => act("revAcceptAll")}>
                      모두 받기
                    </button>
                    <button className="no" onClick={() => act("revRejectAll")}>
                      모두 버리기
                    </button>
                  </>
                )}
                <button onClick={() => act("revision")}>{revision ? "끄기" : "수정 모드 켜기"}</button>
              </div>
            )}
            <div
              className="ed-row"
              onContextMenu={(e) => {
                if (!(e.target as HTMLElement).closest(".cm-editor")) return;
                const has = !!editor.current?.selection().text;
                const w = (a: string, z?: string) => () => editor.current?.wrap(a, z);
                showMenu(e, [
                  {
                    label: "잘라내기",
                    key: "⌘X",
                    off: !has,
                    run: async () => {
                      const sel = editor.current?.selection();
                      if (!sel?.text) return;
                      await navigator.clipboard.writeText(sel.text);
                      editor.current?.replaceRange(sel.from, sel.to, "");
                    },
                  },
                  {
                    label: "복사하기",
                    key: "⌘C",
                    off: !has,
                    run: async () => {
                      const t = editor.current?.selection().text;
                      if (t) await navigator.clipboard.writeText(t);
                      editor.current?.focus();
                    },
                  },
                  {
                    label: "붙여넣기",
                    key: "⌘V",
                    run: async () => {
                      try {
                        const t = await navigator.clipboard.readText();
                        if (t) editor.current?.insert(t);
                      } catch {
                        say("⌘V 로 붙여 넣으세요");
                      }
                    },
                  },
                  {},
                  { label: "굵게", key: "⌘B", run: w(mk.bold) },
                  { label: "기울임", key: "⌘I", run: w(mk.italic) },
                  { label: "하이라이트", run: w(mk.mark) },
                  { label: "지울 표시", run: w(mk.del) },
                  { label: "인라인 코멘트", run: w("++") },
                  { label: "링크…", key: "⌘K", run: () => editor.current?.link() },
                  { label: "각주", run: w("^[", "]") },
                  { label: "마크업 목록…", key: "⌘9", run: () => act("markup") },
                  {},
                  ...(!isFile && has
                    ? [
                        {
                          label: "고른 글을 노트로",
                          run: () => {
                            const t = editor.current?.selection().text.trim();
                            if (t && current) void api.addNote(current.path, t).then((x) => (setExtras(x), say("노트로 붙였습니다 (대시보드 › 노트)")));
                          },
                        },
                      ]
                    : []),
                  { label: "쓰기 도구 ✦…", run: () => setAiOpen(true) },
                  {},
                  { label: "모두 고르기", key: "⌘A", run: () => (editor.current?.focus(), document.execCommand("selectAll")) },
                ]);
              }}
            >
              <Editor
                key={current.path}
                path={current.path}
                text={current.text}
                prefs={edPrefs}
                revision={revision}
                onSave={save}
                onStats={(s, l, t) => {
                  setStats(s);
                  setLines(l);
                  setDocText(t);
                }}
                onCursor={setCursor}
                imageSrc={imageSrc}
                onOpenUrl={(u) => void openLink(u)}
                onPasteImage={pasteImage}
                focusOnOpen={() => {
                  const f = !listFocusOpen.current;
                  listFocusOpen.current = false;
                  return f;
                }}
                onSelection={setHasSel}
                onSelectionText={(s) => setSelStats(s ? statsOf(s) : null)}
                onTyping={() => setTyping(true)}
                handle={editor}
              />
              {side && (
                <div className="ed-side">
                  <div className="side-head">
                    <span className="nm">
                      {rows.find((r) => r.path === side.path)?.title ||
                        side.text.split("\n")[0].replace(/^#+\s*/, "") ||
                        "(빈 시트)"}
                    </span>
                    <button
                      title="왼쪽과 바꾸기"
                      onClick={() => void swapSide()}
                    >
                      ⇄
                    </button>
                    <button
                      title="나눈 화면 닫기"
                      onClick={() =>
                        void sideEditor.current?.flush().then(closeSide)
                      }
                    >
                      ✕
                    </button>
                  </div>
                  <Editor
                    key={`side:${side.path}`}
                    path={side.path}
                    text={side.text}
                    prefs={edPrefs}
                    onSave={save}
                    onStats={() => {}}
                    onCursor={() => {}}
                    imageSrc={imageSrc}
                    onOpenUrl={(u) => void openLink(u)}
                    onPasteImage={pasteImage}
                    focusOnOpen={() => false}
                    handle={sideEditor}
                  />
                </div>
              )}
            </div>
            {hasSel && !hideUI && (
              <div
                className="markup-bar"
                onMouseDown={(e) => e.preventDefault()}
              >
                {(
                  [
                    [mk.bold, mk.bold, <b key="b">B</b>, "굵게"],
                    [mk.italic, mk.italic, <i key="i">I</i>, "기울임"],
                    [
                      mk.mark,
                      mk.mark,
                      <span key="m" className="mk">
                        표시
                      </span>,
                      "하이라이트",
                    ],
                    [mk.del, mk.del, <s key="d">지움</s>, "지울 표시"],
                    ["++", "++", "코멘트", "인라인 코멘트"],
                    ["`", "`", "코드", "코드"],
                    ["[", "](https://)", "링크", "링크 (⌘K)"],
                    ["{", "}{>>메모<<}", "주석", "주석"],
                    ["^[", "]", "각주", "각주로"],
                  ] as const
                ).map(([a, z, label, title]) => (
                  <button
                    key={title}
                    title={title}
                    onClick={() => editor.current?.wrap(a, z)}
                  >
                    {label}
                  </button>
                ))}
                {!isFile && (
                  <button
                    title="고른 글을 이 시트의 노트로 (대시보드 › 노트)"
                    onClick={() => {
                      const t = editor.current?.selection().text.trim();
                      if (!t || !current) return;
                      void api.addNote(current.path, t).then((x) => (setExtras(x), say("노트로 붙였습니다 (대시보드 › 노트)")));
                    }}
                  >
                    노트로
                  </button>
                )}
              </div>
            )}
          </>
        ) : (
          <div className="blank">
            <p>시트를 고르거나 ⌘N 으로 새로 쓰세요</p>
            <p className="hint">
              .md 문서는 라이브러리의 ‘마크다운 폴더’ › 파일 열기 (⇧⌘O)
            </p>
          </div>
        )}
      </main>

      {showDash && current && (
        <aside className="dash" aria-label="대시보드">
          <div
            className="resizer left"
            title="끌어서 폭 바꾸기"
            onMouseDown={(e) => startResize(e, "dashW", -1)}
          />
          <div className="dash-top" data-tauri-drag-region>
            <span className="grow" data-tauri-drag-region />
            <button
              className="cbtn on"
              title="대시보드 닫기 (⌘4)"
              onClick={() => setDash(false)}
            >
              <Ico name="panel" />
            </button>
          </div>
          <div className="dash-tabs">
            {(
              [
                ["overview", "grid", "개요"],
                ["progress", "linechart", "진행·쓰기 기록"],
                ["outline", "listicon", "아웃라인·링크·각주·책갈피·표"],
                ["media", "images", "미디어·첨부파일"],
                ["notes", "comment", "주석·코멘트·노트"],
                ["proof", "spell", "교정 (맞춤법·띄어쓰기)"],
              ] as const
            ).map(([id, ic, label]) => (
              <button
                key={id}
                className={dashTab === id ? "on" : ""}
                title={label}
                onClick={() => setDashTab(id)}
              >
                <Ico name={ic} size={19} />
              </button>
            ))}
            <span className="grow" />
            <button
              className={dashMenu ? "on" : ""}
              title="보일 항목 고르기"
              onClick={() => setDashMenu((m) => !m)}
            >
              <Ico name="sliders" size={19} />
            </button>
          </div>
          <div className="dash-body">
            {dashTab === "proof" && (
              <ProofPanel
                editor={editor}
                docText={docText}
                hasKey={aiKey}
                say={say}
              />
            )}
            {dashTab === "progress" && current && (
              <div className="share-row">
                <span className="hint small">진행 이미지</span>
                <button onClick={() => void progressImage("copy")}>복사</button>
                <button onClick={() => void progressImage("save")}>저장…</button>
              </div>
            )}
            {dashTab === "overview" && !!docInfo?.published?.length && (
              <DashSection title="발행">
                <ul className="pub-list">
                  {docInfo.published.map((r) => (
                    <li key={r.account}>
                      <b>{r.site}</b>
                      <span>
                        {r.scheduled ? `예약 ${new Date(r.scheduled).toLocaleString("ko-KR")}` : `${r.draft ? "초안 · " : ""}${new Date(r.date).toLocaleString("ko-KR")}`}
                      </span>
                      {r.url && (
                        <a href="#" onClick={(e) => (e.preventDefault(), void api.openUrl(r.url!))}>
                          글 보기
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              </DashSection>
            )}
            {(dashTab === "overview" || dashTab === "progress") &&
              prefs.dashParts.progress && (
                <DashSection
                  title="진행상황"
                  action={
                    !isFile && (
                      <button
                        className={`dsec-act${goalOpen || goalView ? " on" : ""}`}
                        title="목표 정하기"
                        onClick={() => setGoalOpen((o) => !o)}
                      >
                        <Ico name="target" size={17} />
                      </button>
                    )
                  }
                >
                  {stats && (
                    <dl className="stats">
                      <dt>글자</dt>
                      <dd>
                        {selStats && (
                          <span className="selnum">
                            {selStats.chars.toLocaleString()} /{" "}
                          </span>
                        )}
                        {stats.chars.toLocaleString()}
                      </dd>
                      {dashTab === "progress" && (
                        <>
                          <dt>공백 뺀 글자</dt>
                          <dd>{stats.charsNoSpace.toLocaleString()}</dd>
                        </>
                      )}
                      <dt>단어 수</dt>
                      <dd>
                        {selStats && (
                          <span className="selnum">
                            {selStats.words.toLocaleString()} /{" "}
                          </span>
                        )}
                        {stats.words.toLocaleString()}
                      </dd>
                      {dashTab === "progress" && (
                        <>
                          <dt>문장</dt>
                          <dd>{stats.sentences}</dd>
                          <dt>문단</dt>
                          <dd>{stats.paragraphs}</dd>
                          <dt>원고지</dt>
                          <dd>{stats.manuscriptPages}매</dd>
                        </>
                      )}
                      <dt>읽기 시간</dt>
                      <dd>{mmss(stats.readingSeconds)}</dd>
                    </dl>
                  )}
                  {!isFile && (goalView || goalOpen) && (
                    <GoalBox
                      startEdit={!goalView}
                      onClose={() => setGoalOpen(false)}
                      view={goalView}
                      onSet={async (g) => {
                        await api.setGoal(current.path, g);
                        setGoalView(await api.goalView(current.path));
                      }}
                    />
                  )}
                </DashSection>
              )}
            {dashTab === "progress" && (
              <DashSection title="쓰기 기록">
                <HistoryChart days={30} refresh={stats?.chars ?? 0} />
              </DashSection>
            )}
            {dashTab === "overview" && prefs.dashParts.dates && docInfo && (
              <DashSection title="날짜">
                <dl className="stats">
                  <dt>만든 날</dt>
                  <dd>
                    <CreatedEdit value={docInfo.created} onSet={setCreated} />
                  </dd>
                  <dt>고친 날</dt>
                  <dd>{fmtDate(currentRow?.modified ?? docInfo.modified)}</dd>
                </dl>
              </DashSection>
            )}
            {dashTab === "overview" && prefs.dashParts.keywords && !isFile && (
              <DashSection
                title="키워드"
                action={
                  <button
                    className="dsec-act"
                    title="키워드 추가"
                    onClick={() =>
                      document
                        .querySelector<HTMLInputElement>(".keywords input")
                        ?.focus()
                    }
                  >
                    <Ico name="plusc" size={17} />
                  </button>
                }
              >
                <KeywordBox
                  row={currentRow}
                  allKeywords={kwPool}
                  onChange={(r) =>
                    setRows((rs) => rs.map((x) => (x.path === r.path ? r : x)))
                  }
                />
              </DashSection>
            )}
            {(dashTab === "overview" || dashTab === "outline") &&
              prefs.dashParts.outline && (
                <DashSection title="개요">
                  <ul className="outline">
                    {items.headings.map((h, i) => (
                      <li
                        key={h.at}
                        className={`lv${h.level}${cursor >= h.at - h.level - 1 && (i === items.headings.length - 1 || cursor < items.headings[i + 1].at - items.headings[i + 1].level - 1) ? " cur" : ""}`}
                        onClick={() => editor.current?.goto(h.at)}
                      >
                        <span className="oc">○</span> {h.text || "제목"}
                      </li>
                    ))}
                    {!items.headings.length && (
                      <li className="empty small">제목(#)이 없습니다</li>
                    )}
                  </ul>
                </DashSection>
              )}
            {dashTab === "outline" && prefs.dashParts.links && (
              <DashSection title="링크">
                <ItemList
                  items={items.links}
                  onGo={(a) => editor.current?.goto(a)}
                  empty="링크 없음"
                />
              </DashSection>
            )}
            {dashTab === "outline" && prefs.dashParts.footnotes && (
              <DashSection title="각주">
                <ItemList
                  items={items.footnotes}
                  onGo={(a) => editor.current?.goto(a)}
                  empty="각주 없음"
                />
              </DashSection>
            )}
            {dashTab === "outline" && (
              <>
                {extras && (
                  <DashSection title="책갈피" hide={prefs.dashParts.bookmarks === false}>
                    <BookmarksBox
                      path={current.path}
                      x={extras}
                      setX={setExtras}
                      line={() => editor.current?.currentLine() ?? ""}
                      text={() => editor.current?.text() ?? docText}
                      onGo={(a) => editor.current?.goto(a)}
                    />
                  </DashSection>
                )}
                <DashSection title="유입 링크" hide={prefs.dashParts.backlinks === false}>
                  <BacklinksBox
                    path={current.path}
                    onOpen={(p) => void open(p)}
                  />
                  <button className="link" onClick={() => void copyLink()}>
                    이 글 링크 복사
                  </button>
                </DashSection>
                <DashSection title="표" hide={prefs.dashParts.tables === false}>
                  <ItemList
                    items={items.tables}
                    onGo={(a) => editor.current?.goto(a)}
                    empty="표 없음"
                  />
                  <button
                    className="link"
                    onClick={() => editor.current?.insert(TABLE_TEMPLATE)}
                  >
                    ＋ 표 넣기
                  </button>
                </DashSection>
              </>
            )}
            {(dashTab === "media" ||
              (dashTab === "overview" &&
                prefs.dashParts.media &&
                items.images.length > 0)) && (
              <DashSection title="미디어">
                <ItemList
                  items={items.images.map((i) => ({
                    ...i,
                    text: `${i.text || "그림"}`,
                  }))}
                  onGo={(a) => editor.current?.goto(a)}
                  empty="본문에 그림이 없습니다"
                />
                <button className="link" onClick={() => void insertImages()}>
                  ＋ 본문에 그림 넣기
                </button>
                <p className="hint small">
                  그림을 복사해 본문에 붙여 넣거나(⌘V) 창에 끌어 놓아도 됩니다
                </p>
              </DashSection>
            )}
            {dashTab === "media" && extras && (
              <DashSection title="첨부파일" hide={prefs.dashParts.attachments === false}>
                <AttachBox
                  path={current.path}
                  x={extras}
                  setX={setExtras}
                  say={say}
                />
              </DashSection>
            )}
            {(dashTab === "notes" ||
              (dashTab === "overview" &&
                prefs.dashParts.annotations &&
                items.notes.length > 0)) && (
              <DashSection title="주석·코멘트">
                <ItemList
                  items={[...items.notes, ...items.commentBlocks].sort(
                    (a, b) => a.at - b.at,
                  )}
                  onGo={(a) => editor.current?.goto(a)}
                  empty="코멘트(++)·주석·표시 글이 없습니다"
                />
              </DashSection>
            )}
            {(dashTab === "notes" ||
              (dashTab === "overview" && !!extras?.notes.length)) &&
              extras && (
                <DashSection title="노트" hide={prefs.dashParts.notes === false}>
                  <NotesBox path={current.path} x={extras} setX={setExtras} />
                </DashSection>
              )}
            {dashTab === "progress" && !isFile && (
              <DashSection title="시트">
                <div className="flags">
                  <label>
                    <input
                      type="checkbox"
                      checked={!!currentRow?.favorite}
                      onChange={() => void toggleFlag("favorite")}
                    />{" "}
                    즐겨찾기
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={!!currentRow?.material}
                      onChange={() => void toggleFlag("material")}
                    />{" "}
                    추가자료 (통계·내보내기 제외)
                  </label>
                </div>
                <p className="hint small">
                  시트 목록에서 오른쪽 클릭하면 즐겨찾기·나누기·링크 복사·휴지통
                  메뉴가 나옵니다.
                </p>
              </DashSection>
            )}
          </div>

          {dashMenu && (
            <div className="dash-menu">
              {(
                [
                  ["progress", "진행상황"],
                  ["dates", "날짜"],
                  ["keywords", "키워드"],
                  ["outline", "개요"],
                  ["links", "링크"],
                  ["footnotes", "각주"],
                  ["media", "미디어"],
                  ["annotations", "주석"],
                  ["backlinks", "유입 링크"],
                  ["bookmarks", "책갈피"],
                  ["tables", "표"],
                  ["notes", "노트"],
                  ["attachments", "첨부파일"],
                ] as const
              ).map(([k, l]) => (
                <label key={k}>
                  <input
                    type="checkbox"
                    checked={
                      ["backlinks", "bookmarks", "tables", "notes", "attachments"].includes(k)
                        ? prefs.dashParts[k] !== false
                        : !!prefs.dashParts[k]
                    }
                    onChange={(e) =>
                      setPrefs({
                        ...prefs,
                        dashParts: {
                          ...prefs.dashParts,
                          [k]: e.target.checked,
                        },
                      })
                    }
                  />{" "}
                  {l}
                </label>
              ))}
            </div>
          )}
        </aside>
      )}

      {palette === "open" && (
        <Palette
          placeholder="시트 제목 (초성도 됨: ㅂㄷ → 바다)"
          load={async (q) =>
            (await api.quickOpen(q)).map((f) => ({
              key: f.path,
              title: f.title,
              sub: f.snippet,
            }))
          }
          onPick={(it) => (setPalette(null), void open(it.key))}
          onClose={() => setPalette(null)}
        />
      )}
      {palette === "search" && (
        <Palette
          placeholder="라이브러리 전체에서 찾기"
          load={async (q) =>
            q.trim()
              ? (await api.search(q)).map((f) => ({
                  key: f.path,
                  title: f.title,
                  sub: f.snippet,
                }))
              : []
          }
          onPick={(it) => (setPalette(null), void open(it.key))}
          onClose={() => setPalette(null)}
        />
      )}
      {palette === "markup" && (
        <Palette
          placeholder="마크업 (글자를 쳐서 고르기)"
          load={async (q) =>
            MARKUPS.filter((m) => m.title.includes(q.trim())).map((m) => ({
              key: m.key,
              title: m.title,
              sub: `${m.before}${m.after ?? (m.line ? "" : m.before)}`,
            }))
          }
          onPick={(it) => {
            setPalette(null);
            const m = MARKUPS.find((x) => x.key === it.key)!;
            if (m.key.startsWith("tbl:")) {
              if (!editor.current?.tableOp(m.key.slice(4) as "rowBelow"))
                say("표 안에 커서를 두고 쓰세요");
              return;
            }
            applyMarkup(m.key);
          }}
          onClose={() => setPalette(null)}
        />
      )}

      {settings && (
        <div className="overlay" onMouseDown={() => setSettings(false)}>
          <div
            className="panel"
            onMouseDown={(e) => e.stopPropagation()}
            role="dialog"
            aria-label="설정"
            data-settings="1"
          >
            <h2>설정</h2>
            <div className="s-tabs" role="tablist">
              {(
                [
                  ["general", "일반"],
                  ["library", "라이브러리"],
                  ["editor", "에디터"],
                  ["look", "모양"],
                  ["markup", "마크업"],
                  ["ai", "쓰기 도구"],
                  ["accounts", "계정"],
                  ["backup", "백업·가져오기"],
                ] as const
              ).map(([k, label]) => (
                <button key={k} role="tab" aria-selected={sTab === k} className={sTab === k ? "on" : ""} onClick={() => setSTab(k)}>
                  {label}
                </button>
              ))}
            </div>
            {sTab === "editor" && (
            <>
            <label>
              본문 크기{" "}
              <input
                type="range"
                min={10}
                max={30}
                value={prefs.fontSize}
                onChange={(e) =>
                  setPrefs({ ...prefs, fontSize: +e.target.value })
                }
              />{" "}
              {prefs.fontSize}
            </label>
            <label>
              제목 크기 (#){" "}
              <select value={prefs.headingSize ?? "4XL"} onChange={(e) => setPrefs({ ...prefs, headingSize: e.target.value as HeadingSize })}>
                {(["S", "M", "L", "XL", "2XL", "3XL", "4XL", "5XL"] as const).map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </label>
            <label>
              제목 글꼴 (#)
              <select value={prefs.headingFont ?? ""} onChange={(e) => setPrefs({ ...prefs, headingFont: e.target.value })} style={{ fontFamily: prefs.headingFont ? fontCss(prefs.headingFont) : undefined }}>
                <option value="">본문과 같게</option>
                <option value="serif">명조 (바탕)</option>
                <option value="sans">고딕</option>
                <option value="mono">고정폭</option>
                <option value="ggbatang">경기천년바탕</option>
                <option value="ggtitle">경기천년제목</option>
                {(sysFonts ?? []).map((f) => (
                  <option key={f.family} value={`sys:${f.family}`}>
                    {f.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              행 폭{" "}
              <input
                type="range"
                min={24}
                max={60}
                value={prefs.lineWidth}
                onChange={(e) =>
                  setPrefs({ ...prefs, lineWidth: +e.target.value })
                }
              />{" "}
              {prefs.lineWidth}em
            </label>
            <label>
              본문 글꼴
              <select
                value={prefs.font}
                onChange={(e) => setPrefs({ ...prefs, font: e.target.value })}
                style={{ fontFamily: fontCss(prefs.font) }}
              >
                <optgroup label="기본">
                  <option value="serif">명조 (바탕)</option>
                  <option value="sans">고딕</option>
                  <option value="mono">고정폭</option>
                  <option value="ggbatang">경기천년바탕</option>
                  <option value="ggtitle">경기천년제목</option>
                </optgroup>
                <optgroup
                  label={
                    sysFonts
                      ? `이 맥에 설치된 글꼴 (${sysFonts.length})`
                      : "설치된 글꼴 읽는 중…"
                  }
                >
                  {(sysFonts ?? []).map((f) => (
                    <option key={f.family} value={`sys:${f.family}`}>
                      {f.label}
                    </option>
                  ))}
                  {prefs.font.startsWith("sys:") &&
                    !sysFonts?.some(
                      (f) => `sys:${f.family}` === prefs.font,
                    ) && (
                      <option value={prefs.font}>{prefs.font.slice(4)}</option>
                    )}
                </optgroup>
              </select>
            </label>
            <label>
              줄 높이{" "}
              <input
                type="range"
                min={1.3}
                max={2.6}
                step={0.05}
                value={prefs.lineHeight}
                onChange={(e) =>
                  setPrefs({ ...prefs, lineHeight: +e.target.value })
                }
              />{" "}
              {prefs.lineHeight.toFixed(2)}
            </label>
            <label>
              문단 간격{" "}
              <input
                type="range"
                min={0}
                max={1.5}
                step={0.1}
                value={prefs.paraSpace}
                onChange={(e) =>
                  setPrefs({ ...prefs, paraSpace: +e.target.value })
                }
              />{" "}
              {prefs.paraSpace}em
            </label>
            <label>
              첫 줄 들여쓰기{" "}
              <input
                type="range"
                min={0}
                max={3}
                step={0.5}
                value={prefs.indent}
                onChange={(e) =>
                  setPrefs({ ...prefs, indent: +e.target.value })
                }
              />{" "}
              {prefs.indent}em
            </label>
            <label>
              커서 굵기{" "}
              <input
                type="range"
                min={1}
                max={4}
                step={1}
                value={prefs.caret}
                onChange={(e) => setPrefs({ ...prefs, caret: +e.target.value })}
              />{" "}
              {prefs.caret}px
            </label>
            <label>
              <input
                type="checkbox"
                checked={prefs.imagePreview}
                onChange={(e) =>
                  setPrefs({ ...prefs, imagePreview: e.target.checked })
                }
              />{" "}
              본문 그림 미리보기
            </label>
            </>
            )}
            {sTab === "look" && (
            <>
            <h3>밝기</h3>
            <label>
              밝게·어둡게
              <select
                value={prefs.theme}
                onChange={(e) =>
                  setPrefs({
                    ...prefs,
                    theme: e.target.value as Prefs["theme"],
                  })
                }
              >
                <option value="system">시스템 따라</option>
                <option value="light">밝게</option>
                <option value="dark">어둡게</option>
              </select>
            </label>
            <label>
              <input type="checkbox" checked={!!prefs.vibrant} onChange={(e) => setPrefs({ ...prefs, vibrant: e.target.checked })} /> 반투명 사이드바 (뒤 바탕화면이 비침 · 맥)
            </label>
            <label>
              <input type="checkbox" checked={!!prefs.editorLight} onChange={(e) => setPrefs({ ...prefs, editorLight: e.target.checked })} /> 어두운 테마에서도 에디터는 밝게
            </label>
            <h3>테마</h3>
            <ThemeSettings
              name={prefs.themeName ?? "default"}
              custom={prefs.customTheme ?? null}
              onChange={(themeName, customTheme) =>
                setPrefs({ ...prefs, themeName, customTheme })
              }
            />
            <h3>도구 막대 (보일 단추)</h3>
            <ToolbarSettings
              hidden={prefs.hiddenTools ?? []}
              onChange={(hiddenTools) => setPrefs({ ...prefs, hiddenTools })}
            />
            </>
            )}
            {sTab === "editor" && (
            <>
            <h3>에디터 보기</h3>
            <label>
              <input type="checkbox" checked={!!prefs.paraNumbers} onChange={(e) => setPrefs({ ...prefs, paraNumbers: e.target.checked })} /> 문단 번호 (왼쪽 여백)
            </label>
            <label>
              그림 미리보기 높이
              <select value={prefs.imgLines ?? 0} onChange={(e) => setPrefs({ ...prefs, imgLines: Number(e.target.value) })}>
                <option value={0}>제한 없음</option>
                {[3, 5, 8, 12, 20].map((n) => (
                  <option key={n} value={n}>
                    {n}줄까지
                  </option>
                ))}
              </select>
            </label>
            <label>
              <input type="checkbox" checked={!!prefs.imgGray} onChange={(e) => setPrefs({ ...prefs, imgGray: e.target.checked })} /> 그림 미리보기 흑백
            </label>
            </>
            )}
            {sTab === "general" && (
            <>
            <h3>관리 · 도움말</h3>
            <div className="row-btns left">
              <button onClick={() => (setSettings(false), setKwOpen(true))}>
                키워드 관리…
              </button>
              <button onClick={() => (setSettings(false), setHelpOpen("all"))}>
                도움말
              </button>
              <button onClick={() => (setSettings(false), setHelpOpen("keys"))}>
                단축키 목록
              </button>
            </div>
            </>
            )}
            {sTab === "markup" && (
            <>
            <h3>마크업</h3>
            <div className="mk-grid">
              {(
                [
                  ["bold", "굵게", ["**", "__"]],
                  ["italic", "기울임", ["_", "*"]],
                  ["mark", "하이라이트", ["::", "=="]],
                  ["del", "지운 글", ["||", "~~"]],
                ] as const
              ).map(([key, label, opts]) => (
                <label key={key}>
                  {label}
                  <select
                    value={mk[key]}
                    onChange={(e) =>
                      setPrefs({
                        ...prefs,
                        marks: { ...mk, [key]: e.target.value },
                      })
                    }
                  >
                    {opts.map((o) => (
                      <option key={o} value={o}>
                        {o}글{o}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            <p className="hint small">
              두 가지 표시 모두 알아봅니다. 고른 것은 B·I 단추·⌘B·⌘I·마크업
              막대가 넣는 표시입니다. 수식은 $…$ · $$…$$, 코드 강조는 ```언어
              (js·ts·python·rust·css·html·json·java·c·cpp·go).
            </p>
            <label>
              <input
                type="checkbox"
                checked={prefs.pasteMd !== false}
                onChange={(e) =>
                  setPrefs({ ...prefs, pasteMd: e.target.checked })
                }
              />{" "}
              서식 있는 글(웹·워드)을 붙여 넣으면 마크다운으로 바꾸기
            </label>
            </>
            )}
            {sTab === "editor" && (
            <>
            <h3>집중</h3>
            <label>
              <input type="checkbox" checked={twOn} onChange={() => act("typewriter")} />{" "}
              타자기 모드 (⌃⌘T · 보기 메뉴 · 도구 막대) — 아래 강조·고정 스크롤을 함께 켜고 끔
            </label>
            <label>
              <input
                type="checkbox"
                checked={prefs.autoHideToolbar}
                onChange={(e) =>
                  setPrefs({ ...prefs, autoHideToolbar: e.target.checked })
                }
              />{" "}
              쓰는 동안 도구 막대 숨기기
            </label>
            <label>
              강조
              <select
                value={prefs.highlight}
                onChange={(e) =>
                  setPrefs({
                    ...prefs,
                    highlight: e.target.value as Prefs["highlight"],
                    // 고르면 타자기 모드도 켜짐 (끈 채로 고르면 아무 일도 없어 보이므로)
                    typewriterOff: false,
                  })
                }
              >
                <option value="off">끔</option>
                <option value="line">줄만 또렷하게</option>
                <option value="sentence">문장만 또렷하게</option>
                <option value="paragraph">문단만 또렷하게</option>
              </select>
            </label>
            <label>
              고정 스크롤
              <select
                value={prefs.fixed}
                onChange={(e) =>
                  setPrefs({
                    ...prefs,
                    fixed: e.target.value as Prefs["fixed"],
                    // 고르면 타자기 모드도 켜짐 (끈 채로 고르면 아무 일도 없어 보이므로)
                    typewriterOff: false,
                  })
                }
              >
                <option value="off">끔</option>
                <option value="top">위</option>
                <option value="middle">가운데</option>
                <option value="bottom">아래</option>
                <option value="variable">자유 (쓸 때만 고정)</option>
              </select>
            </label>
            <label>
              <input
                type="checkbox"
                checked={prefs.marker}
                onChange={(e) =>
                  setPrefs({ ...prefs, marker: e.target.checked })
                }
              />{" "}
              현재 줄 표시
            </label>
            </>
            )}
            {sTab === "library" && (
            <>
            <h3>시트 목록</h3>
            <label>
              미리보기 줄 수{" "}
              <input
                type="range"
                min={0}
                max={5}
                step={1}
                value={prefs.previewLines}
                onChange={(e) =>
                  setPrefs({ ...prefs, previewLines: +e.target.value })
                }
              />{" "}
              {prefs.previewLines}줄
            </label>
            <p className="hint small">정렬은 시트 목록 빈 곳을 오른쪽 클릭하거나 보기 › 시트 정렬에서 고릅니다.</p>
            <h3>사이드바 순서</h3>
            <div className="sec-order">
              {secList.map((id, i) => (
                <div key={id}>
                  <span>{SECTIONS.find(([k]) => k === id)?.[1]}</span>
                  <button disabled={i === 0} onClick={() => moveSection(id, -1)} title="위로">
                    ↑
                  </button>
                  <button disabled={i === secList.length - 1} onClick={() => moveSection(id, 1)} title="아래로">
                    ↓
                  </button>
                </div>
              ))}
            </div>
            </>
            )}
            {sTab === "accounts" && (
            <>
            <h3>발행 계정</h3>
            <AccountSettings />
            </>
            )}
            {sTab === "ai" && (
            <>
            <h3>쓰기 도구 (Claude)</h3>
            <AiKeySettings hasKey={aiKey} onChange={setAiKey} say={say} />
            </>
            )}
            {sTab === "backup" && (
            <>
            <h3>백업</h3>
            <div className="update-row">
              <span>원고는 1시간마다 자동 백업 (시간·일·주·월)</span>
              <button
                onClick={() =>
                  void api.backupNow().then(
                    () => say("지금 백업했습니다"),
                    (e) => say(String(e)),
                  )
                }
              >
                지금 백업
              </button>
              <button
                onClick={() =>
                  void api.openBackups().catch((e) => say(String(e)))
                }
              >
                백업 폴더
              </button>
            </div>
            <div className="row-btns left">
              <button onClick={() => (setSettings(false), setBkOpen(true))}>백업 되살리기…</button>
            </div>
            <h3>가져오기 · 옮기기</h3>
            <div className="row-btns left">
              <button onClick={() => (setSettings(false), void importDocs())}>문서 가져오기 (Word·RTF·HTML)…</button>
              <button onClick={() => (setSettings(false), void importFolder())}>폴더 → 프로젝트…</button>
              <button onClick={() => (setSettings(false), void importProjectFile())}>프로젝트 파일…</button>
            </div>
            </>
            )}
            {sTab === "general" && (
            <>
            <h3>버전</h3>
            <div className="update-row">
              <span>글방 v2 {version}</span>
              {update?.available ? (
                <button
                  onClick={() => void installUpdate()}
                  disabled={updating !== "idle"}
                >
                  {updating === "installing"
                    ? "업데이트 중…"
                    : `${update.latest}(으)로 업데이트`}
                </button>
              ) : (
                <button
                  onClick={() => void checkUpdate()}
                  disabled={updating !== "idle"}
                >
                  {updating === "checking" ? "확인 중…" : "업데이트 확인"}
                </button>
              )}
            </div>
            <p className="hint small">
              업데이트할 때마다 원고를 먼저 백업하고, 쓰던 앱은 ‘이전 버전’
              보관함에 남깁니다 (최근 3개).{" "}
              <button
                className="link inline"
                onClick={() =>
                  void api.openPreviousVersions().catch((e) => say(String(e)))
                }
              >
                이전 버전 보관함 열기
              </button>
            </p>
            <p className="hint">
              <span className="todo-chip">보라색 점선</span> 은 아직 준비 중인
              기능입니다 (누르면 만들 단계를 알려 줌).
              <br />
              ⌘1 3칸 · ⌘2 2칸 · ⌘3 에디터만 · ⌘4 대시보드 · ⌘. 화면 숨기기 · ⌘O
              빠르게 열기 · ⇧⌘O 파일 열기 · ⇧⌘F 검색 · ⌘9 마크업 · ⇧⌘E 내보내기
              · ⌘[ ⌘] 뒤로·앞으로
            </p>
            </>
            )}
          </div>
        </div>
      )}

      {exportOpen && (
        <div className="overlay" onMouseDown={() => setExportOpen(false)}>
          {!exAdv ? (
          <div className={`panel export-simple${pvDark ? " pv-dark" : ""}${exZoom ? " exs-zoomed" : ""}`} onMouseDown={(e) => (e.stopPropagation(), setExMore(false), setExStylePop(false))} role="dialog" aria-label="내보내기">
            <div className="exs-top">
              {/* 맥 창 단추 (Ulysses 내보내기 창처럼): 닫기 · 앱 창 내리기 · 크게 */}
              <span className="traffic">
                <button className="tl tl-close" title="닫기 (esc)" aria-label="닫기" onClick={() => setExportOpen(false)}>
                  <svg viewBox="0 0 12 12"><path d="M3.5 3.5l5 5M8.5 3.5l-5 5" /></svg>
                </button>
                <button
                  className="tl tl-min"
                  title="창 내리기 (Dock으로)"
                  aria-label="창 내리기"
                  onClick={() => void import("@tauri-apps/api/window").then(({ getCurrentWindow }) => getCurrentWindow().minimize()).catch(() => undefined)}
                >
                  <svg viewBox="0 0 12 12"><path d="M3 6h6" /></svg>
                </button>
                <button className="tl tl-zoom" title={exZoom ? "원래 크기로" : "크게 (창 가득)"} aria-label="크게" onClick={() => setExZoom((x) => !x)}>
                  <svg viewBox="0 0 12 12"><path d="M3 6h6M6 3v6" /></svg>
                </button>
              </span>
              <button className={`exs-round${pvDark ? " on" : ""}`} title={pvDark ? "미리보기 낮 (흰 쪽)" : "미리보기 밤 (어두운 쪽)"} onClick={() => setPvDark((x) => !x)}>
                <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                  <circle cx="10" cy="10" r="3.4" />
                  <path d="M10 1.8v2M10 16.2v2M1.8 10h2M16.2 10h2M4.2 4.2l1.4 1.4M14.4 14.4l1.4 1.4M4.2 15.8l1.4-1.4M14.4 5.6l1.4-1.4" />
                </svg>
              </button>
              <span className="grow" />
              <label className="exs-format" title="내보낼 형식">
                <select value={exFormat} onChange={(e) => setExFormat(e.target.value as typeof exFormat)}>
                  <option value="pdf">PDF</option>
                  <option value="docx">Word</option>
                  <option value="epub">ePub</option>
                  <option value="rtf">RTF</option>
                  <option value="html">HTML</option>
                  <option value="md">Markdown</option>
                  <option value="textpack">TextBundle</option>
                  <option value="txt">텍스트</option>
                </select>
                <span aria-hidden>⇕</span>
              </label>
              <span className="grow" />
              <button className="exs-adv" title="고급: 범위·스타일 목록·표지·발행 탭" onClick={() => setExAdvKeep(true)}>
                고급
              </button>
              <span className="exs-more-wrap" onMouseDown={(e) => e.stopPropagation()}>
                <button
                  className="exs-round"
                  title="더 보기 · 공유"
                  onClick={() => {
                    setExStylePop(false);
                    setOpenWithOpen(false);
                    const open = !exMore;
                    setExMore(open);
                    if (!open || exFormat === "pdf") return setShare(null);
                    // 공유하려면 파일이 있어야 하므로 임시로 내보내 둔다
                    const t = exTarget();
                    const paths = exScope === "sheet" && current ? [current.path] : rows.map((r) => r.path);
                    if (!paths.length) return;
                    setShareBusy(true);
                    void api
                      .exportTemp(paths, exFormat, t.title, styleId, author, exFormat === "epub" ? cover : undefined)
                      .then(async (path) => {
                        const [targets, apps] = await Promise.all([api.shareTargets(path).catch(() => []), api.openWithApps(path).catch(() => [])]);
                        setShare({ path, targets, apps });
                      })
                      .catch((e) => say(`공유할 파일을 만들지 못했습니다: ${e}`))
                      .finally(() => setShareBusy(false));
                  }}
                >
                  •••
                </button>
                {exMore && (
                  <div className="menu-list pop exs-more">
                    {exFormat === "pdf" ? (
                      <>
                        <button onClick={() => (setExMore(false), void doExport("pdf", exScope), say("인쇄 창 왼쪽 아래 ‘PDF ▾’에서 미리보기로 열기·메일·메시지·AirDrop으로 보낼 수 있습니다"))}>
                          공유… (인쇄 창 ‘PDF ▾’에서)
                        </button>
                        <div className="ctx-sep" />
                      </>
                    ) : shareBusy ? (
                      <>
                        <div className="ctx-label">공유 준비 중…</div>
                        <div className="ctx-sep" />
                      </>
                    ) : (
                      share && (
                        <>
                          {exFormat === "epub" && (
                            <button onClick={() => (setExMore(false), void api.openWith(share.path, "Books").catch((e) => say(String(e))))}>도서에서 열기</button>
                          )}
                          <button onClick={() => (setExMore(false), void api.openPath(share.path).catch((e) => say(String(e))))}>기본 앱으로 열기</button>
                          {share.apps.length > 0 && (
                            <div className="exs-sub-wrap">
                              <button className={openWithOpen ? "on" : ""} onMouseEnter={() => setOpenWithOpen(true)} onClick={() => setOpenWithOpen((x) => !x)}>
                                <span className="grow-l">다음으로 열기</span>›
                              </button>
                              {openWithOpen && (
                                <div className="menu-list pop exs-sub">
                                  {share.apps.map((a) => (
                                    <button key={a.path} onClick={() => (setExMore(false), void api.openWith(share.path, a.path).catch((e) => say(String(e))))}>
                                      {a.name}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                          {share.targets.length > 0 && <div className="ctx-sep" />}
                          {share.targets.map((t) => (
                            <button key={t.id} onMouseEnter={() => setOpenWithOpen(false)} onClick={() => (setExMore(false), void api.sharePerform(share.path, t.id).catch((e) => say(String(e))))}>
                              {t.title}
                            </button>
                          ))}
                          <div className="ctx-sep" />
                          <button onMouseEnter={() => setOpenWithOpen(false)} onClick={() => (setExMore(false), void api.shareMail(share.path).catch((e) => say(String(e))))}>Mail에 첨부…</button>
                          <div className="ctx-sep" />
                        </>
                      )
                    )}
                    <div className="ctx-label">무엇을</div>
                    <button disabled={!current} onClick={() => (setExScope("sheet"), setExMore(false))}>
                      <span className="ck">{exScope === "sheet" ? "✓" : ""}</span>이 시트
                    </button>
                    <button onClick={() => (setExScope("group"), setExMore(false))}>
                      <span className="ck">{exScope === "group" ? "✓" : ""}</span>‘{place?.name ?? ""}’ 전체 ({rows.length}개)
                    </button>
                    <div className="ctx-sep" />
                    <button onClick={() => (setExMore(false), void copyAs("rich", exScope))}>서식 있는 글로 복사</button>
                    <button onClick={() => (setExMore(false), void copyAs("md", exScope))}>마크다운으로 복사</button>
                    <button onClick={() => (setExMore(false), void copyAs("html", exScope))}>HTML로 복사</button>
                    <div className="ctx-sep" />
                    {pubAccounts.map((a) => (
                      <button key={a.id} onClick={() => (setExMore(false), setExportOpen(false), setPublishAccount(a.id), setPublishOpen(true))}>
                        {a.name}에 발행…
                      </button>
                    ))}
                    <button onClick={() => (setExMore(false), setExportOpen(false), setSTab("accounts"), setSettings(true))}>발행 계정 추가…</button>
                    <div className="ctx-sep" />
                    <button onClick={() => (setExMore(false), setExportOpen(false))}>닫기 (esc)</button>
                  </div>
                )}
              </span>
              <button className="primary exs-go" disabled={exScope === "sheet" && !current} onClick={() => void doExport(exFormat, exScope)}>
                내보내기
              </button>
            </div>
            {["pdf", "docx", "epub", "rtf", "html"].includes(exFormat) && (
              <div className="exs-style-wrap" onMouseDown={(e) => e.stopPropagation()}>
                <button className="exs-style" title="스타일 바꾸기" onClick={() => (setExStylePop((x) => !x), setExMore(false))}>
                  <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
                    <circle cx="10" cy="10" r="2.6" />
                    <path d="M10 2.5v2.2M10 15.3v2.2M2.5 10h2.2M15.3 10h2.2M4.7 4.7l1.6 1.6M13.7 13.7l1.6 1.6M4.7 15.3l1.6-1.6M13.7 6.3l1.6-1.6" />
                  </svg>
                  {styles.find((x) => x.id === styleId)?.name ?? "스타일"} · {styles.find((x) => x.id === styleId)?.paper ?? "A4"}
                </button>
                {exStylePop && (
                  <div className="menu-list pop exs-styles">
                    {styles.map((st) => (
                      <button key={st.id} onClick={() => (pickStyle(st.id), setExStylePop(false))}>
                        <span className="ck">{styleId === st.id ? "✓" : ""}</span>
                        {st.name}
                        {st.builtin ? "" : " ★"}
                      </button>
                    ))}
                    <div className="ctx-sep" />
                    <button onClick={() => (setExStylePop(false), setStyleEdit(styles.find((x) => x.id === styleId) ?? styles[0] ?? null))}>스타일 편집…</button>
                  </div>
                )}
              </div>
            )}
            <div className="exs-preview">
              <ExportPreview key={`s-${exFormat}-${exScope}`} format={exFormat} styleId={styleId} author={author} target={exTarget} fit />
            </div>
          </div>
          ) : (
          <div className="panel export-panel" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="내보내기">
            <div className="ex-head">
              <h2>내보내기</h2>
              <button className="ex-simple-btn" title="간단한 화면으로 (Ulysses식)" onClick={() => setExAdvKeep(false)}>
                간단히
              </button>
              <div className="ex-formats" role="tablist">
                {(
                  [
                    ["pdf", "PDF"],
                    ["docx", "Word"],
                    ["epub", "ePub"],
                    ["rtf", "RTF"],
                    ["html", "HTML"],
                    ["md", "Markdown"],
                    ["textpack", "TextBundle"],
                    ["txt", "텍스트"],
                  ] as const
                ).map(([f, label]) => (
                  <button key={f} role="tab" aria-selected={exFormat === f} className={exFormat === f ? "on" : ""} onClick={() => setExFormat(f)}>
                    {label}
                  </button>
                ))}
                {/* 발행 대상도 같은 줄에 (Ulysses) */}
                {pubAccounts.map((a) => (
                  <button key={a.id} className="pub-tab" title={`${a.name}에 발행`} onClick={() => (setExportOpen(false), setPublishAccount(a.id), setPublishOpen(true))}>
                    {a.name}
                  </button>
                ))}
                <button className="pub-tab add" title="발행 계정 추가 (설정 › 계정)" onClick={() => (setExportOpen(false), setSTab("accounts"), setSettings(true))}>
                  ＋ 발행
                </button>
              </div>
            </div>
            <div className="ex-body">
              <div className="ex-left">
                <h3>무엇을</h3>
                <label>
                  <input type="radio" checked={exScope === "sheet"} disabled={!current} onChange={() => setExScope("sheet")} /> 이 시트
                </label>
                <label>
                  <input type="radio" checked={exScope === "group"} onChange={() => setExScope("group")} /> ‘{place?.name ?? ""}’ 전체 ({rows.length}개)
                </label>
                {["pdf", "docx", "epub", "rtf", "html"].includes(exFormat) && (
                  <>
                    <h3>스타일</h3>
                    {/* Ulysses처럼 스타일을 작은 쪽 그림으로 줄지어 보이고 눌러서 고름 */}
                    <div className="style-cards">
                      {styles.map((st) => (
                        <button
                          key={st.id}
                          className={`style-card${styleId === st.id ? " on" : ""}`}
                          title={`${st.name} — ${st.size}pt · 줄 간격 ${st.lineHeight}${st.justify ? " · 양쪽 맞춤" : ""}`}
                          onClick={() => pickStyle(st.id)}
                          onDoubleClick={() => setStyleEdit(st)}
                        >
                          <span
                            className="sc-page"
                            style={{
                              fontFamily: st.font === "sans" ? FONTS.sans : st.font === "mono" ? FONTS.mono : FONTS.serif,
                              textAlign: st.justify ? "justify" : "left",
                            }}
                          >
                            <b style={{ textAlign: st.centerHeadings ? "center" : "left" }}>제목</b>
                            <i style={{ textIndent: st.indent ? "1em" : 0, lineHeight: st.lineHeight * 0.8 }}>가나다라 마바사 아자차카 타파하 가나다라</i>
                          </span>
                          <span className="sc-name">
                            {st.name}
                            {st.builtin ? "" : " ★"}
                          </span>
                        </button>
                      ))}
                    </div>
                    <div className="ex-style">
                      <button onClick={() => setStyleEdit(styles.find((s) => s.id === styleId) ?? styles[0] ?? null)}>스타일 편집…</button>
                    </div>
                    <div className="ex-style">
                      <button
                        onClick={async () => {
                          const { save } = await import("@tauri-apps/plugin-dialog");
                          const st = styles.find((x) => x.id === styleId);
                          const dest = await save({ defaultPath: `${st?.name ?? "스타일"}.gbstyle`, filters: [{ name: "글방 스타일", extensions: ["gbstyle"] }] });
                          if (dest) await api.exportStyleFile(styleId, dest).then(() => say("스타일을 파일로 저장했습니다"), (e) => say(String(e)));
                        }}
                      >
                        스타일 파일로…
                      </button>
                      <button
                        onClick={async () => {
                          const { open: pickFile } = await import("@tauri-apps/plugin-dialog");
                          const f = await pickFile({ filters: [{ name: "글방 스타일", extensions: ["gbstyle", "json"] }] });
                          if (typeof f !== "string") return;
                          try {
                            const st = await api.importStyleFile(f);
                            setStyles(await api.exportStyles());
                            pickStyle(st.id);
                            say(`‘${st.name}’ 스타일을 가져왔습니다`);
                          } catch (e) {
                            say(String(e));
                          }
                        }}
                      >
                        가져오기…
                      </button>
                    </div>
                  </>
                )}
                {exFormat === "epub" && (
                  <>
                    <h3>전자책</h3>
                    <input
                      className="grow-input"
                      value={author}
                      placeholder="저자 이름"
                      onChange={(e) => {
                        setAuthor(e.target.value);
                        try {
                          localStorage.setItem("gb.author", e.target.value);
                        } catch {
                          /* 괜찮음 */
                        }
                      }}
                    />
                    <div className="ex-style">
                      <button
                        onClick={async () => {
                          const { open: pickFile } = await import("@tauri-apps/plugin-dialog");
                          const f = await pickFile({ filters: [{ name: "그림", extensions: ["png", "jpg", "jpeg", "gif", "webp"] }] });
                          if (typeof f === "string") setCover(f);
                        }}
                      >
                        {cover ? "표지 바꾸기…" : "표지 그림…"}
                      </button>
                      {cover && <button onClick={() => setCover("")}>표지 빼기</button>}
                    </div>
                    {cover && <span className="hint small cover-name">{cover.split("/").pop()}</span>}
                  </>
                )}
                <p className="hint small">
                  {exFormat === "pdf"
                    ? "인쇄 창이 열리면 왼쪽 아래 ‘PDF’ › ‘PDF로 저장’을 고르세요."
                    : exFormat === "docx"
                      ? "Pages·한글·Word에서 열립니다."
                      : exFormat === "textpack"
                        ? "그림까지 묶은 마크다운 (Bear·iA Writer·Ulysses)."
                        : exFormat === "rtf"
                          ? "TextEdit·Pages·한글에서 서식과 함께 열립니다."
                          : "코멘트·지울 표시·추가자료는 빠집니다."}
                </p>
              </div>
              <div className="ex-right">
                <ExportPreview
                  key={`${exFormat}-${exScope}`}
                  format={exFormat}
                  styleId={styleId}
                  author={author}
                  target={exTarget}
                  fit
                  bar
                />
              </div>
            </div>
            <div className="dialog-btns ex-foot">
              {(exFormat === "html" || exFormat === "md") && (
                <button disabled={exScope === "sheet" && !current} onClick={() => void copyAs(exFormat, exScope)}>
                  복사
                </button>
              )}
              {!["md", "txt", "textpack", "html"].includes(exFormat) && (
                <button disabled={exScope === "sheet" && !current} onClick={() => void copyAs("rich", exScope)} title="Pages·메일·한글 등에 서식 그대로">
                  서식 있는 글로 복사
                </button>
              )}
              <span className="grow" />
              <button onClick={() => setExportOpen(false)}>닫기</button>
              <button className="primary" disabled={exScope === "sheet" && !current} onClick={() => void doExport(exFormat, exScope)}>
                {exFormat === "pdf" ? "인쇄·PDF로…" : "내보내기…"}
              </button>
            </div>
          </div>
          )}
        </div>
      )}

      {ctx && (
        <div
          className="ctx-back"
          onMouseDown={() => setCtx(null)}
          onContextMenu={(e) => (e.preventDefault(), setCtx(null))}
        >
          <div
            className="ctx-menu menu-list"
            style={{
              left: Math.min(ctx.x, window.innerWidth - 250),
              top: Math.max(8, Math.min(ctx.y, window.innerHeight - 540)),
            }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {(() => {
              const r = ctx.row;
              const file = isTextFile(r.path);
              const isCur = current?.path === r.path;
              const go = (f: () => unknown) => () => {
                setCtx(null);
                void f();
              };
              const flag = (k: "favorite" | "material") => async () => {
                const u = await api.setFlags(r.path, { [k]: !r[k] });
                setRows((rs) => rs.map((x) => (x.path === u.path ? u : x)));
              };
              return (
                <>
                  <button onClick={go(() => open(r.path))}>열기</button>
                  <button onClick={go(() => openSide(r.path))}>
                    옆에 열기 (⌥클릭)
                  </button>
                  <button onClick={go(() => openWindow(r.path))}>
                    새 창에서 열기
                  </button>
                  <button onClick={go(() => duplicateSheet(r.path))}>
                    복제
                  </button>
                  {!file && (
                    <button onClick={go(flag("favorite"))}>
                      {r.favorite ? "즐겨찾기 빼기" : "즐겨찾기"}
                    </button>
                  )}
                  {!file && (
                    <button onClick={go(flag("material"))}>
                      {r.material
                        ? "추가자료 풀기"
                        : "추가자료로 (통계·내보내기 제외)"}
                    </button>
                  )}
                  {isCur && (
                    <button onClick={go(splitHere)}>
                      커서 자리에서 나누기
                    </button>
                  )}
                  <div className="ctx-sep" />
                  {!file && (
                    <button
                      onClick={go(() =>
                        setMovePick(picked.includes(r.path) ? picked : [r.path]),
                      )}
                    >
                      다른 그룹으로 옮기기…
                    </button>
                  )}
                  <button
                    onClick={go(async () => {
                      await open(r.path);
                      setExportOpen(true);
                    })}
                  >
                    내보내기…
                  </button>
                  <button onClick={go(() => shareSheet(r.path, r.title || "글", ctx.x, ctx.y))}>
                    공유…
                  </button>
                  {!file && (
                    <button
                      onClick={go(async () => {
                        await open(r.path);
                        setDash(true);
                        setDashTab("overview");
                      })}
                    >
                      키워드·목표…
                    </button>
                  )}
                  <button
                    onClick={go(async () => {
                      await navigator.clipboard.writeText(
                        await api.exportSheets([r.path], "md", "", styleId),
                      );
                      say("마크다운으로 복사했습니다");
                    })}
                  >
                    마크다운으로 복사
                  </button>
                  <button
                    onClick={go(async () => {
                      const html = await api.exportSheets([r.path], "fragment", "", styleId);
                      const text = await api.exportSheets([r.path], "txt", "", styleId);
                      await navigator.clipboard.write([
                        new ClipboardItem({
                          "text/html": new Blob([html], { type: "text/html" }),
                          "text/plain": new Blob([text], { type: "text/plain" }),
                        }),
                      ]);
                      say("서식 있는 글로 복사했습니다 (워드·한글·메일에 붙여 넣기)");
                    })}
                  >
                    서식 있는 글로 복사
                  </button>
                  <button
                    onClick={go(async () => {
                      const url = file
                        ? encodeURI(r.path.split(/[/\\]/).pop() ?? "").replace(/\(/g, "%28").replace(/\)/g, "%29")
                        : `${SHEET_LINK}${r.id}`;
                      await navigator.clipboard.writeText(`[${r.title || "글"}](${url})`);
                      say("링크를 복사했습니다 — 다른 글에 붙여 넣고 ⌘+클릭하면 이 글이 열립니다");
                    })}
                  >
                    이 글 링크 복사
                  </button>
                  {file && (
                    <button
                      onClick={go(() =>
                        api
                          .importToInbox(r.path)
                          .then(() => say("문서함으로 복사해 가져왔습니다")),
                      )}
                    >
                      문서함으로 복사해 가져오기
                    </button>
                  )}
                  <div className="ctx-sep" />
                  <button
                    className="danger"
                    onClick={go(() =>
                      isCur
                        ? trashCurrent()
                        : deleteSheets(
                            picked.includes(r.path) ? picked : [r.path],
                          ),
                    )}
                  >
                    휴지통으로 (⌫)
                  </button>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {statPop && stats && current && (
        <div className="ctx-back" onMouseDown={() => setStatPop(false)}>
          <div className="stat-pop" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="통계">
            <b>통계{selStats ? " — 고른 글 / 전체" : ""}</b>
            <table>
              <tbody>
                {(
                  [
                    ["글자", "chars"],
                    ["공백 뺀 글자", "charsNoSpace"],
                    ["어절(단어)", "words"],
                    ["문장", "sentences"],
                    ["문단", "paragraphs"],
                    ["원고지(200자)", "manuscriptPages"],
                  ] as const
                ).map(([l, k]) => (
                  <tr key={k}>
                    <td>{l}</td>
                    <td>
                      {selStats && <span className="sel-n">{selStats[k].toLocaleString()} / </span>}
                      {stats[k].toLocaleString()}
                    </td>
                  </tr>
                ))}
                <tr>
                  <td>읽기 시간</td>
                  <td>{fmtSecs(stats.readingSeconds)}</td>
                </tr>
                <tr>
                  <td>말하기 시간</td>
                  <td>{fmtSecs(Math.round(stats.chars / 5))}</td>
                </tr>
              </tbody>
            </table>
            <div className="stat-unit">
              <span>위에 보일 것</span>
              {(
                [
                  ["chars", "글자"],
                  ["words", "어절"],
                  ["pages", "원고지"],
                ] as const
              ).map(([k, l]) => (
                <button key={k} className={prefs.counter === k ? "on" : ""} onClick={() => setPrefs({ ...prefs, counter: k })}>
                  {l}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      {menu && (
        <div
          className="ctx-back"
          onMouseDown={() => setMenu(null)}
          onContextMenu={(e) => (e.preventDefault(), setMenu(null))}
        >
          <div
            className="ctx-menu menu-list"
            style={{
              left: Math.min(menu.x, window.innerWidth - 240),
              top: Math.min(menu.y, window.innerHeight - 30 - menu.items.length * 30),
            }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {menu.items.map((it, i) =>
              it.label ? (
                <button
                  key={i}
                  className={it.danger ? "danger" : ""}
                  disabled={it.off}
                  onClick={() => {
                    setMenu(null);
                    void it.run?.();
                  }}
                >
                  <span className="grow-l">{it.label}</span>
                  {it.key && <kbd>{it.key}</kbd>}
                </button>
              ) : (
                <div key={i} className="ctx-sep" />
              ),
            )}
          </div>
        </div>
      )}
      {movePick && tree && (
        <Palette
          placeholder={`옮길 그룹 (${movePick.length}개 시트)`}
          load={async (q) => {
            const out: { key: string; title: string; sub?: string }[] = [{ key: tree.inbox, title: "문서함" }];
            const walk = (ns: TreeNode[], path: string) =>
              ns.forEach((n) => {
                out.push({ key: n.path, title: n.name, sub: path || undefined });
                walk(n.children, path ? `${path} › ${n.name}` : n.name);
              });
            walk(tree.groups, "");
            for (const p of tree.projects.filter((x) => !x.archived)) {
              out.push({ key: p.main, title: p.name, sub: "프로젝트" });
              walk(p.groups, p.name);
            }
            const t = q.trim();
            return t ? out.filter((x) => `${x.title} ${x.sub ?? ""}`.includes(t)) : out;
          }}
          onPick={(it) => {
            const paths = movePick;
            setMovePick(null);
            void dropSheets(paths, { into: { group: it.key } } as DropResult);
          }}
          onClose={() => setMovePick(null)}
        />
      )}
      {listCtx && (
        <div
          className="ctx-back"
          onMouseDown={() => setListCtx(null)}
          onContextMenu={(e) => (e.preventDefault(), setListCtx(null))}
        >
          <div
            className="ctx-menu menu-list"
            style={{
              left: Math.min(listCtx.x, window.innerWidth - 230),
              top: Math.min(listCtx.y, window.innerHeight - 280),
            }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {place?.kind !== "trash" && place?.kind !== "filter" && (
              <>
                <button onClick={() => (setListCtx(null), void newSheet())}>새 시트 (⌘N)</button>
                <div className="ctx-sep" />
              </>
            )}
            <div className="ctx-label">정렬</div>
            {SORTS.map(([k, l]) => (
              <button key={k} onClick={() => (setListCtx(null), setSortMode(k))}>
                <span className="ck">{sortMode === k ? "✓" : ""}</span>
                {l}
              </button>
            ))}
            <div className="ctx-sep" />
            <button onClick={() => (setListCtx(null), toggleSortRev())}>
              <span className="ck">{sortRev ? "✓" : ""}</span>
              거꾸로
            </button>
          </div>
        </div>
      )}
      {gctx && (
        <div
          className="ctx-back"
          onMouseDown={() => setGctx(null)}
          onContextMenu={(e) => (e.preventDefault(), setGctx(null))}
        >
          <div
            className="ctx-menu menu-list"
            style={{
              left: Math.min(gctx.x, window.innerWidth - 230),
              top: Math.min(gctx.y, window.innerHeight - 160),
            }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <button onClick={() => (setGctx(null), editGroup(gctx.node))}>
              그룹 편집… (이름·색·아이콘)
            </button>
            <button onClick={() => (setGctx(null), newGroup(gctx.node.path))}>
              새 하위 그룹…
            </button>
            <button onClick={() => (setGctx(null), void editGroupKeywords(gctx.node.path))}>
              그룹 키워드…
            </button>
            <button onClick={() => (setGctx(null), void editGroupGoal(gctx.node.path))}>
              그룹 목표…
            </button>
            {tree && gctx.node.path.startsWith(tree.notes) && (
              <button onClick={() => (setGctx(null), void groupToProject(gctx.node.path))}>
                프로젝트로 만들기
              </button>
            )}
          </div>
        </div>
      )}

      {kwOpen && (
        <KeywordManager
          onClose={() => setKwOpen(false)}
          onChanged={() => void reloadRows()}
          say={say}
        />
      )}
      {paraMenu && (
        <ParaMenu
          x={paraMenu.x}
          y={paraMenu.y}
          current={(() => {
            const t = editor.current?.currentLine() ?? "";
            const h = /^(#{1,6})(?!#)/.exec(t);
            if (h) return `h${h[1].length}`;
            if (/^\s*[-*+] /.test(t)) return "ul";
            if (/^\s*\d+\. /.test(t)) return "ol";
            if (/^> /.test(t)) return "quote";
            return "";
          })()}
          extras={[
            ...MARKUPS.filter((m) => !["h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "quote"].includes(m.key)).map((m) => ({ key: m.key, title: m.title })),
            { key: "palette", title: "마크업 목록 전체… (⌘9)" },
          ]}
          onPick={(k) => {
            setParaMenu(null);
            if (k === "palette") return setPalette("markup");
            applyMarkup(k);
          }}
          onClose={() => setParaMenu(null)}
        />
      )}
      {goalPop && project && (
        <GoalPop
          tab={goalPop.tab}
          current={projStats?.goal?.current ?? projStats?.chars ?? 0}
          unit={goalUnit(projStats)}
          ratio={projStats?.goal?.ratio ?? null}
          goalText={
            projStats?.goal
              ? `${({ atLeast: "최소", about: "대략", atMost: "최대" } as const)[projStats.goal.goal.type]} ${projStats.goal.target.toLocaleString()} ${goalUnit(projStats)} 쓰기`
              : null
          }
          onEdit={() => setGoalPop({ tab: "goal", edit: true })}
          onShare={() => void progressImage("copy")}
          onClose={() => setGoalPop(null)}
          editor={
            goalPop.edit && projStats ? (
              <GoalBox
                view={projStats.goal}
                startEdit
                onClose={() => setGoalPop({ tab: "goal" })}
                onSet={async (g) => {
                  setProjStats(await api.setProjectGoal(project.path, g));
                  setGoalPop({ tab: "goal" });
                }}
              />
            ) : undefined
          }
        />
      )}
      {fontPop !== null && (
        <FontPop
          x={fontPop}
          font={prefs.font}
          size={prefs.fontSize}
          lineHeight={prefs.lineHeight}
          paraSpace={prefs.paraSpace}
          lineWidth={prefs.lineWidth}
          headingSize={prefs.headingSize ?? "4XL"}
          headingFont={prefs.headingFont ?? ""}
          fonts={sysFonts}
          fontCss={fontCss}
          onChange={(p) => setPrefs((old) => ({ ...old, ...p }) as Prefs)}
          onClose={() => setFontPop(null)}
        />
      )}
      {bkOpen && (
        <BackupDialog
          onClose={() => setBkOpen(false)}
          onTaken={() => (void reloadRows(), void reloadTree())}
          say={say}
        />
      )}
      {helpOpen && (
        <HelpDialog
          keysOnly={helpOpen === "keys"}
          onClose={() => setHelpOpen(null)}
        />
      )}

      {groupDlg && (
        <GroupDialog
          title={groupDlg.mode === "new" ? "새로운 그룹" : groupDlg.mode === "project" ? "프로젝트 편집" : "그룹 편집"}
          value={groupDlg.draft}
          onCancel={() => setGroupDlg(null)}
          onDone={(g) => void finishGroup(g)}
        />
      )}

      {styleEdit && (
        <StyleEditor
          value={styleEdit}
          say={say}
          onClose={() => setStyleEdit(null)}
          onSaved={(s) => {
            setStyleEdit(null);
            setStyleId(s.id);
            void api.exportStyles().then(setStyles);
          }}
          onDeleted={() => {
            setStyleEdit(null);
            setStyleId("builtin:serif");
            void api.exportStyles().then(setStyles);
          }}
        />
      )}

      {publishOpen && (
        <PublishPanel
          account={publishAccount}
          sheetPaths={current ? [current.path] : []}
          groupPaths={place?.kind === "trash" ? [] : rows.map((r) => r.path)}
          groupName={place?.name ?? ""}
          tags={currentRow?.keywords ?? []}
          onClose={() => (setPublishOpen(false), setPublishAccount(undefined))}
          say={say}
        />
      )}

      {filterEdit && (
        <FilterEditor
          scopes={[
            ...(tree ? [{ path: tree.inbox, name: "문서함" }] : []),
            ...(tree ? flatGroups(tree.groups, "") : []),
            ...(tree?.projects ?? []).flatMap((p) => [{ path: p.main, name: `프로젝트: ${p.name}` }, ...flatGroups(p.groups, `${p.name} › `)]),
          ]}
          value={filterEdit}
          onSave={(f) => void saveFilter(f)}
          onClose={() => setFilterEdit(null)}
        />
      )}

      <DialogHost />
      {notice && (
        <div className="notice" role="alert">
          {notice}
          <button onClick={() => setNotice("")}>닫기</button>
        </div>
      )}
      {toast && !undo && <div className="toast">{toast}</div>}
      {undo && (
        <div className="toast undo">
          {undo.label}{" "}
          <span className="hint-key">(휴지통에서도 되살릴 수 있음)</span>
          <button onClick={() => void undoDelete()}>되돌리기 (⌘Z)</button>
        </div>
      )}
      {errors.length > 0 && (
        <div className="errors" role="alert">
          <b>오류가 났습니다</b> (이 글을 캡처해 보내 주세요)
          {errors.map((m, i) => (
            <div key={i}>{m}</div>
          ))}
          <button onClick={() => setErrors([])}>닫기</button>
        </div>
      )}
    </div>
  );
}

/** 준비 중 기능 표시: 보라색 점선, 누르면 만들 단계 안내 */
function Todo({
  name,
  onTodo,
  children,
}: {
  name: string;
  onTodo(n: string): void;
  children: ReactNode;
}) {
  return (
    <span
      className="todo"
      role="button"
      tabIndex={0}
      title={`준비 중: ${name}`}
      onClick={(e) => {
        e.stopPropagation();
        onTodo(name);
      }}
    >
      {children}
    </span>
  );
}

function DashSection({
  title,
  children,
  action,
  hide,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
  /** 대시보드 › 보일 칸에서 끈 칸 */
  hide?: boolean;
}) {
  if (hide) return null;
  return (
    <section className="dsec">
      <div className="dsec-title">
        <span>{title}</span>
        {action}
      </div>
      {children}
    </section>
  );
}

function ItemList({
  items,
  onGo,
  empty,
}: {
  items: { at: number; text: string; extra: string }[];
  onGo(at: number): void;
  empty: string;
}) {
  if (!items.length) return <p className="empty small">{empty}</p>;
  return (
    <ul className="outline">
      {items.map((it, i) => (
        <li key={`${it.at}-${i}`} onClick={() => onGo(it.at)} title={it.extra}>
          {it.text || "(비어 있음)"}
          {it.extra && <small> — {it.extra}</small>}
        </li>
      ))}
    </ul>
  );
}

/** 선 아이콘 (직접 그림) */
/** 프로젝트 목표 줄 글: 목표가 있으면 목표(예: 95,000 단어), 없으면 지금 글자 수 */
/** 목표 단위 (글자·단어·문장…) */
function goalUnit(ps: ProjectStats | null): string {
  const m = ps?.goal?.goal.metric;
  if (!m) return "자";
  const unit = METRICS.find(([k]) => k === m)?.[1].replace(/\(.*\)/, "") ?? "";
  return unit === "어절" ? "단어" : unit === "글자" || unit === "공백 뺀 글자" ? "자" : unit === "원고지" ? "매" : unit === "읽기 시간" ? "분" : unit;
}

function projGoalText(ps: ProjectStats | null): string {
  if (!ps) return "프로젝트 통계";
  const g = ps.goal;
  if (!g) return `${ps.chars.toLocaleString()}자`;
  const unit =
    METRICS.find(([m]) => m === g.goal.metric)?.[1].replace(/\(.*\)/, "") ?? "";
  const u = unit === "어절" ? "단어" : unit;
  return `${g.target.toLocaleString()} ${u}`;
}

/** 진행 동그라미 (목표 대비) — 목표가 없으면 빈 원 */
function ProgressRing({ ratio }: { ratio: number | null }) {
  const r = Math.max(0, Math.min(1, ratio ?? 0));
  const a = r * 2 * Math.PI;
  const x = 9 + 7 * Math.sin(a);
  const y = 9 - 7 * Math.cos(a);
  return (
    <svg
      className="pring"
      width="18"
      height="18"
      viewBox="0 0 18 18"
      aria-label={ratio == null ? "목표 없음" : `${Math.round(r * 100)}%`}
    >
      <circle
        cx="9"
        cy="9"
        r="7.5"
        fill="color-mix(in srgb, currentColor 18%, transparent)"
      />
      {r >= 1 ? (
        <circle cx="9" cy="9" r="7" fill="var(--accent)" />
      ) : (
        r > 0 && (
          <path
            d={`M9 9 L9 2 A7 7 0 ${r > 0.5 ? 1 : 0} 1 ${x} ${y} Z`}
            fill="var(--accent)"
          />
        )
      )}
    </svg>
  );
}

const METRICS: [Goal["metric"], string][] = [
  ["chars", "글자"],
  ["charsNoSpace", "공백 뺀 글자"],
  ["words", "어절"],
  ["sentences", "문장"],
  ["paragraphs", "문단"],
  ["manuscriptPages", "원고지(매)"],
  ["readingMinutes", "읽기 시간(분)"],
];
const DAYS = ["월", "화", "수", "목", "금", "토", "일"];

function GoalBox({
  view,
  onSet,
  startEdit,
  onClose,
}: {
  view: GoalView | null;
  onSet(g: Goal | null): Promise<void>;
  startEdit?: boolean;
  onClose?(): void;
}) {
  const [edit, setEdit] = useState(!!startEdit);
  const [g, setG] = useState<Goal>({
    type: "atLeast",
    metric: "chars",
    target: 3000,
    days: [],
  });
  useEffect(() => {
    if (view) setG(view.goal);
  }, [view]);
  if (!edit && !view)
    return (
      <button className="link" onClick={() => setEdit(true)}>
        ◎ 목표 정하기
      </button>
    );
  if (!edit && view) {
    const pct = Math.min(100, Math.round(view.ratio * 100));
    const label = METRICS.find((m) => m[0] === view.goal.metric)?.[1] ?? "";
    return (
      <div
        className={`goal ${view.state}`}
        onClick={() => setEdit(true)}
        title="눌러서 고치기"
      >
        <div className="bar">
          <i style={{ width: `${pct}%` }} />
        </div>
        <span>
          {view.current.toLocaleString()} / {view.target.toLocaleString()}{" "}
          {label} ({pct}%)
          {view.state === "over" && " — 넘었습니다"}
        </span>
        {view.goal.deadline && (
          <span className="sub">
            마감 {view.goal.deadline}
            {view.dailyLeft != null
              ? ` · 오늘 ${view.dailyLeft.toLocaleString()} 더`
              : ""}
          </span>
        )}
      </div>
    );
  }
  return (
    <div className="goal-edit">
      <select
        value={g.type}
        onChange={(e) => setG({ ...g, type: e.target.value as Goal["type"] })}
      >
        <option value="atLeast">최소</option>
        <option value="about">약</option>
        <option value="atMost">최대</option>
      </select>
      <input
        type="number"
        min={1}
        value={g.target}
        onChange={(e) => setG({ ...g, target: Math.max(1, +e.target.value) })}
      />
      <select
        value={g.metric}
        onChange={(e) =>
          setG({ ...g, metric: e.target.value as Goal["metric"] })
        }
      >
        {METRICS.map(([k, l]) => (
          <option key={k} value={k}>
            {l}
          </option>
        ))}
      </select>
      <label>
        마감{" "}
        <input
          type="date"
          value={g.deadline ?? ""}
          onChange={(e) =>
            setG({ ...g, deadline: e.target.value || undefined })
          }
        />
      </label>
      <div className="days">
        {DAYS.map((d, i) => (
          <label key={d}>
            <input
              type="checkbox"
              checked={(g.days ?? []).includes(i + 1)}
              onChange={(e) =>
                setG({
                  ...g,
                  days: e.target.checked
                    ? [...(g.days ?? []), i + 1].sort()
                    : (g.days ?? []).filter((x) => x !== i + 1),
                })
              }
            />
            {d}
          </label>
        ))}
      </div>
      <div className="row-btns">
        <button onClick={() => void onSet(g).then(() => setEdit(false))}>
          저장
        </button>
        {view && (
          <button
            onClick={() =>
              void onSet(null).then(() => (setEdit(false), onClose?.()))
            }
          >
            목표 지우기
          </button>
        )}
        <button onClick={() => (setEdit(false), !view && onClose?.())}>
          취소
        </button>
      </div>
    </div>
  );
}

function KeywordBox({
  row,
  onChange,
  allKeywords,
}: {
  row?: SheetRow;
  onChange(r: SheetRow): void;
  allKeywords: string[];
}) {
  const [v, setV] = useState("");
  if (!row) return null;
  const set = async (keywords: string[]) =>
    onChange(await api.setFlags(row.path, { keywords }));
  return (
    <div className="keywords">
      <datalist id="kw-all">
        {allKeywords
          .filter((k) => !row.keywords.includes(k))
          .map((k) => (
            <option key={k} value={k} />
          ))}
      </datalist>
      {row.keywords.map((k) => (
        <span key={k} className="kw">
          {k}
          <button
            aria-label={`${k} 빼기`}
            onClick={() => void set(row.keywords.filter((x) => x !== k))}
          >
            ×
          </button>
        </span>
      ))}
      <input
        placeholder="키워드 추가"
        list="kw-all"
        value={v}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing && v.trim()) {
            void set([...row.keywords, v.trim()]);
            setV("");
          }
        }}
      />
    </div>
  );
}

const RULE_TYPES: { t: FilterRule["t"]; label: string }[] = [
  { t: "text", label: "글에" },
  { t: "keyword", label: "키워드가" },
  { t: "modifiedWithin", label: "고친 날이 최근" },
  { t: "createdWithin", label: "만든 날이 최근" },
  { t: "favorite", label: "즐겨찾기" },
  { t: "material", label: "추가자료" },
  { t: "hasComments", label: "코멘트·주석" },
  { t: "hasNotes", label: "노트" },
  { t: "hasImages", label: "그림" },
];

function blankRule(t: FilterRule["t"]): FilterRule {
  switch (t) {
    case "text":
      return { t, query: "", negate: false };
    case "keyword":
      return { t, keyword: "", negate: false };
    case "modifiedWithin":
    case "createdWithin":
      return { t, days: 7 };
    default:
      return { t, is: true };
  }
}

/** 필터 만들기·고치기 */
function flatGroups(nodes: TreeNode[], prefix: string): { path: string; name: string }[] {
  return nodes.flatMap((n) => [{ path: n.path, name: prefix + n.name }, ...flatGroups(n.children, `${prefix}${n.name} › `)]);
}

function FilterEditor({
  value,
  onSave,
  onClose,
  scopes,
}: {
  scopes: { path: string; name: string }[];
  value: Filter;
  onSave(f: Filter): void;
  onClose(): void;
}) {
  const [f, setF] = useState<Filter>(value);
  const setRule = (i: number, r: FilterRule) =>
    setF({ ...f, rules: f.rules.map((x, k) => (k === i ? r : x)) });
  return (
    <div className="overlay" onMouseDown={onClose}>
      <div
        className="panel"
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="필터"
      >
        <h2>{value.id ? "필터 고치기" : "새 필터"}</h2>
        <label>
          이름{" "}
          <input
            className="grow-input"
            value={f.name}
            placeholder="예: 1장 원고"
            onChange={(e) => setF({ ...f, name: e.target.value })}
          />
        </label>
        <label>
          <select
            value={f.matchAll ? "all" : "any"}
            onChange={(e) => setF({ ...f, matchAll: e.target.value === "all" })}
          >
            <option value="all">아래 조건을 모두 만족</option>
            <option value="any">아래 조건 중 하나라도</option>
          </select>
        </label>
        <label>
          범위{" "}
          <select value={f.scope ?? ""} onChange={(e) => setF({ ...f, scope: e.target.value || null })}>
            <option value="">라이브러리 전체</option>
            {scopes.map((x) => (
              <option key={x.path} value={x.path}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
        {f.rules.map((r, i) => (
          <div key={i} className="rule">
            <select
              value={r.t}
              onChange={(e) =>
                setRule(i, blankRule(e.target.value as FilterRule["t"]))
              }
            >
              {RULE_TYPES.map((x) => (
                <option key={x.t} value={x.t}>
                  {x.label}
                </option>
              ))}
            </select>
            {r.t === "text" && (
              <>
                <input
                  value={r.query}
                  placeholder="찾을 글"
                  onChange={(e) => setRule(i, { ...r, query: e.target.value })}
                />
                <select
                  value={r.negate ? "no" : "yes"}
                  onChange={(e) =>
                    setRule(i, { ...r, negate: e.target.value === "no" })
                  }
                >
                  <option value="yes">있음</option>
                  <option value="no">없음</option>
                </select>
              </>
            )}
            {r.t === "keyword" && (
              <>
                <input
                  value={r.keyword}
                  placeholder="키워드"
                  onChange={(e) =>
                    setRule(i, { ...r, keyword: e.target.value })
                  }
                />
                <select
                  value={r.negate ? "no" : "yes"}
                  onChange={(e) =>
                    setRule(i, { ...r, negate: e.target.value === "no" })
                  }
                >
                  <option value="yes">붙어 있음</option>
                  <option value="no">없음</option>
                </select>
              </>
            )}
            {(r.t === "modifiedWithin" || r.t === "createdWithin") && (
              <>
                <input
                  type="number"
                  min={1}
                  value={r.days}
                  onChange={(e) =>
                    setRule(i, { ...r, days: Math.max(1, +e.target.value) })
                  }
                />{" "}
                일 안
              </>
            )}
            {"is" in r && (
              <select
                value={r.is ? "yes" : "no"}
                onChange={(e) =>
                  setRule(i, {
                    ...r,
                    is: e.target.value === "yes",
                  } as FilterRule)
                }
              >
                <option value="yes">있음 / 맞음</option>
                <option value="no">없음 / 아님</option>
              </select>
            )}
            <button
              title="조건 빼기"
              onClick={() =>
                setF({ ...f, rules: f.rules.filter((_, k) => k !== i) })
              }
            >
              −
            </button>
          </div>
        ))}
        <div className="row-btns">
          <button
            onClick={() =>
              setF({ ...f, rules: [...f.rules, blankRule("text")] })
            }
          >
            ＋ 조건
          </button>
          <span className="grow" />
          <button onClick={onClose}>취소</button>
          <button className="primary" onClick={() => onSave(f)}>
            저장
          </button>
        </div>
      </div>
    </div>
  );
}
