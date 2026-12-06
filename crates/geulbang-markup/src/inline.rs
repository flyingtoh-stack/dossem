//! 글자 마크업과 텍스트 객체: 한 줄(문단) 안에서 찾는다.

use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum InlineKind {
    /// `**글**`
    Strong,
    /// `_글_`
    Emphasis,
    /// `` `글` ``
    Code,
    /// `::글::` 하이라이트
    Mark,
    /// `||글||` 지울 표시 (내보내기·통계에서 빠짐)
    Delete,
    /// `++글++` 인라인 코멘트 (내보내기·통계에서 빠짐)
    Comment,
    /// `''글''` 원시 소스
    Raw,
    /// `[글](주소)`
    Link,
    /// `![설명](경로 "캡션")`
    Image,
    /// `^[각주 내용]`
    Footnote,
    /// `{글}{>>메모<<}`
    Annotation,
    /// `{++넣은 글++}` 수정 모드: 넣은 글 (내보내기에서는 받은 것으로)
    Insertion,
    /// `{--지운 글--}` 수정 모드: 지운 글 (내보내기·통계에서 빠짐)
    Deletion,
    /// `$수식$`
    Math,
}

/// 찾은 마크업 하나. 범위는 줄 안 바이트 위치.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Inline {
    pub kind: InlineKind,
    /// 기호까지 포함한 전체
    pub start: usize,
    pub end: usize,
    /// 화면에 보이는 글(링크 글자, 하이라이트 안쪽 …)
    pub text_start: usize,
    pub text_end: usize,
    /// 숨기는 덧붙임(링크 주소, 각주·주석 메모, 그림 경로)
    pub extra: Option<(usize, usize)>,
}

/// 글방 표시 + 흔히 쓰는 다른 표시(__굵게__, ==하이라이트==, ~~지움~~)도 알아본다
const PAIRS: [(&str, InlineKind); 9] = [
    ("**", InlineKind::Strong),
    ("__", InlineKind::Strong),
    ("::", InlineKind::Mark),
    ("==", InlineKind::Mark),
    ("||", InlineKind::Delete),
    ("~~", InlineKind::Delete),
    ("++", InlineKind::Comment),
    ("''", InlineKind::Raw),
    ("`", InlineKind::Code),
];

/// 한 줄 안의 마크업을 앞에서부터 찾는다(겹치지 않게, 바깥 것 우선).
pub fn parse_inline(line: &str) -> Vec<Inline> {
    let mut out = Vec::new();
    let b = line.as_bytes();
    let mut i = 0;
    while i < b.len() {
        if let Some(found) = at(line, i) {
            i = found.end;
            out.push(found);
        } else {
            i += utf8_len(b[i]);
        }
    }
    out
}

fn at(line: &str, i: usize) -> Option<Inline> {
    let rest = &line[i..];
    if rest.starts_with("![") {
        return bracket_paren(line, i, 2, InlineKind::Image);
    }
    if rest.starts_with('[') {
        return bracket_paren(line, i, 1, InlineKind::Link);
    }
    if rest.starts_with("^[") {
        let close = find_close(line, i + 2, '[', ']')?;
        return Some(Inline {
            kind: InlineKind::Footnote,
            start: i,
            end: close + 1,
            text_start: i + 2,
            text_end: close,
            extra: None,
        });
    }
    // 수정 모드 표시 `{++…++}`·`{--…--}` (빈 것도 표시로 봄)
    for (open, close, kind) in [
        ("{++", "++}", InlineKind::Insertion),
        ("{--", "--}", InlineKind::Deletion),
    ] {
        if rest.starts_with(open) {
            let from = i + open.len();
            let rel = line[from..].find(close)?;
            return Some(Inline {
                kind,
                start: i,
                end: from + rel + close.len(),
                text_start: from,
                text_end: from + rel,
                extra: None,
            });
        }
    }
    if rest.starts_with('{') && !rest.starts_with("{>>") {
        let close = find_close(line, i + 1, '{', '}')?;
        let after = &line[close + 1..];
        if after.starts_with("{>>") {
            let note_end = close + 1 + after.find("<<}")?;
            return Some(Inline {
                kind: InlineKind::Annotation,
                start: i,
                end: note_end + 3,
                text_start: i + 1,
                text_end: close,
                extra: Some((close + 4, note_end)),
            });
        }
        return None;
    }
    if rest.starts_with('$') && !rest.starts_with("$$") {
        return pair(line, i, "$", InlineKind::Math);
    }
    for (mark, kind) in PAIRS {
        if rest.starts_with(mark) {
            if mark == "__" {
                // 낱말 속 밑줄 두 개(snake__case)는 굵게가 아님
                let prev_alnum = line[..i].chars().last().is_some_and(char::is_alphanumeric);
                let found = pair(line, i, mark, kind).filter(|f| {
                    !prev_alnum
                        && !line[f.end..]
                            .chars()
                            .next()
                            .is_some_and(char::is_alphanumeric)
                });
                if found.is_some() {
                    return found;
                }
                continue;
            }
            return pair(line, i, mark, kind);
        }
    }
    // `_기울임_`·`*기울임*`: 단어 속 밑줄·별표(snake_case, 2*3)는 제외
    let single = if rest.starts_with('_') && !rest.starts_with("__") {
        Some("_")
    } else if rest.starts_with('*') && !rest.starts_with("**") {
        Some("*")
    } else {
        None
    };
    if let Some(mark) = single {
        // 막는 것은 영문·숫자 낱말 속(snake_case, 2*3)과 같은 기호가 겹친 경우뿐.
        // 한글 조사가 바로 붙은 `_글자_를`, 굵게 안의 `**_기울임_**` 은 기울임이다.
        // 여는 기호 앞이 글자(한글 포함)면 낱말 속 밑줄 — `소개영상_대본_배경` 은 기울임 아님
        let m = mark.chars().next().unwrap_or('_');
        let prev_word = line[..i]
            .chars()
            .last()
            .is_some_and(|c| c.is_alphanumeric() || c == m);
        if !prev_word {
            let found = pair(line, i, mark, InlineKind::Emphasis)?;
            let next_word = line[found.end..]
                .chars()
                .next()
                .is_some_and(|c| c.is_ascii_alphanumeric() || c == m);
            if !next_word {
                return Some(found);
            }
        }
    }
    None
}

/// `기호글기호` — 안쪽이 비거나 빈칸으로 시작·끝나면 마크업이 아님
fn pair(line: &str, i: usize, mark: &str, kind: InlineKind) -> Option<Inline> {
    let from = i + mark.len();
    let rel = line[from..].find(mark)?;
    let inner = &line[from..from + rel];
    if inner.is_empty()
        || (kind != InlineKind::Code && (inner.starts_with(' ') || inner.ends_with(' ')))
    {
        return None;
    }
    Some(Inline {
        kind,
        start: i,
        end: from + rel + mark.len(),
        text_start: from,
        text_end: from + rel,
        extra: None,
    })
}

/// `[글](주소)` / `![설명](경로)`
fn bracket_paren(line: &str, i: usize, open_len: usize, kind: InlineKind) -> Option<Inline> {
    let close = find_close(line, i + open_len, '[', ']')?;
    if !line[close + 1..].starts_with('(') {
        return None;
    }
    let paren = find_close(line, close + 2, '(', ')')?;
    Some(Inline {
        kind,
        start: i,
        end: paren + 1,
        text_start: i + open_len,
        text_end: close,
        extra: Some((close + 2, paren)),
    })
}

/// 여는 기호 뒤 `from`부터 짝이 맞는 닫는 기호 위치 (안쪽 중첩 허용)
fn find_close(line: &str, from: usize, open: char, close: char) -> Option<usize> {
    let mut depth = 0usize;
    for (k, c) in line[from..].char_indices() {
        if c == open {
            depth += 1;
        } else if c == close {
            if depth == 0 {
                return Some(from + k);
            }
            depth -= 1;
        }
    }
    None
}

fn utf8_len(first: u8) -> usize {
    match first {
        0x00..=0x7f => 1,
        0xc0..=0xdf => 2,
        0xe0..=0xef => 3,
        _ => 4,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn found(line: &str) -> Vec<(InlineKind, &str)> {
        parse_inline(line)
            .into_iter()
            .map(|m| (m.kind, &line[m.text_start..m.text_end]))
            .collect()
    }

    #[test]
    fn other_marks() {
        assert_eq!(
            found("__굵게__ *기울임* ==표시== ~~지움~~"),
            vec![
                (InlineKind::Strong, "굵게"),
                (InlineKind::Emphasis, "기울임"),
                (InlineKind::Mark, "표시"),
                (InlineKind::Delete, "지움"),
            ]
        );
        // 곱셈·변수 이름·빈칸 둘레는 아님
        assert!(found("2*3*4 snake__case__x a == b").is_empty());
    }

    #[test]
    fn pairs() {
        assert_eq!(
            found("**굵게** _기울임_ `코드` ::표시:: ||지움|| ++메모++ ''원시''"),
            vec![
                (InlineKind::Strong, "굵게"),
                (InlineKind::Emphasis, "기울임"),
                (InlineKind::Code, "코드"),
                (InlineKind::Mark, "표시"),
                (InlineKind::Delete, "지움"),
                (InlineKind::Comment, "메모"),
                (InlineKind::Raw, "원시"),
            ]
        );
    }

    #[test]
    fn revisions() {
        assert_eq!(
            found("가{++넣음++}나{--지움--}다{++++}"),
            vec![
                (InlineKind::Insertion, "넣음"),
                (InlineKind::Deletion, "지움"),
                (InlineKind::Insertion, ""),
            ]
        );
        // 주석은 그대로
        assert_eq!(found("{글}{>>메모<<}")[0].0, InlineKind::Annotation);
    }

    #[test]
    fn korean_emphasis() {
        // 한글 조사가 바로 붙어도, 굵게 안에 있어도 기울임
        assert_eq!(found("_글자_를 봄"), vec![(InlineKind::Emphasis, "글자")]);
        assert_eq!(found("**_주제_**면"), vec![(InlineKind::Strong, "_주제_")]);
        assert_eq!(found("_주제_"), vec![(InlineKind::Emphasis, "주제")]);
        assert_eq!(found("*별표*를"), vec![(InlineKind::Emphasis, "별표")]);
        // 파일 이름 속 밑줄은 아님
        assert!(found("01_시작하기.md 와 02_다음.md").is_empty());
        assert!(found("2026-11-19_소개영상_대본_배경.md").is_empty());
    }

    #[test]
    fn not_markup() {
        assert!(found("snake_case_name 와 ** 빈 ** 과 :: ::").is_empty());
        assert!(found("닫히지 않은 **굵게").is_empty());
    }

    #[test]
    fn objects() {
        let line = "[바다](https://a.b) ![그림](assets/x.png \"캡션\") 각주^[출처 [1]] {파도}{>>다시 보기<<} $x^2$";
        let ms = parse_inline(line);
        let kinds: Vec<_> = ms.iter().map(|m| m.kind).collect();
        assert_eq!(
            kinds,
            vec![
                InlineKind::Link,
                InlineKind::Image,
                InlineKind::Footnote,
                InlineKind::Annotation,
                InlineKind::Math
            ]
        );
        let link = &ms[0];
        assert_eq!(&line[link.text_start..link.text_end], "바다");
        assert_eq!(
            &line[link.extra.unwrap().0..link.extra.unwrap().1],
            "https://a.b"
        );
        assert_eq!(&line[ms[2].text_start..ms[2].text_end], "출처 [1]");
        let ann = &ms[3];
        assert_eq!(&line[ann.text_start..ann.text_end], "파도");
        assert_eq!(
            &line[ann.extra.unwrap().0..ann.extra.unwrap().1],
            "다시 보기"
        );
    }

    #[test]
    fn bracket_without_url_is_text() {
        assert!(found("[그냥 괄호] 글").is_empty());
    }
}
