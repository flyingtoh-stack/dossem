//! 글방 v2 — Tauri 껍데기. 명령은 `ops`의 함수를 부르기만 한다.

pub mod ops;

use ops::{AppState, Found, LibraryTree, SheetDoc, SheetRow, R};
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
fn new_group(st: State<AppState>, parent: String, name: String) -> R<String> {
    st.new_group(&parent, &name)
}
#[tauri::command]
fn new_project(st: State<AppState>, name: String) -> R<String> {
    st.new_project(&name)
}
#[tauri::command]
fn trash_sheet(st: State<AppState>, path: String) -> R<()> {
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
) -> R<String> {
    st.export(&paths, &format, &title)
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
fn backup_now(st: State<AppState>) -> R<()> {
    st.backup_now()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let docs = app.path().document_dir()?;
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
            backup_now
        ])
        .build(tauri::generate_context!())
        .expect("글방 v2를 시작하지 못했습니다");

    app.run(|handle, event| {
        // Finder에서 .md 파일을 열면 문서함으로 가져와 연다
        #[cfg(any(target_os = "macos", target_os = "ios"))]
        if let tauri::RunEvent::Opened { urls } = &event {
            for url in urls {
                if let Ok(path) = url.to_file_path() {
                    if let Ok(row) = handle.state::<AppState>().import_file(&path) {
                        let _ = handle.emit("sheet-imported", row.path);
                    }
                }
            }
        }
        let _ = (handle, event);
    });
}
