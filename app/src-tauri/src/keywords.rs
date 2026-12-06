//! 키워드 관리자 — 라이브러리 전체의 키워드 모아 보기·이름 바꾸기(합치기)·지우기

use crate::ops::{e, AppState, R};
use serde::Serialize;
use std::collections::BTreeMap;
use std::path::PathBuf;

#[derive(Debug, Serialize, PartialEq)]
pub struct KeywordUse {
    pub name: String,
    pub count: usize,
}

impl AppState {
    /// 휴지통을 뺀 모든 시트
    fn live_sheets(&self) -> R<Vec<PathBuf>> {
        let trash = self.lib.root().join("trash");
        Ok(self
            .lib
            .sheets_under(self.lib.root())
            .map_err(e)?
            .into_iter()
            .filter(|d| !d.starts_with(&trash))
            .collect())
    }

    pub fn all_keywords(&self) -> R<Vec<KeywordUse>> {
        let mut m: BTreeMap<String, usize> = BTreeMap::new();
        for dir in self.live_sheets()? {
            if let Ok((info, _)) = self.lib.load_sheet(&dir) {
                for k in info.keywords {
                    *m.entry(k).or_default() += 1;
                }
            }
        }
        let mut v: Vec<KeywordUse> = m
            .into_iter()
            .map(|(name, count)| KeywordUse { name, count })
            .collect();
        v.sort_by(|a, b| b.count.cmp(&a.count).then(a.name.cmp(&b.name)));
        Ok(v)
    }

    /// 모든 시트의 키워드를 고친다. `to`가 없으면 지우기, 이미 있으면 합치기. 바꾼 시트 수.
    fn edit_keyword(&self, from: &str, to: Option<&str>) -> R<usize> {
        let mut n = 0;
        for dir in self.live_sheets()? {
            let Ok((mut info, text)) = self.lib.load_sheet(&dir) else {
                continue;
            };
            if !info.keywords.iter().any(|k| k == from) {
                continue;
            }
            let mut kws: Vec<String> = Vec::new();
            for k in info.keywords.drain(..) {
                let k = if k == from {
                    match to {
                        Some(t) => t.to_string(),
                        None => continue,
                    }
                } else {
                    k
                };
                if !kws.contains(&k) {
                    kws.push(k);
                }
            }
            info.keywords = kws;
            let group = dir.parent().ok_or("잘못된 시트 경로")?;
            self.lib.save_sheet(group, &info, &text).map_err(e)?;
            n += 1;
        }
        Ok(n)
    }

    pub fn rename_keyword(&self, from: &str, to: &str) -> R<usize> {
        let to = to.trim();
        if to.is_empty() {
            return Err("새 이름을 넣어 주세요".into());
        }
        if to == from {
            return Ok(0);
        }
        self.edit_keyword(from, Some(to))
    }

    pub fn delete_keyword(&self, name: &str) -> R<usize> {
        self.edit_keyword(name, None)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ops::s;

    #[test]
    fn rename_merge_delete() {
        let t = tempfile::tempdir().unwrap();
        let st = AppState::open(t.path().join("lib"), t.path().join("data")).unwrap();
        let inbox = s(&st.lib.inbox());
        let a = st.new_sheet(&inbox, "가").unwrap();
        let b = st.new_sheet(&inbox, "나").unwrap();
        st.save_info(&a.path, |i| i.keywords = vec!["초안".into(), "시".into()])
            .unwrap();
        st.save_info(&b.path, |i| i.keywords = vec!["시".into()])
            .unwrap();
        let names = |st: &AppState| {
            st.all_keywords()
                .unwrap()
                .into_iter()
                .map(|k| (k.name, k.count))
                .collect::<Vec<_>>()
        };
        assert_eq!(names(&st), [("시".into(), 2), ("초안".into(), 1)]);
        // 합치기: 초안 → 시 (가에는 ‘시’ 하나만 남음)
        assert_eq!(st.rename_keyword("초안", "시").unwrap(), 1);
        assert_eq!(names(&st), [("시".into(), 2)]);
        assert_eq!(st.rename_keyword("시", "운문").unwrap(), 2);
        assert_eq!(st.delete_keyword("운문").unwrap(), 2);
        assert!(names(&st).is_empty());
        assert!(st.rename_keyword("x", " ").is_err());
    }
}
