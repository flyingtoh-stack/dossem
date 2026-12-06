//! 맥 메뉴 막대 — 고르면 화면 쪽에 "menu" 신호(항목 id)를 보낸다.
//! 단축키는 화면 쪽 키 처리와 같은 일을 하므로, 화면 쪽에서 같은 일이 바로 두 번 되지 않게 막는다.

use tauri::menu::{AboutMetadata, Menu, MenuBuilder, MenuItemBuilder, SubmenuBuilder};
use tauri::{AppHandle, Emitter, Runtime};

pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let it = |id: &str, text: &str, acc: Option<&str>| {
        let b = MenuItemBuilder::with_id(id, text);
        match acc {
            Some(a) => b.accelerator(a),
            None => b,
        }
        .build(app)
    };
    let about = AboutMetadata {
        name: Some("글방 v2".into()),
        version: Some(app.package_info().version.to_string()),
        comments: Some("한국어 글쓰기 앱".into()),
        ..Default::default()
    };
    let app_menu = SubmenuBuilder::new(app, "글방 v2")
        .about_with_text("글방 v2 정보", Some(about))
        .separator()
        .item(&it("settings", "설정…", Some("CmdOrCtrl+,"))?)
        .item(&it("checkUpdate", "업데이트 확인…", None)?)
        .separator()
        .services_with_text("서비스")
        .separator()
        .hide_with_text("글방 v2 가리기")
        .hide_others_with_text("기타 가리기")
        .show_all_with_text("모두 보기")
        .separator()
        .quit_with_text("글방 v2 종료")
        .build()?;
    let file = SubmenuBuilder::new(app, "파일")
        .item(&it("newSheet", "새 시트", Some("CmdOrCtrl+N"))?)
        .item(&it("newGroup", "새 그룹…", None)?)
        .item(&it("newWindow", "새 창에서 열기", None)?)
        .separator()
        .item(&it("quickOpen", "빠르게 열기…", Some("CmdOrCtrl+O"))?)
        .item(&it(
            "openFiles",
            "마크다운 파일 열기…",
            Some("Shift+CmdOrCtrl+O"),
        )?)
        .separator()
        .item(&it("export", "내보내기…", Some("Shift+CmdOrCtrl+E"))?)
        .separator()
        .item(&it("importFiles", "Word·RTF·HTML 가져오기…", None)?)
        .item(&it("importFolder", "폴더를 프로젝트로 가져오기…", None)?)
        .item(&it(
            "importProject",
            "프로젝트 파일(.gbproject) 가져오기…",
            None,
        )?)
        .item(&it(
            "exportProject",
            "이 프로젝트를 파일로 내보내기…",
            None,
        )?)
        .separator()
        .item(&it("restoreBackup", "백업 되살리기…", None)?)
        .separator()
        .close_window_with_text("창 닫기")
        .build()?;
    let edit = SubmenuBuilder::new(app, "편집")
        .undo_with_text("실행 취소")
        .redo_with_text("실행 복귀")
        .separator()
        .cut_with_text("오려 두기")
        .copy_with_text("복사하기")
        .paste_with_text("붙여넣기")
        .select_all_with_text("모두 고르기")
        .separator()
        .item(&it("find", "찾기·바꾸기…", Some("CmdOrCtrl+F"))?)
        .item(&it(
            "search",
            "라이브러리에서 찾기…",
            Some("Shift+CmdOrCtrl+F"),
        )?)
        .separator()
        .item(&it("proof", "맞춤법·문법 검사 (교정)", None)?)
        .separator()
        .item(&it("revision", "수정 모드", Some("Shift+CmdOrCtrl+R"))?)
        .item(&it("revAcceptAll", "고친 곳 모두 받기", None)?)
        .item(&it("revRejectAll", "고친 곳 모두 버리기", None)?)
        .item(&it("copyLink", "이 시트 링크 복사", None)?)
        .build()?;
    let para = SubmenuBuilder::new(app, "문단")
        .item(&it("mk:h1", "제목 1", Some("Alt+CmdOrCtrl+1"))?)
        .item(&it("mk:h2", "제목 2", Some("Alt+CmdOrCtrl+2"))?)
        .item(&it("mk:h3", "제목 3", Some("Alt+CmdOrCtrl+3"))?)
        .separator()
        .item(&it("mk:quote", "인용", None)?)
        .item(&it("mk:ul", "목록 (점)", None)?)
        .item(&it("mk:ol", "목록 (번호)", None)?)
        .item(&it("mk:cblock", "코멘트 블록 %%", None)?)
        .separator()
        .item(&it("mk:hr", "구분선", None)?)
        .item(&it("mk:table", "표", None)?)
        .item(&it("mk:toc", "목차 (toc)", None)?)
        .build()?;
    let chars = SubmenuBuilder::new(app, "글자")
        .item(&it("mk:mark", "하이라이트 ::", None)?)
        .item(&it("mk:del", "지울 표시 ||", None)?)
        .item(&it("mk:comment", "인라인 코멘트 ++", None)?)
        .item(&it("mk:code", "코드", None)?)
        .separator()
        .item(&it("mk:fn", "각주", None)?)
        .item(&it("mk:ann", "주석", None)?)
        .item(&it("mk:image", "그림", None)?)
        .build()?;
    let format = SubmenuBuilder::new(app, "서식")
        .item(&it("bold", "굵게", Some("CmdOrCtrl+B"))?)
        .item(&it("italic", "기울임", Some("CmdOrCtrl+I"))?)
        .item(&it("link", "링크", Some("CmdOrCtrl+K"))?)
        .separator()
        .item(&para)
        .item(&chars)
        .separator()
        .item(&it("markup", "마크업 목록…", Some("CmdOrCtrl+9"))?)
        .separator()
        .item(&it("ai", "쓰기 도구…", None)?)
        .item(&it("keywords", "키워드 관리…", None)?)
        .build()?;
    let sort = SubmenuBuilder::new(app, "시트 정렬")
        .item(&it("sort:manual", "수동", None)?)
        .item(&it("sort:created", "만든 날", None)?)
        .item(&it("sort:modified", "고친 날", None)?)
        .item(&it("sort:title", "제목", None)?)
        .separator()
        .item(&it("sortRev", "거꾸로", None)?)
        .build()?;
    let sheet = SubmenuBuilder::new(app, "시트")
        .item(&it("duplicate", "복제", None)?)
        .item(&it("merge", "고른 시트 합치기", Some("CmdOrCtrl+J"))?)
        .item(&it("split", "커서 자리에서 나누기", None)?)
        .separator()
        .item(&it("favorite", "즐겨찾기 넣기·빼기", None)?)
        .item(&it("material", "추가자료로·풀기", None)?)
        .separator()
        .item(&it("trash", "휴지통으로", None)?)
        .build()?;
    let view = SubmenuBuilder::new(app, "보기")
        .item(&it(
            "panes3",
            "라이브러리 · 시트 목록 · 에디터",
            Some("CmdOrCtrl+1"),
        )?)
        .item(&it("panes2", "시트 목록 · 에디터", Some("CmdOrCtrl+2"))?)
        .item(&it("panes1", "에디터만", Some("CmdOrCtrl+3"))?)
        .item(&it("dash", "대시보드", Some("CmdOrCtrl+4"))?)
        .item(&it("hideUI", "집중 (화면 정리)", Some("CmdOrCtrl+."))?)
        .item(&it("typewriter", "타자기 모드", Some("Ctrl+CmdOrCtrl+T"))?)
        .separator()
        .item(&sort)
        .separator()
        .item(&it("zoomIn", "크게", Some("CmdOrCtrl+="))?)
        .item(&it("zoomOut", "작게", Some("CmdOrCtrl+-"))?)
        .item(&it("zoomReset", "실제 크기", Some("CmdOrCtrl+0"))?)
        .separator()
        .fullscreen_with_text("전체 화면")
        .build()?;
    let go = SubmenuBuilder::new(app, "이동")
        .item(&it("back", "뒤로", Some("CmdOrCtrl+["))?)
        .item(&it("fwd", "앞으로", Some("CmdOrCtrl+]"))?)
        .separator()
        .item(&it("nextSheet", "다음 시트", Some("Alt+CmdOrCtrl+Down"))?)
        .item(&it("prevSheet", "이전 시트", Some("Alt+CmdOrCtrl+Up"))?)
        .separator()
        .item(&it("goOpened", "파일 열기", None)?)
        .item(&it("goAll", "모두", None)?)
        .item(&it("goInbox", "문서함", None)?)
        .item(&it("goTrash", "휴지통", None)?)
        .build()?;
    let window = SubmenuBuilder::new(app, "윈도우")
        .minimize_with_text("최소화")
        .maximize_with_text("확대/축소")
        .separator()
        .bring_all_to_front_with_text("모두 앞으로 가져오기")
        .build()?;
    let help = SubmenuBuilder::new(app, "도움말")
        .item(&it("help", "글방 도움말", Some("CmdOrCtrl+?"))?)
        .item(&it("shortcuts", "단축키 목록", None)?)
        .build()?;
    MenuBuilder::new(app)
        .items(&[
            &app_menu, &file, &edit, &format, &sheet, &view, &go, &window, &help,
        ])
        .build()
}

/// 메뉴를 고르면 화면 쪽에 알린다
pub fn on_event<R: Runtime>(app: &AppHandle<R>, id: &str) {
    let _ = app.emit("menu", id.to_string());
}
