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
// あわせて、OPFS を「先生の PC の本物のディスク」に近づける:
//  - 名前の決まり:Edge・Chrome は本物のディスクでは「~」「.」空白で始まる・終わる名前、見えない文字、.lnk・.exe など、
//    Windows の予約名(CON など)を扱わない(探すと TypeError「Name is not allowed.」、一覧には出ない)。OPFS はこの決まりがゆるいので、
//    ここでまねる(Chromium の IsSafePathComponent と base::i18n::IsFilenameLegal に合わせた。2026-12-11 に依頼者の PC で
//    「~$手術記録台帳.xlsx」を探して失敗したのが、テストで見つからなかった)
//  - Excel が開いているファイル:window.__lock(パス) で「開いている」にすると、ツールが書き換えようとしても最後(close)で失敗し、中身は変わらない
// テストの道具(__write・__tree など)は決まりの外から触る(本物のディスクに「~$」のファイルがある状態を作れるように)
async function installOpfs(page) {
  await page.evaluate(() => {
    const DP = FileSystemDirectoryHandle.prototype; const FP = FileSystemFileHandle.prototype;
    const O = { getFileHandle: DP.getFileHandle, getDirectoryHandle: DP.getDirectoryHandle, removeEntry: DP.removeEntry, entries: DP.entries, createWritable: FP.createWritable };
    const DANGER = /\.(lnk|scf|url|exe|dll|bat|cmd|com|msi|scr|ps1|vbs|hta|reg|jar|pif|cpl)$/i;
    const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
    window.__realDisk = true;
    window.__nameOk = (n) => {
      if (!n || n === '.' || n === '..' || /[/\\]/.test(n)) return false;
      const s = n.startsWith('.') ? n.slice(1) : n;   // 「.git」のような名前は使える
      if (!s) return false;
      if (/["*:<>?|\u0000-\u001f\u007f-\u009f﷐-﷯￾￿]/.test(s) || /\p{Cf}/u.test(s)) return false;
      if (/^[\s.~]|[\s.~]$/.test(s)) return false;
      if (DANGER.test(n) || /\.\{.*\}$/.test(n) || RESERVED.test(n)) return false;
      return true;
    };
    const bad = (m) => new TypeError(`Failed to execute '${m}' on 'FileSystemDirectoryHandle': Name is not allowed.`);
    const guard = (m) => function (n, o) { return window.__realDisk && !window.__nameOk(n) ? Promise.reject(bad(m)) : O[m].call(this, n, o); };
    DP.getFileHandle = guard('getFileHandle'); DP.getDirectoryHandle = guard('getDirectoryHandle');
    window.__locked = [];
    const isLocked = async (fh) => { for (const l of window.__locked) if (await fh.isSameEntry(l)) return true; return false; };
    DP.removeEntry = async function (n, o) {
      if (window.__realDisk && !window.__nameOk(n)) throw bad('removeEntry');
      let fh = null; try { fh = await O.getFileHandle.call(this, n); } catch (_) { /* フォルダか、ない */ }
      if (fh && await isLocked(fh)) throw new DOMException('The file is in use by another program (Excel のまね)', 'NoModificationAllowedError');
      return O.removeEntry.call(this, n, o);
    };
    DP.entries = async function* () { for await (const [n, h] of O.entries.call(this)) if (!window.__realDisk || window.__nameOk(n)) yield [n, h]; };
    DP.values = async function* () { for await (const [, h] of this.entries()) yield h; };
    DP.keys = async function* () { for await (const [n] of this.entries()) yield n; };
    DP[Symbol.asyncIterator] = DP.entries;
    // Excel が開いているファイルは、書いた中身を最後に入れ替えるところ(close)で失敗する。元のファイルはそのまま
    FP.createWritable = async function (o) {
      if (!(await isLocked(this))) return O.createWritable.call(this, o);
      return { write: async () => {}, seek: async () => {}, truncate: async () => {}, abort: async () => {},
        close: async () => { throw new DOMException('The file is in use by another program (Excel のまね)', 'NoModificationAllowedError'); } };
    };
    const raw = async (p, create = true) => {
      let d = await navigator.storage.getDirectory();
      for (const seg of p.split('/').filter(Boolean)) d = await O.getDirectoryHandle.call(d, seg, { create });
      return d;
    };
    const rawFile = async (p, create = false) => { const parts = p.split('/'); const name = parts.pop(); return O.getFileHandle.call(await raw(parts.join('/'), create), name, { create }); };
    window.__dir = raw;
    window.__write = async (p, bytes) => {
      const w = await O.createWritable.call(await rawFile(p, true));
      await w.write(typeof bytes === 'string' ? bytes : new Uint8Array(bytes)); await w.close();
    };
    window.__tree = async (p) => {
      const out = {};
      const walk = async (d, pre) => { for await (const [n, h] of O.entries.call(d)) { const r = pre ? pre + '/' + n : n; if (h.kind === 'directory') await walk(h, r); else out[r] = (await h.getFile()).size; } };
      await walk(await raw(p, false), '');
      return out;
    };
    window.__read = async (p) => (await (await rawFile(p)).getFile()).text();
    window.__bytes = async (p) => [...new Uint8Array(await (await (await rawFile(p)).getFile()).arrayBuffer())];
    window.__rm = async (p) => { const parts = p.split('/'); const name = parts.pop(); await O.removeEntry.call(await raw(parts.join('/'), false), name, { recursive: true }); };
    window.__lock = async (p) => { window.__locked.push(await rawFile(p)); };
    window.__unlock = () => { window.__locked = []; };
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
