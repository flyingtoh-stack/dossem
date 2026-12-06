//! 필터: 조건에 맞는 시트만 모아 보기 (Ulysses 필터와 같은 조건).
//! 필터는 놓인 그룹 안(하위 포함)에서만 찾는다 — 범위는 부르는 쪽이 시트 목록으로 넘긴다.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Filter {
    pub id: String,
    pub name: String,
    /// true = 모든 조건, false = 하나라도
    pub match_all: bool,
    pub rules: Vec<Rule>,
    /// 범위: 이 그룹·프로젝트 안의 시트만 (비면 라이브러리 전체)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scope: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "t", rename_all = "camelCase")]
pub enum Rule {
    /// 본문에 글 포함 (대소문자 무시) / 포함하지 않음
    Text {
        query: String,
        negate: bool,
    },
    /// 키워드 있음 / 없음
    Keyword {
        keyword: String,
        negate: bool,
    },
    /// 만든 날·고친 날: 최근 N일 안
    CreatedWithin {
        days: u32,
    },
    ModifiedWithin {
        days: u32,
    },
    /// 만든 날·고친 날: 기간 (YYYY-MM-DD, 양 끝 포함)
    CreatedBetween {
        from: String,
        to: String,
    },
    ModifiedBetween {
        from: String,
        to: String,
    },
    Material {
        is: bool,
    },
    Favorite {
        is: bool,
    },
    /// 코멘트(`++`·`%%`)나 주석(`{…}{>>…<<}`)이 있는 시트
    HasComments {
        is: bool,
    },
    /// 붙인 노트가 있는 시트
    HasNotes {
        is: bool,
    },
    /// 첨부 그림이 있는 시트
    HasImages {
        is: bool,
    },
}

/// 필터 검사에 필요한 시트 정보 (날짜는 YYYY-MM-DD 앞부분만 쓴다)
pub struct SheetFacts<'a> {
    pub text: &'a str,
    pub keywords: &'a [String],
    pub created: &'a str,
    pub modified: &'a str,
    pub material: bool,
    pub favorite: bool,
    pub notes: usize,
    pub images: usize,
}

impl Filter {
    /// `today`: 오늘 날짜 YYYY-MM-DD
    pub fn matches(&self, s: &SheetFacts, today: &str) -> bool {
        if self.rules.is_empty() {
            return true;
        }
        let mut it = self.rules.iter().map(|r| r.matches(s, today));
        if self.match_all {
            it.all(|x| x)
        } else {
            it.any(|x| x)
        }
    }
}

impl Rule {
    pub fn matches(&self, s: &SheetFacts, today: &str) -> bool {
        match self {
            Rule::Text { query, negate } => contains_ci(s.text, query) != *negate,
            Rule::Keyword { keyword, negate } => {
                s.keywords.iter().any(|k| k.eq_ignore_ascii_case(keyword)) != *negate
            }
            Rule::CreatedWithin { days } => within(day(s.created), today, *days),
            Rule::ModifiedWithin { days } => within(day(s.modified), today, *days),
            Rule::CreatedBetween { from, to } => {
                (from.as_str()..=to.as_str()).contains(&day(s.created))
            }
            Rule::ModifiedBetween { from, to } => {
                (from.as_str()..=to.as_str()).contains(&day(s.modified))
            }
            Rule::Material { is } => s.material == *is,
            Rule::Favorite { is } => s.favorite == *is,
            Rule::HasComments { is } => has_comments(s.text) == *is,
            Rule::HasNotes { is } => (s.notes > 0) == *is,
            Rule::HasImages { is } => (s.images > 0) == *is,
        }
    }
}

fn day(ts: &str) -> &str {
    ts.get(..10).unwrap_or(ts)
}

fn contains_ci(text: &str, q: &str) -> bool {
    q.is_empty() || text.to_lowercase().contains(&q.to_lowercase())
}

fn has_comments(text: &str) -> bool {
    text.lines().any(|l| l.trim_start().starts_with("%%"))
        || text.contains("++") && text.matches("++").count() >= 2
        || text.contains("{>>")
}

/// `date`가 `today` 포함 최근 `days`일 안인가
fn within(date: &str, today: &str, days: u32) -> bool {
    match (days_from_civil(date), days_from_civil(today)) {
        (Some(d), Some(t)) => d <= t && t - d < i64::from(days.max(1)),
        _ => false,
    }
}

/// YYYY-MM-DD → 1970-01-01부터 날 수 (그레고리력)
pub fn days_from_civil(date: &str) -> Option<i64> {
    let mut p = date.get(..10)?.split('-');
    let y: i64 = p.next()?.parse().ok()?;
    let m: i64 = p.next()?.parse().ok()?;
    let d: i64 = p.next()?.parse().ok()?;
    if !(1..=12).contains(&m) || !(1..=31).contains(&d) {
        return None;
    }
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    Some(era * 146_097 + doe - 719_468)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn facts<'a>(text: &'a str, kw: &'a [String]) -> SheetFacts<'a> {
        SheetFacts {
            text,
            keywords: kw,
            created: "2026-11-30T10:00:00+09:00",
            modified: "2026-12-05T08:00:00+09:00",
            material: false,
            favorite: true,
            notes: 0,
            images: 1,
        }
    }

    #[test]
    fn rules() {
        let kw = vec!["1장".to_string()];
        let s = facts("바다가 보였다 ++다시++", &kw);
        let t = "2026-12-05";
        assert!(Rule::Text {
            query: "바다".into(),
            negate: false
        }
        .matches(&s, t));
        assert!(Rule::Text {
            query: "산".into(),
            negate: true
        }
        .matches(&s, t));
        assert!(Rule::Keyword {
            keyword: "1장".into(),
            negate: false
        }
        .matches(&s, t));
        assert!(Rule::ModifiedWithin { days: 1 }.matches(&s, t));
        assert!(!Rule::CreatedWithin { days: 5 }.matches(&s, t)); // 11-30 ~ 12-05 는 6일째
        assert!(Rule::CreatedWithin { days: 6 }.matches(&s, t));
        assert!(Rule::CreatedBetween {
            from: "2026-11-01".into(),
            to: "2026-11-30".into()
        }
        .matches(&s, t));
        assert!(Rule::HasComments { is: true }.matches(&s, t));
        assert!(
            Rule::HasImages { is: true }.matches(&s, t)
                && Rule::HasNotes { is: false }.matches(&s, t)
        );
    }

    #[test]
    fn all_or_any() {
        let kw = vec![];
        let s = facts("글", &kw);
        let mut f = Filter {
            id: "f".into(),
            name: "즐겨찾기 중 추가자료".into(),
            match_all: true,
            rules: vec![Rule::Favorite { is: true }, Rule::Material { is: true }],
            scope: None,
        };
        assert!(!f.matches(&s, "2026-12-05"));
        f.match_all = false;
        assert!(f.matches(&s, "2026-12-05"));
    }

    #[test]
    fn civil_days() {
        assert_eq!(days_from_civil("1970-01-01"), Some(0));
        assert_eq!(
            days_from_civil("2000-03-01").unwrap() - days_from_civil("2000-02-28").unwrap(),
            2
        );
        assert_eq!(days_from_civil("2026-13-01"), None);
    }
}
