//! 내보내기 스타일 보관 — 기본 5개 + 내가 만든 것(`export-styles.json`, 앱 폴더)

use crate::ops::{e, AppState, R};
use geulbang_export::{default_style, presets, ExportStyle};
use std::path::Path;

impl AppState {
    fn styles_file(&self) -> std::path::PathBuf {
        self.data.join("export-styles.json")
    }

    fn custom_styles(&self) -> Vec<ExportStyle> {
        std::fs::read(self.styles_file())
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default()
    }

    /// 기본 스타일 + 내 스타일
    pub fn export_styles(&self) -> Vec<ExportStyle> {
        let mut all = presets();
        all.extend(self.custom_styles());
        all
    }

    /// id로 찾기 (없으면 기본)
    pub fn export_style(&self, id: &str) -> ExportStyle {
        self.export_styles()
            .into_iter()
            .find(|s| s.id == id)
            .unwrap_or_else(default_style)
    }

    /// 저장: 기본 스타일을 고치면 사본(내 스타일)으로
    pub fn save_export_style(&self, mut s: ExportStyle) -> R<ExportStyle> {
        if s.builtin || s.id.is_empty() || s.id.starts_with("builtin:") {
            s.id = geulbang_core::new_id();
            s.builtin = false;
        }
        if s.name.trim().is_empty() {
            s.name = "내 스타일".into();
        }
        s.size = s.size.clamp(7.0, 24.0);
        s.line_height = s.line_height.clamp(1.0, 3.0);
        s.para_gap = s.para_gap.clamp(0.0, 3.0);
        s.indent = s.indent.clamp(0.0, 4.0);
        s.margin = s.margin.clamp(5, 50);
        let mut all = self.custom_styles();
        match all.iter_mut().find(|x| x.id == s.id) {
            Some(x) => *x = s.clone(),
            None => all.push(s.clone()),
        }
        let json = serde_json::to_string_pretty(&all).map_err(e)?;
        geulbang_store::write_atomic(&self.styles_file(), json.as_bytes()).map_err(e)?;
        Ok(s)
    }

    /// 스타일 하나를 파일로 (.gbstyle = JSON)
    pub fn export_style_file(&self, id: &str, dest: &str) -> R<()> {
        let s = self.export_style(id);
        geulbang_store::write_atomic(
            Path::new(dest),
            serde_json::to_string_pretty(&s).map_err(e)?.as_bytes(),
        )
        .map_err(e)
    }

    /// 스타일 파일 가져오기 → 내 스타일로 저장
    pub fn import_style_file(&self, file: &str) -> R<ExportStyle> {
        let mut s: ExportStyle = serde_json::from_slice(&std::fs::read(file).map_err(e)?)
            .map_err(|_| "글방 내보내기 스타일 파일이 아닙니다".to_string())?;
        s.id = String::new();
        s.builtin = false;
        self.save_export_style(s)
    }

    pub fn delete_export_style(&self, id: &str) -> R<()> {
        let all: Vec<ExportStyle> = self
            .custom_styles()
            .into_iter()
            .filter(|s| s.id != id)
            .collect();
        let json = serde_json::to_string_pretty(&all).map_err(e)?;
        geulbang_store::write_atomic(&self.styles_file(), json.as_bytes()).map_err(e)
    }

    /// 인쇄(PDF)용 CSS — 인쇄 칸 안에만
    /// 쪽 나누기(paged.js)용: 쪽 꾸밈 + 본문 꾸밈(.pagedjs_pages 안)
    pub fn page_css(&self, id: &str, title: &str, author: &str) -> String {
        let s = self.export_style(id);
        format!(
            "{}{}",
            geulbang_export::style::page_css(&s, title, author),
            geulbang_export::style::css(&s, ".pagedjs_pages")
        )
    }

    pub fn print_css(&self, id: &str) -> String {
        let s = self.export_style(id);
        format!(
            "@media print{{@page{{size:A4;margin:{m}mm}}{}}}",
            geulbang_export::style::css(&s, "#print-root"),
            m = s.margin
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn custom_styles_roundtrip() {
        let t = tempfile::tempdir().unwrap();
        let st = AppState::open(t.path().join("lib"), t.path().join("data")).unwrap();
        assert_eq!(st.export_styles().len(), 5);
        let mut book = st.export_style("builtin:book");
        book.name = "내 책".into();
        book.size = 99.0;
        let saved = st.save_export_style(book).unwrap();
        assert!(!saved.builtin && !saved.id.starts_with("builtin:"));
        assert_eq!(saved.size, 24.0, "크기는 범위 안으로");
        assert_eq!(st.export_styles().len(), 6);
        assert_eq!(st.export_style(&saved.id).name, "내 책");
        assert!(st.print_css(&saved.id).contains("#print-root p{"));
        st.delete_export_style(&saved.id).unwrap();
        assert_eq!(st.export_styles().len(), 5);
        assert_eq!(st.export_style("없는것").id, "builtin:serif");
    }
}
