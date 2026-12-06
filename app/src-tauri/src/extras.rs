//! 시트에 딸린 것들 — 노트 · 책갈피 · 첨부파일 · 본문 그림 · 유입 링크 · 프로젝트 통계 · 쓰기 기록.
//! 라이브러리 시트는 `info.json`과 시트 폴더(`files/`, `media/`)에, 외부 .md 파일은
//! 앱 폴더의 `external-meta.json`과 파일 옆 폴더(`<이름>_첨부/`, `images/`)에 둔다.

use crate::external::is_text_file;
use crate::ops::{e, now_rfc3339, s, today, AppState, Found, GoalView, R};
use geulbang_core::{new_id, Bookmark, Goal, Note, ProjectInfo};
use geulbang_markup::stats;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

/// 시트 안 링크 주소: `geulbang://sheet/<id>`
pub const SHEET_LINK: &str = "geulbang://sheet/";

const IMAGE_EXTS: [&str; 8] = ["png", "jpg", "jpeg", "gif", "webp", "svg", "heic", "bmp"];

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtMeta {
    #[serde(default)]
    pub notes: Vec<Note>,
    #[serde(default)]
    pub bookmarks: Vec<Bookmark>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Attachment {
    pub name: String,
    pub path: String,
    pub size: u64,
    pub image: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Extras {
    pub notes: Vec<Note>,
    pub bookmarks: Vec<Bookmark>,
    pub attachments: Vec<Attachment>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectStats {
    pub sheets: usize,
    pub chars: usize,
    pub chars_no_space: usize,
    pub words: usize,
    pub manuscript_pages: usize,
    pub reading_seconds: usize,
    pub goal: Option<GoalView>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DayCount {
    pub date: String,
    pub count: i64,
}

fn is_image(p: &Path) -> bool {
    p.extension()
        .and_then(|x| x.to_str())
        .is_some_and(|x| IMAGE_EXTS.contains(&x.to_lowercase().as_str()))
}

/// 같은 이름이 있으면 `이름-2.확장자`, `이름-3.확장자` …
fn unique(dir: &Path, name: &str) -> PathBuf {
    let first = dir.join(name);
    if !first.exists() {
        return first;
    }
    let p = Path::new(name);
    let stem = p.file_stem().and_then(|x| x.to_str()).unwrap_or("파일");
    let ext = p.extension().and_then(|x| x.to_str());
    (2..)
        .map(|n| match ext {
            Some(x) => dir.join(format!("{stem}-{n}.{x}")),
            None => dir.join(format!("{stem}-{n}")),
        })
        .find(|c| !c.exists())
        .unwrap_or(first)
}

/// 파일 이름에서 경로 구분자·숨김 점 빼기
fn clean_name(name: &str) -> String {
    let n: String = name
        .chars()
        .map(|c| {
            if matches!(c, '/' | '\\' | ':' | '\0') {
                '_'
            } else {
                c
            }
        })
        .collect();
    let n = n.trim().trim_start_matches('.').to_string();
    if n.is_empty() {
        "파일".into()
    } else {
        n
    }
}

/// Markdown 링크 주소로 쓸 수 있게 빈칸·괄호만 바꾼다 (한글은 그대로)
fn md_path(rel: &str) -> String {
    rel.replace('%', "%25")
        .replace(' ', "%20")
        .replace('(', "%28")
        .replace(')', "%29")
}

impl AppState {
    fn meta_file(&self) -> PathBuf {
        self.data.join("external-meta.json")
    }

    fn meta_all(&self) -> BTreeMap<String, ExtMeta> {
        std::fs::read(self.meta_file())
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default()
    }

    /// 외부 파일의 노트·책갈피 (없으면 빈 것)
    pub(crate) fn ext_meta(&self, path: &str) -> ExtMeta {
        self.meta_all().remove(path).unwrap_or_default()
    }

    /// 노트·책갈피·만든 날 고치기 — 시트는 info.json, 외부 파일은 앱 폴더 목록
    fn edit_meta(
        &self,
        path: &str,
        f: impl FnOnce(&mut Vec<Note>, &mut Vec<Bookmark>, &mut Option<String>),
    ) -> R<()> {
        if is_text_file(Path::new(path)) {
            let mut all = self.meta_all();
            let m = all.entry(path.to_string()).or_default();
            f(&mut m.notes, &mut m.bookmarks, &mut m.created);
            if m.notes.is_empty() && m.bookmarks.is_empty() && m.created.is_none() {
                all.remove(path);
            }
            let json = serde_json::to_string_pretty(&all).map_err(e)?;
            geulbang_store::write_atomic(&self.meta_file(), json.as_bytes()).map_err(e)
        } else {
            self.save_info(path, |i| {
                let mut c = Some(i.created.clone());
                f(&mut i.notes, &mut i.bookmarks, &mut c);
                if let Some(c) = c {
                    i.created = c;
                }
            })
            .map(|_| ())
        }
    }

    /// 첨부파일 폴더
    fn attach_dir(&self, path: &str) -> R<PathBuf> {
        let p = Path::new(path);
        if is_text_file(p) {
            let stem = p.file_stem().and_then(|x| x.to_str()).unwrap_or("파일");
            Ok(p.parent()
                .ok_or("잘못된 경로")?
                .join(format!("{stem}_첨부")))
        } else {
            Ok(p.join("files"))
        }
    }

    /// 본문 그림 폴더와 글 안에서 쓸 앞부분
    fn media_dir(&self, path: &str) -> R<(PathBuf, &'static str)> {
        let p = Path::new(path);
        if is_text_file(p) {
            Ok((p.parent().ok_or("잘못된 경로")?.join("images"), "images"))
        } else {
            Ok((p.join("media"), "media"))
        }
    }

    pub fn extras(&self, path: &str) -> R<Extras> {
        let (notes, bookmarks) = if is_text_file(Path::new(path)) {
            let m = self.ext_meta(path);
            (m.notes, m.bookmarks)
        } else {
            let (i, _) = self.lib.load_sheet(Path::new(path)).map_err(e)?;
            (i.notes, i.bookmarks)
        };
        let mut attachments = Vec::new();
        if let Ok(rd) = std::fs::read_dir(self.attach_dir(path)?) {
            for en in rd.flatten() {
                let p = en.path();
                let name = en.file_name().to_string_lossy().into_owned();
                if !p.is_file() || name.starts_with('.') {
                    continue;
                }
                attachments.push(Attachment {
                    size: en.metadata().map(|m| m.len()).unwrap_or(0),
                    image: is_image(&p),
                    path: s(&p),
                    name,
                });
            }
        }
        attachments.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(Extras {
            notes,
            bookmarks,
            attachments,
        })
    }

    pub fn add_note(&self, path: &str, text: &str) -> R<Extras> {
        let n = Note {
            id: new_id(),
            text: text.into(),
            created: now_rfc3339(),
        };
        self.edit_meta(path, |notes, _, _| notes.push(n))?;
        self.extras(path)
    }

    pub fn update_note(&self, path: &str, id: &str, text: &str) -> R<Extras> {
        self.edit_meta(path, |notes, _, _| {
            if let Some(n) = notes.iter_mut().find(|n| n.id == id) {
                n.text = text.into();
            }
        })?;
        self.extras(path)
    }

    pub fn delete_note(&self, path: &str, id: &str) -> R<Extras> {
        self.edit_meta(path, |notes, _, _| notes.retain(|n| n.id != id))?;
        self.extras(path)
    }

    pub fn add_bookmark(&self, path: &str, label: &str, anchor: &str) -> R<Extras> {
        let b = Bookmark {
            id: new_id(),
            label: label.chars().take(60).collect(),
            anchor: anchor.chars().take(120).collect(),
        };
        self.edit_meta(path, |_, bs, _| {
            if !bs.iter().any(|x| x.anchor == b.anchor) {
                bs.push(b)
            }
        })?;
        self.extras(path)
    }

    pub fn delete_bookmark(&self, path: &str, id: &str) -> R<Extras> {
        self.edit_meta(path, |_, bs, _| bs.retain(|b| b.id != id))?;
        self.extras(path)
    }

    /// 만든 날 고치기 (RFC 3339 또는 YYYY-MM-DD)
    pub fn set_created(&self, path: &str, when: &str) -> R<()> {
        let when = if when.len() == 10 {
            format!("{when}T00:00:00Z")
        } else {
            when.to_string()
        };
        if when.len() < 10 || geulbang_core::goals::weekday(&when[..10]).is_none() {
            return Err("날짜 모양이 잘못되었습니다".into());
        }
        self.edit_meta(path, |_, _, c| *c = Some(when))
    }

    /// 파일 붙이기 (복사)
    pub fn attach(&self, path: &str, files: &[String]) -> R<Extras> {
        let dir = self.attach_dir(path)?;
        std::fs::create_dir_all(&dir).map_err(e)?;
        for f in files {
            let src = Path::new(f);
            let name = clean_name(&src.file_name().ok_or("잘못된 파일")?.to_string_lossy());
            std::fs::copy(src, unique(&dir, &name)).map_err(e)?;
        }
        self.extras(path)
    }

    /// 첨부파일 떼기 (휴지통으로)
    pub fn detach(&self, path: &str, name: &str) -> R<Extras> {
        let src = self.attach_dir(path)?.join(clean_name(name));
        let to = self
            .lib
            .root()
            .join("trash")
            .join(format!("file-{}", new_id()));
        std::fs::create_dir_all(&to).map_err(e)?;
        std::fs::rename(&src, to.join(clean_name(name))).map_err(e)?;
        geulbang_store::write_atomic(&to.join(".origin-path"), s(&src).as_bytes()).map_err(e)?;
        self.extras(path)
    }

    /// 붙여 넣거나 끌어 온 그림 저장 → 본문에 넣을 상대 경로
    pub fn save_image(&self, path: &str, name: &str, bytes: &[u8]) -> R<String> {
        let (dir, prefix) = self.media_dir(path)?;
        std::fs::create_dir_all(&dir).map_err(e)?;
        let mut name = clean_name(name);
        if !is_image(Path::new(&name)) {
            name.push_str(".png");
        }
        let to = unique(&dir, &name);
        geulbang_store::write_atomic(&to, bytes).map_err(e)?;
        let file = to.file_name().map(|x| x.to_string_lossy().into_owned());
        Ok(md_path(&format!("{prefix}/{}", file.unwrap_or_default())))
    }

    /// 컴퓨터의 그림 파일을 본문 그림 폴더로 복사
    pub fn copy_image(&self, path: &str, src: &str) -> R<String> {
        let src = Path::new(src);
        if !is_image(src) {
            return Err("그림 파일이 아닙니다".into());
        }
        let bytes = std::fs::read(src).map_err(e)?;
        let name = src.file_name().ok_or("잘못된 파일")?.to_string_lossy();
        self.save_image(path, &name, &bytes)
    }

    /// 이 시트·파일을 가리키는 다른 글들
    pub fn backlinks(&self, path: &str) -> R<Vec<Found>> {
        let p = Path::new(path);
        let needles: Vec<String> = if is_text_file(p) {
            let name = p
                .file_name()
                .ok_or("잘못된 경로")?
                .to_string_lossy()
                .into_owned();
            vec![format!("{name})"), format!("{})", md_path(&name))]
        } else {
            let (info, _) = self.lib.load_sheet(p).map_err(e)?;
            vec![format!("{SHEET_LINK}{}", info.id)]
        };
        // 색인은 링크 주소를 빼고 담으므로 글을 직접 훑는다 (개인 라이브러리 크기면 충분히 빠름)
        let dirs: Vec<PathBuf> = self.paths.lock().unwrap().values().cloned().collect();
        let mut out: Vec<Found> = dirs
            .into_iter()
            .map(|d| s(&d))
            .filter(|d| d != path)
            .filter_map(|d| {
                let doc = self.load(&d).ok()?;
                let at = needles.iter().find_map(|n| doc.text.find(n.as_str()))?;
                let (title, _) = geulbang_markup::title_and_preview(&doc.text, 0);
                let line_start = doc.text[..at].rfind('\n').map_or(0, |i| i + 1);
                let line_end = doc.text[at..].find('\n').map_or(doc.text.len(), |i| at + i);
                Some(Found {
                    path: d,
                    title,
                    snippet: geulbang_markup::plain_line(&doc.text[line_start..line_end]),
                    score: 0,
                })
            })
            .collect();
        out.sort_by(|a, b| a.title.cmp(&b.title));
        Ok(out)
    }

    /// 링크 주소 → 열 시트·파일 경로 (글방 안의 것이 아니면 None)
    pub fn resolve_link(&self, from: &str, url: &str) -> R<Option<String>> {
        if let Some(id) = url.strip_prefix(SHEET_LINK) {
            let id = id.trim_end_matches('/');
            return Ok(self.paths.lock().unwrap().get(id).map(|p| s(p)));
        }
        if url.contains("://") || url.starts_with("mailto:") || url.starts_with('#') {
            return Ok(None);
        }
        let from = Path::new(from);
        if !is_text_file(from) {
            return Ok(None);
        }
        let rel = url.split('#').next().unwrap_or("");
        let rel = rel
            .replace("%20", " ")
            .replace("%28", "(")
            .replace("%29", ")")
            .replace("%25", "%");
        let target = if rel.starts_with('/') {
            PathBuf::from(&rel)
        } else {
            from.parent().ok_or("잘못된 경로")?.join(&rel)
        };
        Ok((target.is_file() && is_text_file(&target)).then(|| s(&target)))
    }

    fn project_info(&self, project: &str) -> R<ProjectInfo> {
        let b = std::fs::read(Path::new(project).join("project.json")).map_err(e)?;
        serde_json::from_slice(&b).map_err(e)
    }

    /// 프로젝트 전체 통계 (본문만, 추가자료 시트 빼고)
    pub fn project_stats(&self, project: &str) -> R<ProjectStats> {
        let info = self.project_info(project)?;
        let main = Path::new(project).join("main");
        let mut texts = Vec::new();
        for d in self.lib.sheets_under(&main).map_err(e)? {
            if let Ok((i, t)) = self.lib.load_sheet(&d) {
                if !i.material {
                    texts.push(t);
                }
            }
        }
        let all = texts.join("\n\n");
        let st = stats(&all);
        Ok(ProjectStats {
            sheets: texts.len(),
            chars: st.chars,
            chars_no_space: st.chars_no_space,
            words: st.words,
            manuscript_pages: st.manuscript_pages,
            reading_seconds: st.reading_seconds,
            goal: match info.goal {
                Some(g) => Some(self.make_goal_view(g, &st)?),
                None => None,
            },
        })
    }

    pub fn set_project_goal(&self, project: &str, goal: Option<Goal>) -> R<ProjectStats> {
        let mut info = self.project_info(project)?;
        info.goal = goal;
        self.write_project(project, &info)?;
        self.project_stats(project)
    }

    fn write_project(&self, project: &str, info: &ProjectInfo) -> R<()> {
        let json = serde_json::to_string_pretty(info).map_err(e)?;
        geulbang_store::write_atomic(&Path::new(project).join("project.json"), json.as_bytes())
            .map_err(e)
    }

    pub fn rename_project(&self, project: &str, name: &str) -> R<()> {
        let name = name.trim();
        if name.is_empty() {
            return Err("이름이 비었습니다".into());
        }
        let mut info = self.project_info(project)?;
        info.name = name.into();
        self.write_project(project, &info)
    }

    /// 프로젝트 이름·아이콘·색 (Ulysses처럼 프로젝트마다 색 아이콘)
    pub fn set_project_look(
        &self,
        project: &str,
        name: &str,
        icon: Option<String>,
        color: Option<String>,
    ) -> R<()> {
        let mut info = self.project_info(project)?;
        let name = name.trim();
        if !name.is_empty() {
            info.name = name.into();
        }
        info.icon = icon;
        info.color = color;
        self.write_project(project, &info)
    }

    /// 보관함으로 옮기기 / 꺼내기 (글은 그대로, 사이드바에서만 따로)
    pub fn set_project_archived(&self, project: &str, archived: bool) -> R<()> {
        let mut info = self.project_info(project)?;
        info.archived = archived.then(now_rfc3339);
        self.write_project(project, &info)
    }

    /// 프로젝트 템플릿 목록
    pub fn templates(&self, project: &str) -> R<Vec<crate::ops::SheetRow>> {
        let dir = Path::new(project).join("templates");
        std::fs::create_dir_all(&dir).map_err(e)?;
        self.sheets(&s(&dir), false)
    }

    /// 템플릿 글로 새 시트 (그룹 맨 위)
    pub fn new_from_template(&self, template: &str, group: &str) -> R<crate::ops::SheetRow> {
        let (_, text) = self.lib.load_sheet(Path::new(template)).map_err(e)?;
        let today = today();
        let text = text.replace("{{날짜}}", &today).replace("{{date}}", &today);
        self.new_sheet(group, &text)
    }

    /// 프로젝트가 기억하는 내보내기 스타일
    pub fn project_export_style(&self, project: &str) -> R<Option<String>> {
        Ok(self.project_info(project)?.export_style)
    }

    pub fn set_project_export_style(&self, project: &str, style: &str) -> R<()> {
        let mut info = self.project_info(project)?;
        info.export_style = Some(style.to_string());
        self.write_project(project, &info)
    }

    /// 최근 `days`일 쓰기 기록 (오늘 포함, 오래된 날부터)
    pub fn writing_history(&self, days: u32) -> R<Vec<DayCount>> {
        let h = self.history()?;
        let end = today();
        let end_days = geulbang_core::filter::days_from_civil(&end).ok_or("날짜 오류")?;
        Ok((0..days.max(1) as i64)
            .rev()
            .map(|back| {
                let date = civil_date(end_days - back);
                DayCount {
                    count: h.sum(&date, &date),
                    date,
                }
            })
            .collect())
    }
}

/// 1970-01-01부터 날 수 → YYYY-MM-DD
fn civil_date(z: i64) -> String {
    let z = z + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!("{y:04}-{m:02}-{d:02}")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn state() -> (tempfile::TempDir, AppState) {
        let t = tempfile::tempdir().unwrap();
        let st = AppState::open(t.path().join("lib"), t.path().join("data")).unwrap();
        (t, st)
    }

    #[test]
    fn notes_bookmarks_created_on_sheet() {
        let (_t, st) = state();
        let inbox = s(&st.lib.inbox());
        let row = st.new_sheet(&inbox, "# 제목\n\n둘째 줄").unwrap();
        let x = st.add_note(&row.path, "메모 하나").unwrap();
        assert_eq!(x.notes.len(), 1);
        let id = x.notes[0].id.clone();
        let x = st.update_note(&row.path, &id, "고친 메모").unwrap();
        assert_eq!(x.notes[0].text, "고친 메모");
        let x = st.add_bookmark(&row.path, "둘째", "둘째 줄").unwrap();
        let x2 = st.add_bookmark(&row.path, "둘째", "둘째 줄").unwrap();
        assert_eq!(x.bookmarks.len(), 1);
        assert_eq!(x2.bookmarks.len(), 1, "같은 줄은 한 번만");
        st.set_created(&row.path, "2020-03-01").unwrap();
        let doc = st.load(&row.path).unwrap();
        assert_eq!(doc.info.created, "2020-03-01T00:00:00Z");
        assert!(st.set_created(&row.path, "어제").is_err());
        let x = st.delete_note(&row.path, &id).unwrap();
        assert!(x.notes.is_empty());
        // 본문은 그대로
        assert_eq!(doc.text, "# 제목\n\n둘째 줄");
    }

    #[test]
    fn external_meta_and_images() {
        let (t, st) = state();
        let dir = t.path().join("글");
        std::fs::create_dir_all(&dir).unwrap();
        let f = dir.join("가.md");
        std::fs::write(&f, "가").unwrap();
        let fp = s(&f);
        st.add_note(&fp, "노트").unwrap();
        st.set_created(&fp, "2021-01-02").unwrap();
        assert_eq!(st.extras(&fp).unwrap().notes.len(), 1);
        assert_eq!(st.load(&fp).unwrap().info.created, "2021-01-02T00:00:00Z");
        // 그림 저장: 파일 옆 images/
        let r1 = st.save_image(&fp, "붙임 그림.png", b"png").unwrap();
        let r2 = st.save_image(&fp, "붙임 그림.png", b"png2").unwrap();
        assert_eq!(r1, "images/붙임%20그림.png");
        assert_eq!(r2, "images/붙임%20그림-2.png");
        assert!(dir.join("images/붙임 그림-2.png").is_file());
        // 첨부: 가_첨부/
        let src = t.path().join("자료.pdf");
        std::fs::write(&src, "pdf").unwrap();
        let x = st.attach(&fp, &[s(&src)]).unwrap();
        assert_eq!(x.attachments.len(), 1);
        assert!(dir.join("가_첨부/자료.pdf").is_file());
        let x = st.detach(&fp, "자료.pdf").unwrap();
        assert!(x.attachments.is_empty());
        assert!(src.is_file(), "원본은 그대로");
    }

    #[test]
    fn sheet_media_does_not_become_sheet() {
        let (_t, st) = state();
        let inbox = s(&st.lib.inbox());
        let row = st.new_sheet(&inbox, "글").unwrap();
        let r = st.save_image(&row.path, "a.png", b"x").unwrap();
        assert_eq!(r, "media/a.png");
        assert!(Path::new(&row.path).join("media/a.png").is_file());
        assert_eq!(st.sheets(&inbox, true).unwrap().len(), 1);
    }

    #[test]
    fn links_and_backlinks() {
        let (t, st) = state();
        let inbox = s(&st.lib.inbox());
        let a = st.new_sheet(&inbox, "# 가").unwrap();
        let b = st
            .new_sheet(&inbox, &format!("# 나\n\n[가로]({SHEET_LINK}{})", a.id))
            .unwrap();
        let back = st.backlinks(&a.path).unwrap();
        assert_eq!(back.len(), 1);
        assert_eq!(back[0].path, b.path);
        assert_eq!(
            st.resolve_link(&b.path, &format!("{SHEET_LINK}{}", a.id))
                .unwrap()
                .as_deref(),
            Some(a.path.as_str())
        );
        // 외부 파일끼리 상대 링크
        let dir = t.path().join("폴더");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("첫 글.md"), "# 첫").unwrap();
        std::fs::write(dir.join("둘.md"), "# 둘\n\n[첫](첫%20글.md)").unwrap();
        st.add_external(&s(&dir)).unwrap();
        let first = s(&dir.join("첫 글.md"));
        let two = s(&dir.join("둘.md"));
        assert_eq!(
            st.resolve_link(&two, "첫%20글.md").unwrap().as_deref(),
            Some(first.as_str())
        );
        let back = st.backlinks(&first).unwrap();
        assert_eq!(back.len(), 1);
        assert_eq!(back[0].path, two);
        assert_eq!(st.resolve_link(&two, "https://a.b").unwrap(), None);
    }

    #[test]
    fn group_icon_color_edit() {
        let (_t, st) = state();
        let notes = s(&st.lib.root().join("notes"));
        let g = st
            .new_group_with(&notes, "수필", Some("folder".into()), Some("red".into()))
            .unwrap();
        let tree = st.tree().unwrap();
        let n = tree.groups.iter().find(|x| x.path == g).unwrap();
        assert_eq!(
            (n.icon.as_deref(), n.color.as_deref()),
            (Some("folder"), Some("red"))
        );
        st.update_group(&g, "새 이름", Some("star".into()), None)
            .unwrap();
        let tree = st.tree().unwrap();
        let n = tree.groups.iter().find(|x| x.path == g).unwrap();
        assert_eq!(n.name, "새 이름");
        assert_eq!(
            (n.icon.as_deref(), n.color.as_deref()),
            (Some("star"), None)
        );
        assert!(st.new_group_with(&notes, "  ", None, None).is_err());
    }

    #[test]
    fn project_stats_and_history() {
        let (_t, st) = state();
        let p = st.new_project("책").unwrap();
        let main = s(&Path::new(&p).join("main"));
        st.new_sheet(&main, "하나 둘").unwrap();
        let m = st.new_sheet(&main, "자료 자료 자료").unwrap();
        st.save_info(&m.path, |i| i.material = true).unwrap();
        let ps = st.project_stats(&p).unwrap();
        assert_eq!(ps.sheets, 1);
        assert_eq!(ps.words, 2);
        let goal = Goal {
            kind: geulbang_core::GoalKind::AtLeast,
            metric: geulbang_core::GoalMetric::Chars,
            target: 10,
            deadline: None,
            days: vec![],
        };
        // 템플릿 → 새 시트, 이름 바꾸기·보관
        let tpl_dir = s(&Path::new(&p).join("templates"));
        assert!(st.templates(&p).unwrap().is_empty());
        let tpl = st.new_sheet(&tpl_dir, "# 장 제목\n\n{{날짜}} 씀").unwrap();
        assert_eq!(st.templates(&p).unwrap().len(), 1);
        let made = st.new_from_template(&tpl.path, &main).unwrap();
        let made_text = st.load(&made.path).unwrap().text;
        assert_eq!(made_text, format!("# 장 제목\n\n{} 씀", today()));
        st.rename_project(&p, "새 이름").unwrap();
        st.set_project_archived(&p, true).unwrap();
        let tree = st.tree().unwrap();
        let pv = tree.projects.iter().find(|x| x.path == p).unwrap();
        assert_eq!(pv.name, "새 이름");
        assert!(pv.archived);
        st.set_project_archived(&p, false).unwrap();
        st.set_project_export_style(&p, "builtin:book").unwrap();
        assert_eq!(
            st.project_export_style(&p).unwrap().as_deref(),
            Some("builtin:book")
        );
        // 본문 통계에는 템플릿이 들지 않음 (main 밖)
        let ps = st.set_project_goal(&p, Some(goal)).unwrap();
        assert_eq!(ps.sheets, 2);
        assert!(ps.goal.is_some());
        let h = st.writing_history(7).unwrap();
        assert_eq!(h.len(), 7);
        assert_eq!(h.last().unwrap().date, today());
        assert!(h[0].date < h[6].date);
    }
}
