// 본문 그림 크기·위치 시험 (Node 기본 시험 도구, TS는 형만 벗겨서 실행)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitLook, joinLook, imageMarkup, moveImageText, snapWidth } from '../src/imageTools.ts';

test('제목 자리에서 크기·위치와 캡션을 나눈다', () => {
  assert.deepEqual(splitLook('w=50 a=center 우리 집 고양이'), { look: { w: 50, a: 'center' }, caption: '우리 집 고양이' });
  assert.deepEqual(splitLook('우리 집'), { look: {}, caption: '우리 집' });
  assert.deepEqual(splitLook('w=500'), { look: { w: 100 }, caption: '' });
});

test('크기 100%·왼쪽은 적지 않는다', () => {
  assert.equal(joinLook({ w: 100, a: 'left' }, ''), '');
  assert.equal(imageMarkup('설명', 'a.png', { w: 40, a: 'right' }, '캡션'), '![설명](a.png "w=40 a=right 캡션")');
  assert.equal(imageMarkup('', 'a.png', {}, ''), '![](a.png)');
});

test('그림 줄을 다른 문단 앞으로 옮긴다', () => {
  const doc = '첫 문단\n\n![](a.png)\n\n끝';
  const from = doc.indexOf('![');
  const out = moveImageText(doc, from, from + '![](a.png)'.length, 1, true);
  assert.equal(out.doc, '![](a.png)\n첫 문단\n\n\n끝');
});

test('자주 쓰는 크기에 붙는다', () => {
  assert.equal(snapWidth(49), 50);
  assert.equal(snapWidth(41), 41);
  assert.equal(snapWidth(3), 10);
});

import { needsScroll } from '../src/scrollbars.ts';
test('스크롤 막대: 여백만으로 넘치면 숨기고, 글이 넘칠 때만', () => {
  // 창 800, 위 30·아래 360 여백, 글 500 → 넘치지 않음
  assert.equal(needsScroll(30 + 500 + 360, 30, 360, 800), false);
  // 글 1200 → 넘침
  assert.equal(needsScroll(30 + 1200 + 360, 30, 360, 800), true);
});
