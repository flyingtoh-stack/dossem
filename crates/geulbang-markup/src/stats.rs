//! 통계: 글자·공백 뺀 글자·단어(어절)·문장·문단·원고지·읽기 시간.
//! 코멘트(블록·인라인)·지울 표시·주석 메모·원시 소스·각주는 본문 통계에서 뺀다(내보낼 글만 센다).

use crate::{parse_blocks, parse_inline, sentence_ranges, BlockKind, InlineKind};
use serde::Serialize;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stats {
    pub chars: usize,
    pub chars_no_space: usize,
    /// 빈칸으로 나눈 단어 = 한국어 어절
    pub words: usize,
    pub sentences: usize,
    pub paragraphs: usize,
    /// 200자 원고지 매수 (문단마다 첫 칸 들여쓰기, 문단은 새 줄에서 시작)
    pub manuscript_pages: usize,
    /// 읽기 시간(초) — 한국어 분당 500자 기준
    pub reading_seconds: usize,
}

/// 문서 전체 통계
pub fn stats(text: &str) -> Stats {
    let mut s = Stats::default();
    let mut manuscript_lines = 0usize;
    for b in parse_blocks(text) {
        let counted = match b.kind {
            BlockKind::Paragraph
            | BlockKind::Heading { .. }
            | BlockKind::Quote
            | BlockKind::ListItem { .. }
            | BlockKind::Code
            | BlockKind::TableRow => true,
            BlockKind::Empty
            | BlockKind::TableSep
            | BlockKind::Divider
            | BlockKind::CodeFence { .. }
            | BlockKind::CodeFenceEnd
            | BlockKind::CommentBlock
            | BlockKind::RawBlock
            | BlockKind::Toc => false,
        };
        if !counted {
            continue;
        }
        let visible = if b.kind == BlockKind::TableRow {
            let row = &text[b.start..b.end];
            crate::table_cells(row)
                .into_iter()
                .map(|(s, e)| visible_text(&row[s..e], false))
                .collect::<Vec<_>>()
                .join(" ")
        } else {
            visible_text(
                &text[b.content_start..b.end],
                matches!(b.kind, BlockKind::Code),
            )
        };
        let trimmed = visible.trim();
        if trimmed.is_empty() {
            continue;
        }
        s.paragraphs += 1;
        let n = trimmed.chars().count();
        s.chars += n;
        s.chars_no_space += trimmed.chars().filter(|c| !c.is_whitespace()).count();
        s.words += trimmed.split_whitespace().count();
        s.sentences += sentence_ranges(trimmed).len();
        // 원고지: 첫 칸 들여쓰기 + 글자 수 → 20칸 줄 수
        manuscript_lines += (n + 1).div_ceil(20);
    }
    s.manuscript_pages = manuscript_lines.div_ceil(10);
    s.reading_seconds = (s.chars_no_space * 60).div_ceil(500);
    s
}

/// 한 줄에서 내보낼 글만 남긴다 (기호·숨긴 덧붙임 제거)
fn visible_text(line: &str, code: bool) -> String {
    if code {
        return line.to_string();
    }
    let mut out = String::with_capacity(line.len());
    let mut pos = 0;
    for m in parse_inline(line) {
        out.push_str(&line[pos..m.start]);
        match m.kind {
            InlineKind::Delete
            | InlineKind::Comment
            | InlineKind::Raw
            | InlineKind::Footnote
            | InlineKind::Deletion => {}
            InlineKind::Insertion
            | InlineKind::Strong
            | InlineKind::Emphasis
            | InlineKind::Mark
            | InlineKind::Annotation => {
                out.push_str(&visible_text(&line[m.text_start..m.text_end], false));
            }
            InlineKind::Code | InlineKind::Link | InlineKind::Image | InlineKind::Math => {
                out.push_str(&line[m.text_start..m.text_end]);
            }
        }
        pos = m.end;
    }
    out.push_str(&line[pos..]);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_korean() {
        let s = stats("# 1장\n\n바다가 보였다. 파도가 친다.\n");
        assert_eq!(s.paragraphs, 2);
        assert_eq!(s.words, 5); // 1장 / 바다가 보였다. 파도가 친다.
        assert_eq!(s.sentences, 3);
        assert_eq!(
            s.chars,
            "1장".chars().count() + "바다가 보였다. 파도가 친다.".chars().count()
        );
        assert_eq!(s.chars_no_space, 2 + 13); // 1장 + 바다가보였다.파도가친다.
    }

    #[test]
    fn excludes_comments_deletes_notes() {
        let a = stats("바다 ++메모++ ||지울|| {파도}{>>나중에<<}^[출처]");
        assert_eq!(a.words, 2);
        assert_eq!(a.chars_no_space, "바다파도".chars().count());
        let b = stats("%% 코멘트 블록\n~~ 원시\n----\n(toc)");
        assert_eq!(b, Stats::default());
    }

    #[test]
    fn manuscript_pages() {
        // 199자 한 문단 → 들여쓰기 포함 200칸 = 10줄 = 1매, 200자 → 11줄 = 2매
        assert_eq!(stats(&"가".repeat(199)).manuscript_pages, 1);
        assert_eq!(stats(&"가".repeat(200)).manuscript_pages, 2);
        assert_eq!(stats("").manuscript_pages, 0);
    }
}
