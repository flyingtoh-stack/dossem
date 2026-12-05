//! 문장 경계 — 집중 기능 ‘강조: 문장’과 문장 수 세기에 쓴다.

/// 한 줄(문단) 안 문장들의 바이트 범위. 끝맺음(. ! ? … 。 ！ ？) 뒤에 닫는 따옴표·괄호가 오면 함께 묶는다.
/// 끝맺음 바로 뒤가 빈칸·줄끝이 아니면(예: 3.14, a.b) 문장을 끊지 않는다.
pub fn sentence_ranges(line: &str) -> Vec<(usize, usize)> {
    let mut out = Vec::new();
    let mut start = skip_space(line, 0);
    let chars: Vec<(usize, char)> = line.char_indices().collect();
    let mut k = 0;
    while k < chars.len() {
        let (_, c) = chars[k];
        if is_end(c) {
            let mut j = k + 1;
            while j < chars.len() && (is_end(chars[j].1) || is_closer(chars[j].1)) {
                j += 1;
            }
            let boundary = chars.get(j).map_or(line.len(), |&(p, _)| p);
            let next_is_space = chars.get(j).is_none_or(|&(_, n)| n.is_whitespace());
            if next_is_space && boundary > start {
                out.push((start, boundary));
                start = skip_space(line, boundary);
            }
            k = j;
        } else {
            k += 1;
        }
    }
    let tail_end = line.trim_end().len();
    if tail_end > start {
        out.push((start, tail_end));
    }
    out
}

fn is_end(c: char) -> bool {
    matches!(c, '.' | '!' | '?' | '…' | '。' | '！' | '？')
}

fn is_closer(c: char) -> bool {
    matches!(
        c,
        '"' | '\'' | '”' | '’' | ')' | '）' | '」' | '』' | '》' | '〉' | ']'
    )
}

fn skip_space(line: &str, from: usize) -> usize {
    line[from..]
        .char_indices()
        .find(|(_, c)| !c.is_whitespace())
        .map_or(line.len(), |(i, _)| from + i)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn split(line: &str) -> Vec<&str> {
        sentence_ranges(line)
            .into_iter()
            .map(|(a, b)| &line[a..b])
            .collect()
    }

    #[test]
    fn korean_sentences() {
        assert_eq!(
            split("바다가 보였다. 정말요? “가자!” 그가 말했다"),
            vec!["바다가 보였다.", "정말요?", "“가자!”", "그가 말했다"]
        );
    }

    #[test]
    fn numbers_and_ellipsis() {
        assert_eq!(
            split("원주율은 3.14이다. 그리고… 끝."),
            vec!["원주율은 3.14이다.", "그리고…", "끝."]
        );
        assert!(split("   ").is_empty());
    }
}
