// 手術記録ツールを「壊しにいく」検証(実際の使い方で起こりそうな困った場面)。
// 使い方: node test_tool_edge.js [htmlのパス(省略時は tools/手術記録ツール.html)]
const H = require('./tool_harness');
const { check, finish } = H.makeChecker();
const htmlPath = H.path.resolve(process.argv[2] || H.path.join(__dirname, '../tools', H.TOOL_FILE));
const R = 'OneDrive/手術記録';
const HANA = '2026年度/20261208_A牧場_ハナ_関節鏡';
const YUKI = '2026年度/20261208_B牧場_ユキ_関節鏡';
const SORA = '2026年度/20261205_C牧場_ソラ_骨折';

(async () => {
  const { server, url } = await H.startServer(htmlPath);
  const browser = await H.launch();
  const page = await (await browser.newContext()).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await H.installOpfs(page);
  const groups = () => page.evaluate(() => TEST_HOOKS.state.groups.map((g) => ({
    date: g.date, n: g.files.length, caseKey: g.caseKey, device: g.device,
    units: (g.units || []).map((u) => ({ label: u.label, n: u.files.length, caseKey: u.caseKey })),
  })));
  const load = (p) => page.evaluate(async (p) => TEST_HOOKS.loadSource(await window.__dir(p, false)), p);

  // 症例を用意:同じ日に2頭(ハナ・ユキ)、別の日に1頭(ソラ)、古い症例 70 件(4月〜6月)
  await page.evaluate(async ({ R, HANA, YUKI, SORA }) => {
    for (const k of [HANA, YUKI, SORA]) await window.__dir(`${R}/${k}`);
    for (let i = 0; i < 70; i++) {
      const d = new Date(2026, 3, 1 + i); const s = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
      await window.__dir(`${R}/2026年度/${s}_D牧場_古い馬${i}_検査`);
    }
    const r = await window.__dir(R); await TEST_HOOKS.remember(r); await TEST_HOOKS.useRoot(r);
  }, { R, HANA, YUKI, SORA });
  await page.click('#btnGoImport');

  // ---- 1. 同じ日に2頭:フォルダごとに別の症例へ振り分けられるか ----
  // X線の書き出しは馬ごとのフォルダ。ファイル名も大きさも同じ(中身は違う)
  await page.evaluate(async () => {
    await window.__write('XR/20261208/PAT_HANA/IM-0001-0001.jpg', [1, 1, 1, 1]);
    await window.__write('XR/20261208/PAT_YUKI/IM-0001-0001.jpg', [2, 2, 2, 2]);
  });
  await load('XR');
  let g = await groups();
  check('1-1 同じ日の2頭分が、フォルダごとに分けて表示される', g.length === 1 && g[0].units.length === 2 && g[0].units.map((u) => u.label).join() === 'PAT_HANA,PAT_YUKI', g);
  check('1-2 同じ日に症例が2つあるときは、症例を勝手に選ばない', g.length === 1 && g[0].caseKey === '', g);
  check('1-3 分け方の欄が最初から開いている', await page.evaluate(() => !!document.querySelector('details.units[open]')));
  if (g[0] && g[0].units.length === 2) {
    await page.selectOption('.uCase[data-i="0"][data-u="0"]', HANA);
    await page.selectOption('.uCase[data-i="0"][data-u="1"]', YUKI);
    await page.check('.gDev[data-i="0"][value="X線"]');
    await H.copyAndWait(page);
    const a = await page.evaluate(async ({ R, HANA, YUKI }) => ({
      hana: await window.__bytes(`${R}/${HANA}/X線/IM-0001-0001.jpg`).catch(() => null),
      yuki: await window.__bytes(`${R}/${YUKI}/X線/IM-0001-0001.jpg`).catch(() => null),
    }), { R, HANA, YUKI });
    check('1-4 ハナの分はハナへ、ユキの分はユキへコピーされる', JSON.stringify(a) === JSON.stringify({ hana: [1, 1, 1, 1], yuki: [2, 2, 2, 2] }), a);
  } else check('1-4 ハナの分はハナへ、ユキの分はユキへコピーされる', false, '振り分けられない');

  // ---- 2. 名前も大きさも同じで中身が違うファイルを、黙って捨てないか ----
  // 2-a 1回の取り込みの中で(同じ検査のシリーズ S1・S2 に同じ名前・同じ大きさ)
  await page.evaluate(async () => {
    await window.__write('XR2/20261205/S1/IM-0001-0001.jpg', [1, 1, 1]);
    await window.__write('XR2/20261205/S2/IM-0001-0001.jpg', [2, 2, 2]);
  });
  await load('XR2');
  await page.selectOption('.gCase[data-i="0"]', SORA);
  await page.check('.gDev[data-i="0"][value="X線"]');
  await H.copyAndWait(page);
  let t = await page.evaluate(async ({ R, SORA }) => window.__tree(`${R}/${SORA}/X線`), { R, SORA });
  check('2-1 同じ名前・同じ大きさでも中身が違えば2つとも残る(1回の取り込みの中)', Object.keys(t).length === 2, t);
  // 2-b 後日、別の USB から同じ名前・同じ大きさ・違う中身
  await page.evaluate(async () => { await window.__write('XR3/20261205/IM-0001-0002.jpg', [5, 5]); });
  await load('XR3'); await page.selectOption('.gCase[data-i="0"]', SORA); await page.check('.gDev[data-i="0"][value="X線"]'); await H.copyAndWait(page);
  await page.evaluate(async () => { await window.__write('XR4/20261205/IM-0001-0002.jpg', [6, 6]); });
  await load('XR4'); await page.selectOption('.gCase[data-i="0"]', SORA); await page.check('.gDev[data-i="0"][value="X線"]'); await H.copyAndWait(page);
  t = await page.evaluate(async ({ R, SORA }) => window.__tree(`${R}/${SORA}/X線`), { R, SORA });
  check('2-2 後日の取り込みで同じ名前・同じ大きさ・違う中身 → 名前を変えて残す', Object.keys(t).filter((k) => k.startsWith('IM-0001-0002')).length === 2, t);
  // 2-c 中身まで同じなら二重にしない
  await page.evaluate(async () => { await window.__write('XR5/20261205/IM-0001-0002.jpg', [5, 5]); });
  await load('XR5'); await page.selectOption('.gCase[data-i="0"]', SORA); await page.check('.gDev[data-i="0"][value="X線"]'); await H.copyAndWait(page);
  t = await page.evaluate(async ({ R, SORA }) => window.__tree(`${R}/${SORA}/X線`), { R, SORA });
  check('2-3 中身まで同じなら「すでにあった」として二重にしない', Object.keys(t).filter((k) => k.startsWith('IM-0001-0002')).length === 2 && (await page.textContent('#importResult')).includes('すでにあった 1 件'), t);

  // ---- 3. 外側のフォルダ名の日付に引きずられないか ----
  await page.evaluate(async () => { await window.__write('XR6/バックアップ20261101/20261205/IM-0009-0001.jpg', [9]); });
  await load('XR6');
  g = await groups();
  check('3-1 日付はファイルにいちばん近いフォルダ名から取る', g.length === 1 && g[0].date === '2026-12-05', g);

  // ---- 4. 取り込み元に手術記録フォルダ(やその中・外側)を選んでしまったとき ----
  for (const [p, label] of [[R, '手術記録フォルダそのもの'], [`${R}/2026年度`, '手術記録フォルダの中'], ['OneDrive', '手術記録フォルダを含むフォルダ']]) {
    await load(p);
    g = await groups();
    check(`4 取り込み元に「${label}」を選んだら止める`, g.length === 0 && (await H.msg(page)).includes('選べません'), { g: g.length, msg: await H.msg(page) });
  }

  // ---- 5. いらないファイル(私物の書類など)が毎回出続けないか ----
  await page.evaluate(async () => { await window.__write('PU/20261130_私物/メモ.docx', [1, 2, 3]); });
  await load('PU');
  const hasSkip = await page.$('.gSkip[data-i="0"]');
  check('5-1 「取り込まない」ボタンがある', !!hasSkip);
  if (hasSkip) {
    await page.click('.gSkip[data-i="0"]');
    await load('PU');
    check('5-2 「取り込まない」にしたものは次から出ない', (await groups()).length === 0 && (await H.msg(page)).includes('取り込まない'), await H.msg(page));
    await H.clickAndWait(page, '#btnUnskip');
    check('5-3 「取り込まない」を取り消せる', (await groups()).length === 1);
  }

  // ---- 6. 機器の時計が狂っていた(2000年)・症例が多いとき、最近の症例を選べるか ----
  await page.evaluate(async () => { await window.__write('AR/20000101/IMG0001.JPG', [1]); });
  await load('AR');
  const opts = await page.$$eval('.gCase[data-i="0"] option', (os) => os.map((o) => o.value));
  check('6-1 日付がずれていても、最近の症例が選択肢に入る', opts.includes(HANA), opts.length);

  // ---- 7. USB の途中のファイルが読めなくなった(抜けた・壊れた) ----
  await page.evaluate(async () => {
    for (const n of ['0001', '0002', '0003']) await window.__write(`EN/20261205/IMG${n}.JPG`, [7, 7, 7]);
  });
  await load('EN');
  await page.evaluate(async () => window.__rm('EN/20261205/IMG0002.JPG'));   // 読み込んだ後に消える
  await page.selectOption('.gCase[data-i="0"]', SORA); await page.check('.gDev[data-i="0"][value="内視鏡"]'); await H.copyAndWait(page);
  t = await page.evaluate(async ({ R, SORA }) => window.__tree(`${R}/${SORA}/内視鏡`), { R, SORA });
  const r7 = await page.textContent('#importResult');
  check('7-1 読めなかった1件だけ失敗として知らせ、ほかはコピーする', Object.keys(t).sort().join() === 'IMG0001.JPG,IMG0003.JPG' && r7.includes('うまくいかなかったもの 1 件'), { t, r7 });
  check('7-3 失敗の理由は「USB から読めませんでした」(network error のような分かりにくい言葉にしない)', r7.includes('USB から読めませんでした') && !/network/i.test(r7), r7);
  check('7-2 途中までの壊れたファイルを残さない', !Object.keys(t).some((k) => k.includes('0002')), t);

  // ---- 8. 記録ファイルが壊れていても開けるか ----
  await page.evaluate(async (R) => { await window.__write(`${R}/_ツールの記録/機器の覚え.json`, '{"壊れ'); }, R);
  await page.evaluate(async (R) => TEST_HOOKS.useRoot(await window.__dir(R, false)), R);
  check('8-1 記録ファイルが壊れていてもホーム画面が開く', await H.visible(page, 'vHome'), await H.msg(page));
  check('8-2 壊れていたことを知らせる', (await H.msg(page)).includes('壊れていた'), await H.msg(page));
  const recFiles = Object.keys(await page.evaluate(async (R) => window.__tree(`${R}/_ツールの記録`), R));
  check('8-3 壊れていたファイルは控えを残す', recFiles.some((n) => n.startsWith('機器の覚え.json.壊れていた')), recFiles);

  // ---- 9. 「うまく選べないとき」のボタンで手術記録フォルダを選んだとき ----
  const work = H.fs.mkdtempSync(require('os').tmpdir() + '/edge-');
  const fake = H.path.join(work, '手術記録');
  H.fs.mkdirSync(H.path.join(fake, '_ツールの記録'), { recursive: true });
  H.fs.mkdirSync(H.path.join(fake, '2026年度', '20261208_A牧場_ハナ_関節鏡', 'X線'), { recursive: true });
  H.fs.writeFileSync(H.path.join(fake, '_ツールの記録', '取り込み済み.json'), '{}');
  H.fs.writeFileSync(H.path.join(fake, '2026年度', '20261208_A牧場_ハナ_関節鏡', 'X線', 'a.jpg'), 'x');
  await page.click('#btnGoImport');
  await page.evaluate(() => { document.getElementById('msg').textContent = ''; });
  await page.setInputFiles('#sourceInput', fake);
  await page.waitForFunction(() => document.getElementById('msg').textContent.length > 0);
  check('9-1 別の選び方でも手術記録フォルダは止める', (await groups()).length === 0 && (await H.msg(page)).includes('選べません'), await H.msg(page));
  // 止めすぎない:私物の USB にたまたま「2026年度」という名前のフォルダがあっても取り込める
  await page.evaluate(async () => { await window.__write('MYUSB/2026年度/20261207_領収書.pdf', [1]); });
  await load('MYUSB');
  check('9-2 「2026年度」という名前のフォルダがあるだけの USB は止めない', (await groups()).length === 1, await H.msg(page));
  const own = H.path.join(work, 'MYUSB2', '2026年度'); H.fs.mkdirSync(own, { recursive: true }); H.fs.writeFileSync(H.path.join(own, '20261207_メモ.txt'), 'x');
  await page.evaluate(() => { document.getElementById('msg').textContent = ''; });
  await page.setInputFiles('#sourceInput', H.path.join(work, 'MYUSB2'));
  await page.waitForFunction(() => document.getElementById('msg').textContent.length > 0);
  check('9-3 別の選び方でも、名前だけ似ているフォルダは止めない', (await groups()).length === 1, await H.msg(page));

  // ---- 10. 本物のディスクの名前の決まり(Edge は「~」で始まる名前・.exe などを扱わない) ----
  // X線の書き出しには見るためのプログラム(.exe)が、書類のそばには Office の一時ファイル(~$…)があることが多い
  await page.evaluate(async () => {
    await window.__write('USB10/20261208/IM-0001-0001.jpg', [7, 7, 7]);
    await window.__write('USB10/viewer.exe', [1]); await window.__write('USB10/~$所見.docx', [1]);
  });
  await page.evaluate(() => { document.getElementById('msg').textContent = ''; });
  await load('USB10');
  g = await groups();
  check('10-1 プログラムや「~$」の一時ファイルがあっても取り込みは止まらない(画像だけが出る)', g.length === 1 && g[0].n === 1 && !(await H.msg(page)).includes('Name is not allowed'), { g, msg: await H.msg(page) });
  await page.evaluate(async (R) => TEST_HOOKS.useRoot(await window.__dir(R, false)), R);
  await page.click('#btnGoNew');
  await page.fill('#nDate', '2026-12-09'); await page.fill('#nFarm', 'A牧場'); await page.fill('#nHorse', 'ハナ​'); await page.fill('#nProc', '関節鏡~');
  await H.clickAndWait(page, '#btnCreate');
  const t10 = await page.evaluate((R) => window.__tree(`${R}/2026年度`), R);
  const made10 = Object.keys(await page.evaluate(async (R) => { const o = {}; for await (const [n] of (await window.__dir(`${R}/2026年度`, false)).entries()) o[n] = 1; return o; }, R));
  check('10-2 名前に見えない文字・端の「~」があっても、使える名前で症例フォルダを作る', made10.includes('20261209_A牧場_ハナ_関節鏡') && (await H.msg(page)).includes('症例フォルダを作りました'), { made: made10.filter((n) => n.startsWith('20261209')), msg: await H.msg(page), n: Object.keys(t10).length });

  // ---- 11. 先生の PC の形(2026-12-11):最初の版で「2026年度」を手術記録フォルダに選んでいた。台帳はまだない ----
  // ツールは覚えたフォルダを開き直すので、v0.3 で足した「年度フォルダは選べない」の確かめを通らない
  const R11 = 'Desk11/2026年度';
  await page.evaluate(async (R) => {
    await window.__dir(`${R}/_ツールの記録`);
    await window.__dir(`${R}/2026年度/20261210_E牧場_テスト1_関節鏡`); await window.__dir(`${R}/2026年度/20261211_F牧場_テスト2_関節鏡`);
    const r = await window.__dir(R); await TEST_HOOKS.remember(r); await TEST_HOOKS.useRoot(r);
  }, R11);
  const warn11 = await page.evaluate(() => { const w = document.getElementById('rootWarn'); return !w || w.hidden ? '' : w.textContent; });
  check('11-1 年度フォルダが手術記録フォルダになっていると知らせ、直し方を書く', warn11.includes('「2026年度」フォルダが選ばれています') && warn11.includes('名前を「手術記録」に変える'), warn11);
  const ver = await page.textContent('h1');
  check('11-0 画面の上に版が出る(どのファイルを開いているか、画面の写真で分かる)', /v\d+\.\d+\.\d+/.test(ver), ver);
  // 先生と同じように、くわしい内容(体重など)を入れて症例を作る → 台帳を作って1行書く
  await page.click('#btnGoNew');
  await page.fill('#nDate', '2026-12-16'); await page.fill('#nFarm', 'G牧場'); await page.fill('#nHorse', 'テスト3-2024'); await page.fill('#nProc', 'MT3 fracture Screw fixation');
  await page.fill('#nWeight', '480'); await page.fill('#nDisease', '第三中足骨骨折'); await page.fill('#nSurgeon', '鈴木');
  await H.clickAndWait(page, '#btnCreate');
  const m11 = await H.msg(page);
  check('11-4 くわしい内容を入れた症例を作ると、台帳も作って書く(「Name is not allowed」で止まらない)', m11.includes('症例フォルダを作りました') && !m11.includes('Name is not allowed') && !m11.includes('書けませんでした') && m11.includes('台帳'), m11);
  await page.evaluate(async (R) => TEST_HOOKS.useRoot(await window.__dir(R, false)), R11);
  await page.click('#btnGoLedger');
  await H.clickAndWait(page, '#btnLedgerWrite');
  const t11 = await page.evaluate((R) => window.__tree(R), R11);
  check('11-2 「台帳をそろえる」で台帳を作って2行書ける(「Name is not allowed」で止まらない)', /2 行(書き|足し)ました/.test(await H.msg(page)) && t11['手術記録台帳.xlsx'] > 0, { msg: await H.msg(page), files: Object.keys(t11) });
  await page.evaluate(async () => { const r = await window.__dir('OneDrive/手術記録', false); await TEST_HOOKS.useRoot(r); });
  check('11-3 正しい手術記録フォルダでは知らせない', await page.evaluate(() => { const w = document.getElementById('rootWarn'); return !!w && w.hidden; }));

  // ---- 12. X線の書き出しが1枚ごとにフォルダに分かれる(先生の USB の形、2026-12-17):馬/牧場__1/unnamed_1/IM-0001-0001.jpg ----
  // 1つのまとまりとして見せ、症例の X線 フォルダに平らに入れる(unnamed_1 などのフォルダを作らない)
  const KAI = '2026年度/20261206_H牧場_カイ_骨折'; const RIO = '2026年度/20261206_J牧場_リオ_骨折';
  await page.evaluate(async ({ R, KAI, RIO }) => {
    await window.__dir(`${R}/${KAI}`); await window.__dir(`${R}/${RIO}`);
    for (let i = 1; i <= 6; i++) await window.__write(`XR12/20261206/カイ2025/H牧場__1/unnamed_${i}/IM-000${i}-0001.jpg`, [i, i, i]);
    await TEST_HOOKS.useRoot(await window.__dir(R, false));
  }, { R, KAI, RIO });
  await page.click('#btnGoImport');
  await load('XR12');
  g = await groups();
  check('12-1 1枚ずつ unnamed_1 … に分かれた X線は、1つのまとまりとして出る(まとまりごとに症例を選ばなくてよい)', g.length === 1 && g[0].n === 6 && g[0].units.length === 1, g);
  await page.selectOption('.gCase[data-i="0"]', KAI); await page.check('.gDev[data-i="0"][value="X線"]'); await H.copyAndWait(page);
  let t12 = await page.evaluate(async ({ R, KAI }) => window.__tree(`${R}/${KAI}`), { R, KAI });
  const want12 = [1, 2, 3, 4, 5, 6].map((i) => `X線/IM-000${i}-0001.jpg`);
  check('12-2 症例の X線 フォルダに6枚が平らに入る(unnamed_1 などのフォルダを作らない)', JSON.stringify(Object.keys(t12).sort()) === JSON.stringify(want12), Object.keys(t12));
  // 同じ日に2頭分。馬のフォルダで分け、同じ名前で中身が違うものは別の名前で残す
  await page.evaluate(async () => {
    await window.__write('XR13/20261206/カイ2025/H牧場__2/unnamed_1/IM-0001-0001.jpg', [9, 9, 9, 9]);
    await window.__write('XR13/20261206/リオ2025/J牧場__1/unnamed_1/IM-0001-0001.jpg', [8, 8]);
    await window.__write('XR13/20261206/リオ2025/J牧場__1/unnamed_2/IM-0002-0001.jpg', [8, 8, 8]);
  });
  await load('XR13');
  g = await groups();
  check('12-3 同じ日の2頭分は、馬のフォルダで2つに分かれる', g.length === 1 && g[0].units.map((u) => `${u.label}:${u.n}`).join() === 'カイ2025:1,リオ2025:2', g);
  if (g[0] && g[0].units.length === 2) {
    await page.selectOption('.uCase[data-i="0"][data-u="0"]', KAI);
    await page.selectOption('.uCase[data-i="0"][data-u="1"]', RIO);
    await page.check('.gDev[data-i="0"][value="X線"]');
    await H.copyAndWait(page);
  }
  t12 = await page.evaluate(async ({ R, KAI }) => window.__tree(`${R}/${KAI}`), { R, KAI });
  const rio12 = await page.evaluate(async ({ R, RIO }) => window.__tree(`${R}/${RIO}`), { R, RIO });
  const kaiNew = await page.evaluate(async ({ R, KAI }) => window.__bytes(`${R}/${KAI}/X線/IM-0001-0001 (2).jpg`).catch(() => null), { R, KAI });
  check('12-4 リオの分はリオの X線 に平らに入る', JSON.stringify(Object.keys(rio12).sort()) === JSON.stringify(['X線/IM-0001-0001.jpg', 'X線/IM-0002-0001.jpg']), Object.keys(rio12));
  check('12-5 同じ名前で中身が違うものは、上書きせず別の名前で残す(前の6枚もそのまま)', Object.keys(t12).length === 7 && JSON.stringify(kaiNew) === '[9,9,9,9]' && t12['X線/IM-0001-0001.jpg'] === 3, { keys: Object.keys(t12), kaiNew });

  // ---- 13. 2台の PC(2026-12-20):デスクトップの PC で手術記録フォルダの中を1段なくした。ノートの PC のツールは前の
  // 「手術記録\2026年度」を覚えていて、そこは今は症例の入った年度フォルダ。開いても何も作らず・書かず、選び直しを案内する
  await page.evaluate(async () => {
    await window.__dir('Note13/手術記録/_ツールの記録');
    await window.__dir('Note13/手術記録/2026年度/20261210_K牧場_ミナ_関節鏡');
    const r = await window.__dir('Note13/手術記録/2026年度', false); await TEST_HOOKS.remember(r);
    document.getElementById('msg').textContent = '';
    await TEST_HOOKS.useRoot(r);
  });
  const m13 = await H.msg(page);
  const t13 = await page.evaluate(() => window.__tree('Note13/手術記録/2026年度').then((t) => t, () => ({})));
  const d13 = await page.evaluate(async () => { const o = []; for await (const [n] of (await window.__dir('Note13/手術記録/2026年度', false)).entries()) o.push(n); return o; });
  check('13-1 覚えていたフォルダが症例の入った年度フォルダなら、開かずに「1つ上の手術記録を選び直す」よう知らせる', m13.includes('年度フォルダ') && m13.includes('別のフォルダを選ぶ') && await H.visible(page, 'vResume') && !(await H.visible(page, 'vHome')), m13);
  check('13-2 そのフォルダには何も作らない(_ツールの記録 も作らない)', JSON.stringify(d13) === JSON.stringify(['20261210_K牧場_ミナ_関節鏡']), { d13, t13 });
  await page.evaluate(async () => TEST_HOOKS.useRoot(await window.__dir('Note13/手術記録', false)));
  check('13-3 正しい手術記録フォルダを選び直せば、症例が見える', await H.visible(page, 'vHome') && (await page.textContent('#vHome')).includes('ミナ'), await H.msg(page));

  check('画面にエラーが出ていない', errors.length === 0, errors);
  await browser.close(); server.close();
  process.exit(finish());
})().catch((e) => { console.error(e); process.exit(1); });
