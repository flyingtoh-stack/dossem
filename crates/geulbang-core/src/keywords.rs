//! 키워드 관리 (KW-01~04): 다듬기, 이름 바꾸기·합치기, 지우기, 개수 세기, 자동 완성.
//! 여기 함수들은 시트 하나의 키워드 목록을 바꾼다 — 라이브러리 전체 적용은 저장소가 시트마다 부른다.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// 키워드 이름·색 (`keywords.json`, 프로젝트 전용은 `projects/<id>/keywords.json`)
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct KeywordInfo {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
}

/// 앞뒤 빈칸·여러 칸 빈칸 정리, 맨 앞 `#` 제거
pub fn normalize(k: &str) -> String {
    k.trim()
        .trim_start_matches('#')
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn same(a: &str, b: &str) -> bool {
    normalize(a).to_lowercase() == normalize(b).to_lowercase()
}

/// 키워드 붙이기 (이미 있으면 그대로). 바뀌었으면 true
pub fn add(list: &mut Vec<String>, k: &str) -> bool {
    let k = normalize(k);
    if k.is_empty() || list.iter().any(|x| same(x, &k)) {
        return false;
    }
    list.push(k);
    true
}

/// 이름 바꾸기. 새 이름이 이미 있으면 합치기(중복 없이). 바뀌었으면 true
pub fn rename(list: &mut Vec<String>, from: &str, to: &str) -> bool {
    let to = normalize(to);
    let Some(i) = list.iter().position(|x| same(x, from)) else {
        return false;
    };
    if to.is_empty() {
        return false;
    }
    if list.iter().enumerate().any(|(j, x)| j != i && same(x, &to)) {
        list.remove(i);
    } else {
        list[i] = to;
    }
    true
}

/// 지우기. 바뀌었으면 true
pub fn remove(list: &mut Vec<String>, k: &str) -> bool {
    let before = list.len();
    list.retain(|x| !same(x, k));
    list.len() != before
}

/// 키워드별 시트 수 (가나다순)
pub fn counts<'a>(lists: impl IntoIterator<Item = &'a Vec<String>>) -> BTreeMap<String, usize> {
    let mut m = BTreeMap::new();
    for l in lists {
        for k in l {
            *m.entry(normalize(k)).or_insert(0) += 1;
        }
    }
    m
}

/// 자동 완성: 앞부분이 맞는 것 먼저, 그다음 중간에 들어간 것 (최대 n개)
pub fn suggest<'a>(known: impl IntoIterator<Item = &'a str>, typed: &str, n: usize) -> Vec<String> {
    let t = normalize(typed).to_lowercase();
    let mut pre = Vec::new();
    let mut mid = Vec::new();
    for k in known {
        let l = k.to_lowercase();
        if t.is_empty() || l.starts_with(&t) {
            pre.push(k.to_string());
        } else if l.contains(&t) {
            mid.push(k.to_string());
        }
    }
    pre.sort();
    mid.sort();
    pre.into_iter().chain(mid).take(n).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn add_rename_merge_remove() {
        let mut l = vec![];
        assert!(add(&mut l, "  #1장 "));
        assert!(!add(&mut l, "1장"));
        assert!(add(&mut l, "바다"));
        assert!(rename(&mut l, "1장", "첫 장"));
        assert_eq!(l, ["첫 장", "바다"]);
        // 이미 있는 이름으로 바꾸면 합쳐진다
        assert!(rename(&mut l, "첫 장", "바다"));
        assert_eq!(l, ["바다"]);
        assert!(remove(&mut l, "바다") && l.is_empty());
        assert!(!rename(&mut l, "없음", "x"));
    }

    #[test]
    fn counts_and_suggest() {
        let a = vec!["바다".to_string(), "1장".to_string()];
        let b = vec!["바다".to_string()];
        let c = counts([&a, &b]);
        assert_eq!(c["바다"], 2);
        assert_eq!(c["1장"], 1);
        let known = ["바다", "바람", "푸른 바다", "산"];
        assert_eq!(suggest(known, "바", 10), ["바다", "바람", "푸른 바다"]);
        assert_eq!(suggest(known, "", 2).len(), 2);
    }
}
