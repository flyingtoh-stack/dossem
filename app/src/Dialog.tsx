// 앱 안 묻기 창 — Mac 앱(WKWebView)에서는 window.prompt·confirm이 안 뜰 수 있어 직접 그린다.
import { useEffect, useRef, useState } from 'react';

type Req = { kind: 'ask' | 'confirm'; title: string; value: string; done(v: string | null): void };
let push: ((r: Req) => void) | null = null;

/** 글 입력 받기 (취소하면 null) */
export function ask(title: string, value = ''): Promise<string | null> {
  return new Promise((done) => (push ? push({ kind: 'ask', title, value, done }) : done(window.prompt(title, value))));
}
/** 예/아니오 */
export async function confirmAsk(title: string): Promise<boolean> {
  return new Promise((done) => (push ? push({ kind: 'confirm', title, value: '', done: (v) => done(v !== null) }) : done(window.confirm(title))));
}

export function DialogHost() {
  const [req, setReq] = useState<Req | null>(null);
  const [val, setVal] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const okBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    push = (r) => {
      setReq(r);
      setVal(r.value);
    };
    return () => {
      push = null;
    };
  }, []);
  useEffect(() => {
    if (!req) return;
    requestAnimationFrame(() => (req.kind === 'ask' ? input.current?.select() : okBtn.current?.focus()));
  }, [req]);
  if (!req) return null;
  const finish = (v: string | null) => {
    setReq(null);
    req.done(v);
  };
  return (
    <div className="overlay" onMouseDown={() => finish(null)}>
      <form
        className="dialog"
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          finish(req.kind === 'ask' ? val : '');
        }}
        onKeyDown={(e) => e.key === 'Escape' && finish(null)}
      >
        <p>{req.title}</p>
        {req.kind === 'ask' && <input ref={input} value={val} onChange={(e) => setVal(e.target.value)} />}
        <div className="dialog-btns">
          <button type="button" onClick={() => finish(null)}>
            취소
          </button>
          <button ref={okBtn} type="submit" className="primary">
            확인
          </button>
        </div>
      </form>
    </div>
  );
}
