'use strict';

/**
 * 스토어판의 이름(위디 · Withy)과 큰 아이콘을 resources.pri 하나에 모은다.
 *
 * electron-builder 가 쓰는 설정은 언어와 배율마다 파일을 나누는데(resources.language-ko.pri …),
 * 나눈 파일은 따로 올리는 '리소스 패키지'용이라 앱 하나에 같이 넣으면 윈도우가 읽지 않는다.
 * 그러면 한국어 윈도우에서도 'Withy'로 보인다. 설정 파일을 바꿀 길이 없어서, 그 파일이 쓰이기
 * 바로 전에 불리는 이 훅에서 나누라는 줄만 지운다.
 */
const fs = require('node:fs');
const path = require('node:path');

module.exports = async function onePri() {
  const file = path.join(path.dirname(require.resolve('app-builder-lib/package.json')), 'templates', 'appx', 'priconfig.xml');
  const before = fs.readFileSync(file, 'utf8');
  const after = before.replace(/\s*<autoResourcePackage [^>]*\/>/g, '');
  if (after !== before) fs.writeFileSync(file, after);
  if (after.includes('autoResourcePackage')) throw new Error('priconfig.xml 모양이 바뀌었어요. scripts/appx-one-pri.js 를 고치세요.');
};
