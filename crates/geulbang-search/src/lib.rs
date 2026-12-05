//! 라이브러리 검색 (UI-06).
//!
//! 한국어는 띄어쓰기·조사 때문에 단어 색인이 잘 안 맞아서, **2글자 조각(bigram)** 색인으로 후보를 찾고
//! 실제 본문에서 다시 확인한다(틀린 결과 없음). 영문·숫자는 단어 단위로 함께 색인.
//! 시트 1만 개 정도는 메모리 색인으로 충분히 빠르다. 형태소 분석(tantivy+lindera)은 필요해질 때 바꿔 끼운다.

use serde::Serialize;
use std::collections::{HashMap, HashSet};

#[derive(Default)]
pub struct Index {
    docs: HashMap<String, Doc>,
    grams: HashMap<String, HashSet<String>>,
}

struct Doc {
    title: String,
    text: String,
    lower: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Hit {
    pub id: String,
    pub title: String,
    /// 찾은 곳 둘레 글 (앞뒤 30자 안팎)
    pub snippet: String,
    /// 찾은 횟수
    pub count: usize,
    pub score: u32,
}

fn grams(s: &str) -> HashSet<String> {
    let mut out = HashSet::new();
    for word in s.split(|c: char| !c.is_alphanumeric()) {
        if word.is_empty() {
            continue;
        }
        let cs: Vec<char> = word.chars().collect();
        if cs.len() == 1 {
            out.insert(word.to_string());
        }
        for w in cs.windows(2) {
            out.insert(w.iter().collect());
        }
    }
    out
}

impl Index {
    pub fn new() -> Self {
        Self::default()
    }

    /// 시트 넣기·고치기 (같은 id면 바꿈)
    pub fn upsert(&mut self, id: &str, title: &str, text: &str) {
        self.remove(id);
        let lower = text.to_lowercase();
        for g in grams(&lower)
            .into_iter()
            .chain(grams(&title.to_lowercase()))
        {
            self.grams.entry(g).or_default().insert(id.to_string());
        }
        self.docs.insert(
            id.to_string(),
            Doc {
                title: title.to_string(),
                text: text.to_string(),
                lower,
            },
        );
    }

    pub fn remove(&mut self, id: &str) {
        if self.docs.remove(id).is_some() {
            self.grams.retain(|_, ids| {
                ids.remove(id);
                !ids.is_empty()
            });
        }
    }

    pub fn len(&self) -> usize {
        self.docs.len()
    }

    pub fn is_empty(&self) -> bool {
        self.docs.is_empty()
    }

    /// 찾기: 빈칸으로 나눈 낱말을 **모두** 포함한 시트 (대소문자 무시). `scope`가 있으면 그 시트들 안에서만.
    pub fn search(&self, query: &str, scope: Option<&HashSet<String>>) -> Vec<Hit> {
        let terms: Vec<String> = query.split_whitespace().map(str::to_lowercase).collect();
        if terms.is_empty() {
            return vec![];
        }
        // 후보: 낱말마다 조각 교집합
        let mut cand: Option<HashSet<String>> = None;
        for t in &terms {
            for g in grams(t) {
                let ids = self.grams.get(&g).cloned().unwrap_or_default();
                cand = Some(match cand {
                    None => ids,
                    Some(c) => c.intersection(&ids).cloned().collect(),
                });
            }
        }
        let cand = cand.unwrap_or_else(|| self.docs.keys().cloned().collect());
        let mut hits: Vec<Hit> = cand
            .into_iter()
            .filter(|id| scope.is_none_or(|s| s.contains(id)))
            .filter_map(|id| {
                let d = self.docs.get(&id)?;
                let title_l = d.title.to_lowercase();
                let mut count = 0;
                for t in &terms {
                    let n =
                        d.lower.matches(t.as_str()).count() + title_l.matches(t.as_str()).count();
                    if n == 0 {
                        return None; // 조각은 맞아도 실제로는 없음
                    }
                    count += n;
                }
                let in_title = terms.iter().all(|t| title_l.contains(t.as_str()));
                let score = count.min(50) as u32 + if in_title { 100 } else { 0 };
                Some(Hit {
                    snippet: snippet(&d.text, &d.lower, &terms[0]),
                    title: d.title.clone(),
                    id,
                    count,
                    score,
                })
            })
            .collect();
        hits.sort_by(|a, b| b.score.cmp(&a.score).then_with(|| a.title.cmp(&b.title)));
        hits
    }
}

fn snippet(text: &str, lower: &str, term: &str) -> String {
    let Some(pos) = lower.find(term) else {
        return text.chars().take(60).collect();
    };
    // lower와 text는 대부분 같은 길이 — 다르면 문자 수로 맞춘다
    let char_pos = lower[..pos].chars().count();
    let chars: Vec<char> = text.chars().collect();
    let from = char_pos.saturating_sub(30);
    let to = (char_pos + term.chars().count() + 30).min(chars.len());
    let mut s: String = chars[from..to]
        .iter()
        .collect::<String>()
        .replace('\n', " ");
    if from > 0 {
        s.insert(0, '…');
    }
    if to < chars.len() {
        s.push('…');
    }
    s
}

#[cfg(test)]
mod tests {
    use super::*;

    fn idx() -> Index {
        let mut i = Index::new();
        i.upsert("a", "바다", "# 바다\n파도가 친다. 바다는 넓다.");
        i.upsert("b", "산", "산에 올랐다. 바람이 분다.");
        i.upsert("c", "Sea Story", "The SEA is calm. 바다 이야기");
        i
    }

    #[test]
    fn korean_and_english() {
        let i = idx();
        let ids: Vec<_> = i.search("바다", None).into_iter().map(|h| h.id).collect();
        assert_eq!(ids.len(), 2);
        assert_eq!(ids[0], "a"); // 제목에도 있음
        assert_eq!(i.search("sea", None).len(), 1);
        assert_eq!(i.search("바람 분다", None)[0].id, "b");
        assert!(i.search("바다 바람", None).is_empty()); // 둘 다 가진 시트 없음
        assert_eq!(i.search("산", None)[0].id, "b"); // 한 글자
    }

    #[test]
    fn no_false_positive_and_scope_update_remove() {
        let mut i = idx();
        // ‘다는’ 조각은 a에 있지만 ‘바다는넓’ 은 없다
        assert!(i.search("바다는넓", None).is_empty());
        let scope: HashSet<String> = ["b".to_string()].into();
        assert!(i.search("바다", Some(&scope)).is_empty());
        i.upsert("b", "산", "이제 바다로 간다");
        assert_eq!(i.search("바다", Some(&scope)).len(), 1);
        i.remove("a");
        assert_eq!(i.len(), 2);
        let h = &i.search("넓다", None);
        assert!(h.is_empty());
    }

    #[test]
    fn snippet_has_context() {
        let i = idx();
        let h = &i.search("넓다", None)[0];
        assert!(h.snippet.contains("바다는 넓다"), "{}", h.snippet);
    }
}
