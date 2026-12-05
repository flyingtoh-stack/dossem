//! 글방 마크업 해석기.
//!
//! 입력 방식은 Ulysses식(`::표시::`, `||지울 글||`, `++코멘트++`, `%%` 코멘트 블록 …),
//! 파일 저장은 읽기 쉬운 Markdown 확장(링크 `[글](주소)`, 각주 `^[…]`, 주석 `{글}{>>메모<<}` …).
//! 해석은 **문단(줄) 단위**라 고친 줄만 다시 해석하면 된다. 같은 코드를 에디터(WASM)와 내보내기(네이티브)가 쓴다.

mod block;
mod inline;
mod sentence;
mod stats;

pub use block::{parse_blocks, Block, BlockKind};
pub use inline::{parse_inline, Inline, InlineKind};
pub use sentence::sentence_ranges;
pub use stats::{stats, Stats};
