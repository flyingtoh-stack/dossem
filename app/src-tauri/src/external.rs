//! 외부 폴더 · 파일 열기 — 컴퓨터 어디에 있든 .md·.markdown·.txt 파일을 **그 자리에서** 열고 고친다.
//! (Ulysses ‘외부 폴더’와 같은 방식) 저장은 원자적 쓰기, 쓰는 중에는 비상 저널.

use crate::ops::{e, s, AppState, SheetDoc, SheetRow, TreeNode, R};
use geulbang_core::SheetInfo;
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use unicode_normalization::UnicodeNormalization;

pub const TEXT_EXTS: [&str; 4] = ["md", "markdown", "txt", "text"];

pub fn is_text_file(p: &Path) -> bool {
    p.extension()
        .and_then(|x| x.to_str())
        .is_some_and(|x| TEXT_EXTS.contains(&x.to_lowercase().as_str()))
        && !p.is_dir()
}

fn ts(t: std::io::Result<std::time::SystemTime>) -> String {
    let secs = t
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let days = secs.div_euclid(86_400);
    let rem = secs.rem_euclid(86_400);
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!(
        "{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}Z",
        rem / 3600,
        rem % 3600 / 60,
        rem % 60
    )
}

fn journal_id(path: &str) -> String {
    let h = Sha256::digest(path.as_bytes());
    format!(
        "ext-{}",
        h.iter()
            .take(12)
            .map(|b| format!("{b:02x}"))
            .collect::<String>()
    )
}

impl AppState {
    fn folders_file(&self) -> PathBuf {
        self.data.join("external-folders.json")
    }

    fn journal_map_file(&self) -> PathBuf {
        self.data.join("external-journal.json")
    }

    /// 사이드바에 붙인 외부 폴더들
    pub fn external_folders(&self) -> Vec<String> {
        std::fs::read(self.folders_file())
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default()
    }

    pub fn add_external(&self, folder: &str) -> R<()> {
        let p = Path::new(folder);
        if !p.is_dir() {
            return Err("폴더를 찾을 수 없습니다".into());
        }
        let mut list = self.external_folders();
        if !list.iter().any(|x| x == folder) {
            list.push(folder.to_string());
        }
        geulbang_store::write_atomic(
            &self.folders_file(),
            serde_json::to_string(&list).map_err(e)?.as_bytes(),
        )
        .map_err(e)?;
        self.reindex()
    }

    pub fn remove_external(&self, folder: &str) -> R<()> {
        let list: Vec<String> = self
            .external_folders()
            .into_iter()
            .filter(|x| x != folder)
            .collect();
        geulbang_store::write_atomic(
            &self.folders_file(),
            serde_json::to_string(&list).map_err(e)?.as_bytes(),
        )
        .map_err(e)?;
        self.reindex()
    }

    /// 외부 폴더 안에 새 하위 폴더
    pub fn new_folder(&self, parent: &str, name: &str) -> R<String> {
        let name = name.trim().replace(['/', '\\', ':'], "-");
        if name.is_empty() {
            return Err("폴더 이름을 넣어 주세요".into());
        }
        let p = Path::new(parent).join(&name);
        if p.exists() {
            return Err("같은 이름의 폴더가 있습니다".into());
        }
        std::fs::create_dir_all(&p).map_err(e)?;
        Ok(s(&p))
    }

    /// 외부 폴더 나무 (하위 폴더 = 그룹, 숨김 폴더 제외)
    /// 붙인 폴더들의 하위 폴더 나무 — 글(.md·.txt)이 어딘가에 든 폴더만 (빈 폴더·그림 폴더·앱 묶음은 뺌)
    pub fn external_tree(&self) -> Vec<TreeNode> {
        fn skip(p: &Path) -> bool {
            let n = p.file_name().and_then(|n| n.to_str()).unwrap_or("");
            hidden(p)
                || matches!(n, "node_modules" | "target" | "__pycache__" | "Library")
                || [
                    ".app",
                    ".bundle",
                    ".photoslibrary",
                    ".gbsheet",
                    ".framework",
                    ".pkg",
                ]
                .iter()
                .any(|x| n.ends_with(x))
        }
        /// (나무, 안에 글이 있는가)
        fn walk(dir: &Path, depth: usize) -> (TreeNode, bool) {
            let mut children = Vec::new();
            let mut has_text = false;
            if let Ok(rd) = std::fs::read_dir(dir) {
                let mut subs = Vec::new();
                for en in rd.flatten() {
                    let p = en.path();
                    if bundle_text(&p).is_some() {
                        has_text = true;
                    } else if p.is_dir() {
                        if !skip(&p) {
                            subs.push(p);
                        }
                    } else if is_text_file(&p) {
                        has_text = true;
                    }
                }
                subs.sort();
                if depth < 6 {
                    for p in subs {
                        let (node, text) = walk(&p, depth + 1);
                        if text {
                            has_text = true;
                            children.push(node);
                        }
                    }
                }
            }
            let node = TreeNode {
                path: s(dir),
                name: dir
                    .file_name()
                    .map(|n| n.to_string_lossy().nfc().collect())
                    .unwrap_or_else(|| s(dir)),
                icon: Some("folder".into()),
                color: None,
                children,
            };
            (node, has_text)
        }
        self.external_folders()
            .iter()
            .map(|f| walk(Path::new(f), 0).0)
            .collect()
    }

    /// 폴더 안 글 파일들 (`deep`이면 하위 폴더까지)
    pub fn list_files(&self, dir: &str, deep: bool) -> R<Vec<SheetRow>> {
        let mut out = Vec::new();
        collect(Path::new(dir), deep, &mut out);
        let mut rows = Vec::new();
        for p in out {
            if let Ok(doc) = self.load_file(&s(&p)) {
                rows.push(self.row(&p, doc.info, &doc.text));
            }
        }
        rows.sort_by(|a, b| b.modified.cmp(&a.modified));
        Ok(rows)
    }

    pub fn load_file(&self, path: &str) -> R<SheetDoc> {
        let p = Path::new(path);
        let raw = std::fs::read(p).map_err(e)?;
        // 맥 파일 이름에서 온 ‘풀어 쓴 한글(NFD)’은 붙여 쓴 한글(NFC)로 보여 준다
        let text: String = String::from_utf8_lossy(&raw)
            .trim_start_matches('\u{feff}')
            .replace("\r\n", "\n")
            .nfc()
            .collect();
        let meta = std::fs::metadata(p).map_err(e)?;
        let extra = self.ext_meta(path);
        let info = SheetInfo {
            id: path.to_string(),
            created: extra.created.unwrap_or_else(|| ts(meta.created())),
            modified: ts(meta.modified()),
            order: String::new(),
            keywords: vec![],
            material: false,
            favorite: false,
            goal: None,
            notes: extra.notes,
            bookmarks: extra.bookmarks,
            published: vec![],
        };
        Ok(SheetDoc {
            path: path.into(),
            info,
            text,
        })
    }

    /// 파일 그 자리에 저장 (저널 → 원자적 쓰기 → 저널 지움)
    pub fn save_file(&self, path: &str, text: &str) -> R<SheetRow> {
        let old = self.load_file(path).map(|d| d.text).unwrap_or_default();
        if old != text {
            let jid = journal_id(path);
            let mut map: BTreeMap<String, String> = std::fs::read(self.journal_map_file())
                .ok()
                .and_then(|b| serde_json::from_slice(&b).ok())
                .unwrap_or_default();
            if map.insert(jid.clone(), path.to_string()).is_none() {
                geulbang_store::write_atomic(
                    &self.journal_map_file(),
                    serde_json::to_string(&map).map_err(e)?.as_bytes(),
                )
                .map_err(e)?;
            }
            self.journal.record(&jid, text).map_err(e)?;
            geulbang_store::write_atomic(Path::new(path), text.as_bytes()).map_err(e)?;
            self.journal.clear(&jid).map_err(e)?;
            let (title, _) = geulbang_markup::title_and_preview(text, 0);
            self.index.lock().unwrap().upsert(path, &title, text);
            self.paths
                .lock()
                .unwrap()
                .insert(path.to_string(), PathBuf::from(path));
        }
        let doc = self.load_file(path)?;
        Ok(self.row(Path::new(path), doc.info, &doc.text))
    }

    pub(crate) fn recover_external(&self, jid: &str, text: &str) -> R<()> {
        let map: BTreeMap<String, String> = std::fs::read(self.journal_map_file())
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default();
        if let Some(path) = map.get(jid) {
            geulbang_store::write_atomic(Path::new(path), text.as_bytes()).map_err(e)?;
        }
        self.journal.clear(jid).map_err(e)
    }

    /// 외부 폴더에 새 글 파일 (“새 글.md”, 겹치면 번호)
    pub fn new_file(&self, dir: &str, text: &str) -> R<SheetRow> {
        let d = Path::new(dir);
        let mut n = 1;
        let mut p = d.join("새 글.md");
        while p.exists() {
            n += 1;
            p = d.join(format!("새 글 {n}.md"));
        }
        geulbang_store::write_atomic(&p, text.as_bytes()).map_err(e)?;
        let doc = self.load_file(&s(&p))?;
        Ok(self.row(&p, doc.info, &doc.text))
    }

    /// 외부 파일 지우기 = 라이브러리 휴지통으로 옮기기 (원래 자리 기록)
    /// 마크다운 파일을 글방 휴지통으로 (`trash/file-…/이름.md`) — 돌려주는 값은 휴지통 안 파일
    pub fn trash_file(&self, path: &str) -> R<String> {
        let p = Path::new(path);
        let to_dir = self
            .lib
            .root()
            .join("trash")
            .join(format!("file-{}", geulbang_core::new_id()));
        std::fs::create_dir_all(&to_dir).map_err(e)?;
        let to = to_dir.join(p.file_name().ok_or("잘못된 파일")?);
        if std::fs::rename(p, &to).is_err() {
            std::fs::copy(p, &to).map_err(e)?;
            std::fs::remove_file(p).map_err(e)?;
        }
        geulbang_store::write_atomic(&to_dir.join(".origin-path"), path.as_bytes()).map_err(e)?;
        self.index.lock().unwrap().remove(path);
        self.paths.lock().unwrap().remove(path);
        Ok(s(&to))
    }

    /// 휴지통의 마크다운 파일을 원래 폴더로 (같은 이름이 있으면 ‘(되살림)’을 붙임)
    pub fn restore_file(&self, trashed: &str) -> R<String> {
        let f = Path::new(trashed);
        let dir = f.parent().ok_or("잘못된 경로")?;
        let origin = std::fs::read_to_string(dir.join(".origin-path"))
            .map(PathBuf::from)
            .map_err(|_| "원래 자리를 알 수 없습니다")?;
        let parent = origin.parent().ok_or("잘못된 경로")?;
        std::fs::create_dir_all(parent).map_err(e)?;
        let mut to = origin.clone();
        if to.exists() {
            let stem = origin.file_stem().and_then(|x| x.to_str()).unwrap_or("글");
            let ext = origin.extension().and_then(|x| x.to_str()).unwrap_or("md");
            to = (1..)
                .map(|n| {
                    let tag = if n == 1 {
                        String::new()
                    } else {
                        format!(" {n}")
                    };
                    parent.join(format!("{stem} (되살림{tag}).{ext}"))
                })
                .find(|c| !c.exists())
                .unwrap_or(origin);
        }
        if std::fs::rename(f, &to).is_err() {
            std::fs::copy(f, &to).map_err(e)?;
            std::fs::remove_file(f).map_err(e)?;
        }
        let _ = std::fs::remove_dir_all(dir);
        Ok(s(&to))
    }

    fn opened_file(&self) -> PathBuf {
        self.data.join("opened-files.json")
    }

    /// ‘파일 열기’에 모인 파일들 (새로 연 것이 위)
    pub fn opened_files(&self) -> Vec<String> {
        std::fs::read(self.opened_file())
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default()
    }

    fn write_opened(&self, list: &[String]) -> R<()> {
        geulbang_store::write_atomic(
            &self.opened_file(),
            serde_json::to_string(list).map_err(e)?.as_bytes(),
        )
        .map_err(e)
    }

    /// 파일 열기: 폴더째 붙이지 않고 그 파일 하나만 ‘파일 열기’ 목록 맨 위에 둔다 (Ulysses 방식)
    pub fn open_file(&self, file: &str) -> R<String> {
        let p = Path::new(file);
        if !is_text_file(p) {
            return Err("마크다운(.md)·텍스트(.txt) 파일만 열 수 있습니다".into());
        }
        let mut list: Vec<String> = self
            .opened_files()
            .into_iter()
            .filter(|x| x != file)
            .collect();
        list.insert(0, file.to_string());
        list.truncate(200);
        self.write_opened(&list)?;
        self.index_one_file(file);
        Ok(file.into())
    }

    /// 파일 하나만 찾기 색인에 넣기 (전체 다시 색인하지 않음)
    fn index_one_file(&self, file: &str) {
        if let Ok(doc) = self.load_file(file) {
            let (title, _) = geulbang_markup::title_and_preview(&doc.text, 0);
            self.index.lock().unwrap().upsert(file, &title, &doc.text);
            self.paths
                .lock()
                .unwrap()
                .insert(file.to_string(), PathBuf::from(file));
        }
    }

    /// ‘파일 열기’ 목록에서 빼기 (파일은 그대로)
    pub fn close_file(&self, file: &str) -> R<()> {
        let list: Vec<String> = self
            .opened_files()
            .into_iter()
            .filter(|x| x != file)
            .collect();
        self.write_opened(&list)
    }

    /// ‘파일 열기’ 목록의 줄들 (없어진 파일은 빼고)
    pub fn opened_rows(&self) -> R<Vec<SheetRow>> {
        let mut rows = Vec::new();
        for f in self.opened_files() {
            let p = Path::new(&f);
            if !p.is_file() {
                continue;
            }
            if let Ok(doc) = self.load_file(&f) {
                rows.push(self.row(p, doc.info, &doc.text));
            }
        }
        Ok(rows)
    }

    /// 외부 파일 → 라이브러리 문서함으로 복사해 가져오기
    pub fn import_to_inbox(&self, file: &str) -> R<SheetRow> {
        self.import_file(Path::new(file))
    }
}

fn hidden(p: &Path) -> bool {
    p.file_name()
        .and_then(|n| n.to_str())
        .is_some_and(|n| n.starts_with('.'))
}

/// TextBundle(.textbundle 폴더)이면 그 안의 글 파일 — 한 파일처럼 다룬다 (그림은 assets/)
pub(crate) fn bundle_text(p: &Path) -> Option<PathBuf> {
    let is_bundle = p.is_dir()
        && p.extension()
            .and_then(|x| x.to_str())
            .is_some_and(|x| x.eq_ignore_ascii_case("textbundle"));
    if !is_bundle {
        return None;
    }
    ["text.md", "text.markdown", "text.txt"]
        .iter()
        .map(|n| p.join(n))
        .find(|f| f.is_file())
}

fn collect(dir: &Path, deep: bool, out: &mut Vec<PathBuf>) {
    let Ok(rd) = std::fs::read_dir(dir) else {
        return;
    };
    for en in rd.flatten() {
        let p = en.path();
        if hidden(&p) {
            continue;
        }
        if let Some(t) = bundle_text(&p) {
            out.push(t);
        } else if p.is_dir() {
            if deep {
                collect(&p, deep, out);
            }
        } else if is_text_file(&p) {
            out.push(p);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn textbundle_is_one_file() {
        let t = tempfile::tempdir().unwrap();
        let b = t.path().join("글.textbundle");
        std::fs::create_dir_all(b.join("assets")).unwrap();
        std::fs::write(b.join("text.md"), "# 묶음 글").unwrap();
        std::fs::write(t.path().join("보통.md"), "# 보통").unwrap();
        let mut out = Vec::new();
        collect(t.path(), false, &mut out);
        out.sort();
        assert_eq!(out.len(), 2);
        assert!(out.iter().any(|p| p.ends_with("글.textbundle/text.md")));
    }

    #[test]
    fn nfd_text_shown_composed() {
        let t = tempfile::tempdir().unwrap();
        let st = AppState::open(t.path().join("lib"), t.path().join("data")).unwrap();
        let f = t.path().join("a.md");
        std::fs::write(&f, "\u{1100}\u{1161}\u{11ab}").unwrap(); // ㄱ+ㅏ+ㄴ (풀어 쓴 ‘간’)
        assert_eq!(st.load_file(&s(&f)).unwrap().text, "간");
    }

    #[test]
    fn trash_and_restore_file() {
        let t = tempfile::tempdir().unwrap();
        let st = AppState::open(t.path().join("lib"), t.path().join("data")).unwrap();
        let dir = t.path().join("글");
        std::fs::create_dir_all(&dir).unwrap();
        let f = dir.join("가.md");
        std::fs::write(&f, "# 가\n본문").unwrap();
        st.add_external(&s(&dir)).unwrap();
        let fp = s(&f);
        let trashed = st.trash_file(&fp).unwrap();
        assert!(!f.exists());
        let trash = s(&st.lib.root().join("trash"));
        let rows = st.sheets(&trash, false).unwrap();
        assert_eq!(rows.len(), 1, "휴지통에 지운 파일이 보임");
        assert_eq!(rows[0].path, trashed);
        assert_eq!(st.restore(&trashed).unwrap(), fp);
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "# 가\n본문");
        assert!(st.sheets(&trash, false).unwrap().is_empty());
        // 같은 이름이 생겼으면 이름을 바꿔 되살림
        let t2 = st.trash_file(&fp).unwrap();
        std::fs::write(&f, "새 글").unwrap();
        let back = st.restore(&t2).unwrap();
        assert!(back.ends_with("가 (되살림).md"));
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "새 글");
    }

    #[test]
    fn tree_shows_only_folders_with_text() {
        let t = tempfile::tempdir().unwrap();
        let st = AppState::open(t.path().join("lib"), t.path().join("data")).unwrap();
        let root = t.path().join("다운로드");
        for d in [
            "글/깊은 곳",
            "fonts",
            "그림/assets",
            "앱.app/Contents",
            ".숨김",
        ] {
            std::fs::create_dir_all(root.join(d)).unwrap();
        }
        std::fs::write(root.join("글/깊은 곳/메모.md"), "가").unwrap();
        std::fs::write(root.join("fonts/a.ttf"), "x").unwrap();
        std::fs::write(root.join("앱.app/Contents/x.md"), "x").unwrap();
        std::fs::write(root.join(".숨김/y.md"), "y").unwrap();
        st.add_external(&s(&root)).unwrap();
        let tree = st.external_tree();
        assert_eq!(tree.len(), 1, "붙인 폴더는 늘 보임");
        let names: Vec<&str> = tree[0].children.iter().map(|c| c.name.as_str()).collect();
        assert_eq!(names, vec!["글"]);
        assert_eq!(tree[0].children[0].children[0].name, "깊은 곳");
    }

    #[test]
    fn external_folder_flow() {
        let t = tempfile::tempdir().unwrap();
        let st = AppState::open(t.path().join("lib"), t.path().join("data")).unwrap();
        let docs = t.path().join("내 문서");
        std::fs::create_dir_all(docs.join("소설")).unwrap();
        std::fs::write(docs.join("메모.md"), "\u{feff}# 메모\r\n첫 줄").unwrap();
        std::fs::write(docs.join("소설/1장.md"), "# 1장").unwrap();
        std::fs::write(docs.join("그림.png"), "x").unwrap();
        // 파일 열기 → 폴더는 붙지 않고 ‘파일 열기’ 목록에만
        let f = s(&docs.join("메모.md"));
        st.open_file(&f).unwrap();
        assert!(st.external_folders().is_empty());
        assert_eq!(st.opened_files(), vec![f.clone()]);
        assert_eq!(st.opened_rows().unwrap()[0].title, "메모");
        assert!(st.quick_open("메모").unwrap().iter().any(|x| x.path == f));
        st.close_file(&f).unwrap();
        assert!(st.opened_rows().unwrap().is_empty());
        // 폴더 붙이기
        st.add_external(&s(&docs)).unwrap();
        assert_eq!(st.external_folders(), vec![s(&docs)]);
        let tree = st.external_tree();
        assert_eq!(tree[0].children[0].name, "소설");
        assert_eq!(st.list_files(&s(&docs), false).unwrap().len(), 1);
        assert_eq!(st.list_files(&s(&docs), true).unwrap().len(), 2);
        // 그 자리에서 읽고 고치기 (BOM·CRLF 정리)
        assert_eq!(st.load(&f).unwrap().text, "# 메모\n첫 줄");
        let row = st.save(&f, "# 메모\n고친 줄").unwrap();
        assert_eq!(row.title, "메모");
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "# 메모\n고친 줄");
        assert!(st.journal.pending().unwrap().is_empty());
        // 빠르게 열기·검색에도 나옴
        assert!(st.search("고친").unwrap().iter().any(|x| x.path == f));
        assert!(st.quick_open("메모").unwrap().iter().any(|x| x.path == f));
        let sub = st.new_folder(&s(&docs), "수필").unwrap();
        assert!(Path::new(&sub).is_dir());
        // 새 글·지우기
        let n = st.new_file(&s(&docs), "새로").unwrap();
        assert!(n.path.ends_with("새 글.md"));
        st.trash_file(&n.path).unwrap();
        assert!(!Path::new(&n.path).exists());
        // 가져오기 (복사)
        let imported = st.import_to_inbox(&f).unwrap();
        assert_eq!(st.load(&imported.path).unwrap().text, "# 메모\n고친 줄");
        st.remove_external(&s(&docs)).unwrap();
        assert!(st.external_folders().is_empty());
    }

    #[test]
    fn external_journal_recovery() {
        let t = tempfile::tempdir().unwrap();
        let (lib, data) = (t.path().join("lib"), t.path().join("data"));
        let f = t.path().join("a.md");
        std::fs::write(&f, "처음").unwrap();
        {
            let st = AppState::open(lib.clone(), data.clone()).unwrap();
            st.save(&s(&f), "둘째").unwrap();
            // 다음 저장 도중 꺼짐: 저널만 남김
            let jid = journal_id(&s(&f));
            st.journal.record(&jid, "쓰던 글").unwrap();
        }
        let _st = AppState::open(lib, data).unwrap();
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "쓰던 글");
    }
}
