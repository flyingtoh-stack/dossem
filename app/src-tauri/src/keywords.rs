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

// ---------- 그룹 목표·그룹 키워드 ----------
impl AppState {
    pub fn set_group_goal(&self, group: &str, goal: Option<geulbang_core::Goal>) -> R<()> {
        let dir = PathBuf::from(group);
        let mut info = Self::group_info(&dir)?;
        info.goal = goal;
        self.lib.save_group_info(&dir, &info).map_err(e)
    }

    pub fn set_group_keywords(&self, group: &str, keywords: Vec<String>) -> R<()> {
        let dir = PathBuf::from(group);
        let mut info = Self::group_info(&dir)?;
        let mut k: Vec<String> = Vec::new();
        for x in keywords
            .into_iter()
            .map(|x| x.trim().to_string())
            .filter(|x| !x.is_empty())
        {
            if !k.contains(&x) {
                k.push(x);
            }
        }
        info.keywords = k;
        self.lib.save_group_info(&dir, &info).map_err(e)
    }

    /// 그룹(하위 포함)의 목표·키워드 — 목표가 있으면 진행 상태도
    pub fn group_meta(&self, group: &str) -> R<GroupMeta> {
        let dir = PathBuf::from(group);
        let info = Self::group_info(&dir)?;
        let goal = match info.goal {
            Some(g) => {
                let mut texts = Vec::new();
                for d in self.lib.sheets_under(&dir).map_err(e)? {
                    if let Ok((i, t)) = self.lib.load_sheet(&d) {
                        if !i.material {
                            texts.push(t);
                        }
                    }
                }
                let st = geulbang_markup::stats(&texts.join("\n\n"));
                Some(self.make_goal_view(g, &st)?)
            }
            None => None,
        };
        Ok(GroupMeta {
            keywords: info.keywords,
            goal,
        })
    }
}

#[derive(Serialize)]
pub struct GroupMeta {
    pub keywords: Vec<String>,
    pub goal: Option<crate::ops::GoalView>,
}

#[cfg(test)]
mod group_tests {
    use super::*;
    use crate::ops::s;

    #[test]
    fn group_goal_and_keywords_in_filters() {
        let t = tempfile::tempdir().unwrap();
        let st = AppState::open(t.path().join("lib"), t.path().join("data")).unwrap();
        let notes = s(&st.lib.root().join("notes"));
        let g = st.new_group(&notes, "장편").unwrap();
        st.new_sheet(&g, "가나다라마").unwrap();
        st.new_sheet(&g, "바사아").unwrap();
        st.set_group_goal(
            &g,
            Some(geulbang_core::Goal {
                kind: geulbang_core::GoalKind::AtLeast,
                metric: geulbang_core::GoalMetric::Chars,
                target: 100,
                deadline: None,
                days: vec![],
            }),
        )
        .unwrap();
        let m = st.group_meta(&g).unwrap();
        assert!(m.goal.as_ref().unwrap().current >= 8);
        st.set_group_keywords(&g, vec!["소설".into(), " 소설 ".into(), "".into()])
            .unwrap();
        assert_eq!(st.group_meta(&g).unwrap().keywords, ["소설"]);
        // 키워드 필터: 그룹 키워드로 시트가 걸림 + 범위
        let inbox = s(&st.lib.inbox());
        st.new_sheet(&inbox, "다른 글").unwrap();
        let f = geulbang_core::filter::Filter {
            id: "x".into(),
            name: "x".into(),
            match_all: true,
            rules: vec![geulbang_core::filter::Rule::Keyword {
                keyword: "소설".into(),
                negate: false,
            }],
            scope: None,
        };
        assert_eq!(st.run_filter_def(&f).unwrap().len(), 2);
        let all = geulbang_core::filter::Filter {
            rules: vec![],
            scope: Some(g.clone()),
            ..f
        };
        assert_eq!(st.run_filter_def(&all).unwrap().len(), 2, "범위 안 시트만");
    }
}
