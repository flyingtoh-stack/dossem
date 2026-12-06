//! 앱 동작 — Tauri와 떨어진 순수 Rust (테스트 가능). 명령(commands)은 이 함수들을 부르기만 한다.

use geulbang_core::goals::{self, History};
use geulbang_core::{order, Goal, GoalMetric, GroupInfo, ProjectInfo, SheetInfo, SortMode};
use geulbang_markup::{stats, title_and_preview};
use geulbang_search::Index;
use geulbang_store::{journal::Journal, Library, SHEET_EXT};
use serde::Serialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

pub struct AppState {
    pub lib: Library,
    pub journal: Journal,
    pub index: Mutex<Index>,
    /// 시트 id → 폴더
    pub paths: Mutex<HashMap<String, PathBuf>>,
    pub backups: PathBuf,
    /// 이 기기 id (쓰기 기록 파일 이름)
    pub device: String,
    /// 앱 전용 폴더 (동기화 안 함): 저널·백업·외부 폴더 목록
    pub data: PathBuf,
}

pub type R<T> = Result<T, String>;

pub(crate) fn e<E: std::fmt::Display>(x: E) -> String {
    x.to_string()
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TreeNode {
    pub path: String,
    pub name: String,
    pub icon: Option<String>,
    /// 그룹 색 (예: "red", "blue")
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    pub children: Vec<TreeNode>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectView {
    pub path: String,
    pub name: String,
    pub icon: Option<String>,
    pub color: Option<String>,
    pub archived: bool,
    pub main: String,
    pub extras: String,
    /// 템플릿 시트 폴더 (새 시트를 이 글로 시작)
    pub templates: String,
    pub groups: Vec<TreeNode>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryTree {
    pub root: String,
    pub inbox: String,
    /// 문서함 시트 수
    pub inbox_count: usize,
    /// 휴지통 시트 수
    pub trash_count: usize,
    pub notes: String,
    pub trash: String,
    pub groups: Vec<TreeNode>,
    pub projects: Vec<ProjectView>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SheetRow {
    pub path: String,
    pub id: String,
    pub title: String,
    pub preview: String,
    pub created: String,
    pub modified: String,
    pub chars: usize,
    pub material: bool,
    pub favorite: bool,
    pub keywords: Vec<String>,
    /// 목표 진행 (0~1, 넘으면 1 이상). 목표가 없으면 없음 — 목록의 진행 링
    pub goal: Option<f32>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SheetDoc {
    pub path: String,
    pub info: SheetInfo,
    pub text: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Found {
    pub path: String,
    pub title: String,
    pub snippet: String,
    pub score: u32,
}

/// 지금 시각 RFC 3339 (UTC)
pub fn now_rfc3339() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let days = secs.div_euclid(86_400);
    let rem = secs.rem_euclid(86_400);
    let (y, m, d) = civil(days);
    format!(
        "{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}Z",
        rem / 3600,
        rem % 3600 / 60,
        rem % 60
    )
}

pub fn now_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn civil(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    let y = yoe + era * 400;
    (if m <= 2 { y + 1 } else { y }, m, d)
}

pub(crate) fn s(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}

impl AppState {
    pub fn open(root: PathBuf, data: PathBuf) -> R<Self> {
        let lib = Library::open(&root).map_err(e)?;
        std::fs::create_dir_all(root.join("projects")).map_err(e)?;
        let journal = Journal::open(data.join("journal")).map_err(e)?;
        let device_file = data.join("device-id");
        let device = match std::fs::read_to_string(&device_file) {
            Ok(d) if !d.trim().is_empty() => d.trim().to_string(),
            _ => {
                let d = geulbang_core::new_id();
                geulbang_store::write_atomic(&device_file, d.as_bytes()).map_err(e)?;
                d
            }
        };
        let st = Self {
            device,
            lib,
            journal,
            index: Mutex::new(Index::new()),
            paths: Mutex::new(HashMap::new()),
            backups: data.join("backups"),
            data: data.clone(),
        };
        st.recover_journal()?;
        st.reindex()?;
        Ok(st)
    }

    /// 비상 저널에 남은 글을 시트로 되돌린다 (강제 종료 뒤)
    fn recover_journal(&self) -> R<()> {
        let pending = self.journal.pending().map_err(e)?;
        if pending.is_empty() {
            return Ok(());
        }
        let all = self.lib.sheets_under(self.lib.root()).map_err(e)?;
        for (id, text) in pending {
            if id.starts_with("ext-") {
                self.recover_external(&id, &text)?;
                continue;
            }
            if let Some(dir) = all
                .iter()
                .find(|p| p.file_stem().and_then(|x| x.to_str()) == Some(id.as_str()))
            {
                let (mut info, _) = self.lib.load_sheet(dir).map_err(e)?;
                info.modified = now_rfc3339();
                self.lib
                    .save_sheet(dir.parent().unwrap(), &info, &text)
                    .map_err(e)?;
            }
            self.journal.clear(&id).map_err(e)?;
        }
        Ok(())
    }

    /// 휴지통을 뺀 모든 시트를 검색 색인에
    pub fn reindex(&self) -> R<()> {
        let mut idx = Index::new();
        let mut paths = HashMap::new();
        let trash = self.lib.root().join("trash");
        for dir in self.lib.sheets_under(self.lib.root()).map_err(e)? {
            if dir.starts_with(&trash) {
                continue;
            }
            if let Ok((info, text)) = self.lib.load_sheet(&dir) {
                let (title, _) = title_and_preview(&text, 0);
                idx.upsert(&info.id, &title, &text);
                paths.insert(info.id, dir);
            }
        }
        // 붙인 마크다운 폴더의 .md 파일도 빠르게 열기·검색에 (id = 파일 경로)
        for folder in self.external_folders() {
            for row in self.list_files(&folder, true).unwrap_or_default() {
                if let Ok(doc) = self.load_file(&row.path) {
                    idx.upsert(&row.path, &row.title, &doc.text);
                    paths.insert(row.path.clone(), PathBuf::from(&row.path));
                }
            }
        }
        // ‘파일 열기’로 연 파일들도
        for f in self.opened_files() {
            if paths.contains_key(&f) {
                continue;
            }
            if let Ok(doc) = self.load_file(&f) {
                let (title, _) = title_and_preview(&doc.text, 0);
                idx.upsert(&f, &title, &doc.text);
                paths.insert(f.clone(), PathBuf::from(&f));
            }
        }
        *self.index.lock().unwrap() = idx;
        *self.paths.lock().unwrap() = paths;
        Ok(())
    }

    pub fn tree(&self) -> R<LibraryTree> {
        let root = self.lib.root();
        let notes = root.join("notes");
        let groups = self
            .nodes(&notes)?
            .into_iter()
            .filter(|n| !n.path.ends_with("inbox"))
            .collect();
        let mut projects = Vec::new();
        for (dir, p) in self.lib.projects().map_err(e)? {
            projects.push(ProjectView {
                path: s(&dir),
                name: p.name,
                icon: p.icon,
                color: p.color,
                archived: p.archived.is_some(),
                main: s(&dir.join("main")),
                extras: s(&dir.join("extras")),
                templates: s(&dir.join("templates")),
                groups: self.nodes(&dir.join("main"))?,
            });
        }
        Ok(LibraryTree {
            root: s(root),
            inbox: s(&self.lib.inbox()),
            inbox_count: self
                .lib
                .list_sheets(&self.lib.inbox())
                .map(|v| v.len())
                .unwrap_or(0),
            trash_count: self
                .lib
                .sheets_under(&root.join("trash"))
                .map(|v| v.len())
                .unwrap_or(0),
            notes: s(&notes),
            trash: s(&root.join("trash")),
            groups,
            projects,
        })
    }

    fn nodes(&self, dir: &Path) -> R<Vec<TreeNode>> {
        fn conv(n: geulbang_store::groups::GroupNode) -> TreeNode {
            TreeNode {
                path: n.dir.to_string_lossy().into_owned(),
                name: n.info.name,
                icon: n.info.icon,
                color: n.info.color,
                children: n.children.into_iter().map(conv).collect(),
            }
        }
        Ok(self
            .lib
            .group_tree(dir)
            .map_err(e)?
            .into_iter()
            .map(conv)
            .collect())
    }

    pub(crate) fn row(&self, dir: &Path, info: SheetInfo, text: &str) -> SheetRow {
        let (title, preview) = title_and_preview(text, 140);
        let st = stats(text);
        let goal = info
            .goal
            .as_ref()
            .map(|g| goals::progress(g, metric_value(g.metric, &st)).ratio as f32);
        SheetRow {
            path: s(dir),
            id: info.id,
            title,
            preview,
            created: info.created,
            modified: info.modified,
            chars: st.chars,
            material: info.material,
            favorite: info.favorite,
            keywords: info.keywords,
            goal,
        }
    }

    /// 그룹의 시트들. `deep`=true면 하위 그룹까지 (프로젝트·필터 범위)
    pub fn sheets(&self, dir: &str, deep: bool) -> R<Vec<SheetRow>> {
        let dir = PathBuf::from(dir);
        let dirs: Vec<PathBuf> = if deep {
            self.lib.sheets_under(&dir).map_err(e)?
        } else {
            self.lib
                .list_sheets(&dir)
                .map_err(e)?
                .into_iter()
                .map(|(p, _)| p)
                .collect()
        };
        let mut rows = Vec::new();
        for d in dirs {
            if let Ok((info, text)) = self.lib.load_sheet(&d) {
                rows.push((info.order.clone(), self.row(&d, info, &text)));
            }
        }
        rows.sort_by(|a, b| a.0.cmp(&b.0));
        let mut rows: Vec<SheetRow> = rows.into_iter().map(|(_, r)| r).collect();
        // 휴지통이면 지운 마크다운 파일도 함께 (trash/file-…/이름.md)
        if dir == self.lib.root().join("trash") {
            if let Ok(rd) = std::fs::read_dir(&dir) {
                for en in rd.flatten() {
                    let d = en.path();
                    if !d.is_dir() || !en.file_name().to_string_lossy().starts_with("file-") {
                        continue;
                    }
                    for f in std::fs::read_dir(&d).into_iter().flatten().flatten() {
                        let fp = f.path();
                        if crate::external::is_text_file(&fp) {
                            if let Ok(doc) = self.load_file(&s(&fp)) {
                                rows.push(self.row(&fp, doc.info, &doc.text));
                            }
                        }
                    }
                }
            }
        }
        Ok(rows)
    }

    pub fn load(&self, path: &str) -> R<SheetDoc> {
        if crate::external::is_text_file(Path::new(path)) {
            return self.load_file(path);
        }
        let (info, text) = self.lib.load_sheet(Path::new(path)).map_err(e)?;
        Ok(SheetDoc {
            path: path.into(),
            info,
            text,
        })
    }

    /// 저장: 저널 먼저 → 원자적 저장 → 저널 지움 → 색인
    pub fn save(&self, path: &str, text: &str) -> R<SheetRow> {
        if crate::external::is_text_file(Path::new(path)) {
            return self.save_file(path, text);
        }
        let dir = PathBuf::from(path);
        let (mut info, old) = self.lib.load_sheet(&dir).map_err(e)?;
        if old == text {
            return Ok(self.row(&dir, info, text));
        }
        self.journal.record(&info.id, text).map_err(e)?;
        info.modified = now_rfc3339();
        self.lib
            .save_sheet(dir.parent().ok_or("잘못된 경로")?, &info, text)
            .map_err(e)?;
        self.journal.clear(&info.id).map_err(e)?;
        if !info.material {
            let delta = stats(text).chars as i64 - stats(&old).chars as i64;
            self.record_history(delta)?;
        }
        let (title, _) = title_and_preview(text, 0);
        self.index.lock().unwrap().upsert(&info.id, &title, text);
        Ok(self.row(&dir, info, text))
    }

    pub fn save_info(&self, path: &str, f: impl FnOnce(&mut SheetInfo)) -> R<SheetRow> {
        let dir = PathBuf::from(path);
        let (mut info, text) = self.lib.load_sheet(&dir).map_err(e)?;
        f(&mut info);
        self.lib
            .save_sheet(dir.parent().ok_or("잘못된 경로")?, &info, &text)
            .map_err(e)?;
        Ok(self.row(&dir, info, &text))
    }

    /// 새 시트 (그룹 맨 위)
    pub fn new_sheet(&self, group: &str, text: &str) -> R<SheetRow> {
        let group = PathBuf::from(group);
        let first = self
            .lib
            .list_sheets(&group)
            .map_err(e)?
            .into_iter()
            .next()
            .map(|(_, i)| i.order);
        let now = now_rfc3339();
        let info = SheetInfo {
            id: geulbang_core::new_id(),
            created: now.clone(),
            modified: now,
            order: order::between(None, first.as_deref()),
            keywords: vec![],
            material: false,
            favorite: false,
            goal: None,
            notes: vec![],
            bookmarks: vec![],
            published: vec![],
        };
        let dir = self.lib.save_sheet(&group, &info, text).map_err(e)?;
        let (title, _) = title_and_preview(text, 0);
        self.index.lock().unwrap().upsert(&info.id, &title, text);
        self.paths
            .lock()
            .unwrap()
            .insert(info.id.clone(), dir.clone());
        Ok(self.row(&dir, info, text))
    }

    fn last_order(&self, infos: impl Iterator<Item = String>) -> String {
        let last = infos.max();
        order::between(last.as_deref(), None)
    }

    pub fn new_group(&self, parent: &str, name: &str) -> R<String> {
        self.new_group_with(parent, name, None, None)
    }

    /// 새 그룹 (아이콘·색 함께)
    pub fn new_group_with(
        &self,
        parent: &str,
        name: &str,
        icon: Option<String>,
        color: Option<String>,
    ) -> R<String> {
        if name.trim().is_empty() {
            return Err("그룹 이름을 넣어 주세요".into());
        }
        let parent = PathBuf::from(parent);
        let orders = self
            .lib
            .group_tree(&parent)
            .map_err(e)?
            .into_iter()
            .map(|n| n.info.order);
        let info = GroupInfo {
            id: geulbang_core::new_id(),
            name: name.trim().to_string(),
            order: self.last_order(orders),
            icon,
            color,
            sort: SortMode::Manual,
            keywords: vec![],
            goal: None,
        };
        Ok(s(&self.lib.create_group(&parent, &info).map_err(e)?))
    }

    /// 그룹 이름·아이콘·색 고치기
    pub fn update_group(
        &self,
        path: &str,
        name: &str,
        icon: Option<String>,
        color: Option<String>,
    ) -> R<()> {
        let dir = Path::new(path);
        let file = dir.join("group.json");
        let mut info: GroupInfo =
            serde_json::from_slice(&std::fs::read(&file).map_err(e)?).map_err(e)?;
        if !name.trim().is_empty() {
            info.name = name.trim().to_string();
        }
        info.icon = icon;
        info.color = color;
        self.lib.save_group_info(dir, &info).map_err(e)
    }

    pub fn new_project(&self, name: &str) -> R<String> {
        let orders = self
            .lib
            .projects()
            .map_err(e)?
            .into_iter()
            .map(|(_, p)| p.order);
        let info = ProjectInfo {
            id: geulbang_core::new_id(),
            name: name.trim().to_string(),
            order: self.last_order(orders),
            icon: None,
            color: None,
            archived: None,
            export_style: None,
            goal: None,
        };
        Ok(s(&self.lib.create_project(&info).map_err(e)?))
    }

    /// 휴지통으로 — 돌려주는 값은 휴지통 안 자리 (되돌리기에 씀)
    pub fn trash(&self, path: &str) -> R<String> {
        let dir = PathBuf::from(path);
        let (info, _) = self.lib.load_sheet(&dir).map_err(e)?;
        let to = self.lib.trash_sheet(&dir).map_err(e)?;
        self.index.lock().unwrap().remove(&info.id);
        self.paths.lock().unwrap().remove(&info.id);
        Ok(s(&to))
    }

    /// 휴지통 비우기 (영구 삭제) — 지운 개수
    pub fn empty_trash(&self) -> R<usize> {
        let trash = self.lib.root().join("trash");
        let mut n = 0;
        for en in std::fs::read_dir(&trash).map_err(e)?.flatten() {
            let p = en.path();
            let r = if p.is_dir() {
                std::fs::remove_dir_all(&p)
            } else {
                std::fs::remove_file(&p)
            };
            if r.is_ok() {
                n += 1;
            }
        }
        Ok(n)
    }

    /// 시트 복제 (바로 아래에 ‘(사본)’)
    pub fn duplicate(&self, path: &str) -> R<SheetRow> {
        let doc = self.load(path)?;
        if crate::external::is_text_file(Path::new(path)) {
            let p = Path::new(path);
            let stem = p.file_stem().and_then(|x| x.to_str()).unwrap_or("글");
            let ext = p.extension().and_then(|x| x.to_str()).unwrap_or("md");
            let dir = p.parent().ok_or("잘못된 경로")?;
            let to = (1..)
                .map(|n| {
                    let tag = if n == 1 {
                        String::new()
                    } else {
                        format!(" {n}")
                    };
                    dir.join(format!("{stem} (사본{tag}).{ext}"))
                })
                .find(|c| !c.exists())
                .ok_or("이름을 만들 수 없습니다")?;
            geulbang_store::write_atomic(&to, doc.text.as_bytes()).map_err(e)?;
            self.reindex()?;
            return self
                .load_file(&s(&to))
                .map(|d| self.row(&to, d.info, &d.text));
        }
        let dir = PathBuf::from(path);
        let group = dir.parent().ok_or("잘못된 경로")?;
        let row = self.new_sheet(&s(group), &doc.text)?;
        // 순서: 원본 바로 뒤
        let siblings = self.lib.list_sheets(group).map_err(e)?;
        let next = siblings
            .iter()
            .map(|(_, i)| &i.order)
            .filter(|o| **o > doc.info.order)
            .min()
            .cloned();
        let nd = PathBuf::from(&row.path);
        let (mut ni, nt) = self.lib.load_sheet(&nd).map_err(e)?;
        ni.order = order::between(Some(&doc.info.order), next.as_deref());
        ni.keywords = doc.info.keywords.clone();
        self.lib.save_sheet(group, &ni, &nt).map_err(e)?;
        Ok(self.row(&nd, ni, &nt))
    }

    /// 휴지통에서 되살리기 (시트든 마크다운 파일이든)
    pub fn restore(&self, path: &str) -> R<String> {
        if crate::external::is_text_file(Path::new(path)) {
            let to = self.restore_file(path)?;
            self.reindex()?;
            return Ok(to);
        }
        let to = self.lib.restore_sheet(Path::new(path)).map_err(e)?;
        self.reindex()?;
        Ok(s(&to))
    }

    pub fn move_to(&self, path: &str, group: &str) -> R<String> {
        let to = self
            .lib
            .move_sheet(Path::new(path), Path::new(group))
            .map_err(e)?;
        self.reindex()?;
        Ok(s(&to))
    }

    /// 빠르게 열기 ⌘O — 제목 점수순 (초성 포함)
    pub fn quick_open(&self, query: &str) -> R<Vec<Found>> {
        let paths = self.paths.lock().unwrap().clone();
        let mut out = Vec::new();
        for (_id, dir) in paths {
            if let Ok(SheetDoc { text, .. }) = self.load(&s(&dir)) {
                let (title, preview) = title_and_preview(&text, 60);
                if let Some(score) = geulbang_core::quick_open::score(query, &title) {
                    out.push(Found {
                        path: s(&dir),
                        title,
                        snippet: preview,
                        score,
                    });
                }
            }
        }
        out.sort_by(|a, b| b.score.cmp(&a.score).then_with(|| a.title.cmp(&b.title)));
        out.truncate(50);
        Ok(out)
    }

    /// 라이브러리 검색 ⇧⌘F
    pub fn search(&self, query: &str) -> R<Vec<Found>> {
        let hits = self.index.lock().unwrap().search(query, None);
        let paths = self.paths.lock().unwrap();
        Ok(hits
            .into_iter()
            .filter_map(|h| {
                Some(Found {
                    path: s(paths.get(&h.id)?),
                    title: h.title,
                    snippet: h.snippet,
                    score: h.score,
                })
            })
            .collect())
    }

    /// 내보낼 글들 (추가자료 빼고, 그림 경로는 절대 경로로)
    pub(crate) fn export_texts(&self, paths: &[String]) -> R<Vec<String>> {
        let mut texts = Vec::new();
        for p in paths {
            let doc = self.load(p)?;
            if doc.info.material {
                continue;
            }
            let base = if crate::external::is_text_file(Path::new(p)) {
                Path::new(p).parent().map(s).unwrap_or_default()
            } else {
                p.clone()
            };
            texts.push(geulbang_export::absolutize_images(&doc.text, &base));
        }
        Ok(texts)
    }

    /// 내보내기: 시트 경로들(순서대로) → 글. 추가자료는 뺀다.
    pub fn export(&self, paths: &[String], format: &str, title: &str, style: &str) -> R<String> {
        let texts = self.export_texts(paths)?;
        let css = geulbang_export::style::document_css(&self.export_style(style));
        let refs: Vec<&str> = texts.iter().map(String::as_str).collect();
        let f = match format {
            "md" => geulbang_export::Format::Markdown,
            "txt" => geulbang_export::Format::Text,
            "html" => geulbang_export::Format::HtmlDocument,
            _ => geulbang_export::Format::Html,
        };
        Ok(geulbang_export::export(
            &refs,
            f,
            &geulbang_export::Options {
                title,
                css: Some(&css),
            },
        ))
    }

    /// DOCX·ePub 파일로 내보내기
    #[allow(clippy::too_many_arguments)]
    pub fn export_file(
        &self,
        paths: &[String],
        format: &str,
        title: &str,
        dest: &str,
        style: &str,
        author: &str,
        cover: Option<&str>,
    ) -> R<()> {
        let texts = self.export_texts(paths)?;
        let style = self.export_style(style);
        let refs: Vec<&str> = texts.iter().map(String::as_str).collect();
        let bytes = match format {
            "docx" => geulbang_export::docx(&refs, title, &style),
            "epub" => {
                let id = geulbang_core::new_id();
                geulbang_export::epub(&refs, title, author, &id, &now_rfc3339(), &style, cover)
            }
            "rtf" => geulbang_export::rtf(&refs, &style).into_bytes(),
            "textpack" => geulbang_export::textpack(&geulbang_export::export(
                &refs,
                geulbang_export::Format::Markdown,
                &geulbang_export::Options { title, css: None },
            )),
            _ => return Err(format!("모르는 형식: {format}")),
        };
        geulbang_store::write_atomic(Path::new(dest), &bytes).map_err(e)
    }

    /// 공유용 임시 파일로 내보내기 (캐시 폴더/share/제목.확장자) → 경로
    #[allow(clippy::too_many_arguments)]
    pub fn export_temp(
        &self,
        cache: &Path,
        paths: &[String],
        format: &str,
        title: &str,
        style: &str,
        author: &str,
        cover: Option<&str>,
    ) -> R<String> {
        let dir = cache.join("share");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).map_err(e)?;
        let name: String = title
            .chars()
            .map(|c| {
                if matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') {
                    '-'
                } else {
                    c
                }
            })
            .collect::<String>()
            .trim()
            .to_string();
        let name = if name.is_empty() {
            "글".to_string()
        } else {
            name
        };
        let dest = dir.join(format!("{name}.{format}"));
        match format {
            "md" | "txt" | "html" => {
                let out = self.export(paths, format, title, style)?;
                geulbang_store::write_atomic(&dest, out.as_bytes()).map_err(e)?;
            }
            _ => self.export_file(paths, format, title, &s(&dest), style, author, cover)?,
        }
        Ok(s(&dest))
    }

    pub fn import_file(&self, file: &Path) -> R<SheetRow> {
        let text = crate::convert::file_to_markdown(file)?;
        let inbox = s(&self.lib.inbox());
        self.new_sheet(&inbox, &text)
    }

    /// 백업 한 번 + 보관 규칙 정리
    pub fn backup_now(&self) -> R<()> {
        let now = now_secs();
        geulbang_backup::snapshot(self.lib.root(), &self.backups, now).map_err(e)?;
        geulbang_backup::prune(&self.backups, now).map_err(e)?;
        Ok(())
    }
}

impl AppState {
    fn history_file(&self) -> PathBuf {
        self.lib
            .root()
            .join("history")
            .join(format!("{}.json", self.device))
    }

    /// 오늘 쓴 양을 이 기기 기록 파일에 더한다
    fn record_history(&self, delta: i64) -> R<()> {
        if delta == 0 {
            return Ok(());
        }
        let f = self.history_file();
        let mut h: History = std::fs::read(&f)
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default();
        h.record(&today(), delta);
        geulbang_store::write_atomic(&f, serde_json::to_string(&h).map_err(e)?.as_bytes())
            .map_err(e)
    }

    /// 모든 기기 기록 합치기
    pub fn history(&self) -> R<History> {
        let dir = self.lib.root().join("history");
        let mut all = Vec::new();
        if let Ok(rd) = std::fs::read_dir(&dir) {
            for en in rd.flatten() {
                if let Ok(h) =
                    serde_json::from_slice::<History>(&std::fs::read(en.path()).unwrap_or_default())
                {
                    all.push(h);
                }
            }
        }
        Ok(History::merge(all.iter()))
    }

    pub fn set_goal(&self, path: &str, goal: Option<Goal>) -> R<SheetRow> {
        self.save_info(path, |i| i.goal = goal)
    }

    /// 시트 목표 상태 (목표가 없으면 None)
    pub fn goal_view(&self, path: &str) -> R<Option<GoalView>> {
        let (info, text) = self.lib.load_sheet(Path::new(path)).map_err(e)?;
        let Some(goal) = info.goal else {
            return Ok(None);
        };
        Ok(Some(self.make_goal_view(goal, &stats(&text))?))
    }

    /// 목표 + 지금 통계 → 진행 상태
    pub(crate) fn make_goal_view(&self, goal: Goal, st: &geulbang_markup::Stats) -> R<GoalView> {
        let current = metric_value(goal.metric, st);
        let p = goals::progress(&goal, current);
        let written_today = self.history()?.sum(&today(), &today()).max(0) as u32;
        let before = current.saturating_sub(if goal.metric == GoalMetric::Chars {
            written_today
        } else {
            0
        });
        let daily = goals::daily_target(&goal, &today(), before, current - before);
        Ok(GoalView {
            current,
            target: goal.target,
            ratio: p.ratio,
            state: p.state,
            daily_left: daily,
            goal,
        })
    }

    /// 커서 자리(UTF-16)에서 나누기: 뒷부분이 바로 아래 새 시트로
    pub fn split(&self, path: &str, at_utf16: usize) -> R<SheetRow> {
        let dir = PathBuf::from(path);
        let (info, text) = self.lib.load_sheet(&dir).map_err(e)?;
        let at = utf16_to_byte(&text, at_utf16);
        let (head, tail) = text.split_at(at);
        let group = dir.parent().ok_or("잘못된 경로")?;
        let siblings = self.lib.list_sheets(group).map_err(e)?;
        let next = siblings
            .iter()
            .map(|(_, i)| &i.order)
            .filter(|o| **o > info.order)
            .min()
            .cloned();
        let tail = tail.trim_start_matches('\n').to_string();
        self.save(path, head.trim_end())?;
        let row = self.new_sheet(&s(group), &tail)?;
        let new_dir = PathBuf::from(&row.path);
        let (mut ninfo, ntext) = self.lib.load_sheet(&new_dir).map_err(e)?;
        ninfo.order = order::between(Some(&info.order), next.as_deref());
        self.lib.save_sheet(group, &ninfo, &ntext).map_err(e)?;
        Ok(self.row(&new_dir, ninfo, &ntext))
    }

    /// 합치기: 첫 시트에 나머지를 차례로 붙이고, 나머지는 휴지통으로
    pub fn merge(&self, paths: &[String]) -> R<SheetRow> {
        let (first, rest) = paths.split_first().ok_or("합칠 시트가 없습니다")?;
        let mut text = self.lib.load_sheet(Path::new(first)).map_err(e)?.1;
        for p in rest {
            let t = self.lib.load_sheet(Path::new(p)).map_err(e)?.1;
            text = format!("{}\n\n{}", text.trim_end(), t.trim_start());
        }
        let row = self.save(first, &text)?;
        for p in rest {
            self.trash(p)?;
        }
        Ok(row)
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GoalView {
    pub goal: Goal,
    pub current: u32,
    pub target: u32,
    pub ratio: f64,
    pub state: goals::GoalState,
    /// 오늘 더 써야 할 양 (마감·쓰는 날이 아니면 None)
    pub daily_left: Option<u32>,
}

fn metric_value(m: GoalMetric, st: &geulbang_markup::Stats) -> u32 {
    (match m {
        GoalMetric::Chars => st.chars,
        GoalMetric::CharsNoSpace => st.chars_no_space,
        GoalMetric::Words => st.words,
        GoalMetric::Sentences => st.sentences,
        GoalMetric::Paragraphs => st.paragraphs,
        GoalMetric::ManuscriptPages => st.manuscript_pages,
        GoalMetric::ReadingMinutes => st.reading_seconds.div_ceil(60),
    }) as u32
}

fn utf16_to_byte(text: &str, u: usize) -> usize {
    let mut acc = 0;
    for (b, c) in text.char_indices() {
        if acc >= u {
            return b;
        }
        acc += c.len_utf16();
    }
    text.len()
}

/// 오늘 날짜 (UTC 기준 YYYY-MM-DD)
pub(crate) fn today() -> String {
    now_rfc3339()[..10].to_string()
}

/// 시트 폴더인가
pub fn is_sheet(p: &Path) -> bool {
    p.extension().and_then(|x| x.to_str()) == Some(SHEET_EXT)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn state() -> (tempfile::TempDir, AppState) {
        let t = tempfile::tempdir().unwrap();
        let st = AppState::open(t.path().join("lib"), t.path().join("data")).unwrap();
        (t, st)
    }

    #[test]
    fn write_flow() {
        let (_t, st) = state();
        let tree = st.tree().unwrap();
        let a = st.new_sheet(&tree.inbox, "# 첫 글").unwrap();
        let b = st.new_sheet(&tree.inbox, "# 둘째 글").unwrap();
        // 새 시트는 맨 위
        let rows = st.sheets(&tree.inbox, false).unwrap();
        assert_eq!(
            rows.iter().map(|r| r.id.as_str()).collect::<Vec<_>>(),
            [b.id.as_str(), a.id.as_str()]
        );
        let saved = st.save(&a.path, "# 바다\n파도가 친다.").unwrap();
        assert_eq!(saved.title, "바다");
        assert_eq!(st.load(&a.path).unwrap().text, "# 바다\n파도가 친다.");
        assert_eq!(st.search("파도").unwrap()[0].path, a.path);
        assert_eq!(st.quick_open("ㅂㄷ").unwrap()[0].title, "바다");
        assert!(st.journal.pending().unwrap().is_empty());
        st.trash(&a.path).unwrap();
        assert!(st.search("파도").unwrap().is_empty());
    }

    #[test]
    fn groups_projects_export_backup() {
        let (_t, st) = state();
        let tree = st.tree().unwrap();
        let g = st.new_group(&tree.notes, "소설").unwrap();
        let p = st.new_project("장편").unwrap();
        let tree = st.tree().unwrap();
        assert_eq!(tree.groups[0].name, "소설");
        assert_eq!(tree.projects[0].name, "장편");
        let s1 = st.new_sheet(&g, "# 가\n**굵게** ++메모++").unwrap();
        let s2 = st.new_sheet(&tree.projects[0].main, "# 나").unwrap();
        st.save_info(&s2.path, |i| i.material = true).unwrap();
        let html = st
            .export(&[s1.path.clone(), s2.path.clone()], "html-body", "t", "")
            .unwrap();
        assert!(
            html.contains("<strong>굵게</strong>")
                && !html.contains("메모")
                && !html.contains("나</h1>")
        );
        assert!(!p.is_empty());
        st.backup_now().unwrap();
        assert_eq!(geulbang_backup::list(&st.backups).unwrap().len(), 1);
    }

    #[test]
    fn journal_recovery_after_crash() {
        let t = tempfile::tempdir().unwrap();
        let (lib, data) = (t.path().join("lib"), t.path().join("data"));
        let path;
        {
            let st = AppState::open(lib.clone(), data.clone()).unwrap();
            let row = st.new_sheet(&st.tree().unwrap().inbox, "처음").unwrap();
            path = row.path;
            // 저장 도중 꺼졌다고 치자: 저널만 남음
            st.journal.record(&row.id, "쓰던 글").unwrap();
        }
        let st = AppState::open(lib, data).unwrap();
        assert_eq!(st.load(&path).unwrap().text, "쓰던 글");
        assert!(st.journal.pending().unwrap().is_empty());
    }

    #[test]
    fn goals_split_merge_history() {
        let (_t, st) = state();
        let inbox = st.tree().unwrap().inbox;
        let a = st.new_sheet(&inbox, "").unwrap();
        st.save(&a.path, "# 가\n첫 문단\n\n둘째 문단").unwrap();
        assert!(st.history().unwrap().days.values().sum::<i64>() > 0);
        let goal = Goal {
            kind: geulbang_core::GoalKind::AtLeast,
            metric: GoalMetric::Chars,
            target: 10,
            deadline: None,
            days: vec![],
        };
        st.set_goal(&a.path, Some(goal)).unwrap();
        let gv = st.goal_view(&a.path).unwrap().unwrap();
        assert!(gv.current >= 10 && gv.ratio >= 1.0);
        // ‘둘째’ 앞에서 나누기 (UTF-16 위치)
        let text = st.load(&a.path).unwrap().text;
        let at = text.find("둘째").unwrap();
        let at16 = text[..at].encode_utf16().count();
        let b = st.split(&a.path, at16).unwrap();
        assert_eq!(st.load(&b.path).unwrap().text, "둘째 문단");
        let rows = st.sheets(&inbox, false).unwrap();
        assert_eq!(
            rows.iter().map(|r| r.path.clone()).collect::<Vec<_>>(),
            [a.path.clone(), b.path.clone()]
        );
        let m = st.merge(&[a.path.clone(), b.path.clone()]).unwrap();
        assert!(st
            .load(&m.path)
            .unwrap()
            .text
            .ends_with("첫 문단\n\n둘째 문단"));
        assert_eq!(st.sheets(&inbox, false).unwrap().len(), 1);
    }

    #[test]
    fn rfc3339_shape() {
        let n = now_rfc3339();
        assert_eq!(n.len(), 20);
        assert!(n.ends_with('Z') && n.as_bytes()[10] == b'T');
    }
}
