//! DOCX 내보내기 — Word·Pages·한글에서 열리는 문서. 제목·인용·목록·코드·하이라이트·링크·그림·각주를 살린다.
//! 코멘트·지울 표시는 다른 형식과 같이 뺀다.

use crate::{collect_table, is_internal, split_image, unescape_path};
use geulbang_markup::Align;
use geulbang_markup::{parse_blocks, parse_inline, BlockKind, InlineKind};
use std::io::{Cursor, Write};
use zip::write::SimpleFileOptions;

const W_NS: &str = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const R_NS: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const REL_HYPERLINK: &str =
    "http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink";
const REL_IMAGE: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image";
/// 본문 폭 최대 (A4, 여백 2.5cm 안쪽 ≈ 16cm)
const MAX_CX: u64 = 5_760_000;

fn x(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

#[derive(Default, Clone, Copy)]
struct Look {
    b: bool,
    i: bool,
    mark: bool,
    code: bool,
    link: bool,
}

#[derive(Default)]
struct Doc {
    body: String,
    /// (id, 종류, 대상, 바깥 주소인가)
    rels: Vec<(String, &'static str, String, bool)>,
    media: Vec<(String, Vec<u8>)>,
    notes: Vec<String>,
    pics: u32,
}

impl Doc {
    fn rel(&mut self, kind: &'static str, target: String, external: bool) -> String {
        let id = format!("rId{}", self.rels.len() + 10);
        self.rels.push((id.clone(), kind, target, external));
        id
    }

    fn run(text: &str, l: Look) -> String {
        if text.is_empty() {
            return String::new();
        }
        let mut pr = String::new();
        if l.link {
            pr.push_str("<w:rStyle w:val=\"Hyperlink\"/>");
        }
        if l.code {
            pr.push_str("<w:rFonts w:ascii=\"Menlo\" w:hAnsi=\"Menlo\"/><w:sz w:val=\"19\"/>");
        }
        if l.b {
            pr.push_str("<w:b/>");
        }
        if l.i {
            pr.push_str("<w:i/>");
        }
        if l.mark {
            pr.push_str("<w:highlight w:val=\"yellow\"/>");
        }
        let pr = if pr.is_empty() {
            String::new()
        } else {
            format!("<w:rPr>{pr}</w:rPr>")
        };
        format!(
            "<w:r>{pr}<w:t xml:space=\"preserve\">{}</w:t></w:r>",
            x(text)
        )
    }

    /// 그림 넣기 (읽을 수 없으면 None). `width`는 행 폭의 %
    fn picture(&mut self, path: &str, alt: &str, width: Option<u32>) -> Option<String> {
        let bytes = std::fs::read(path).ok()?;
        let size = imagesize::blob_size(&bytes).ok()?;
        let ext = match imagesize::image_type(&bytes).ok()? {
            imagesize::ImageType::Png => "png",
            imagesize::ImageType::Jpeg => "jpeg",
            imagesize::ImageType::Gif => "gif",
            imagesize::ImageType::Bmp => "bmp",
            _ => return None,
        };
        self.pics += 1;
        let n = self.pics;
        let name = format!("image{n}.{ext}");
        self.media.push((name.clone(), bytes));
        let rid = self.rel(REL_IMAGE, format!("media/{name}"), false);
        let (mut cx, mut cy) = (size.width as u64 * 9525, size.height as u64 * 9525);
        // 본문에서 고른 크기(행 폭의 %)가 있으면 그 크기로
        let max = width.map(|w| MAX_CX * w as u64 / 100);
        if let Some(m) = max {
            cy = cy * m / cx.max(1);
            cx = m;
        } else if cx > MAX_CX {
            cy = cy * MAX_CX / cx;
            cx = MAX_CX;
        }
        Some(format!(
            "<w:r><w:drawing><wp:inline distT=\"0\" distB=\"0\" distL=\"0\" distR=\"0\"><wp:extent cx=\"{cx}\" cy=\"{cy}\"/><wp:docPr id=\"{n}\" name=\"그림 {n}\" descr=\"{alt}\"/><a:graphic xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\"><a:graphicData uri=\"http://schemas.openxmlformats.org/drawingml/2006/picture\"><pic:pic xmlns:pic=\"http://schemas.openxmlformats.org/drawingml/2006/picture\"><pic:nvPicPr><pic:cNvPr id=\"{n}\" name=\"{name}\"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed=\"{rid}\"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"{cx}\" cy=\"{cy}\"/></a:xfrm><a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>",
            alt = x(alt)
        ))
    }

    /// 한 줄의 글자 마크업 → 런들. `in_note`면 링크·각주·그림 없이 글만.
    fn runs(&mut self, line: &str, l: Look, in_note: bool) -> String {
        let mut out = String::new();
        let mut pos = 0;
        for m in parse_inline(line) {
            out.push_str(&Self::run(&line[pos..m.start], l));
            let text = &line[m.text_start..m.text_end];
            let extra = m.extra.map(|(a, b)| &line[a..b]).unwrap_or("");
            match m.kind {
                InlineKind::Delete | InlineKind::Comment | InlineKind::Deletion => {}
                // 수정 모드의 넣은 글은 받은 것으로
                InlineKind::Insertion => out.push_str(&self.runs(text, l, in_note)),
                InlineKind::Raw => out.push_str(&Self::run(text, l)),
                // 수식은 Word 수식(OMML)으로
                InlineKind::Math => out.push_str(&crate::omml::omath(text)),
                InlineKind::Strong => {
                    let r = self.runs(text, Look { b: true, ..l }, in_note);
                    out.push_str(&r)
                }
                InlineKind::Emphasis => {
                    let r = self.runs(text, Look { i: true, ..l }, in_note);
                    out.push_str(&r)
                }
                InlineKind::Mark => {
                    let r = self.runs(text, Look { mark: true, ..l }, in_note);
                    out.push_str(&r)
                }
                InlineKind::Annotation => {
                    let r = self.runs(text, l, in_note);
                    out.push_str(&r)
                }
                InlineKind::Code => out.push_str(&Self::run(text, Look { code: true, ..l })),
                InlineKind::Link
                    if in_note
                        || extra.is_empty()
                        || !extra.contains(':')
                        || is_internal(extra) =>
                {
                    let r = self.runs(text, l, in_note);
                    out.push_str(&r)
                }
                InlineKind::Link => {
                    let rid = self.rel(REL_HYPERLINK, extra.to_string(), true);
                    let inner = self.runs(text, Look { link: true, ..l }, in_note);
                    out.push_str(&format!(
                        "<w:hyperlink r:id=\"{rid}\">{inner}</w:hyperlink>"
                    ));
                }
                InlineKind::Image => {
                    let (src, cap) = split_image(extra);
                    let (look, cap) = crate::image_look(cap);
                    let pic = if in_note {
                        None
                    } else {
                        self.picture(&unescape_path(src), text, look.w)
                    };
                    match pic {
                        Some(p) => {
                            out.push_str(&p);
                            if let Some(c) = cap {
                                out.push_str("<w:r><w:br/></w:r>");
                                out.push_str(&Self::run(c, Look { i: true, ..l }));
                            }
                        }
                        None => out.push_str(&Self::run(&format!("[그림: {text}]"), l)),
                    }
                }
                InlineKind::Footnote if in_note => {}
                InlineKind::Footnote => {
                    let inner = self.runs(text, Look::default(), true);
                    self.notes.push(inner);
                    let id = self.notes.len();
                    out.push_str(&format!("<w:r><w:rPr><w:rStyle w:val=\"FootnoteReference\"/></w:rPr><w:footnoteReference w:id=\"{id}\"/></w:r>"));
                }
            }
            pos = m.end;
        }
        out.push_str(&Self::run(&line[pos..], l));
        out
    }

    fn para(&mut self, style: Option<&str>, extra_pr: &str, content: &str) {
        let st = style
            .map(|s| format!("<w:pStyle w:val=\"{s}\"/>"))
            .unwrap_or_default();
        self.body.push_str(&format!(
            "<w:p><w:pPr>{st}{extra_pr}</w:pPr>{content}</w:p>"
        ));
    }
}

/// 시트들(순서대로) → .docx 바이트
pub fn docx(sheets: &[&str], title: &str, style: &crate::ExportStyle) -> Vec<u8> {
    let src = sheets.join("\n\n");
    let mut d = Doc::default();
    let blocks = parse_blocks(&src);
    let mut next = 0;
    for (idx, b) in blocks.iter().enumerate() {
        if idx < next {
            continue;
        }
        let body = &src[b.content_start..b.end];
        match b.kind {
            BlockKind::TableRow | BlockKind::TableSep => {
                let (tb, j) = collect_table(&src, &blocks, idx);
                next = j;
                let cols = tb
                    .head
                    .iter()
                    .chain(tb.rows.iter())
                    .map(Vec::len)
                    .max()
                    .unwrap_or(1)
                    .max(1);
                let w = 9000 / cols;
                let mut x = String::from("<w:tbl><w:tblPr><w:tblStyle w:val=\"Table\"/><w:tblW w:w=\"5000\" w:type=\"pct\"/><w:tblBorders><w:top w:val=\"single\" w:sz=\"4\" w:color=\"BBBBBB\"/><w:left w:val=\"single\" w:sz=\"4\" w:color=\"BBBBBB\"/><w:bottom w:val=\"single\" w:sz=\"4\" w:color=\"BBBBBB\"/><w:right w:val=\"single\" w:sz=\"4\" w:color=\"BBBBBB\"/><w:insideH w:val=\"single\" w:sz=\"4\" w:color=\"BBBBBB\"/><w:insideV w:val=\"single\" w:sz=\"4\" w:color=\"BBBBBB\"/></w:tblBorders><w:tblCellMar><w:left w:w=\"100\" w:type=\"dxa\"/><w:right w:w=\"100\" w:type=\"dxa\"/></w:tblCellMar></w:tblPr><w:tblGrid>");
                for _ in 0..cols {
                    x.push_str(&format!("<w:gridCol w:w=\"{w}\"/>"));
                }
                x.push_str("</w:tblGrid>");
                let rows: Vec<(bool, &Vec<&str>)> = tb
                    .head
                    .iter()
                    .map(|h| (true, h))
                    .chain(tb.rows.iter().map(|r| (false, r)))
                    .collect();
                for (head, r) in rows {
                    x.push_str("<w:tr>");
                    if head {
                        x.push_str("<w:trPr><w:tblHeader/></w:trPr>");
                    }
                    for k in 0..cols {
                        let c = r.get(k).copied().unwrap_or("");
                        let jc = match tb.aligns.get(k) {
                            Some(Align::Center) => "<w:jc w:val=\"center\"/>",
                            Some(Align::Right) => "<w:jc w:val=\"right\"/>",
                            _ => "",
                        };
                        let shade = if head {
                            "<w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"F3F3F3\"/>"
                        } else {
                            ""
                        };
                        let runs = d.runs(
                            c,
                            Look {
                                b: head,
                                ..Look::default()
                            },
                            false,
                        );
                        x.push_str(&format!("<w:tc><w:tcPr><w:tcW w:w=\"{w}\" w:type=\"dxa\"/>{shade}</w:tcPr><w:p><w:pPr><w:spacing w:after=\"0\"/>{jc}</w:pPr>{runs}</w:p></w:tc>"));
                    }
                    x.push_str("</w:tr>");
                }
                x.push_str("</w:tbl>");
                d.body.push_str(&x);
                // 표 제목: 표 아래 가운데, 작게·기울여
                match tb.caption {
                    Some(c) => {
                        let r = d.runs(
                            c,
                            Look {
                                i: true,
                                ..Look::default()
                            },
                            false,
                        );
                        d.para(
                            None,
                            "<w:jc w:val=\"center\"/><w:spacing w:before=\"60\" w:after=\"240\"/>",
                            &r,
                        );
                    }
                    None => d.body.push_str("<w:p/>"),
                }
            }
            BlockKind::Empty
            | BlockKind::CommentBlock
            | BlockKind::CodeFence { .. }
            | BlockKind::CodeFenceEnd
            | BlockKind::Toc => {}
            // $$ … $$ 수식 덩어리 (한 줄 또는 여러 줄) → 가운데 Word 수식
            BlockKind::Paragraph
                if body.trim().starts_with("$$") && {
                    let t = body.trim();
                    (t.len() > 4 && t.ends_with("$$")) || t == "$$"
                } =>
            {
                let t = body.trim();
                let tex = if t.len() > 4 && t.ends_with("$$") {
                    Some(t[2..t.len() - 2].to_string())
                } else {
                    blocks[idx + 1..]
                        .iter()
                        .position(|x| src[x.start..x.end].trim() == "$$")
                        .map(|k| {
                            next = idx + 1 + k + 1;
                            src[blocks[idx + 1].start
                                ..blocks[idx + k].end.max(blocks[idx + 1].start)]
                                .to_string()
                        })
                };
                match tex {
                    Some(tex) => d.para(
                        None,
                        "<w:jc w:val=\"center\"/>",
                        &crate::omml::omath_para(tex.trim()),
                    ),
                    None => {
                        let r = d.runs(body, Look::default(), false);
                        d.para(None, "", &r)
                    }
                }
            }
            BlockKind::Paragraph => {
                let r = d.runs(body, Look::default(), false);
                // 그림만 있는 문단은 본문에서 고른 위치(왼쪽·가운데·오른쪽)로
                let pr = image_align(body)
                    .map(|a| format!("<w:ind w:firstLine=\"0\"/><w:jc w:val=\"{a}\"/>"))
                    .unwrap_or_default();
                d.para(None, &pr, &r)
            }
            BlockKind::Heading { level } => {
                let r = d.runs(body, Look::default(), false);
                d.para(Some(&format!("Heading{}", level.clamp(1, 6))), "", &r)
            }
            BlockKind::Quote => {
                let r = d.runs(body, Look::default(), false);
                d.para(Some("Quote"), "", &r)
            }
            BlockKind::ListItem { ordered, indent } => {
                let mark = if ordered {
                    src[b.start..b.content_start].trim().to_string()
                } else {
                    "•".to_string()
                };
                let left = 420 + u32::from(indent) * 210;
                let r = d.runs(body, Look::default(), false);
                let content = format!("{}{}", Doc::run(&format!("{mark}\t"), Look::default()), r);
                d.para(
                    Some("ListParagraph"),
                    &format!("<w:tabs><w:tab w:val=\"left\" w:pos=\"{left}\"/></w:tabs><w:ind w:left=\"{left}\" w:hanging=\"300\"/>"),
                    &content,
                );
            }
            BlockKind::Divider => d.para(
                None,
                "<w:jc w:val=\"center\"/>",
                &Doc::run("* * *", Look::default()),
            ),
            BlockKind::Code => d.para(
                Some("Code"),
                "",
                &Doc::run(&src[b.start..b.end], Look::default()),
            ),
            BlockKind::RawBlock => d.para(None, "", &Doc::run(body, Look::default())),
        }
    }
    pack(d, title, style)
}

fn pack(d: Doc, title: &str, style: &crate::ExportStyle) -> Vec<u8> {
    let margin = (style.margin as f32 * 56.7).round() as u32;
    let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let opt = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    let mut put = |name: &str, data: &[u8]| {
        zip.start_file(name, opt).expect("zip");
        zip.write_all(data).expect("zip");
    };
    put("_rels/.rels", ROOT_RELS.as_bytes());
    put(
        "docProps/core.xml",
        format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><cp:coreProperties xmlns:cp=\"http://schemas.openxmlformats.org/package/2006/metadata/core-properties\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\"><dc:title>{}</dc:title><dc:language>ko-KR</dc:language></cp:coreProperties>", x(title)).as_bytes(),
    );
    let mut rels = String::from("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles\" Target=\"styles.xml\"/><Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes\" Target=\"footnotes.xml\"/><Relationship Id=\"rIdSet\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings\" Target=\"settings.xml\"/>");
    // 머리글·쪽 번호
    let header = style.header.replace("{제목}", title).replace("{저자}", "");
    let header = header.trim();
    let mut refs = String::new();
    let mut types = String::new();
    let hf = |tag: &str, inner: &str| {
        format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:{tag} xmlns:w=\"{W_NS}\" xmlns:r=\"{R_NS}\"><w:p><w:pPr><w:jc w:val=\"center\"/></w:pPr>{inner}</w:p></w:{tag}>")
    };
    let small = "<w:rPr><w:sz w:val=\"17\"/><w:color w:val=\"888888\"/></w:rPr>";
    if !header.is_empty() {
        rels.push_str("<Relationship Id=\"rIdHdr\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/header\" Target=\"header1.xml\"/>");
        refs.push_str("<w:headerReference w:type=\"default\" r:id=\"rIdHdr\"/>");
        types.push_str("<Override PartName=\"/word/header1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml\"/>");
        put(
            "word/header1.xml",
            hf(
                "hdr",
                &format!(
                    "<w:r>{small}<w:t xml:space=\"preserve\">{}</w:t></w:r>",
                    x(header)
                ),
            )
            .as_bytes(),
        );
    }
    if style.page_numbers {
        rels.push_str("<Relationship Id=\"rIdFtr\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer\" Target=\"footer1.xml\"/>");
        refs.push_str("<w:footerReference w:type=\"default\" r:id=\"rIdFtr\"/>");
        types.push_str("<Override PartName=\"/word/footer1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml\"/>");
        put("word/footer1.xml", hf("ftr", &format!("<w:r>{small}<w:fldChar w:fldCharType=\"begin\"/></w:r><w:r>{small}<w:instrText xml:space=\"preserve\"> PAGE </w:instrText></w:r><w:r>{small}<w:fldChar w:fldCharType=\"separate\"/></w:r><w:r>{small}<w:t>1</w:t></w:r><w:r>{small}<w:fldChar w:fldCharType=\"end\"/></w:r>")).as_bytes());
    }
    put("[Content_Types].xml", CONTENT_TYPES.replace("</Types>", &format!("{types}<Override PartName=\"/word/settings.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml\"/></Types>")).as_bytes());
    put("word/settings.xml", format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:settings xmlns:w=\"{W_NS}\">{}{}<w:defaultTabStop w:val=\"720\"/></w:settings>", if style.mirror { "<w:mirrorMargins/>" } else { "" }, if style.hyphenate { "<w:autoHyphenation/>" } else { "" }).as_bytes());
    let (pw, ph) = crate::style::paper_mm(&style.paper);
    let tw = |mm: f32| (mm * 56.7).round() as u32;
    let inner = if style.mirror {
        tw(style.margin as f32 + 8.0)
    } else {
        margin
    };
    for (id, kind, target, ext) in &d.rels {
        rels.push_str(&format!(
            "<Relationship Id=\"{id}\" Type=\"{kind}\" Target=\"{}\"{}/>",
            x(target),
            if *ext { " TargetMode=\"External\"" } else { "" }
        ));
    }
    rels.push_str("</Relationships>");
    put("word/_rels/document.xml.rels", rels.as_bytes());
    put(
        "word/document.xml",
        format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:document xmlns:w=\"{W_NS}\" xmlns:r=\"{R_NS}\" xmlns:m=\"{M}\" xmlns:wp=\"http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing\"><w:body>{}<w:sectPr>{refs}<w:pgSz w:w=\"{}\" w:h=\"{}\"/><w:pgMar w:top=\"{margin}\" w:right=\"{margin}\" w:bottom=\"{margin}\" w:left=\"{inner}\" w:header=\"851\" w:footer=\"992\" w:gutter=\"0\"/><w:titlePg w:val=\"0\"/></w:sectPr></w:body></w:document>", d.body, tw(pw), tw(ph), M = crate::omml::ns()).as_bytes(),
    );
    let mut notes = format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:footnotes xmlns:w=\"{W_NS}\" xmlns:r=\"{R_NS}\"><w:footnote w:type=\"separator\" w:id=\"-1\"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type=\"continuationSeparator\" w:id=\"0\"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>");
    for (i, n) in d.notes.iter().enumerate() {
        notes.push_str(&format!("<w:footnote w:id=\"{}\"><w:p><w:pPr><w:pStyle w:val=\"FootnoteText\"/></w:pPr><w:r><w:rPr><w:rStyle w:val=\"FootnoteReference\"/></w:rPr><w:footnoteRef/></w:r><w:r><w:t xml:space=\"preserve\"> </w:t></w:r>{n}</w:p></w:footnote>", i + 1));
    }
    notes.push_str("</w:footnotes>");
    put("word/footnotes.xml", notes.as_bytes());
    put("word/styles.xml", styles_xml(style).as_bytes());
    for (name, bytes) in &d.media {
        put(&format!("word/media/{name}"), bytes);
    }
    zip.finish().expect("zip").into_inner()
}

const CONTENT_TYPES: &str = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="gif" ContentType="image/gif"/><Default Extension="bmp" ContentType="image/bmp"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>"#;

const ROOT_RELS: &str = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>"#;

const STYLES: &str = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="{LATIN}" w:hAnsi="{LATIN}" w:eastAsia="{KO}" w:cs="{LATIN}"/><w:sz w:val="{SIZE}"/><w:lang w:val="ko-KR" w:eastAsia="ko-KR"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="{AFTER}" w:line="{LINE}" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:ind w:firstLine="{IND}"/><w:jc w:val="{JC}"/></w:pPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="480" w:after="240"/><w:ind w:firstLine="0"/><w:jc w:val="{HJC}"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="{H1SZ}"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="360" w:after="200"/><w:ind w:firstLine="0"/><w:jc w:val="{HJC}"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="{H2SZ}"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="280" w:after="160"/><w:ind w:firstLine="0"/><w:jc w:val="{HJC}"/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:sz w:val="{H3SZ}"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading4"><w:name w:val="heading 4"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:ind w:firstLine="0"/><w:jc w:val="{HJC}"/><w:outlineLvl w:val="3"/></w:pPr><w:rPr><w:b/><w:sz w:val="24"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading5"><w:name w:val="heading 5"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:ind w:firstLine="0"/><w:jc w:val="{HJC}"/><w:outlineLvl w:val="4"/></w:pPr><w:rPr><w:b/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading6"><w:name w:val="heading 6"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:ind w:firstLine="0"/><w:jc w:val="{HJC}"/><w:outlineLvl w:val="5"/></w:pPr><w:rPr><w:b/><w:i/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:ind w:left="720" w:right="360" w:firstLine="0"/><w:pBdr><w:left w:val="single" w:sz="12" w:space="12" w:color="CCCCCC"/></w:pBdr></w:pPr><w:rPr><w:color w:val="555555"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="60"/><w:jc w:val="left"/></w:pPr></w:style><w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0" w:line="276" w:lineRule="auto"/><w:ind w:firstLine="0"/><w:jc w:val="left"/><w:shd w:val="clear" w:color="auto" w:fill="F5F5F5"/></w:pPr><w:rPr><w:rFonts w:ascii="Menlo" w:hAnsi="Menlo" w:eastAsia="D2Coding"/><w:sz w:val="19"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="FootnoteText"><w:name w:val="footnote text"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/><w:ind w:firstLine="0"/></w:pPr><w:rPr><w:sz w:val="18"/></w:rPr></w:style><w:style w:type="character" w:styleId="FootnoteReference"><w:name w:val="footnote reference"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style><w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="2F6F73"/><w:u w:val="single"/></w:rPr></w:style></w:styles>"#;

/// 스타일 → Word 서식 (styles.xml)
fn styles_xml(s: &crate::ExportStyle) -> String {
    let (latin, ko) = crate::style::word_fonts(s.font);
    let twip_per_em = s.size * 20.0;
    STYLES
        .replace("{LATIN}", latin)
        .replace("{KO}", ko)
        .replace("{SIZE}", &((s.size * 2.0).round() as u32).to_string())
        // 제목 크기는 본문에 비례 (PDF·HTML과 같게: 2.6배·2배·1.4배)
        .replace("{H1SZ}", &((s.size * 5.2).round() as u32).to_string())
        .replace("{H2SZ}", &((s.size * 4.0).round() as u32).to_string())
        .replace("{H3SZ}", &((s.size * 2.8).round() as u32).to_string())
        .replace(
            "{LINE}",
            &((s.line_height * 240.0).round() as u32).to_string(),
        )
        .replace(
            "{AFTER}",
            &((s.para_gap * twip_per_em).round() as u32).to_string(),
        )
        .replace(
            "{IND}",
            &((s.indent * twip_per_em).round() as u32).to_string(),
        )
        .replace("{JC}", if s.justify { "both" } else { "left" })
        .replace("{HJC}", if s.center_headings { "center" } else { "left" })
}

/// 그림 하나만 있는 문단이면 그 그림의 위치 (Word 문단 정렬 값)
fn image_align(body: &str) -> Option<&'static str> {
    let t = body.trim();
    let ms = parse_inline(t);
    let [m] = ms.as_slice() else { return None };
    if m.kind != InlineKind::Image || m.start != 0 || m.end != t.len() {
        return None;
    }
    let (_, cap) = split_image(&t[m.extra?.0..m.extra?.1]);
    match crate::image_look(cap).0.a? {
        "center" => Some("center"),
        "right" => Some("right"),
        _ => Some("left"),
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use std::io::Read;

    #[test]
    fn image_paragraph_align() {
        assert_eq!(image_align("![](a.png \"w=50 a=center\")"), Some("center"));
        assert_eq!(image_align("![](a.png \"a=right 캡션\")"), Some("right"));
        assert_eq!(image_align("![](a.png)"), None);
        assert_eq!(image_align("글 ![](a.png \"a=center\")"), None);
    }

    fn part(bytes: &[u8], name: &str) -> String {
        let mut z = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
        let mut s = String::new();
        z.by_name(name).unwrap().read_to_string(&mut s).unwrap();
        s
    }

    #[test]
    fn docx_parts() {
        let t = tempfile_png();
        let src = format!(
            "# 1장 <바다>\n\n파도가 **친다** ::표시:: ||지울|| ++메모++^[출처 A]\n\n> 인용\n- 하나\n\n[링크](https://a.b) ![그림]({} \"캡션\")",
            t.display()
        );
        let b = docx(&[&src], "책", &crate::default_style());
        let doc = part(&b, "word/document.xml");
        assert!(doc.contains("<w:pStyle w:val=\"Heading1\"/>"));
        assert!(doc.contains("1장 &lt;바다&gt;"));
        assert!(doc.contains("<w:b/>"));
        assert!(doc.contains("<w:highlight w:val=\"yellow\"/>"));
        assert!(!doc.contains("지울") && !doc.contains("메모"));
        assert!(doc.contains("<w:footnoteReference w:id=\"1\"/>"));
        assert!(doc.contains("<w:hyperlink r:id="));
        assert!(doc.contains("<w:drawing>"));
        assert!(part(&b, "word/footnotes.xml").contains("출처 A"));
        assert!(part(&b, "word/_rels/document.xml.rels").contains("https://a.b"));
        assert!(part(&b, "docProps/core.xml").contains("<dc:title>책</dc:title>"));
        let st = part(&b, "word/styles.xml");
        assert!(
            st.contains("w:eastAsia=\"AppleMyungjo\"")
                && st.contains("<w:sz w:val=\"22\"/>")
                && !st.contains('{')
        );
        let book = crate::presets()
            .into_iter()
            .find(|s| s.id == "builtin:book")
            .unwrap();
        let b2 = docx(&[&src], "책", &book);
        let st2 = part(&b2, "word/styles.xml");
        assert!(
            st2.contains("w:firstLine=\"210\"")
                && st2.contains("<w:jc w:val=\"both\"/>")
                && st2.contains("<w:jc w:val=\"center\"/>")
        );
        let mut z = zip::ZipArchive::new(Cursor::new(&b[..])).unwrap();
        assert!(z.by_name("word/media/image1.png").is_ok());
        std::fs::remove_file(t).ok();
    }

    /// 1×1 PNG
    #[test]
    fn table_caption_below() {
        let d = docx(
            &["| 가 |\n|---|\n| 1 |\n: 표 제목"],
            "t",
            &crate::default_style(),
        );
        let mut z = zip::ZipArchive::new(Cursor::new(&d[..])).unwrap();
        let mut x = String::new();
        std::io::Read::read_to_string(&mut z.by_name("word/document.xml").unwrap(), &mut x)
            .unwrap();
        let tbl_end = x.find("</w:tbl>").unwrap();
        assert!(x[tbl_end..].contains("표 제목") && x[tbl_end..].contains("<w:i/>"));
        assert!(!x.contains(": 표 제목"));
    }

    #[test]
    fn math_becomes_word_equations() {
        let d = docx(
            &["넓이는 $\\frac{a}{2}$ 이다.\n\n$$\n\\int_0^1 x^2\\,dx\n$$\n\n끝"],
            "수식",
            &crate::default_style(),
        );
        let mut z = zip::ZipArchive::new(Cursor::new(&d[..])).unwrap();
        let mut x = String::new();
        std::io::Read::read_to_string(&mut z.by_name("word/document.xml").unwrap(), &mut x)
            .unwrap();
        assert!(
            x.contains("xmlns:m=\"http://schemas.openxmlformats.org/officeDocument/2006/math\"")
        );
        assert!(x.contains("<m:oMath><m:f>"), "글 속 수식");
        assert!(x.contains("<m:oMathPara><m:oMath><m:nary>"), "수식 덩어리");
        assert!(!x.contains("$$"));
        std::fs::write(std::env::temp_dir().join("gb-math-test.docx"), &d).unwrap();
    }

    pub(crate) fn tempfile_png() -> std::path::PathBuf {
        // 시험이 함께 돌아도 서로 지우지 않게 부를 때마다 다른 이름
        static N: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
        let n = N.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        let p = std::env::temp_dir().join(format!("gb-test-{}-{n}.png", std::process::id()));
        std::fs::write(&p, PNG_1X1).unwrap();
        p
    }

    pub(crate) const PNG_1X1: &[u8] = &[
        0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44,
        0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1F,
        0x15, 0xC4, 0x89, 0x00, 0x00, 0x00, 0x0A, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9C, 0x63, 0x00,
        0x01, 0x00, 0x00, 0x05, 0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4, 0x00, 0x00, 0x00, 0x00, 0x49,
        0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
    ];
}
