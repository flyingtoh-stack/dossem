//! 옮기기: 폴더 → 프로젝트, 그룹 → 프로젝트, 프로젝트 주고받기(.gbproject = zip), 백업 열어 보고 되살리기

use crate::convert::{file_to_markdown, importable};
use crate::ops::{e, s, AppState, R};
use geulbang_core::{GroupInfo, ProjectInfo};
use serde::Serialize;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

fn hidden(p: &Path) -> bool {
    p.file_name()
        .and_then(|n| n.to_str())
        .is_some_and(|n| n.starts_with('.'))
}

fn sorted_entries(dir: &Path) -> Vec<PathBuf> {
    let mut v: Vec<PathBuf> = std::fs::read_dir(dir)
        .map(|rd| {
            rd.flatten()
                .map(|x| x.path())
                .filter(|p| !hidden(p))
                .collect()
        })
        .unwrap_or_default();
    v.sort_by(|a, b| {
        a.file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .to_lowercase()
            .cmp(
                &b.file_name()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .to_lowercase(),
            )
    });
    v
}

#[derive(Serialize)]
pub struct BackupItem {
    pub ts: i64,
    pub size: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupSheet {
    pub path: String,
    pub title: String,
    pub preview: String,
    pub modified: String,
    /// 어디 있던 시트인지 (문서함·그룹 이름 등)
    pub place: String,
}

impl AppState {
    /// 폴더 하나를 새 프로젝트로: 하위 폴더 → 그룹, 글 파일(.md·.txt·.docx·.rtf·.html) → 시트 (이름 순)
    pub fn import_folder_project(&self, folder: &str) -> R<String> {
        let dir = PathBuf::from(folder);
        if !dir.is_dir() {
            return Err("폴더를 찾을 수 없습니다".into());
        }
        let name = dir
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| "가져온 프로젝트".into());
        let project = PathBuf::from(self.new_project(&name)?);
        let main = project.join("main");
        let mut count = 0;
        self.import_tree(&dir, &main, &mut count)?;
        if count == 0 {
            return Err("그 폴더에 가져올 글 파일이 없습니다 (.md·.txt·.docx·.rtf·.html)".into());
        }
        self.reindex()?;
        Ok(s(&project))
    }

    fn import_tree(&self, from: &Path, group: &Path, count: &mut usize) -> R<()> {
        let entries = sorted_entries(from);
        // 새 시트는 맨 위에 들어가므로 거꾸로 넣어 이름 순서를 지킨다
        for f in entries
            .iter()
            .rev()
            .filter(|p| p.is_file() && importable(p))
        {
            let text = file_to_markdown(f)?;
            self.new_sheet(&s(group), &text)?;
            *count += 1;
        }
        for d in entries.iter().filter(|p| p.is_dir()) {
            let name = d
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .to_string();
            let g = PathBuf::from(self.new_group(&s(group), &name)?);
            self.import_tree(d, &g, count)?;
        }
        Ok(())
    }

    /// 메모의 그룹 하나를 프로젝트로 (안의 시트·하위 그룹을 그대로 본문으로)
    pub fn group_to_project(&self, group: &str) -> R<String> {
        let g = PathBuf::from(group);
        let info: GroupInfo =
            serde_json::from_slice(&std::fs::read(g.join("group.json")).map_err(e)?)
                .map_err(|_| "그룹이 아닙니다".to_string())?;
        if g.starts_with(self.lib.root().join("projects")) {
            return Err("이미 프로젝트 안의 그룹입니다".into());
        }
        let project = PathBuf::from(self.new_project(&info.name)?);
        let main = project.join("main");
        for child in std::fs::read_dir(&g).map_err(e)?.flatten() {
            let p = child.path();
            if p.file_name().is_some_and(|n| n == "group.json") {
                continue;
            }
            std::fs::rename(&p, main.join(p.file_name().unwrap())).map_err(e)?;
        }
        std::fs::remove_file(g.join("group.json")).map_err(e)?;
        std::fs::remove_dir(&g).map_err(e)?;
        self.reindex()?;
        Ok(s(&project))
    }

    /// 프로젝트를 .gbproject(zip) 하나로
    pub fn export_project(&self, project: &str, dest: &str) -> R<()> {
        let root = PathBuf::from(project);
        if !root.join("project.json").is_file() {
            return Err("프로젝트가 아닙니다".into());
        }
        let mut zip = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
        let opt = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);
        fn walk(dir: &Path, out: &mut Vec<PathBuf>) {
            for en in std::fs::read_dir(dir).into_iter().flatten().flatten() {
                let p = en.path();
                if p.is_dir() {
                    walk(&p, out);
                } else {
                    out.push(p);
                }
            }
        }
        let mut files = Vec::new();
        walk(&root, &mut files);
        for f in files {
            let rel = f
                .strip_prefix(&root)
                .map_err(e)?
                .to_string_lossy()
                .replace('\\', "/");
            zip.start_file(rel, opt).map_err(e)?;
            zip.write_all(&std::fs::read(&f).map_err(e)?).map_err(e)?;
        }
        let bytes = zip.finish().map_err(e)?.into_inner();
        geulbang_store::write_atomic(Path::new(dest), &bytes).map_err(e)
    }

    /// .gbproject 가져오기 — 시트 번호를 새로 매겨 내 라이브러리와 겹치지 않게 (프로젝트 안 링크도 고침)
    pub fn import_project(&self, file: &str) -> R<String> {
        let mut z = zip::ZipArchive::new(std::fs::File::open(file).map_err(e)?)
            .map_err(|x| format!("프로젝트 파일을 열 수 없습니다: {x}"))?;
        let mut info: ProjectInfo = {
            let mut s = String::new();
            z.by_name("project.json")
                .map_err(|_| "project.json이 없습니다 — 글방 프로젝트 파일이 아닙니다".to_string())?
                .read_to_string(&mut s)
                .map_err(e)?;
            serde_json::from_str(&s).map_err(e)?
        };
        info.id = geulbang_core::new_id();
        if self
            .lib
            .projects()
            .map_err(e)?
            .iter()
            .any(|(_, p)| p.name == info.name)
        {
            info.name = format!("{} (가져옴)", info.name);
        }
        let dir = self.lib.root().join("projects").join(&info.id);
        // 시트 번호 바꾸기 표: 옛 id → 새 id
        let mut ids: Vec<(String, String)> = Vec::new();
        for i in 0..z.len() {
            let name = z.by_index(i).map_err(e)?.name().to_string();
            for part in name.split('/') {
                if let Some(old) = part.strip_suffix(".gbsheet") {
                    if !ids.iter().any(|(o, _)| o == old) {
                        ids.push((old.to_string(), geulbang_core::new_id()));
                    }
                }
            }
        }
        let rename = |path: &str| -> String {
            path.split('/')
                .map(|part| {
                    match part
                        .strip_suffix(".gbsheet")
                        .and_then(|o| ids.iter().find(|(x, _)| x == o))
                    {
                        Some((_, n)) => format!("{n}.gbsheet"),
                        None => part.to_string(),
                    }
                })
                .collect::<Vec<_>>()
                .join("/")
        };
        for i in 0..z.len() {
            let mut f = z.by_index(i).map_err(e)?;
            let Some(safe) = f.enclosed_name() else {
                continue; // 바깥으로 나가는 경로는 무시
            };
            let rel = rename(&safe.to_string_lossy().replace('\\', "/"));
            if f.is_dir() {
                continue;
            }
            let mut bytes = Vec::new();
            f.read_to_end(&mut bytes).map_err(e)?;
            if rel == "project.json" {
                bytes = serde_json::to_vec_pretty(&info).map_err(e)?;
            } else if rel.ends_with(".gbsheet/info.json") || rel.ends_with(".gbsheet/text.md") {
                let mut t = String::from_utf8_lossy(&bytes).to_string();
                for (o, n) in &ids {
                    t = t.replace(o.as_str(), n);
                }
                bytes = t.into_bytes();
            }
            let to = dir.join(&rel);
            std::fs::create_dir_all(to.parent().unwrap()).map_err(e)?;
            std::fs::write(&to, bytes).map_err(e)?;
        }
        std::fs::create_dir_all(dir.join("main")).map_err(e)?;
        self.reindex()?;
        Ok(s(&dir))
    }

    // ---------- 백업 ----------
    pub fn backup_list(&self) -> R<Vec<BackupItem>> {
        let mut v: Vec<BackupItem> = geulbang_backup::list(&self.backups)
            .map_err(e)?
            .into_iter()
            .map(|(ts, p)| BackupItem {
                ts,
                size: std::fs::metadata(p).map(|m| m.len()).unwrap_or(0),
            })
            .collect();
        v.reverse(); // 새것 먼저
        Ok(v)
    }

    /// 백업을 앱 폴더 안에 풀어 둔 곳 (한 번 풀면 다시 씀)
    fn opened_backup(&self, ts: i64) -> R<PathBuf> {
        let into = self.data.join("restored").join(ts.to_string());
        if !into.join("notes").is_dir() {
            let snap = geulbang_backup::list(&self.backups)
                .map_err(e)?
                .into_iter()
                .find(|(t, _)| *t == ts)
                .ok_or("그 백업을 찾을 수 없습니다")?
                .1;
            let _ = std::fs::remove_dir_all(&into);
            geulbang_backup::restore(&snap, &into).map_err(e)?;
        }
        Ok(into)
    }

    /// 백업 안의 시트들 (휴지통 빼고, 고친 날 새것 먼저)
    pub fn backup_sheets(&self, ts: i64) -> R<Vec<BackupSheet>> {
        let root = self.opened_backup(ts)?;
        let lib = geulbang_store::Library::open(&root).map_err(e)?;
        let mut out = Vec::new();
        for dir in lib.sheets_under(&root).map_err(e)? {
            if dir.starts_with(root.join("trash")) {
                continue;
            }
            let Ok((info, text)) = lib.load_sheet(&dir) else {
                continue;
            };
            let (title, preview) = geulbang_markup::title_and_preview(&text, 120);
            let parent = dir.parent().unwrap_or(&root);
            let place = if parent.ends_with("notes/inbox") {
                "문서함".to_string()
            } else {
                serde_json::from_slice::<GroupInfo>(
                    &std::fs::read(parent.join("group.json")).unwrap_or_default(),
                )
                .map(|g| g.name)
                .unwrap_or_else(|_| {
                    parent
                        .file_name()
                        .unwrap_or_default()
                        .to_string_lossy()
                        .to_string()
                })
            };
            out.push(BackupSheet {
                path: s(&dir),
                title,
                preview,
                modified: info.modified,
                place,
            });
        }
        out.sort_by(|a, b| b.modified.cmp(&a.modified));
        Ok(out)
    }

    /// 고른 백업 시트를 문서함에 사본으로 (지금 글은 건드리지 않음)
    pub fn backup_take(&self, paths: &[String]) -> R<usize> {
        let restored = self.data.join("restored");
        let inbox = s(&self.lib.inbox());
        let mut n = 0;
        for p in paths {
            let dir = PathBuf::from(p);
            if !dir.starts_with(&restored) {
                return Err("백업 밖의 시트입니다".into());
            }
            let text = std::fs::read_to_string(dir.join("text.md")).map_err(e)?;
            self.new_sheet(&inbox, &text)?;
            n += 1;
        }
        Ok(n)
    }

    pub fn backup_folder(&self, ts: i64) -> R<String> {
        Ok(s(&self.opened_backup(ts)?))
    }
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
    fn folder_becomes_project() {
        let (t, st) = state();
        let src = t.path().join("내 소설");
        std::fs::create_dir_all(src.join("1부")).unwrap();
        std::fs::write(src.join("가.md"), "# 가").unwrap();
        std::fs::write(src.join("나.txt"), "나").unwrap();
        std::fs::write(src.join("그림.png"), "x").unwrap();
        std::fs::write(src.join("1부/다.html"), "<h2>다</h2>").unwrap();
        let p = st.import_folder_project(&s(&src)).unwrap();
        let main = s(&Path::new(&p).join("main"));
        let titles: Vec<String> = st
            .sheets(&main, false)
            .unwrap()
            .into_iter()
            .map(|r| r.title)
            .collect();
        assert_eq!(titles, ["가", "나"]);
        let tree = st.tree().unwrap();
        let proj = tree.projects.iter().find(|x| x.name == "내 소설").unwrap();
        assert_eq!(proj.groups[0].name, "1부");
        assert_eq!(
            st.sheets(&proj.groups[0].path, false).unwrap()[0].title,
            "다"
        );
    }

    #[test]
    fn group_to_project_and_zip_roundtrip() {
        let (t, st) = state();
        let notes = s(&st.lib.root().join("notes"));
        let g = st.new_group(&notes, "수필").unwrap();
        let a = st.new_sheet(&g, "# 첫 글").unwrap();
        st.new_sheet(&g, &format!("# 둘째\n\n[첫 글](geulbang://sheet/{})", a.id))
            .unwrap();
        let p = st.group_to_project(&g).unwrap();
        assert!(!Path::new(&g).exists());
        let main = s(&Path::new(&p).join("main"));
        assert_eq!(st.sheets(&main, false).unwrap().len(), 2);
        // 주고받기
        let file = t.path().join("수필.gbproject");
        st.export_project(&p, &s(&file)).unwrap();
        let q = st.import_project(&s(&file)).unwrap();
        assert_ne!(p, q);
        let rows = st.sheets(&s(&Path::new(&q).join("main")), false).unwrap();
        assert_eq!(rows.len(), 2);
        assert!(rows.iter().all(|r| r.id != a.id), "새 번호");
        let second = rows.iter().find(|r| r.title == "둘째").unwrap();
        let first = rows.iter().find(|r| r.title == "첫 글").unwrap();
        let (_, text) = st.lib.load_sheet(Path::new(&second.path)).unwrap();
        assert!(text.contains(&first.id), "프로젝트 안 링크도 새 번호로");
        let tree = st.tree().unwrap();
        assert!(tree.projects.iter().any(|x| x.name == "수필 (가져옴)"));
    }

    #[test]
    fn backup_browse_and_take() {
        let (_t, st) = state();
        let inbox = s(&st.lib.inbox());
        st.new_sheet(&inbox, "# 옛 글\n\n소중한 문장").unwrap();
        st.backup_now().unwrap();
        let b = st.backup_list().unwrap();
        assert_eq!(b.len(), 1);
        let sheets = st.backup_sheets(b[0].ts).unwrap();
        assert_eq!(sheets[0].title, "옛 글");
        assert_eq!(sheets[0].place, "문서함");
        assert_eq!(st.backup_take(&[sheets[0].path.clone()]).unwrap(), 1);
        assert_eq!(st.sheets(&inbox, false).unwrap().len(), 2);
        assert!(st.backup_take(std::slice::from_ref(&inbox)).is_err());
    }
}
