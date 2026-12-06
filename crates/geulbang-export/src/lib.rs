//! 내보내기 (EX-01 일부): Markdown · HTML(조각/전체) · 일반 텍스트.
//!
//! 공통 규칙 — 코멘트(`++`, `%%`)·지울 표시(`||`)는 빼고, 주석은 글만 남기고, 원시 소스는 그대로 넣는다.
//! 여러 시트는 순서대로 이어 붙인다(추가자료 빼기는 부르는 쪽에서).

use geulbang_markup::{
    parse_blocks, parse_inline, table_align, table_cells, Align, Block, BlockKind, InlineKind,
};

mod docx;
mod epub;
mod omml;
mod rtf;
pub mod style;
mod textbundle;
pub use docx::docx;
pub use epub::epub;
pub use rtf::rtf;
pub use style::{default_style, presets, ExportStyle, Font};
pub use textbundle::textpack;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Format {
    Markdown,
    Html,
    /// `<html>`·`<head>`·스타일까지 넣은 문서
    HtmlDocument,
    Text,
}

pub struct Options<'a> {
    pub title: &'a str,
    /// 전체 HTML 문서에 넣을 CSS (없으면 기본)
    pub css: Option<&'a str>,
}

pub fn export(sheets: &[&str], format: Format, opt: &Options) -> String {
    let joined = sheets.join("\n\n");
    match format {
        Format::Markdown => to_markdown(&joined),
        Format::Text => to_text(&joined),
        Format::Html => to_html(&joined),
        Format::HtmlDocument => format!(
            "<!doctype html>\n<html lang=\"ko\">\n<head>\n<meta charset=\"utf-8\">\n<title>{}</title>\n<style>{}</style>\n</head>\n<body>\n{}</body>\n</html>\n",
            esc(opt.title),
            opt.css.unwrap_or(DEFAULT_CSS),
            to_html(&joined)
        ),
    }
}

pub const DEFAULT_CSS: &str = "caption{caption-side:bottom;font-size:.9em;color:#666;font-style:italic;padding-top:.4em}table{border-collapse:collapse;margin:1.2em 0;width:100%}th,td{border:1px solid #ccc;padding:.35em .6em;vertical-align:top}th{background:#f3f3f3}body{max-width:40em;margin:3em auto;padding:0 1em;font:17px/1.8 'Noto Serif KR',serif;color:#222}h1,h2,h3{line-height:1.3}blockquote{margin-left:0;padding-left:1em;border-left:3px solid #ccc;color:#555}mark{background:#fff3a0}img{max-width:100%}figure{margin:1.5em 0}figcaption{font-size:.9em;color:#666;text-align:center}hr{border:0;border-top:1px solid #ccc;margin:2em 0}pre{background:#f5f5f5;padding:1em;overflow:auto}.footnotes{font-size:.9em;border-top:1px solid #ddd;margin-top:3em}";

/// 그림 경로를 절대 경로로 (`base` = 그 글이 있는 폴더). 웹 주소·절대 경로는 그대로.
/// 여러 폴더의 글을 한 파일로 내보낼 때 그림을 찾을 수 있게 한다.
pub fn absolutize_images(text: &str, base: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for (i, line) in text.split('\n').enumerate() {
        if i > 0 {
            out.push('\n');
        }
        let mut pos = 0;
        for m in parse_inline(line) {
            if m.kind != InlineKind::Image {
                continue;
            }
            let Some((a, b)) = m.extra else { continue };
            let (src, _) = split_image(&line[a..b]);
            if src.is_empty()
                || src.starts_with('/')
                || src.contains("://")
                || src.starts_with("data:")
            {
                continue;
            }
            let start = a + line[a..b].find(src).unwrap_or(0);
            out.push_str(&line[pos..start]);
            out.push_str(base.trim_end_matches('/'));
            out.push('/');
            out.push_str(&unescape_path(src));
            pos = start + src.len();
        }
        out.push_str(&line[pos..]);
    }
    out
}

/// 이어진 표 줄들 (머리 줄·정렬·몸 줄)
pub(crate) struct Table<'a> {
    pub aligns: Vec<Align>,
    pub head: Option<Vec<&'a str>>,
    pub rows: Vec<Vec<&'a str>>,
    /// 표 제목: 표 바로 아래 `: 제목` 줄
    pub caption: Option<&'a str>,
}

/// `: 제목` 줄이면 그 제목 (표 바로 아래에 올 때 표 제목)
pub(crate) fn caption_of(line: &str) -> Option<&str> {
    let t = line.trim();
    let rest = t.strip_prefix(": ").or_else(|| t.strip_prefix("표: "))?;
    let rest = rest.trim();
    (!rest.is_empty()).then_some(rest)
}

/// `blocks[i]`부터 이어진 표 줄을 모아 표 하나로. 돌려주는 수 = 다음 블록 자리
pub(crate) fn collect_table<'a>(src: &'a str, blocks: &[Block], i: usize) -> (Table<'a>, usize) {
    let mut j = i;
    while j < blocks.len() && matches!(blocks[j].kind, BlockKind::TableRow | BlockKind::TableSep) {
        j += 1;
    }
    let line = |k: usize| &src[blocks[k].start..blocks[k].end];
    let cells = |k: usize| -> Vec<&'a str> {
        let l = &src[blocks[k].start..blocks[k].end];
        table_cells(l).into_iter().map(|(s, e)| &l[s..e]).collect()
    };
    let has_head = j > i + 1
        && blocks[i + 1].kind == BlockKind::TableSep
        && blocks[i].kind == BlockKind::TableRow;
    let aligns = if has_head {
        table_align(line(i + 1))
    } else {
        vec![]
    };
    let head = has_head.then(|| cells(i));
    let rows = (if has_head { i + 2 } else { i }..j)
        .filter(|&k| blocks[k].kind == BlockKind::TableRow)
        .map(cells)
        .collect();
    let caption = blocks
        .get(j)
        .filter(|b| b.kind == BlockKind::Paragraph)
        .and_then(|b| caption_of(&src[b.start..b.end]));
    let j = if caption.is_some() { j + 1 } else { j };
    (
        Table {
            aligns,
            head,
            rows,
            caption,
        },
        j,
    )
}

fn align_attr(a: Option<&Align>) -> &'static str {
    match a {
        Some(Align::Left) => " style=\"text-align:left\"",
        Some(Align::Center) => " style=\"text-align:center\"",
        Some(Align::Right) => " style=\"text-align:right\"",
        _ => "",
    }
}

/// 글방 안 링크(시트끼리) — 내보낸 파일에서는 글만 남긴다
pub(crate) fn is_internal(url: &str) -> bool {
    url.starts_with("geulbang://")
}

/// Markdown 경로의 %20 같은 것 풀기 (흔한 것만)
pub(crate) fn unescape_path(p: &str) -> String {
    p.replace("%20", " ")
        .replace("%28", "(")
        .replace("%29", ")")
        .replace("%25", "%")
}

/// 이미지 덧붙임 `경로 "캡션"` 나누기
pub(crate) fn split_image(extra: &str) -> (&str, Option<&str>) {
    let extra = extra.trim();
    if let Some(q) = extra.find(" \"") {
        if extra.ends_with('"') {
            return (&extra[..q], Some(&extra[q + 2..extra.len() - 1]));
        }
    }
    (extra, None)
}

/// 본문에서 고른 그림 모양 — 설명 자리 맨 앞의 `w=50 a=center` 낱말 (크기 %·위치)
#[derive(Default, Clone, Copy, PartialEq, Debug)]
pub(crate) struct ImgLook {
    pub w: Option<u32>,
    pub a: Option<&'static str>,
}

/// 설명에서 모양 낱말을 떼어 낸다 → (모양, 남은 설명)
pub(crate) fn image_look(cap: Option<&str>) -> (ImgLook, Option<&str>) {
    let mut look = ImgLook::default();
    let Some(c) = cap else { return (look, None) };
    let mut rest = c.trim_start();
    loop {
        let (word, after) = match rest.find(' ') {
            Some(i) => (&rest[..i], rest[i + 1..].trim_start()),
            None => (rest, ""),
        };
        if let Some(n) = word.strip_prefix("w=").and_then(|v| v.parse::<u32>().ok()) {
            look.w = Some(n.clamp(10, 100));
            rest = after;
            continue;
        }
        // both(가운데 + 양옆 글)는 내보낼 때 가운데로, 예전 wrap-left/right는 왼쪽·오른쪽
        let a = match word.strip_prefix("a=") {
            Some("left") | Some("wrap-left") => Some("left"),
            Some("center") | Some("both") => Some("center"),
            Some("right") | Some("wrap-right") => Some("right"),
            _ => None,
        };
        if a.is_some() {
            look.a = a;
            rest = after;
            continue;
        }
        break;
    }
    (look, if rest.is_empty() { None } else { Some(rest) })
}

// ---------- 일반 텍스트·Markdown ----------

/// 한 줄의 글자 마크업을 바꾼다. `md`=true면 Markdown 표준 기호로, false면 글만.
fn inline_plain(line: &str, md: bool, notes: &mut Vec<String>) -> String {
    let mut out = String::new();
    let mut pos = 0;
    for m in parse_inline(line) {
        out.push_str(&line[pos..m.start]);
        let text = &line[m.text_start..m.text_end];
        let extra = m.extra.map(|(a, b)| &line[a..b]);
        match m.kind {
            InlineKind::Delete | InlineKind::Comment | InlineKind::Deletion => {}
            InlineKind::Insertion => out.push_str(&inline_plain(text, md, notes)),
            InlineKind::Raw => out.push_str(text),
            InlineKind::Strong if md => {
                out.push_str(&format!("**{}**", inline_plain(text, md, notes)))
            }
            InlineKind::Emphasis if md => {
                out.push_str(&format!("_{}_", inline_plain(text, md, notes)))
            }
            InlineKind::Mark if md => {
                out.push_str(&format!("=={}==", inline_plain(text, md, notes)))
            }
            InlineKind::Code if md => out.push_str(&format!("`{text}`")),
            InlineKind::Math if md => out.push_str(&format!("${text}$")),
            InlineKind::Link if extra.is_some_and(is_internal) => {
                out.push_str(&inline_plain(text, md, notes))
            }
            InlineKind::Link if md => out.push_str(&format!(
                "[{}]({})",
                inline_plain(text, md, notes),
                extra.unwrap_or("")
            )),
            InlineKind::Image if md => out.push_str(&format!("![{text}]({})", extra.unwrap_or(""))),
            InlineKind::Footnote => {
                notes.push(inline_plain(text, md, &mut Vec::new()));
                if md {
                    out.push_str(&format!("[^{}]", notes.len()));
                }
            }
            InlineKind::Strong
            | InlineKind::Emphasis
            | InlineKind::Mark
            | InlineKind::Annotation
            | InlineKind::Link => out.push_str(&inline_plain(text, md, notes)),
            InlineKind::Code | InlineKind::Math | InlineKind::Image => out.push_str(text),
        }
        pos = m.end;
    }
    out.push_str(&line[pos..]);
    out
}

fn to_markdown(src: &str) -> String {
    let mut out = Vec::new();
    let mut notes = Vec::new();
    for b in parse_blocks(src) {
        let line = &src[b.start..b.end];
        let body = &src[b.content_start..b.end];
        match b.kind {
            BlockKind::CommentBlock => continue,
            BlockKind::RawBlock => out.push(body.to_string()),
            BlockKind::Code
            | BlockKind::CodeFence { .. }
            | BlockKind::CodeFenceEnd
            | BlockKind::Divider
            | BlockKind::Empty => out.push(line.to_string()),
            BlockKind::Toc => out.push("[[_TOC_]]".to_string()),
            BlockKind::TableSep => out.push(line.to_string()),
            // 제목은 `## 제목`처럼 빈칸을 넣어 (다른 앱에서도 제목으로 읽히게)
            BlockKind::Heading { level } => out.push(format!(
                "{} {}",
                "#".repeat(level as usize),
                inline_plain(body, true, &mut notes)
            )),
            _ => {
                let prefix = &src[b.start..b.content_start];
                out.push(format!("{prefix}{}", inline_plain(body, true, &mut notes)));
            }
        }
    }
    let mut s = squeeze_blank(&out.join("\n"));
    if !notes.is_empty() {
        s.push_str("\n\n");
        for (i, n) in notes.iter().enumerate() {
            s.push_str(&format!("[^{}]: {n}\n", i + 1));
        }
    }
    s
}

fn to_text(src: &str) -> String {
    let mut out = Vec::new();
    let mut notes = Vec::new();
    for b in parse_blocks(src) {
        let body = &src[b.content_start..b.end];
        match b.kind {
            BlockKind::CommentBlock
            | BlockKind::CodeFence { .. }
            | BlockKind::CodeFenceEnd
            | BlockKind::Toc => continue,
            BlockKind::Divider => out.push("* * *".to_string()),
            BlockKind::TableSep => continue,
            BlockKind::TableRow => {
                let row = &src[b.start..b.end];
                out.push(
                    table_cells(row)
                        .into_iter()
                        .map(|(s, e)| inline_plain(&row[s..e], false, &mut notes))
                        .collect::<Vec<_>>()
                        .join("\t"),
                )
            }
            BlockKind::Code | BlockKind::RawBlock => out.push(body.to_string()),
            BlockKind::ListItem {
                ordered: false,
                indent,
            } => out.push(format!(
                "{}• {}",
                " ".repeat(indent as usize),
                inline_plain(body, false, &mut notes)
            )),
            BlockKind::ListItem { ordered: true, .. } => out.push(format!(
                "{}{}",
                &src[b.start..b.content_start],
                inline_plain(body, false, &mut notes)
            )),
            _ => out.push(inline_plain(body, false, &mut notes)),
        }
    }
    let mut s = squeeze_blank(&out.join("\n"));
    if !notes.is_empty() {
        s.push_str("\n\n");
        for (i, n) in notes.iter().enumerate() {
            s.push_str(&format!("{}) {n}\n", i + 1));
        }
    }
    s
}

fn squeeze_blank(s: &str) -> String {
    let mut out = String::new();
    let mut blank = 0;
    for l in s.trim().lines() {
        if l.trim().is_empty() {
            blank += 1;
            if blank > 1 {
                continue;
            }
        } else {
            blank = 0;
        }
        out.push_str(l);
        out.push('\n');
    }
    out.trim_end().to_string() + "\n"
}

// ---------- HTML ----------

pub(crate) fn esc(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn inline_html(line: &str, notes: &mut Vec<String>) -> String {
    let mut out = String::new();
    let mut pos = 0;
    for m in parse_inline(line) {
        out.push_str(&esc(&line[pos..m.start]));
        let text = &line[m.text_start..m.text_end];
        let extra = m.extra.map(|(a, b)| &line[a..b]);
        match m.kind {
            InlineKind::Delete | InlineKind::Comment | InlineKind::Deletion => {}
            InlineKind::Insertion => out.push_str(&inline_html(text, notes)),
            InlineKind::Raw => out.push_str(text),
            InlineKind::Strong => {
                out.push_str(&format!("<strong>{}</strong>", inline_html(text, notes)))
            }
            InlineKind::Emphasis => out.push_str(&format!("<em>{}</em>", inline_html(text, notes))),
            InlineKind::Mark => out.push_str(&format!("<mark>{}</mark>", inline_html(text, notes))),
            InlineKind::Annotation => out.push_str(&inline_html(text, notes)),
            InlineKind::Code => out.push_str(&format!("<code>{}</code>", esc(text))),
            InlineKind::Math => {
                out.push_str(&format!("<span class=\"math\">\\({}\\)</span>", esc(text)))
            }
            InlineKind::Link if extra.is_some_and(is_internal) => {
                out.push_str(&inline_html(text, notes))
            }
            InlineKind::Link => out.push_str(&format!(
                "<a href=\"{}\">{}</a>",
                esc(extra.unwrap_or("")),
                inline_html(text, notes)
            )),
            InlineKind::Image => {
                let (src, cap) = split_image(extra.unwrap_or(""));
                let (look, cap) = image_look(cap);
                // 100%보다 작은 왼쪽·오른쪽 그림은 글이 옆으로 흐르게 (편집 화면과 같게)
                let float = match (look.w, look.a) {
                    (Some(w), a) if w < 100 && a != Some("center") => {
                        let side = a.unwrap_or("left");
                        let m = if side == "right" {
                            "0 0 .6em 1.2em"
                        } else {
                            "0 1.2em .6em 0"
                        };
                        format!(";float:{side};margin:{m}")
                    }
                    _ => String::new(),
                };
                let size = look
                    .w
                    .map(|w| format!(" style=\"width:{w}%{float}\""))
                    .unwrap_or_default();
                let img = format!("<img src=\"{}\" alt=\"{}\"{size}>", esc(src), esc(text));
                let align = look
                    .a
                    .map(|a| format!(" style=\"text-align:{a}\""))
                    .unwrap_or_default();
                match (cap, look.a) {
                    (Some(c), _) => out.push_str(&format!(
                        "<figure{align}>{img}<figcaption>{}</figcaption></figure>",
                        esc(c)
                    )),
                    (None, Some(_)) if !float.is_empty() => out.push_str(&img),
                    (None, Some(a)) => out.push_str(&format!(
                        "<span class=\"img-line\" style=\"display:block;text-indent:0;text-align:{a}\">{img}</span>"
                    )),
                    (None, None) => out.push_str(&img),
                }
            }
            InlineKind::Footnote => {
                notes.push(inline_html(text, &mut Vec::new()));
                let n = notes.len();
                out.push_str(&format!(
                    "<sup id=\"fnref{n}\"><a href=\"#fn{n}\">{n}</a></sup>"
                ));
            }
        }
        pos = m.end;
    }
    out.push_str(&esc(&line[pos..]));
    out
}

pub(crate) fn to_html(src: &str) -> String {
    let mut out = String::new();
    let mut notes = Vec::new();
    // 목록 중첩: (번호 목록인가, 들여쓰기) 쌓기
    let mut lists: Vec<(bool, u16)> = Vec::new();
    let mut in_code = false;
    let mut quote = false;
    let blocks = parse_blocks(src);
    let headings: Vec<(u8, String)> = blocks
        .iter()
        .filter_map(|b| match b.kind {
            BlockKind::Heading { level } => Some((
                level,
                inline_html(&src[b.content_start..b.end], &mut Vec::new()),
            )),
            _ => None,
        })
        .collect();
    let close_lists = |out: &mut String, lists: &mut Vec<(bool, u16)>, keep: usize| {
        while lists.len() > keep {
            let (o, _) = lists.pop().unwrap();
            out.push_str(if o { "</li></ol>\n" } else { "</li></ul>\n" });
        }
    };
    let mut next = 0;
    for (idx, b) in blocks.iter().enumerate() {
        if idx < next {
            continue;
        }
        let body = &src[b.content_start..b.end];
        if !matches!(b.kind, BlockKind::ListItem { .. }) {
            close_lists(&mut out, &mut lists, 0);
        }
        if quote && !matches!(b.kind, BlockKind::Quote) {
            out.push_str("</blockquote>\n");
            quote = false;
        }
        match &b.kind {
            BlockKind::Empty | BlockKind::CommentBlock => {}
            // $$ … $$ 수식 덩어리 (한 줄 또는 여러 줄)
            BlockKind::Paragraph if body.trim().starts_with("$$") => {
                let t = body.trim();
                let tex = if t.len() > 4 && t.ends_with("$$") {
                    Some(t[2..t.len() - 2].to_string())
                } else if t == "$$" {
                    blocks[idx + 1..]
                        .iter()
                        .position(|x| src[x.start..x.end].trim() == "$$")
                        .map(|k| {
                            next = idx + 1 + k + 1;
                            src[blocks[idx + 1].start
                                ..blocks[idx + k].end.max(blocks[idx + 1].start)]
                                .to_string()
                        })
                } else {
                    None
                };
                match tex {
                    Some(tex) => out.push_str(&format!(
                        "<div class=\"math display\">\\[{}\\]</div>\n",
                        esc(tex.trim())
                    )),
                    None => out.push_str(&format!("<p>{}</p>\n", inline_html(body, &mut notes))),
                }
            }
            BlockKind::Paragraph => {
                out.push_str(&format!("<p>{}</p>\n", inline_html(body, &mut notes)))
            }
            BlockKind::Heading { level } => {
                let id = headings
                    .iter()
                    .position(|(_, h)| *h == inline_html(body, &mut Vec::new()))
                    .unwrap_or(0);
                out.push_str(&format!(
                    "<h{level} id=\"h{id}\">{}</h{level}>\n",
                    inline_html(body, &mut notes)
                ))
            }
            BlockKind::Quote => {
                if !quote {
                    out.push_str("<blockquote>\n");
                    quote = true;
                }
                out.push_str(&format!("<p>{}</p>\n", inline_html(body, &mut notes)));
            }
            BlockKind::ListItem { ordered, indent } => {
                while lists.last().is_some_and(|&(_, i)| i > *indent) {
                    let keep = lists.len() - 1;
                    close_lists(&mut out, &mut lists, keep);
                }
                match lists.last() {
                    Some(&(o, i)) if i == *indent && o == *ordered => out.push_str("</li>\n<li>"),
                    Some(&(_, i)) if i == *indent => {
                        let keep = lists.len() - 1;
                        close_lists(&mut out, &mut lists, keep);
                        out.push_str(if *ordered { "<ol>\n<li>" } else { "<ul>\n<li>" });
                        lists.push((*ordered, *indent));
                    }
                    _ => {
                        out.push_str(if *ordered { "<ol>\n<li>" } else { "<ul>\n<li>" });
                        lists.push((*ordered, *indent));
                    }
                }
                out.push_str(&inline_html(body, &mut notes));
            }
            BlockKind::Divider => out.push_str("<hr>\n"),
            BlockKind::TableRow | BlockKind::TableSep => {
                let (tb, j) = collect_table(src, &blocks, idx);
                next = j;
                out.push_str("<table>\n");
                if let Some(c) = tb.caption {
                    out.push_str(&format!(
                        "<caption>{}</caption>\n",
                        inline_html(c, &mut notes)
                    ));
                }
                if let Some(h) = &tb.head {
                    out.push_str("<thead><tr>");
                    for (k, c) in h.iter().enumerate() {
                        out.push_str(&format!(
                            "<th{}>{}</th>",
                            align_attr(tb.aligns.get(k)),
                            inline_html(c, &mut notes)
                        ));
                    }
                    out.push_str("</tr></thead>\n");
                }
                out.push_str("<tbody>\n");
                for r in &tb.rows {
                    out.push_str("<tr>");
                    for (k, c) in r.iter().enumerate() {
                        out.push_str(&format!(
                            "<td{}>{}</td>",
                            align_attr(tb.aligns.get(k)),
                            inline_html(c, &mut notes)
                        ));
                    }
                    out.push_str("</tr>\n");
                }
                out.push_str("</tbody></table>\n");
            }
            BlockKind::CodeFence { lang } => {
                in_code = true;
                if lang.is_empty() {
                    out.push_str("<pre><code>");
                } else {
                    out.push_str(&format!("<pre><code class=\"language-{}\">", esc(lang)));
                }
            }
            BlockKind::Code => {
                out.push_str(&esc(&src[b.start..b.end]));
                out.push('\n');
            }
            BlockKind::CodeFenceEnd => {
                in_code = false;
                out.push_str("</code></pre>\n");
            }
            BlockKind::RawBlock => {
                out.push_str(body);
                out.push('\n');
            }
            BlockKind::Toc => {
                out.push_str("<nav class=\"toc\"><ul>\n");
                for (i, (level, h)) in headings.iter().enumerate() {
                    out.push_str(&format!(
                        "<li class=\"toc-{level}\"><a href=\"#h{i}\">{h}</a></li>\n"
                    ));
                }
                out.push_str("</ul></nav>\n");
            }
        }
    }
    close_lists(&mut out, &mut lists, 0);
    if quote {
        out.push_str("</blockquote>\n");
    }
    if in_code {
        out.push_str("</code></pre>\n");
    }
    if !notes.is_empty() {
        out.push_str("<section class=\"footnotes\"><ol>\n");
        for (i, n) in notes.iter().enumerate() {
            let k = i + 1;
            out.push_str(&format!(
                "<li id=\"fn{k}\">{n} <a href=\"#fnref{k}\">↩</a></li>\n"
            ));
        }
        out.push_str("</ol></section>\n");
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    const SRC: &str = "# 1장 <바다>\n\n파도가 **친다** ::표시:: ||지울 글|| ++메모++ {파도}{>>다시<<}^[출처 A]\n%% 코멘트 블록\n- 하나\n  - 안쪽\n- 둘\n1. 첫째\n\n> 인용\n----\n[링크](https://a.b) ![그림](a.png \"캡션\")";

    fn opt() -> Options<'static> {
        Options {
            title: "제목",
            css: None,
        }
    }

    #[test]
    fn headings_without_space() {
        let h = to_html("#제목 하나\n##둘");
        assert!(h.contains("<h1") && h.contains("제목 하나</h1>"), "{h}");
        assert!(h.contains("<h2") && h.contains("둘</h2>"), "{h}");
        let m = export(&["##둘"], Format::Markdown, &opt());
        assert!(m.starts_with("## 둘"), "{m}");
    }

    #[test]
    fn revisions_export_accepted() {
        let h = to_html("가{++나++}{--다--}라");
        assert!(h.contains("<p>가나라</p>"), "{h}");
        let m = export(&["가{++나++}{--다--}라"], Format::Markdown, &opt());
        assert!(m.contains("가나라"), "{m}");
    }

    #[test]
    fn image_size_and_align() {
        let h = to_html("![고양이](a.png \"w=50 a=center\")");
        assert!(h.contains("style=\"width:50%\""), "{h}");
        assert!(h.contains("text-align:center"), "{h}");
        let h = to_html("![고양이](a.png \"w=30 a=right 우리 집 고양이\")");
        assert!(h.contains("<figcaption>우리 집 고양이</figcaption>"), "{h}");
        assert!(h.contains("<figure style=\"text-align:right\">"), "{h}");
        // 설명만 있으면 그대로
        let h = to_html("![고양이](a.png \"우리 집\")");
        assert!(
            h.contains(
                "<figure><img src=\"a.png\" alt=\"고양이\"><figcaption>우리 집</figcaption>"
            ),
            "{h}"
        );
        assert_eq!(image_look(Some("w=500")).0.w, Some(100));
        // 글 두르기: 왼쪽·오른쪽 작은 그림은 float, 가운데+양옆(both)은 가운데
        let h = to_html("![](a.png \"w=40 a=right\")");
        assert!(h.contains("width:40%;float:right"), "{h}");
        let h = to_html("![](a.png \"w=40\")");
        assert!(h.contains("width:40%;float:left"), "{h}");
        assert_eq!(image_look(Some("w=30 a=both")).0.a, Some("center"));
        assert_eq!(image_look(Some("w=30 a=both")).1, None);
    }

    #[test]
    fn display_math() {
        let h = to_html("$$\nx^2\ny\n$$\n\n$$a+b$$\n\n끝");
        assert!(
            h.contains("<div class=\"math display\">\\[x^2\ny\\]</div>"),
            "{h}"
        );
        assert!(h.contains("<div class=\"math display\">\\[a+b\\]</div>"));
        assert!(h.contains("<p>끝</p>"));
    }

    #[test]
    fn tables_export() {
        let s = "| 이름 | 나이 |\n|:--|--:|\n| **가** | 3 |\n\n끝";
        let h = export(&[s], Format::Html, &opt());
        assert!(h.contains("<thead><tr><th style=\"text-align:left\">이름</th><th style=\"text-align:right\">나이</th></tr></thead>"));
        assert!(h.contains("<td style=\"text-align:left\"><strong>가</strong></td>"));
        assert!(h.contains("</table>\n<p>끝</p>"));
        let c = to_html("| 가 | 나 |\n|---|---|\n| 1 | 2 |\n: 표 1. **숫자** 모음\n\n끝");
        assert!(
            c.contains("<table>\n<caption>표 1. <strong>숫자</strong> 모음</caption>"),
            "{c}"
        );
        assert!(!c.contains("<p>: "));
        // 표에서 떨어진 `: ` 줄은 그냥 문단
        assert!(to_html("글\n: 그냥").contains("<p>: 그냥</p>"));
        let tx = export(&[s], Format::Text, &opt());
        assert!(tx.starts_with("이름\t나이\n가\t3"));
        assert!(export(&[s], Format::Markdown, &opt()).contains("|:--|--:|"));
        let d = crate::docx(&[s], "표", &crate::default_style());
        let mut z = zip::ZipArchive::new(std::io::Cursor::new(&d[..])).unwrap();
        let mut x = String::new();
        std::io::Read::read_to_string(&mut z.by_name("word/document.xml").unwrap(), &mut x)
            .unwrap();
        assert!(x.contains("<w:tbl>") && x.contains("<w:tblHeader/>"));
    }

    #[test]
    fn internal_links_become_text() {
        let s = "[가로](geulbang://sheet/abc) [밖](https://x.y)";
        let h = export(&[s], Format::Html, &opt());
        assert!(!h.contains("geulbang://") && h.contains("가로") && h.contains("https://x.y"));
        let m = export(&[s], Format::Markdown, &opt());
        assert!(m.starts_with("가로 [밖](https://x.y)"));
    }

    #[test]
    fn image_paths_absolute() {
        let s = absolutize_images(
            "![a](media/x%20y.png \"캡\") ![b](/abs.png) ![c](https://w/z.png)\n둘",
            "/lib/s.gbsheet",
        );
        assert_eq!(
            s,
            "![a](/lib/s.gbsheet/media/x y.png \"캡\") ![b](/abs.png) ![c](https://w/z.png)\n둘"
        );
    }

    #[test]
    fn html_structure() {
        let h = export(&[SRC], Format::Html, &opt());
        assert!(h.contains("<h1 id=\"h0\">1장 &lt;바다&gt;</h1>"));
        assert!(h.contains("<strong>친다</strong>") && h.contains("<mark>표시</mark>"));
        assert!(
            !h.contains("지울 글")
                && !h.contains("메모")
                && !h.contains("코멘트 블록")
                && !h.contains("다시")
        );
        assert!(h.contains("파도<sup id=\"fnref1\">"));
        assert!(h.contains("<ul>\n<li>하나<ul>\n<li>안쪽</li></ul>\n</li>\n<li>둘</li></ul>\n<ol>\n<li>첫째</li></ol>"), "{h}");
        assert!(h.contains("<blockquote>\n<p>인용</p>\n</blockquote>") && h.contains("<hr>"));
        assert!(h.contains("<a href=\"https://a.b\">링크</a>"));
        assert!(h.contains(
            "<figure><img src=\"a.png\" alt=\"그림\"><figcaption>캡션</figcaption></figure>"
        ));
        assert!(h.contains("<li id=\"fn1\">출처 A"));
        let doc = export(&[SRC], Format::HtmlDocument, &opt());
        assert!(doc.starts_with("<!doctype html>") && doc.contains("<title>제목</title>"));
    }

    #[test]
    fn markdown_and_text() {
        let m = export(&[SRC], Format::Markdown, &opt());
        assert!(m.contains("파도가 **친다** ==표시==") && m.contains("파도[^1]"));
        assert!(!m.contains("지울 글") && !m.contains("%%"));
        assert!(m.trim_end().ends_with("[^1]: 출처 A"));
        let t = export(&[SRC], Format::Text, &opt());
        assert!(t.contains("파도가 친다 표시") && t.contains("• 하나") && t.contains("  • 안쪽"));
        assert!(t.contains("* * *") && !t.contains("**"));
    }

    #[test]
    fn toc_and_code_and_multi_sheets() {
        let h = export(
            &["(toc)\n# 가\n## 나", "```rust\nlet a = 1 < 2;\n```"],
            Format::Html,
            &opt(),
        );
        assert!(
            h.contains("<li class=\"toc-1\"><a href=\"#h0\">가</a></li>")
                && h.contains("<li class=\"toc-2\"><a href=\"#h1\">나</a></li>")
        );
        assert!(h.contains("<pre><code class=\"language-rust\">let a = 1 &lt; 2;\n</code></pre>"));
    }
}
