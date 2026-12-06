// 내보내기 미리보기 — 고른 스타일로 실제 쪽(용지·여백·머리글·쪽 번호)을 그려 보인다. 양면(펼침) 보기.
import { useEffect, useRef, useState } from 'react';
import { api, assetSrc, withAssetSrc } from './api';
import { clearPages, renderPages } from './paged';

export function ExportPreview({ styleId, author, target }: { styleId: string; author: string; target(): { paths: string[]; title: string } }) {
  const [on, setOn] = useState(false);
  const [spread, setSpread] = useState(false);
  const [pages, setPages] = useState(0);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const t = target();
  const key = `${styleId}|${t.paths.join(',')}|${author}`;

  useEffect(() => {
    if (!on || !box.current) return;
    let off = false;
    setBusy(true);
    void (async () => {
      try {
        const { paths, title } = target();
        if (!paths.length) return;
        const [html, css] = await Promise.all([api.exportSheets(paths, 'fragment', title, styleId), api.pageCss(styleId, title, author)]);
        if (off || !box.current) return;
        setDone(false);
        const n = await renderPages(withAssetSrc(html, assetSrc), css, box.current);
        if (!off) {
          setPages(n);
          setDone(true);
        }
      } catch (e) {
        if (box.current) box.current.textContent = `미리보기를 만들지 못했습니다: ${e}`;
      } finally {
        if (!off) setBusy(false);
      }
    })();
    return () => {
      off = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, key]);
  useEffect(() => () => clearPages(), []);

  return (
    <div className="export-preview">
      <div className="export-row">
        <b>미리보기</b>
        <button className={on ? 'on' : ''} onClick={() => setOn((x) => !x)}>
          {on ? '닫기' : '쪽 모양 보기'}
        </button>
        {on && (
          <button className={spread ? 'on' : ''} onClick={() => setSpread((x) => !x)} title="왼쪽·오른쪽 쪽을 나란히 (양면 책)">
            {spread ? '한 쪽씩' : '양면 펼침'}
          </button>
        )}
        {on && <span className="hint small">{busy ? '쪽을 나누는 중…' : `${pages}쪽${t.paths.length > 1 ? ' (앞 시트 3개)' : ''}`}</span>}
      </div>
      {on && <div ref={box} className={`pv-pages${spread ? ' spread' : ''}${done ? ' done' : ''}`} />}
    </div>
  );
}
