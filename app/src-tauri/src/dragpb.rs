//! 다른 앱(도쌤 카탈로그·Safari·Chrome·사진 등)에서 끌어 온 그림 받기.
//!
//! 맥 앱 창은 끌어 놓기를 ‘파일 경로’로만 넘겨 준다. 카탈로그(웹앱)처럼 파일 경로 없이 그림 데이터나
//! ‘약속된 파일’(file promise)만 보내는 끌기는 경로가 비어 와서 그대로 버려졌다.
//! 그래서 놓는 순간 맥의 ‘끌기 클립보드’(NSPasteboardNameDrag)를 직접 읽어 그림을 꺼낸다.
//! - 그림 데이터(PNG·JPEG·GIF·WebP·HEIC·TIFF): 그대로 파일로 (투명 PNG는 투명 그대로, TIFF는 투명도를 살려 PNG로)
//! - 약속된 파일: 임시 폴더로 받아 온다
//! - 웹 주소(http·https): 앱이 직접 받아 온다

use serde::Serialize;
use std::path::Path;

#[derive(Serialize, Default, Debug)]
pub struct DragGrab {
    /// 꺼낸 그림 파일들 (임시 폴더)
    pub files: Vec<String>,
    /// 웹 주소 (그림일 수 있음)
    pub urls: Vec<String>,
    /// 클립보드에 있던 형식들 (못 받았을 때 알려 주기용)
    pub types: Vec<String>,
}

/// 확장자 → 그림인가
pub fn is_image_ext(p: &str) -> bool {
    let l = p.to_ascii_lowercase();
    [
        ".png", ".jpg", ".jpeg", ".gif", ".webp", ".heic", ".bmp", ".svg", ".tif", ".tiff",
    ]
    .iter()
    .any(|e| l.ends_with(e))
}

/// 파일 앞부분으로 그림 종류 알아내기 → 확장자
pub fn sniff_ext(b: &[u8]) -> Option<&'static str> {
    if b.starts_with(&[0x89, 0x50, 0x4e, 0x47]) {
        Some("png")
    } else if b.starts_with(&[0xff, 0xd8, 0xff]) {
        Some("jpg")
    } else if b.starts_with(b"GIF8") {
        Some("gif")
    } else if b.len() > 12 && &b[0..4] == b"RIFF" && &b[8..12] == b"WEBP" {
        Some("webp")
    } else if b.starts_with(b"BM") {
        Some("bmp")
    } else if b.len() > 12
        && &b[4..8] == b"ftyp"
        && (&b[8..12] == b"heic" || &b[8..12] == b"heix" || &b[8..12] == b"mif1")
    {
        Some("heic")
    } else {
        None
    }
}

/// 웹 주소에서 그림 받아 오기 → 저장한 파일 경로
pub fn fetch_image(url: &str, dir: &Path) -> Result<String, String> {
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err("웹 주소가 아닙니다".into());
    }
    let r = reqwest::blocking::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .map_err(|e| e.to_string())?
        .get(url)
        .send()
        .map_err(|e| e.to_string())?;
    if !r.status().is_success() {
        return Err(format!("서버 응답 {}", r.status()));
    }
    let bytes = r.bytes().map_err(|e| e.to_string())?;
    let ext = sniff_ext(&bytes).ok_or("그림이 아닙니다")?;
    let stem = url
        .split(['?', '#'])
        .next()
        .and_then(|u| u.rsplit('/').next())
        .map(|n| n.rsplit_once('.').map(|(a, _)| a).unwrap_or(n).to_string())
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| "그림".into());
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let path = unique(dir, &stem, ext);
    std::fs::write(&path, &bytes).map_err(|e| e.to_string())?;
    Ok(path)
}

/// 겹치지 않는 파일 이름
fn unique(dir: &Path, stem: &str, ext: &str) -> String {
    let clean: String = stem
        .chars()
        .map(|c| if "/\\:*?\"<>|".contains(c) { '-' } else { c })
        .collect();
    let mut p = dir.join(format!("{clean}.{ext}"));
    let mut n = 2;
    while p.exists() {
        p = dir.join(format!("{clean}-{n}.{ext}"));
        n += 1;
    }
    p.to_string_lossy().into_owned()
}

#[cfg(target_os = "macos")]
mod mac {
    use super::{unique, DragGrab};
    use objc2::rc::Retained;
    use objc2::ClassType;
    use objc2_app_kit::{
        NSBitmapImageFileType, NSBitmapImageRep, NSFilePromiseReceiver, NSPasteboard,
        NSPasteboardNameDrag,
    };
    use objc2_foundation::{NSArray, NSDictionary, NSError, NSOperationQueue, NSString, NSURL};
    use std::path::Path;
    use std::ptr::NonNull;
    use std::sync::mpsc;
    use std::time::Duration;

    /// 그림 형식 (앞쪽이 먼저) → 확장자
    const IMAGE_TYPES: &[(&str, &str)] = &[
        ("public.png", "png"),
        ("public.jpeg", "jpg"),
        ("com.compuserve.gif", "gif"),
        ("org.webmproject.webp", "webp"),
        ("public.heic", "heic"),
        ("public.tiff", "tiff"),
    ];

    /// TIFF → PNG (투명도 그대로)
    fn tiff_to_png(bytes: &[u8]) -> Option<Vec<u8>> {
        let data = objc2_foundation::NSData::with_bytes(bytes);
        let rep = NSBitmapImageRep::imageRepWithData(&data)?;
        let png = unsafe {
            rep.representationUsingType_properties(NSBitmapImageFileType::PNG, &NSDictionary::new())
        }?;
        Some(png.to_vec())
    }

    pub fn grab(dir: &Path) -> DragGrab {
        let mut out = DragGrab::default();
        let _ = std::fs::create_dir_all(dir);
        let pb: Retained<NSPasteboard> =
            NSPasteboard::pasteboardWithName(unsafe { NSPasteboardNameDrag });
        if let Some(ts) = pb.types() {
            out.types = ts.iter().map(|t| t.to_string()).collect();
        }
        // 1) 항목마다 그림 데이터
        if let Some(items) = pb.pasteboardItems() {
            for (i, item) in items.iter().enumerate() {
                let types: Vec<String> = item.types().iter().map(|t| t.to_string()).collect();
                // 웹 주소 (그림 데이터가 없을 때 받아 오기용)
                for t in ["public.url", "public.utf8-plain-text"] {
                    if types.iter().any(|x| x == t) {
                        if let Some(s) = item.stringForType(&NSString::from_str(t)) {
                            let s = s.to_string();
                            let s = s.trim();
                            if s.starts_with("http://") || s.starts_with("https://") {
                                out.urls.push(s.to_string());
                            }
                        }
                    }
                }
                for (t, ext) in IMAGE_TYPES {
                    if !types.iter().any(|x| x == t) {
                        continue;
                    }
                    let Some(data) = item.dataForType(&NSString::from_str(t)) else {
                        continue;
                    };
                    let mut bytes = data.to_vec();
                    let mut ext = *ext;
                    if ext == "tiff" {
                        match tiff_to_png(&bytes) {
                            Some(png) => {
                                bytes = png;
                                ext = "png";
                            }
                            None => continue,
                        }
                    }
                    if bytes.is_empty() {
                        continue;
                    }
                    let stem = format!(
                        "그림-{}-{}",
                        std::time::SystemTime::now()
                            .duration_since(std::time::UNIX_EPOCH)
                            .map(|d| d.as_secs())
                            .unwrap_or(0),
                        i + 1
                    );
                    let path = unique(dir, &stem, ext);
                    if std::fs::write(&path, &bytes).is_ok() {
                        out.files.push(path);
                    }
                    break;
                }
            }
        }
        if !out.files.is_empty() {
            return out;
        }
        // 2) 약속된 파일 (보내는 앱이 파일을 만들어 넘겨 줌)
        let classes = NSArray::from_slice(&[NSFilePromiseReceiver::class()]);
        let recs = unsafe { pb.readObjectsForClasses_options(&classes, None) };
        if let Some(recs) = recs {
            let dest = NSURL::fileURLWithPath(&NSString::from_str(&dir.to_string_lossy()));
            let queue = NSOperationQueue::new();
            let (tx, rx) = mpsc::channel::<Option<String>>();
            let mut expect = 0usize;
            for r in recs.iter() {
                let Some(rec) = r.downcast_ref::<NSFilePromiseReceiver>() else {
                    continue;
                };
                expect += rec.fileNames().count().max(1);
                let tx = tx.clone();
                let block = block2::RcBlock::new(move |url: NonNull<NSURL>, err: *mut NSError| {
                    let path = if err.is_null() {
                        unsafe { url.as_ref() }.path().map(|p| p.to_string())
                    } else {
                        None
                    };
                    let _ = tx.send(path);
                });
                unsafe {
                    rec.receivePromisedFilesAtDestination_options_operationQueue_reader(
                        &dest,
                        &NSDictionary::new(),
                        &queue,
                        &block,
                    )
                };
            }
            for _ in 0..expect {
                match rx.recv_timeout(Duration::from_secs(10)) {
                    Ok(Some(p)) => {
                        if super::is_image_ext(&p) {
                            out.files.push(p);
                        } else if let Ok(b) = std::fs::read(&p) {
                            // 확장자가 없거나 달라도 앞부분이 그림이면 이름을 고쳐 쓴다
                            if let Some(ext) = super::sniff_ext(&b) {
                                let np = format!("{p}.{ext}");
                                if std::fs::rename(&p, &np).is_ok() {
                                    out.files.push(np);
                                }
                            }
                        }
                    }
                    Ok(None) => {}
                    Err(_) => break,
                }
            }
        }
        out
    }
}

/// 끌기 클립보드에서 그림 꺼내기 (맥이 아니면 빈 결과)
pub fn grab(dir: &Path) -> DragGrab {
    #[cfg(target_os = "macos")]
    {
        mac::grab(dir)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = dir;
        DragGrab::default()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sniff_kinds() {
        assert_eq!(sniff_ext(&[0x89, 0x50, 0x4e, 0x47, 0, 0]), Some("png"));
        assert_eq!(sniff_ext(&[0xff, 0xd8, 0xff, 0xe0]), Some("jpg"));
        assert_eq!(sniff_ext(b"GIF89a"), Some("gif"));
        assert_eq!(sniff_ext(b"RIFF\0\0\0\0WEBPVP8 "), Some("webp"));
        assert_eq!(sniff_ext(b"hello"), None);
        assert!(is_image_ext("/a/b/투명.PNG"));
        assert!(!is_image_ext("/a/b/글.md"));
    }

    #[test]
    fn unique_names() {
        let d = tempfile::tempdir().unwrap();
        let a = unique(d.path(), "그림", "png");
        std::fs::write(&a, b"x").unwrap();
        let b = unique(d.path(), "그림", "png");
        assert!(b.ends_with("그림-2.png"), "{b}");
    }
}
