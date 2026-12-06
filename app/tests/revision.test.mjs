// 수정 모드 시험 (Node 기본 시험 도구, TS는 형만 벗겨서 실행)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EditorState } from '@codemirror/state';
import { revisionMode, spansOf } from '../src/revision.ts';

const st = (doc, cursor = doc.length) => EditorState.create({ doc, selection: { anchor: cursor }, extensions: [revisionMode()] });
const type = (s, text) => s.update({ changes: { from: s.selection.main.head, insert: text }, userEvent: 'input.type' }).state;
const back = (s) => {
  const h = s.selection.main.head;
  return s.update({ changes: { from: h - 1, to: h }, userEvent: 'delete.backward' }).state;
};
const fwd = (s) => {
  const h = s.selection.main.head;
  return s.update({ changes: { from: h, to: h + 1 }, userEvent: 'delete.forward' }).state;
};

test('넣은 글은 {++ ++}, 이어 친 글은 같은 표시 안으로', () => {
  let s = st('가나다', 1);
  s = type(s, 'X');
  s = type(s, 'Y');
  assert.equal(s.doc.toString(), '가{++XY++}나다');
});

test('⌫ 은 지운 표시로, 이어 지우면 하나로 합침', () => {
  let s = st('가나다');
  s = back(s);
  s = back(s);
  assert.equal(s.doc.toString(), '가{--나다--}');
  assert.equal(s.selection.main.head, 1);
});

test('넣은 글을 지우면 그냥 지워지고, 다 지우면 표시도 없어짐', () => {
  let s = st('가', 1);
  s = type(s, 'X');
  s = back(s);
  assert.equal(s.doc.toString(), '가');
});

test('⌦ 앞으로 지우기도 지운 표시로 합침', () => {
  let s = st('가나다', 0);
  s = fwd(s);
  s = fwd(s);
  assert.equal(s.doc.toString(), '{--가나--}다');
});

test('고른 글 위에 쓰면 {--옛 글--}{++새 글++}', () => {
  let s = EditorState.create({ doc: '가나다', selection: { anchor: 1, head: 2 }, extensions: [revisionMode()] });
  s = s.update({ changes: { from: 1, to: 2, insert: 'Z' }, userEvent: 'input.type' }).state;
  assert.equal(s.doc.toString(), '가{--나--}{++Z++}다');
});

test('줄바꿈은 표시하지 않음', () => {
  let s = st('가', 1);
  s = type(s, '\n');
  assert.equal(s.doc.toString(), '가\n');
});

test('고친 곳 찾기', () => {
  const sp = spansOf('a{++b++}c{--d--}');
  assert.deepEqual(sp.map((x) => x.kind), ['ins', 'del']);
  assert.equal(sp[0].s, 1);
  assert.equal(sp[1].e, 16);
});
