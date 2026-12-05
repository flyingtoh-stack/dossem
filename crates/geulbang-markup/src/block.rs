//! 문단 마크업: 줄마다 종류를 정한다. 코드 블록(``` … ```)처럼 여러 줄에 걸친 것은 상태를 이어 간다.

use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "t", rename_all = "camelCase")]
pub enum BlockKind {
    Empty,
    Paragraph,
    /// `#`~`######`
    Heading {
        level: u8,
    },
    /// `> `
    Quote,
    /// `- ` `* ` `+ ` (점) / `1. ` (번호). indent = 앞 칸 수(탭은 4칸)
    ListItem {
        ordered: bool,
        indent: u16,
    },
    /// `----` (또는 `***`, `___` 3개 이상)
    Divider,
    /// ```` ```언어 ```` 여는 줄
    CodeFence {
        lang: String,
    },
    /// 코드 블록 안 줄
    Code,
    /// 닫는 ```` ``` ````
    CodeFenceEnd,
    /// `%% ` — 코멘트 블록 (내보내기·통계에서 빠짐)
    CommentBlock,
    /// `~~ ` — 원시 소스 블록 (내보내기 때 그대로)
    RawBlock,
    /// `(toc)` — 목차 자리
    Toc,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Block {
    pub kind: BlockKind,
    /// 문서 안 바이트 범위 (줄바꿈 제외)
    pub start: usize,
    pub end: usize,
    /// 마크업 기호를 뺀 내용이 시작하는 바이트 위치
    pub content_start: usize,
}

/// 문서 전체를 줄 단위 블록으로.
pub fn parse_blocks(text: &str) -> Vec<Block> {
    let mut out = Vec::new();
    let mut in_code = false;
    let mut pos = 0;
    for line in text.split('\n') {
        let start = pos;
        let end = start + line.len();
        pos = end + 1;
        let (kind, skip) = if in_code {
            if line.trim_start().starts_with("```") {
                in_code = false;
                (BlockKind::CodeFenceEnd, line.len())
            } else {
                (BlockKind::Code, 0)
            }
        } else {
            classify(line, &mut in_code)
        };
        out.push(Block {
            kind,
            start,
            end,
            content_start: start + skip,
        });
    }
    out
}

fn classify(line: &str, in_code: &mut bool) -> (BlockKind, usize) {
    if line.trim().is_empty() {
        return (BlockKind::Empty, 0);
    }
    let t = line.trim_start();
    if let Some(rest) = t.strip_prefix("```") {
        *in_code = true;
        return (
            BlockKind::CodeFence {
                lang: rest.trim().to_string(),
            },
            line.len(),
        );
    }
    if t.trim_end() == "(toc)" {
        return (BlockKind::Toc, line.len());
    }
    if let Some(n) = heading_level(line) {
        let skip = n as usize + if line.len() > n as usize { 1 } else { 0 };
        return (BlockKind::Heading { level: n }, skip);
    }
    if let Some(skip) = prefix(line, "%%") {
        return (BlockKind::CommentBlock, skip);
    }
    if let Some(skip) = prefix(line, "~~") {
        return (BlockKind::RawBlock, skip);
    }
    if is_divider(t) {
        return (BlockKind::Divider, line.len());
    }
    if let Some(skip) = prefix(line, ">") {
        return (BlockKind::Quote, skip);
    }
    if let Some((ordered, indent, skip)) = list_marker(line) {
        return (BlockKind::ListItem { ordered, indent }, skip);
    }
    (BlockKind::Paragraph, 0)
}

fn heading_level(line: &str) -> Option<u8> {
    let n = line.bytes().take_while(|&b| b == b'#').count();
    if (1..=6).contains(&n) && (line.len() == n || line.as_bytes()[n] == b' ') {
        Some(n as u8)
    } else {
        None
    }
}

/// `기호` 다음 빈칸 하나까지 건너뛸 바이트 수
fn prefix(line: &str, mark: &str) -> Option<usize> {
    let rest = line.strip_prefix(mark)?;
    Some(mark.len() + usize::from(rest.starts_with(' ')))
}

fn is_divider(t: &str) -> bool {
    let t = t.trim_end();
    t.len() >= 3 && ['-', '*', '_'].iter().any(|&c| t.chars().all(|x| x == c))
}

fn list_marker(line: &str) -> Option<(bool, u16, usize)> {
    let mut indent = 0u16;
    let mut i = 0;
    for b in line.bytes() {
        match b {
            b' ' => indent += 1,
            b'\t' => indent += 4,
            _ => break,
        }
        i += 1;
    }
    let rest = &line[i..];
    let b = rest.as_bytes();
    if b.len() >= 2 && matches!(b[0], b'-' | b'*' | b'+') && b[1] == b' ' {
        return Some((false, indent, i + 2));
    }
    let digits = rest.bytes().take_while(u8::is_ascii_digit).count();
    if digits > 0 && rest[digits..].starts_with(". ") {
        return Some((true, indent, i + digits + 2));
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn kinds(t: &str) -> Vec<BlockKind> {
        parse_blocks(t).into_iter().map(|b| b.kind).collect()
    }

    #[test]
    fn headings_and_paragraphs() {
        assert_eq!(
            kinds("# 제목\n본문\n###### 육\n####### 일곱"),
            vec![
                BlockKind::Heading { level: 1 },
                BlockKind::Paragraph,
                BlockKind::Heading { level: 6 },
                BlockKind::Paragraph,
            ]
        );
        // ‘#’ 뒤에 빈칸이 없으면 제목이 아님 (#해시태그)
        assert_eq!(kinds("#태그"), vec![BlockKind::Paragraph]);
    }

    #[test]
    fn lists_quotes_divider_comment_raw_toc() {
        assert_eq!(
            kinds("- 점\n  * 안쪽\n12. 번호\n> 인용\n----\n%% 코멘트\n~~ 원시\n(toc)\n"),
            vec![
                BlockKind::ListItem {
                    ordered: false,
                    indent: 0
                },
                BlockKind::ListItem {
                    ordered: false,
                    indent: 2
                },
                BlockKind::ListItem {
                    ordered: true,
                    indent: 0
                },
                BlockKind::Quote,
                BlockKind::Divider,
                BlockKind::CommentBlock,
                BlockKind::RawBlock,
                BlockKind::Toc,
                BlockKind::Empty,
            ]
        );
    }

    #[test]
    fn code_fence_keeps_state() {
        assert_eq!(
            kinds("```rust\n# 아님\n```\n# 제목"),
            vec![
                BlockKind::CodeFence {
                    lang: "rust".into()
                },
                BlockKind::Code,
                BlockKind::CodeFenceEnd,
                BlockKind::Heading { level: 1 },
            ]
        );
    }

    #[test]
    fn byte_ranges_with_korean() {
        let t = "# 가나\n다라";
        let b = parse_blocks(t);
        assert_eq!(&t[b[0].content_start..b[0].end], "가나");
        assert_eq!(&t[b[1].start..b[1].end], "다라");
    }
}
