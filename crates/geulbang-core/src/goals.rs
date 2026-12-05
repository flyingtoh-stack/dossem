//! 목표 계산 (GO-01~06): 진행 상태, 마감까지 하루 분량(쓰는 요일만), 쓰기 기록.

use crate::filter::days_from_civil;
use crate::{Goal, GoalKind};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum GoalState {
    /// 아직 (최소·약: 모자람)
    Below,
    /// 이룸 (‘약’은 목표의 ±10% 안)
    Met,
    /// 넘침 (최대 목표를 넘음 / ‘약’에서 10% 넘게 많음)
    Over,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub state: GoalState,
    /// 0.0~ (1.0 = 목표만큼)
    pub ratio: f64,
}

pub fn progress(goal: &Goal, current: u32) -> Progress {
    let target = goal.target.max(1) as f64;
    let ratio = current as f64 / target;
    let state = match goal.kind {
        GoalKind::AtLeast => {
            if ratio >= 1.0 {
                GoalState::Met
            } else {
                GoalState::Below
            }
        }
        GoalKind::AtMost => {
            if ratio > 1.0 {
                GoalState::Over
            } else {
                GoalState::Met
            }
        }
        GoalKind::About => {
            if ratio < 0.9 {
                GoalState::Below
            } else if ratio <= 1.1 {
                GoalState::Met
            } else {
                GoalState::Over
            }
        }
    };
    Progress { state, ratio }
}

/// 요일 (1=월 … 7=일)
pub fn weekday(date: &str) -> Option<u8> {
    let d = days_from_civil(date)?;
    // 1970-01-01은 목요일(4)
    Some(((d + 3).rem_euclid(7) + 1) as u8)
}

/// 오늘(포함)부터 마감(포함)까지 쓰는 날 수
pub fn writing_days_left(today: &str, deadline: &str, days: &[u8]) -> u32 {
    let (Some(t), Some(d)) = (days_from_civil(today), days_from_civil(deadline)) else {
        return 0;
    };
    (t..=d)
        .filter(|&x| days.is_empty() || days.contains(&(((x + 3).rem_euclid(7) + 1) as u8)))
        .count() as u32
}

/// 오늘 써야 할 분량. `total_before_today`: 오늘 시작 때까지 쓴 양, `written_today`: 오늘 쓴 양.
/// 오늘이 쓰는 날이 아니거나 마감이 없으면 None. 이미 다 썼으면 Some(0).
pub fn daily_target(
    goal: &Goal,
    today: &str,
    total_before_today: u32,
    written_today: u32,
) -> Option<u32> {
    let deadline = goal.deadline.as_deref()?;
    if !goal.days.is_empty() && !goal.days.contains(&weekday(today)?) {
        return None;
    }
    let left_days = writing_days_left(today, deadline, &goal.days);
    if left_days == 0 {
        return None;
    }
    let remaining = goal.target.saturating_sub(total_before_today);
    let per_day = remaining.div_ceil(left_days);
    Some(per_day.saturating_sub(written_today))
}

/// 쓰기 기록: 날짜(YYYY-MM-DD) → 그날 늘어난 양. 기기마다 파일 하나(`history/<기기>.json`)라 충돌 없음.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct History {
    pub days: BTreeMap<String, i64>,
}

impl History {
    /// 그날 양을 더한다 (지운 만큼은 음수)
    pub fn record(&mut self, date: &str, delta: i64) {
        *self.days.entry(date.to_string()).or_insert(0) += delta;
    }

    /// 여러 기기 기록 합치기
    pub fn merge<'a>(all: impl IntoIterator<Item = &'a History>) -> History {
        let mut out = History::default();
        for h in all {
            for (d, n) in &h.days {
                out.record(d, *n);
            }
        }
        out
    }

    /// 기간 합 (양 끝 포함)
    pub fn sum(&self, from: &str, to: &str) -> i64 {
        self.days
            .range(from.to_string()..=to.to_string())
            .map(|(_, n)| n)
            .sum()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::GoalMetric;

    fn goal(kind: GoalKind, target: u32, deadline: Option<&str>, days: Vec<u8>) -> Goal {
        Goal {
            kind,
            metric: GoalMetric::Chars,
            target,
            deadline: deadline.map(Into::into),
            days,
        }
    }

    #[test]
    fn states() {
        assert_eq!(
            progress(&goal(GoalKind::AtLeast, 100, None, vec![]), 99).state,
            GoalState::Below
        );
        assert_eq!(
            progress(&goal(GoalKind::AtLeast, 100, None, vec![]), 150).state,
            GoalState::Met
        );
        assert_eq!(
            progress(&goal(GoalKind::AtMost, 100, None, vec![]), 101).state,
            GoalState::Over
        );
        assert_eq!(
            progress(&goal(GoalKind::About, 100, None, vec![]), 95).state,
            GoalState::Met
        );
        assert_eq!(
            progress(&goal(GoalKind::About, 100, None, vec![]), 120).state,
            GoalState::Over
        );
    }

    #[test]
    fn weekdays_and_daily_target() {
        assert_eq!(weekday("2026-12-05"), Some(6)); // 토요일
        assert_eq!(weekday("2026-12-07"), Some(1)); // 월요일
                                                    // 12-07(월)~12-11(금) 평일 5일, 1만 자 중 0자 → 하루 2000자
        let g = goal(
            GoalKind::AtLeast,
            10_000,
            Some("2026-12-11"),
            vec![1, 2, 3, 4, 5],
        );
        assert_eq!(writing_days_left("2026-12-07", "2026-12-11", &g.days), 5);
        assert_eq!(daily_target(&g, "2026-12-07", 0, 0), Some(2000));
        assert_eq!(daily_target(&g, "2026-12-07", 0, 500), Some(1500));
        assert_eq!(daily_target(&g, "2026-12-05", 0, 0), None); // 토요일은 쓰는 날 아님
        assert_eq!(daily_target(&g, "2026-12-11", 9_000, 2_000), Some(0));
        assert_eq!(
            daily_target(
                &goal(GoalKind::AtLeast, 10, None, vec![]),
                "2026-12-07",
                0,
                0
            ),
            None
        );
    }

    #[test]
    fn history() {
        let mut mac = History::default();
        mac.record("2026-12-05", 300);
        mac.record("2026-12-05", -20);
        let mut ipad = History::default();
        ipad.record("2026-12-05", 100);
        ipad.record("2026-12-06", 50);
        let all = History::merge([&mac, &ipad]);
        assert_eq!(all.days["2026-12-05"], 380);
        assert_eq!(all.sum("2026-12-01", "2026-12-31"), 430);
    }
}
