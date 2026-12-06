//! 내보내기 스타일 — 글꼴·크기·줄 간격·들여쓰기·맞춤·여백. 같은 스타일이 PDF·HTML·ePub(CSS)과 DOCX(Word 서식)에 함께 쓰인다.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Font {
    Serif,
    Sans,
    Mono,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportStyle {
    pub id: String,
    pub name: String,
    pub font: Font,
    /// 본문 글자 크기 (pt)
    pub size: f32,
    /// 줄 간격 (글자 크기의 배수)
    pub line_height: f32,
    /// 문단 사이 (em)
    pub para_gap: f32,
    /// 첫 줄 들여쓰기 (em)
    pub indent: f32,
    /// 양쪽 맞춤
    pub justify: bool,
    /// 제목 가운데
    pub center_headings: bool,
    /// 쪽 여백 (mm, PDF·Word)
    pub margin: u32,
    /// 기본 스타일인가 (고칠 때는 사본을 만든다)
    #[serde(default)]
    pub builtin: bool,
    /// 용지: A4 · A5 · B5 · letter (PDF·Word)
    #[serde(default = "a4")]
    pub paper: String,
    /// 머리글 ({제목}·{저자}는 바뀜, 비면 없음)
    #[serde(default)]
    pub header: String,
    /// 쪽 번호 (아래 가운데)
    #[serde(default)]
    pub page_numbers: bool,
    /// 양면 인쇄 (안쪽 여백을 더 넓게, 왼쪽·오른쪽 쪽이 거울처럼)
    #[serde(default)]
    pub mirror: bool,
    /// 낱말 끊기 (영문 등 줄 끝에서 하이픈으로 나눔, Ulysses ‘하이픈 넣기’)
    #[serde(default)]
    pub hyphenate: bool,
}

fn a4() -> String {
    "A4".into()
}

/// 용지 크기 (mm)
pub fn paper_mm(paper: &str) -> (f32, f32) {
    match paper.to_ascii_lowercase().as_str() {
        "a5" => (148.0, 210.0),
        "b5" => (176.0, 250.0),
        "letter" => (215.9, 279.4),
        _ => (210.0, 297.0),
    }
}

fn css_str(s: &str) -> String {
    s.replace('\\', "\\\\")
        .replace('"', "\\\"")
        .replace('\n', " ")
}

/// 쪽 꾸밈 CSS (paged.js가 쪽을 나눌 때 씀) — 용지·여백·머리글·쪽 번호·양면
pub fn page_css(s: &ExportStyle, title: &str, author: &str) -> String {
    let (w, h) = paper_mm(&s.paper);
    let m = s.margin;
    let header = s.header.replace("{제목}", title).replace("{저자}", author);
    let mut out = format!("@page{{size:{w}mm {h}mm;margin:{m}mm;");
    if !header.trim().is_empty() {
        out.push_str(&format!(
            "@top-center{{content:\"{}\";font-size:8.5pt;color:#888}}",
            css_str(header.trim())
        ));
    }
    if s.page_numbers {
        out.push_str("@bottom-center{content:counter(page);font-size:9pt;color:#777}");
    }
    out.push('}');
    // 첫 쪽에는 머리글을 넣지 않는다
    out.push_str("@page:first{@top-center{content:none}}");
    if s.mirror {
        let inner = m + 8;
        out.push_str(&format!(
            "@page:left{{margin-left:{m}mm;margin-right:{inner}mm}}@page:right{{margin-left:{inner}mm;margin-right:{m}mm}}"
        ));
    }
    out
}

impl ExportStyle {
    #[allow(clippy::too_many_arguments)]
    fn preset(
        id: &str,
        name: &str,
        font: Font,
        size: f32,
        lh: f32,
        gap: f32,
        indent: f32,
        justify: bool,
        center: bool,
        margin: u32,
    ) -> Self {
        ExportStyle {
            id: id.into(),
            name: name.into(),
            font,
            size,
            line_height: lh,
            para_gap: gap,
            indent,
            justify,
            center_headings: center,
            margin,
            builtin: true,
            paper: a4(),
            header: String::new(),
            page_numbers: false,
            mirror: false,
            hyphenate: false,
        }
    }
}

/// 기본 스타일들 (첫 번째가 기본값)
pub fn presets() -> Vec<ExportStyle> {
    vec![
        ExportStyle::preset(
            "builtin:serif",
            "기본 명조",
            Font::Serif,
            11.0,
            1.85,
            0.7,
            0.0,
            false,
            false,
            25,
        ),
        ExportStyle::preset(
            "builtin:sans",
            "깔끔한 고딕",
            Font::Sans,
            // Ulysses 기본 PDF 스타일을 재서 맞춤: 고딕 11.5pt, 줄 간격 약 2배, 여백 25mm
            11.5,
            2.1,
            0.6,
            0.0,
            false,
            false,
            25,
        ),
        ExportStyle::preset(
            "builtin:book",
            "책",
            Font::Serif,
            10.5,
            1.8,
            0.0,
            1.0,
            true,
            true,
            22,
        ),
        ExportStyle::preset(
            "builtin:review",
            "검토용 (넓은 줄)",
            Font::Serif,
            12.0,
            2.3,
            0.6,
            0.0,
            false,
            false,
            30,
        ),
        ExportStyle::preset(
            "builtin:mono",
            "타자기",
            Font::Mono,
            10.5,
            1.7,
            0.9,
            0.0,
            false,
            false,
            25,
        ),
    ]
}

pub fn default_style() -> ExportStyle {
    presets().remove(0)
}

fn family(f: Font) -> &'static str {
    match f {
        Font::Serif => "'Noto Serif KR','AppleMyungjo','Batang',serif",
        Font::Sans => "'Apple SD Gothic Neo','Noto Sans KR','Malgun Gothic',sans-serif",
        Font::Mono => "'D2Coding','Menlo','Consolas',monospace",
    }
}

/// Word 글꼴 (라틴, 한글)
pub(crate) fn word_fonts(f: Font) -> (&'static str, &'static str) {
    match f {
        Font::Serif => ("Georgia", "AppleMyungjo"),
        Font::Sans => ("Helvetica Neue", "Apple SD Gothic Neo"),
        Font::Mono => ("Menlo", "D2Coding"),
    }
}

/// 본문 꾸밈 CSS. `scope`는 선택자 앞에 붙일 것 (예: `#print-root`), 비면 문서 전체
pub fn css(s: &ExportStyle, scope: &str) -> String {
    let sc = |sel: &str| -> String {
        if scope.is_empty() {
            sel.to_string()
        } else {
            sel.split(',')
                .map(|x| format!("{scope} {}", x.trim()))
                .collect::<Vec<_>>()
                .join(",")
        }
    };
    let root = if scope.is_empty() {
        "body".to_string()
    } else {
        scope.to_string()
    };
    let align = if s.justify {
        "justify;text-justify:inter-character"
    } else {
        "left"
    };
    let head_align = if s.center_headings { "center" } else { "left" };
    let hyph = if s.hyphenate {
        "auto;-webkit-hyphens:auto"
    } else {
        "manual"
    };
    let indent = if s.indent > 0.0 {
        format!("{}em", s.indent)
    } else {
        "0".into()
    };
    format!(
        "{root}{{font-family:{fam};font-size:{size}pt;line-height:{lh};color:#000;word-break:keep-all;text-align:{align};hyphens:{hyph}}}\
    {p}{{margin:0 0 {gap}em;text-indent:{indent};orphans:2;widows:2}}\
    {h}{{line-height:1.3;font-weight:700;color:#000;text-align:{head_align};text-indent:0;break-after:avoid}}\
    {h1}{{font-size:2.6em;margin:0 0 1em}}{h2}{{font-size:2em;margin:1.6em 0 .6em}}{h3}{{font-size:1.4em;margin:1.4em 0 .5em}}\
    {li}{{text-indent:0}}{bq}{{margin:1em 0 1em .5em;padding-left:1em;border-left:2px solid #bbb;color:#444}}{bqp}{{text-indent:0}}\
    {mark}{{background:#fff3a0}}{img}{{max-width:100%}}{fig}{{margin:1.2em 0;text-align:center;text-indent:0}}{cap}{{font-size:.85em;color:#555}}\
    {hr}{{border:0;border-top:1px solid #ccc;margin:1.8em 0}}{pre}{{white-space:pre-wrap;font:.85em/1.5 Menlo,monospace;background:#f5f5f5;padding:.8em;text-align:left}}\
    {table}{{border-collapse:collapse;width:100%;margin:1em 0;font-size:.92em}}{caption}{{caption-side:bottom;font-size:.85em;color:#555;font-style:italic;padding-top:.4em;text-indent:0;text-align:center}}{cell}{{border:1px solid #bbb;padding:.3em .55em;vertical-align:top;text-indent:0;text-align:left}}{th}{{background:#f2f2f2}}\
    {fn}{{font-size:.85em;border-top:1px solid #ccc;margin-top:2.5em;padding-top:.5em}}",
        fam = family(s.font),
        size = s.size,
        lh = s.line_height,
        gap = s.para_gap,
        p = sc("p"),
        h = sc("h1,h2,h3,h4,h5,h6"),
        h1 = sc("h1"),
        h2 = sc("h2"),
        h3 = sc("h3"),
        li = sc("li"),
        bq = sc("blockquote"),
        bqp = sc("blockquote p"),
        mark = sc("mark"),
        img = sc("img"),
        fig = sc("figure"),
        cap = sc("figcaption"),
        hr = sc("hr"),
        pre = sc("pre"),
        table = sc("table"),
        caption = sc("caption"),
        cell = sc("th,td"),
        th = sc("th"),
        fn = sc(".footnotes"),
    )
}

/// HTML 문서용 CSS (화면에서 읽기 좋게 가운데 단)
pub fn document_css(s: &ExportStyle) -> String {
    format!(
        "body{{max-width:40em;margin:3em auto;padding:0 1em}}{}@page{{margin:{m}mm}}",
        css(s, ""),
        m = s.margin
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn presets_and_css() {
        let p = presets();
        assert_eq!(p.len(), 5);
        assert!(p.iter().all(|s| s.builtin && s.id.starts_with("builtin:")));
        let book = p.iter().find(|s| s.id == "builtin:book").unwrap();
        let c = css(book, "#print-root");
        assert!(c.contains("#print-root p{margin:0 0 0em;text-indent:1em"));
        assert!(c.contains("text-align:justify"));
        assert!(c.contains("#print-root h1,#print-root h2"));
        let d = document_css(&default_style());
        assert!(d.starts_with("body{max-width:40em") && d.contains("font-size:11pt"));
        let j = serde_json::to_string(book).unwrap();
        assert!(j.contains("\"lineHeight\":1.8") && j.contains("\"centerHeadings\":true"));
    }
}
