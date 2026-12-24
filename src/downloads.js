'use strict';

const { app, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

/** 같은 이름이 있으면 `이름 (2).xlsx` 처럼 붙인다. */
function freeName(dir, name) {
  const { name: base, ext } = path.parse(name.replace(/[/\\:]/g, '-') || 'withy');
  for (let n = 1; ; n += 1) {
    const file = path.join(dir, n === 1 ? `${base}${ext}` : `${base} (${n})${ext}`);
    if (!fs.existsSync(file)) return file;
  }
}

/**
 * 내보낸 엑셀과 저장한 사진은 브라우저처럼 다운로드 폴더에 바로 저장한다. 그냥 두면 저장 창이 뜨는데
 * 제목이 `blob:https://…` 이고, 웹은 저장하기도 전에 "저장했어요"라고 말한다.
 */
function saveToDownloads() {
  session.defaultSession.on('will-download', (_event, item) => {
    const file = freeName(app.getPath('downloads'), item.getFilename());
    item.setSavePath(file);
    item.once('done', (_e, state) => {
      if (state === 'completed') app.dock?.downloadFinished(file); // 맥 독의 다운로드 폴더가 통통 튄다
      else console.warn('[withy] download failed:', state);
    });
  });
}

module.exports = { saveToDownloads, freeName };
