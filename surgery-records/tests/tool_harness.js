// 手術記録ツールのテストで共通に使う道具(ローカルの http サーバー、OPFS 操作、結果の記録)
const { chromium } = require('playwright');
const http = require('http');
const path = require('path');
const fs = require('fs');

const TOOL_FILE = '手術記録ツール.html';

// htmlPath のファイルを http://127.0.0.1:<port>/手術記録ツール.html で配る
async function startServer(htmlPath) {
  const server = http.createServer((req, res) => {
    if (decodeURIComponent(req.url.split('?')[0]) !== '/' + TOOL_FILE) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); fs.createReadStream(htmlPath).pipe(res);
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return { server, url: `http://127.0.0.1:${server.address().port}/${encodeURIComponent(TOOL_FILE)}` };
}

// 日本語のファイル名を扱うため、Chromium は UTF-8 のロケールで起動する
const launch = () => chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } });

// OPFS を操作する小道具をページに入れる(CSP で eval は使えないので evaluate の中で定義する)
async function installOpfs(page) {
  await page.evaluate(() => {
    window.__dir = async (p, create = true) => {
      let d = await navigator.storage.getDirectory();
      for (const seg of p.split('/').filter(Boolean)) d = await d.getDirectoryHandle(seg, { create });
      return d;
    };
    window.__write = async (p, bytes) => {
      const parts = p.split('/'); const name = parts.pop();
      const d = await window.__dir(parts.join('/'));
      const fh = await d.getFileHandle(name, { create: true }); const w = await fh.createWritable();
      await w.write(typeof bytes === 'string' ? bytes : new Uint8Array(bytes)); await w.close();
    };
    window.__tree = async (p) => {
      const out = {};
      const walk = async (d, pre) => { for await (const [n, h] of d.entries()) { const r = pre ? pre + '/' + n : n; if (h.kind === 'directory') await walk(h, r); else out[r] = (await h.getFile()).size; } };
      await walk(await window.__dir(p, false), '');
      return out;
    };
    window.__read = async (p) => { const parts = p.split('/'); const name = parts.pop(); const d = await window.__dir(parts.join('/'), false); return (await (await d.getFileHandle(name)).getFile()).text(); };
    window.__bytes = async (p) => { const parts = p.split('/'); const name = parts.pop(); const d = await window.__dir(parts.join('/'), false); return [...new Uint8Array(await (await (await d.getFileHandle(name)).getFile()).arrayBuffer())]; };
    window.__rm = async (p) => { const parts = p.split('/'); const name = parts.pop(); await (await window.__dir(parts.join('/'), false)).removeEntry(name, { recursive: true }); };
  });
}

function makeChecker() {
  const results = [];
  const check = (name, cond, detail) => {
    results.push({ name, ok: !!cond });
    console.log(`${cond ? 'OK  ' : 'NG  '} ${name}${!cond && detail !== undefined ? ' -- ' + JSON.stringify(detail) : ''}`);
  };
  const finish = () => {
    const ng = results.filter((r) => !r.ok);
    console.log(`\n${results.length - ng.length}/${results.length} OK`);
    return ng.length ? 1 : 0;
  };
  return { check, finish };
}

const msg = (page) => page.textContent('#msg');
const visible = (page, id) => page.evaluate((i) => !document.getElementById(i).hidden, id);
// ボタンを押して、画面上部の案内が出るまで待つ(処理は非同期なので)
async function clickAndWait(page, sel) {
  await page.evaluate(() => { document.getElementById('msg').textContent = ''; });
  await page.click(sel);
  await page.waitForFunction(() => document.getElementById('msg').textContent.length > 0, null, { timeout: 10000 });
}
// コピーボタンを押して、終わるまで待つ
async function copyAndWait(page) {
  await page.evaluate(() => { document.getElementById('importResult').textContent = ''; });
  await page.click('#btnCopy');
  await page.waitForFunction(() => !TEST_HOOKS.state.busy && document.getElementById('importResult').textContent.length > 0, null, { timeout: 30000 });
}

module.exports = { TOOL_FILE, startServer, launch, installOpfs, makeChecker, msg, visible, clickAndWait, copyAndWait, path, fs };
