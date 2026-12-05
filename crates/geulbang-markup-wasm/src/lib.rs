//! 에디터(CodeMirror)가 부르는 함수들. 결과는 JSON 문자열 — JS에서 `JSON.parse`.
//! 위치는 **UTF-16 단위**로 바꿔 돌려준다(JS 문자열 위치와 같게).

use geulbang_markup::{parse_blocks, parse_inline, sentence_ranges, stats};
use serde::Serialize;
use wasm_bindgen::prelude::*;

#[derive(Serialize)]
struct Span {
    k: String,
    s: usize,
    e: usize,
    ts: usize,
    te: usize,
    xs: Option<usize>,
    xe: Option<usize>,
}

#[derive(Serialize)]
struct Line {
    k: geulbang_markup::BlockKind,
    s: usize,
    e: usize,
    cs: usize,
    i: Vec<Span>,
}

/// 바이트 위치 → UTF-16 위치 변환표 (각 바이트 위치에 대해)
fn utf16_map(text: &str) -> Vec<usize> {
    let mut map = vec![0; text.len() + 1];
    let mut u = 0;
    for (b, c) in text.char_indices() {
        for k in 0..c.len_utf8() {
            map[b + k] = u;
        }
        u += c.len_utf16();
    }
    map[text.len()] = u;
    map
}

/// 문서 전체 해석: 줄마다 종류와 글자 마크업
#[wasm_bindgen]
pub fn analyze(text: &str) -> String {
    let m = utf16_map(text);
    let lines: Vec<Line> = parse_blocks(text)
        .into_iter()
        .map(|b| {
            let code = matches!(
                b.kind,
                geulbang_markup::BlockKind::Code
                    | geulbang_markup::BlockKind::CodeFence { .. }
                    | geulbang_markup::BlockKind::CodeFenceEnd
            );
            let inl = if code {
                vec![]
            } else {
                let line = &text[b.content_start..b.end];
                let o = b.content_start;
                parse_inline(line)
                    .into_iter()
                    .map(|x| Span {
                        k: format!("{:?}", x.kind).to_lowercase(),
                        s: m[o + x.start],
                        e: m[o + x.end],
                        ts: m[o + x.text_start],
                        te: m[o + x.text_end],
                        xs: x.extra.map(|(a, _)| m[o + a]),
                        xe: x.extra.map(|(_, z)| m[o + z]),
                    })
                    .collect()
            };
            Line {
                k: b.kind,
                s: m[b.start],
                e: m[b.end],
                cs: m[b.content_start],
                i: inl,
            }
        })
        .collect();
    serde_json::to_string(&lines).unwrap_or_else(|_| "[]".into())
}

/// 문장 범위들 (한 줄 안, UTF-16)
#[wasm_bindgen]
pub fn sentences(line: &str) -> String {
    let m = utf16_map(line);
    let r: Vec<(usize, usize)> = sentence_ranges(line)
        .into_iter()
        .map(|(a, b)| (m[a], m[b]))
        .collect();
    serde_json::to_string(&r).unwrap_or_else(|_| "[]".into())
}

/// 통계
#[wasm_bindgen]
pub fn text_stats(text: &str) -> String {
    serde_json::to_string(&stats(text)).unwrap_or_else(|_| "{}".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn utf16_positions() {
        let j = analyze("# 가😀 **나**");
        // ‘**나**’ 시작: "# " 2 + "가" 1 + "😀" 2 + " " 1 = 6
        assert!(j.contains(r#""k":"strong","s":6"#), "{j}");
        assert_eq!(sentences("가. 나."), "[[0,2],[3,5]]");
    }
}
