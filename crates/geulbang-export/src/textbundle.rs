//! TextBundle(.textpack) 내보내기 — text.md + info.json + assets/ 를 zip 하나로. Bear·iA Writer·Ulysses 등에서 열린다.

use std::io::{Cursor, Write};
use zip::write::SimpleFileOptions;

/// `markdown` 속 절대 경로 그림(`](/…)`)을 assets/로 옮겨 담는다
pub fn textpack(markdown: &str) -> Vec<u8> {
    let mut assets: Vec<(String, String)> = Vec::new(); // (원래 경로, 묶음 안 이름)
    let mut text = String::with_capacity(markdown.len());
    let mut rest = markdown;
    while let Some(i) = rest.find("](/") {
        text.push_str(&rest[..i + 2]);
        let tail = &rest[i + 2..];
        let end = tail.find(')').unwrap_or(tail.len());
        let (path, title) = match tail[..end].find(" \"") {
            Some(q) => (&tail[..q], &tail[q..end]),
            None => (&tail[..end], ""),
        };
        let name = match assets.iter().find(|(p, _)| p == path) {
            Some((_, n)) => n.clone(),
            None if std::path::Path::new(path).is_file() => {
                let file = std::path::Path::new(path)
                    .file_name()
                    .map(|f| f.to_string_lossy().to_string())
                    .unwrap_or_else(|| "image".into());
                let n = format!("assets/{}-{file}", assets.len() + 1);
                assets.push((path.to_string(), n.clone()));
                n
            }
            None => path.to_string(),
        };
        text.push_str(&name);
        text.push_str(title);
        rest = &tail[end..];
    }
    text.push_str(rest);

    let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let opt = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    let mut put = |name: &str, data: &[u8]| {
        zip.start_file(name, opt).expect("zip");
        zip.write_all(data).expect("zip");
    };
    put(
        "info.json",
        br#"{"version":2,"type":"net.daringfireball.markdown","transient":false,"creatorIdentifier":"app.dossem.geulbang"}"#,
    );
    put("text.md", text.as_bytes());
    for (src, name) in &assets {
        if let Ok(b) = std::fs::read(src) {
            put(name, &b);
        }
    }
    zip.finish().expect("zip").into_inner()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    #[test]
    fn images_move_into_assets() {
        let png = crate::docx::tests::tempfile_png();
        let md = format!(
            "# 글\n\n![그림]({} \"설명\") 와 ![웹](https://a.b/c.png)",
            png.display()
        );
        let b = textpack(&md);
        let mut z = zip::ZipArchive::new(Cursor::new(&b[..])).unwrap();
        let mut t = String::new();
        z.by_name("text.md")
            .unwrap()
            .read_to_string(&mut t)
            .unwrap();
        assert!(t.contains("](assets/1-") && t.contains("\"설명\")"));
        assert!(t.contains("(https://a.b/c.png)"));
        assert!(z.by_name("info.json").is_ok());
        let name = t
            .split("](")
            .nth(1)
            .unwrap()
            .split(' ')
            .next()
            .unwrap()
            .to_string();
        assert!(z.by_name(&name).is_ok());
        std::fs::remove_file(png).ok();
    }
}
