'use strict';

// 껍데기 시험 화면을 띄우는 작은 서버: node test/server.js [포트]
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const port = Number(process.argv[2]) || 4173;
http.createServer((req, res) => {
  const quick = new URL(req.url, 'http://x').pathname.endsWith('/quick');
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(fs.readFileSync(path.join(__dirname, quick ? 'quick.html' : 'home.html')));
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/withy/home`));
