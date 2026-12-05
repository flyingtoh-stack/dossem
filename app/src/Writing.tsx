// 쓰기 도구(인공지능) 창 · 교정 탭 · 연결 열쇠 설정
import { useState, type RefObject } from 'react';
import { api, type AiKind, type ProofIssue } from './api';
import type { EditorHandle } from './Editor';
import { checkLocal } from './proof';

const TOOLS: [AiKind, string, string][] = [
  ['polish', '다듬기', '뜻은 그대로, 더 자연스럽게'],
  ['shorter', '짧게', '핵심만 남겨 줄이기'],
  ['longer', '길게', '조금 더 풍부하게'],
  ['simpler', '쉽게', '쉬운 말로'],
  ['formal', '격식체로', '합니다체로'],
  ['casual', '부드럽게', '친근한 말투로'],
  ['summary', '요약', '3~5문장'],
  ['continue', '이어 쓰기', '커서 뒤에 다음 문단'],
  ['title', '제목 짓기', '제목 후보 5개'],
];
const LABEL = Object.fromEntries(TOOLS.map(([k, l]) => [k, l])) as Record<AiKind, string>;
LABEL.custom = '직접 지시';

/** 바꾸기 / 아래에 넣기 — 결과를 어디에 둘지 */
interface Result {
  kind: AiKind;
  text: string;
  from: number;
  to: number;
  original: string;
  mode: 'replace' | 'insert';
}

export function WritingTools({ editor, hasKey, onSettings, onClose, say }: { editor: RefObject<EditorHandle | null>; hasKey: boolean | null; onSettings(): void; onClose(): void; say(m: string): void }) {
  const [busy, setBusy] = useState<AiKind | null>(null);
  const [res, setRes] = useState<Result | null>(null);
  const [err, setErr] = useState('');
  const [instr, setInstr] = useState('');

  const run = async (kind: AiKind) => {
    const h = editor.current;
    if (!h || busy) return;
    const sel = h.selection();
    let text: string;
    let target: Omit<Result, 'kind' | 'text'>;
    if (kind === 'continue') {
      text = h.before(8000);
      target = { from: sel.to, to: sel.to, original: '', mode: 'insert' };
    } else if (kind === 'summary' || kind === 'title') {
      text = sel.text || h.text();
      const at = sel.text ? sel.to : h.paragraph().to;
      target = { from: at, to: at, original: '', mode: 'insert' };
    } else {
      const r = sel.text ? sel : h.paragraph();
      text = r.text;
      target = { from: r.from, to: r.to, original: r.text, mode: 'replace' };
    }
    if (!text.trim()) return setErr(kind === 'continue' ? '커서 앞에 글이 없습니다' : '다룰 글이 없습니다 — 글을 고르거나 문단에 커서를 두세요');
    setBusy(kind);
    setErr('');
    setRes(null);
    try {
      const out = await api.aiTool(kind, text, instr);
      setRes({ kind, text: out, ...target });
    } catch (e) {
      setErr(String(e));
    } finally {
      setBusy(null);
    }
  };

  const apply = (mode: 'replace' | 'insert') => {
    const h = editor.current;
    if (!h || !res) return;
    if (mode === 'replace') {
      // 그 사이 글이 바뀌었으면 원래 글을 찾아서 바꾼다
      const doc = h.text();
      if (doc.slice(res.from, res.to) === res.original) h.replaceRange(res.from, res.to, res.text);
      else if (!h.replaceFirst(res.original, res.text)) return say('원래 글을 찾을 수 없습니다 — 복사해서 붙여 넣으세요');
    } else {
      const at = res.mode === 'replace' ? res.to : res.from;
      h.replaceRange(at, at, `\n\n${res.text}\n`);
    }
    setRes(null);
    say(mode === 'replace' ? '바꿨습니다 (⌘Z로 되돌리기)' : '넣었습니다 (⌘Z로 되돌리기)');
  };

  return (
    <div className="ai-pop" onMouseDown={(e) => e.preventDefault()}>
      <div className="ai-head">
        <b>쓰기 도구</b>
        <span className="grow" />
        <button title="닫기" onClick={onClose}>
          ✕
        </button>
      </div>
      {hasKey === false ? (
        <div className="ai-nokey">
          <p>쓰기 도구는 Claude에 연결해서 씁니다. 먼저 연결 열쇠를 넣어 주세요.</p>
          <button className="primary" onClick={onSettings}>
            설정 › 쓰기 도구 열기
          </button>
        </div>
      ) : (
        <>
          <p className="ai-hint">글을 고르면 고른 글을, 아니면 커서가 있는 문단을 다룹니다.</p>
          <div className="ai-grid">
            {TOOLS.map(([k, label, tip]) => (
              <button key={k} title={tip} disabled={!!busy} className={busy === k ? 'on' : ''} onClick={() => void run(k)}>
                {busy === k ? '…' : label}
              </button>
            ))}
          </div>
          <div className="ai-custom">
            <input
              placeholder="직접 지시 (예: 존댓말로, 영어로 옮겨 줘)"
              value={instr}
              onMouseDown={(e) => e.stopPropagation()}
              onChange={(e) => setInstr(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && instr.trim() && !e.nativeEvent.isComposing) void run('custom');
              }}
            />
            <button disabled={!!busy || !instr.trim()} onClick={() => void run('custom')}>
              {busy === 'custom' ? '…' : '하기'}
            </button>
          </div>
          {busy && <p className="ai-hint">Claude가 쓰는 중… (조금 걸릴 수 있습니다)</p>}
          {err && <p className="ai-err">{err}</p>}
          {res && (
            <div className="ai-res">
              <div className="ai-res-head">{LABEL[res.kind]} 결과 — 고쳐서 쓸 수 있습니다</div>
              <textarea value={res.text} onMouseDown={(e) => e.stopPropagation()} onChange={(e) => setRes({ ...res, text: e.target.value })} rows={Math.min(14, Math.max(4, res.text.split('\n').length + 1))} />
              <div className="ai-acts">
                {res.mode === 'replace' && (
                  <button className="primary" onClick={() => apply('replace')}>
                    바꾸기
                  </button>
                )}
                <button className={res.mode === 'insert' ? 'primary' : ''} onClick={() => apply('insert')}>
                  아래에 넣기
                </button>
                <button onClick={() => void navigator.clipboard.writeText(res.text).then(() => say('복사했습니다'))}>복사</button>
                <button onClick={() => void run(res.kind)}>다시</button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

const LIMIT = 30000;

/** 대시보드 › 교정 탭 */
export function ProofPanel({ editor, docText, hasKey, say }: { editor: RefObject<EditorHandle | null>; docText: string; hasKey: boolean | null; say(m: string): void }) {
  const [issues, setIssues] = useState<ProofIssue[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const check = async (deep: boolean) => {
    const text = editor.current?.text() ?? docText;
    const local = checkLocal(text);
    setErr('');
    if (!deep) return setIssues(local);
    setBusy(true);
    try {
      const ai = await api.aiProofread(text.slice(0, LIMIT));
      const key = (i: ProofIssue) => `${i.original}→${i.suggestion}`;
      const all = [...local];
      for (const i of ai) if (!all.some((x) => key(x) === key(i) || x.original === i.original)) all.push(i);
      setIssues(all);
      if (text.length > LIMIT) say(`글이 길어 앞 ${LIMIT.toLocaleString()}자만 Claude로 검사했습니다`);
    } catch (e) {
      setIssues(local);
      setErr(String(e));
    } finally {
      setBusy(false);
    }
  };

  const fix = (i: ProofIssue) => {
    if (!editor.current?.replaceFirst(i.original, i.suggestion)) say('그 글을 찾을 수 없습니다 (이미 고쳤을 수 있음)');
    setIssues((xs) => xs?.filter((x) => x !== i) ?? null);
  };

  return (
    <div className="proof">
      <div className="proof-btns">
        <button onClick={() => void check(false)} disabled={busy}>
          빠른 검사
        </button>
        <button className="primary" onClick={() => void check(true)} disabled={busy || hasKey === false} title={hasKey === false ? '설정 › 쓰기 도구에서 연결 열쇠를 넣으면 쓸 수 있습니다' : 'Claude로 맞춤법·띄어쓰기·문법·표현까지'}>
          {busy ? '검사 중…' : 'Claude로 자세히'}
        </button>
      </div>
      {hasKey === false && <p className="ai-hint">‘빠른 검사’는 글방 안에서 바로 합니다. ‘자세히’는 설정 › 쓰기 도구에서 연결 열쇠를 넣으면 됩니다.</p>}
      {err && <p className="ai-err">{err}</p>}
      {issues && !issues.length && <p className="ai-hint">고칠 곳이 없습니다 ✓</p>}
      {issues && issues.length > 0 && (
        <>
          <div className="proof-sum">
            {issues.length}곳
            <span className="grow" />
            <button
              onClick={() => {
                let n = 0;
                for (const i of issues) if (editor.current?.replaceFirst(i.original, i.suggestion)) n++;
                setIssues([]);
                say(`${n}곳을 고쳤습니다 (⌘Z로 되돌리기)`);
              }}
            >
              모두 고치기
            </button>
          </div>
          <ul className="proof-list">
            {issues.map((i, n) => (
              <li key={`${n}-${i.original}`}>
                <div className="proof-row" onClick={() => editor.current?.selectFirst(i.original)} title="눌러서 글에서 보기">
                  <span className={`pk${i.local ? ' local' : ''}`}>{i.kind}</span>
                  <s>{i.original}</s> → <b>{i.suggestion}</b>
                </div>
                {i.reason && <div className="proof-why">{i.reason}</div>}
                <div className="proof-acts">
                  <button onClick={() => fix(i)}>고치기</button>
                  <button onClick={() => setIssues((xs) => xs?.filter((x) => x !== i) ?? null)}>무시</button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** 설정 › 쓰기 도구: 연결 열쇠 (키체인에만 저장) */
export function AiKeySettings({ hasKey, onChange, say }: { hasKey: boolean | null; onChange(v: boolean): void; say(m: string): void }) {
  const [key, setKey] = useState('');
  return (
    <>
      <div className="update-row">
        <span>{hasKey ? 'Claude 연결됨 ✓ (열쇠는 맥 키체인에 있음)' : 'Claude 연결 열쇠가 없습니다'}</span>
        {hasKey && (
          <button onClick={() => void api.aiDeleteKey().then(() => (onChange(false), say('연결 열쇠를 지웠습니다')), (e) => say(String(e)))}>
            열쇠 지우기
          </button>
        )}
      </div>
      <div className="update-row">
        <input type="password" autoComplete="off" placeholder={hasKey ? '새 열쇠로 바꾸기' : '연결 열쇠 붙여 넣기 (sk-ant-…)'} value={key} onChange={(e) => setKey(e.target.value)} style={{ flex: 1 }} />
        <button
          disabled={!key.trim()}
          onClick={() =>
            void api.aiSetKey(key).then(
              () => (setKey(''), onChange(true), say('키체인에 저장했습니다')),
              (e) => say(String(e)),
            )
          }
        >
          저장
        </button>
      </div>
      <p className="hint small">
        열쇠는 console.anthropic.com › API Keys 에서 만듭니다. 글방은 열쇠를 맥 키체인에만 두고, 쓰기 도구·교정을 누를 때만 그 글을 Claude에 보냅니다. 쓴 만큼 Anthropic 계정에 요금이 나옵니다.
      </p>
    </>
  );
}
