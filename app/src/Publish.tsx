// 발행 창: 계정(WordPress·Ghost·Micro.blog) 고르기·추가 → 제목·초안·태그 → 올리기.
// 비밀번호·키는 앱 두뇌(Rust)가 맥 키체인에만 넣는다. 이 화면은 입력만 넘기고 기억하지 않는다.
import { useEffect, useState } from 'react';
import { api, type PublishAccount, type PublishKind, type PublishRecord } from './api';
import { confirmAsk } from './Dialog';

const KINDS: { id: PublishKind; name: string; url: string; secret: string; help: string }[] = [
  {
    id: 'wordPress',
    name: 'WordPress',
    url: '블로그 주소 (예: https://내블로그.com)',
    secret: '응용 프로그램 비밀번호',
    help: 'WordPress 관리자 › 사용자 › 프로필 › ‘응용 프로그램 비밀번호’에서 새로 만든 비밀번호를 넣으세요 (평소 로그인 비밀번호가 아님).',
  },
  {
    id: 'ghost',
    name: 'Ghost',
    url: '블로그 주소 (예: https://내블로그.ghost.io)',
    secret: '관리 API 키 (Admin API key)',
    help: 'Ghost 관리자 › 설정 › 통합(Integrations) › ‘사용자 지정 통합 추가’ → 나오는 Admin API key(‘아이디:비밀’ 꼴)를 넣으세요.',
  },
  {
    id: 'microBlog',
    name: 'Micro.blog',
    url: '주소 (비우면 https://micro.blog)',
    secret: '앱 토큰',
    help: 'Micro.blog › 계정 › ‘App tokens’에서 새 토큰을 만들어 넣으세요.',
  },
];

interface Props {
  sheetPaths: string[];
  groupPaths: string[];
  groupName: string;
  tags: string[];
  /** 처음 고를 계정 (내보내기 창의 발행 탭에서) */
  account?: string;
  onClose(): void;
  say(m: string): void;
}

export function PublishPanel({ sheetPaths, groupPaths, groupName, tags: initTags, account, onClose, say }: Props) {
  const [accounts, setAccounts] = useState<PublishAccount[]>([]);
  const [sel, setSel] = useState('');
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ kind: 'wordPress' as PublishKind, name: '', url: '', user: '', secret: '' });
  const [title, setTitle] = useState('');
  const [draft, setDraft] = useState(true);
  const [tags, setTags] = useState(initTags.join(', '));
  const [cats, setCats] = useState('');
  const [when, setWhen] = useState('');
  const [update, setUpdate] = useState(false);
  const [records, setRecords] = useState<PublishRecord[]>([]);
  useEffect(() => {
    if (sheetPaths[0])
      void api
        .loadSheet(sheetPaths[0])
        .then((d) => setRecords(d.info.published ?? []))
        .catch(() => {});
  }, [sheetPaths]);
  const [scope, setScope] = useState<'sheet' | 'group'>(sheetPaths.length ? 'sheet' : 'group');
  const [busy, setBusy] = useState<'' | 'save' | 'verify' | 'publish'>('');
  const [result, setResult] = useState<{ url: string | null; images: number } | null>(null);

  const reload = async (pick?: string) => {
    const a = await api.publishAccounts();
    setAccounts(a);
    setSel((s) => pick ?? (a.some((x) => x.id === s) ? s : (a[0]?.id ?? '')));
    if (!a.length) setAdding(true);
  };
  useEffect(() => {
    void reload(account);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const kind = KINDS.find((k) => k.id === form.kind)!;
  const acc = accounts.find((a) => a.id === sel);
  const prev = records.find((r) => r.account === sel);

  const saveAccount = async () => {
    setBusy('save');
    try {
      const a = await api.saveAccount({ id: '', kind: form.kind, name: form.name, url: form.url, user: form.user }, form.secret);
      setForm({ ...form, secret: '' });
      setAdding(false);
      await reload(a.id);
      say('계정을 저장했습니다 (비밀번호는 맥 키체인에)');
    } catch (e) {
      say(String(e));
    } finally {
      setBusy('');
    }
  };

  const verify = async () => {
    if (!acc) return;
    setBusy('verify');
    try {
      say(await api.verifyAccount(acc.id));
    } catch (e) {
      say(String(e));
    } finally {
      setBusy('');
    }
  };

  const remove = async () => {
    if (!acc || !(await confirmAsk(`‘${acc.name}’ 계정을 지울까요? (키체인의 비밀번호도 지웁니다)`))) return;
    await api.deleteAccount(acc.id);
    await reload('');
  };

  const publish = async () => {
    if (!acc) return;
    const paths = scope === 'sheet' ? sheetPaths : groupPaths;
    if (!paths.length) return say('발행할 글이 없습니다');
    setBusy('publish');
    setResult(null);
    try {
      const r = await api.publish({
        account: acc.id,
        paths,
        title,
        draft,
        tags: tags
          .split(/[,，]/)
          .map((t) => t.trim())
          .filter(Boolean),
        categories: cats
          .split(/[,，]/)
          .map((t) => t.trim())
          .filter(Boolean),
        date: !draft && when ? `${when}:00` : null,
        update: update && !!prev?.postId,
      });
      setResult(r);
    } catch (e) {
      say(`발행하지 못했습니다: ${e}`);
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="panel publish" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="발행">
        <h2>발행</h2>
        {!adding && accounts.length > 0 && (
          <>
            <div className="pub-row">
              <b>계정</b>
              <select value={sel} onChange={(e) => setSel(e.target.value)}>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} — {KINDS.find((k) => k.id === a.kind)?.name}
                  </option>
                ))}
              </select>
              <button onClick={() => void verify()} disabled={!!busy}>
                {busy === 'verify' ? '확인 중…' : '연결 시험'}
              </button>
              <button onClick={() => setAdding(true)}>＋ 계정</button>
              <button className="x" title="계정 지우기" onClick={() => void remove()}>
                ✕
              </button>
            </div>
            <div className="pub-row">
              <b>글</b>
              <label>
                <input type="radio" checked={scope === 'sheet'} disabled={!sheetPaths.length} onChange={() => setScope('sheet')} /> 이 시트
              </label>
              <label>
                <input type="radio" checked={scope === 'group'} disabled={!groupPaths.length} onChange={() => setScope('group')} /> ‘{groupName}’ 전체를 한 글로
              </label>
            </div>
            <div className="pub-row">
              <b>제목</b>
              <input value={title} placeholder="비우면 첫 줄 제목(# …)을 씁니다" onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div className="pub-row">
              <b>태그</b>
              <input value={tags} placeholder="쉼표로 나눔 (키워드가 미리 들어감)" onChange={(e) => setTags(e.target.value)} />
            </div>
            {acc?.kind === 'wordPress' && (
              <div className="pub-row">
                <b>분류</b>
                <input value={cats} placeholder="카테고리, 쉼표로 나눔 (없으면 만듦)" onChange={(e) => setCats(e.target.value)} />
              </div>
            )}
            <div className="pub-row">
              <b>상태</b>
              <label>
                <input type="radio" checked={draft} onChange={() => setDraft(true)} /> 초안으로 (블로그에서 다듬고 게시)
              </label>
              <label>
                <input type="radio" checked={!draft} onChange={() => setDraft(false)} /> 게시
              </label>
            </div>
            {!draft && acc?.kind === 'wordPress' && (
              <div className="pub-row">
                <b>예약</b>
                <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
                <span className="hint small">{when ? '이 시각에 게시 (블로그 시간대)' : '비우면 바로'}</span>
              </div>
            )}
            {prev && (
              <div className="pub-row">
                <b>전에 올림</b>
                <span className="hint small">
                  {new Date(prev.date).toLocaleString('ko-KR')}
                  {prev.url && (
                    <>
                      {' · '}
                      <a href="#" onClick={(e) => (e.preventDefault(), void api.openUrl(prev.url!))}>
                        글 보기
                      </a>
                    </>
                  )}
                </span>
                {acc?.kind === 'wordPress' && prev.postId && (
                  <label>
                    <input type="checkbox" checked={update} onChange={(e) => setUpdate(e.target.checked)} /> 새 글 대신 그 글을 고치기
                  </label>
                )}
              </div>
            )}
            <p className="hint small">코멘트·지울 표시·추가자료는 빠지고, 글 안의 그림은 블로그로 함께 올라갑니다.</p>
            <div className="dialog-btns">
              <button onClick={onClose}>닫기</button>
              <button className="primary" onClick={() => void publish()} disabled={!!busy}>
                {busy === 'publish' ? '올리는 중…' : draft ? '초안으로 올리기' : '게시하기'}
              </button>
            </div>
            {result && (
              <p className="pub-done">
                ✓ 올렸습니다{result.images ? ` (그림 ${result.images}개 포함)` : ''}.{' '}
                {result.url && (
                  <button className="link inline" onClick={() => void api.openUrl(result.url!)}>
                    블로그에서 보기
                  </button>
                )}
              </p>
            )}
          </>
        )}
        {adding && (
          <>
            <div className="pub-row">
              <b>서비스</b>
              {KINDS.map((k) => (
                <label key={k.id}>
                  <input type="radio" checked={form.kind === k.id} onChange={() => setForm({ ...form, kind: k.id })} /> {k.name}
                </label>
              ))}
            </div>
            <div className="pub-row">
              <b>주소</b>
              <input value={form.url} placeholder={kind.url} onChange={(e) => setForm({ ...form, url: e.target.value })} />
            </div>
            {form.kind === 'wordPress' && (
              <div className="pub-row">
                <b>사용자</b>
                <input value={form.user} placeholder="WordPress 사용자 이름" onChange={(e) => setForm({ ...form, user: e.target.value })} />
              </div>
            )}
            <div className="pub-row">
              <b>비밀</b>
              <input type="password" autoComplete="off" value={form.secret} placeholder={kind.secret} onChange={(e) => setForm({ ...form, secret: e.target.value })} />
            </div>
            <div className="pub-row">
              <b>이름</b>
              <input value={form.name} placeholder="목록에 보일 이름 (비우면 주소)" onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <p className="hint small">
              {kind.help}
              <br />
              비밀번호·키는 이 맥의 <b>키체인</b>에만 저장됩니다.
            </p>
            <div className="dialog-btns">
              <button onClick={() => (accounts.length ? setAdding(false) : onClose())}>취소</button>
              <button className="primary" onClick={() => void saveAccount()} disabled={!!busy}>
                {busy === 'save' ? '저장 중…' : '계정 저장'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** 설정 › 계정 (Ulysses ‘계정’ 탭): 발행 계정 보기·추가·연결 확인·지우기 */
export function AccountSettings() {
  const [accounts, setAccounts] = useState<PublishAccount[]>([]);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ kind: 'wordPress' as PublishKind, name: '', url: '', user: '', secret: '' });
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState('');
  const reload = async () => setAccounts(await api.publishAccounts());
  useEffect(() => {
    void reload();
  }, []);
  const kind = KINDS.find((k) => k.id === form.kind)!;
  const save = async () => {
    setBusy('save');
    try {
      await api.saveAccount({ id: '', kind: form.kind, name: form.name, url: form.url, user: form.user }, form.secret);
      setForm({ ...form, name: '', url: '', user: '', secret: '' });
      setAdding(false);
      await reload();
      setMsg('계정을 저장했습니다 (비밀번호는 맥 키체인에)');
    } catch (e) {
      setMsg(String(e));
    } finally {
      setBusy('');
    }
  };
  return (
    <div className="acc-set">
      {accounts.map((a) => (
        <div key={a.id} className="acc-row">
          <b>{a.name}</b>
          <span className="hint small">
            {KINDS.find((k) => k.id === a.kind)?.name} · {a.url}
          </span>
          <span className="grow" />
          <button
            disabled={!!busy}
            onClick={async () => {
              setBusy(a.id);
              try {
                setMsg(await api.verifyAccount(a.id));
              } catch (e) {
                setMsg(String(e));
              } finally {
                setBusy('');
              }
            }}
          >
            {busy === a.id ? '확인 중…' : '연결 확인'}
          </button>
          <button
            className="danger-btn"
            onClick={async () => {
              if (!(await confirmAsk(`‘${a.name}’ 계정을 지울까요? (키체인의 비밀번호도 지웁니다)`))) return;
              await api.deleteAccount(a.id);
              await reload();
            }}
          >
            지우기
          </button>
        </div>
      ))}
      {!accounts.length && !adding && <p className="hint small">발행 계정이 없습니다. WordPress·Ghost·Micro.blog 계정을 넣으면 내보내기 창과 발행에서 씁니다.</p>}
      {adding ? (
        <div className="acc-form">
          <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as PublishKind })}>
            {KINDS.map((k) => (
              <option key={k.id} value={k.id}>
                {k.name}
              </option>
            ))}
          </select>
          <input placeholder="이름 (예: 내 블로그)" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input placeholder={kind.url} value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} />
          {form.kind === 'wordPress' && <input placeholder="사용자 이름" value={form.user} onChange={(e) => setForm({ ...form, user: e.target.value })} />}
          <input type="password" placeholder={kind.secret} value={form.secret} onChange={(e) => setForm({ ...form, secret: e.target.value })} />
          <p className="hint small">{kind.help}</p>
          <div className="row-btns">
            <button onClick={() => setAdding(false)}>취소</button>
            <button className="primary" disabled={busy === 'save' || !form.secret.trim()} onClick={() => void save()}>
              저장
            </button>
          </div>
        </div>
      ) : (
        <button onClick={() => setAdding(true)}>＋ 계정 추가</button>
      )}
      {msg && <p className="hint small">{msg}</p>}
    </div>
  );
}
