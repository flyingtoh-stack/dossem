//! 앱 안 ‘업데이트’ — GitHub Releases(공개 저장소)에서 새 버전을 받아 바꿔 끼우고 다시 시작한다.
//!
//! 1. `releases/latest`에서 태그(v0.3.0)를 읽어 지금 버전과 비교
//! 2. `geulbang-v2-macos.app.tar.gz`와 `.sha256`을 HTTPS로 받아 **SHA-256 확인**
//! 3. 임시 폴더에 풀고, 지금 앱(.app)을 새것으로 바꿔치기 (실패하면 원래대로 되돌림)
//! 4. 새 앱을 열고 지금 앱은 끝낸다
//!
//! 원고(문서 › 글방 라이브러리)는 앱 밖에 있어 업데이트와 상관없다.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};

pub const REPO: &str = "flyingtoh-stack/dossem";
pub const ASSET: &str = "geulbang-v2-macos.app.tar.gz";

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub current: String,
    pub latest: Option<String>,
    pub available: bool,
    pub notes: String,
    pub asset_url: Option<String>,
    pub sha_url: Option<String>,
}

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    #[serde(default)]
    body: Option<String>,
    assets: Vec<Asset>,
}

#[derive(Deserialize)]
struct Asset {
    name: String,
    browser_download_url: String,
}

fn client() -> Result<reqwest::blocking::Client, String> {
    reqwest::blocking::Client::builder()
        .user_agent("geulbang-v2-updater")
        .timeout(std::time::Duration::from_secs(120))
        .build()
        .map_err(|e| e.to_string())
}

/// "0.10.2" > "0.9.9" 처럼 숫자로 비교
pub fn newer(latest: &str, current: &str) -> bool {
    let p = |v: &str| -> Vec<u64> {
        v.trim_start_matches('v')
            .split(['.', '-'])
            .map(|x| x.parse().unwrap_or(0))
            .collect()
    };
    p(latest) > p(current)
}

pub fn check(current: &str) -> Result<UpdateInfo, String> {
    let resp = client()?
        .get(format!(
            "https://api.github.com/repos/{REPO}/releases/latest"
        ))
        .header("Accept", "application/vnd.github+json")
        .send()
        .map_err(|e| format!("인터넷 연결을 확인해 주세요 ({e})"))?;
    if resp.status().as_u16() == 404 {
        return Err(
            "새 버전을 찾을 수 없습니다 (저장소가 공개인지, 배포된 버전이 있는지 확인)".into(),
        );
    }
    let rel: Release = resp
        .error_for_status()
        .map_err(|e| e.to_string())?
        .json()
        .map_err(|e| e.to_string())?;
    let find = |n: &str| {
        rel.assets
            .iter()
            .find(|a| a.name == n)
            .map(|a| a.browser_download_url.clone())
    };
    let latest = rel.tag_name.trim_start_matches('v').to_string();
    let asset_url = find(ASSET);
    Ok(UpdateInfo {
        available: newer(&latest, current) && asset_url.is_some(),
        current: current.into(),
        notes: rel.body.unwrap_or_default(),
        sha_url: find(&format!("{ASSET}.sha256")),
        asset_url,
        latest: Some(latest),
    })
}

fn sha256_hex(data: &[u8]) -> String {
    let d = Sha256::digest(data);
    d.iter().map(|b| format!("{b:02x}")).collect()
}

/// 받은 묶음을 확인하고 풀어서 새 .app 경로를 돌려준다
pub fn download_and_unpack(asset_url: &str, sha_url: &str, work: &Path) -> Result<PathBuf, String> {
    let c = client()?;
    let data = c
        .get(asset_url)
        .send()
        .and_then(|r| r.error_for_status())
        .and_then(|r| r.bytes())
        .map_err(|e| format!("내려받기 실패: {e}"))?;
    let sha = c
        .get(sha_url)
        .send()
        .and_then(|r| r.error_for_status())
        .and_then(|r| r.text())
        .map_err(|e| format!("확인값 내려받기 실패: {e}"))?;
    let expected = sha.split_whitespace().next().unwrap_or("").to_lowercase();
    if expected.len() != 64 || sha256_hex(&data) != expected {
        return Err("받은 파일이 손상되었습니다 (확인값 불일치). 다시 시도해 주세요".into());
    }
    unpack(&data, work)
}

pub fn unpack(data: &[u8], work: &Path) -> Result<PathBuf, String> {
    let _ = std::fs::remove_dir_all(work);
    std::fs::create_dir_all(work).map_err(|e| e.to_string())?;
    tar::Archive::new(flate2::read::GzDecoder::new(data))
        .unpack(work)
        .map_err(|e| format!("풀기 실패: {e}"))?;
    std::fs::read_dir(work)
        .map_err(|e| e.to_string())?
        .flatten()
        .map(|e| e.path())
        .find(|p| p.extension().and_then(|x| x.to_str()) == Some("app"))
        .ok_or_else(|| "묶음 안에 앱이 없습니다".into())
}

/// 지금 실행 중인 .app 묶음 경로 (…/글방 v2.app/Contents/MacOS/실행 파일)
pub fn current_bundle() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let b = exe.parent()?.parent()?.parent()?.to_path_buf();
    (b.extension().and_then(|x| x.to_str()) == Some("app")).then_some(b)
}

/// 지금 앱이 고칠 수 없는 곳에서 실행 중인가 — .dmg 안(/Volumes), 맥의 ‘격리 실행’(AppTranslocation), 쓰기 막힌 폴더
pub fn is_readonly_location(bundle: &Path) -> bool {
    let s = bundle.to_string_lossy();
    if s.contains("/AppTranslocation/") || bundle.starts_with("/Volumes") {
        return true;
    }
    let Some(dir) = bundle.parent() else {
        return true;
    };
    let probe = dir.join(format!(".geulbang-write-test-{}", std::process::id()));
    match std::fs::write(&probe, b"x") {
        Ok(()) => {
            let _ = std::fs::remove_file(&probe);
            false
        }
        Err(_) => true,
    }
}

/// 새 앱을 둘 자리: 지금 자리를 고칠 수 있으면 거기, 아니면 응용 프로그램 폴더(`apps`)
pub fn install_target(current: &Path, apps: &Path) -> PathBuf {
    if is_readonly_location(current) {
        apps.join(
            current
                .file_name()
                .unwrap_or_else(|| std::ffi::OsStr::new("글방 v2.app")),
        )
    } else {
        current.to_path_buf()
    }
}

/// 새 앱 설치: 그 자리에 앱이 있으면 바꿔치기(쓰던 앱은 `keep`에 보관), 없으면 새로 넣기.
/// 맥이 다시 ‘격리 실행’하지 않게 격리 표시(quarantine)를 지운다.
pub fn install(target: &Path, new_app: &Path, keep: Option<&Path>) -> Result<(), String> {
    if target.exists() {
        swap(target, new_app, keep)?;
    } else {
        if let Some(dir) = target.parent() {
            std::fs::create_dir_all(dir)
                .map_err(|e| format!("응용 프로그램 폴더에 넣지 못함: {e}"))?;
        }
        move_dir(new_app, target).map_err(|e| format!("응용 프로그램 폴더에 넣지 못함: {e}"))?;
    }
    #[cfg(target_os = "macos")]
    {
        let _ = std::process::Command::new("xattr")
            .args(["-dr", "com.apple.quarantine"])
            .arg(target)
            .status();
    }
    Ok(())
}

/// 지금 앱을 새 앱으로 바꿔치기. 실패하면 원래 앱을 되돌린다.
/// `keep`이 있으면 쓰던 앱을 그 자리(버전 이름)에 보관하고, 그 폴더에는 최근 3개만 남긴다.
pub fn swap(current: &Path, new_app: &Path, keep: Option<&Path>) -> Result<(), String> {
    let backup = current.with_extension("app.old");
    let _ = std::fs::remove_dir_all(&backup);
    std::fs::rename(current, &backup)
        .map_err(|e| format!("지금 앱을 옮기지 못함 (응용 프로그램 폴더 권한 확인): {e}"))?;
    if let Err(e) = move_dir(new_app, current) {
        let _ = std::fs::rename(&backup, current);
        return Err(format!("새 앱을 넣지 못함: {e}"));
    }
    match keep {
        Some(k) => {
            if let Some(dir) = k.parent() {
                let _ = std::fs::create_dir_all(dir);
            }
            let _ = std::fs::remove_dir_all(k);
            if move_dir(&backup, k).is_err() {
                let _ = std::fs::remove_dir_all(&backup);
            }
            if let Some(dir) = k.parent() {
                prune_versions(dir, 3);
            }
        }
        None => {
            let _ = std::fs::remove_dir_all(&backup);
        }
    }
    Ok(())
}

/// 보관한 이전 버전 앱은 최근 `n`개만
fn prune_versions(dir: &Path, n: usize) {
    let Ok(rd) = std::fs::read_dir(dir) else {
        return;
    };
    let mut apps: Vec<(std::time::SystemTime, std::path::PathBuf)> = rd
        .flatten()
        .filter(|e| e.path().extension().and_then(|x| x.to_str()) == Some("app"))
        .map(|e| {
            (
                e.metadata()
                    .and_then(|m| m.modified())
                    .unwrap_or(std::time::UNIX_EPOCH),
                e.path(),
            )
        })
        .collect();
    apps.sort_by_key(|a| std::cmp::Reverse(a.0));
    for (_, p) in apps.into_iter().skip(n) {
        let _ = std::fs::remove_dir_all(p);
    }
}

/// 같은 디스크면 이름 바꾸기, 아니면 복사
fn move_dir(from: &Path, to: &Path) -> std::io::Result<()> {
    if std::fs::rename(from, to).is_ok() {
        return Ok(());
    }
    copy_dir(from, to)?;
    std::fs::remove_dir_all(from)
}

fn copy_dir(from: &Path, to: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(to)?;
    for e in std::fs::read_dir(from)? {
        let e = e?;
        let t = to.join(e.file_name());
        let ft = e.file_type()?;
        if ft.is_dir() {
            copy_dir(&e.path(), &t)?;
        } else if ft.is_symlink() {
            #[cfg(unix)]
            std::os::unix::fs::symlink(std::fs::read_link(e.path())?, &t)?;
        } else {
            std::fs::copy(e.path(), &t)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn version_compare() {
        assert!(newer("0.10.0", "0.9.9"));
        assert!(newer("v1.0.0", "0.9.0"));
        assert!(!newer("0.2.0", "0.2.0"));
        assert!(!newer("0.1.9", "0.2.0"));
    }

    #[test]
    fn readonly_locations_install_to_applications() {
        let t = tempfile::tempdir().unwrap();
        let apps = t.path().join("Applications");
        let tl = Path::new("/private/var/folders/x/AppTranslocation/ABC/d/글방 v2.app");
        assert_eq!(install_target(tl, &apps), apps.join("글방 v2.app"));
        let dmg = Path::new("/Volumes/글방 v2/글방 v2.app");
        assert_eq!(install_target(dmg, &apps), apps.join("글방 v2.app"));
        let ok = t.path().join("Apps2/글방 v2.app");
        std::fs::create_dir_all(&ok).unwrap();
        assert_eq!(install_target(&ok, &apps), ok, "쓸 수 있는 자리면 그대로");
        // 새로 넣기 (응용 프로그램 폴더에 아직 없을 때)
        let new_app = t.path().join("work/글방 v2.app/Contents");
        std::fs::create_dir_all(&new_app).unwrap();
        std::fs::write(new_app.join("v"), "new").unwrap();
        let target = apps.join("글방 v2.app");
        install(&target, &t.path().join("work/글방 v2.app"), None).unwrap();
        assert_eq!(
            std::fs::read_to_string(target.join("Contents/v")).unwrap(),
            "new"
        );
    }

    #[test]
    fn unpack_and_swap() {
        let t = tempfile::tempdir().unwrap();
        // 가짜 새 앱 묶음 만들기
        let src = t.path().join("src/글방 v2.app/Contents/MacOS");
        std::fs::create_dir_all(&src).unwrap();
        std::fs::write(src.join("geulbang-app"), "new").unwrap();
        let mut buf = Vec::new();
        {
            let enc = flate2::write::GzEncoder::new(&mut buf, flate2::Compression::default());
            let mut tb = tar::Builder::new(enc);
            tb.append_dir_all("글방 v2.app", t.path().join("src/글방 v2.app"))
                .unwrap();
            tb.into_inner().unwrap().finish().unwrap();
        }
        let new_app = unpack(&buf, &t.path().join("work")).unwrap();
        // 지금 앱
        let cur = t.path().join("Applications/글방 v2.app/Contents/MacOS");
        std::fs::create_dir_all(&cur).unwrap();
        std::fs::write(cur.join("geulbang-app"), "old").unwrap();
        let bundle = t.path().join("Applications/글방 v2.app");
        let keep = t.path().join("이전 버전/글방 v2 0.1.0.app");
        swap(&bundle, &new_app, Some(&keep)).unwrap();
        assert_eq!(
            std::fs::read_to_string(keep.join("Contents/MacOS/geulbang-app")).unwrap(),
            "old",
            "쓰던 앱은 이전 버전 폴더에 보관"
        );
        assert_eq!(
            std::fs::read_to_string(bundle.join("Contents/MacOS/geulbang-app")).unwrap(),
            "new"
        );
        assert!(!t.path().join("Applications/글방 v2.app.old").exists());
        assert_eq!(
            sha256_hex(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }
}
