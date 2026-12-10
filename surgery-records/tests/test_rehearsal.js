// 本番の大きさの模擬で、先生と同じ手順で移し替えを通す(リハーサル)。ネットを切った状態で行う。
// 使い方: node test_rehearsal.js <作業用フォルダ>
// 模擬(make_migration_large.py):症例フォルダ 167 件・3,175 ファイル。名前の書き方 12 通り・古い Excel の「症例一覧」43 行。
// 正解(truth.json)と比べて、黙って間違える行がないか・要確認が多すぎないか・全部同じ中身でコピーされるかを確かめる。
// 画面写真は <作業用フォルダ>/shots に出す。3つ目の引数に html のパスを渡すと、そのツールで試す(直す前のツールで欠陥が出るかの確かめ)。
const H = require('./tool_harness');
const { execFileSync } = require('child_process');
const { path, fs } = H;
const { check, finish } = H.makeChecker();
const work = process.argv[2];
if (!work) { console.error('usage: node test_rehearsal.js <workDir>'); process.exit(2); }
fs.rmSync(work, { recursive: true, force: true }); fs.mkdirSync(work, { recursive: true });

const SHOTS = path.join(work, 'shots'); fs.mkdirSync(SHOTS);
const R = 'Desktop/手術記録';
const OLD = 'Desktop/20260401-20270331';
const MAX_NEED = 10;          // 要確認はこの件数まで(167 件のうち)
const MAX_LOAD_MS = 20000;    // 読み込みの時間
const log = (...a) => console.log(...a);
const norm = (s) => String(s || '').normalize('NFKC').replace(/牧場|ファーム|スタッド/g, '').replace(/[\s_\-]/g, '');
const pyc = (code, file) => execFileSync('python3', ['-c', code, file], { encoding: 'utf-8' });

(async () => {
  execFileSync('python3', [path.join(__dirname, 'make_migration_large.py'), work]);
  const SRC = path.join(work, '20260401-20270331');
  const truth = JSON.parse(fs.readFileSync(path.join(work, 'truth.json'), 'utf-8'));
  const T = Object.fromEntries(truth.cases.map((t) => [t.old, t]));

  const { server, url } = await H.startServer(process.argv[3] || path.join(__dirname, '../tools', H.TOOL_FILE));
  const origin = new URL(url).origin;
  const b = await H.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errs = []; const external = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('request', (r) => { const u = r.url(); if (!u.startsWith(origin) && !/^(data|blob):/.test(u)) external.push(u); });
  await page.goto(url); await H.installOpfs(page);
  const shot = async (name, full = false) => page.screenshot({ path: path.join(SHOTS, name), fullPage: full });
  const counts = () => page.textContent('#migCounts');

  // ---- 0. お試し(v0.3)のあとの状態:手術記録フォルダ・X線の形を覚えている・12/8 の症例を作ってある ----
  const last = truth.cases[truth.cases.length - 1];
  await page.evaluate(async (R) => {
    const r = await window.__dir(R);
    await window.__write(`${R}/_ツールの記録/機器の覚え.json`, JSON.stringify({ '[語]-[数4]-[数4].jpg': 'X線' }));
    await TEST_HOOKS.remember(r, 'Desktop'); await TEST_HOOKS.useRoot(r);
  }, R);
  await page.click('#btnGoNew');
  await page.fill('#nDate', last.iso); await page.fill('#nFarm', last.farm); await page.fill('#nHorse', last.horse); await page.fill('#nProc', last.proc);
  await H.clickAndWait(page, '#btnCreate');

  // 古い年度フォルダをデスクトップに置く(ブラウザの中の仮のフォルダに写す)
  const files = [];
  const walk = (d, pre) => { for (const n of fs.readdirSync(d)) { const p = path.join(d, n); const r = pre ? `${pre}/${n}` : n; if (fs.statSync(p).isDirectory()) walk(p, r); else files.push(r); } };
  walk(SRC, '');
  for (let i = 0; i < files.length; i += 300) {
    const batch = files.slice(i, i + 300).map((r) => ({ p: `${OLD}/${r}`, b: fs.readFileSync(path.join(SRC, ...r.split('/'))).toString('base64') }));
    await page.evaluate(async (batch) => { for (const x of batch) await window.__write(x.p, Uint8Array.from(atob(x.b), (c) => c.charCodeAt(0))); }, batch);
  }
  const shaTree = (p) => page.evaluate(async (p) => {
    const out = {}; const walk = async (d, pre) => { for await (const [n, h] of d.entries()) { const r = pre ? `${pre}/${n}` : n; if (h.kind === 'directory') await walk(h, r); else { const buf = await (await h.getFile()).arrayBuffer(); out[r] = [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((x) => x.toString(16).padStart(2, '0')).join(''); } } };
    await walk(await window.__dir(p, false), ''); return out;
  }, p);
  const before = await shaTree(OLD);
  check('R0-1 模擬の年度フォルダ(3,175 ファイル+古い Excel)', Object.keys(before).length === files.length && files.length > 3000, files.length);
  await ctx.setOffline(true);

  // ---- 1. 古い年度フォルダを選ぶ ----
  await page.click('#btnGoMigrate');
  await page.evaluate(async (p) => { const h = await window.__dir(p, false); window.showDirectoryPicker = async () => h; }, OLD);
  await page.evaluate(() => { document.getElementById('msg').textContent = ''; });
  let t0 = Date.now();
  await page.click('#btnPickOld');
  await page.waitForFunction(() => TEST_HOOKS.migrate.state() && TEST_HOOKS.migrate.state().list && document.getElementById('msg').textContent.includes('読みました'), null, { timeout: 120000 });
  const loadMs = Date.now() - t0;
  const st = await page.evaluate(() => TEST_HOOKS.migrate.state().list.map((x) => ({ old: x.old, iso: x.iso, farm: x.farm, horse: x.horse, proc: x.proc, kubun: x.kubun, ledgerR: x.ledgerR, reasons: x.reasons })));
  const statusOf = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#migTable tr[data-i]')].map((tr) => [TEST_HOOKS.migrate.state().list[Number(tr.dataset.i)].old, tr.querySelector('.st').textContent])));
  const caseN = new Set(files.filter((f) => f.includes('/')).map((f) => f.split('/')[0])).size;
  check(`R1-1 読み込み(${MAX_LOAD_MS / 1000} 秒以内)・症例フォルダの数`, loadMs < MAX_LOAD_MS && st.length === caseN, { loadMs, list: st.length, caseN });
  await shot('01_after_pick.png');

  // 名前の推測を正解と比べる
  const cat = { right: [], noFarm: [], wrong: [], need: [] };
  for (const x of st) {
    const t = T[x.old];
    const right = x.iso === t.iso && norm(x.farm) === norm(t.farm) && norm(x.horse) === norm(t.horse) && norm(x.proc).startsWith(norm(t.proc));
    if (statusOf[x.old] === '要確認') cat.need.push(x);
    else if (right) cat.right.push(x);
    else if (!x.farm && !norm(x.old).includes(norm(t.farm)) && x.iso === t.iso && norm(x.horse) === norm(t.horse) && norm(x.proc).startsWith(norm(t.proc))) cat.noFarm.push(x);
    else cat.wrong.push({ old: x.old, got: [x.iso, x.farm, x.horse, x.proc], want: [t.iso, t.farm, t.horse, t.proc] });
  }
  log(`   推測:正しい ${cat.right.length} / 名前に牧場名がない ${cat.noFarm.length} / OK なのに違う ${cat.wrong.length} / 要確認 ${cat.need.length}`);
  check('R1-2 黙って間違える行がない(OK の行は正解と同じ)', cat.wrong.length === 0, cat.wrong.slice(0, 5));
  check(`R1-3 要確認は ${MAX_NEED} 件まで`, cat.need.length <= MAX_NEED, cat.need.map((x) => `${x.old}: ${x.reasons.join(' / ')}`));
  const noFarmWhy = await page.evaluate((olds) => olds.map((o) => { const i = TEST_HOOKS.migrate.state().list.findIndex((x) => x.old === o); const w = document.querySelector(`#migTable tr.whyrow[data-w="${i}"]`); return w && !w.hidden && w.textContent.includes('牧場名がありません'); }), cat.noFarm.map((x) => x.old));
  check('R1-4 名前に牧場名がない行には、そう知らせる', noFarmWhy.every(Boolean), noFarmWhy);
  const kubunWrong = st.filter((x) => x.proc && x.kubun !== T[x.old].kubun);
  check('R1-5 区分(手術・検査・処置)の見立てが正解と同じ(手術名が入っている行)', kubunWrong.length === 0, kubunWrong.map((x) => `${x.proc}:${x.kubun}`));
  check('R1-6 古い「症例一覧」の行と結びつく', st.filter((x) => x.ledgerR).length === truth.ledger.length, [st.filter((x) => x.ledgerR).length, truth.ledger.length]);
  await page.evaluate(() => document.getElementById('migTable').scrollIntoView());
  await shot('02_table.png');

  // ---- 2. 機器の表 ----
  const devs = await page.evaluate(() => [...document.querySelectorAll('#migDevs tr[data-sig]')].map((r) => ({ sig: r.dataset.sig, ex: r.cells[0].textContent.trim(), v: r.querySelector('select').value })));
  const unset = devs.filter((d) => !d.v);
  log('   機器の表:', devs.length, '行 / 選ぶもの:', unset.map((d) => d.ex).join(' , '));
  check('R2-1 先生が選ぶのは機器のファイルだけ(写真・書類は選んである)', unset.length <= 5 && unset.every((d) => !/^(IMG_|LINE_|写真|スクリーンショット)|\.(pdf|docx|xlsx|heic|mov)$/i.test(d.ex)), unset.map((d) => d.ex));
  await page.evaluate(() => document.getElementById('migDevs').scrollIntoView());
  await shot('03_devices.png');
  // 獣医師が例と場所を見て選ぶ
  const pickDev = (e) => (/^XX-/.test(e) ? 'X線' : /^\d{6}\.jpg$/i.test(e) ? 'エコー' : /ARTHRO/i.test(e) ? '関節鏡' : /\.DAT$/i.test(e) ? '内視鏡'
    : /^(IMG_|LINE_|写真|スクリーンショット)/.test(e) || /\.(HEIC|MOV)$/i.test(e) ? '写真・動画' : /\.(pdf|docx|xlsx)$/i.test(e) ? '書類' : '');
  for (const d of unset) await page.selectOption(`#migDevs tr[data-sig="${d.sig.replace(/"/g, '\\"')}"] select`, pickDev(d.ex));
  check('R2-2 選ぶと決まっていない形がなくなる', !(await counts()).includes('機器が決まっていない'), await counts());

  // ---- 3. はじめは3件だけ ----
  await page.fill('#migLimit', '3');
  const barHas = await page.evaluate(() => document.getElementById('migCopyBar').contains(document.getElementById('migLimit')));
  check('R3-1 「はじめは〇件だけ」は下に貼りつくボタンの横にある', barHas && (await page.textContent('#btnMigCopy')).includes('(3 件。残り'), await page.textContent('#btnMigCopy'));
  await shot('04_limit3.png');
  const copy = async () => {
    await page.evaluate(() => { document.getElementById('migResult').textContent = ''; document.getElementById('msg').textContent = ''; });
    await page.click('#btnMigCopy');
    await page.waitForFunction(() => !TEST_HOOKS.state.busy && document.getElementById('msg').textContent.length > 0, null, { timeout: 600000 });
  };
  await copy();
  const done3 = await page.evaluate(() => TEST_HOOKS.migrate.state().list.filter((x) => x.done).length);
  check('R3-2 3件だけコピーして台帳に3行', done3 === 3 && (await H.msg(page)).includes('3 行足しました'), await H.msg(page));
  await shot('05_result3.png');

  // ---- 4. 要確認を直す(正解を見て直す獣医師のつもりで) ----
  await page.fill('#migLimit', '');
  await page.evaluate((T) => {
    const M = TEST_HOOKS.migrate.state(); const n = (s) => String(s || '').normalize('NFKC');
    M.list.forEach((x, i) => {
      if (x.done) return; const t = T[x.old];
      const tr = document.querySelector(`#migTable tr[data-i="${i}"]`);
      const set = (k, v) => { const inp = tr.querySelector(`.mIn[data-k="${k}"]`); if (inp.value !== v) { inp.value = v; inp.dispatchEvent(new Event('input', { bubbles: true })); } };
      if (n(x.horse) !== n(t.horse)) set('horse', t.horse);
      if (!n(x.proc).startsWith(n(t.proc))) set('proc', t.proc);
      if (n(x.farm).replace(/牧場/, '') !== n(t.farm).replace(/牧場/, '')) set('farm', t.farm);
      const ok = tr.querySelector('.mOk'); if (!ok.checked) { ok.checked = true; ok.dispatchEvent(new Event('change', { bubbles: true })); }
    });
  }, T);
  check('R4-1 直すと要確認が0に', (await counts()).includes('要確認 0 件'), await counts());

  // ---- 5. 残りを全部コピー ----
  t0 = Date.now();
  await copy();
  log('   残りのコピー:', Date.now() - t0, 'ms');
  await page.evaluate(() => document.getElementById('migResult').scrollIntoView({ block: 'start' }));
  await shot('06_result_all.png');
  const dest = await shaTree(`${R}/2026年度`);
  const srcCase = Object.entries(before).filter(([k]) => k.includes('/'));   // 直下のファイル(Excel)は移さない
  const pool = {}; for (const v of Object.values(dest)) pool[v] = (pool[v] || 0) + 1;
  const miss = srcCase.filter(([, v]) => !(pool[v] > 0) || !pool[v]--);
  check('R5-1 症例のファイルが全部、同じ中身でコピーされた(SHA-256)', miss.length === 0 && Object.keys(dest).length === srcCase.length, { miss: miss.slice(0, 5).map(([k]) => k), dest: Object.keys(dest).length, src: srcCase.length });
  check('R5-2 元のフォルダは1バイトも変わっていない', JSON.stringify(await shaTree(OLD)) === JSON.stringify(before));
  const endoDev = new Set(Object.keys(dest).filter((k) => /index\.html$|\.DAT$/i.test(k)).map((k) => k.split('/')[1]));
  check('R5-3 内視鏡の書き出し(html と DAT)が離れずに内視鏡フォルダへ', endoDev.size === 1 && endoDev.has('内視鏡'), [...endoDev]);
  const devDirs = new Set(Object.keys(dest).map((k) => k.split('/')[1]));
  check('R5-4 症例フォルダのすぐ下は機器の名前だけ', [...devDirs].every((d) => ['X線', 'エコー', '関節鏡', '内視鏡', '写真・動画', '書類', 'そのほか'].includes(d)), [...devDirs]);
  const roots = await page.evaluate(async (R) => { const o = []; for await (const [n] of (await window.__dir(R, false)).entries()) o.push(n); return o.sort(); }, R);
  check('R5-5 手術記録フォルダの直下は3つだけ', JSON.stringify(roots) === JSON.stringify(['2026年度', '_ツールの記録', '手術記録台帳.xlsx']), roots);

  // ---- 6. 台帳 ----
  const xlsx = path.join(work, 'ledger_all.xlsx');
  fs.writeFileSync(xlsx, Buffer.from(await page.evaluate((p) => window.__bytes(p), `${R}/手術記録台帳.xlsx`)));
  const L = JSON.parse(pyc(`
import openpyxl,sys,json
ws=openpyxl.load_workbook(sys.argv[1])['症例一覧']
h=[c.value for c in ws[1]]; rows=list(ws.iter_rows(min_row=2,values_only=True))
print(json.dumps({'h':h,'rows':[[str(v) if v is not None else None for v in r] for r in rows]},ensure_ascii=False))`, xlsx));
  const col = (n) => L.h.indexOf(n);
  const folders = L.rows.map((r) => r[col('フォルダ')]);
  const ds = L.rows.map((r) => r[col('年月日')]);
  check('R6-1 台帳:症例フォルダと同じ行数・二重なし・日付の順(2行目以降)',
    L.rows.length === new Set(Object.keys(dest).map((k) => k.split('/')[0])).size && new Set(folders).size === folders.length && ds.slice(1).every((d, i, a) => i === 0 || a[i - 1] <= d),
    { rows: L.rows.length });
  const lk = Object.fromEntries(L.rows.map((r) => [r[col('フォルダ')], r[col('区分')]]));
  const st2 = await page.evaluate(() => TEST_HOOKS.migrate.state().list.map((x) => ({ old: x.old, key: x.newKey })));
  const badK = st2.filter((x) => lk[`${(x.key || '').replace('/', '\\')}`] !== T[x.old].kubun);
  check('R6-2 台帳の区分が正解と同じ(直した後)', badK.length === 0, badK.slice(0, 5).map((x) => x.old));
  check('R6-3 古い「症例一覧」の体重・コメントを引き継ぐ', L.rows.filter((r) => r[col('体重')]).length >= 20 && L.rows.filter((r) => r[col('after comment')]).length >= 20);
  const lo = path.join(work, 'lo'); fs.mkdirSync(lo, { recursive: true });
  let loOk = false;
  try { execFileSync('soffice', ['--headless', '--convert-to', 'csv', '--outdir', lo, xlsx], { stdio: 'pipe', timeout: 120000 }); loOk = fs.statSync(path.join(lo, 'ledger_all.csv')).size > 0; } catch (e) { loOk = false; }
  check('R6-4 LibreOffice で開ける', loOk);
  await page.evaluate(() => { document.getElementById('msg').textContent = ''; });
  if (await page.$('#btnMigRest')) { await page.click('#btnMigRest'); await page.waitForFunction(() => document.getElementById('msg').textContent.length > 0); }
  check('R6-5 症例フォルダのない「症例一覧」の行も台帳に足せる', (await H.msg(page)).includes('行足しました(フォルダなし)'), await H.msg(page));

  // ---- 7. ホーム ----
  await page.click('#btnMigBack');
  await page.waitForFunction(() => document.getElementById('mapTree').textContent.includes('いちばん新しい症例'));
  await shot('07_home_after.png', true);
  check('R7-1 ホームの図に症例の数と台帳の場所', (await page.textContent('#mapTree')).includes(`症例 ${caseN} 件`) && (await page.textContent('#mapTree')).includes('手術記録台帳.xlsx'), (await page.textContent('#mapTree')).replace(/\s+/g, ' ').slice(0, 200));
  check('R7-2 ネットへの通信なし', external.length === 0, external);
  check('R7-3 ページのエラーなし', errs.length === 0, errs);
  await b.close(); server.close();
  process.exit(finish());
})().catch((e) => { console.error(e); process.exit(1); });
