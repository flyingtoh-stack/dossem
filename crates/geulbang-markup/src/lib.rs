//! 글방 마크업 해석기.
//!
//! 입력 방식은 Ulysses식(`::표시::`, `||지울 글||`, `++코멘트++`, `%%` 코멘트 블록 …),
//! 파일 저장은 읽기 쉬운 Markdown 확장(링크 `[글](주소)`, 각주 `^[…]`, 주석 `{글}{>>메모<<}` …).
//! 해석은 **문단(줄) 단위**라 고친 줄만 다시 해석하면 된다. 같은 코드를 에디터(WASM)와 내보내기(네이티브)가 쓴다.

mod block;
mod inline;
mod sentence;
mod stats;

pub use block::{parse_blocks, table_align, table_cells, Align, Block, BlockKind};
pub use inline::{parse_inline, Inline, InlineKind};
pub use sentence::sentence_ranges;
pub use stats::{stats, Stats};

/// 시트 목록에 보일 제목과 미리보기: 첫 글 줄(기호 뺌)이 제목, 그다음 글 줄들이 미리보기.
pub fn title_and_preview(text: &str, preview_chars: usize) -> (String, String) {
    let mut title = None;
    let mut preview = String::new();
    for b in parse_blocks(text) {
        if matches!(
            b.kind,
            BlockKind::Empty
                | BlockKind::CommentBlock
                | BlockKind::Divider
                | BlockKind::CodeFence { .. }
                | BlockKind::CodeFenceEnd
                | BlockKind::Toc
                | BlockKind::TableSep
        ) {
            continue;
        }
        let line = if b.kind == BlockKind::TableRow {
            let row = &text[b.start..b.end];
            table_cells(row)
                .into_iter()
                .map(|(s, e)| plain_line(&row[s..e]))
                .collect::<Vec<_>>()
                .join(" ")
        } else {
            plain_line(&text[b.content_start..b.end])
        };
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        if title.is_none() {
            title = Some(line.to_string());
        } else {
            if !preview.is_empty() {
                preview.push(' ');
            }
            preview.push_str(line);
            if preview.chars().count() >= preview_chars {
                break;
            }
        }
    }
    let preview: String = preview.chars().take(preview_chars).collect();
    (title.unwrap_or_default(), preview)
}

/// 한 줄에서 기호를 뺀 글 (코멘트·지울 표시 제외)
pub fn plain_line(line: &str) -> String {
    let mut out = String::new();
    let mut pos = 0;
    for m in parse_inline(line) {
        out.push_str(&line[pos..m.start]);
        match m.kind {
            InlineKind::Delete | InlineKind::Comment | InlineKind::Footnote => {}
            _ => out.push_str(&plain_line(&line[m.text_start..m.text_end])),
        }
        pos = m.end;
    }
    out.push_str(&line[pos..]);
    out
}

#[cfg(test)]
mod title_tests {
    use super::*;

    #[test]
    fn title_preview() {
        let (t, p) = title_and_preview(
            "\n%% 메모\n# 1장 **바다**\n\n파도가 친다 ++x++.\n둘째 줄",
            100,
        );
        assert_eq!(t, "1장 바다");
        assert_eq!(p, "파도가 친다 . 둘째 줄");
        assert_eq!(title_and_preview("", 10), (String::new(), String::new()));
    }
}

#[cfg(test)]
mod image_title {
    /// 그림만 있는 첫 줄은 제목이 되지 않는다 (그림을 맨 위로 옮겨도 시트 제목 그대로)
    #[test]
    fn image_line_skipped() {
        let t = "![](media/투명.png \"w=25 a=right\")\n파도가 친다.";
        assert_eq!(super::title_and_preview(t, 50).0, "파도가 친다.");
    }
}
