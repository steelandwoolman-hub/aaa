// 手術記録ツール.html(段階A:新規症例+取り込み)を実ブラウザ(Chromium)で通し実行する検証。
// 使い方: node test_tool.js <作業用フォルダ>
//
// - ページはローカルの http サーバーで開く(ブラウザ内の仮のフォルダ OPFS を使うため)
// - 「手術記録」フォルダと USB は OPFS の中に作って代わりにする
//   (フォルダを選ぶ画面は自動操作できないので、その部分だけ TEST_HOOKS から渡す。ほかの操作は画面のボタンで行う)
// - 取り込みの途中からはネットを切った状態で動かす
const H = require('./tool_harness');
const { path, fs } = H;

const work = process.argv[2];
if (!work) { console.error('usage: node test_tool.js <workDir>'); process.exit(2); }
fs.mkdirSync(work, { recursive: true });
const TOOL_DIR = path.resolve(__dirname, '../tools');
const TOOL_FILE = H.TOOL_FILE;
const { check, finish } = H.makeChecker();
const { installOpfs, msg, visible, clickAndWait } = H;

(async () => {
  const { server, url } = await H.startServer(path.join(TOOL_DIR, TOOL_FILE));
  const browser = await H.launch();
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const requests = []; const errors = [];
  page.on('request', (r) => requests.push(r.url()));
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  await page.goto(url);
  await installOpfs(page);
  check('初回は「手術記録フォルダを選ぶ」画面', await visible(page, 'vSetup'));

  // --- 手術記録フォルダを用意(OneDrive/手術記録 の代わり) ---
  await page.evaluate(async () => { const r = await window.__dir('OneDrive/手術記録'); await TEST_HOOKS.remember(r); await TEST_HOOKS.useRoot(r); });
  check('フォルダを開くとホーム画面', await visible(page, 'vHome'));
  check('症例がないときの案内', (await page.textContent('#caseList')).includes('まだ症例がありません'));
  check('記録用フォルダができる', Object.keys(await page.evaluate(() => window.__tree('OneDrive/手術記録'))).length === 0
    && await page.evaluate(async () => !!(await window.__dir('OneDrive/手術記録/_ツールの記録', false))));

  // --- 新しい症例(画面から) ---
  await page.click('#btnGoNew');
  await page.fill('#nDate', '2026-12-08');
  await page.fill('#nFarm', 'テスト牧場');
  await page.fill('#nHorse', 'サクラの2025');
  await page.fill('#nProc', '関節鏡');
  check('作られるフォルダ名の表示', (await page.textContent('#nPreview')) === '2026年度\\20261208_テスト牧場_サクラの2025_関節鏡', await page.textContent('#nPreview'));
  await clickAndWait(page, '#btnCreate');
  check('症例フォルダを作った案内', (await msg(page)).includes('症例フォルダを作りました'), await msg(page));
  check('年度フォルダの中に症例フォルダができた', await page.evaluate(async () => !!(await window.__dir('OneDrive/手術記録/2026年度/20261208_テスト牧場_サクラの2025_関節鏡', false))));
  check('ホームの一覧に出る(区分つき)', /2026-12-08\s*手術\s*テスト牧場\s*サクラの2025\s*関節鏡/.test((await page.textContent('#caseList')).replace(/\s+/g, ' ')), await page.textContent('#caseList'));

  // 同じ症例をもう一度 → 止める
  await page.click('#btnGoNew');
  await page.fill('#nDate', '2026-12-08'); await page.fill('#nFarm', 'テスト牧場'); await page.fill('#nHorse', 'サクラの2025'); await page.fill('#nProc', '関節鏡');
  await clickAndWait(page, '#btnCreate');
  check('同じ名前の症例は作らない', (await msg(page)).includes('同じ名前の症例がすでにあります'), await msg(page));
  // 使えない文字・区切り文字・年度の境目(3/31 は前の年度)
  await page.fill('#nDate', '2027-03-31'); await page.fill('#nFarm', 'A/B牧場'); await page.fill('#nHorse', 'X_Y'); await page.check('input[name=nKubun][value=検査]'); await page.fill('#nProc', '内視鏡:上部');
  await clickAndWait(page, '#btnCreate');
  check('使えない文字と「_」を置き換え、3/31 は前の年度', await page.evaluate(async () => !!(await window.__dir('OneDrive/手術記録/2026年度/20270331_A-B牧場_X-Y_内視鏡-上部', false))), await msg(page));
  check('部品: 4/1 からは次の年度', await page.evaluate(() => TEST_HOOKS.fyOf('2027-04-01') === '2027年度' && TEST_HOOKS.fyOf('2026-04-01') === '2026年度' && TEST_HOOKS.fyOf('2027-01-15') === '2026年度'));
  check('入力欄の候補に過去の牧場名が出る', (await page.innerHTML('#dlFarm')).includes('テスト牧場'));

  // --- 模擬 USB(X線・関節鏡) ---
  await page.evaluate(async () => {
    const big = new Array(5 * 1024 * 1024).fill(7);           // 5MB の動画
    await window.__write('USB_XRAY/EXPORT/20261208/A/IM-0001-0001.jpg', [1, 2, 3, 4]);
    await window.__write('USB_XRAY/EXPORT/20261208/A/IM-0001-0002.jpg', [1, 2, 3, 4, 5]);
    await window.__write('USB_XRAY/EXPORT/20261208/B/IM-0001-0001.jpg', [9, 9, 9, 9, 9, 9]); // 同じ名前で中身が違う
    await window.__write('USB_XRAY/EXPORT/20261120/IM-0001-0001.jpg', [5, 5, 5]);             // 別の日
    await window.__write('USB_XRAY/System Volume Information/IndexerVolumeGuid', [1]);         // 読み飛ばす
    await window.__write('USB_XRAY/._IM-0001-0001.jpg', [1]);                                  // 読み飛ばす
    await window.__write('USB_ARTH/20261208/20261208-_ABC_20261208_ARTHRO-_L-R_0001.JPG', [1, 1]);
    await window.__write('USB_ARTH/20261208/20261208-_ABC_20261208_ARTHRO-_L-R_0001.MP4', big);
  });

  // ここからネットを切る(取り込みはネットなしで動くこと)
  await ctx.setOffline(true);

  await page.click('#btnGoImport');
  await page.evaluate(async () => TEST_HOOKS.loadSource(await window.__dir('USB_XRAY', false)));
  let st = await page.evaluate(() => TEST_HOOKS.state.groups.map((g) => ({ date: g.date, n: g.files.length, caseKey: g.caseKey, device: g.device })));
  check('日付ごとにまとまる(12/8 と 11/20)', st.length === 2 && st[0].date === '2026-12-08' && st[0].n === 3 && st[1].date === '2026-11-20' && st[1].n === 1, st);
  check('システムのファイルは読み飛ばす', st.reduce((n, g) => n + g.n, 0) === 4, st);
  check('同じ日の症例が1つなら自動で選ばれる', st[0].caseKey === '2026年度/20261208_テスト牧場_サクラの2025_関節鏡', st[0]);
  check('初回は機器が未選択', st[0].device === '', st[0]);

  // 機器を選ばずにコピー → 止める
  await clickAndWait(page, '#btnCopy');
  check('症例か機器が未選択なら止める', /「(症例|機器)」を選んでください/.test(await msg(page)), await msg(page));

  // 11/20 は画面から新しい症例を作って割り当てる
  await page.click('.gNew[data-i="1"]');
  check('新しい症例の日付が書き出しの日付になる', (await page.inputValue('#nDate')) === '2026-11-20');
  await page.fill('#nFarm', 'テスト牧場'); await page.fill('#nHorse', 'ミドリ'); await page.fill('#nProc', '骨折');
  await clickAndWait(page, '#btnCreate');
  check('作った症例が取り込み画面で選ばれる', await visible(page, 'vImport') && (await page.evaluate(() => TEST_HOOKS.state.groups[1].caseKey)) === '2026年度/20261120_テスト牧場_ミドリ_骨折');
  await page.check('.gDev[data-i="0"][value="X線"]');
  await page.check('.gDev[data-i="1"][value="X線"]');
  await H.copyAndWait(page);
  check('コピー完了の案内', (await msg(page)).includes('コピーが終わりました'), await msg(page));
  let tree = await page.evaluate(() => window.__tree('OneDrive/手術記録/2026年度'));
  const X = '20261208_テスト牧場_サクラの2025_関節鏡/X線/';
  check('分かれているフォルダ(A・B)だけ残して X線 フォルダへコピー', tree[X + 'A/IM-0001-0001.jpg'] === 4 && tree[X + 'A/IM-0001-0002.jpg'] === 5 && tree[X + 'B/IM-0001-0001.jpg'] === 6, tree);
  check('全員に共通の上の階層(USB_XRAY/EXPORT/日付)は作らない', !Object.keys(tree).some((k) => /EXPORT|USB_XRAY|\/20261208\//.test(k)), tree);
  check('別の日の書き出しは別の症例へ', tree['20261120_テスト牧場_ミドリ_骨折/X線/IM-0001-0001.jpg'] === 3, tree);
  const res = await page.textContent('#importResult');
  check('結果に件数と「大きさ確認済み」', res.includes('コピー 3 件') && res.includes('コピー 1 件') && res.includes('大きさ確認済み'), res);
  const usbAfter = await page.evaluate(() => window.__tree('USB_XRAY'));
  check('USB の中身は消えていない', Object.keys(usbAfter).length === 6, usbAfter);

  // 同じ USB をもう一度 → 出てこない
  await page.evaluate(async () => TEST_HOOKS.loadSource(await window.__dir('USB_XRAY', false)));
  check('2回目は取り込み済みとして出てこない', (await page.evaluate(() => TEST_HOOKS.state.groups.length)) === 0 && (await msg(page)).includes('取り込み済み 4 件'), await msg(page));

  // 新しい書き出しが増えた → それだけ出る+機器を覚えている
  await page.evaluate(async () => window.__write('USB_XRAY/EXPORT/20261209/IM-0003-0001.jpg', [3, 3]));
  await page.evaluate(async () => TEST_HOOKS.loadSource(await window.__dir('USB_XRAY', false)));
  st = await page.evaluate(() => TEST_HOOKS.state.groups.map((g) => ({ date: g.date, n: g.files.length, device: g.device, caseKey: g.caseKey })));
  check('増えた分だけ出る', st.length === 1 && st[0].date === '2026-12-09' && st[0].n === 1, st);
  check('ファイル名の形から機器(X線)を覚えている', st[0].device === 'X線', st);
  check('その日の症例がなければ未選択のまま', st[0].caseKey === '', st);

  // 関節鏡の USB(大きな動画を含む)
  await page.evaluate(async () => TEST_HOOKS.loadSource(await window.__dir('USB_ARTH', false)));
  await page.check('.gDev[data-i="0"][value="関節鏡"]');
  await H.copyAndWait(page);
  tree = await page.evaluate(() => window.__tree('OneDrive/手術記録/2026年度/20261208_テスト牧場_サクラの2025_関節鏡/関節鏡'));
  check('5MB の動画も大きさが一致してコピーされる', tree['20261208-_ABC_20261208_ARTHRO-_L-R_0001.MP4'] === 5 * 1024 * 1024 && tree['20261208-_ABC_20261208_ARTHRO-_L-R_0001.JPG'] === 2, tree);

  // 失敗するとき:コピー先の症例フォルダが消えていた
  await page.evaluate(async () => window.__write('USB_ARTH/20261210/20261210-_ABC_20261210_ARTHRO-_L-R_0001.JPG', [4]));
  await page.evaluate(async () => TEST_HOOKS.loadSource(await window.__dir('USB_ARTH', false)));
  await page.selectOption('.gCase[data-i="0"]', '2026年度/20270331_A-B牧場_X-Y_内視鏡-上部');
  await page.evaluate(async () => (await window.__dir('OneDrive/手術記録/2026年度', false)).removeEntry('20270331_A-B牧場_X-Y_内視鏡-上部', { recursive: true }));
  await H.copyAndWait(page);
  check('失敗したら分かる言葉で知らせる', (await msg(page)).includes('うまくいかなかったものがあります') && (await page.textContent('#importResult')).includes('症例フォルダが見つかりません'), await page.textContent('#importResult'));
  check('失敗した分は取り込み済みにしない(次にまた出る)', (await page.evaluate(() => TEST_HOOKS.state.groups.length)) === 1);

  // 記録ファイル
  const rec = await page.evaluate(async () => ({
    imported: JSON.parse(await window.__read('OneDrive/手術記録/_ツールの記録/取り込み済み.json')),
    devices: JSON.parse(await window.__read('OneDrive/手術記録/_ツールの記録/機器の覚え.json')),
    cases: JSON.parse(await window.__read('OneDrive/手術記録/_ツールの記録/症例.json')),
  }));
  check('取り込み済みの記録(6件)が手術記録フォルダに残る', Object.keys(rec.imported).length === 6, Object.keys(rec.imported).length);
  check('機器の覚えが残る', rec.devices['[語]-[数4]-[数4].jpg'] === 'X線' && rec.devices['[数8]-_[語]_[数8]_[語]-_[語]-[語]_[数4].mp4'] === '関節鏡', rec.devices);
  check('症例の区分が残る', rec.cases['2026年度/20261208_テスト牧場_サクラの2025_関節鏡'].kubun === '手術' && rec.cases['2026年度/20270331_A-B牧場_X-Y_内視鏡-上部'].kubun === '検査', rec.cases);

  // --- 「うまく選べないとき」のボタン(実ディスクの日本語フォルダ) ---
  const usbDisk = path.join(work, 'エコーUSB');
  fs.rmSync(usbDisk, { recursive: true, force: true });
  fs.mkdirSync(path.join(usbDisk, '20261208', '検査1'), { recursive: true });
  fs.writeFileSync(path.join(usbDisk, '20261208', '検査1', '000001.jpg'), Buffer.alloc(1234, 1));
  fs.writeFileSync(path.join(usbDisk, '20261208', '検査1', '000002.jpg'), Buffer.alloc(2345, 2));
  fs.writeFileSync(path.join(usbDisk, 'desktop.ini'), 'x');
  await page.setInputFiles('#sourceInput', usbDisk);
  await page.waitForFunction(() => TEST_HOOKS.state.groups.length > 0);
  st = await page.evaluate(() => TEST_HOOKS.state.groups.map((g) => ({ date: g.date, n: g.files.length, caseKey: g.caseKey })));
  check('別の選び方でも読める(日本語のフォルダ名)', st.length === 1 && st[0].n === 2 && st[0].caseKey.includes('20261208_テスト牧場'), st);
  await page.check('.gDev[data-i="0"][value="エコー"]');
  await H.copyAndWait(page);
  tree = await page.evaluate(() => window.__tree('OneDrive/手術記録/2026年度/20261208_テスト牧場_サクラの2025_関節鏡/エコー'));
  check('別の選び方からもコピーできる', tree['000001.jpg'] === 1234 && tree['000002.jpg'] === 2345, tree);

  // --- 開き直し:前回のフォルダを覚えている ---
  await ctx.setOffline(false);
  await page.reload();
  await installOpfs(page);
  await page.waitForFunction(() => !document.getElementById('vHome').hidden || !document.getElementById('vResume').hidden);
  check('開き直すと前回のフォルダで始まる', await visible(page, 'vHome') && (await page.textContent('#rootName')) === '手術記録');
  check('開き直しても症例一覧が出る', (await page.textContent('#caseList')).includes('ミドリ'));
  await page.screenshot({ path: path.join(work, 'tool_home.png'), fullPage: true });

  // --- 通信しない ---
  const blocked = await page.evaluate(() => fetch('https://example.com/').then(() => 'sent', () => 'blocked'));
  check('外部への通信がブロックされる', blocked === 'blocked');
  check('ページがローカル以外に通信していない', requests.every((u) => /^(http:\/\/127\.0\.0\.1:|blob:|data:)/.test(u)), requests.filter((u) => !/^(http:\/\/127\.0\.0\.1:|blob:|data:)/.test(u)));
  const unexpected = errors.filter((e) => !/Content Security Policy|ERR_INTERNET_DISCONNECTED/.test(e));
  check('画面にエラーが出ていない', unexpected.length === 0, unexpected);

  // --- 実際の使い方:ネットなしで file:// から開く ---
  const ctx2 = await browser.newContext({ offline: true });
  const p2 = await ctx2.newPage();
  const errs2 = []; p2.on('pageerror', (e) => errs2.push(e.message));
  await p2.goto('file://' + path.join(TOOL_DIR, TOOL_FILE));
  await p2.waitForFunction(() => !document.getElementById('vSetup').hidden);
  check('ネットなしで file:// から開ける(初回画面)', !(await p2.isDisabled('#btnPickRoot')) && errs2.length === 0, errs2);
  // 取り込み画面の見た目(取り込み候補がある状態)
  await page.click('#btnGoImport');
  await page.evaluate(async () => { await window.__write('USB_XRAY/EXPORT/20261211/IM-0004-0001.jpg', [1]); await TEST_HOOKS.loadSource(await window.__dir('USB_XRAY', false)); });
  await page.screenshot({ path: path.join(work, 'tool_import.png'), fullPage: true });

  await browser.close(); server.close();
  process.exit(finish());
})().catch((e) => { console.error(e); process.exit(1); });
