//! 끌어서 옮기기 — 시트를 원하는 자리(다른 시트 앞)로, 다른 그룹으로. 그룹 순서 바꾸기·다른 그룹 안으로.
//! 순서는 분수 색인(order 키)이라 옮긴 것 하나만 고쳐 쓴다.

use crate::external::is_text_file;
use crate::ops::{e, s, AppState, R};
use geulbang_core::{order, GroupInfo};
use std::path::{Path, PathBuf};

impl AppState {
    /// 시트 하나를 `group` 안, `before` 시트 바로 앞(없으면 맨 뒤)으로. 새 경로를 돌려준다.
    pub fn place_sheet(&self, path: &str, group: &str, before: Option<&str>) -> R<String> {
        if is_text_file(Path::new(path)) {
            return self.place_file(path, group);
        }
        let src = PathBuf::from(path);
        let group_dir = PathBuf::from(group);
        if !group_dir.is_dir() {
            return Err("옮길 그룹을 찾을 수 없습니다".into());
        }
        if !group_dir.starts_with(self.lib.root())
            || group_dir.starts_with(self.lib.root().join("trash"))
        {
            return Err("라이브러리 시트는 라이브러리 안의 그룹으로만 옮길 수 있습니다".into());
        }
        let dir = if src.parent() == Some(group_dir.as_path()) {
            src.clone()
        } else {
            PathBuf::from(self.move_to(path, group)?)
        };
        // 그 그룹의 순서 (옮기는 것 빼고)
        let mut sibs: Vec<(PathBuf, String)> = self
            .lib
            .list_sheets(&group_dir)
            .map_err(e)?
            .into_iter()
            .filter(|(p, _)| *p != dir)
            .map(|(p, i)| (p, i.order))
            .collect();
        sibs.sort_by(|a, b| a.1.cmp(&b.1));
        let idx = before
            .and_then(|b| {
                let name = Path::new(b).file_name()?;
                sibs.iter().position(|(p, _)| p.file_name() == Some(name))
            })
            .unwrap_or(sibs.len());
        let prev = idx.checked_sub(1).map(|i| sibs[i].1.clone());
        let next = sibs.get(idx).map(|x| x.1.clone());
        let new_order = order::between(prev.as_deref(), next.as_deref());
        let (mut info, text) = self.lib.load_sheet(&dir).map_err(e)?;
        info.order = new_order;
        self.lib.save_sheet(&group_dir, &info, &text).map_err(e)?;
        Ok(s(&dir))
    }

    /// 마크다운 파일을 다른 폴더로 (같은 이름이 있으면 거절)
    fn place_file(&self, path: &str, folder: &str) -> R<String> {
        let src = Path::new(path);
        let to_dir = Path::new(folder);
        if !to_dir.is_dir() || is_text_file(to_dir) || to_dir.starts_with(self.lib.root()) {
            return Err("마크다운 파일은 마크다운 폴더로만 옮길 수 있습니다".into());
        }
        if src.parent() == Some(to_dir) {
            return Ok(path.into());
        }
        let to = to_dir.join(src.file_name().ok_or("잘못된 파일")?);
        if to.exists() {
            return Err(format!(
                "그 폴더에 같은 이름의 파일이 있습니다: {}",
                to.display()
            ));
        }
        if std::fs::rename(src, &to).is_err() {
            std::fs::copy(src, &to).map_err(e)?;
            std::fs::remove_file(src).map_err(e)?;
        }
        self.reindex()?;
        Ok(s(&to))
    }

    pub(crate) fn group_info(dir: &Path) -> R<GroupInfo> {
        serde_json::from_slice(&std::fs::read(dir.join("group.json")).map_err(e)?).map_err(e)
    }

    /// 그룹을 `parent` 안, `before` 그룹 바로 앞(없으면 맨 뒤)으로. 새 경로를 돌려준다.
    pub fn place_group(&self, path: &str, parent: &str, before: Option<&str>) -> R<String> {
        let src = PathBuf::from(path);
        let parent_dir = PathBuf::from(parent);
        if !src.join("group.json").is_file() {
            return Err("그룹이 아닙니다".into());
        }
        if parent_dir.starts_with(&src) {
            return Err("그룹을 자기 안으로 옮길 수 없습니다".into());
        }
        let is_container = parent_dir.join("group.json").is_file()
            || parent_dir == self.lib.root().join("notes")
            || parent_dir.file_name().is_some_and(|n| n == "main")
                && parent_dir
                    .parent()
                    .is_some_and(|p| p.join("project.json").is_file());
        if !is_container {
            return Err("그 자리에는 그룹을 둘 수 없습니다".into());
        }
        let dir = if src.parent() == Some(parent_dir.as_path()) {
            src.clone()
        } else {
            let to = parent_dir.join(src.file_name().ok_or("잘못된 경로")?);
            if to.exists() {
                return Err("같은 이름의 그룹이 이미 있습니다".into());
            }
            std::fs::rename(&src, &to).map_err(e)?;
            to
        };
        let mut sibs: Vec<(PathBuf, String)> = self
            .lib
            .group_tree(&parent_dir)
            .map_err(e)?
            .into_iter()
            .filter(|n| n.dir != dir)
            .map(|n| (n.dir, n.info.order))
            .collect();
        sibs.sort_by(|a, b| a.1.cmp(&b.1));
        let idx = before
            .and_then(|b| {
                let name = Path::new(b).file_name()?;
                sibs.iter().position(|(p, _)| p.file_name() == Some(name))
            })
            .unwrap_or(sibs.len());
        let prev = idx.checked_sub(1).map(|i| sibs[i].1.clone());
        let next = sibs.get(idx).map(|x| x.1.clone());
        let mut info = Self::group_info(&dir)?;
        info.order = order::between(prev.as_deref(), next.as_deref());
        self.lib.save_group_info(&dir, &info).map_err(e)?;
        self.reindex()?;
        Ok(s(&dir))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn state() -> (tempfile::TempDir, AppState) {
        let t = tempfile::tempdir().unwrap();
        let st = AppState::open(t.path().join("lib"), t.path().join("data")).unwrap();
        (t, st)
    }

    fn titles(st: &AppState, g: &str) -> Vec<String> {
        st.sheets(g, false)
            .unwrap()
            .into_iter()
            .map(|r| r.title)
            .collect()
    }

    #[test]
    fn reorder_and_move_sheets() {
        let (_t, st) = state();
        let inbox = s(&st.lib.inbox());
        let a = st.new_sheet(&inbox, "가").unwrap();
        let b = st.new_sheet(&inbox, "나").unwrap();
        let c = st.new_sheet(&inbox, "다").unwrap();
        // 새 시트는 맨 위: 다 나 가
        assert_eq!(titles(&st, &inbox), ["다", "나", "가"]);
        st.place_sheet(&a.path, &inbox, Some(&c.path)).unwrap();
        assert_eq!(titles(&st, &inbox), ["가", "다", "나"]);
        st.place_sheet(&a.path, &inbox, None).unwrap();
        assert_eq!(titles(&st, &inbox), ["다", "나", "가"]);
        // 다른 그룹으로
        let notes = s(&st.lib.root().join("notes"));
        let g = st.new_group(&notes, "수필").unwrap();
        let moved = st.place_sheet(&b.path, &g, None).unwrap();
        assert_eq!(titles(&st, &g), ["나"]);
        assert_eq!(titles(&st, &inbox), ["다", "가"]);
        assert!(Path::new(&moved).is_dir());
    }

    #[test]
    fn groups_reorder_and_nest() {
        let (_t, st) = state();
        let notes = s(&st.lib.root().join("notes"));
        let g1 = st.new_group(&notes, "하나").unwrap();
        let g2 = st.new_group(&notes, "둘").unwrap();
        let g3 = st.new_group(&notes, "셋").unwrap();
        let names = |st: &AppState| {
            st.tree()
                .unwrap()
                .groups
                .iter()
                .map(|g| g.name.clone())
                .collect::<Vec<_>>()
        };
        assert_eq!(names(&st), ["하나", "둘", "셋"]);
        st.place_group(&g3, &notes, Some(&g1)).unwrap();
        assert_eq!(names(&st), ["셋", "하나", "둘"]);
        // 하나 안으로 둘을
        let nested = st.place_group(&g2, &g1, None).unwrap();
        let tree = st.tree().unwrap();
        let one = tree.groups.iter().find(|g| g.name == "하나").unwrap();
        assert_eq!(one.children[0].name, "둘");
        // 자기 안으로는 안 됨
        assert!(st.place_group(&g1, &nested, None).is_err());
    }

    #[test]
    fn move_markdown_file_between_folders() {
        let (t, st) = state();
        let a = t.path().join("가");
        let b = t.path().join("나");
        std::fs::create_dir_all(&a).unwrap();
        std::fs::create_dir_all(&b).unwrap();
        std::fs::write(a.join("글.md"), "# 글").unwrap();
        st.add_external(&s(&a)).unwrap();
        st.add_external(&s(&b)).unwrap();
        let to = st.place_sheet(&s(&a.join("글.md")), &s(&b), None).unwrap();
        assert!(Path::new(&to).is_file() && !a.join("글.md").exists());
        let inbox = s(&st.lib.inbox());
        assert!(
            st.place_sheet(&to, &inbox, None).is_err(),
            "라이브러리 안으로는 파일째 못 옮김"
        );
        let a_sheet = st.new_sheet(&inbox, "시트").unwrap();
        assert!(
            st.place_sheet(&a_sheet.path, &s(&b), None).is_err(),
            "시트는 마크다운 폴더로 못 옮김"
        );
    }
}
