// 릴리스 빌드에서 Windows 콘솔 창을 띄우지 않음 (Mac에는 영향 없음)
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    geulbang_app_lib::run()
}
