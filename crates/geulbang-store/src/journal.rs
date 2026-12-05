//! 비상 저널: 입력 중인 글을 저장 전에 먼저 남긴다. 앱이 강제로 꺼져도 다음 실행 때 되살린다.
//! 저널은 앱 전용 폴더(동기화 안 함)에 시트 id별 파일 하나. 시트가 정상 저장되면 지운다.

use crate::{write_atomic, Result};
use std::fs;
use std::path::{Path, PathBuf};

pub struct Journal {
    dir: PathBuf,
}

impl Journal {
    pub fn open(dir: impl Into<PathBuf>) -> Result<Self> {
        let dir = dir.into();
        fs::create_dir_all(&dir)?;
        Ok(Self { dir })
    }

    fn path(&self, sheet_id: &str) -> PathBuf {
        self.dir.join(format!("{sheet_id}.md"))
    }

    /// 고친 글을 남긴다 (원자적)
    pub fn record(&self, sheet_id: &str, text: &str) -> Result<()> {
        write_atomic(&self.path(sheet_id), text.as_bytes())
    }

    /// 시트를 정상 저장한 뒤 지운다
    pub fn clear(&self, sheet_id: &str) -> Result<()> {
        match fs::remove_file(self.path(sheet_id)) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
            _ => Ok(()),
        }
    }

    /// 남아 있는 저널들 (시트 id, 글) — 시작할 때 되살리기
    pub fn pending(&self) -> Result<Vec<(String, String)>> {
        let mut out = Vec::new();
        for e in fs::read_dir(&self.dir)? {
            let p = e?.path();
            if p.extension().and_then(|x| x.to_str()) == Some("md") && !is_temp(&p) {
                let id = p.file_stem().unwrap().to_string_lossy().into_owned();
                out.push((id, fs::read_to_string(&p)?));
            }
        }
        out.sort();
        Ok(out)
    }
}

fn is_temp(p: &Path) -> bool {
    p.file_name()
        .and_then(|n| n.to_str())
        .is_some_and(|n| n.starts_with('.'))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn record_pending_clear() {
        let tmp = tempfile::tempdir().unwrap();
        let j = Journal::open(tmp.path()).unwrap();
        j.record("s1", "쓰던 글").unwrap();
        j.record("s2", "다른 글").unwrap();
        j.record("s1", "쓰던 글 더").unwrap();
        assert_eq!(
            j.pending().unwrap(),
            vec![
                ("s1".into(), "쓰던 글 더".into()),
                ("s2".into(), "다른 글".into())
            ]
        );
        j.clear("s1").unwrap();
        j.clear("없음").unwrap();
        assert_eq!(j.pending().unwrap().len(), 1);
    }
}
