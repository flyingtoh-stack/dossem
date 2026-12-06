//! 글방 v2 — Tauri 껍데기. 명령은 `ops`의 함수를 부르기만 한다.

pub mod ai;
pub mod arrange;
pub mod convert;
pub mod dragpb;
pub mod external;
pub mod extras;
pub mod filters;
pub mod fonts;
pub mod keywords;
pub mod menu;
pub mod ops;
pub mod publish;
mod share;
pub mod styles;
pub mod transfer;
pub mod updater;

use ops::{AppState, Found, LibraryTree, SheetDoc, SheetRow, TreeNode, R};
#[cfg(any(target_os = "macos", target_os = "ios"))]
use tauri::Emitter;
use tauri::{Manager, State};

#[tauri::command]
fn library_tree(st: State<AppState>) -> R<LibraryTree> {
    st.tree()
}
#[tauri::command]
fn list_sheets(st: State<AppState>, dir: String, deep: bool) -> R<Vec<SheetRow>> {
    st.sheets(&dir, deep)
}
#[tauri::command]
fn load_sheet(st: State<AppState>, path: String) -> R<SheetDoc> {
    st.load(&path)
}
#[tauri::command]
fn save_sheet(st: State<AppState>, path: String, text: String) -> R<SheetRow> {
    st.save(&path, &text)
}
#[tauri::command]
fn new_sheet(st: State<AppState>, group: String, text: Option<String>) -> R<SheetRow> {
    st.new_sheet(&group, text.as_deref().unwrap_or(""))
}
#[tauri::command]
fn new_group(
    st: State<AppState>,
    parent: String,
    name: String,
    icon: Option<String>,
    color: Option<String>,
) -> R<String> {
    st.new_group_with(&parent, &name, icon, color)
}
#[tauri::command]
fn update_group(
    st: State<AppState>,
    path: String,
    name: String,
    icon: Option<String>,
    color: Option<String>,
) -> R<()> {
    st.update_group(&path, &name, icon, color)
}
#[tauri::command]
fn new_project(st: State<AppState>, name: String) -> R<String> {
    st.new_project(&name)
}
#[tauri::command]
fn trash_sheet(st: State<AppState>, path: String) -> R<String> {
    st.trash(&path)
}
#[tauri::command]
fn restore_sheet(st: State<AppState>, path: String) -> R<String> {
    st.restore(&path)
}
#[tauri::command]
fn move_sheet(st: State<AppState>, path: String, group: String) -> R<String> {
    st.move_to(&path, &group)
}
#[tauri::command]
fn set_flags(
    st: State<AppState>,
    path: String,
    material: Option<bool>,
    favorite: Option<bool>,
    keywords: Option<Vec<String>>,
) -> R<SheetRow> {
    st.save_info(&path, |i| {
        if let Some(m) = material {
            i.material = m;
        }
        if let Some(f) = favorite {
            i.favorite = f;
        }
        if let Some(k) = keywords {
            i.keywords = k
                .iter()
                .map(|x| geulbang_core::keywords::normalize(x))
                .filter(|x| !x.is_empty())
                .collect();
        }
    })
}
#[tauri::command]
fn quick_open(st: State<AppState>, query: String) -> R<Vec<Found>> {
    st.quick_open(&query)
}
#[tauri::command]
fn search(st: State<AppState>, query: String) -> R<Vec<Found>> {
    st.search(&query)
}
#[tauri::command]
fn export_sheets(
    st: State<AppState>,
    paths: Vec<String>,
    format: String,
    title: String,
    style: Option<String>,
) -> R<String> {
    st.export(&paths, &format, &title, style.as_deref().unwrap_or(""))
}
#[tauri::command]
fn write_file(path: String, content: String) -> R<()> {
    geulbang_store::write_atomic(std::path::Path::new(&path), content.as_bytes())
        .map_err(|e| e.to_string())
}
#[tauri::command]
fn set_goal(st: State<AppState>, path: String, goal: Option<geulbang_core::Goal>) -> R<SheetRow> {
    st.set_goal(&path, goal)
}
#[tauri::command]
fn goal_view(st: State<AppState>, path: String) -> R<Option<ops::GoalView>> {
    st.goal_view(&path)
}
#[tauri::command]
fn split_sheet(st: State<AppState>, path: String, at: usize) -> R<SheetRow> {
    st.split(&path, at)
}
#[tauri::command]
fn merge_sheets(st: State<AppState>, paths: Vec<String>) -> R<SheetRow> {
    st.merge(&paths)
}
#[tauri::command]
fn external_tree(st: State<AppState>) -> Vec<TreeNode> {
    st.external_tree()
}
#[tauri::command]
fn add_external(st: State<AppState>, folder: String) -> R<()> {
    st.add_external(&folder)
}
#[tauri::command]
fn remove_external(st: State<AppState>, folder: String) -> R<()> {
    st.remove_external(&folder)
}
#[tauri::command]
fn list_files(st: State<AppState>, dir: String, deep: bool) -> R<Vec<SheetRow>> {
    st.list_files(&dir, deep)
}
#[tauri::command]
fn new_file(st: State<AppState>, dir: String, text: Option<String>) -> R<SheetRow> {
    st.new_file(&dir, text.as_deref().unwrap_or(""))
}
#[tauri::command]
fn trash_file(st: State<AppState>, path: String) -> R<String> {
    st.trash_file(&path)
}
#[tauri::command]
fn open_file(st: State<AppState>, path: String) -> R<String> {
    st.open_file(&path)
}
/// 공유용 임시 내보내기 → 파일 경로
#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn export_temp(
    app: tauri::AppHandle,
    st: State<AppState>,
    paths: Vec<String>,
    format: String,
    title: String,
    style: Option<String>,
    author: Option<String>,
    cover: Option<String>,
) -> R<String> {
    st.export_temp(
        &app.path().app_cache_dir().map_err(|x| x.to_string())?,
        &paths,
        &format,
        &title,
        style.as_deref().unwrap_or(""),
        author.as_deref().unwrap_or(""),
        cover.as_deref().filter(|c| !c.is_empty()),
    )
}
// 공유: 맥 AppKit은 주 스레드에서 — 동기 명령은 주 스레드에서 돈다
#[tauri::command]
fn share_targets(path: String) -> Vec<share::ShareTarget> {
    share::targets(&path)
}
#[tauri::command]
fn share_perform(path: String, id: usize) -> R<()> {
    share::perform(&path, id)
}
/// 다른 앱(카탈로그 등)에서 끌어 온 그림: 파일 경로가 없을 때 맥 끌기 클립보드에서 꺼낸다 (주 스레드 밖에서)
#[tauri::command]
async fn drag_grab(app: tauri::AppHandle) -> R<dragpb::DragGrab> {
    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|x| x.to_string())?
        .join("dropped");
    Ok(dragpb::grab(&dir))
}
/// 웹 주소의 그림 받아 오기 → 임시 파일 경로
#[tauri::command]
async fn fetch_image(app: tauri::AppHandle, url: String) -> R<String> {
    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|x| x.to_string())?
        .join("dropped");
    dragpb::fetch_image(&url, &dir)
}
/// 이 창의 맥 NSView (공유 메뉴를 띄울 자리)
fn view_ptr(w: &tauri::WebviewWindow) -> *mut std::ffi::c_void {
    #[cfg(target_os = "macos")]
    {
        w.ns_view().unwrap_or(std::ptr::null_mut())
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = w;
        std::ptr::null_mut()
    }
}
/// 맥 기본 공유 메뉴 (파일 하나) — (x, y)는 창 안 위치
#[tauri::command]
fn share_picker(window: tauri::WebviewWindow, path: String, x: f64, y: f64) -> R<()> {
    share::picker(view_ptr(&window), &path, x, y)
}
/// 프로젝트 공유: 프로젝트 파일(.gbproject)로 묶어 맥 기본 공유 메뉴로 (Ulysses ••• › 공유…)
#[tauri::command]
fn share_project(
    app: tauri::AppHandle,
    st: State<AppState>,
    window: tauri::WebviewWindow,
    project: String,
    name: String,
    x: f64,
    y: f64,
) -> R<()> {
    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|x| x.to_string())?
        .join("share-project");
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).map_err(|x| x.to_string())?;
    let safe: String = name
        .chars()
        .map(|c| if "/\\:*?\"<>|".contains(c) { '-' } else { c })
        .collect::<String>()
        .trim()
        .to_string();
    let safe = if safe.is_empty() {
        "프로젝트".to_string()
    } else {
        safe
    };
    let dest = dir.join(format!("{safe}.gbproject"));
    let dest = dest.to_string_lossy().into_owned();
    st.export_project(&project, &dest)?;
    share::picker(view_ptr(&window), &dest, x, y)
}
#[tauri::command]
fn share_mail(path: String) -> R<()> {
    share::mail(&path)
}
#[tauri::command]
fn open_with_apps(path: String) -> Vec<share::OpenApp> {
    share::apps(&path)
}
#[tauri::command]
fn open_with(path: String, app: String) -> R<()> {
    share::open_with(&path, &app)
}
#[tauri::command]
fn close_file(st: State<AppState>, path: String) -> R<()> {
    st.close_file(&path)
}
#[tauri::command]
fn opened_rows(st: State<AppState>) -> R<Vec<SheetRow>> {
    st.opened_rows()
}
#[tauri::command]
fn import_to_inbox(st: State<AppState>, path: String) -> R<SheetRow> {
    st.import_to_inbox(&path)
}
#[tauri::command]
fn list_filters(st: State<AppState>) -> Vec<geulbang_core::filter::Filter> {
    st.filters()
}
#[tauri::command]
fn save_filter(
    st: State<AppState>,
    filter: geulbang_core::filter::Filter,
) -> R<geulbang_core::filter::Filter> {
    st.save_filter(filter)
}
#[tauri::command]
fn delete_filter(st: State<AppState>, id: String) -> R<()> {
    st.delete_filter(&id)
}
#[tauri::command]
fn run_filter(st: State<AppState>, id: String) -> R<Vec<SheetRow>> {
    st.run_filter(&id)
}
#[tauri::command]
fn sheet_extras(st: State<AppState>, path: String) -> R<extras::Extras> {
    st.extras(&path)
}
#[tauri::command]
fn add_note(st: State<AppState>, path: String, text: String) -> R<extras::Extras> {
    st.add_note(&path, &text)
}
#[tauri::command]
fn update_note(st: State<AppState>, path: String, id: String, text: String) -> R<extras::Extras> {
    st.update_note(&path, &id, &text)
}
#[tauri::command]
fn delete_note(st: State<AppState>, path: String, id: String) -> R<extras::Extras> {
    st.delete_note(&path, &id)
}
#[tauri::command]
fn add_bookmark(
    st: State<AppState>,
    path: String,
    label: String,
    anchor: String,
) -> R<extras::Extras> {
    st.add_bookmark(&path, &label, &anchor)
}
#[tauri::command]
fn delete_bookmark(st: State<AppState>, path: String, id: String) -> R<extras::Extras> {
    st.delete_bookmark(&path, &id)
}
#[tauri::command]
fn set_created(st: State<AppState>, path: String, when: String) -> R<()> {
    st.set_created(&path, &when)
}
#[tauri::command]
fn attach_files(st: State<AppState>, path: String, files: Vec<String>) -> R<extras::Extras> {
    st.attach(&path, &files)
}
#[tauri::command]
fn detach_file(st: State<AppState>, path: String, name: String) -> R<extras::Extras> {
    st.detach(&path, &name)
}
#[tauri::command]
fn save_image(st: State<AppState>, path: String, name: String, data: String) -> R<String> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data.as_bytes())
        .map_err(|x| x.to_string())?;
    st.save_image(&path, &name, &bytes)
}
#[tauri::command]
fn copy_image(st: State<AppState>, path: String, src: String) -> R<String> {
    st.copy_image(&path, &src)
}
#[tauri::command]
fn backlinks(st: State<AppState>, path: String) -> R<Vec<ops::Found>> {
    st.backlinks(&path)
}
#[tauri::command]
fn resolve_link(st: State<AppState>, from: String, url: String) -> R<Option<String>> {
    st.resolve_link(&from, &url)
}
#[tauri::command]
fn project_stats(st: State<AppState>, project: String) -> R<extras::ProjectStats> {
    st.project_stats(&project)
}
#[tauri::command]
fn set_project_goal(
    st: State<AppState>,
    project: String,
    goal: Option<geulbang_core::Goal>,
) -> R<extras::ProjectStats> {
    st.set_project_goal(&project, goal)
}
#[tauri::command]
fn writing_history(st: State<AppState>, days: u32) -> R<Vec<extras::DayCount>> {
    st.writing_history(days)
}
#[tauri::command]
fn set_project_look(
    st: State<AppState>,
    project: String,
    name: String,
    icon: Option<String>,
    color: Option<String>,
) -> R<()> {
    st.set_project_look(&project, &name, icon, color)
}
#[tauri::command]
fn rename_project(st: State<AppState>, project: String, name: String) -> R<()> {
    st.rename_project(&project, &name)
}
#[tauri::command]
fn set_project_archived(st: State<AppState>, project: String, archived: bool) -> R<()> {
    st.set_project_archived(&project, archived)
}
#[tauri::command]
fn templates(st: State<AppState>, project: String) -> R<Vec<SheetRow>> {
    st.templates(&project)
}
#[tauri::command]
fn new_from_template(st: State<AppState>, template: String, group: String) -> R<SheetRow> {
    st.new_from_template(&template, &group)
}
#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn export_file(
    st: State<AppState>,
    paths: Vec<String>,
    format: String,
    title: String,
    dest: String,
    style: Option<String>,
    author: Option<String>,
    cover: Option<String>,
) -> R<()> {
    st.export_file(
        &paths,
        &format,
        &title,
        &dest,
        style.as_deref().unwrap_or(""),
        author.as_deref().unwrap_or(""),
        cover.as_deref().filter(|c| !c.is_empty()),
    )
}
#[tauri::command]
fn export_style_file(st: State<AppState>, id: String, dest: String) -> R<()> {
    st.export_style_file(&id, &dest)
}
#[tauri::command]
fn import_style_file(st: State<AppState>, file: String) -> R<geulbang_export::ExportStyle> {
    st.import_style_file(&file)
}
#[tauri::command]
fn place_sheet(
    st: State<AppState>,
    path: String,
    group: String,
    before: Option<String>,
) -> R<String> {
    st.place_sheet(&path, &group, before.as_deref())
}
#[tauri::command]
fn place_group(
    st: State<AppState>,
    path: String,
    parent: String,
    before: Option<String>,
) -> R<String> {
    st.place_group(&path, &parent, before.as_deref())
}
#[tauri::command]
fn empty_trash(st: State<AppState>) -> R<usize> {
    st.empty_trash()
}
#[tauri::command]
fn duplicate_sheet(st: State<AppState>, path: String) -> R<SheetRow> {
    st.duplicate(&path)
}
#[tauri::command]
fn project_export_style(st: State<AppState>, project: String) -> R<Option<String>> {
    st.project_export_style(&project)
}
#[tauri::command]
fn set_project_export_style(st: State<AppState>, project: String, style: String) -> R<()> {
    st.set_project_export_style(&project, &style)
}
/// 원고 백업 폴더를 Finder로
#[tauri::command]
fn open_backups(app: tauri::AppHandle, st: State<AppState>) -> R<()> {
    use tauri_plugin_opener::OpenerExt;
    std::fs::create_dir_all(&st.backups).map_err(|x| x.to_string())?;
    app.opener()
        .open_path(st.backups.to_string_lossy(), None::<&str>)
        .map_err(|x| x.to_string())
}
#[tauri::command]
fn export_styles(st: State<AppState>) -> Vec<geulbang_export::ExportStyle> {
    st.export_styles()
}
#[tauri::command]
fn save_export_style(
    st: State<AppState>,
    style: geulbang_export::ExportStyle,
) -> R<geulbang_export::ExportStyle> {
    st.save_export_style(style)
}
#[tauri::command]
fn delete_export_style(st: State<AppState>, id: String) -> R<()> {
    st.delete_export_style(&id)
}
/// 설치된 글꼴 (처음 한 번은 조금 걸림)
#[tauri::command]
async fn installed_fonts() -> Vec<fonts::FontFamily> {
    tauri::async_runtime::spawn_blocking(|| fonts::installed().to_vec())
        .await
        .unwrap_or_default()
}
/// 미리보기용: 고치는 중인 스타일 → CSS (`scope` 안에만)
#[tauri::command]
fn style_css(style: geulbang_export::ExportStyle, scope: String) -> String {
    geulbang_export::style::css(&style, &scope)
}
#[tauri::command]
fn print_css(st: State<AppState>, style: String) -> String {
    st.print_css(&style)
}
#[tauri::command]
fn page_css(st: State<AppState>, style: String, title: String, author: String) -> String {
    st.page_css(&style, &title, &author)
}
#[tauri::command]
fn print_page(window: tauri::WebviewWindow) -> R<()> {
    window.print().map_err(|x| x.to_string())
}
#[tauri::command]
fn open_path(app: tauri::AppHandle, path: String) -> R<()> {
    use tauri_plugin_opener::OpenerExt;
    app.opener()
        .open_path(path, None::<&str>)
        .map_err(|x| x.to_string())
}
#[tauri::command]
fn new_folder(st: State<AppState>, parent: String, name: String) -> R<String> {
    st.new_folder(&parent, &name)
}
#[tauri::command]
fn app_version(app: tauri::AppHandle) -> String {
    app.package_info().version.to_string()
}
#[tauri::command]
async fn check_update(app: tauri::AppHandle) -> R<updater::UpdateInfo> {
    let v = app.package_info().version.to_string();
    tauri::async_runtime::spawn_blocking(move || updater::check(&v))
        .await
        .map_err(|e| e.to_string())?
}
/// 새 버전 받기 → 확인 → 바꿔치기 → 다시 시작
#[tauri::command]
async fn install_update(
    app: tauri::AppHandle,
    st: State<'_, AppState>,
    asset_url: String,
    sha_url: String,
) -> R<()> {
    let running = updater::current_bundle()
        .ok_or("응용 프로그램 폴더의 글방 v2 앱에서만 업데이트할 수 있습니다")?;
    // .dmg 안이나 ‘격리 실행’ 중이면 응용 프로그램 폴더에 설치
    let bundle = updater::install_target(&running, std::path::Path::new("/Applications"));
    // 바꾸기 전에 ① 원고 백업 ② 쓰던 앱을 ‘이전 버전’에 보관
    st.backup_now()?;
    let ver = app.package_info().version.to_string();
    let keep = previous_versions_dir(&st).join(format!("글방 v2 {ver}.app"));
    let work = std::env::temp_dir().join("geulbang-update");
    let b2 = bundle.clone();
    tauri::async_runtime::spawn_blocking(move || -> R<()> {
        let new_app = updater::download_and_unpack(&asset_url, &sha_url, &work)?;
        updater::install(&b2, &new_app, Some(&keep))
    })
    .await
    .map_err(|e| e.to_string())??;
    std::process::Command::new("open")
        .arg("-n")
        .arg(&bundle)
        .spawn()
        .map_err(|e| e.to_string())?;
    app.exit(0);
    Ok(())
}
// ---------- 발행 (비밀은 키체인) ----------
#[tauri::command]
fn publish_accounts(st: State<AppState>) -> Vec<publish::Account> {
    st.publish_accounts()
}
#[tauri::command]
fn save_account(
    st: State<AppState>,
    account: publish::Account,
    secret: String,
) -> R<publish::Account> {
    st.save_account(account, &secret, &publish::Keychain)
}
#[tauri::command]
fn delete_account(st: State<AppState>, id: String) -> R<()> {
    st.delete_account(&id, &publish::Keychain)
}
#[tauri::command]
async fn verify_account(app: tauri::AppHandle, id: String) -> R<String> {
    use tauri::Manager;
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<AppState>()
            .verify_account(&id, &publish::Keychain)
    })
    .await
    .map_err(|x| x.to_string())?
}
/// 만든 그림(진행 이미지 등)을 파일로
#[tauri::command]
fn write_bytes(dest: String, b64: String) -> R<()> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(b64.as_bytes())
        .map_err(|x| x.to_string())?;
    geulbang_store::write_atomic(std::path::Path::new(&dest), &bytes).map_err(|x| x.to_string())
}
#[tauri::command]
fn set_group_goal(st: State<AppState>, group: String, goal: Option<geulbang_core::Goal>) -> R<()> {
    st.set_group_goal(&group, goal)
}
#[tauri::command]
fn set_group_keywords(st: State<AppState>, group: String, keywords: Vec<String>) -> R<()> {
    st.set_group_keywords(&group, keywords)
}
#[tauri::command]
fn group_meta(st: State<AppState>, group: String) -> R<keywords::GroupMeta> {
    st.group_meta(&group)
}
#[tauri::command]
fn import_folder_project(st: State<AppState>, folder: String) -> R<String> {
    st.import_folder_project(&folder)
}
#[tauri::command]
fn group_to_project(st: State<AppState>, group: String) -> R<String> {
    st.group_to_project(&group)
}
#[tauri::command]
fn export_project(st: State<AppState>, project: String, dest: String) -> R<()> {
    st.export_project(&project, &dest)
}
#[tauri::command]
fn import_project(st: State<AppState>, file: String) -> R<String> {
    st.import_project(&file)
}
#[tauri::command]
fn backup_list(st: State<AppState>) -> R<Vec<transfer::BackupItem>> {
    st.backup_list()
}
#[tauri::command]
fn backup_sheets(st: State<AppState>, ts: i64) -> R<Vec<transfer::BackupSheet>> {
    st.backup_sheets(ts)
}
#[tauri::command]
fn backup_take(st: State<AppState>, paths: Vec<String>) -> R<usize> {
    st.backup_take(&paths)
}
#[tauri::command]
fn backup_folder(st: State<AppState>, ts: i64) -> R<String> {
    st.backup_folder(ts)
}
#[tauri::command]
fn all_keywords(st: State<AppState>) -> R<Vec<keywords::KeywordUse>> {
    st.all_keywords()
}
#[tauri::command]
fn rename_keyword(st: State<AppState>, from: String, to: String) -> R<usize> {
    st.rename_keyword(&from, &to)
}
#[tauri::command]
fn delete_keyword(st: State<AppState>, name: String) -> R<usize> {
    st.delete_keyword(&name)
}
#[tauri::command]
fn ai_has_key() -> bool {
    ai::has_key(&publish::Keychain)
}
#[tauri::command]
fn ai_set_key(key: String) -> R<()> {
    ai::set_key(&publish::Keychain, &key)
}
#[tauri::command]
fn ai_delete_key() -> R<()> {
    ai::delete_key(&publish::Keychain)
}
#[tauri::command]
async fn ai_tool(req: ai::ToolReq) -> R<String> {
    tauri::async_runtime::spawn_blocking(move || ai::run_tool(&publish::Keychain, &req))
        .await
        .map_err(|x| x.to_string())?
}
#[tauri::command]
async fn ai_proofread(text: String) -> R<Vec<ai::Issue>> {
    tauri::async_runtime::spawn_blocking(move || ai::proofread(&publish::Keychain, &text))
        .await
        .map_err(|x| x.to_string())?
}
#[tauri::command]
async fn publish_sheets(app: tauri::AppHandle, req: publish::PublishReq) -> R<publish::Published> {
    use tauri::Manager;
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<AppState>().publish(&req, &publish::Keychain)
    })
    .await
    .map_err(|x| x.to_string())?
}

/// 업데이트 때 보관한 이전 버전 앱들이 있는 곳
fn previous_versions_dir(st: &AppState) -> std::path::PathBuf {
    st.data.join("이전 버전")
}
/// 지금 앱이 .dmg 안·‘격리 실행’ 같은 고칠 수 없는 자리에서 돌고 있는가
#[tauri::command]
fn running_readonly() -> bool {
    cfg!(target_os = "macos")
        && updater::current_bundle().is_some_and(|b| updater::is_readonly_location(&b))
}
/// 이전 버전 보관함을 Finder로 열기
#[tauri::command]
fn open_previous_versions(app: tauri::AppHandle, st: State<AppState>) -> R<()> {
    use tauri_plugin_opener::OpenerExt;
    let d = previous_versions_dir(&st);
    std::fs::create_dir_all(&d).map_err(|x| x.to_string())?;
    app.opener()
        .open_path(d.to_string_lossy(), None::<&str>)
        .map_err(|x| x.to_string())
}
#[tauri::command]
fn backup_now(st: State<AppState>) -> R<()> {
    st.backup_now()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .manage(OpenedFiles::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(
            tauri_plugin_window_state::Builder::default()
                // 주 창만 크기·위치 기억 (시트 창은 그때그때)
                .with_filter(|label| label == "main")
                .build(),
        )
        .on_menu_event(|app, ev| menu::on_event(app, ev.id().as_ref()))
        .setup(|app| {
            // 맥 메뉴 막대 (우리말)
            #[cfg(target_os = "macos")]
            {
                let m = menu::build(app.handle())?;
                app.set_menu(m)?;
            }
            let docs = app
                .path()
                .document_dir()
                .or_else(|_| app.path().home_dir().map(|h| h.join("Documents")))?;
            let data = app.path().app_data_dir()?;
            let state = AppState::open(docs.join("글방 라이브러리"), data)
                .map_err(std::io::Error::other)?;
            app.manage(state);
            // 시작할 때 한 번, 그 뒤 한 시간마다 자동 백업 (보관 규칙으로 정리)
            let handle = app.handle().clone();
            std::thread::spawn(move || loop {
                if let Err(err) = handle.state::<AppState>().backup_now() {
                    eprintln!("백업 실패: {err}");
                }
                std::thread::sleep(std::time::Duration::from_secs(3600));
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            library_tree,
            list_sheets,
            load_sheet,
            save_sheet,
            new_sheet,
            new_group,
            new_project,
            trash_sheet,
            restore_sheet,
            move_sheet,
            set_flags,
            quick_open,
            search,
            export_sheets,
            write_file,
            set_goal,
            goal_view,
            split_sheet,
            merge_sheets,
            backup_now,
            app_version,
            check_update,
            install_update,
            external_tree,
            add_external,
            remove_external,
            list_files,
            new_file,
            trash_file,
            open_file,
            close_file,
            export_temp,
            share_targets,
            share_perform,
            share_mail,
            open_with_apps,
            open_with,
            opened_rows,
            import_to_inbox,
            list_filters,
            save_filter,
            delete_filter,
            run_filter,
            new_folder,
            sheet_extras,
            add_note,
            update_note,
            delete_note,
            add_bookmark,
            delete_bookmark,
            set_created,
            attach_files,
            detach_file,
            save_image,
            copy_image,
            backlinks,
            resolve_link,
            project_stats,
            set_project_goal,
            writing_history,
            open_path,
            rename_project,
            set_project_look,
            set_project_archived,
            templates,
            new_from_template,
            export_file,
            page_css,
            print_page,
            open_previous_versions,
            publish_accounts,
            all_keywords,
            import_folder_project,
            export_style_file,
            import_style_file,
            set_group_goal,
            write_bytes,
            set_group_keywords,
            group_meta,
            group_to_project,
            export_project,
            share_picker,
            drag_grab,
            fetch_image,
            share_project,
            import_project,
            backup_list,
            backup_sheets,
            backup_take,
            backup_folder,
            rename_keyword,
            delete_keyword,
            ai_has_key,
            ai_set_key,
            ai_delete_key,
            ai_tool,
            ai_proofread,
            save_account,
            delete_account,
            verify_account,
            publish_sheets,
            export_styles,
            save_export_style,
            delete_export_style,
            print_css,
            style_css,
            installed_fonts,
            running_readonly,
            update_group,
            take_opened_files,
            empty_trash,
            place_sheet,
            place_group,
            duplicate_sheet,
            project_export_style,
            set_project_export_style,
            open_backups
        ])
        .build(tauri::generate_context!())
        .expect("글방 v2를 시작하지 못했습니다");

    app.run(|handle, event| {
        // Finder에서 .md 파일을 열면(더블 클릭·‘다음으로 열기’) 그 자리에서 연다.
        // 앱이 막 켜지는 중이면 화면이 준비되기 전이라 신호를 놓칠 수 있으므로 모아 두었다가 화면이 가져간다.
        #[cfg(any(target_os = "macos", target_os = "ios"))]
        if let tauri::RunEvent::Opened { urls } = &event {
            let files: Vec<String> = urls
                .iter()
                .filter_map(|u| u.to_file_path().ok())
                .map(|p| p.to_string_lossy().into_owned())
                .collect();
            if !files.is_empty() {
                handle
                    .state::<OpenedFiles>()
                    .0
                    .lock()
                    .unwrap()
                    .extend(files);
                let _ = handle.emit("file-opened", ());
                if let Some(w) = handle.get_webview_window("main") {
                    let _ = w.unminimize();
                    let _ = w.show();
                    let _ = w.set_focus();
                }
            }
        }
        let _ = (handle, event);
    });
}

/// Finder에서 열어 달라고 온 파일들 (화면이 가져갈 때까지)
#[derive(Default)]
pub struct OpenedFiles(std::sync::Mutex<Vec<String>>);

/// 기다리던 파일들을 가져가기 — 붙인 폴더로 등록하고 경로를 돌려준다
#[tauri::command]
fn take_opened_files(st: State<AppState>, opened: State<OpenedFiles>) -> Vec<String> {
    let files: Vec<String> = opened.0.lock().unwrap().drain(..).collect();
    files.iter().filter_map(|f| st.open_file(f).ok()).collect()
}
