//! 자동 백업.
//!
//! - 스냅샷: 라이브러리 폴더 전체를 `backup-<UTC 초>.tar.zst` 한 파일로 (앱 전용 폴더, 동기화 안 함)
//! - 보관 규칙 (Ulysses 41.2와 같은 원칙): 최근 24시간은 **시간마다 1개**, 30일은 **하루 1개**,
//!   12주는 **주마다 1개**, 그보다 오래된 것은 **달마다 1개 영구**. 각 칸에서는 가장 새 것을 남긴다.
//! - 되살리기는 지금 라이브러리를 건드리지 않고 **새 폴더**에 푼다.

use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{BufReader, BufWriter};
use std::path::{Path, PathBuf};

#[derive(Debug, thiserror::Error)]
pub enum BackupError {
    #[error("파일 작업 실패: {0}")]
    Io(#[from] std::io::Error),
    #[error("되살릴 곳이 비어 있지 않음: {0}")]
    NotEmpty(String),
}

pub type Result<T> = std::result::Result<T, BackupError>;

const HOUR: i64 = 3600;
const DAY: i64 = 24 * HOUR;

/// 라이브러리 → 스냅샷 파일. `now`: 유닉스 초(UTC)
pub fn snapshot(library: &Path, backups: &Path, now: i64) -> Result<PathBuf> {
    fs::create_dir_all(backups)?;
    let out = backups.join(format!("backup-{now}.tar.zst"));
    let tmp = backups.join(format!(".backup-{now}.tmp"));
    {
        let enc = zstd::Encoder::new(BufWriter::new(File::create(&tmp)?), 3)?;
        let mut tar = tar::Builder::new(enc);
        tar.follow_symlinks(false);
        tar.append_dir_all(".", library)?;
        let enc = tar.into_inner()?;
        let w = enc.finish()?;
        w.into_inner().map_err(|e| e.into_error())?.sync_all()?;
    }
    fs::rename(&tmp, &out)?;
    Ok(out)
}

/// 스냅샷을 빈 폴더(또는 없는 폴더)에 푼다
pub fn restore(snapshot: &Path, into: &Path) -> Result<()> {
    if into.exists() && fs::read_dir(into)?.next().is_some() {
        return Err(BackupError::NotEmpty(into.display().to_string()));
    }
    fs::create_dir_all(into)?;
    let dec = zstd::Decoder::new(BufReader::new(File::open(snapshot)?))?;
    tar::Archive::new(dec).unpack(into)?;
    Ok(())
}

/// 백업 폴더의 스냅샷 시각들 (오래된 순)
pub fn list(backups: &Path) -> Result<Vec<(i64, PathBuf)>> {
    let mut out = Vec::new();
    if !backups.is_dir() {
        return Ok(out);
    }
    for e in fs::read_dir(backups)? {
        let p = e?.path();
        let name = p.file_name().and_then(|n| n.to_str()).unwrap_or("");
        if let Some(ts) = name
            .strip_prefix("backup-")
            .and_then(|r| r.strip_suffix(".tar.zst"))
            .and_then(|t| t.parse().ok())
        {
            out.push((ts, p));
        }
    }
    out.sort();
    Ok(out)
}

/// 보관 규칙에 따라 남길 시각들
pub fn keep(times: &[i64], now: i64) -> HashSet<i64> {
    let mut sorted: Vec<i64> = times.to_vec();
    sorted.sort_unstable_by(|a, b| b.cmp(a)); // 새 것부터 — 칸마다 처음 만난 것이 가장 새 것
    let mut seen: HashSet<(u8, i64)> = HashSet::new();
    let mut out = HashSet::new();
    for &t in &sorted {
        let age = now - t;
        let bucket = if age < 0 {
            (0, t) // 시계가 뒤로 간 경우: 지우지 않음
        } else if age < DAY {
            (1, t.div_euclid(HOUR))
        } else if age < 30 * DAY {
            (2, t.div_euclid(DAY))
        } else if age < 12 * 7 * DAY {
            (3, (t.div_euclid(DAY) + 3).div_euclid(7)) // 월요일 시작 주
        } else {
            (4, month_index(t))
        };
        if seen.insert(bucket) {
            out.insert(t);
        }
    }
    out
}

/// 규칙에 맞지 않는 스냅샷 파일을 지운다. 지운 개수를 돌려준다.
pub fn prune(backups: &Path, now: i64) -> Result<usize> {
    let all = list(backups)?;
    let keep = keep(&all.iter().map(|(t, _)| *t).collect::<Vec<_>>(), now);
    let mut n = 0;
    for (t, p) in all {
        if !keep.contains(&t) {
            fs::remove_file(p)?;
            n += 1;
        }
    }
    Ok(n)
}

/// 1970-01부터 달 번호 (UTC)
fn month_index(t: i64) -> i64 {
    let (y, m, _) = civil_from_days(t.div_euclid(DAY));
    y * 12 + (m as i64 - 1)
}

fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (if m <= 2 { y + 1 } else { y }, m, d)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn civil() {
        assert_eq!(civil_from_days(0), (1970, 1, 1));
        assert_eq!(civil_from_days(20_427), (2025, 12, 5));
    }

    #[test]
    fn retention_buckets() {
        let now = 1_000 * DAY;
        // 지난 2년 동안 10분마다 한 번 백업했다고 치자
        let times: Vec<i64> = (0..(730 * DAY / 600)).map(|k| now - k * 600).collect();
        let kept = keep(&times, now);
        let hourly = kept.iter().filter(|&&t| now - t < DAY).count();
        let daily = kept
            .iter()
            .filter(|&&t| (DAY..30 * DAY).contains(&(now - t)))
            .count();
        let weekly = kept
            .iter()
            .filter(|&&t| (30 * DAY..84 * DAY).contains(&(now - t)))
            .count();
        let monthly = kept.iter().filter(|&&t| now - t >= 84 * DAY).count();
        assert!((24..=25).contains(&hourly), "시간 {hourly}");
        assert!((29..=30).contains(&daily), "일 {daily}");
        assert!((7..=9).contains(&weekly), "주 {weekly}");
        assert!((21..=23).contains(&monthly), "월 {monthly}");
        assert!(kept.contains(&now), "가장 새 백업은 늘 남긴다");
    }

    #[test]
    fn snapshot_restore_prune() {
        let tmp = tempfile::tempdir().unwrap();
        let lib = tmp.path().join("lib");
        fs::create_dir_all(lib.join("notes/inbox/a.gbsheet")).unwrap();
        fs::write(lib.join("notes/inbox/a.gbsheet/text.md"), "원고 보존").unwrap();
        let bk = tmp.path().join("backups");
        let now = 1_000 * DAY;
        let s1 = snapshot(&lib, &bk, now - 10).unwrap();
        snapshot(&lib, &bk, now - 5).unwrap(); // 같은 시간 칸 → 하나만 남음
        assert_eq!(list(&bk).unwrap().len(), 2);
        assert_eq!(prune(&bk, now).unwrap(), 1);
        assert!(!s1.exists());
        let into = tmp.path().join("restored");
        restore(&list(&bk).unwrap()[0].1, &into).unwrap();
        assert_eq!(
            fs::read_to_string(into.join("notes/inbox/a.gbsheet/text.md")).unwrap(),
            "원고 보존"
        );
        // 비어 있지 않은 곳에는 풀지 않는다
        assert!(restore(&list(&bk).unwrap()[0].1, &into).is_err());
    }
}
