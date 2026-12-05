//! 앱 동작 — Tauri와 떨어진 순수 Rust (테스트 가능). 명령(commands)은 이 함수들을 부르기만 한다.

use geulbang_core::{order, GroupInfo, ProjectInfo, SheetInfo, SortMode};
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
}

pub type R<T> = Result<T, String>;

fn e<E: std::fmt::Display>(x: E) -> String {
    x.to_string()
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TreeNode {
    pub path: String,
    pub name: String,
    pub icon: Option<String>,
    pub children: Vec<TreeNode>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectView {
    pub path: String,
    pub name: String,
    pub archived: bool,
    pub main: String,
    pub extras: String,
    pub groups: Vec<TreeNode>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryTree {
    pub root: String,
    pub inbox: String,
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

fn s(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}

impl AppState {
    pub fn open(root: PathBuf, data: PathBuf) -> R<Self> {
        let lib = Library::open(&root).map_err(e)?;
        std::fs::create_dir_all(root.join("projects")).map_err(e)?;
        let journal = Journal::open(data.join("journal")).map_err(e)?;
        let st = Self {
            lib,
            journal,
            index: Mutex::new(Index::new()),
            paths: Mutex::new(HashMap::new()),
            backups: data.join("backups"),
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
                archived: p.archived.is_some(),
                main: s(&dir.join("main")),
                extras: s(&dir.join("extras")),
                groups: self.nodes(&dir.join("main"))?,
            });
        }
        Ok(LibraryTree {
            root: s(root),
            inbox: s(&self.lib.inbox()),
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

    fn row(&self, dir: &Path, info: SheetInfo, text: &str) -> SheetRow {
        let (title, preview) = title_and_preview(text, 140);
        SheetRow {
            path: s(dir),
            id: info.id,
            title,
            preview,
            created: info.created,
            modified: info.modified,
            chars: stats(text).chars,
            material: info.material,
            favorite: info.favorite,
            keywords: info.keywords,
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
        Ok(rows.into_iter().map(|(_, r)| r).collect())
    }

    pub fn load(&self, path: &str) -> R<SheetDoc> {
        let (info, text) = self.lib.load_sheet(Path::new(path)).map_err(e)?;
        Ok(SheetDoc {
            path: path.into(),
            info,
            text,
        })
    }

    /// 저장: 저널 먼저 → 원자적 저장 → 저널 지움 → 색인
    pub fn save(&self, path: &str, text: &str) -> R<SheetRow> {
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
            icon: None,
            color: None,
            sort: SortMode::Manual,
            keywords: vec![],
            goal: None,
        };
        Ok(s(&self.lib.create_group(&parent, &info).map_err(e)?))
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

    pub fn trash(&self, path: &str) -> R<()> {
        let dir = PathBuf::from(path);
        let (info, _) = self.lib.load_sheet(&dir).map_err(e)?;
        self.lib.trash_sheet(&dir).map_err(e)?;
        self.index.lock().unwrap().remove(&info.id);
        self.paths.lock().unwrap().remove(&info.id);
        Ok(())
    }

    pub fn restore(&self, path: &str) -> R<String> {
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
            if let Ok((_, text)) = self.lib.load_sheet(&dir) {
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

    /// 내보내기: 시트 경로들(순서대로) → 글. 추가자료는 뺀다.
    pub fn export(&self, paths: &[String], format: &str, title: &str) -> R<String> {
        let mut texts = Vec::new();
        for p in paths {
            let (info, text) = self.lib.load_sheet(Path::new(p)).map_err(e)?;
            if !info.material {
                texts.push(text);
            }
        }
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
            &geulbang_export::Options { title, css: None },
        ))
    }

    /// 다른 곳의 .md·.txt 파일을 문서함으로 가져오기
    pub fn import_file(&self, file: &Path) -> R<SheetRow> {
        let text = std::fs::read_to_string(file).map_err(e)?;
        let text = text.trim_start_matches('\u{feff}').replace("\r\n", "\n");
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
            .export(&[s1.path.clone(), s2.path.clone()], "html-body", "t")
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
    fn rfc3339_shape() {
        let n = now_rfc3339();
        assert_eq!(n.len(), 20);
        assert!(n.ends_with('Z') && n.as_bytes()[10] == b'T');
    }
}
