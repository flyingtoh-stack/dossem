//! 라이브러리 저장 — 원고를 잃지 않는 것이 첫째.
//!
//! - 시트 하나 = 폴더 하나 (`<id>.gbsheet/text.md` + `info.json`)
//! - 모든 쓰기는 **원자적**: 같은 폴더 임시 파일에 쓰고 fsync → 이름 바꿔치기 → 폴더 fsync
//! - 지우기는 휴지통(`trash/`)으로 옮기기만. 영구 삭제는 따로
//! - 비상 저널: 저장 전에 고친 글을 먼저 저널에 남겨, 강제 종료 뒤 되살린다

pub mod groups;
pub mod journal;

use geulbang_core::SheetInfo;
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};

pub const SHEET_EXT: &str = "gbsheet";

#[derive(Debug, thiserror::Error)]
pub enum StoreError {
    #[error("파일 작업 실패: {0}")]
    Io(#[from] std::io::Error),
    #[error("정보 파일을 읽지 못함: {0}")]
    Json(#[from] serde_json::Error),
    #[error("시트를 찾을 수 없음: {0}")]
    NotFound(String),
}

pub type Result<T> = std::result::Result<T, StoreError>;

/// 임시 파일 → fsync → 바꿔치기 → 폴더 fsync. 중간에 꺼져도 예전 파일이나 새 파일 둘 중 하나는 온전히 남는다.
pub fn write_atomic(path: &Path, data: &[u8]) -> Result<()> {
    let dir = path.parent().unwrap_or(Path::new("."));
    fs::create_dir_all(dir)?;
    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("file");
    let tmp = dir.join(format!(".{name}.{}.tmp", std::process::id()));
    {
        let mut f = File::create(&tmp)?;
        f.write_all(data)?;
        f.sync_all()?;
    }
    fs::rename(&tmp, path)?;
    sync_dir(dir);
    Ok(())
}

fn sync_dir(dir: &Path) {
    // 폴더 항목(이름 바꿈)까지 디스크에 — 지원하지 않는 곳에서는 조용히 넘어감
    if let Ok(d) = File::open(dir) {
        let _ = d.sync_all();
    }
}

/// 라이브러리 폴더 하나
pub struct Library {
    root: PathBuf,
}

impl Library {
    pub fn open(root: impl Into<PathBuf>) -> Result<Self> {
        let root = root.into();
        fs::create_dir_all(root.join("notes/inbox"))?;
        fs::create_dir_all(root.join("trash"))?;
        Ok(Self { root })
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn inbox(&self) -> PathBuf {
        self.root.join("notes/inbox")
    }

    fn sheet_dir(group_dir: &Path, id: &str) -> PathBuf {
        group_dir.join(format!("{id}.{SHEET_EXT}"))
    }

    /// 시트 저장 (본문 → 정보 순서). 본문이 먼저 온전히 써져야 정보가 바뀐다.
    pub fn save_sheet(&self, group_dir: &Path, info: &SheetInfo, text: &str) -> Result<PathBuf> {
        let dir = Self::sheet_dir(group_dir, &info.id);
        fs::create_dir_all(&dir)?;
        write_atomic(&dir.join("text.md"), text.as_bytes())?;
        write_atomic(
            &dir.join("info.json"),
            serde_json::to_string_pretty(info)?.as_bytes(),
        )?;
        Ok(dir)
    }

    pub fn load_sheet(&self, sheet_dir: &Path) -> Result<(SheetInfo, String)> {
        if !sheet_dir.is_dir() {
            return Err(StoreError::NotFound(sheet_dir.display().to_string()));
        }
        let info: SheetInfo = serde_json::from_slice(&fs::read(sheet_dir.join("info.json"))?)?;
        let text = fs::read_to_string(sheet_dir.join("text.md"))?;
        Ok((info, text))
    }

    /// 그룹 폴더 안 시트들 (순서 키 순)
    pub fn list_sheets(&self, group_dir: &Path) -> Result<Vec<(PathBuf, SheetInfo)>> {
        let mut out = Vec::new();
        for e in fs::read_dir(group_dir)? {
            let p = e?.path();
            if p.extension().and_then(|x| x.to_str()) == Some(SHEET_EXT) && p.is_dir() {
                let info: SheetInfo = serde_json::from_slice(&fs::read(p.join("info.json"))?)?;
                out.push((p, info));
            }
        }
        out.sort_by(|a, b| a.1.order.cmp(&b.1.order));
        Ok(out)
    }

    /// 휴지통으로 옮기기 (지우지 않음). 되살릴 때 쓰려고 원래 위치를 남긴다.
    pub fn trash_sheet(&self, sheet_dir: &Path) -> Result<PathBuf> {
        let name = sheet_dir
            .file_name()
            .ok_or_else(|| StoreError::NotFound(sheet_dir.display().to_string()))?;
        let to = self.root.join("trash").join(name);
        let from_rel = sheet_dir.strip_prefix(&self.root).unwrap_or(sheet_dir);
        write_atomic(
            &sheet_dir.join(".origin"),
            from_rel.to_string_lossy().as_bytes(),
        )?;
        fs::rename(sheet_dir, &to)?;
        sync_dir(&self.root.join("trash"));
        Ok(to)
    }

    /// 휴지통에서 원래 자리로 (원래 그룹이 없으면 문서함으로)
    pub fn restore_sheet(&self, trashed: &Path) -> Result<PathBuf> {
        let origin = fs::read_to_string(trashed.join(".origin"))
            .ok()
            .map(|o| self.root.join(o));
        let to = match origin {
            Some(o) if o.parent().is_some_and(Path::is_dir) && !o.exists() => o,
            _ => self.inbox().join(trashed.file_name().unwrap()),
        };
        fs::rename(trashed, &to)?;
        let _ = fs::remove_file(to.join(".origin"));
        Ok(to)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use geulbang_core::order::between;

    fn info(id: &str, order: &str) -> SheetInfo {
        SheetInfo {
            id: id.into(),
            created: "2026-12-05T09:00:00+09:00".into(),
            modified: "2026-12-05T09:00:00+09:00".into(),
            order: order.into(),
            keywords: vec![],
            material: false,
            favorite: false,
            goal: None,
            notes: vec![],
            bookmarks: vec![],
            published: vec![],
        }
    }

    #[test]
    fn save_load_list_in_order() {
        let tmp = tempfile::tempdir().unwrap();
        let lib = Library::open(tmp.path()).unwrap();
        let first = between(None, None);
        let second = between(Some(&first), None);
        let middle = between(Some(&first), Some(&second));
        lib.save_sheet(&lib.inbox(), &info("b", &second), "# 둘")
            .unwrap();
        lib.save_sheet(&lib.inbox(), &info("a", &first), "# 하나")
            .unwrap();
        lib.save_sheet(&lib.inbox(), &info("m", &middle), "# 가운데")
            .unwrap();
        let ids: Vec<_> = lib
            .list_sheets(&lib.inbox())
            .unwrap()
            .into_iter()
            .map(|(_, i)| i.id)
            .collect();
        assert_eq!(ids, ["a", "m", "b"]);
        let (i, t) = lib.load_sheet(&lib.inbox().join("m.gbsheet")).unwrap();
        assert_eq!((i.id.as_str(), t.as_str()), ("m", "# 가운데"));
    }

    #[test]
    fn atomic_write_leaves_no_temp_files() {
        let tmp = tempfile::tempdir().unwrap();
        let p = tmp.path().join("text.md");
        write_atomic(&p, "처음".as_bytes()).unwrap();
        write_atomic(&p, "고침".as_bytes()).unwrap();
        assert_eq!(fs::read_to_string(&p).unwrap(), "고침");
        let names: Vec<_> = fs::read_dir(tmp.path())
            .unwrap()
            .map(|e| e.unwrap().file_name())
            .collect();
        assert_eq!(names.len(), 1, "임시 파일이 남으면 안 됨: {names:?}");
    }

    #[test]
    fn trash_and_restore() {
        let tmp = tempfile::tempdir().unwrap();
        let lib = Library::open(tmp.path()).unwrap();
        let group = lib.root().join("notes/소설");
        let dir = lib.save_sheet(&group, &info("x", "V"), "원고").unwrap();
        let t = lib.trash_sheet(&dir).unwrap();
        assert!(!dir.exists() && t.exists());
        let back = lib.restore_sheet(&t).unwrap();
        assert_eq!(back, dir);
        assert_eq!(lib.load_sheet(&back).unwrap().1, "원고");
        // 원래 그룹이 사라졌으면 문서함으로
        let t = lib.trash_sheet(&back).unwrap();
        fs::remove_dir_all(&group).unwrap();
        let back = lib.restore_sheet(&t).unwrap();
        assert!(back.starts_with(lib.inbox()));
    }
}
