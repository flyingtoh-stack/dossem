//! 빠르게 열기(⌘O) 점수: 제목 일치 · 앞부분 일치 · 글자 차례 일치 · **한글 초성**(“ㅂㄷ” → 바다).

const CHO: [char; 19] = [
    'ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ',
    'ㅌ', 'ㅍ', 'ㅎ',
];

/// 한글 음절이면 초성, 아니면 그 글자 (소문자로)
fn initial(c: char) -> char {
    let u = c as u32;
    if (0xAC00..=0xD7A3).contains(&u) {
        CHO[((u - 0xAC00) / 588) as usize]
    } else {
        c.to_lowercase().next().unwrap_or(c)
    }
}

fn is_cho(c: char) -> bool {
    CHO.contains(&c)
}

/// 점수 (높을수록 위). 맞지 않으면 None.
/// 질의 글자마다: 같은 글자 또는 (질의가 초성이면) 그 초성으로 시작하는 음절과 차례대로 맞춘다.
pub fn score(query: &str, title: &str) -> Option<u32> {
    let q: Vec<char> = query
        .trim()
        .to_lowercase()
        .chars()
        .filter(|c| !c.is_whitespace())
        .collect();
    if q.is_empty() {
        return Some(0);
    }
    let t: Vec<char> = title.to_lowercase().chars().collect();
    let tl = title.to_lowercase();
    let ql: String = q.iter().collect();
    if tl == ql {
        return Some(1000);
    }
    if tl.starts_with(&ql) {
        return Some(900);
    }
    if tl.contains(&ql) {
        return Some(800);
    }
    // 차례 맞추기: 붙어 있을수록, 앞에 있을수록 점수 높게
    let mut qi = 0;
    let mut score = 500i64;
    let mut last: Option<usize> = None;
    for (ti, &c) in t.iter().enumerate() {
        if qi == q.len() {
            break;
        }
        let qc = q[qi];
        let hit = c == qc || (is_cho(qc) && initial(c) == qc);
        if hit {
            match last {
                Some(l) if l + 1 == ti => score += 10,
                Some(l) => score -= (ti - l) as i64,
                None => score -= ti as i64,
            }
            last = Some(ti);
            qi += 1;
        }
    }
    (qi == q.len()).then_some(score.max(1) as u32)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn choseong_and_order() {
        assert!(score("ㅂㄷ", "바다 이야기").is_some());
        assert!(score("ㅂㅇ", "바다 이야기").is_some()); // 바·이
        assert!(score("ㄷㅂ", "바다 이야기").is_none()); // 차례가 다름
        assert!(score("바ㅇㄱ", "바다 이야기").is_some()); // 섞어 쓰기
        assert!(score("xyz", "바다").is_none());
    }

    #[test]
    fn ranking() {
        let exact = score("바다", "바다").unwrap();
        let prefix = score("바다", "바다 이야기").unwrap();
        let inside = score("바다", "푸른 바다").unwrap();
        let fuzzy = score("ㅂㄷ", "바다").unwrap();
        let spread = score("ㅂㄱ", "바다 이야기").unwrap();
        assert!(exact > prefix && prefix > inside && inside > fuzzy && fuzzy > spread);
        assert_eq!(score("Sea", "sea story"), Some(900)); // 영어 대소문자 무시
    }
}
