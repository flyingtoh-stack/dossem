//! 수식(LaTeX 일부) → Word 수식(OMML). Word·Pages에서 고칠 수 있는 진짜 수식으로 들어간다.
//! 다루는 것: 분수 \frac, 위·아래 첨자 ^ _, 근호 \sqrt(·[n]), 적분·합·곱 \int \sum \prod (위·아래 한계),
//! 그리스 문자·흔한 기호, \left( \right), 글자 \text{}, 함수 이름 \sin 등. 모르는 명령은 이름 그대로 글자로.

const M_NS: &str = "http://schemas.openxmlformats.org/officeDocument/2006/math";
pub fn ns() -> &'static str {
    M_NS
}

fn esc(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn run(t: &str, plain: bool) -> String {
    if t.is_empty() {
        return String::new();
    }
    let sty = if plain {
        "<m:rPr><m:sty m:val=\"p\"/></m:rPr>"
    } else {
        ""
    };
    format!(
        "<m:r>{sty}<m:t xml:space=\"preserve\">{}</m:t></m:r>",
        esc(t)
    )
}

fn symbol(name: &str) -> Option<&'static str> {
    Some(match name {
        "alpha" => "α",
        "beta" => "β",
        "gamma" => "γ",
        "delta" => "δ",
        "epsilon" => "ε",
        "varepsilon" => "ε",
        "zeta" => "ζ",
        "eta" => "η",
        "theta" => "θ",
        "vartheta" => "ϑ",
        "iota" => "ι",
        "kappa" => "κ",
        "lambda" => "λ",
        "mu" => "μ",
        "nu" => "ν",
        "xi" => "ξ",
        "pi" => "π",
        "rho" => "ρ",
        "sigma" => "σ",
        "tau" => "τ",
        "upsilon" => "υ",
        "phi" => "φ",
        "varphi" => "φ",
        "chi" => "χ",
        "psi" => "ψ",
        "omega" => "ω",
        "Gamma" => "Γ",
        "Delta" => "Δ",
        "Theta" => "Θ",
        "Lambda" => "Λ",
        "Xi" => "Ξ",
        "Pi" => "Π",
        "Sigma" => "Σ",
        "Phi" => "Φ",
        "Psi" => "Ψ",
        "Omega" => "Ω",
        "times" => "×",
        "cdot" => "·",
        "div" => "÷",
        "pm" => "±",
        "mp" => "∓",
        "le" | "leq" => "≤",
        "ge" | "geq" => "≥",
        "ne" | "neq" => "≠",
        "approx" => "≈",
        "equiv" => "≡",
        "sim" => "∼",
        "infty" => "∞",
        "partial" => "∂",
        "nabla" => "∇",
        "to" | "rightarrow" => "→",
        "leftarrow" => "←",
        "Rightarrow" => "⇒",
        "Leftarrow" => "⇐",
        "leftrightarrow" => "↔",
        "Leftrightarrow" => "⇔",
        "in" => "∈",
        "notin" => "∉",
        "subset" => "⊂",
        "subseteq" => "⊆",
        "supset" => "⊃",
        "cup" => "∪",
        "cap" => "∩",
        "forall" => "∀",
        "exists" => "∃",
        "neg" => "¬",
        "land" => "∧",
        "lor" => "∨",
        "cdots" => "⋯",
        "ldots" | "dots" => "…",
        "degree" => "°",
        "prime" => "′",
        "angle" => "∠",
        "perp" => "⊥",
        "parallel" => "∥",
        "propto" => "∝",
        "emptyset" => "∅",
        "quad" => "\u{2003}",
        "qquad" => "\u{2003}\u{2003}",
        "," => "\u{2009}",
        ";" => "\u{2005}",
        "!" => "",
        " " => " ",
        "{" => "{",
        "}" => "}",
        "%" => "%",
        "$" => "$",
        "#" => "#",
        "&" => "&",
        "_" => "_",
        _ => return None,
    })
}

const FUNCS: [&str; 12] = [
    "sin", "cos", "tan", "log", "ln", "exp", "lim", "max", "min", "sec", "csc", "cot",
];

struct P<'a> {
    s: &'a [u8],
    src: &'a str,
    i: usize,
}

impl<'a> P<'a> {
    fn peek(&self) -> Option<u8> {
        self.s.get(self.i).copied()
    }
    /// 닫는 괄호 건너뛰기 (없으면 그대로 — 끝을 넘지 않게)
    fn close(&mut self) {
        if self.i < self.s.len() {
            self.i += 1;
        }
    }
    fn skip_ws(&mut self) {
        while self.peek().is_some_and(|c| c == b' ') {
            self.i += 1;
        }
    }
    /// \이름 (글자들) 또는 \기호 하나
    fn command(&mut self) -> String {
        self.i += 1; // '\'
        let st = self.i;
        while self.peek().is_some_and(|c| c.is_ascii_alphabetic()) {
            self.i += 1;
        }
        if self.i == st {
            // \, \; \{ 같은 한 글자
            let c = self.src[self.i..].chars().next().unwrap_or(' ');
            self.i += c.len_utf8();
            return c.to_string();
        }
        self.src[st..self.i].to_string()
    }
    /// 인자 하나: {…} 또는 글자 하나 또는 \명령
    fn arg(&mut self) -> String {
        self.skip_ws();
        match self.peek() {
            Some(b'{') => {
                self.i += 1;
                let out = self.seq(Some(b'}'));
                self.close();
                out
            }
            Some(b'\\') => {
                let save = self.i;
                let name = self.command();
                if let Some(s) = symbol(&name) {
                    run(s, false)
                } else {
                    self.i = save;
                    self.atom()
                }
            }
            Some(_) => {
                let c = self.src[self.i..].chars().next().unwrap();
                self.i += c.len_utf8();
                run(&c.to_string(), false)
            }
            None => String::new(),
        }
    }
    /// [n] 같은 선택 인자
    fn opt(&mut self) -> Option<String> {
        self.skip_ws();
        if self.peek() != Some(b'[') {
            return None;
        }
        self.i += 1;
        let out = self.seq(Some(b']'));
        self.close();
        Some(out)
    }
    /// 위·아래 첨자 붙이기
    fn scripts(&mut self, base: String) -> String {
        let (mut sub, mut sup) = (None, None);
        loop {
            self.skip_ws();
            match self.peek() {
                Some(b'_') if sub.is_none() => {
                    self.i += 1;
                    sub = Some(self.arg());
                }
                Some(b'^') if sup.is_none() => {
                    self.i += 1;
                    sup = Some(self.arg());
                }
                _ => break,
            }
        }
        match (sub, sup) {
            (None, None) => base,
            (Some(b), None) => format!("<m:sSub><m:e>{base}</m:e><m:sub>{b}</m:sub></m:sSub>"),
            (None, Some(p)) => format!("<m:sSup><m:e>{base}</m:e><m:sup>{p}</m:sup></m:sSup>"),
            (Some(b), Some(p)) => format!(
                "<m:sSubSup><m:e>{base}</m:e><m:sub>{b}</m:sub><m:sup>{p}</m:sup></m:sSubSup>"
            ),
        }
    }
    /// 하나의 덩어리 (첨자 붙기 전)
    fn atom(&mut self) -> String {
        let c = self.peek().unwrap();
        if c == b'{' {
            self.i += 1;
            let out = self.seq(Some(b'}'));
            self.close();
            return out;
        }
        if c == b'\\' {
            let name = self.command();
            match name.as_str() {
                "frac" | "dfrac" | "tfrac" => {
                    let a = self.arg();
                    let b = self.arg();
                    return format!("<m:f><m:num>{a}</m:num><m:den>{b}</m:den></m:f>");
                }
                "sqrt" => {
                    let deg = self.opt();
                    let a = self.arg();
                    return match deg {
                        Some(d) => format!("<m:rad><m:deg>{d}</m:deg><m:e>{a}</m:e></m:rad>"),
                        None => format!("<m:rad><m:radPr><m:degHide m:val=\"1\"/></m:radPr><m:deg/><m:e>{a}</m:e></m:rad>"),
                    };
                }
                "int" | "iint" | "oint" | "sum" | "prod" => {
                    let chr = match name.as_str() {
                        "int" => "∫",
                        "iint" => "∬",
                        "oint" => "∮",
                        "sum" => "∑",
                        _ => "∏",
                    };
                    let (mut sub, mut sup) = (String::new(), String::new());
                    loop {
                        self.skip_ws();
                        match self.peek() {
                            Some(b'_') => {
                                self.i += 1;
                                sub = self.arg();
                            }
                            Some(b'^') => {
                                self.i += 1;
                                sup = self.arg();
                            }
                            _ => break,
                        }
                    }
                    // 적분·합 뒤 한 덩어리를 몸통으로
                    self.skip_ws();
                    let body = if self.peek().is_some()
                        && !matches!(
                            self.peek(),
                            Some(b'}') | Some(b']') | Some(b'+') | Some(b'-') | Some(b'=')
                        ) {
                        let a = self.atom();
                        self.scripts(a)
                    } else {
                        String::new()
                    };
                    let lim = if matches!(name.as_str(), "sum" | "prod") {
                        "undOvr"
                    } else {
                        "subSup"
                    };
                    let hide = |v: &str, tag: &str| {
                        if v.is_empty() {
                            format!("<m:{tag}Hide m:val=\"1\"/>")
                        } else {
                            String::new()
                        }
                    };
                    return format!(
                        "<m:nary><m:naryPr><m:chr m:val=\"{chr}\"/><m:limLoc m:val=\"{lim}\"/>{}{}</m:naryPr><m:sub>{sub}</m:sub><m:sup>{sup}</m:sup><m:e>{body}</m:e></m:nary>",
                        hide(&sub, "sub"),
                        hide(&sup, "sup")
                    );
                }
                "left" => {
                    self.skip_ws();
                    let open = self.src[self.i..].chars().next().unwrap_or('(');
                    self.i += open.len_utf8();
                    let inner = self.seq_until_right();
                    self.skip_ws();
                    let close = self.src[self.i..].chars().next().unwrap_or(')');
                    self.i += close.len_utf8();
                    let o = if open == '.' {
                        String::new()
                    } else {
                        open.to_string()
                    };
                    let cl = if close == '.' {
                        String::new()
                    } else {
                        close.to_string()
                    };
                    return format!("<m:d><m:dPr><m:begChr m:val=\"{}\"/><m:endChr m:val=\"{}\"/></m:dPr><m:e>{inner}</m:e></m:d>", esc(&o), esc(&cl));
                }
                "text" | "mathrm" | "textrm" | "operatorname" => {
                    self.skip_ws();
                    if self.peek() == Some(b'{') {
                        self.i += 1;
                        let st = self.i;
                        let mut depth = 0;
                        while let Some(c) = self.peek() {
                            match c {
                                b'{' => depth += 1,
                                b'}' if depth == 0 => break,
                                b'}' => depth -= 1,
                                _ => {}
                            }
                            self.i += 1;
                        }
                        let t = self.src[st..self.i].to_string();
                        self.close();
                        return run(&t, true);
                    }
                    return String::new();
                }
                "mathbf" | "boldsymbol" => {
                    let a = self.arg();
                    return a.replace("<m:r>", "<m:r><m:rPr><m:sty m:val=\"b\"/></m:rPr>");
                }
                n if FUNCS.contains(&n) => return run(n, true),
                n => return run(symbol(n).unwrap_or(n), false),
            }
        }
        // 숫자는 이어서, 나머지는 한 글자씩
        if c.is_ascii_digit() || c == b'.' {
            let st = self.i;
            while self.peek().is_some_and(|c| c.is_ascii_digit() || c == b'.') {
                self.i += 1;
            }
            return run(&self.src[st..self.i], false);
        }
        let ch = self.src[self.i..].chars().next().unwrap();
        self.i += ch.len_utf8();
        run(&ch.to_string(), false)
    }
    fn seq_until_right(&mut self) -> String {
        let mut out = String::new();
        while let Some(c) = self.peek() {
            if c == b'\\' && self.src[self.i..].starts_with("\\right") {
                self.i += 6;
                break;
            }
            if c == b' ' {
                self.i += 1;
                continue;
            }
            let a = self.atom();
            out.push_str(&self.scripts(a));
        }
        out
    }
    fn seq(&mut self, end: Option<u8>) -> String {
        let mut out = String::new();
        while let Some(c) = self.peek() {
            if Some(c) == end {
                break;
            }
            if c == b' ' {
                self.i += 1;
                continue;
            }
            if c == b'}' || c == b']' {
                // 짝 없는 닫힘은 글자로
                self.i += 1;
                out.push_str(&run(&(c as char).to_string(), false));
                continue;
            }
            let a = self.atom();
            out.push_str(&self.scripts(a));
        }
        out
    }
}

/// LaTeX → `<m:oMath>…</m:oMath>` (글 속 수식)
pub fn omath(tex: &str) -> String {
    let mut p = P {
        s: tex.as_bytes(),
        src: tex,
        i: 0,
    };
    format!("<m:oMath>{}</m:oMath>", p.seq(None))
}

/// 한 문단 전체를 차지하는 수식 (가운데)
pub fn omath_para(tex: &str) -> String {
    format!("<m:oMathPara>{}</m:oMathPara>", omath(tex))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fractions_scripts_roots() {
        let x = omath("\\frac{a+b}{2}");
        assert!(
            x.contains("<m:f><m:num>")
                && x.contains("<m:t xml:space=\"preserve\">2</m:t></m:r></m:den>"),
            "{x}"
        );
        let y = omath("x^2 + y_i^{n}");
        assert!(
            y.contains("<m:sSup><m:e><m:r><m:t xml:space=\"preserve\">x</m:t></m:r></m:e><m:sup>"),
            "{y}"
        );
        assert!(y.contains("<m:sSubSup>"));
        assert!(omath("\\sqrt{2}").contains("<m:degHide m:val=\"1\"/>"));
        assert!(omath("\\sqrt[3]{x}").contains("<m:deg><m:r><m:t xml:space=\"preserve\">3</m:t>"));
    }

    #[test]
    fn nary_symbols_text() {
        let i = omath("\\int_0^1 x^2\\,dx");
        assert!(
            i.contains("<m:chr m:val=\"∫\"/>")
                && i.contains("<m:sub><m:r><m:t xml:space=\"preserve\">0</m:t>"),
            "{i}"
        );
        let s = omath("\\sum_{k=1}^{n} k");
        assert!(s.contains("∑") && s.contains("undOvr"));
        let g = omath("\\alpha \\le \\pi \\times 2");
        assert!(g.contains("α") && g.contains("≤") && g.contains("π") && g.contains("×"));
        assert!(omath("\\text{넓이} = \\sin x")
            .contains("<m:sty m:val=\"p\"/></m:rPr><m:t xml:space=\"preserve\">넓이</m:t>"));
        assert!(omath("\\left( a \\right)").contains("<m:begChr m:val=\"(\"/>"));
        assert!(omath("a < b").contains("&lt;"));
        // 망가진 입력도 멈추지 않음
        let _ = omath("\\frac{a");
        let _ = omath("}}{{x^");
        let _ = omath("\\left(");
    }
}
