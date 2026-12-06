//! 공유 (Ulysses 내보내기 ••• 메뉴): 맥 공유 서비스(AirDrop·메시지·메모·Mail…)와 ‘다음으로 열기’.
//! 내보낸 임시 파일을 넘긴다. 맥이 아니면 목록이 비고, 열기는 기본 앱으로.

use serde::Serialize;

#[derive(Serialize)]
pub struct ShareTarget {
    /// 공유 서비스 순번 (보낼 때 다시 넘김)
    pub id: usize,
    pub title: String,
}

#[derive(Serialize)]
pub struct OpenApp {
    pub name: String,
    pub path: String,
}

#[cfg(target_os = "macos")]
mod mac {
    use objc2::rc::Retained;
    use objc2::runtime::AnyObject;
    use objc2_app_kit::{NSSharingService, NSSharingServiceNameComposeEmail, NSWorkspace};
    use objc2_foundation::{NSArray, NSString, NSURL};

    fn items(path: &str) -> Retained<NSArray<AnyObject>> {
        let url = NSURL::fileURLWithPath(&NSString::from_str(path));
        let obj: Retained<AnyObject> = Retained::into_super(Retained::into_super(url));
        NSArray::from_retained_slice(&[obj])
    }

    #[allow(deprecated)]
    pub fn services(path: &str) -> Vec<Retained<NSSharingService>> {
        let it = items(path);
        unsafe { NSSharingService::sharingServicesForItems(&it) }.to_vec()
    }

    pub fn targets(path: &str) -> Vec<super::ShareTarget> {
        services(path)
            .iter()
            .enumerate()
            .map(|(id, s)| super::ShareTarget {
                id,
                title: s.title().to_string(),
            })
            .collect()
    }

    pub fn perform(path: &str, id: usize) -> Result<(), String> {
        let list = services(path);
        let s = list.get(id).ok_or("공유 대상을 찾지 못했습니다")?;
        let it = items(path);
        unsafe { s.performWithItems(&it) };
        Ok(())
    }

    pub fn mail(path: &str) -> Result<(), String> {
        let s = NSSharingService::sharingServiceNamed(unsafe { NSSharingServiceNameComposeEmail })
            .ok_or("Mail을 쓸 수 없습니다")?;
        let it = items(path);
        unsafe { s.performWithItems(&it) };
        Ok(())
    }

    pub fn apps(path: &str) -> Vec<super::OpenApp> {
        let url = NSURL::fileURLWithPath(&NSString::from_str(path));
        let ws = NSWorkspace::sharedWorkspace();
        let mut out: Vec<super::OpenApp> = ws
            .URLsForApplicationsToOpenURL(&url)
            .to_vec()
            .iter()
            .filter_map(|u| u.path().map(|p| p.to_string()))
            .map(|p| super::OpenApp {
                name: std::path::Path::new(&p)
                    .file_stem()
                    .map(|s| s.to_string_lossy().into_owned())
                    .unwrap_or_else(|| p.clone()),
                path: p,
            })
            .collect();
        out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
        out.dedup_by(|a, b| a.path == b.path);
        out
    }
}

/// 공유할 수 있는 곳들
pub fn targets(path: &str) -> Vec<ShareTarget> {
    #[cfg(target_os = "macos")]
    {
        mac::targets(path)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = path;
        Vec::new()
    }
}

/// 공유 보내기 (id = targets 순번)
pub fn perform(path: &str, id: usize) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        mac::perform(path, id)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (path, id);
        Err("공유는 맥에서만 됩니다".into())
    }
}

/// Mail에 첨부
pub fn mail(path: &str) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        mac::mail(path)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = path;
        Err("Mail 첨부는 맥에서만 됩니다".into())
    }
}

/// 이 파일을 열 수 있는 앱들 (다음으로 열기)
pub fn apps(path: &str) -> Vec<OpenApp> {
    #[cfg(target_os = "macos")]
    {
        mac::apps(path)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = path;
        Vec::new()
    }
}

/// 고른 앱(경로 또는 이름)으로 열기
pub fn open_with(path: &str, app: &str) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let ok = std::process::Command::new("open")
            .args(["-a", app, path])
            .status()
            .map_err(|e| e.to_string())?
            .success();
        if ok {
            Ok(())
        } else {
            Err(format!("‘{app}’(으)로 열지 못했습니다"))
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (path, app);
        Err("다음으로 열기는 맥에서만 됩니다".into())
    }
}
