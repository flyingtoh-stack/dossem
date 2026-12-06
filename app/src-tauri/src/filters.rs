//! 필터 (LB-05·06): 조건에 맞는 시트 모아 보기. 저장 위치 `라이브러리/filters/<id>.json`.
//! 기본 필터 ‘최근 7일’·‘즐겨찾기’는 파일 없이 늘 있다.

use crate::ops::{e, today, AppState, SheetRow, R};
use geulbang_core::filter::{Filter, Rule, SheetFacts};
use std::path::{Path, PathBuf};

pub const RECENT: &str = "builtin:recent";
pub const FAVORITES: &str = "builtin:favorites";
pub const ALL: &str = "builtin:all";

impl AppState {
    fn filters_dir(&self) -> PathBuf {
        self.lib.root().join("filters")
    }

    /// 내가 만든 필터들 (이름순)
    pub fn filters(&self) -> Vec<Filter> {
        let mut out: Vec<Filter> = std::fs::read_dir(self.filters_dir())
            .map(|rd| {
                rd.flatten()
                    .filter_map(|en| serde_json::from_slice(&std::fs::read(en.path()).ok()?).ok())
                    .collect()
            })
            .unwrap_or_default();
        out.sort_by(|a, b| a.name.cmp(&b.name));
        out
    }

    pub fn save_filter(&self, mut f: Filter) -> R<Filter> {
        if f.id.is_empty() {
            f.id = geulbang_core::new_id();
        }
        if f.name.trim().is_empty() {
            return Err("필터 이름을 넣어 주세요".into());
        }
        let p = self.filters_dir().join(format!("{}.json", f.id));
        geulbang_store::write_atomic(&p, serde_json::to_string_pretty(&f).map_err(e)?.as_bytes())
            .map_err(e)?;
        Ok(f)
    }

    pub fn delete_filter(&self, id: &str) -> R<()> {
        let p = self.filters_dir().join(format!("{id}.json"));
        if p.exists() {
            std::fs::remove_file(p).map_err(e)?;
        }
        Ok(())
    }

    fn builtin(id: &str) -> Option<Filter> {
        let (name, rules) = match id {
            RECENT => ("최근 7일", vec![Rule::ModifiedWithin { days: 7 }]),
            FAVORITES => ("즐겨찾기", vec![Rule::Favorite { is: true }]),
            ALL => ("모든 시트", vec![]),
            _ => return None,
        };
        Some(Filter {
            id: id.into(),
            name: name.into(),
            match_all: true,
            rules,
            scope: None,
        })
    }

    /// 필터 결과 (휴지통 제외, 고친 날 최근 순)
    pub fn run_filter(&self, id: &str) -> R<Vec<SheetRow>> {
        let f = Self::builtin(id)
            .or_else(|| self.filters().into_iter().find(|f| f.id == id))
            .ok_or("필터를 찾을 수 없습니다")?;
        self.run_filter_def(&f)
    }

    pub fn run_filter_def(&self, f: &Filter) -> R<Vec<SheetRow>> {
        let trash = self.lib.root().join("trash");
        let day = today();
        let mut rows = Vec::new();
        let scope = f
            .scope
            .as_deref()
            .filter(|x| !x.trim().is_empty())
            .map(std::path::PathBuf::from);
        // 그룹 키워드: 시트가 놓인 그룹(과 그 위 그룹)의 키워드도 그 시트의 키워드로 본다
        let mut group_kw: std::collections::HashMap<std::path::PathBuf, Vec<String>> =
            Default::default();
        let root = self.lib.root().to_path_buf();
        for dir in self.lib.sheets_under(self.lib.root()).map_err(e)? {
            if dir.starts_with(&trash) || dir.parent().is_some_and(|g| g.ends_with("templates")) {
                continue;
            }
            if scope.as_ref().is_some_and(|sc| !dir.starts_with(sc)) {
                continue;
            }
            let Ok((info, text)) = self.lib.load_sheet(&dir) else {
                continue;
            };
            let mut kws = info.keywords.clone();
            for anc in dir.ancestors().skip(1) {
                if !anc.starts_with(&root) || anc == root {
                    break;
                }
                let k = group_kw.entry(anc.to_path_buf()).or_insert_with(|| {
                    std::fs::read(anc.join("group.json"))
                        .ok()
                        .and_then(|b| serde_json::from_slice::<geulbang_core::GroupInfo>(&b).ok())
                        .map(|g| g.keywords)
                        .unwrap_or_default()
                });
                kws.extend(k.iter().cloned());
            }
            let facts = SheetFacts {
                text: &text,
                keywords: &kws,
                created: &info.created,
                modified: &info.modified,
                material: info.material,
                favorite: info.favorite,
                notes: info.notes.len() + count(&dir.join("files")),
                images: count(&dir.join("media")),
            };
            if f.matches(&facts, &day) {
                rows.push(self.row(&dir, info, &text));
            }
        }
        rows.sort_by(|a, b| b.modified.cmp(&a.modified));
        Ok(rows)
    }
}

fn count(dir: &Path) -> usize {
    std::fs::read_dir(dir).map(|rd| rd.count()).unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filters_flow() {
        let t = tempfile::tempdir().unwrap();
        let st = AppState::open(t.path().join("lib"), t.path().join("data")).unwrap();
        let inbox = st.tree().unwrap().inbox;
        let a = st.new_sheet(&inbox, "# 바다\n파도").unwrap();
        let b = st.new_sheet(&inbox, "# 산\n바람").unwrap();
        st.save_info(&a.path, |i| i.favorite = true).unwrap();
        st.save_info(&b.path, |i| i.keywords = vec!["1장".into()])
            .unwrap();
        // 기본 필터
        assert_eq!(st.run_filter(RECENT).unwrap().len(), 2);
        assert_eq!(st.run_filter(FAVORITES).unwrap()[0].path, a.path);
        assert!(st.run_filter(ALL).unwrap().len() >= 2, "모든 시트");
        // 내가 만든 필터: 키워드 1장 또는 ‘바다’ 포함
        let f = st
            .save_filter(Filter {
                id: String::new(),
                name: "1장이나 바다".into(),
                match_all: false,
                rules: vec![
                    Rule::Keyword {
                        keyword: "1장".into(),
                        negate: false,
                    },
                    Rule::Text {
                        query: "바다".into(),
                        negate: false,
                    },
                ],
                scope: None,
            })
            .unwrap();
        assert_eq!(st.filters().len(), 1);
        assert_eq!(st.run_filter(&f.id).unwrap().len(), 2);
        st.trash(&a.path).unwrap();
        assert_eq!(st.run_filter(&f.id).unwrap().len(), 1);
        st.delete_filter(&f.id).unwrap();
        assert!(st.filters().is_empty());
    }
}
