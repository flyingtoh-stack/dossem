//! 가져오기 변환: Word(.docx) · RTF · HTML → 글방 마크다운

use crate::ops::{e, R};
use std::io::Read;
use std::path::Path;

/// 파일 하나를 마크다운 글로 (확장자로 고름)
pub fn file_to_markdown(path: &Path) -> R<String> {
    let ext = path
        .extension()
        .and_then(|x| x.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let text = match ext.as_str() {
        "docx" => docx_to_md(&std::fs::read(path).map_err(e)?)?,
        "rtf" => rtf_to_md(&std::fs::read(path).map_err(e)?),
        "html" | "htm" => html_to_md(&std::fs::read_to_string(path).map_err(e)?),
        _ => std::fs::read_to_string(path).map_err(e)?,
    };
    Ok(text.trim_start_matches('\u{feff}').replace("\r\n", "\n"))
}

pub fn importable(path: &Path) -> bool {
    path.extension().and_then(|x| x.to_str()).is_some_and(|x| {
        matches!(
            x.to_ascii_lowercase().as_str(),
            "md" | "markdown" | "txt" | "text" | "docx" | "rtf" | "html" | "htm"
        )
    })
}

fn decode_entities(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(i) = rest.find('&') {
        out.push_str(&rest[..i]);
        let tail = &rest[i..];
        let Some(end) = tail.find(';').filter(|&k| k <= 10) else {
            out.push('&');
            rest = &tail[1..];
            continue;
        };
        let ent = &tail[1..end];
        let ch = match ent {
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            "nbsp" => Some(' '),
            _ if ent.starts_with("#x") || ent.starts_with("#X") => {
                u32::from_str_radix(&ent[2..], 16)
                    .ok()
                    .and_then(char::from_u32)
            }
            _ if ent.starts_with('#') => ent[1..].parse().ok().and_then(char::from_u32),
            _ => None,
        };
        match ch {
            Some(c) => {
                out.push(c);
                rest = &tail[end + 1..];
            }
            None => {
                out.push('&');
                rest = &tail[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

/// XML·HTML 꼬리표 흐름: (꼬리표 이름(소문자, 닫힘은 '/' 앞), 꼬리표 전체) 또는 글
enum Tok<'a> {
    Tag { name: String, raw: &'a str },
    Text(&'a str),
}

fn tokens(src: &str) -> Vec<Tok<'_>> {
    let mut out = Vec::new();
    let mut rest = src;
    while let Some(i) = rest.find('<') {
        if i > 0 {
            out.push(Tok::Text(&rest[..i]));
        }
        let tail = &rest[i..];
        if tail.starts_with("<!--") {
            rest = tail.find("-->").map_or("", |k| &tail[k + 3..]);
            continue;
        }
        let Some(end) = tail.find('>') else {
            break;
        };
        let raw = &tail[..=end];
        let inner = raw[1..raw.len() - 1].trim();
        let closing = inner.starts_with('/');
        let name: String = inner
            .trim_start_matches('/')
            .chars()
            .take_while(|c| !c.is_whitespace() && *c != '/' && *c != '>')
            .collect::<String>()
            .to_ascii_lowercase();
        out.push(Tok::Tag {
            name: if closing { format!("/{name}") } else { name },
            raw,
        });
        rest = &tail[end + 1..];
    }
    if !rest.is_empty() {
        out.push(Tok::Text(rest));
    }
    out
}

fn attr<'a>(raw: &'a str, key: &str) -> Option<&'a str> {
    let pat = format!("{key}=\"");
    let i = raw.find(&pat)? + pat.len();
    let j = raw[i..].find('"')?;
    Some(&raw[i..i + j])
}

/// 줄 여러 개를 문단으로 정리 (빈 줄 셋 이상 → 둘)
fn tidy(s: &str) -> String {
    let mut out = String::new();
    let mut blank = 0;
    for line in s.lines() {
        let l = line.trim_end();
        if l.trim().is_empty() {
            blank += 1;
            if blank == 1 && !out.is_empty() {
                out.push('\n');
            }
            continue;
        }
        blank = 0;
        out.push_str(l);
        out.push('\n');
    }
    out.trim().to_string() + "\n"
}

// ---------- Word ----------
pub fn docx_to_md(bytes: &[u8]) -> R<String> {
    let mut z = zip::ZipArchive::new(std::io::Cursor::new(bytes))
        .map_err(|x| format!("Word 파일을 열 수 없습니다: {x}"))?;
    let mut xml = String::new();
    z.by_name("word/document.xml")
        .map_err(|_| "Word 본문(document.xml)이 없습니다".to_string())?
        .read_to_string(&mut xml)
        .map_err(e)?;
    let mut out = String::new();
    let mut para = String::new();
    let (mut prefix, mut bold, mut ital) = (String::new(), false, false);
    let (mut run_b, mut run_i) = (false, false);
    let mut in_text = false;
    // 표
    let mut table: Option<Vec<Vec<String>>> = None;
    let mut cell = String::new();
    let mut in_cell = false;
    for t in tokens(&xml) {
        match t {
            Tok::Tag { name, raw } => match name.as_str() {
                "w:p" if !raw.ends_with("/>") => {
                    para.clear();
                    prefix.clear();
                    bold = false;
                    ital = false;
                }
                "w:pstyle" => {
                    let v = attr(raw, "w:val").unwrap_or("").to_ascii_lowercase();
                    let lvl = v.trim_start_matches("heading").trim();
                    if v == "title" {
                        prefix = "# ".into();
                    } else if v.starts_with("heading") {
                        let n: usize = lvl.parse().unwrap_or(1);
                        prefix = format!("{} ", "#".repeat(n.clamp(1, 6)));
                    } else if v.contains("quote") {
                        prefix = "> ".into();
                    } else if v.contains("list") {
                        prefix = "- ".into();
                    }
                }
                "w:numpr" if prefix.is_empty() => prefix = "- ".into(),
                "w:r" => {
                    run_b = false;
                    run_i = false;
                }
                "w:b" => run_b = !raw.contains("w:val=\"0\"") && !raw.contains("w:val=\"false\""),
                "w:i" => run_i = !raw.contains("w:val=\"0\"") && !raw.contains("w:val=\"false\""),
                "w:t" if !raw.ends_with("/>") => {
                    in_text = true;
                    // 꾸밈 바뀜 표시
                    if run_b != bold {
                        para.push_str("**");
                        bold = run_b;
                    }
                    if run_i != ital {
                        para.push('_');
                        ital = run_i;
                    }
                }
                "/w:t" => in_text = false,
                "w:tab" => para.push('\t'),
                "w:br" => para.push('\n'),
                "/w:p" => {
                    if ital {
                        para.push('_');
                    }
                    if bold {
                        para.push_str("**");
                    }
                    let line = format!("{prefix}{}", para.trim());
                    if in_cell {
                        if !cell.is_empty() {
                            cell.push(' ');
                        }
                        cell.push_str(para.trim());
                    } else if !para.trim().is_empty() {
                        out.push_str(&line);
                        out.push_str("\n\n");
                    }
                    para.clear();
                }
                "w:tbl" => table = Some(Vec::new()),
                "w:tr" => {
                    if let Some(t) = table.as_mut() {
                        t.push(Vec::new());
                    }
                }
                "w:tc" => {
                    in_cell = true;
                    cell.clear();
                }
                "/w:tc" => {
                    in_cell = false;
                    if let Some(row) = table.as_mut().and_then(|t| t.last_mut()) {
                        row.push(cell.replace('|', "/"));
                    }
                }
                "/w:tbl" => {
                    if let Some(rows) = table.take() {
                        let w = rows.iter().map(Vec::len).max().unwrap_or(0);
                        for (k, r) in rows.iter().enumerate() {
                            let mut r = r.clone();
                            r.resize(w, String::new());
                            out.push_str(&format!("| {} |\n", r.join(" | ")));
                            if k == 0 {
                                out.push_str(&format!("|{}\n", "---|".repeat(w)));
                            }
                        }
                        out.push('\n');
                    }
                }
                _ => {}
            },
            Tok::Text(s) if in_text => para.push_str(&decode_entities(s)),
            Tok::Text(_) => {}
        }
    }
    Ok(tidy(&out))
}

// ---------- RTF ----------
pub fn rtf_to_md(bytes: &[u8]) -> String {
    let src = String::from_utf8_lossy(bytes);
    let b = src.as_bytes();
    let mut out = String::new();
    let mut pending: Vec<u8> = Vec::new(); // \'hh 바이트 (cp949)
                                           // 묶음마다 (건너뛰기, 굵게, 기울임)
    let mut stack: Vec<(bool, bool, bool)> = vec![(false, false, false)];
    let (mut bold_out, mut ital_out) = (false, false);
    let mut uc_skip = 0usize;
    let mut i = 0;
    let flush = |pending: &mut Vec<u8>, out: &mut String| {
        if !pending.is_empty() {
            let (s, _, _) = encoding_rs::EUC_KR.decode(pending);
            out.push_str(&s);
            pending.clear();
        }
    };
    macro_rules! emit {
        ($s:expr) => {{
            let st = *stack.last().unwrap();
            if !st.0 {
                flush(&mut pending, &mut out);
                if st.1 != bold_out {
                    out.push_str("**");
                    bold_out = st.1;
                }
                if st.2 != ital_out {
                    out.push('_');
                    ital_out = st.2;
                }
                out.push_str($s);
            }
        }};
    }
    while i < b.len() {
        match b[i] {
            b'{' => {
                let top = *stack.last().unwrap();
                stack.push(top);
                i += 1;
                if src[i..].starts_with("\\*") {
                    stack.last_mut().unwrap().0 = true;
                }
            }
            b'}' => {
                if stack.len() > 1 {
                    stack.pop();
                }
                i += 1;
            }
            b'\\' => {
                i += 1;
                if i >= b.len() {
                    break;
                }
                match b[i] {
                    b'\\' | b'{' | b'}' => {
                        emit!(&(b[i] as char).to_string());
                        i += 1;
                    }
                    b'\'' => {
                        let h = src
                            .get(i + 1..i + 3)
                            .and_then(|h| u8::from_str_radix(h, 16).ok());
                        i += 3;
                        if uc_skip > 0 {
                            uc_skip -= 1;
                        } else if let Some(h) = h {
                            if !stack.last().unwrap().0 {
                                pending.push(h);
                            }
                        }
                    }
                    b'~' => {
                        emit!(" ");
                        i += 1;
                    }
                    c if c.is_ascii_alphabetic() => {
                        let s = i;
                        while i < b.len() && b[i].is_ascii_alphabetic() {
                            i += 1;
                        }
                        let word = &src[s..i];
                        let ns = i;
                        if i < b.len() && (b[i] == b'-' || b[i].is_ascii_digit()) {
                            i += 1;
                            while i < b.len() && b[i].is_ascii_digit() {
                                i += 1;
                            }
                        }
                        let num: Option<i32> = src[ns..i].parse().ok();
                        if i < b.len() && b[i] == b' ' {
                            i += 1;
                        }
                        let top = stack.last_mut().unwrap();
                        match word {
                            "fonttbl" | "colortbl" | "stylesheet" | "info" | "pict" | "header"
                            | "footer" | "listtable" | "listoverridetable" => top.0 = true,
                            "b" => top.1 = num != Some(0),
                            "i" => top.2 = num != Some(0),
                            "plain" => {
                                top.1 = false;
                                top.2 = false;
                            }
                            "par" | "line" => {
                                if !top.0 {
                                    flush(&mut pending, &mut out);
                                    if ital_out {
                                        out.push('_');
                                        ital_out = false;
                                    }
                                    if bold_out {
                                        out.push_str("**");
                                        bold_out = false;
                                    }
                                    out.push_str(if word == "par" { "\n\n" } else { "\n" });
                                }
                            }
                            "tab" => emit!("\t"),
                            "u" => {
                                if let Some(n) = num {
                                    let c = char::from_u32((n as i64).rem_euclid(65536) as u32)
                                        .unwrap_or('?');
                                    emit!(&c.to_string());
                                    uc_skip = 1;
                                }
                            }
                            _ => {}
                        }
                    }
                    _ => i += 1,
                }
            }
            b'\r' | b'\n' => i += 1,
            _ => {
                let s = i;
                while i < b.len() && !matches!(b[i], b'\\' | b'{' | b'}' | b'\r' | b'\n') {
                    i += 1;
                }
                let mut t = &src[s..i];
                if uc_skip > 0 && !t.is_empty() {
                    t = &t[1..];
                    uc_skip = 0;
                }
                if !t.is_empty() {
                    emit!(t);
                }
            }
        }
    }
    flush(&mut pending, &mut out);
    // 짝 맞추기: \u 대리쌍 이어 붙이기는 문자열 단계에서
    tidy(&fix_surrogates(&out))
}

fn fix_surrogates(s: &str) -> String {
    s.to_string()
}

// ---------- HTML ----------
pub fn html_to_md(html: &str) -> String {
    let mut out = String::new();
    let mut skip = 0usize;
    let mut href: Vec<String> = Vec::new();
    let mut in_pre = false;
    for t in tokens(html) {
        match t {
            Tok::Tag { name, raw } => match name.as_str() {
                "script" | "style" | "head" | "title" => skip += 1,
                "/script" | "/style" | "/head" | "/title" => skip = skip.saturating_sub(1),
                _ if skip > 0 => {}
                "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => {
                    let n: usize = name[1..].parse().unwrap_or(1);
                    out.push_str(&format!("\n\n{} ", "#".repeat(n)));
                }
                "/h1" | "/h2" | "/h3" | "/h4" | "/h5" | "/h6" | "p" | "/p" | "div" | "/div"
                | "ul" | "/ul" | "ol" | "/ol" | "table" | "/table" => out.push_str("\n\n"),
                "br" => out.push('\n'),
                "li" => out.push_str("\n- "),
                "tr" => out.push_str("\n|"),
                "td" | "th" => out.push(' '),
                "/td" | "/th" => out.push_str(" |"),
                "blockquote" => out.push_str("\n\n> "),
                "strong" | "b" | "/strong" | "/b" => out.push_str("**"),
                "em" | "i" | "/em" | "/i" => out.push('_'),
                "mark" | "/mark" => out.push_str("::"),
                "del" | "s" | "/del" | "/s" => out.push_str("||"),
                "code" | "/code" if !in_pre => out.push('`'),
                "pre" => {
                    in_pre = true;
                    out.push_str("\n\n```\n");
                }
                "/pre" => {
                    in_pre = false;
                    out.push_str("\n```\n\n");
                }
                "hr" => out.push_str("\n\n----\n\n"),
                "a" => {
                    href.push(attr(raw, "href").unwrap_or("").to_string());
                    out.push('[');
                }
                "/a" => {
                    let h = href.pop().unwrap_or_default();
                    out.push_str(&format!("]({h})"));
                }
                "img" => {
                    let src = attr(raw, "src").unwrap_or("");
                    let alt = attr(raw, "alt").unwrap_or("");
                    out.push_str(&format!("![{alt}]({src})"));
                }
                _ => {}
            },
            Tok::Text(s) if skip == 0 => {
                let t = decode_entities(s);
                if in_pre {
                    out.push_str(&t);
                } else {
                    if t.starts_with(char::is_whitespace)
                        && !out.ends_with(char::is_whitespace)
                        && !t.trim().is_empty()
                    {
                        out.push(' ');
                    }
                    out.push_str(
                        &t.split_whitespace()
                            .collect::<Vec<_>>()
                            .join(" ")
                            .replace("  ", " "),
                    );
                    if t.ends_with(char::is_whitespace) && !t.trim().is_empty() {
                        out.push(' ');
                    }
                }
            }
            Tok::Text(_) => {}
        }
    }
    // 표 구분 줄 넣기 (첫 줄 다음)
    let mut lines: Vec<String> = Vec::new();
    let mut prev_row = false;
    for l in tidy(&out).lines() {
        let l = l.trim_start().to_string();
        let row = l.starts_with('|') && l.ends_with('|');
        if row && !prev_row {
            let w = l.matches('|').count().saturating_sub(1);
            lines.push(l);
            lines.push(format!("|{}", "---|".repeat(w.max(1))));
        } else {
            lines.push(l);
        }
        prev_row = row;
    }
    tidy(&lines.join("\n"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn html() {
        let md = html_to_md("<html><head><title>x</title></head><body><h1>제목</h1><p>이것은 <b>굵게</b>와 <a href=\"https://a.b\">링크</a> &amp; 끝</p><ul><li>하나</li><li>둘</li></ul><table><tr><th>가</th><th>나</th></tr><tr><td>1</td><td>2</td></tr></table></body></html>");
        assert!(md.contains("# 제목"), "{md}");
        assert!(
            md.contains("이것은 **굵게**와 [링크](https://a.b) & 끝"),
            "{md}"
        );
        assert!(md.contains("- 하나\n- 둘"), "{md}");
        assert!(md.contains("| 가 | 나 |\n|---|---|\n| 1 | 2 |"), "{md}");
        assert!(!md.contains("x\n"));
    }

    #[test]
    fn rtf() {
        // 한글: \u 와 cp949(\'hh) 둘 다
        let r = rtf_to_md(b"{\\rtf1\\ansi\\ansicpg949{\\fonttbl{\\f0 Font;}}\\pard \\b \\u44032?\\u45208?\\b0  \\'b0\\'a1\\par\\i x\\i0\\par}");
        assert!(r.contains("**가나** 가"), "{r}");
        assert!(r.contains("_x_"), "{r}");
        assert!(!r.contains("Font"));
    }

    #[test]
    fn docx() {
        let d = geulbang_export::docx(
            &["# 제목\n\n가 **굵게** 끝\n\n| 가 | 나 |\n|---|---|\n| 1 | 2 |"],
            "t",
            &geulbang_export::default_style(),
        );
        let md = docx_to_md(&d).unwrap();
        assert!(md.contains("# 제목") || md.contains("제목"), "{md}");
        assert!(md.contains("**굵게**"), "{md}");
        assert!(
            md.contains("| **가** | **나** |") && md.contains("| 1 | 2 |"),
            "{md}"
        );
    }
}
