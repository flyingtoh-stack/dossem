//! RTF 내보내기 — TextEdit·Pages·Word·한글에서 열리는 서식 있는 글. 한글은 \uN? 로 적는다.

use crate::style::{paper_mm, ExportStyle, Font};
use geulbang_markup::{parse_blocks, parse_inline, table_cells, BlockKind, InlineKind};

/// RTF 글자 이스케이프 (한글·이모지 포함)
fn esc(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '\\' => out.push_str("\\\\"),
            '{' => out.push_str("\\{"),
            '}' => out.push_str("\\}"),
            '\t' => out.push_str("\\tab "),
            c if (c as u32) < 0x80 => out.push(c),
            c => {
                let mut buf = [0u16; 2];
                for u in c.encode_utf16(&mut buf) {
                    out.push_str(&format!("\\u{}?", *u as i16));
                }
            }
        }
    }
    out
}

fn inline(line: &str) -> String {
    let mut out = String::new();
    let mut pos = 0;
    for m in parse_inline(line) {
        out.push_str(&esc(&line[pos..m.start]));
        let text = &line[m.text_start..m.text_end];
        match m.kind {
            InlineKind::Delete | InlineKind::Comment | InlineKind::Deletion => {}
            InlineKind::Insertion => out.push_str(&inline(text)),
            InlineKind::Strong => out.push_str(&format!("{{\\b {}}}", inline(text))),
            InlineKind::Emphasis => out.push_str(&format!("{{\\i {}}}", inline(text))),
            InlineKind::Mark => out.push_str(&format!("{{\\highlight1 {}}}", inline(text))),
            InlineKind::Code => out.push_str(&format!("{{\\f1 {}}}", esc(text))),
            InlineKind::Footnote => {
                out.push_str(&format!("{{\\super *}}{{\\fs18 ({})}}", inline(text)))
            }
            InlineKind::Link | InlineKind::Annotation => out.push_str(&inline(text)),
            InlineKind::Raw | InlineKind::Math | InlineKind::Image => out.push_str(&esc(text)),
        }
        pos = m.end;
    }
    out.push_str(&esc(&line[pos..]));
    out
}

pub fn rtf(sheets: &[&str], style: &ExportStyle) -> String {
    let src = sheets.join("\n\n");
    let tw = |mm: f32| (mm * 56.7).round() as i32;
    let (pw, ph) = paper_mm(&style.paper);
    let font = match style.font {
        Font::Serif => "AppleMyungjo",
        Font::Sans => "Apple SD Gothic Neo",
        Font::Mono => "Menlo",
    };
    let size = (style.size * 2.0).round() as i32; // 반 포인트
    let gap = (style.para_gap * style.size * 20.0).round() as i32;
    let indent = (style.indent * style.size * 20.0).round() as i32;
    let line = (style.line_height * 240.0).round() as i32;
    let qj = if style.justify { "\\qj" } else { "\\ql" };
    let mut out = format!(
        "{{\\rtf1\\ansi\\ansicpg949\\deff0{{\\fonttbl{{\\f0\\fnil\\fcharset129 {font};}}{{\\f1\\fmodern Menlo;}}}}{{\\colortbl;\\red255\\green243\\blue160;\\red120\\green120\\blue120;}}\\paperw{}\\paperh{}\\margl{m}\\margr{m}\\margt{m}\\margb{m}\n",
        tw(pw),
        tw(ph),
        m = tw(style.margin as f32)
    );
    let body = |extra: &str, text: &str| {
        format!("\\pard{qj}\\sl{line}\\slmult1\\sa{gap}{extra}\\f0\\fs{size} {text}\\par\n")
    };
    let mut after_table = false;
    for b in parse_blocks(&src) {
        let t = &src[b.content_start..b.end];
        let was_table = std::mem::replace(
            &mut after_table,
            matches!(b.kind, BlockKind::TableRow | BlockKind::TableSep),
        );
        // 표 바로 아래 `: 제목` → 표 제목 (가운데, 기울여)
        if was_table && b.kind == BlockKind::Paragraph {
            if let Some(c) = crate::caption_of(&src[b.start..b.end]) {
                out.push_str(&format!(
                    "\\pard\\qc\\sa240\\f0\\fs{} {{\\i {}}}\\par\n",
                    size - 2,
                    inline(c)
                ));
                continue;
            }
        }
        match &b.kind {
            BlockKind::Empty
            | BlockKind::CommentBlock
            | BlockKind::CodeFence { .. }
            | BlockKind::CodeFenceEnd
            | BlockKind::Toc => {}
            BlockKind::Heading { level } => {
                let hs = (size as f32
                    * match level {
                        1 => 1.75,
                        2 => 1.35,
                        3 => 1.15,
                        _ => 1.0,
                    })
                .round() as i32;
                let center = if style.center_headings {
                    "\\qc"
                } else {
                    "\\ql"
                };
                out.push_str(&format!(
                    "\\pard{center}\\sb240\\sa160\\keepn\\f0\\fs{hs}\\b {}\\b0\\par\n",
                    inline(t)
                ));
            }
            BlockKind::Quote => out.push_str(&body("\\li567\\cf2", &inline(t))),
            BlockKind::ListItem {
                ordered,
                indent: ind,
            } => {
                let li = 567 + *ind as i32 * 90;
                let mark = if *ordered {
                    let n: String = src[b.start..b.content_start]
                        .trim()
                        .trim_end_matches('.')
                        .to_string();
                    format!("{}.", n)
                } else {
                    "\\u8226?".into()
                };
                out.push_str(&body(
                    &format!("\\li{li}\\fi-284"),
                    &format!("{mark}\\tab {}", inline(t)),
                ));
            }
            BlockKind::Divider => out.push_str("\\pard\\qc\\sa240\\f0 * * *\\par\n"),
            BlockKind::Code => out.push_str(&format!(
                "\\pard\\ql\\sa0\\f1\\fs{} {}\\par\n",
                size - 4,
                esc(&src[b.start..b.end])
            )),
            BlockKind::RawBlock => out.push_str(&body("", &esc(t))),
            BlockKind::TableRow | BlockKind::TableSep => {
                if matches!(b.kind, BlockKind::TableSep) {
                    continue;
                }
                let row = &src[b.start..b.end];
                let cells: Vec<String> = table_cells(row)
                    .iter()
                    .map(|&(x, y)| inline(&row[x..y]))
                    .collect();
                out.push_str(&body("", &cells.join("\\tab ")));
            }
            _ => out.push_str(&body(&format!("\\fi{indent}"), &inline(t))),
        }
    }
    out.push('}');
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn korean_and_marks() {
        let r = rtf(
            &["# 제목\n\n가 **굵게** _기울임_ ||지움||\n\n- 하나"],
            &crate::default_style(),
        );
        assert!(r.starts_with("{\\rtf1") && r.ends_with('}'));
        assert!(r.contains("\\u-21504?")); // 가
        assert!(r.contains("{\\b \\u-21131?\\u-21364?}")); // 굵게
        assert!(r.contains("{\\i "));
        assert!(!r.contains("\\u-13888?")); // 지움(빠짐)
        assert!(r.contains("\\u8226?\\tab"));
        assert_eq!(esc("{a}\\"), "\\{a\\}\\\\");
        let t = rtf(&["| 가 |\n|---|\n| 1 |\n: 제목"], &crate::default_style());
        assert!(t.contains("\\qc") && t.contains("{\\i \\u"), "{t}");
        assert_eq!(esc("😀"), "\\u-10179?\\u-8704?");
    }
}
