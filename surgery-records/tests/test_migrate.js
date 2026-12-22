// 段階C:前の年度フォルダを移す(移し替え)の検証。ネットを切った状態で行う。
// 使い方: node test_migrate.js <作業用フォルダ>
// 模擬の古い年度フォルダ(make_migration_sample.py)を作り、名前の推測 → 直す → 機器を選ぶ → コピー → 台帳 を通しで行う。
// 壊しにいく:コピー中に元のファイルが消える・台帳を Excel で開いている・選んではいけないフォルダ・途中でやめて開き直す。
const H = require('./tool_harness');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { path, fs } = H;
const { check, finish } = H.makeChecker();
const work = process.argv[2];
if (!work) { console.error('usage: node test_migrate.js <workDir>'); process.exit(2); }
fs.rmSync(work, { recursive: true, force: true }); fs.mkdirSync(work, { recursive: true });

const R = 'Desktop/手術記録';
const FY = `${R}/2026年度`;
const LEDGER = `${R}/手術記録台帳.xlsx`;
const SRC = '20260401-20270331';
const READ_MSG = '元のファイルを読めませんでした';
const py = (script, ...args) => execFileSync('python3', [path.join(__dirname, script), ...args], { encoding: 'utf-8' });
const dump = (file) => JSON.parse(py('dump_xlsx.py', file));
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// 元のフォルダの指紋(名前・大きさ・更新日時・中身)。最後に同じであることを確かめる
function fingerprint(dir) {
  const out = [];
  const walk = (d, pre) => { for (const n of fs.readdirSync(d).sort()) { const p = path.join(d, n); const st = fs.statSync(p); const r = pre ? `${pre}/${n}` : n; if (st.isDirectory()) { out.push(`D ${r}`); walk(p, r); } else out.push(`F ${r} ${st.size} ${Math.round(st.mtimeMs)} ${sha(fs.readFileSync(p))}`); } };
  walk(dir, '');
  return out.join('\n');
}

(async () => {
  py('make_migration_sample.py', work);
  const old = path.join(work, SRC);
  const fp0 = fingerprint(old);
  const diskSha = (rel) => sha(fs.readFileSync(path.join(old, ...rel.split('/'))));

  const { server, url } = await H.startServer(path.join(__dirname, '../tools', H.TOOL_FILE));
  const origin = new URL(url).origin;
  const browser = await H.launch();
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
  const page = await ctx.newPage();
  const errors = []; const external = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => { const u = r.url(); if (!u.startsWith(origin) && !/^(data|blob):/.test(u)) external.push(u); });
  const prep = async () => {
    await H.installOpfs(page);
    await page.evaluate(() => {
      window.__shaTree = async (p) => {
        const out = {};
        const walk = async (d, pre) => { for await (const [n, h] of d.entries()) { const r = pre ? pre + '/' + n : n; if (h.kind === 'directory') await walk(h, r); else { const b = await (await h.getFile()).arrayBuffer(); out[r] = [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map((x) => x.toString(16).padStart(2, '0')).join(''); } } };
        await walk(await window.__dir(p, false), '');
        return out;
      };
    });
  };
  await page.goto(url); await prep();
  await ctx.setOffline(true);   // ここから先はネットなし

  let n = 0;
  const getLedger = async (label) => { const f = path.join(work, `${String(++n).padStart(2, '0')}_${label}.xlsx`); fs.writeFileSync(f, Buffer.from(await page.evaluate((p) => window.__bytes(p), LEDGER))); return f; };
  const ledgerBytes = () => page.evaluate((p) => window.__bytes(p).then((b) => b.join(',')), LEDGER);
  const row = (d, r) => d.rows[String(r)] || {};
  const val = (d, r, h) => { const c = row(d, r)[h]; return c ? c.v : undefined; };
  const libreOpens = (file) => {
    const out = path.join(work, 'lo'); fs.mkdirSync(out, { recursive: true });
    try { execFileSync('soffice', ['--headless', '--convert-to', 'csv', '--outdir', out, file], { stdio: 'pipe', timeout: 120000 }); } catch (_) { return false; }
    const csv = path.join(out, path.basename(file).replace(/\.xlsx$/, '.csv'));
    return fs.existsSync(csv) && fs.statSync(csv).size > 0;
  };
  const M = () => page.evaluate(() => { const m = TEST_HOOKS.migrate.state(); return m && m.list ? m.list.map((x) => ({ old: x.old, iso: x.iso, kubun: x.kubun, farm: x.farm, horse: x.horse, proc: x.proc, ledgerR: x.ledgerR, need: x.need, skip: x.skip, done: x.done, mergeOk: !!x.mergeOk, reasons: x.reasons, newKey: x.newKey })) : null; });
  const byOld = (list, old) => list.find((x) => x.old === old) || {};
  const tr = async (old) => `#migTable tr[data-i="${await page.evaluate((o) => TEST_HOOKS.migrate.state().list.findIndex((x) => x.old === o), old)}"]`;
  const whyOf = async (old) => page.textContent(`${(await tr(old)).replace('data-i', 'data-w')} .why`);
  const statusOf = async (old) => (await page.textContent(`${await tr(old)} td.st`)).trim();
  const counts = () => page.textContent('#migCounts');
  const pick = async () => {   // 「うまく選べないとき」の選び方で古い年度フォルダを選ぶ
    await page.evaluate(() => { document.getElementById('msg').textContent = ''; });
    await page.setInputFiles('#oldInput', old);
    await page.waitForFunction(() => document.getElementById('msg').textContent.length > 0, null, { timeout: 20000 });
  };
  const copy = async () => {
    await page.evaluate(() => { document.getElementById('migResult').textContent = ''; document.getElementById('msg').textContent = ''; });
    await page.click('#btnMigCopy');
    await page.waitForFunction(() => !TEST_HOOKS.state.busy && document.getElementById('migResult').textContent.length > 0 && document.getElementById('msg').textContent.length > 0, null, { timeout: 60000 });
  };
  const setDev = (map) => page.evaluate((map) => {   // ファイル名の形 → 機器
    for (const r of document.querySelectorAll('#migDevs tr[data-sig]')) {
      if (!(r.dataset.sig in map)) continue;
      const s = r.querySelector('select'); s.value = map[r.dataset.sig]; s.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }, map);
  const msgClass = () => page.getAttribute('#msg', 'class');

  // ---- 準備:手術記録フォルダ(X線の形を覚えている)と、お試しで作った症例が1つ ----
  await page.evaluate(async (R) => {
    const r = await window.__dir(R);
    await window.__write(`${R}/_ツールの記録/機器の覚え.json`, JSON.stringify({ '[語]-[数4]-[数4].jpg': 'X線' }));
    await TEST_HOOKS.remember(r, 'Desktop'); await TEST_HOOKS.useRoot(r);
  }, R);
  await page.click('#btnGoNew');
  await page.fill('#nDate', '2026-10-01'); await page.fill('#nFarm', 'テスト牧場'); await page.fill('#nHorse', 'サクラ'); await page.fill('#nProc', '関節鏡');
  await H.clickAndWait(page, '#btnCreate');
  const d0 = dump(await getLedger('before'));
  check('M0 準備:台帳に1行(お試しの症例)', d0.max_row === 2 && val(d0, 2, '名号') === 'サクラ', d0.max_row);

  // ---- 1. ホームから移し替えの画面へ ----
  check('M1-1 ホームに「前の年度フォルダの症例を移す」', (await page.textContent('#btnGoMigrate')).includes('前の年度フォルダ'));
  await page.click('#btnGoMigrate');
  check('M1-2 移し替えの画面が出る(横に広い表示)', await H.visible(page, 'vMigrate') && await page.evaluate(() => document.querySelector('main').classList.contains('wide')));
  check('M1-3 元は変えないこと・ネットにつなぐことの説明', (await page.textContent('#vMigrate')).includes('元のフォルダとファイルは何も変えません') && (await page.textContent('#vMigrate')).includes('ネットにつながった状態'));

  // ---- 2. 選んではいけないフォルダ ----
  const refuse = async (p) => {
    await page.evaluate(() => { document.getElementById('msg').textContent = ''; });
    await page.evaluate(async (p) => TEST_HOOKS.migrate.loadHandle(await window.__dir(p, false)), p);
    return { m: await H.msg(page), c: await msgClass(), body: await H.visible(page, 'migBody') };
  };
  await page.evaluate(async () => {
    await window.__write('Desktop/写真/旅行/a.jpg', 'a'); await window.__write('Desktop/写真/家族/b.jpg', 'b');
    await window.__write('Desktop/ばらばら/x.jpg', 'x');
    await window.__write('Desktop/手術記録のコピー/_ツールの記録/症例.json', '{}'); await window.__write('Desktop/手術記録のコピー/2026年度/20261001_A_B_C/x.jpg', 'x');
  });
  let rf = await refuse(R);
  check('M2-1 手術記録フォルダそのものは選べない', rf.m.includes('手術記録フォルダの中は選べません') && rf.c === 'err' && !rf.body, rf);
  rf = await refuse(FY);
  check('M2-2 手術記録の中の年度フォルダも選べない', rf.m.includes('手術記録フォルダの中は選べません'), rf);
  rf = await refuse('Desktop');
  check('M2-3 手術記録が入っているデスクトップは選べない', rf.m.includes('「デスクトップ」には手術記録フォルダが入っているので選べません'), rf);
  rf = await refuse('Desktop/写真');
  check('M2-4 日付のフォルダがない普通のフォルダは選べない', rf.m.includes('「写真」は年度フォルダではないようです'), rf);
  rf = await refuse('Desktop/ばらばら');
  check('M2-5 症例のフォルダがないフォルダは選べない', rf.m.includes('症例のフォルダがありません'), rf);
  rf = await refuse('Desktop/手術記録のコピー');
  check('M2-6 手術記録フォルダの写しは選べない', rf.m.includes('写し)は選べません'), rf);
  await page.evaluate(async () => { for (const p of ['Desktop/写真', 'Desktop/ばらばら', 'Desktop/手術記録のコピー']) await window.__rm(p); });

  // ---- 3. 古い年度フォルダを読む:名前の推測と古い台帳の結びつけ ----
  await pick();
  let L = await M();
  check('M3-1 読んだ案内(要確認の数)', (await H.msg(page)).includes('18 件の症例フォルダを読みました') && (await H.msg(page)).includes('「要確認」6 件'), await H.msg(page));
  const sum = await page.textContent('#migSummary');
  check('M3-2 まとめ:18 件・43 ファイル', sum.includes('症例フォルダ 18 件(43 ファイル'), sum);
  check('M3-3 まとめ:古い台帳 7 行のうち 6 行を結びつけ', sum.includes('20260401－20270331.xlsx') && sum.includes('7 行のうち 6 行'), sum);
  check('M3-4 直下のファイルは移さない(desktop.ini と ~$ は数えない)', sum.includes('直下のファイル 2 件') && sum.includes('メモ.txt') && !sum.includes('desktop.ini'), sum);
  const exp = {
    '20260403_テスト牧場_サクラ_右前OCD': { iso: '2026-04-03', farm: 'テスト牧場', horse: 'サクラ', proc: '関節鏡(右前OCD)', ledgerR: 2 },
    '20260410 ミドリ 去勢 北野ファーム': { iso: '2026-04-10', farm: '北野ファーム', horse: 'ミドリ', proc: '去勢', ledgerR: 3 },
    '20260415-ハナの2025-関節鏡': { iso: '2026-04-15', farm: '南牧場', horse: 'ハナの2025', proc: '関節鏡', ledgerR: 4 },
    '20260420ソラ26喉頭': { iso: '2026-04-20', farm: '西牧場', horse: 'ソラ', proc: '喉頭形成', ledgerR: 5 },
    '20260502_モモ_腹腔鏡': { iso: '2026-05-02', farm: '', horse: 'モモ', proc: '腹腔鏡', ledgerR: 0 },
    '20260502_ユキ_骨折_C牧場': { iso: '2026-05-02', farm: 'C牧場', horse: 'ユキ', proc: '骨折', ledgerR: 0 },
    '2026.06.03 キララ 開腹': { iso: '2026-06-03', farm: '', horse: 'キララ', proc: '開腹', ledgerR: 0 },
    '20260705_ナナ_胃内視鏡': { iso: '2026-07-05', farm: '', horse: 'ナナ', proc: '胃内視鏡', ledgerR: 0 },
    '20260812_社台_ヒカリ_関節鏡': { iso: '2026-08-12', farm: '社台', horse: 'ヒカリ', proc: '関節鏡', ledgerR: 0 },
    '20260815 田中 コハク 25 喉頭エコー検査': { iso: '2026-08-15', farm: '田中', horse: 'コハクの2025', proc: '喉頭エコー検査', ledgerR: 0 },
    '20261105_ルーシー_腱': { iso: '2026-11-05', farm: '東牧場', horse: 'ルーシー', proc: '屈腱炎手術', ledgerR: 7 },
    '20261120_ｶﾘﾝ_去勢': { iso: '2026-11-20', farm: '南牧場', horse: 'カリン', proc: '去勢', ledgerR: 8 },
  };
  for (const [o, e] of Object.entries(exp)) {
    const x = byOld(L, o); const got = { iso: x.iso, farm: x.farm, horse: x.horse, proc: x.proc, ledgerR: x.ledgerR };
    check(`M3-5 推測:${o}`, JSON.stringify(got) === JSON.stringify(e) && await statusOf(o) === 'OK', { got, st: await statusOf(o) });
  }
  const koha = byOld(L, '20260815 田中 コハク 25 喉頭エコー検査');
  check('M3-5b 生年をそろえたことは知らせるだけ(要確認にしない)・検査の区分', koha.kubun === '検査' && !koha.need && (await page.textContent(`${(await tr(koha.old)).replace('data-i', 'data-w')} .why .note`)).includes('生年の書き方をそろえました'), koha);
  const gp = await page.evaluate(() => { const k = { farm: new Set(), horse: new Set(), proc: new Set() }; const g = TEST_HOOKS.migrate.guessParts;
    return [g('社台_サクラ_関節鏡', k), g('サクラ_社台牧場_関節鏡', k), g('サクラ_関節鏡_社台', k), g('社台_サクラ2024_右前_OCD', k)].map((x) => [x.farm, x.horse, x.proc, x.reasons.length]); });
  check('M3-5c 名前の分け方:決まりの並び/牧場名が2番目/並びが違って分からない/生年つき・手術名が2語', JSON.stringify(gp) === JSON.stringify([['社台', 'サクラ', '関節鏡', 0], ['社台牧場', 'サクラ', '関節鏡', 0], ['', 'サクラ', '関節鏡', 1], ['社台', 'サクラの2024', '右前 OCD', 0]]), gp);
  const gp2 = await page.evaluate(() => { const k = { farm: new Set(), horse: new Set(), proc: new Set() }; const g = TEST_HOOKS.migrate.guessParts;
    return [g('サクラ 2024腫瘍切除', k), g('ハヤテ24X線検査', k), g('ユメ関節鏡', k), g('メラノーマ切除', k)].map((x) => [x.horse, x.proc, x.reasons.length]); });
  check('M3-5d 区切りのない所:生年と手術名を分ける/カタカナと漢字の境目で分ける(要確認)/分けられないものは要確認', JSON.stringify(gp2) === JSON.stringify([['サクラの2024', '腫瘍切除', 0], ['ハヤテの2024', 'X線検査', 0], ['ユメ', '関節鏡', 1], ['', 'メラノーマ切除', 1]]), gp2);
  const kb = await page.evaluate(() => ['上気道内視鏡', '腹腔鏡', '創傷縫合', '喉頭形成', '喉頭エコー検査', '骨折', 'X線検査', '関節鏡', '跛行検査 術後', '術後感染 洗浄', '術前検査'].map(TEST_HOOKS.migrate.kubunOf));
  check('M3-5e 区分の見立て(内視鏡の検査・処置。「術後」「術前」では手術にしない)', JSON.stringify(kb) === JSON.stringify(['検査', '手術', '処置', '手術', '検査', '手術', '検査', '手術', '検査', '処置', '検査']), kb);
  check('M3-5f 牧場名がない行は知らせる(要確認にはしない)', (await whyOf('20260502_モモ_腹腔鏡')).includes('牧場名がありません') && await statusOf('20260502_モモ_腹腔鏡') === 'OK', await whyOf('20260502_モモ_腹腔鏡'));
  const kw = await whyOf('カルテ1234_タロウ');
  check('M3-5g 同じ意味の知らせは1つだけ(見つかりません+入れてください を並べない)', kw.includes('手術・検査名を入れてください') && !kw.includes('手術・検査名が見つかりません'), kw);
  const karte = byOld(L, 'カルテ1234_タロウ');
  check('M3-6 日付のない名前:中のファイルの日付・要確認', karte.iso === '2026-08-09' && karte.need && karte.reasons.some((r) => r.includes('中のファイルの日付')) && await statusOf('カルテ1234_タロウ') === '要確認', karte);
  check('M3-7 症例でないフォルダは要確認', await statusOf('書類テンプレート') === '要確認');
  const shiro = Object.keys(Object.fromEntries(L.map((x) => [x.old, 1]))).find((o) => o.startsWith('20260601_シロ'));
  check('M3-8 名前が長すぎるものは要確認(理由つき)', await statusOf(shiro) === '要確認' && (await whyOf(shiro)).includes('名前が長すぎます'), await whyOf(shiro));
  check('M3-9 同じ名前になる2つは要確認(まとめ方の説明つき)', await statusOf('20260910_ソラ_去勢') === '要確認' && await statusOf('20260910 ソラ 去勢') === '要確認'
    && (await whyOf('20260910_ソラ_去勢')).includes('同じ名前になります'));
  const sak2 = byOld(L, '20261001_サクラ_関節鏡');
  check('M3-10 手術記録にすでにある症例には足す(要確認)', sak2.farm === 'テスト牧場' && sak2.need && sak2.reasons.some((r) => r.includes('すでにある症例「20261001_テスト牧場_サクラ_関節鏡」に足します')), sak2);
  check('M3-11 数:コピーできる 12・要確認 6', (await counts()).includes('コピーできる 12 件・要確認 6 件'), await counts());
  const rest = await page.textContent('#migLedgerRest');
  check('M3-12 症例フォルダのない古い台帳の行(ハヤテ)', rest.includes('(1 行)') && rest.includes('ハヤテ') && rest.includes('2026-07-07'), rest.replace(/\s+/g, ' '));
  check('M3-13 新しい名前の表示', (await page.textContent(`${await tr('20260502_モモ_腹腔鏡')} td.nn`)).includes('2026年度\\20260502_牧場不明_モモ_腹腔鏡'));

  // ---- 4. 機器の表 ----
  const devs = await page.evaluate(() => [...document.querySelectorAll('#migDevs tr[data-sig], #migDevs tr[data-bucket]')].map((r) => ({ ex: r.querySelector('td').textContent, v: r.querySelector('select').value, need: r.className === 'need' })));
  const xray = devs.find((d) => d.ex === 'IM-0001-0002.jpg' || /^IM-/.test(d.ex));
  check('M4-1 覚えた形(X線)は最初から選ばれている', xray && xray.v === 'X線' && !xray.need, devs);
  check('M4-2 形がばらばらの写真・書類は「写真・動画」「書類」が最初から', devs.some((d) => d.ex.includes('そのほかの写真・動画') && d.v === '写真・動画') && devs.some((d) => d.ex.includes('そのほかの書類') && d.v === '書類'), devs);
  const part = devs.find((d) => d.ex.includes('書き出しの付属ファイル'));
  check('M4-3 html・DICOMDIR は自分の行を持たず「付属ファイル」に(書き出しといっしょに入れる説明)', part && part.ex.includes('DICOMDIR') && part.ex.includes('index.html') && part.ex.includes('いっしょに入れます')
    && !devs.some((d) => d.ex === 'index.html' || d.ex === 'DICOMDIR'), devs);
  check('M4-4 まだ決まっていない形は黄色(4 種類)', devs.filter((d) => d.need).length === 4 && (await counts()).includes('機器が決まっていないファイルの形が 4 種類'), devs);
  const txt = await page.textContent('#migDevs tr[data-sig="[語].txt"]');
  check('M4-4b 書類の形は最初から「書類」(ファイル名から選んだと書く)', (await page.inputValue('#migDevs tr[data-sig="[語].txt"] select')) === '書類' && txt.includes('ファイル名から選びました'), txt);
  check('M4-4c 「はじめは〇件だけ」はコピーのボタンといっしょに画面の下についてくる', await page.evaluate(() => document.getElementById('migCopyBar').contains(document.getElementById('migLimit'))));
  await H.clickAndWait(page, '#btnMigCopy');
  check('M4-5 機器が決まるまではコピーしない', (await H.msg(page)).includes('機器が決まっていないファイルの形があります') && await msgClass() === 'err', await H.msg(page));
  let fyTree = await page.evaluate((p) => window.__tree(p), FY);
  check('M4-6 そのとき何も作らない', Object.keys(fyTree).length === 0, fyTree);
  await setDev({ '[数8]-_[語]_[数8]_[語]-_[語]-[語]_[数4].jpg': '関節鏡', '[数6].jpg': 'エコー', '[数8]-_[語]_[数8]_[語]-_[語]-[語]_[数4].mp4': '関節鏡', '[数8].dat': '内視鏡', '[語].txt': '書類' });
  check('M4-7 選ぶと黄色が消える', !(await counts()).includes('機器が決まっていない') && await page.evaluate(() => !document.querySelector('#migDevs tr.need')), await counts());

  // ---- 5. 要確認を直す ----
  const k = await tr('カルテ1234_タロウ');
  await page.fill(`${k} input[data-k="horse"]`, 'タロウ');
  const kubunNow = () => page.$eval(`${k} select.mKubun`, (e) => e.value);
  await page.fill(`${k} input[data-k="proc"]`, '上気道内視鏡'); const kb1 = await kubunNow();
  await page.fill(`${k} input[data-k="proc"]`, '喉頭形成'); const kb2 = await kubunNow();
  await page.selectOption(`${k} select.mKubun`, '処置'); await page.fill(`${k} input[data-k="proc"]`, '喉頭形成術'); const kb3 = await kubunNow();
  await page.selectOption(`${k} select.mKubun`, '手術'); await page.fill(`${k} input[data-k="proc"]`, '喉頭形成');
  check('M5-1a 手術名を入れると区分も合わせる/自分で選んだ区分はそのまま', kb1 === '検査' && kb2 === '手術' && kb3 === '処置', [kb1, kb2, kb3]);
  check('M5-1 名号と手術名を入れると OK に', await statusOf('カルテ1234_タロウ') === 'OK' && (await page.textContent(`${k} td.nn`)).includes('2026年度\\20260809_牧場不明_タロウ_喉頭形成'), await page.textContent(`${k} td.nn`));
  await page.check(`${await tr('書類テンプレート')} .mSkip`);
  check('M5-2 症例でないものは「移さない」', await statusOf('書類テンプレート') === '移さない');
  await page.check(`${await tr('20260910_ソラ_去勢')} .mOk`);
  check('M5-3 片方だけ「これでよい」ではまだ要確認', await statusOf('20260910 ソラ 去勢') === '要確認');
  await page.check(`${await tr('20260910 ソラ 去勢')} .mOk`);
  check('M5-4 両方「これでよい」で1つにまとめる', await statusOf('20260910_ソラ_去勢') === 'OK' && await statusOf('20260910 ソラ 去勢') === 'OK');
  await page.check(`${await tr('20261001_サクラ_関節鏡')} .mOk`);
  await page.fill(`${await tr(shiro)} input[data-k="proc"]`, '関節鏡');
  check('M5-5 長い名前は手術名を短くすると OK', await statusOf(shiro) === 'OK');
  // 古い台帳の欄:外すと「フォルダがない行」に回り、選び直すと値が入り直す
  const lu = await tr('20261105_ルーシー_腱');
  await page.selectOption(`${lu} select.mLedger`, '0');
  const rest2 = await page.textContent('#migLedgerRest');
  await page.fill(`${lu} input[data-k="proc"]`, '腱');
  await page.selectOption(`${lu} select.mLedger`, '7');
  L = await M();
  check('M5-6 古い台帳の行を外す・選び直す', rest2.includes('(2 行)') && rest2.includes('ルーシー') && byOld(L, '20261105_ルーシー_腱').proc === '屈腱炎手術' && byOld(L, '20261105_ルーシー_腱').ledgerR === 7
    && (await page.inputValue(`${lu} input[data-k="proc"]`)) === '屈腱炎手術' && (await page.textContent('#migLedgerRest')).includes('(1 行)'));
  check('M5-7 数:コピーできる 17・要確認 0・移さない 1', (await counts()).startsWith('コピーできる 17 件・要確認 0 件・コピー済み 0 件・移さない 1 件'), await counts());
  await page.check('input[name=migFilter][value=need]');
  check('M5-8 「要確認だけ」で表示を絞れる', (await page.textContent('#migTable')).includes('要確認の行はありません'));
  await page.check('input[name=migFilter][value=all]');

  // ---- 6. まず1件だけ試す ----
  await page.fill('#migLimit', '1');
  check('M6-0a 「はじめは1件だけ」でボタンの件数が変わる', (await page.textContent('#btnMigCopy')).includes('(1 件。残り 16 件は次に)'), await page.textContent('#btnMigCopy'));
  await copy();
  L = await M();
  check('M6-0b 日付のいちばん早い1件だけコピーし、台帳に1行', L.filter((x) => x.done).map((x) => x.old).join() === '20260403_テスト牧場_サクラ_右前OCD' && (await H.msg(page)).includes('台帳(デスクトップ\\手術記録\\手術記録台帳.xlsx)に 1 行足しました'), await H.msg(page));
  await page.fill('#migLimit', '');
  check('M6-0c 空欄に戻すと残り全部', (await page.textContent('#btnMigCopy')).includes('(16 件)'), await page.textContent('#btnMigCopy'));

  // ---- 6. コピー(途中で元のファイルが1つ読めなくなる) ----
  const moved = path.join(old, '20260410 ミドリ 去勢 北野ファーム', '検査1', '000002.jpg');
  fs.renameSync(moved, moved + '.moved');
  await copy();
  L = await M();
  const msg6 = await H.msg(page); const res6 = await page.textContent('#migResult');
  check('M6-1 読めなかった症例だけ残り、ほかはコピー済み', L.filter((x) => x.done).length === 16 && !byOld(L, '20260410 ミドリ 去勢 北野ファーム').done, L.filter((x) => !x.done).map((x) => x.old));
  check('M6-2 読めなかった理由が分かる(OneDrive・ネット)', res6.includes('うまくいかなかった症例 1 件') && res6.includes('000002.jpg') && res6.includes(READ_MSG) && res6.includes('OneDrive'), res6);
  check('M6-3 結果:残りの 15 件をコピーして突き合わせ', res6.includes('コピーして突き合わせました:15 件') && msg6.includes('うまくいかなかったものがあります') && await msgClass() === 'err', msg6);
  check('M6-4 台帳に 13 行(すでにあった1件は足さない)', msg6.includes('13 行足しました(1 件はすでに台帳にありました)'), msg6);
  fyTree = await page.evaluate((p) => window.__shaTree(p), FY);
  const S1 = '20260403_テスト牧場_サクラ_関節鏡(右前OCD)';
  const S0 = '20260403_テスト牧場_サクラ_右前OCD';
  const pairs = [
    [`${S0}/EXPORT/20260403/A/IM-0001-0001.jpg`, `${S1}/X線/20260403/A/IM-0001-0001.jpg`],
    [`${S0}/EXPORT/20260403/B/IM-0001-0001.jpg`, `${S1}/X線/20260403/B/IM-0001-0001.jpg`],
    [`${S0}/EXPORT/DICOMDIR`, `${S1}/X線/DICOMDIR`],
    [`${S0}/EXPORT/README.TXT`, `${S1}/X線/README.TXT`],
    [`${S0}/DCIM/100ARTHR/20260403-_ABC_20260403_ARTHRO-_L-R_0001.MP4`, `${S1}/関節鏡/20260403-_ABC_20260403_ARTHRO-_L-R_0001.MP4`],
    [`${S0}/DCIM/100ARTHR/20260403-_ABC_20260403_ARTHRO-_L-R_0002.JPG`, `${S1}/関節鏡/20260403-_ABC_20260403_ARTHRO-_L-R_0002.JPG`],
  ];
  check('M6-5 X線の書き出しは目次(DICOMDIR)・文字ファイル・A・B の並びのまま、関節鏡は1つのフォルダに(中身も同じ)', pairs.every(([a, b]) => fyTree[b] === diskSha(a)) && Object.keys(fyTree).filter((p) => p.startsWith(S1 + '/')).length === 9, Object.keys(fyTree).filter((p) => p.startsWith(S1)));
  const momo = Object.keys(fyTree).filter((p) => p.startsWith('20260502_牧場不明_モモ_腹腔鏡/')).sort();
  check('M6-6 内視鏡の html と DATA は並びを崩さず「内視鏡」に', JSON.stringify(momo) === JSON.stringify(['20260502_牧場不明_モモ_腹腔鏡/内視鏡/DATA/00000001.DAT', '20260502_牧場不明_モモ_腹腔鏡/内視鏡/DATA/00000002.DAT', '20260502_牧場不明_モモ_腹腔鏡/内視鏡/DATA/00000003.DAT', '20260502_牧場不明_モモ_腹腔鏡/内視鏡/index.html']), momo);
  const yuki = Object.keys(fyTree).filter((p) => p.startsWith('20260502_C牧場_ユキ_骨折/')).sort();
  check('M6-7 X線・スマホ写真・書類が混ざった症例は機器ごとに', JSON.stringify(yuki) === JSON.stringify(['20260502_C牧場_ユキ_骨折/X線/IM-0002-0001.jpg', '20260502_C牧場_ユキ_骨折/X線/IM-0002-0002.jpg', '20260502_C牧場_ユキ_骨折/写真・動画/IMG_1234.JPG', '20260502_C牧場_ユキ_骨折/書類/経過.txt', '20260502_C牧場_ユキ_骨折/書類/麻酔記録.pdf'])
    && fyTree['20260502_C牧場_ユキ_骨折/書類/麻酔記録.pdf'] === diskSha('20260502_ユキ_骨折_C牧場/麻酔記録.pdf'), yuki);
  const nana = Object.keys(fyTree).filter((p) => p.startsWith('20260705_牧場不明_ナナ_胃内視鏡/')).sort();
  check('M6-7b 症例フォルダの直下の html も、内視鏡の DATA といっしょに', JSON.stringify(nana) === JSON.stringify(['DATA/00000001.DAT', 'DATA/00000002.DAT', 'DATA/00000003.DAT', 'index.html'].map((f) => `20260705_牧場不明_ナナ_胃内視鏡/内視鏡/${f}`)), nana);
  const sora = Object.keys(fyTree).filter((p) => p.startsWith('20260910_牧場不明_ソラ_去勢/')).sort();
  check('M6-8 同じ症例の2つのフォルダは1つにまとまる', JSON.stringify(sora) === JSON.stringify(['20260910_牧場不明_ソラ_去勢/X線/IM-0004-0001.jpg', '20260910_牧場不明_ソラ_去勢/X線/IM-0004-0002.jpg']), sora);
  check('M6-9 すでにあった症例(お試し)に足す', fyTree['20261001_テスト牧場_サクラ_関節鏡/X線/IM-0005-0001.jpg'] === diskSha('20261001_サクラ_関節鏡/IM-0005-0001.jpg'), Object.keys(fyTree).filter((p) => p.startsWith('20261001')));
  check('M6-10 半角カナは全角に・ほかの症例もそろう', ['20261120_南牧場_カリン_去勢/X線/IM-0006-0001.jpg', '2026年度'.length && '20260603_牧場不明_キララ_開腹/写真・動画/写真1.jpg', '20260809_牧場不明_タロウ_喉頭形成/写真・動画/IMG_0001.JPG',
    '20260415_南牧場_ハナの2025_関節鏡/関節鏡/20260415-_ABC_20260415_ARTHRO-_L-R_0001.MP4', '20260420_西牧場_ソラ_喉頭形成/X線/IM-0003-0001.jpg', '20261105_東牧場_ルーシー_屈腱炎手術/関節鏡/20261105-_ABC_20261105_ARTHRO-_L-R_0001.MP4', '20260601_牧場不明_シロ_関節鏡/X線/IM-0007-0001.jpg'].every((p) => fyTree[p]), Object.keys(fyTree));
  check('M6-11 移さないものは作らない', !Object.keys(fyTree).some((p) => p.includes('書類テンプレート') || p.includes('同意書')));
  const mido = Object.keys(fyTree).filter((p) => p.startsWith('20260410_北野ファーム_ミドリ_去勢/')).sort();
  check('M6-12 読めなかったファイルの書きかけは残さない(読めた3つと所見だけ。所見はエコーのほうに)', JSON.stringify(mido) === JSON.stringify(['000001.jpg', '000003.jpg', '000004.jpg', '所見.txt'].map((f) => `20260410_北野ファーム_ミドリ_去勢/エコー/${f}`)), mido);
  check('M6-13 コピー済みの行は入力できない', await page.evaluate((s) => document.querySelector(`${s} input[data-k="horse"]`).disabled, await tr(S0)) && await statusOf(S0) === 'コピー済み');
  check('M6-14 数:コピーできる 1・コピー済み 16', (await counts()).startsWith('コピーできる 1 件・要確認 0 件・コピー済み 16 件・移さない 1 件'), await counts());

  // 台帳
  const f6 = await getLedger('after_copy'); const d6 = dump(f6);
  check('M6-15 台帳:前からあった行はそのまま', JSON.stringify(row(d6, 2)) === JSON.stringify(row(d0, 2)) && d6.max_row === 16, d6.max_row);
  const horses6 = []; for (let r = 3; r <= 16; r++) horses6.push(val(d6, r, '名号'));
  check('M6-16 台帳:足した行は日付の順', JSON.stringify(horses6) === JSON.stringify(['サクラ', 'ハナの2025', 'ソラ', 'モモ', 'ユキ', 'シロ', 'キララ', 'ナナ', 'タロウ', 'ヒカリ', 'コハクの2025', 'ソラ', 'ルーシー', 'カリン']), horses6);
  check('M6-17 台帳:古い台帳の詳しい内容を引き継ぐ(サクラ)', JSON.stringify(val(d6, 3, '年月日')) === '{"date":"2026-04-03"}' && val(d6, 3, '担当獣医') === '山田' && val(d6, 3, '年齢') === 2 && val(d6, 3, '年齢(単位)') === '歳'
    && val(d6, 3, '体重') === 450 && val(d6, 3, '性別') === '牝' && val(d6, 3, '病名') === '右前 OCD' && val(d6, 3, '麻酔医') === '佐藤' && val(d6, 3, 'before comment') === '跛行2/5'
    && val(d6, 3, 'after comment') === '経過良好' && val(d6, 3, '反省点') === '止血に時間' && val(d6, 3, '手術・検査名') === '関節鏡(右前OCD)', row(d6, 3));
  check('M6-18 台帳:年齢 0 も引き継ぐ・after comment(ソラ)', val(d6, 5, '年齢') === 0 && val(d6, 5, 'after comment') === '抜糸10日後' && val(d6, 5, '牧場名') === '西牧場', row(d6, 5));
  check('M6-19 台帳:牧場不明は牧場名を空に・フォルダ列', val(d6, 6, '牧場名') === undefined && val(d6, 6, 'フォルダ') === '2026年度\\20260502_牧場不明_モモ_腹腔鏡' && row(d6, 6)['フォルダ'].link === '2026年度/20260502_牧場不明_モモ_腹腔鏡', row(d6, 6));
  const keys6 = []; for (let r = 2; r <= 16; r++) keys6.push(val(d6, r, 'フォルダ'));
  check('M6-19b 台帳:検査は区分「検査」・牧場名が「〇〇牧場」でなくても', val(d6, 13, '区分') === '検査' && val(d6, 13, '牧場名') === '田中' && val(d6, 12, '牧場名') === '社台' && val(d6, 12, '区分') === '手術', [row(d6, 12), row(d6, 13)]);
  check('M6-20 台帳:同じ症例の行は1つだけ', new Set(keys6).size === keys6.length, keys6);
  check('M6-21 台帳を LibreOffice で開ける', libreOpens(f6));

  // 記録
  const rec = await page.evaluate(async (R) => ({ mig: JSON.parse(await window.__read(`${R}/_ツールの記録/移し替え.json`)), cases: JSON.parse(await window.__read(`${R}/_ツールの記録/症例.json`)), dev: JSON.parse(await window.__read(`${R}/_ツールの記録/機器の覚え.json`)) }), R);
  const c1 = rec.cases[`2026年度/${S1}`] || {};
  check('M6-22 記録:どこから移したか・古い台帳の内容', c1.from === `${SRC}\\${S0}` && c1.detail && c1.detail.after === '経過良好' && c1.created.startsWith('2026-04-0') && !!c1.migrated, c1);
  check('M6-23 記録:途中の状態は年度フォルダごとに', rec.mig.version === 2 && rec.mig.sources[SRC] && rec.mig.sources[SRC].rows['カルテ1234_タロウ'].horse === 'タロウ', Object.keys(rec.mig.sources || {}));
  check('M6-24 記録:コピーできた症例の機器を覚える(読めなかったミドリのエコーはまだ)', ['関節鏡', '内視鏡', 'X線'].every((d) => Object.values(rec.dev).includes(d)) && !Object.values(rec.dev).includes('エコー'), rec.dev);
  check('M6-24b 記録:覚えるのは選んだ機器(書き出しに合わせて X線 に入れた README も「書類」のまま)', rec.dev['[語].txt'] === '書類' && !Object.keys(rec.dev).some((k) => /^\[語\]$|html$/.test(k)), rec.dev);
  const rootList = await page.evaluate(async (R) => { const out = []; for await (const [n] of (await window.__dir(R, false)).entries()) out.push(n); return out.sort(); }, R);
  check('M6-25 手術記録フォルダの直下は増えない', JSON.stringify(rootList) === JSON.stringify(['2026年度', '_ツールの記録', '手術記録台帳.xlsx'].sort()), rootList);

  // ---- 7. 開き直して続きから(台帳は Excel で開いている) ----
  fs.renameSync(moved + '.moved', moved);
  await ctx.setOffline(false); await page.reload(); await prep(); await ctx.setOffline(true);
  await page.waitForFunction(() => !document.getElementById('vHome').hidden);
  await page.click('#btnGoMigrate');
  check('M7-1 開き直すと、選び直すまで表は出ない', !(await H.visible(page, 'migBody')));
  await pick();
  L = await M();
  check('M7-2 同じフォルダを選ぶと続きから(直した名前・移さない・コピー済み)', byOld(L, 'カルテ1234_タロウ').horse === 'タロウ' && byOld(L, '書類テンプレート').skip && L.filter((x) => x.done).length === 16
    && (await counts()).startsWith('コピーできる 1 件・要確認 0 件・コピー済み 16 件・移さない 1 件'), await counts());
  check('M7-3 続きからの案内', (await H.msg(page)).includes('18 件の症例フォルダを読みました'), await H.msg(page));
  check('M7-4 選んだ機器も覚えている', await page.evaluate(() => !document.querySelector('#migDevs tr.need')));
  await page.evaluate(async (R) => { await window.__write(`${R}/~$手術記録台帳.xlsx`, 'lock'); await window.__lock(`${R}/手術記録台帳.xlsx`); }, R);   // Excel で台帳を開いている
  const before7 = await ledgerBytes();
  await copy();
  L = await M();
  const msg7 = await H.msg(page); const res7 = await page.textContent('#migResult');
  check('M7-5 残りの1件をコピー(前に入った4つは「すでにあった」で二重にしない)', byOld(L, '20260410 ミドリ 去勢 北野ファーム').done && res7.includes('コピーして突き合わせました:1 件') && res7.includes('エコー 5/すでにあった 4'), res7);
  check('M7-6 台帳が Excel で開いているときは書かず、あとで「台帳をそろえる」と案内', msg7.includes('Excel で台帳を開いているときに起きます') && msg7.includes('台帳をそろえる') && await msgClass() === 'err' && (await ledgerBytes()) === before7, msg7);
  fyTree = await page.evaluate((p) => window.__shaTree(p), FY);
  check('M7-7 ミドリは4つそろい、中身も同じ', [1, 2, 3, 4].every((i) => fyTree[`20260410_北野ファーム_ミドリ_去勢/エコー/00000${i}.jpg`] === diskSha(`20260410 ミドリ 去勢 北野ファーム/検査1/00000${i}.jpg`)));
  const dev7 = await page.evaluate(async (R) => JSON.parse(await window.__read(`${R}/_ツールの記録/機器の覚え.json`)), R);
  check('M7-8 ミドリのエコーも覚える(次の USB 取り込みでも使う)', dev7['[数6].jpg'] === 'エコー', dev7);
  await page.evaluate(() => window.__unlock());
  await page.click('#btnMigBack');
  await page.click('#btnGoLedger');
  const pend = await page.evaluate(() => TEST_HOOKS.state.pending.map((x) => x.c.horse));
  check('M7-9 「台帳をそろえる」にミドリだけ出る', JSON.stringify(pend) === '["ミドリ"]', pend);
  await H.clickAndWait(page, '#btnLedgerWrite');
  const d7 = dump(await getLedger('after_ledger'));
  check('M7-10 ミドリの行:文字の体重(約480kg)・年齢・担当獣医も引き継ぐ', d7.max_row === 17 && val(d7, 17, '名号') === 'ミドリ' && val(d7, 17, '体重') === '約480kg' && val(d7, 17, '年齢') === 1 && val(d7, 17, '担当獣医') === '山田' && val(d7, 17, '牧場名') === '北野ファーム', row(d7, 17));

  // ---- 8. フォルダのない古い台帳の行 ----
  await page.click('#btnLedgerBack');
  await page.click('#btnGoMigrate');
  check('M8-1 画面に戻ると表が出たまま', await H.visible(page, 'migBody') && (await page.textContent('#migLedgerRest')).includes('ハヤテ'));
  await H.clickAndWait(page, '#btnMigRest');
  const d8 = dump(await getLedger('after_rest'));
  check('M8-2 フォルダなしで台帳に足す(フォルダ列は空)', d8.max_row === 18 && val(d8, 18, '名号') === 'ハヤテ' && JSON.stringify(val(d8, 18, '年月日')) === '{"date":"2026-07-07"}' && val(d8, 18, 'フォルダ') === undefined
    && val(d8, 18, '牧場名') === '東牧場' && val(d8, 18, '性別') === 'セン' && val(d8, 18, '年齢') === 5 && val(d8, 18, '病名') === '疝痛' && val(d8, 18, '区分') === '手術', row(d8, 18));
  check('M8-3 足したら一覧から消える', !(await page.textContent('#migLedgerRest')).includes('ハヤテ') && (await H.msg(page)).includes('1 行足しました(フォルダなし)'), await H.msg(page));
  await pick();
  check('M8-4 もう一度選んでも、全部済み(ボタンは押せない・ハヤテは出ない)', (await counts()).startsWith('コピーできる 0 件') && await page.isDisabled('#btnMigCopy') && !(await page.textContent('#migLedgerRest')).includes('ハヤテ'), await counts());
  const d8b = dump(await getLedger('final'));
  const keys8 = []; for (let r = 2; r <= d8b.max_row; r++) keys8.push(`${JSON.stringify(val(d8b, r, '年月日'))}|${val(d8b, r, '名号')}|${val(d8b, r, '手術・検査名')}`);
  check('M8-5 台帳:どの症例も1行だけ・前からある行はそのまま', d8b.max_row === 18 && new Set(keys8).size === keys8.length && JSON.stringify(row(d8b, 2)) === JSON.stringify(row(d0, 2)), keys8);

  // ---- 9. フォルダを選ぶ画面からの経路(空のフォルダ・別の年度) ----
  await page.evaluate(async () => {
    await window.__dir('Old/20250401-20260331/20250405_空_検査');
    await window.__write('Old/20250401-20260331/20250406_ハル_去勢/IM-0009-0001.jpg', 'x'.repeat(321));
    await window.__write('Old/20250401-20260331/20250406_ハル_去勢/unnamed_2/IM-0009-0002.jpg', 'y'.repeat(123));   // X線の書き出しは1枚ごとにフォルダが分かれることがある
  });
  await page.evaluate(() => { document.getElementById('msg').textContent = ''; });
  await page.evaluate(async () => TEST_HOOKS.migrate.loadHandle(await window.__dir('Old/20250401-20260331', false)));
  await page.waitForFunction(() => document.getElementById('msg').textContent.length > 0);
  L = await M();
  check('M9-1 空の症例フォルダも表に出る(要確認)', L.length === 2 && byOld(L, '20250405_空_検査').reasons.some((r) => r.includes('中にファイルがありません')) && await statusOf('20250405_空_検査') === '要確認', L);
  check('M9-2 別の年度フォルダは別に覚える(前の続きは出ない)', !(await page.textContent('#migLedgerRest')).includes('ハヤテ') && (await counts()).includes('コピー済み 0 件'), await counts());
  await page.check(`${await tr('20250405_空_検査')} .mSkip`);
  await copy();
  const tree9 = await page.evaluate((p) => window.__tree(p), `${R}/2025年度`);
  check('M9-3 2025年度に入る(覚えた X線。unnamed_2 のフォルダは作らず、X線 に平らに入る)', tree9['20250406_牧場不明_ハル_去勢/X線/IM-0009-0001.jpg'] === 321 && tree9['20250406_牧場不明_ハル_去勢/X線/IM-0009-0002.jpg'] === 123 && Object.keys(tree9).length === 2, tree9);
  const d9 = dump(await getLedger('fy2025'));
  check('M9-4 台帳に1行足す', d9.max_row === 19 && val(d9, 19, '名号') === 'ハル', d9.max_row);

  // ---- 10. 全体 ----
  check('M10-1 元のフォルダは何も変わっていない(名前・大きさ・日時・中身)', fingerprint(old) === fp0);
  check('M10-2 ネットへの通信なし', external.length === 0, external);
  check('M10-3 ページのエラーなし', errors.length === 0, errors);
  await page.screenshot({ path: path.join(work, 'migrate_done.png'), fullPage: true });

  await browser.close(); server.close();
  process.exit(finish());
})().catch((e) => { console.error(e); process.exit(1); });
