// 글방 자체 교정 — 연결 열쇠 없이도 바로 되는 검사 (자주 틀리는 맞춤법·띄어쓰기·문장부호)
import type { ProofIssue } from './api';

/** [틀린 것, 바른 것, 까닭] — 낱말 앞뒤가 한글이 아닐 때만 잡는다 */
const WORDS: [string, string, string][] = [
  ['몇일', '며칠', '‘며칠’이 표준어'],
  ['됬', '됐', '‘되었’의 준말은 ‘됐’'],
  ['되요', '돼요', '‘되어요’의 준말은 ‘돼요’'],
  ['되서', '돼서', '‘되어서’의 준말은 ‘돼서’'],
  ['안되요', '안 돼요', '‘안 돼요’ (띄어 쓰고 ‘돼’)'],
  ['할께', '할게', '‘-ㄹ게’로 적음'],
  ['갈께', '갈게', '‘-ㄹ게’로 적음'],
  ['줄께', '줄게', '‘-ㄹ게’로 적음'],
  ['올께', '올게', '‘-ㄹ게’로 적음'],
  ['금새', '금세', '‘금시에’의 준말은 ‘금세’'],
  ['역활', '역할', '‘역할(役割)’'],
  ['희안', '희한', '‘희한(稀罕)하다’'],
  ['설겆이', '설거지', '‘설거지’가 표준어'],
  ['오랫만', '오랜만', '‘오래간만’의 준말은 ‘오랜만’'],
  ['어떻해', '어떡해', '‘어떻게 해’의 준말은 ‘어떡해’'],
  ['어의없', '어이없', '‘어이없다’'],
  ['일일히', '일일이', '‘-이’로 적음'],
  ['깨끗히', '깨끗이', '‘-이’로 적음'],
  ['곰곰히', '곰곰이', '‘-이’로 적음'],
  ['틈틈히', '틈틈이', '‘-이’로 적음'],
  ['솔직이', '솔직히', '‘-히’로 적음'],
  ['구지', '굳이', '‘굳이’로 적음'],
  ['어짜피', '어차피', '‘어차피(於此彼)’'],
  ['왠만', '웬만', '‘웬만하다’'],
  ['웬지', '왠지', '‘왜인지’의 준말은 ‘왠지’'],
  ['내노라', '내로라', '‘내로라하다’'],
  ['뒷처리', '뒤처리', '뒤가 거센소리라 사이시옷을 쓰지 않음'],
  ['윗층', '위층', '뒤가 거센소리라 사이시옷을 쓰지 않음'],
  ['문안하', '무난하', '‘무난(無難)하다’'],
  ['건내', '건네', '‘건네다’'],
  ['바램', '바람', '‘바라다’의 명사는 ‘바람’'],
  ['않하', '안 하', '‘아니 하’의 준말은 ‘안 하’'],
  ['않돼', '안 돼', '‘아니 돼’의 준말은 ‘안 돼’'],
  ['않되', '안 되', '‘아니 되’의 준말은 ‘안 되’'],
  ['넓직', '널찍', '‘널찍하다’'],
  ['짜집기', '짜깁기', '‘짜깁기’가 표준어'],
  ['예기치않', '예기치 않', '띄어 씀'],
  ['수 밖에', '수밖에', '‘밖에’는 조사라 붙여 씀'],
  ['할수 있', '할 수 있', '‘수’는 의존 명사라 띄어 씀'],
  ['할수없', '할 수 없', '‘수’는 의존 명사라 띄어 씀'],
  ['할수있', '할 수 있', '‘수’는 의존 명사라 띄어 씀'],
];

const HANGUL = /[가-힣]/;

/** 코드(```…```, `…`)는 검사하지 않게 같은 길이의 빈칸으로 가린다 */
function maskCode(text: string) {
  return text.replace(/```[\s\S]*?```/g, (m) => ' '.repeat(m.length)).replace(/`[^`\n]*`/g, (m) => ' '.repeat(m.length));
}

export function checkLocal(text: string): ProofIssue[] {
  const t = maskCode(text);
  const out: ProofIssue[] = [];
  const seen = new Set<string>();
  const add = (original: string, suggestion: string, reason: string, kind: string) => {
    const k = `${original}→${suggestion}`;
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ original, suggestion, reason, kind, local: true });
  };
  for (const [bad, good, why] of WORDS) {
    let i = t.indexOf(bad);
    while (i >= 0) {
      // 앞이 한글이면 다른 낱말의 일부일 수 있음 (예: ‘바램’은 ‘빛바램’ 아님 확인)
      const before = i > 0 ? t[i - 1] : '';
      if (!HANGUL.test(before) || bad.includes(' ')) {
        // 틀린 낱말이 든 어절 통째로 보여 주고 바꾼다
        let a = i;
        while (a > 0 && HANGUL.test(t[a - 1])) a--;
        let b = i + bad.length;
        while (b < t.length && HANGUL.test(t[b])) b++;
        const word = text.slice(a, b);
        add(word, word.replace(bad, good), why, bad.includes(' ') || good.includes(' ') ? '띄어쓰기' : '맞춤법');
      }
      i = t.indexOf(bad, i + bad.length);
    }
  }
  // 두 칸 이상 빈칸 (줄 맨 앞 들여쓰기·표는 빼고)
  for (const m of t.matchAll(/(\S)( {2,})(\S)/g)) {
    const line = t.slice(t.lastIndexOf('\n', m.index) + 1, t.indexOf('\n', m.index) < 0 ? undefined : t.indexOf('\n', m.index));
    if (line.trimStart().startsWith('|')) continue;
    add(m[0], `${m[1]} ${m[3]}`, '빈칸이 두 칸 이상', '띄어쓰기');
  }
  // 문장부호 앞 빈칸
  for (const m of t.matchAll(/([가-힣]) +([.,!?])(?=\s|$)/g)) add(m[0], `${m[1]}${m[2]}`, '문장부호는 앞말에 붙여 씀', '띄어쓰기');
  // 같은 낱말 되풀이
  for (const m of t.matchAll(/(^|\s)([가-힣]{1,6}) \2(?=\s|[.,!?]|$)/gm)) add(`${m[2]} ${m[2]}`, m[2], '같은 낱말이 두 번', '표현');
  return out;
}
