//! 순서 키(분수 색인): 두 키 사이에 늘 새 키를 만들 수 있는 문자열.
//! 시트를 옮겨도 그 시트의 info.json만 바뀌어 동기화 충돌이 줄어든다.
//! 문자는 `0-9A-Za-z`(62진수), 문자열 사전순 = 순서.

const DIGITS: &[u8] = b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const BASE: usize = 62;

fn val(c: u8) -> usize {
    DIGITS
        .iter()
        .position(|&d| d == c)
        .expect("순서 키에 허용되지 않은 문자")
}

/// `a < 결과 < b`인 키. `a`가 없으면 맨 앞, `b`가 없으면 맨 뒤.
pub fn between(a: Option<&str>, b: Option<&str>) -> String {
    let a = a.unwrap_or("").as_bytes();
    let b = b.map(str::as_bytes);
    if let Some(b) = b {
        assert!(a < b, "순서 키는 a < b 여야 합니다");
    }
    let mut out = Vec::new();
    let mut i = 0;
    loop {
        let lo = a.get(i).map_or(0, |&c| val(c));
        let hi = match b {
            // b와 지금까지 같은 앞부분을 공유할 때만 b의 자리값이 위쪽 한계
            Some(b) if out.as_slice() == &b[..i.min(b.len())] => b.get(i).map_or(BASE, |&c| val(c)),
            _ => BASE,
        };
        if hi > lo + 1 {
            out.push(DIGITS[(lo + hi) / 2]);
            return String::from_utf8(out).unwrap();
        }
        out.push(DIGITS[lo]);
        i += 1;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ends_and_middles() {
        let first = between(None, None);
        let after = between(Some(&first), None);
        let before = between(None, Some(&first));
        assert!(before < first && first < after);
        let mid = between(Some(&first), Some(&after));
        assert!(first < mid && mid < after);
    }

    #[test]
    fn many_inserts_stay_ordered() {
        // 같은 자리에 계속 끼워 넣어도 순서가 유지된다
        let lo = between(None, None);
        let mut hi = between(Some(&lo), None);
        for _ in 0..200 {
            let m = between(Some(&lo), Some(&hi));
            assert!(lo < m && m < hi, "{lo} < {m} < {hi}");
            hi = m;
        }
        let mut lo = lo;
        let hi = between(Some(&lo), None);
        for _ in 0..200 {
            let m = between(Some(&lo), Some(&hi));
            assert!(lo < m && m < hi);
            lo = m;
        }
    }

    #[test]
    fn adjacent_digits() {
        let m = between(Some("a0"), Some("a1"));
        assert!("a0" < m.as_str() && m.as_str() < "a1");
    }
}
