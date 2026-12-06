//! ePub 3 내보내기 — 시트 하나가 장(章) 하나. 그림은 책 안에 담고, 목차(nav)를 만든다.

use crate::{esc, to_html};
use std::io::{Cursor, Write};
use zip::write::SimpleFileOptions;

const CSS: &str = "body{font-family:serif;line-height:1.8;margin:0 1em}h1,h2,h3{line-height:1.3;page-break-after:avoid}p{margin:0 0 .8em}blockquote{margin:1em 0 1em 1em;padding-left:1em;border-left:3px solid #ccc;color:#555}mark{background:#fff3a0}img{max-width:100%}figure{margin:1.5em 0;text-align:center}figcaption{font-size:.9em;color:#666}hr{border:0;border-top:1px solid #ccc;margin:2em 0}pre{white-space:pre-wrap;font-size:.9em;background:#f5f5f5;padding:.8em}.footnotes{font-size:.9em;border-top:1px solid #ddd;margin-top:3em}table{border-collapse:collapse;width:100%;margin:1em 0}th,td{border:1px solid #bbb;padding:.3em .5em;vertical-align:top}th{background:#f2f2f2}";

fn media_type(ext: &str) -> Option<&'static str> {
    Some(match ext.to_lowercase().as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "svg" => "image/svg+xml",
        "webp" => "image/webp",
        _ => return None,
    })
}

/// HTML → XHTML (빈 태그 닫기)
fn xhtml(html: &str) -> String {
    let mut out = String::with_capacity(html.len());
    let mut rest = html;
    while let Some(i) = rest.find("<img ") {
        out.push_str(&rest[..i]);
        let tail = &rest[i..];
        let end = tail.find('>').unwrap_or(tail.len() - 1);
        let tag = &tail[..end];
        out.push_str(tag.trim_end_matches('/'));
        out.push_str("/>");
        rest = &tail[end + 1..];
    }
    out.push_str(rest);
    out.replace("<hr>", "<hr/>").replace("<br>", "<br/>")
}

/// 시트들(장 순서대로) → .epub 바이트. `id`는 책 고유 번호(UUID), `modified`는 `2026-12-05T00:00:00Z` 꼴.
pub fn epub(
    chapters: &[&str],
    title: &str,
    author: &str,
    id: &str,
    modified: &str,
    style: &crate::ExportStyle,
    cover: Option<&str>,
) -> Vec<u8> {
    let mut images: Vec<(String, String, Vec<u8>)> = Vec::new(); // (원래 경로, 책 안 이름, 바이트)
    let mut pages = Vec::new();
    for (n, text) in chapters.iter().enumerate() {
        let mut html = to_html(text);
        // 그림을 책 안으로
        let mut out = String::new();
        let mut rest = html.as_str();
        while let Some(i) = rest.find("<img src=\"") {
            let start = i + 10;
            out.push_str(&rest[..start]);
            let tail = &rest[start..];
            let end = tail.find('"').unwrap_or(0);
            let src = &tail[..end];
            let path = src.replace("&amp;", "&").replace("&quot;", "\"");
            let ext = path.rsplit('.').next().unwrap_or("");
            let inner = if path.starts_with('/') && media_type(ext).is_some() {
                if let Some((_, name, _)) = images.iter().find(|(p, _, _)| *p == path) {
                    Some(name.clone())
                } else if let Ok(bytes) = std::fs::read(&path) {
                    let name = format!("images/img{}.{}", images.len() + 1, ext.to_lowercase());
                    images.push((path.clone(), name.clone(), bytes));
                    Some(name)
                } else {
                    None
                }
            } else {
                None
            };
            out.push_str(&inner.unwrap_or_else(|| src.to_string()));
            rest = &tail[end..];
        }
        out.push_str(rest);
        html = out;
        let (ch_title, _) = geulbang_markup::title_and_preview(text, 0);
        let ch_title = if ch_title.trim().is_empty() {
            format!("{}장", n + 1)
        } else {
            ch_title
        };
        pages.push((ch_title, xhtml(&html)));
    }

    let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let stored = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
    let deflate = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    // mimetype은 맨 처음, 압축 없이 (ePub 규칙)
    zip.start_file("mimetype", stored).expect("zip");
    zip.write_all(b"application/epub+zip").expect("zip");
    let mut put = |name: &str, data: &[u8]| {
        zip.start_file(name, deflate).expect("zip");
        zip.write_all(data).expect("zip");
    };
    put("META-INF/container.xml", br#"<?xml version="1.0" encoding="UTF-8"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>"#);
    // 전자책은 읽는 앱이 쪽을 나누므로 여백·쪽 설정은 빼고 글 꾸밈만
    put(
        "OEBPS/style.css",
        format!("{CSS}{}", crate::style::css(style, "")).as_bytes(),
    );
    let mut manifest = String::from("<item id=\"nav\" href=\"nav.xhtml\" media-type=\"application/xhtml+xml\" properties=\"nav\"/><item id=\"css\" href=\"style.css\" media-type=\"text/css\"/>");
    let mut spine = String::new();
    // 표지 그림 (있으면 맨 앞 쪽 + 책 목록에 보이는 표지)
    let mut cover_meta = String::new();
    if let Some((ext, bytes)) = cover.and_then(|p| {
        let ext = p.rsplit('.').next()?.to_lowercase();
        media_type(&ext)?;
        Some((ext, std::fs::read(p).ok()?))
    }) {
        let name = format!("images/cover.{ext}");
        manifest.push_str(&format!(
            "<item id=\"cover-img\" href=\"{name}\" media-type=\"{}\" properties=\"cover-image\"/><item id=\"cover\" href=\"cover.xhtml\" media-type=\"application/xhtml+xml\"/>",
            media_type(&ext).unwrap_or("image/png")
        ));
        put(&format!("OEBPS/{name}"), &bytes);
        put(
            "OEBPS/cover.xhtml",
            format!("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!DOCTYPE html>\n<html xmlns=\"http://www.w3.org/1999/xhtml\" xmlns:epub=\"http://www.idpf.org/2007/ops\" lang=\"ko\"><head><meta charset=\"utf-8\"/><title>표지</title><style>body{{margin:0;text-align:center}}img{{max-width:100%;max-height:100vh}}</style></head><body epub:type=\"cover\"><img src=\"{name}\" alt=\"표지\"/></body></html>").as_bytes(),
        );
        spine.push_str("<itemref idref=\"cover\" linear=\"yes\"/>");
        cover_meta = "<meta name=\"cover\" content=\"cover-img\"/>".into();
    }
    let mut nav = String::new();
    for (i, (t, body)) in pages.iter().enumerate() {
        let k = i + 1;
        put(
            &format!("OEBPS/ch{k}.xhtml"),
            format!("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!DOCTYPE html>\n<html xmlns=\"http://www.w3.org/1999/xhtml\" xmlns:epub=\"http://www.idpf.org/2007/ops\" lang=\"ko\" xml:lang=\"ko\"><head><meta charset=\"utf-8\"/><title>{}</title><link rel=\"stylesheet\" href=\"style.css\"/></head><body>\n{body}</body></html>", esc(t)).as_bytes(),
        );
        manifest.push_str(&format!(
            "<item id=\"ch{k}\" href=\"ch{k}.xhtml\" media-type=\"application/xhtml+xml\"/>"
        ));
        spine.push_str(&format!("<itemref idref=\"ch{k}\"/>"));
        nav.push_str(&format!("<li><a href=\"ch{k}.xhtml\">{}</a></li>", esc(t)));
    }
    for (i, (_, name, bytes)) in images.iter().enumerate() {
        let ext = name.rsplit('.').next().unwrap_or("");
        manifest.push_str(&format!(
            "<item id=\"img{}\" href=\"{name}\" media-type=\"{}\"/>",
            i + 1,
            media_type(ext).unwrap_or("image/png")
        ));
        put(&format!("OEBPS/{name}"), bytes);
    }
    put(
        "OEBPS/nav.xhtml",
        format!("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!DOCTYPE html>\n<html xmlns=\"http://www.w3.org/1999/xhtml\" xmlns:epub=\"http://www.idpf.org/2007/ops\" lang=\"ko\" xml:lang=\"ko\"><head><meta charset=\"utf-8\"/><title>목차</title></head><body><nav epub:type=\"toc\" id=\"toc\"><h1>목차</h1><ol>{nav}</ol></nav></body></html>").as_bytes(),
    );
    let creator = if author.trim().is_empty() {
        String::new()
    } else {
        format!("<dc:creator>{}</dc:creator>", esc(author.trim()))
    };
    put(
        "OEBPS/content.opf",
        format!("<?xml version=\"1.0\" encoding=\"UTF-8\"?><package xmlns=\"http://www.idpf.org/2007/opf\" version=\"3.0\" unique-identifier=\"bookid\" xml:lang=\"ko\"><metadata xmlns:dc=\"http://purl.org/dc/elements/1.1/\"><dc:identifier id=\"bookid\">urn:uuid:{id}</dc:identifier><dc:title>{}</dc:title><dc:language>ko</dc:language>{creator}<meta property=\"dcterms:modified\">{modified}</meta>{cover_meta}</metadata><manifest>{manifest}</manifest><spine>{spine}</spine></package>", esc(title)).as_bytes(),
    );
    zip.finish().expect("zip").into_inner()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    #[test]
    fn epub_parts() {
        let png = crate::docx::tests::tempfile_png();
        let ch1 = format!("# 첫 장\n\n바다 ![갈매기]({})\n----", png.display());
        let b = epub(
            &[&ch1, "# 둘째 장\n\n끝"],
            "내 책",
            "도쌤",
            "1234",
            "2026-12-05T00:00:00Z",
            &crate::default_style(),
            Some(png.to_str().unwrap()),
        );
        let mut z = zip::ZipArchive::new(Cursor::new(&b[..])).unwrap();
        assert_eq!(z.by_index(0).unwrap().name(), "mimetype");
        let mut s = String::new();
        z.by_name("OEBPS/ch1.xhtml")
            .unwrap()
            .read_to_string(&mut s)
            .unwrap();
        assert!(s.contains("src=\"images/img1.png\"") && s.contains("/>"));
        assert!(s.contains("<hr/>"));
        let mut nav = String::new();
        z.by_name("OEBPS/nav.xhtml")
            .unwrap()
            .read_to_string(&mut nav)
            .unwrap();
        assert!(nav.contains("첫 장") && nav.contains("둘째 장"));
        let mut opf = String::new();
        z.by_name("OEBPS/content.opf")
            .unwrap()
            .read_to_string(&mut opf)
            .unwrap();
        assert!(opf.contains("<dc:creator>도쌤</dc:creator>"));
        assert!(z.by_name("OEBPS/images/img1.png").is_ok());
        assert!(
            z.by_name("OEBPS/images/cover.png").is_ok() && z.by_name("OEBPS/cover.xhtml").is_ok()
        );
        assert!(opf.contains("properties=\"cover-image\"") && opf.contains("name=\"cover\""));
        std::fs::remove_file(png).ok();
    }
}
