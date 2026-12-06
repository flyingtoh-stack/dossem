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

    thread_local! {
        /// 떠 있는 공유 메뉴 (닫힐 때까지 붙잡아 둔다)
        static PICKER: std::cell::RefCell<Option<Retained<objc2_app_kit::NSSharingServicePicker>>> =
            const { std::cell::RefCell::new(None) };
    }

    /// 맥 기본 공유 메뉴 (AirDrop·Mail·메시지·메모·카카오톡… · 복사하기 · 확장 프로그램 편집)
    /// `view`는 창의 NSView, (x, y)는 창 안 위치(위에서부터). 주 스레드에서 불러야 한다.
    pub fn picker(view: *mut std::ffi::c_void, path: &str, x: f64, y: f64) -> Result<(), String> {
        use objc2::AllocAnyThread;
        use objc2_app_kit::{NSSharingServicePicker, NSView};
        use objc2_foundation::{NSPoint, NSRect, NSRectEdge, NSSize};
        if objc2_foundation::MainThreadMarker::new().is_none() {
            return Err("공유 메뉴는 주 스레드에서만 열 수 있습니다".into());
        }
        if view.is_null() {
            return Err("창을 찾지 못했습니다".into());
        }
        // SAFETY: 타우리가 준 이 창의 NSView 포인터 (창이 살아 있는 동안 유효)
        let view: &NSView = unsafe { &*(view as *const NSView) };
        let it = items(path);
        let p =
            unsafe { NSSharingServicePicker::initWithItems(NSSharingServicePicker::alloc(), &it) };
        let h = view.bounds().size.height;
        let vy = if view.isFlipped() { y } else { h - y };
        let rect = NSRect::new(NSPoint::new(x, vy), NSSize::new(1.0, 1.0));
        p.showRelativeToRect_ofView_preferredEdge(rect, view, NSRectEdge::MinY);
        PICKER.with(|c| *c.borrow_mut() = Some(p));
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

/// 맥 기본 공유 메뉴 띄우기 (맥이 아니면 오류)
pub fn picker(view: *mut std::ffi::c_void, path: &str, x: f64, y: f64) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        mac::picker(view, path, x, y)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (view, path, x, y);
        Err("공유 메뉴는 맥에서만 됩니다".into())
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
