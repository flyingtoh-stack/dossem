// 내보내기 미리보기 — 쪽으로 나뉘는 형식(PDF·Word·ePub·RTF·HTML)은 고른 스타일로 실제 쪽을 그리고(양면 펼침 가능),
// 글 형식(Markdown·텍스트·TextBundle)은 내보낼 글을 그대로 보인다.
import { useEffect, useRef, useState } from 'react';
import { api, assetSrc, withAssetSrc } from './api';
import { clearPages, renderPages } from './paged';

type Fmt = 'pdf' | 'docx' | 'epub' | 'rtf' | 'html' | 'md' | 'textpack' | 'txt';

export function ExportPreview({ format, styleId, author, target }: { format: Fmt; styleId: string; author: string; target(): { paths: string[]; title: string; more?: boolean } }) {
  const paged = !['md', 'txt', 'textpack'].includes(format);
  const [spread, setSpread] = useState(false);
  const [pages, setPages] = useState(0);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [text, setText] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const t = target();
  const key = `${format}|${styleId}|${t.paths.join(',')}|${author}`;

  useEffect(() => {
    let off = false;
    setBusy(true);
    setDone(false);
    setText('');
    void (async () => {
      try {
        const { paths, title } = target();
        if (!paths.length) {
          setText('내보낼 시트가 없습니다');
          return;
        }
        if (!paged) {
          const out = await api.exportSheets(paths, format === 'txt' ? 'txt' : 'md', title, styleId);
          if (!off) setText(out);
          return;
        }
        const [html, css] = await Promise.all([api.exportSheets(paths, 'fragment', title, styleId), api.pageCss(styleId, title, author)]);
        if (off || !box.current) return;
        const n = await renderPages(withAssetSrc(html, assetSrc), css, box.current);
        if (!off) {
          setPages(n);
          setDone(true);
        }
      } catch (e) {
        if (!off) setText(`미리보기를 만들지 못했습니다: ${e}`);
      } finally {
        if (!off) setBusy(false);
      }
    })();
    return () => {
      off = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => () => clearPages(), []);

  return (
    <div className="export-preview">
      <div className="pv-bar">
        <span className="hint small">{busy ? (paged ? '쪽을 나누는 중…' : '만드는 중…') : paged ? `${pages}쪽${t.more ? ' (앞 시트 3개만 미리보기)' : ''}` : `${text.length.toLocaleString()}자${t.more ? ' (앞 시트 3개만)' : ''}`}</span>
        <span className="grow" />
        {paged && (
          <button className={spread ? 'on' : ''} onClick={() => setSpread((x) => !x)} title="왼쪽·오른쪽 쪽을 나란히 (양면 책)">
            {spread ? '한 쪽씩' : '양면 펼침'}
          </button>
        )}
      </div>
      {paged && text && !busy && !done && <p className="hint small">{text}</p>}
      {paged ? <div ref={box} className={`pv-pages${spread ? ' spread' : ''}${done ? ' done' : ''}`} /> : <pre className="pv-text">{text}</pre>}
    </div>
  );
}
