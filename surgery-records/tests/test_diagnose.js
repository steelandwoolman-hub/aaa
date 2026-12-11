// 現状診断.html を実ブラウザ(Chromium)で通し実行する検証。
// 使い方: node test_diagnose.js <模擬データの年度フォルダ> <結果の出力先>
// 模擬データは make_sample.py で作る。
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const [, , sampleRoot, outDir] = process.argv;
if (!sampleRoot || !outDir) { console.error('usage: node test_diagnose.js <sampleRoot> <outDir>'); process.exit(2); }
fs.mkdirSync(outDir, { recursive: true });

const results = [];
function check(name, cond, detail) { results.push({ name, ok: !!cond }); console.log(`${cond ? 'OK  ' : 'NG  '} ${name}${!cond && detail ? ' -- ' + detail : ''}`); }

// 模擬データに入れた個人名(伏せ字モードで出てはいけない)
const OWNERS = ['山田太郎', '佐藤花子', '鈴木一郎', '高橋次郎', '田中三郎', '伊藤四郎', '渡辺五郎', '中村六子', '小林七海'];
const PATIENTS = ['サクラ', 'ミドリ', 'ハナコ', 'コタロウ', 'モモ', 'キララ', 'タロウ', 'ソラ', 'ヒカリ'];

(async () => {
  // ロケールを UTF-8 にしないと、日本語のファイル名をブラウザが読めない(容量0・選択で停止)
  const browser = await chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } });
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  const requests = []; const errors = [];
  page.on('request', (r) => requests.push(r.url()));
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  const html = path.resolve(__dirname, '../tools/現状診断.html');
  await page.goto('file://' + html);
  await page.setInputFiles('#picker', sampleRoot);
  await page.waitForSelector('#result:not([hidden])', { timeout: 60000 });
  const md = await page.evaluate(() => LAST_MD);
  fs.writeFileSync(path.join(outDir, 'report_masked.md'), md);

  // --- 内容の確認 ---
  check('年度フォルダ運用を指摘', md.includes('年度ごとにフォルダを分ける運用'));
  check('絶対パスのリンク 6 件を検出(数式は別に数える)', md.includes('Excel のリンクのうち 6 件が「C:\\…」'), md.match(/Excel のリンクのうち.*/)?.[0]);
  check('数式の中の絶対パスも指摘', md.includes('うち 1 件は数式の中に「C:\\…」の絶対パス'));
  check('時刻の列を時:分で表示(指数表記にも対応)', /\| K \| 麻酔開始 \|[^\n]*\| 7:22〜7:22 \|/.test(md) && /\| L \| 麻酔時間 \|[^\n]*\| 1:46〜/.test(md), (md.match(/\| [KL] \| 麻酔.*/g) || []).join(' / '));
  check('メモ書きの文章は見出しとして表示しない', !md.includes('酸素') && md.includes('〔文章'));
  check('列が2つの集計シートも見出しを読めた', md.includes('| A | 術式 |') && md.includes('| B | 件数 |'));
  check('OneDrive Web リンク 1 件を検出', md.includes('1 件が OneDrive の Web アドレス'));
  check('HYPERLINK 数式 1 件を検出', md.includes('1 件は数式(HYPERLINK)'));
  check('相対パス 1 件を検出', md.includes('1 件は相対パス'));
  check('リンク切れ 1 件を検出', md.includes('リンク先が見つからないリンクが 1 件'));
  check('見出し(手術日・術式・飼主名)を読めた', ['| 手術日 |', '| 術式 |', '| 飼主名 |', '| フォルダ |'].every((h) => md.includes(h)));
  check('術式列のプルダウンを検出', /\| G \| 術式 \|[^\n]*プルダウン/.test(md));
  check('手術日の範囲 2026-04-20〜2026-10-01', md.includes('2026-04-20〜2026-10-01'));
  check('見出し行 2 行目・データ 9 行', md.includes('見出し行: 2 行目(その上にタイトルなど 1 行)/ データ行: 9'));
  check('月ごとのシートを指摘', md.includes('月ごとにシートで分かれています(2 シート)'));
  check('Excel 一時ファイルを指摘', md.includes('Excel の一時ファイル(~$ で始まるもの)が 1 件'));
  check('旧形式 .xls を指摘', md.includes('旧形式の Excel(.xls)が 1 件'));
  check('壊れた xlsx でも止まらない', md.includes('読み取れませんでした(パスワード付き・破損・中身が別形式の可能性)'));
  check('Shift-JIS の CSV 見出しを読めた', md.includes('カルテ番号 / 患者名 / 検査日'));
  check('名前の付け方の不統一を指摘', md.includes('名前の付け方が 3 通り'));
  check('日付のない名前を指摘', md.includes('名前に日付が入っていない症例フォルダが 1 件'));
  check('長いパスを指摘', md.includes('とても長いパスがあります'));
  check('症例フォルダ 8 件', md.includes('症例フォルダの数: 8'));
  check('共通サブフォルダ(術前)を表示', md.includes('| 術前 | 6 / 8 |'));
  check('拡張子なし(DICOM 想定)を区別', md.includes('| 拡張子なし |'));
  check('desktop.ini を数えない', md.includes('システムファイル 1 件'));

  // --- 個人情報が出ないこと(伏せ字モード) ---
  const leaked = [...OWNERS, ...PATIENTS, 'contoso', '\\vet\\'].filter((n) => md.includes(n));
  check('伏せ字モードで個人名・組織名・ユーザー名が出ない', leaked.length === 0, '漏れ: ' + leaked.join(','));

  // --- 通信しないこと(わざと通信を試みる。この後の CSP エラーは想定どおり) ---
  const errorsBeforeFetch = errors.length;
  const blocked = await page.evaluate(() => fetch('https://example.com/').then(() => 'sent', () => 'blocked'));
  check('外部への通信がブロックされる', blocked === 'blocked');
  check('ページが外部に通信していない', requests.every((u) => /^(file|data|blob):/.test(u)), requests.filter((u) => !/^(file|data|blob):/.test(u)).join(','));

  // --- 表示の切り替え ---
  await page.check('#optCommon');
  const mdCommon = await page.evaluate(() => LAST_MD);
  check('共通語モードで術式(去勢)が見える', mdCommon.includes('去勢'));
  check('共通語モードでも患者名は出ない', !PATIENTS.some((n) => mdCommon.includes(n)));
  await page.uncheck('#optMask');
  const mdRaw = await page.evaluate(() => LAST_MD);
  check('伏せ字なしモードでは名前が見える', mdRaw.includes('サクラ'));
  check('伏せ字なしでも Excel のセルの中身(飼主名)は出さない', !OWNERS.some((n) => mdRaw.includes(n)));
  await page.check('#optMask'); await page.uncheck('#optCommon');

  // --- 保存とコピー ---
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#save')]);
  const saved = path.join(outDir, 'saved.txt');
  await dl.saveAs(saved);
  const buf = fs.readFileSync(saved);
  check('保存ファイルは BOM 付き UTF-8 で中身がある', buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf && buf.toString('utf8').includes('現状診断レポート'));
  await page.click('#copy');
  await page.waitForFunction(() => document.getElementById('copied').textContent.length > 0, null, { timeout: 5000 }).catch(() => {});
  check('コピーボタンが反応する', (await page.textContent('#copied')).length > 0);

  const unexpected = errors.filter((e, i) => i < errorsBeforeFetch || !/Content Security Policy/.test(e));
  check('画面にエラーが出ていない(テストでわざと起こした通信遮断を除く)', unexpected.length === 0, unexpected.join(' / '));
  await page.setViewportSize({ width: 1100, height: 900 });
  await page.screenshot({ path: path.join(outDir, 'screen_masked.png'), fullPage: true });

  // --- 部品の確認(年度フォルダ名に全角「ー」が入る実物の形) ---
  const unit = await page.evaluate(() => {
    const opt = { mask: true, common: new Set() };
    const A = { root: '20260415ー20270331', fileSet: new Set(['20260420_サクラ_去勢/a.jpg']), dirSet: new Set(['20260420_サクラ_去勢']) };
    const st = (t) => classifyLink({ src: 'link', target: t }, A, []).status;
    return {
      rootMask: maskText('20260415ー20270331', opt),
      absFile: st('file:///C:\\Users\\vet\\OneDrive\\デスクトップ\\20260415ー20270331\\20260420_サクラ_去勢'),
      absDrive: st('C:\\Users\\vet\\OneDrive\\デスクトップ\\20260415ー20270331\\20260420_サクラ_去勢\\a.jpg'),
      relEncoded: st('20260420_%E3%82%B5%E3%82%AF%E3%83%A9_%E5%8E%BB%E5%8B%A2'),
      relCase: st('20260420_サクラ_去勢/A.JPG'),
      outside: st('../20250401ー20260331/x'),
      oldYear: st('C:\\Users\\vet\\OneDrive\\デスクトップ\\20250401ー20260331\\x'),
      sig: signature('2026.07.03 キララ 開腹'),
      keep: maskText('手術台帳', opt),
      kata: maskText('コーギー', opt),
      sci: JSON.stringify(excelDateTime('7.3611111111111113E-2')),
      serial: JSON.stringify(excelDateTime('46125')),
      drive: maskLinkTarget('C:\\Users\\vet\\OneDrive\\デスクトップ\\20260415ー20270331\\20260420_サクラ_去勢', opt),
    };
  });
  check('部品: 年度フォルダ名(ー入り)は伏せない', unit.rootMask === '20260415ー20270331', unit.rootMask);
  check('部品: file:/// の絶対パスを今のフォルダに対応づける', unit.absFile === '開ける', unit.absFile);
  check('部品: C:\\ の絶対パスを今のフォルダに対応づける', unit.absDrive === '開ける', unit.absDrive);
  check('部品: %エンコードされた相対パスを読める', unit.relEncoded === '開ける', unit.relEncoded);
  check('部品: 大文字小文字の違いは同じとみなす(Windows)', unit.relCase === '開ける', unit.relCase);
  check('部品: 上の階層へ出るリンクは「外」と判定', unit.outside === '選んだフォルダの外', unit.outside);
  check('部品: 別の年度フォルダへのリンクは「外」と判定', unit.oldYear === '選んだフォルダの外', unit.oldYear);
  check('部品: 名前の形', unit.sig === '[数4].[数2].[数2]␣[語]␣[語]', unit.sig);
  check('部品: 一般語の組み合わせは伏せない', unit.keep === '手術台帳', unit.keep);
  check('部品: 長音つきカタカナを1語として伏せる', unit.kata === '〔カナ4〕', unit.kata);
  check('部品: 指数表記の時刻を読める(7.36E-2 → 1:46)', unit.sci === '{"kind":"time","v":106}', unit.sci);
  check('部品: 日付のシリアル値を読める', unit.serial === '{"kind":"date","v":"2026-04-13"}', unit.serial);
  check('部品: リンク例はユーザー名と患者名を伏せる', unit.drive === 'C:\\Users\\〔英3〕\\OneDrive\\デスクトップ\\20260415ー20270331\\20260420_〔カナ3〕_〔漢2〕', unit.drive);

  // --- 異常系:システムファイルしかないフォルダ ---
  const emptyDir = path.join(outDir, 'only_system'); fs.mkdirSync(emptyDir, { recursive: true });
  fs.writeFileSync(path.join(emptyDir, 'desktop.ini'), 'x');
  const page2 = await ctx.newPage();
  await page2.goto('file://' + html);
  await page2.setInputFiles('#picker', emptyDir);
  await page2.waitForFunction(() => document.getElementById('status').className === 'err', null, { timeout: 10000 });
  check('中身のないフォルダでは分かる言葉でエラーを出す', (await page2.textContent('#status')).includes('調べられるファイルがありませんでした'));

  await browser.close();
  const ng = results.filter((r) => !r.ok);
  console.log(`\n${results.length - ng.length}/${results.length} OK`);
  process.exit(ng.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
