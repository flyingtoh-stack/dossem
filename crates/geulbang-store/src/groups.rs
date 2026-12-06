//! 그룹·프로젝트 폴더: `group.json`이 있는 폴더 = 그룹, `project.json`이 있는 폴더 = 프로젝트.
//! 프로젝트 안은 `main/`(본문)과 `extras/`(대기·추가자료)로 나뉜다.

use crate::{write_atomic, Library, Result, StoreError, SHEET_EXT};
use geulbang_core::{GroupInfo, ProjectInfo};
use std::fs;
use std::path::{Path, PathBuf};

/// 그룹 나무의 한 마디
#[derive(Debug, Clone, PartialEq)]
pub struct GroupNode {
    pub dir: PathBuf,
    pub info: GroupInfo,
    pub children: Vec<GroupNode>,
}

impl Library {
    /// `parent_dir` 안에 새 그룹
    pub fn create_group(&self, parent_dir: &Path, info: &GroupInfo) -> Result<PathBuf> {
        let dir = parent_dir.join(&info.id);
        fs::create_dir_all(&dir)?;
        write_atomic(
            &dir.join("group.json"),
            serde_json::to_string_pretty(info)?.as_bytes(),
        )?;
        Ok(dir)
    }

    pub fn save_group_info(&self, dir: &Path, info: &GroupInfo) -> Result<()> {
        write_atomic(
            &dir.join("group.json"),
            serde_json::to_string_pretty(info)?.as_bytes(),
        )
    }

    /// `dir` 아래 하위 그룹 나무 (순서 키 순)
    pub fn group_tree(&self, dir: &Path) -> Result<Vec<GroupNode>> {
        let mut out = Vec::new();
        for e in fs::read_dir(dir)? {
            let p = e?.path();
            let gj = p.join("group.json");
            if p.is_dir() && gj.is_file() {
                let info: GroupInfo = serde_json::from_slice(&fs::read(&gj)?)?;
                let children = self.group_tree(&p)?;
                out.push(GroupNode {
                    dir: p,
                    info,
                    children,
                });
            }
        }
        out.sort_by(|a, b| a.info.order.cmp(&b.info.order));
        Ok(out)
    }

    /// 새 프로젝트: `projects/<id>/` + main/ + extras/
    pub fn create_project(&self, info: &ProjectInfo) -> Result<PathBuf> {
        let dir = self.root().join("projects").join(&info.id);
        fs::create_dir_all(dir.join("main"))?;
        fs::create_dir_all(dir.join("extras"))?;
        write_atomic(
            &dir.join("project.json"),
            serde_json::to_string_pretty(info)?.as_bytes(),
        )?;
        Ok(dir)
    }

    /// 프로젝트 목록 (보관 포함, 순서 키 순)
    pub fn projects(&self) -> Result<Vec<(PathBuf, ProjectInfo)>> {
        let root = self.root().join("projects");
        let mut out = Vec::new();
        if !root.is_dir() {
            return Ok(out);
        }
        for e in fs::read_dir(root)? {
            let p = e?.path();
            let pj = p.join("project.json");
            if pj.is_file() {
                out.push((p, serde_json::from_slice(&fs::read(pj)?)?));
            }
        }
        out.sort_by(|a, b| a.1.order.cmp(&b.1.order));
        Ok(out)
    }

    /// 시트를 다른 그룹으로 옮기기 (폴더째 이름 바꾸기 — 본문·첨부가 함께 감)
    pub fn move_sheet(&self, sheet_dir: &Path, to_group: &Path) -> Result<PathBuf> {
        if sheet_dir.extension().and_then(|x| x.to_str()) != Some(SHEET_EXT) || !sheet_dir.is_dir()
        {
            return Err(StoreError::NotFound(sheet_dir.display().to_string()));
        }
        fs::create_dir_all(to_group)?;
        let to = to_group.join(sheet_dir.file_name().unwrap());
        if to.exists() {
            return Err(StoreError::Io(std::io::Error::new(
                std::io::ErrorKind::AlreadyExists,
                to.display().to_string(),
            )));
        }
        fs::rename(sheet_dir, &to)?;
        Ok(to)
    }

    /// 그룹 안(하위 그룹 포함) 모든 시트 폴더 — 필터 범위·통계·내보내기에 씀
    pub fn sheets_under(&self, dir: &Path) -> Result<Vec<PathBuf>> {
        let mut out = Vec::new();
        collect(dir, &mut out)?;
        out.sort();
        Ok(out)
    }
}

fn collect(dir: &Path, out: &mut Vec<PathBuf>) -> Result<()> {
    for e in fs::read_dir(dir)? {
        let p = e?.path();
        if !p.is_dir() {
            continue;
        }
        if p.extension().and_then(|x| x.to_str()) == Some(SHEET_EXT) {
            out.push(p);
        } else {
            collect(&p, out)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use geulbang_core::{order::between, SheetInfo, SortMode};

    fn group(id: &str, name: &str, order: &str) -> GroupInfo {
        GroupInfo {
            id: id.into(),
            name: name.into(),
            order: order.into(),
            icon: None,
            color: None,
            sort: SortMode::Manual,
            keywords: vec![],
            goal: None,
        }
    }

    fn sheet(id: &str) -> SheetInfo {
        SheetInfo {
            id: id.into(),
            created: "2026-12-05T09:00:00+09:00".into(),
            modified: "2026-12-05T09:00:00+09:00".into(),
            order: between(None, None),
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
    fn tree_move_and_scope() {
        let tmp = tempfile::tempdir().unwrap();
        let lib = Library::open(tmp.path()).unwrap();
        let notes = lib.root().join("notes");
        let a = lib.create_group(&notes, &group("ga", "소설", "V")).unwrap();
        let a1 = lib.create_group(&a, &group("ga1", "1부", "V")).unwrap();
        lib.create_group(&notes, &group("gb", "수필", "U")).unwrap();
        let tree = lib.group_tree(&notes).unwrap();
        let names: Vec<_> = tree.iter().map(|g| g.info.name.as_str()).collect();
        assert_eq!(names, ["수필", "소설"]); // 순서 키 U < V
        assert_eq!(tree[1].children[0].info.name, "1부");

        let s = lib.save_sheet(&lib.inbox(), &sheet("s1"), "글").unwrap();
        let moved = lib.move_sheet(&s, &a1).unwrap();
        assert!(!s.exists() && moved.join("text.md").is_file());
        assert_eq!(lib.sheets_under(&a).unwrap(), vec![moved]);
        assert!(lib.sheets_under(&lib.inbox()).unwrap().is_empty());
    }

    #[test]
    fn projects_layout() {
        let tmp = tempfile::tempdir().unwrap();
        let lib = Library::open(tmp.path()).unwrap();
        let p = ProjectInfo {
            id: "p1".into(),
            name: "장편".into(),
            order: "V".into(),
            icon: None,
            color: None,
            archived: None,
            export_style: None,
            goal: None,
        };
        let dir = lib.create_project(&p).unwrap();
        assert!(dir.join("main").is_dir() && dir.join("extras").is_dir());
        assert_eq!(lib.projects().unwrap()[0].1.name, "장편");
    }
}
