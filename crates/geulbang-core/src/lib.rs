//! 글방 v2 데이터 모델. 파일(info.json · group.json)에 그대로 저장되는 모양이다.

pub mod filter;
pub mod goals;
pub mod keywords;
pub mod order;
pub mod quick_open;

use serde::{Deserialize, Serialize};

/// 시트 메타데이터 (`<시트>.gbsheet/info.json`). 본문은 같은 폴더의 `text.md`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SheetInfo {
    pub id: String,
    /// RFC 3339 (예: 2026-12-05T09:12:00+09:00)
    pub created: String,
    pub modified: String,
    /// 순서 키(분수 색인) — 순서를 바꿔도 이 시트 파일만 바뀐다
    pub order: String,
    #[serde(default)]
    pub keywords: Vec<String>,
    /// 추가자료: 통계·내보내기에서 빠짐
    #[serde(default)]
    pub material: bool,
    #[serde(default)]
    pub favorite: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub goal: Option<Goal>,
    /// 시트에 붙인 노트 (본문 밖 메모)
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub notes: Vec<Note>,
    /// 책갈피: 본문 줄 글(앞부분)로 자리를 기억
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub bookmarks: Vec<Bookmark>,
    /// 발행 기록 (계정마다 마지막 것 하나) — 대시보드 발행 정보·다시 올리기
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub published: Vec<PublishRecord>,
}

/// 어디에 언제 발행했는지
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PublishRecord {
    pub account: String,
    /// 계정 이름 (보여 주기용)
    pub site: String,
    #[serde(default)]
    pub url: Option<String>,
    /// 서비스의 글 번호 (WordPress — 다시 올리기에 씀)
    #[serde(default)]
    pub post_id: Option<u64>,
    /// RFC 3339
    pub date: String,
    #[serde(default)]
    pub draft: bool,
    /// 예약 게시 시각 (있으면)
    #[serde(default)]
    pub scheduled: Option<String>,
}

/// 시트 노트
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Note {
    pub id: String,
    pub text: String,
    pub created: String,
}

/// 책갈피
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Bookmark {
    pub id: String,
    pub label: String,
    /// 그 줄의 글 (찾아갈 때 씀)
    pub anchor: String,
}

/// 그룹 정보 (`group.json`)
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GroupInfo {
    pub id: String,
    pub name: String,
    pub order: String,
    #[serde(default)]
    pub icon: Option<String>,
    #[serde(default)]
    pub color: Option<String>,
    #[serde(default)]
    pub sort: SortMode,
    #[serde(default)]
    pub keywords: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub goal: Option<Goal>,
}

/// 프로젝트 정보 (`projects/<id>/project.json`) — 독립 라이브러리: 본문(main) + 추가 항목(extras)
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectInfo {
    pub id: String,
    pub name: String,
    pub order: String,
    #[serde(default)]
    pub icon: Option<String>,
    #[serde(default)]
    pub color: Option<String>,
    /// 보관함으로 옮긴 날 (보관 중이면 Some)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub archived: Option<String>,
    /// 기억해 둔 내보내기 스타일
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub export_style: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub goal: Option<Goal>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SortMode {
    #[default]
    Manual,
    Created {
        desc: bool,
    },
    Modified {
        desc: bool,
    },
    Title {
        desc: bool,
    },
}

/// 목표 (시트·그룹·프로젝트)
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Goal {
    #[serde(rename = "type")]
    pub kind: GoalKind,
    pub metric: GoalMetric,
    pub target: u32,
    /// YYYY-MM-DD
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub deadline: Option<String>,
    /// 쓰는 요일 (1=월 … 7=일). 비면 매일
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub days: Vec<u8>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum GoalKind {
    AtLeast,
    About,
    AtMost,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum GoalMetric {
    Chars,
    CharsNoSpace,
    Words,
    Sentences,
    Paragraphs,
    ManuscriptPages,
    ReadingMinutes,
}

/// 새 id (UUID v4, 소문자)
pub fn new_id() -> String {
    uuid::Uuid::new_v4().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sheet_info_round_trip_and_defaults() {
        let json = r#"{"id":"a","created":"2026-12-05T09:00:00+09:00","modified":"2026-12-05T09:00:00+09:00","order":"a0"}"#;
        let s: SheetInfo = serde_json::from_str(json).unwrap();
        assert!(!s.material && s.keywords.is_empty() && s.goal.is_none());
        let goal = Goal {
            kind: GoalKind::AtLeast,
            metric: GoalMetric::Chars,
            target: 3000,
            deadline: Some("2027-01-31".into()),
            days: vec![1, 2, 3, 4, 5],
        };
        let s2 = SheetInfo {
            goal: Some(goal),
            ..s
        };
        let back: SheetInfo = serde_json::from_str(&serde_json::to_string(&s2).unwrap()).unwrap();
        assert_eq!(back, s2);
        assert!(serde_json::to_string(&s2)
            .unwrap()
            .contains(r#""type":"atLeast""#));
    }
}
