//! 쓰기 도구(인공지능)·교정 — Claude에 직접 연결한다 (Rust 공식 도구 묶음이 없어 HTTP로).
//! 연결 열쇠는 맥 키체인에만 둔다. 코드·설정 파일에는 남기지 않는다.

use crate::ops::R;
use crate::publish::Secrets;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::time::Duration;

const KEY_ID: &str = "claude-api-key";
const URL: &str = "https://api.anthropic.com/v1/messages";
const MODEL: &str = "claude-opus-5-5";
const API_VERSION: &str = "2026-10-21";
/// 거절되면 다른 모델로 자동으로 다시 (서버 쪽 대체)
const FALLBACK_BETA: &str = "server-side-fallback-2026-07-01";

const SYSTEM: &str = "당신은 한국어 글쓰기를 돕는 꼼꼼한 편집자입니다. \
마크다운 표시(# 제목, **굵게**, _기울임_, 목록 기호 등)는 그대로 지킵니다. \
결과 글만 내놓고, 설명·인사·따옴표·코드 블록 표시는 붙이지 않습니다. \
글쓴이의 뜻과 목소리를 바꾸지 않습니다.";

pub fn has_key(keys: &dyn Secrets) -> bool {
    keys.get(KEY_ID).is_ok_and(|k| !k.trim().is_empty())
}

pub fn set_key(keys: &dyn Secrets, key: &str) -> R<()> {
    let k = key.trim();
    if k.is_empty() {
        return Err("연결 열쇠를 넣어 주세요".into());
    }
    if k.chars().any(char::is_whitespace) {
        return Err("연결 열쇠에 빈칸이 들어 있습니다 — 다시 복사해 넣어 주세요".into());
    }
    keys.set(KEY_ID, k)
}

pub fn delete_key(keys: &dyn Secrets) -> R<()> {
    keys.delete(KEY_ID)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolReq {
    /// polish·shorter·longer·simpler·formal·casual·summary·continue·title·custom
    pub kind: String,
    /// 다룰 글 (고른 글·문단·시트 전체, 이어 쓰기면 커서 앞 글)
    pub text: String,
    /// 직접 지시 (custom)
    #[serde(default)]
    pub instruction: String,
}

fn task(kind: &str, instruction: &str) -> R<String> {
    Ok(match kind {
        "polish" => "아래 글을 뜻은 그대로 두고 더 자연스럽고 매끄러운 한국어로 다듬어 주세요.".into(),
        "shorter" => "아래 글을 핵심은 살리고 더 짧고 간결하게 줄여 주세요.".into(),
        "longer" => "아래 글을 뜻과 문체를 살려 조금 더 풍부하게 늘려 주세요. 없는 사실을 지어내지 마세요.".into(),
        "simpler" => "아래 글을 누구나 읽기 쉬운 쉬운 말로 바꿔 주세요.".into(),
        "formal" => "아래 글을 격식 있는 문체(합니다체)로 바꿔 주세요.".into(),
        "casual" => "아래 글을 부드럽고 친근한 말투로 바꿔 주세요.".into(),
        "summary" => "아래 글을 3~5문장으로 요약해 주세요.".into(),
        "continue" => "아래 글의 흐름과 문체를 그대로 이어서 다음 문단을 한두 개 써 주세요. 새로 쓴 부분만 내놓으세요.".into(),
        "title" => "아래 글에 어울리는 제목 후보 5개를 한 줄에 하나씩 써 주세요. 번호나 기호는 붙이지 마세요.".into(),
        "custom" if !instruction.trim().is_empty() => format!(
            "다음 지시대로 아래 글을 다뤄 주세요: {}",
            instruction.trim()
        ),
        "custom" => return Err("무엇을 할지 적어 주세요".into()),
        _ => return Err(format!("모르는 쓰기 도구: {kind}")),
    })
}

/// 요청 본문 (시험할 수 있게 따로)
pub fn tool_body(req: &ToolReq) -> R<Value> {
    if req.text.trim().is_empty() {
        return Err("다룰 글이 없습니다".into());
    }
    let t = task(&req.kind, &req.instruction)?;
    Ok(json!({
        "model": MODEL,
        "max_tokens": 16000,
        "system": SYSTEM,
        "output_config": { "effort": "medium" },
        "fallbacks": "default",
        "messages": [{
            "role": "user",
            "content": format!("{t}\n\n<글>\n{}\n</글>", req.text),
        }],
    }))
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
pub struct Issue {
    /// 글에 나온 그대로의 틀린 부분
    pub original: String,
    pub suggestion: String,
    pub reason: String,
    /// 맞춤법·띄어쓰기·문법·표현
    pub kind: String,
}

pub fn proof_body(text: &str) -> R<Value> {
    if text.trim().is_empty() {
        return Err("검사할 글이 없습니다".into());
    }
    let schema = json!({
        "type": "object",
        "properties": {
            "issues": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "original": { "type": "string" },
                        "suggestion": { "type": "string" },
                        "reason": { "type": "string" },
                        "kind": { "type": "string", "enum": ["맞춤법", "띄어쓰기", "문법", "표현"] }
                    },
                    "required": ["original", "suggestion", "reason", "kind"],
                    "additionalProperties": false
                }
            }
        },
        "required": ["issues"],
        "additionalProperties": false
    });
    Ok(json!({
        "model": MODEL,
        "max_tokens": 16000,
        "system": "당신은 한국어 맞춤법·띄어쓰기·문법 교정 전문가입니다. 표준어 규정과 한글 맞춤법을 따릅니다. 마크다운 표시는 틀린 것으로 보지 않습니다.",
        "output_config": {
            "effort": "medium",
            "format": { "type": "json_schema", "schema": schema }
        },
        "fallbacks": "default",
        "messages": [{
            "role": "user",
            "content": format!(
                "다음 글에서 맞춤법·띄어쓰기·문법이 틀린 곳과 크게 어색한 표현을 찾아 주세요.\n\
                 - original: 글에 나온 그대로의 문자열(한 글자도 다르지 않게, 틀린 낱말이나 짧은 구절만)\n\
                 - suggestion: 고친 문자열\n- reason: 짧은 설명\n\
                 틀린 곳이 없으면 빈 목록을 주세요.\n\n<글>\n{text}\n</글>"
            ),
        }],
    }))
}

/// 응답에서 글만 꺼낸다 (생각·대체 표시 블록은 건너뜀)
pub fn parse_text(v: &Value) -> R<String> {
    if v["stop_reason"] == "refusal" {
        return Err("Claude가 이 요청은 처리할 수 없다고 답했습니다".into());
    }
    let mut out = String::new();
    for b in v["content"].as_array().into_iter().flatten() {
        if b["type"] == "text" {
            out.push_str(b["text"].as_str().unwrap_or(""));
        }
    }
    if out.trim().is_empty() {
        return Err("빈 답이 왔습니다 — 다시 해 보세요".into());
    }
    Ok(out.trim().to_string())
}

pub fn parse_issues(v: &Value, text: &str) -> R<Vec<Issue>> {
    let raw = parse_text(v)?;
    #[derive(Deserialize)]
    struct Out {
        issues: Vec<Issue>,
    }
    let o: Out =
        serde_json::from_str(&raw).map_err(|x| format!("교정 결과를 읽지 못했습니다: {x}"))?;
    // 글에 실제로 있는 것만, 바꿀 게 있는 것만
    Ok(o.issues
        .into_iter()
        .filter(|i| {
            !i.original.is_empty() && i.original != i.suggestion && text.contains(&i.original)
        })
        .collect())
}

fn api_error(status: u16, v: &Value) -> String {
    let msg = v["error"]["message"].as_str().unwrap_or("");
    match status {
        401 => "연결 열쇠가 맞지 않습니다 — 설정 › 쓰기 도구에서 다시 넣어 주세요".into(),
        403 => format!("이 연결 열쇠로는 쓸 수 없습니다: {msg}"),
        429 => "요청이 많아 잠시 막혔습니다 — 조금 뒤에 다시 해 보세요".into(),
        500..=599 => "Claude 쪽이 바쁩니다 — 잠시 뒤에 다시 해 보세요".into(),
        _ => format!("Claude 오류 ({status}): {msg}"),
    }
}

fn call(keys: &dyn Secrets, body: &Value) -> R<Value> {
    let key = keys
        .get(KEY_ID)
        .map_err(|_| "연결 열쇠가 없습니다 — 설정 › 쓰기 도구에서 넣어 주세요".to_string())?;
    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(300))
        .build()
        .map_err(|x| x.to_string())?;
    let mut last = String::new();
    // 바쁠 때(429·5xx)는 두 번까지 다시
    for wait in [0u64, 3, 8] {
        std::thread::sleep(Duration::from_secs(wait));
        let res = client
            .post(URL)
            .header("x-api-key", &key)
            .header("anthropic-version", API_VERSION)
            .header("anthropic-beta", FALLBACK_BETA)
            .header("content-type", "application/json")
            .json(body)
            .send()
            .map_err(|x| format!("Claude에 연결하지 못했습니다 (인터넷 연결 확인): {x}"))?;
        let status = res.status().as_u16();
        let v: Value = res.json().unwrap_or(Value::Null);
        if (200..300).contains(&status) {
            return Ok(v);
        }
        last = api_error(status, &v);
        if status != 429 && status < 500 {
            break;
        }
    }
    Err(last)
}

pub fn run_tool(keys: &dyn Secrets, req: &ToolReq) -> R<String> {
    parse_text(&call(keys, &tool_body(req)?)?)
}

pub fn proofread(keys: &dyn Secrets, text: &str) -> R<Vec<Issue>> {
    parse_issues(&call(keys, &proof_body(text)?)?, text)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;
    use std::sync::Mutex;

    #[derive(Default)]
    struct Mem(Mutex<HashMap<String, String>>);
    impl Secrets for Mem {
        fn get(&self, id: &str) -> R<String> {
            self.0.lock().unwrap().get(id).cloned().ok_or("없음".into())
        }
        fn set(&self, id: &str, s: &str) -> R<()> {
            self.0.lock().unwrap().insert(id.into(), s.into());
            Ok(())
        }
        fn delete(&self, id: &str) -> R<()> {
            self.0.lock().unwrap().remove(id);
            Ok(())
        }
    }

    #[test]
    fn key_in_secret_store_only() {
        let m = Mem::default();
        assert!(!has_key(&m));
        assert!(set_key(&m, "  ").is_err());
        assert!(set_key(&m, "ab cd").is_err());
        set_key(&m, " sk-test ").unwrap();
        assert!(has_key(&m));
        assert_eq!(m.get(KEY_ID).unwrap(), "sk-test");
        delete_key(&m).unwrap();
        assert!(!has_key(&m));
    }

    #[test]
    fn request_bodies() {
        let b = tool_body(&ToolReq {
            kind: "polish".into(),
            text: "글".into(),
            instruction: String::new(),
        })
        .unwrap();
        assert_eq!(b["model"], MODEL);
        assert_eq!(b["fallbacks"], "default");
        assert!(b.get("thinking").is_none() && b.get("temperature").is_none());
        assert!(b["messages"][0]["content"]
            .as_str()
            .unwrap()
            .contains("<글>\n글\n</글>"));
        assert!(tool_body(&ToolReq {
            kind: "custom".into(),
            text: "글".into(),
            instruction: " ".into()
        })
        .is_err());
        assert!(tool_body(&ToolReq {
            kind: "polish".into(),
            text: " ".into(),
            instruction: String::new()
        })
        .is_err());
        let p = proof_body("글").unwrap();
        assert_eq!(p["output_config"]["format"]["type"], "json_schema");
        assert_eq!(
            p["output_config"]["format"]["schema"]["additionalProperties"],
            false
        );
    }

    #[test]
    fn parse_responses() {
        let v = json!({"stop_reason":"end_turn","content":[
            {"type":"thinking","thinking":""},
            {"type":"text","text":"  다듬은 글 "}]});
        assert_eq!(parse_text(&v).unwrap(), "다듬은 글");
        assert!(parse_text(&json!({"stop_reason":"refusal","content":[]})).is_err());
        let issues = json!({"stop_reason":"end_turn","content":[{"type":"text","text":
            "{\"issues\":[{\"original\":\"몇일\",\"suggestion\":\"며칠\",\"reason\":\"표준어\",\"kind\":\"맞춤법\"},\
             {\"original\":\"없는말\",\"suggestion\":\"x\",\"reason\":\"\",\"kind\":\"표현\"},\
             {\"original\":\"같음\",\"suggestion\":\"같음\",\"reason\":\"\",\"kind\":\"표현\"}]}"}]});
        let got = parse_issues(&issues, "몇일 뒤에 같음").unwrap();
        assert_eq!(got.len(), 1);
        assert_eq!(got[0].suggestion, "며칠");
        assert!(api_error(401, &Value::Null).contains("연결 열쇠"));
    }
}
