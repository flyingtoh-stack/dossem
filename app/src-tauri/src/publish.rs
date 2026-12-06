//! 발행 — WordPress · Ghost · Micro.blog 로 글 올리기.
//! 계정 정보(주소·사용자 이름)는 앱 폴더 `publish-accounts.json`, **비밀번호·키는 맥 키체인에만** 둔다.
//! 글 안의 컴퓨터 그림은 발행할 때 블로그에 먼저 올리고 주소를 바꿔 넣는다.

use crate::ops::{e, AppState, R};
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::Duration;

const SERVICE: &str = "app.dossem.geulbang.publish";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    WordPress,
    Ghost,
    MicroBlog,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub id: String,
    pub kind: Kind,
    /// 사이드바·목록에 보일 이름
    pub name: String,
    /// 블로그 주소 (예: https://내블로그.com)
    pub url: String,
    /// WordPress 사용자 이름 (다른 곳은 비움)
    #[serde(default)]
    pub user: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PublishReq {
    pub account: String,
    pub paths: Vec<String>,
    /// 비면 첫 제목(# …)을 씀
    #[serde(default)]
    pub title: String,
    /// true면 초안, false면 바로 게시
    pub draft: bool,
    #[serde(default)]
    pub tags: Vec<String>,
    /// WordPress 분류(카테고리) 이름들
    #[serde(default)]
    pub categories: Vec<String>,
    /// 예약 게시 시각 (예: 2026-12-24T09:00:00, 블로그 시간대). 비면 바로
    #[serde(default)]
    pub date: Option<String>,
    /// 전에 이 계정에 올린 글이 있으면 그 글을 고친다 (WordPress)
    #[serde(default)]
    pub update: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Published {
    /// 올라간 글 주소 (서비스가 알려 줄 때)
    pub url: Option<String>,
    pub images: usize,
}

/// 비밀 보관소 — 앱은 키체인, 시험은 메모리
pub trait Secrets: Send + Sync {
    fn get(&self, id: &str) -> R<String>;
    fn set(&self, id: &str, secret: &str) -> R<()>;
    fn delete(&self, id: &str) -> R<()>;
}

pub struct Keychain;

impl Secrets for Keychain {
    fn get(&self, id: &str) -> R<String> {
        keyring::Entry::new(SERVICE, id)
            .and_then(|k| k.get_password())
            .map_err(|x| format!("키체인에서 비밀번호를 찾지 못했습니다: {x}"))
    }
    fn set(&self, id: &str, secret: &str) -> R<()> {
        keyring::Entry::new(SERVICE, id)
            .and_then(|k| k.set_password(secret))
            .map_err(|x| format!("키체인에 저장하지 못했습니다: {x}"))
    }
    fn delete(&self, id: &str) -> R<()> {
        match keyring::Entry::new(SERVICE, id).and_then(|k| k.delete_credential()) {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(x) => Err(x.to_string()),
        }
    }
}

fn base(url: &str) -> String {
    let u = url.trim().trim_end_matches('/');
    if u.starts_with("http://") || u.starts_with("https://") {
        u.to_string()
    } else {
        format!("https://{u}")
    }
}

fn client() -> R<reqwest::blocking::Client> {
    reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(60))
        .user_agent("geulbang-v2")
        .build()
        .map_err(e)
}

fn mime(path: &str) -> &'static str {
    match path
        .rsplit('.')
        .next()
        .unwrap_or("")
        .to_lowercase()
        .as_str()
    {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        _ => "application/octet-stream",
    }
}

/// 응답이 실패면 서버가 준 말까지 붙여 오류로
fn ok(r: reqwest::blocking::Response) -> R<reqwest::blocking::Response> {
    let st = r.status();
    if st.is_success() {
        return Ok(r);
    }
    let body = r.text().unwrap_or_default();
    let msg: String = body.chars().take(300).collect();
    Err(match st.as_u16() {
        401 | 403 => format!("로그인 정보가 맞지 않습니다 ({st}). 계정의 사용자 이름·비밀번호(키)를 확인하세요. {msg}"),
        404 => format!("블로그 주소를 찾을 수 없습니다 ({st}). 주소를 확인하세요. {msg}"),
        _ => format!("서버 오류 {st}: {msg}"),
    })
}

/// Ghost 관리 API 토큰 (키 = `아이디:16진 비밀`) — 5분짜리 JWT(HS256)
pub fn ghost_token(key: &str, now: u64) -> R<String> {
    use hmac::{Hmac, Mac};
    let (id, secret) = key
        .trim()
        .split_once(':')
        .ok_or("Ghost 관리 API 키는 ‘아이디:비밀’ 꼴입니다")?;
    let secret: Vec<u8> = (0..secret.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(secret.get(i..i + 2).unwrap_or("x"), 16))
        .collect::<Result<_, _>>()
        .map_err(|_| "Ghost 키의 비밀 부분이 16진수가 아닙니다")?;
    let b64 = base64::engine::general_purpose::URL_SAFE_NO_PAD;
    let head = b64.encode(format!(r#"{{"alg":"HS256","typ":"JWT","kid":"{id}"}}"#));
    let body = b64.encode(format!(
        r#"{{"iat":{now},"exp":{},"aud":"/admin/"}}"#,
        now + 300
    ));
    let mut mac = Hmac::<sha2::Sha256>::new_from_slice(&secret).map_err(e)?;
    mac.update(format!("{head}.{body}").as_bytes());
    let sig = b64.encode(mac.finalize().into_bytes());
    Ok(format!("{head}.{body}.{sig}"))
}

/// 글의 첫 줄이 제목(# …)이면 떼어 제목으로
pub fn split_title(text: &str) -> (Option<String>, String) {
    let t = text.trim_start_matches('\n');
    let first = t.lines().next().unwrap_or("");
    if let Some(h) = first.strip_prefix("# ") {
        let rest = t[first.len()..].trim_start_matches('\n').to_string();
        return (
            Some(geulbang_markup::plain_line(h).trim().to_string()),
            rest,
        );
    }
    (None, t.to_string())
}

/// HTML 안 `<img src="/절대경로">`들
fn local_images(html: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut rest = html;
    while let Some(i) = rest.find("<img src=\"") {
        let tail = &rest[i + 10..];
        let end = tail.find('"').unwrap_or(0);
        let src = tail[..end].replace("&amp;", "&");
        if src.starts_with('/') && !out.contains(&src) {
            out.push(src);
        }
        rest = &tail[end..];
    }
    out
}

fn esc_attr(s: &str) -> String {
    s.replace('&', "&amp;").replace('"', "&quot;")
}

struct Ctx<'a> {
    acc: &'a Account,
    secret: &'a String,
    http: reqwest::blocking::Client,
}

impl Ctx<'_> {
    fn wp(&self, rb: reqwest::blocking::RequestBuilder) -> reqwest::blocking::RequestBuilder {
        rb.basic_auth(&self.acc.user, Some(self.secret.replace(' ', "")))
    }

    fn ghost(&self, rb: reqwest::blocking::RequestBuilder) -> R<reqwest::blocking::RequestBuilder> {
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        Ok(rb
            .header(
                "Authorization",
                format!("Ghost {}", ghost_token(self.secret, now)?),
            )
            .header("Accept-Version", "v5.0"))
    }

    /// 연결 시험
    fn verify(&self) -> R<String> {
        let b = base(&self.acc.url);
        match self.acc.kind {
            Kind::WordPress => {
                let v: serde_json::Value = ok(self
                    .wp(self.http.get(format!("{b}/wp-json/wp/v2/users/me")))
                    .send()
                    .map_err(e)?)?
                .json()
                .map_err(e)?;
                Ok(format!(
                    "{} 님으로 연결됨",
                    v["name"].as_str().unwrap_or("?")
                ))
            }
            Kind::Ghost => {
                let v: serde_json::Value = ok(self
                    .ghost(self.http.get(format!("{b}/ghost/api/admin/site/")))?
                    .send()
                    .map_err(e)?)?
                .json()
                .map_err(e)?;
                Ok(format!(
                    "‘{}’에 연결됨",
                    v["site"]["title"].as_str().unwrap_or("?")
                ))
            }
            Kind::MicroBlog => {
                ok(self
                    .http
                    .get(format!("{b}/micropub?q=config"))
                    .bearer_auth(self.secret)
                    .send()
                    .map_err(e)?)?;
                Ok("Micro.blog에 연결됨".into())
            }
        }
    }

    /// 그림 하나 올리고 블로그 주소 받기
    fn upload(&self, path: &str) -> R<String> {
        let b = base(&self.acc.url);
        let bytes =
            std::fs::read(path).map_err(|x| format!("그림을 읽지 못했습니다 ({path}): {x}"))?;
        let name = Path::new(path)
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| "image.png".into());
        let part = || {
            reqwest::blocking::multipart::Part::bytes(bytes.clone())
                .file_name(name.clone())
                .mime_str(mime(path))
                .map_err(e)
        };
        match self.acc.kind {
            Kind::WordPress => {
                // 파일 이름은 머리글에 ASCII로만 (한글 이름은 서버가 알아서)
                let ascii: String = name
                    .chars()
                    .map(|c| {
                        if c.is_ascii_alphanumeric() || c == '.' || c == '-' {
                            c
                        } else {
                            '_'
                        }
                    })
                    .collect();
                let v: serde_json::Value = ok(self
                    .wp(self.http.post(format!("{b}/wp-json/wp/v2/media")))
                    .header("Content-Type", mime(path))
                    .header(
                        "Content-Disposition",
                        format!("attachment; filename=\"{ascii}\""),
                    )
                    .body(bytes.clone())
                    .send()
                    .map_err(e)?)?
                .json()
                .map_err(e)?;
                v["source_url"]
                    .as_str()
                    .map(String::from)
                    .ok_or_else(|| "그림 주소를 받지 못했습니다".into())
            }
            Kind::Ghost => {
                let form = reqwest::blocking::multipart::Form::new()
                    .part("file", part()?)
                    .text("purpose", "image");
                let v: serde_json::Value = ok(self
                    .ghost(
                        self.http
                            .post(format!("{b}/ghost/api/admin/images/upload/")),
                    )?
                    .multipart(form)
                    .send()
                    .map_err(e)?)?
                .json()
                .map_err(e)?;
                v["images"][0]["url"]
                    .as_str()
                    .map(String::from)
                    .ok_or_else(|| "그림 주소를 받지 못했습니다".into())
            }
            Kind::MicroBlog => {
                let form = reqwest::blocking::multipart::Form::new().part("file", part()?);
                let r = ok(self
                    .http
                    .post(format!("{b}/micropub/media"))
                    .bearer_auth(self.secret)
                    .multipart(form)
                    .send()
                    .map_err(e)?)?;
                r.headers()
                    .get("location")
                    .and_then(|h| h.to_str().ok())
                    .map(String::from)
                    .ok_or_else(|| "그림 주소를 받지 못했습니다".into())
            }
        }
    }

    /// WordPress 태그 이름 → 번호 (없으면 만듦)
    fn wp_tag(&self, name: &str) -> R<u64> {
        self.wp_term("tags", name)
    }

    /// WordPress 태그·분류 이름 → 번호 (없으면 만듦)
    fn wp_term(&self, kind: &str, name: &str) -> R<u64> {
        let b = base(&self.acc.url);
        let r = self
            .wp(self.http.post(format!("{b}/wp-json/wp/v2/{kind}")))
            .json(&serde_json::json!({ "name": name }))
            .send()
            .map_err(e)?;
        let st = r.status();
        let v: serde_json::Value = r.json().map_err(e)?;
        if st.is_success() {
            return v["id"]
                .as_u64()
                .ok_or_else(|| "태그 번호를 받지 못했습니다".into());
        }
        // 이미 있으면 그 번호를 알려 줌
        v["data"]["term_id"]
            .as_u64()
            .ok_or_else(|| format!("태그 ‘{name}’을 만들지 못했습니다: {}", v["message"]))
    }

    /// 올리기 → (글 주소, 글 번호)
    fn post(
        &self,
        title: &str,
        html: &str,
        draft: bool,
        tags: &[String],
        req: &PublishReq,
        prev: Option<u64>,
    ) -> R<(Option<String>, Option<u64>)> {
        let b = base(&self.acc.url);
        match self.acc.kind {
            Kind::WordPress => {
                let tag_ids: Vec<u64> = tags.iter().map(|t| self.wp_tag(t)).collect::<R<_>>()?;
                let cat_ids: Vec<u64> = req
                    .categories
                    .iter()
                    .filter(|c| !c.trim().is_empty())
                    .map(|c| self.wp_term("categories", c.trim()))
                    .collect::<R<_>>()?;
                let status = if draft {
                    "draft"
                } else if req.date.as_deref().is_some_and(|d| !d.trim().is_empty()) {
                    "future"
                } else {
                    "publish"
                };
                let mut body = serde_json::json!({
                    "title": title,
                    "content": html,
                    "status": status,
                    "tags": tag_ids,
                });
                if !cat_ids.is_empty() {
                    body["categories"] = serde_json::json!(cat_ids);
                }
                if let Some(d) = req.date.as_deref().filter(|d| !d.trim().is_empty()) {
                    body["date"] = serde_json::json!(d.trim());
                }
                let url = match prev {
                    Some(id) => format!("{b}/wp-json/wp/v2/posts/{id}"),
                    None => format!("{b}/wp-json/wp/v2/posts"),
                };
                let v: serde_json::Value =
                    ok(self.wp(self.http.post(url)).json(&body).send().map_err(e)?)?
                        .json()
                        .map_err(e)?;
                Ok((v["link"].as_str().map(String::from), v["id"].as_u64()))
            }
            Kind::Ghost => {
                let v: serde_json::Value = ok(self
                    .ghost(
                        self.http
                            .post(format!("{b}/ghost/api/admin/posts/?source=html")),
                    )?
                    .json(&serde_json::json!({ "posts": [{
                        "title": title,
                        "html": html,
                        "status": if draft { "draft" } else { "published" },
                        "tags": tags,
                    }]}))
                    .send()
                    .map_err(e)?)?
                .json()
                .map_err(e)?;
                Ok((v["posts"][0]["url"].as_str().map(String::from), None))
            }
            Kind::MicroBlog => {
                let mut form: Vec<(&str, String)> = vec![
                    ("h", "entry".into()),
                    ("name", title.into()),
                    ("content", html.into()),
                ];
                if draft {
                    form.push(("post-status", "draft".into()));
                }
                for t in tags {
                    form.push(("category[]", t.clone()));
                }
                let r = ok(self
                    .http
                    .post(format!("{b}/micropub"))
                    .bearer_auth(self.secret)
                    .form(&form)
                    .send()
                    .map_err(e)?)?;
                Ok((
                    r.headers()
                        .get("location")
                        .and_then(|h| h.to_str().ok())
                        .map(String::from),
                    None,
                ))
            }
        }
    }
}

impl AppState {
    fn accounts_file(&self) -> PathBuf {
        self.data.join("publish-accounts.json")
    }

    pub fn publish_accounts(&self) -> Vec<Account> {
        std::fs::read(self.accounts_file())
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default()
    }

    fn write_accounts(&self, a: &[Account]) -> R<()> {
        let json = serde_json::to_string_pretty(a).map_err(e)?;
        geulbang_store::write_atomic(&self.accounts_file(), json.as_bytes()).map_err(e)
    }

    /// 계정 저장 (비밀은 키체인으로. `secret`이 비면 그대로 둠)
    pub fn save_account(&self, mut acc: Account, secret: &str, keys: &dyn Secrets) -> R<Account> {
        if acc.url.trim().is_empty() && acc.kind != Kind::MicroBlog {
            return Err("블로그 주소를 넣어 주세요".into());
        }
        if acc.kind == Kind::MicroBlog && acc.url.trim().is_empty() {
            acc.url = "https://micro.blog".into();
        }
        if acc.kind == Kind::WordPress && acc.user.trim().is_empty() {
            return Err("WordPress 사용자 이름을 넣어 주세요".into());
        }
        if acc.id.is_empty() {
            acc.id = geulbang_core::new_id();
            if secret.trim().is_empty() {
                return Err("비밀번호(키)를 넣어 주세요".into());
            }
        }
        if acc.name.trim().is_empty() {
            acc.name = base(&acc.url)
                .replace("https://", "")
                .replace("http://", "");
        }
        if !secret.trim().is_empty() {
            keys.set(&acc.id, secret.trim())?;
        }
        let mut all = self.publish_accounts();
        match all.iter_mut().find(|a| a.id == acc.id) {
            Some(a) => *a = acc.clone(),
            None => all.push(acc.clone()),
        }
        self.write_accounts(&all)?;
        Ok(acc)
    }

    pub fn delete_account(&self, id: &str, keys: &dyn Secrets) -> R<()> {
        keys.delete(id)?;
        let all: Vec<Account> = self
            .publish_accounts()
            .into_iter()
            .filter(|a| a.id != id)
            .collect();
        self.write_accounts(&all)
    }

    fn account(&self, id: &str) -> R<Account> {
        self.publish_accounts()
            .into_iter()
            .find(|a| a.id == id)
            .ok_or_else(|| "발행 계정을 찾을 수 없습니다".into())
    }

    pub fn verify_account(&self, id: &str, keys: &dyn Secrets) -> R<String> {
        let acc = self.account(id)?;
        let secret = keys.get(id)?;
        Ctx {
            acc: &acc,
            secret: &secret,
            http: client()?,
        }
        .verify()
    }

    /// 발행: 글 → HTML, 그림 올리기, 글 올리기
    pub fn publish(&self, req: &PublishReq, keys: &dyn Secrets) -> R<Published> {
        let acc = self.account(&req.account)?;
        let secret = keys.get(&acc.id)?;
        let texts = self.export_texts(&req.paths)?;
        if texts.is_empty() {
            return Err("발행할 글이 없습니다 (추가자료만 있음)".into());
        }
        let (first_title, first_body) = split_title(&texts[0]);
        let mut body = vec![first_body];
        body.extend(texts[1..].iter().cloned());
        let title = if req.title.trim().is_empty() {
            first_title.unwrap_or_else(|| "제목 없음".into())
        } else {
            req.title.trim().to_string()
        };
        let refs: Vec<&str> = body.iter().map(String::as_str).collect();
        let mut html = geulbang_export::export(
            &refs,
            geulbang_export::Format::Html,
            &geulbang_export::Options {
                title: &title,
                css: None,
            },
        );
        let ctx = Ctx {
            acc: &acc,
            secret: &secret,
            http: client()?,
        };
        let imgs = local_images(&html);
        for src in &imgs {
            let url = ctx.upload(src)?;
            html = html.replace(
                &format!("<img src=\"{}\"", esc_attr(src)),
                &format!("<img src=\"{}\"", esc_attr(&url)),
            );
        }
        // 다시 올리기: 이 계정에 올린 기록이 있으면 그 글을 고친다
        let first = req.paths[0].clone();
        let prev = if req.update {
            self.lib
                .load_sheet(Path::new(&first))
                .ok()
                .and_then(|(i, _)| i.published.into_iter().find(|r| r.account == acc.id))
                .and_then(|r| r.post_id)
        } else {
            None
        };
        let (url, post_id) = ctx.post(&title, &html, req.draft, &req.tags, req, prev)?;
        // 첫 시트에 발행 기록 (계정마다 마지막 것 하나)
        let rec = geulbang_core::PublishRecord {
            account: acc.id.clone(),
            site: acc.name.clone(),
            url: url.clone(),
            post_id: post_id.or(prev),
            date: crate::ops::now_rfc3339(),
            draft: req.draft,
            scheduled: req.date.clone().filter(|d| !d.trim().is_empty()),
        };
        let _ = self.save_info(&first, |i| {
            i.published.retain(|r| r.account != rec.account);
            i.published.push(rec);
        });
        Ok(Published {
            url,
            images: imgs.len(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex};

    #[derive(Default)]
    struct Mem(Mutex<HashMap<String, String>>);
    impl Secrets for Mem {
        fn get(&self, id: &str) -> R<String> {
            self.0
                .lock()
                .unwrap()
                .get(id)
                .cloned()
                .ok_or_else(|| "없음".into())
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

    type Seen = Arc<Mutex<Vec<(String, String, String)>>>; // (요청 줄, 인증 머리글, 본문 앞부분)

    /// 아주 작은 가짜 블로그 서버: 길(path)에 따라 정해 둔 답을 준다
    fn fake_server(answers: Vec<(&'static str, u16, String)>) -> (String, Seen) {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = format!("http://{}", l.local_addr().unwrap());
        let seen: Seen = Arc::default();
        let s2 = seen.clone();
        std::thread::spawn(move || {
            for stream in l.incoming().flatten() {
                let mut r = BufReader::new(stream.try_clone().unwrap());
                let mut first = String::new();
                r.read_line(&mut first).unwrap();
                let (mut len, mut auth) = (0usize, String::new());
                loop {
                    let mut h = String::new();
                    r.read_line(&mut h).unwrap();
                    if h.trim().is_empty() {
                        break;
                    }
                    let lower = h.to_lowercase();
                    if let Some(v) = lower.strip_prefix("content-length:") {
                        len = v.trim().parse().unwrap();
                    }
                    if lower.starts_with("authorization:") {
                        auth = h.trim().to_string();
                    }
                }
                let mut body = vec![0; len];
                r.read_exact(&mut body).unwrap();
                let path = first.split_whitespace().nth(1).unwrap_or("").to_string();
                s2.lock().unwrap().push((
                    first.trim().into(),
                    auth,
                    String::from_utf8_lossy(&body).chars().take(400).collect(),
                ));
                let (code, json) = answers
                    .iter()
                    .find(|(p, _, _)| path.starts_with(p))
                    .map(|(_, c, j)| (*c, j.clone()))
                    .unwrap_or((404, "{}".into()));
                let mut w = stream;
                write!(w, "HTTP/1.1 {code} X\r\nContent-Type: application/json\r\nContent-Length: {}\r\nLocation: https://mb.example/1\r\nConnection: close\r\n\r\n{json}", json.len()).unwrap();
            }
        });
        (addr, seen)
    }

    fn state() -> (tempfile::TempDir, AppState) {
        let t = tempfile::tempdir().unwrap();
        let st = AppState::open(t.path().join("lib"), t.path().join("data")).unwrap();
        (t, st)
    }

    #[test]
    fn wordpress_flow_uploads_images_and_posts() {
        let (_t, st) = state();
        let keys = Mem::default();
        let (url, seen) = fake_server(vec![
            (
                "/wp-json/wp/v2/media",
                201,
                r#"{"source_url":"https://blog.example/up/a.png"}"#.into(),
            ),
            (
                "/wp-json/wp/v2/tags",
                400,
                r#"{"code":"term_exists","data":{"term_id":7}}"#.into(),
            ),
            (
                "/wp-json/wp/v2/posts",
                201,
                r#"{"id":5,"link":"https://blog.example/?p=5"}"#.into(),
            ),
            ("/wp-json/wp/v2/users/me", 200, r#"{"name":"도쌤"}"#.into()),
        ]);
        let acc = st
            .save_account(
                Account {
                    id: String::new(),
                    kind: Kind::WordPress,
                    name: String::new(),
                    url,
                    user: "dossam".into(),
                },
                "abcd efgh",
                &keys,
            )
            .unwrap();
        assert!(
            !st.accounts_file().exists()
                || !std::fs::read_to_string(st.accounts_file())
                    .unwrap()
                    .contains("abcd"),
            "비밀번호는 파일에 없음"
        );
        assert_eq!(
            st.verify_account(&acc.id, &keys).unwrap(),
            "도쌤 님으로 연결됨"
        );
        let inbox = crate::ops::s(&st.lib.inbox());
        let row = st
            .new_sheet(&inbox, "# 바다 이야기\n\n파도 ![갈매기](media/a.png)")
            .unwrap();
        st.save_image(&row.path, "a.png", b"\x89PNG").unwrap();
        let out = st
            .publish(
                &PublishReq {
                    account: acc.id.clone(),
                    paths: vec![row.path.clone()],
                    title: String::new(),
                    draft: true,
                    tags: vec!["바다".into()],
                    categories: vec![],
                    date: None,
                    update: false,
                },
                &keys,
            )
            .unwrap();
        assert_eq!(out.url.as_deref(), Some("https://blog.example/?p=5"));
        // 발행 기록이 첫 시트에 남음
        let (info, _) = st.lib.load_sheet(Path::new(&row.path)).unwrap();
        assert_eq!(info.published.len(), 1);
        assert_eq!(info.published[0].post_id, Some(5));
        assert_eq!(
            info.published[0].url.as_deref(),
            Some("https://blog.example/?p=5")
        );
        assert_eq!(out.images, 1);
        let seen = seen.lock().unwrap();
        let post = seen.iter().find(|(l, _, _)| l.contains("/posts")).unwrap();
        assert!(
            post.1.starts_with("authorization: Basic")
                || post.1.starts_with("Authorization: Basic")
        );
        assert!(post.2.contains("\"title\":\"바다 이야기\""));
        assert!(
            post.2.contains("https://blog.example/up/a.png"),
            "그림 주소가 바뀜"
        );
        assert!(!post.2.contains("<h1"), "제목 줄은 본문에서 뺌");
        assert!(post.2.contains("\"status\":\"draft\"") && post.2.contains("\"tags\":[7]"));
        drop(seen);
        st.delete_account(&acc.id, &keys).unwrap();
        assert!(st.publish_accounts().is_empty());
        assert!(keys.get(&acc.id).is_err());
    }

    #[test]
    fn ghost_and_microblog() {
        let (_t, st) = state();
        let keys = Mem::default();
        let (url, seen) = fake_server(vec![
            (
                "/ghost/api/admin/posts/",
                201,
                r#"{"posts":[{"url":"https://g.example/p/"}]}"#.into(),
            ),
            ("/micropub", 202, "{}".into()),
        ]);
        let g = st
            .save_account(
                Account {
                    id: String::new(),
                    kind: Kind::Ghost,
                    name: "고스트".into(),
                    url: url.clone(),
                    user: String::new(),
                },
                "6489c1:a1b2c3d4",
                &keys,
            )
            .unwrap();
        let inbox = crate::ops::s(&st.lib.inbox());
        let row = st.new_sheet(&inbox, "글만 있음").unwrap();
        let out = st
            .publish(
                &PublishReq {
                    account: g.id,
                    paths: vec![row.path.clone()],
                    title: "제목".into(),
                    draft: false,
                    tags: vec![],
                    categories: vec![],
                    date: None,
                    update: false,
                },
                &keys,
            )
            .unwrap();
        assert_eq!(out.url.as_deref(), Some("https://g.example/p/"));
        let m = st
            .save_account(
                Account {
                    id: String::new(),
                    kind: Kind::MicroBlog,
                    name: "마이크로".into(),
                    url,
                    user: String::new(),
                },
                "tok",
                &keys,
            )
            .unwrap();
        let out = st
            .publish(
                &PublishReq {
                    account: m.id,
                    paths: vec![row.path],
                    title: "제목".into(),
                    draft: true,
                    tags: vec!["일기".into()],
                    categories: vec![],
                    date: None,
                    update: false,
                },
                &keys,
            )
            .unwrap();
        assert_eq!(out.url.as_deref(), Some("https://mb.example/1"));
        let seen = seen.lock().unwrap();
        assert!(seen[0].1.contains("Ghost ey"));
        assert!(seen[0].2.contains("\"status\":\"published\""));
        assert!(seen[1].1.contains("Bearer tok"));
        assert!(seen[1].2.contains("post-status=draft") && seen[1].2.contains("h=entry"));
    }

    #[test]
    fn ghost_token_shape() {
        let t = ghost_token("abc:00ff", 1000).unwrap();
        let parts: Vec<&str> = t.split('.').collect();
        assert_eq!(parts.len(), 3);
        let b64 = base64::engine::general_purpose::URL_SAFE_NO_PAD;
        let head = String::from_utf8(b64.decode(parts[0]).unwrap()).unwrap();
        assert!(head.contains("\"kid\":\"abc\""));
        let body = String::from_utf8(b64.decode(parts[1]).unwrap()).unwrap();
        assert!(body.contains("\"exp\":1300") && body.contains("/admin/"));
        assert!(ghost_token("키없음", 0).is_err());
        assert!(ghost_token("a:zz", 0).is_err());
    }

    #[test]
    fn title_split_and_errors() {
        assert_eq!(
            split_title("# 제목 **굵게**\n\n본문"),
            (Some("제목 굵게".into()), "본문".into())
        );
        assert_eq!(split_title("본문만"), (None, "본문만".into()));
        let (_t, st) = state();
        let keys = Mem::default();
        assert!(st
            .save_account(
                Account {
                    id: String::new(),
                    kind: Kind::WordPress,
                    name: String::new(),
                    url: "x.com".into(),
                    user: String::new()
                },
                "p",
                &keys
            )
            .is_err());
        assert!(st
            .save_account(
                Account {
                    id: String::new(),
                    kind: Kind::Ghost,
                    name: String::new(),
                    url: "x.com".into(),
                    user: String::new()
                },
                "",
                &keys
            )
            .is_err());
        let mb = st
            .save_account(
                Account {
                    id: String::new(),
                    kind: Kind::MicroBlog,
                    name: String::new(),
                    url: String::new(),
                    user: String::new(),
                },
                "t",
                &keys,
            )
            .unwrap();
        assert_eq!(mb.url, "https://micro.blog");
        assert_eq!(base("blog.com/"), "https://blog.com");
    }
}
