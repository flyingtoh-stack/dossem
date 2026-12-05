//! 이 컴퓨터에 설치된 글꼴 목록 — 글꼴 파일의 이름표(name 표)만 읽는다. 처음 한 번 읽고 기억.

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

#[derive(Debug, Clone, Serialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "camelCase")]
pub struct FontFamily {
    /// 화면에 보일 이름 (한글 이름이 있으면 한글)
    pub label: String,
    /// CSS에 쓸 이름 (영문 가족 이름)
    pub family: String,
}

fn dirs() -> Vec<PathBuf> {
    let mut v = vec![
        PathBuf::from("/System/Library/Fonts"),
        PathBuf::from("/Library/Fonts"),
        PathBuf::from("/usr/share/fonts"),
    ];
    if let Some(h) = std::env::var_os("HOME") {
        let h = PathBuf::from(h);
        v.push(h.join("Library/Fonts"));
        v.push(h.join(".local/share/fonts"));
        v.push(h.join(".fonts"));
    }
    v
}

fn collect(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    let Ok(rd) = std::fs::read_dir(dir) else {
        return;
    };
    for en in rd.flatten() {
        let p = en.path();
        if p.is_dir() {
            if depth < 4 {
                collect(&p, depth + 1, out);
            }
        } else if p
            .extension()
            .and_then(|x| x.to_str())
            .is_some_and(|x| matches!(x.to_lowercase().as_str(), "ttf" | "otf" | "ttc" | "otc"))
        {
            out.push(p);
        }
    }
}

/// 글꼴 파일 하나 → 가족 이름들 (모음 파일이면 여러 개)
pub fn families_in(data: &[u8]) -> Vec<FontFamily> {
    let n = ttf_parser::fonts_in_collection(data).unwrap_or(1);
    let mut out = Vec::new();
    for i in 0..n {
        let Ok(face) = ttf_parser::Face::parse(data, i) else {
            continue;
        };
        let mut en = None;
        let mut ko = None;
        for name in face.names() {
            // 16 = 대표 가족 이름, 1 = 가족 이름
            if name.name_id != 16 && name.name_id != 1 {
                continue;
            }
            let Some(s) = name.to_string() else { continue };
            let pri = u8::from(name.name_id == 16);
            match name.language_id {
                0x0412 if ko.as_ref().is_none_or(|(p, _)| pri > *p) => ko = Some((pri, s)),
                0x0409 | 0 if en.as_ref().is_none_or(|(p, _)| pri > *p) => en = Some((pri, s)),
                _ => {}
            }
        }
        let Some((_, family)) = en.or_else(|| ko.clone()) else {
            continue;
        };
        if family.starts_with('.') || family.trim().is_empty() {
            continue; // 시스템 숨은 글꼴
        }
        let label = ko
            .map(|(_, k)| {
                if k == family {
                    k
                } else {
                    format!("{k} ({family})")
                }
            })
            .unwrap_or_else(|| family.clone());
        out.push(FontFamily { label, family });
    }
    out
}

/// 설치된 글꼴 가족 (가나다·ABC 순, 겹침 없음)
pub fn installed() -> &'static [FontFamily] {
    static CACHE: OnceLock<Vec<FontFamily>> = OnceLock::new();
    CACHE.get_or_init(|| {
        let mut files = Vec::new();
        for d in dirs() {
            collect(&d, 0, &mut files);
        }
        let mut all: Vec<FontFamily> = files
            .iter()
            .filter_map(|f| std::fs::read(f).ok())
            .flat_map(|b| families_in(&b))
            .collect();
        all.sort_by(|a, b| {
            a.family
                .cmp(&b.family)
                .then(b.label.len().cmp(&a.label.len()))
        });
        all.dedup_by(|a, b| a.family == b.family);
        all.sort_by_key(|a| a.label.to_lowercase());
        all
    })
}

#[cfg(test)]
mod tests {
    #[test]
    fn reads_some_font_or_nothing() {
        // 시험 컴퓨터에 글꼴이 있으면 이름을 읽고, 없어도 멈추지 않는다
        let all = super::installed();
        assert!(all
            .iter()
            .all(|f| !f.family.is_empty() && !f.family.starts_with('.')));
        assert!(super::families_in(b"not a font").is_empty());
    }
}
