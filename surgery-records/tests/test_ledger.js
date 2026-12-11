// 段階B:台帳(手術記録台帳.xlsx)の検証。ネットを切った状態で行う。
// 使い方: node test_ledger.js <作業用フォルダ>
// 台帳の中身は Python(openpyxl)で開いて確かめ、LibreOffice でも開けることを確かめる。
// Excel で手編集した状態は openpyxl で作る(列の追加・値の入れ替え・数式・別シート・書式だけの行・テーブル・見出しの変更)
const H = require('./tool_harness');
const { execFileSync } = require('child_process');
const { path, fs } = H;
const { check, finish } = H.makeChecker();
const work = process.argv[2];
if (!work) { console.error('usage: node test_ledger.js <workDir>'); process.exit(2); }
fs.rmSync(work, { recursive: true, force: true }); fs.mkdirSync(work, { recursive: true });
const R = 'OneDrive/手術記録';
const LEDGER = `${R}/手術記録台帳.xlsx`;
const py = (script, ...args) => execFileSync('python3', [path.join(__dirname, script), ...args], { encoding: 'utf-8' });
const dump = (file) => JSON.parse(py('dump_xlsx.py', file));
let n = 0;
const tmpFile = (label) => path.join(work, `${String(++n).padStart(2, '0')}_${label}.xlsx`);

(async () => {
  const { server, url } = await H.startServer(path.join(__dirname, '../tools', H.TOOL_FILE));
  const browser = await H.launch();
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await H.installOpfs(page);
  await ctx.setOffline(true);   // ここから先はネットなし
  const getLedger = async (label) => { const f = tmpFile(label); fs.writeFileSync(f, Buffer.from(await page.evaluate((p) => window.__bytes(p), LEDGER))); return f; };
  const putLedger = async (file) => page.evaluate(({ p, arr }) => window.__write(p, arr), { p: LEDGER, arr: [...fs.readFileSync(file)] });
  const ledgerBytes = () => page.evaluate((p) => window.__bytes(p).then((b) => b.join(',')), LEDGER);
  const reopen = () => page.evaluate(async (R) => TEST_HOOKS.useRoot(await window.__dir(R, false)), R);
  async function newCase(v) {
    await page.click('#btnGoNew');
    const pre = { tanto: await page.inputValue('#nTanto'), ageUnit: await page.inputValue('#nAgeUnit') };
    await page.fill('#nDate', v.date); await page.fill('#nFarm', v.farm); await page.fill('#nHorse', v.horse); await page.fill('#nProc', v.proc);
    if (v.kubun) await page.check(`input[name=nKubun][value=${v.kubun}]`);
    for (const [id, val] of Object.entries(v.more || {})) await page.fill('#' + id, val);
    await H.clickAndWait(page, '#btnCreate');
    return { pre, msg: await H.msg(page) };
  }
  const row = (d, r) => d.rows[String(r)] || {};
  const val = (d, r, h) => { const c = row(d, r)[h]; return c ? c.v : undefined; };
  // 前からあったセルが全部同じか(足した行は除く)
  const sameOld = (a, b, skipRows = []) => {
    const diff = [];
    for (const [ref, c] of Object.entries(a.cells)) {
      if (skipRows.includes(Number(ref.replace(/^[A-Z]+/, '')))) continue;
      if (JSON.stringify(c.v) !== JSON.stringify((b.cells[ref] || {}).v)) diff.push(ref);
    }
    return diff;
  };
  const libreOpens = (file) => {
    const out = path.join(work, 'lo'); fs.mkdirSync(out, { recursive: true });
    try { execFileSync('soffice', ['--headless', '--convert-to', 'csv', '--outdir', out, file], { stdio: 'pipe', timeout: 120000 }); } catch (_) { return false; }
    const csv = path.join(out, path.basename(file).replace(/\.xlsx$/, '.csv'));
    return fs.existsSync(csv) && fs.statSync(csv).size > 0;
  };

  await page.evaluate(async (R) => { const r = await window.__dir(R); await TEST_HOOKS.remember(r); await TEST_HOOKS.useRoot(r); }, R);
  check('B0 台帳がないときの案内', (await page.textContent('#ledgerBox')).includes('まだありません'));

  // ---- 1. 最初の症例で台帳ができる(詳細つき) ----
  let r1 = await newCase({ date: '2026-12-08', farm: 'A/B牧場', horse: 'ハナの2025', proc: '関節鏡', more: {
    nTanto: '山田', nSurgeon: '山田', nAnesthetist: '佐藤', nAnesthesia: '吸入麻酔', nAge: '１', nSex: '牝', nWeight: '450', nSpecies: 'サラブレッド', nDisease: '右前 OCD',
    nBefore: '術前:跛行2/5\n<注意> & 鎮静',
  } });
  check('B1-1 新しい症例で台帳を作った案内', r1.msg.includes('症例フォルダを作りました') && r1.msg.includes('台帳(手術記録\\手術記録台帳.xlsx)を作って'), r1.msg);
  check('B1-2 年齢の単位は最初から「歳」', r1.pre.ageUnit === '歳', r1.pre);
  let f1 = await getLedger('first');
  let d1 = dump(f1);
  check('B1-3 シートは「症例一覧」1枚、見出し 20 列', JSON.stringify(d1.sheets) === '["症例一覧"]' && d1.header_order.length === 20 && d1.header_order[0] === 'No' && d1.header_order[19] === 'フォルダ', d1.header_order);
  check('B1-4 No・年月日(日付の書式)・区分', val(d1, 2, 'No') === 1 && JSON.stringify(val(d1, 2, '年月日')) === '{"date":"2026-12-08"}' && /y/.test(row(d1, 2)['年月日'].fmt) && val(d1, 2, '区分') === '手術', row(d1, 2));
  check('B1-5 牧場名は入力したまま(フォルダ名用の置き換え前)', val(d1, 2, '牧場名') === 'A/B牧場' && val(d1, 2, '名号') === 'ハナの2025' && val(d1, 2, '手術・検査名') === '関節鏡', row(d1, 2));
  check('B1-6 詳細が正しい列に入る', val(d1, 2, '担当獣医') === '山田' && val(d1, 2, '執刀医') === '山田' && val(d1, 2, '麻酔医') === '佐藤' && val(d1, 2, '麻酔方法') === '吸入麻酔'
    && val(d1, 2, '性別') === '牝' && val(d1, 2, '家畜種類') === 'サラブレッド' && val(d1, 2, '病名') === '右前 OCD' && val(d1, 2, '年齢(単位)') === '歳', row(d1, 2));
  check('B1-7 年齢・体重は数として入る(全角の数字も)', val(d1, 2, '年齢') === 1 && val(d1, 2, '体重') === 450, row(d1, 2));
  check('B1-8 改行や記号を含むメモもそのまま', val(d1, 2, 'before comment') === '術前:跛行2/5\n<注意> & 鎮静', val(d1, 2, 'before comment'));
  check('B1-9 フォルダ列は相対パスの文字とリンク', val(d1, 2, 'フォルダ') === '2026年度\\20261208_A-B牧場_ハナの2025_関節鏡' && row(d1, 2)['フォルダ'].link === '2026年度/20261208_A-B牧場_ハナの2025_関節鏡', row(d1, 2)['フォルダ']);
  check('B1-10 見出しの固定とフィルター', d1.freeze === 'A2' && d1.autofilter === 'A1:T2', { f: d1.freeze, a: d1.autofilter });
  check('B1-11 LibreOffice でも開ける', libreOpens(f1));
  check('B1-12 ホームの一覧に「台帳 済」', /関節鏡\s*2026年度\s*済/.test((await page.textContent('#caseList')).replace(/\s+/g, ' ')), await page.textContent('#caseList'));

  // ---- 2. 2件目:前回の値が入っている・下に足す・控えが残る ----
  const r2 = await newCase({ date: '2026-12-09', kubun: '検査', farm: 'C牧場', horse: 'ユキ', proc: '内視鏡', more: { nDisease: '喉頭片麻痺' } });
  check('B2-1 担当獣医は前回の値が最初から入る', r2.pre.tanto === '山田', r2.pre);
  check('B2-2 「台帳(場所)に1行足しました」', r2.msg.includes('台帳(手術記録\\手術記録台帳.xlsx)に1行足しました'), r2.msg);
  const f2 = await getLedger('second'); const d2 = dump(f2);
  check('B2-3 3行目に No 2', val(d2, 3, 'No') === 2 && val(d2, 3, '区分') === '検査' && val(d2, 3, '名号') === 'ユキ' && val(d2, 3, '担当獣医') === '山田', row(d2, 3));
  check('B2-4 前からの行は1つも変わらない', sameOld(d1, d2).length === 0, sameOld(d1, d2));
  check('B2-5 フィルターの範囲が広がる', d2.autofilter === 'A1:T3', d2.autofilter);
  let backups = Object.keys(await page.evaluate((R) => window.__tree(`${R}/_ツールの記録/台帳のバックアップ`), R));
  check('B2-6 書く前の台帳の控えが残る', backups.length === 1 && /^手術記録台帳_\d{8}-\d{6}\.xlsx$/.test(backups[0]), backups);
  check('B2-8 控えは手術記録フォルダの中に散らからない(_ツールの記録の中)', !(await page.evaluate(async (R) => !!(await window.__dir(`${R}/台帳のバックアップ`, false).catch(() => null)), R)));
  check('B2-7 控えは書く前の中身', Buffer.from(await page.evaluate((p) => window.__bytes(p), `${R}/_ツールの記録/台帳のバックアップ/${backups[0]}`)).equals(fs.readFileSync(f1)));

  // ---- 3. Excel で開いているときは書けない → 後で「台帳をそろえる」 ----
  // 本物の PC:Excel は「~$手術記録台帳.xlsx」の印を作り、台帳をつかんで離さない。Edge は印を見られない(「~」で始まる名前は使えない)
  const LOCKMSG = 'Excel で台帳を開いているときに起きます';
  await page.evaluate(async (R) => { await window.__write(`${R}/~$手術記録台帳.xlsx`, [1]); await window.__lock(`${R}/手術記録台帳.xlsx`); }, R);
  const before3 = await ledgerBytes();
  const r3 = await newCase({ date: '2026-12-10', farm: 'C牧場', horse: 'ソラ', proc: '骨折' });
  check('B3-1 Excel で開いているときは台帳に書けず、理由と次の手を知らせる(「Name is not allowed」は出ない)', r3.msg.includes('症例フォルダを作りました') && r3.msg.includes(LOCKMSG) && r3.msg.includes('台帳をそろえる') && !r3.msg.includes('Name is not allowed'), r3.msg);
  check('B3-2 台帳は1バイトも変わらない', (await ledgerBytes()) === before3);
  check('B3-3 ホームに「台帳に入っていない症例が 1 件」', (await page.textContent('#ledgerBox')).includes('台帳に入っていない症例が 1 件'), await page.textContent('#ledgerBox'));
  await page.click('#btnGoLedger');
  await H.clickAndWait(page, '#btnLedgerWrite');
  check('B3-4 閉じていなければ「そろえる」でも書かない', (await H.msg(page)).includes(LOCKMSG) && (await ledgerBytes()) === before3, await H.msg(page));
  await page.evaluate(() => window.__unlock());   // Excel を閉じた。印のファイルは残ることがある(見えないので関係ない)
  await H.clickAndWait(page, '#btnLedgerWrite');
  check('B3-5 Excel を閉じた後は「そろえる」で書ける', (await H.msg(page)).includes('手術記録台帳.xlsx)に 1 行足しました') && (await H.msg(page)).includes('手術記録\\_ツールの記録\\台帳のバックアップ'), await H.msg(page));
  const d3 = dump(await getLedger('after_lock'));
  check('B3-6 4行目にソラ', val(d3, 4, '名号') === 'ソラ' && val(d3, 4, 'No') === 3, row(d3, 4));
  await page.click('#btnLedgerBack');

  // ---- 4. Excel で手編集した台帳(列の追加・値の入れ替え・数式・別シート・共有文字列) ----
  const fUserIn = await getLedger('before_user_edit'); const fUser = tmpFile('user_edited');
  py('edit_ledger.py', fUserIn, fUser, 'user');
  await putLedger(fUser); await reopen();
  const dU = dump(fUser);
  const r4 = await newCase({ date: '2026-12-11', farm: 'D牧場', horse: 'ミドリ', proc: '去勢', kubun: '処置', more: { nTanto: '田中', nWeight: '約500' } });
  check('B4-1 手編集した台帳にも書ける', r4.msg.includes('手術記録台帳.xlsx)に1行足しました'), r4.msg);
  const f4 = await getLedger('after_user_edit'); const d4 = dump(f4);
  check('B4-2 列を足しても、見出しの名前で正しい列に入る', val(d4, 5, '名号') === 'ミドリ' && val(d4, 5, '担当獣医') === '田中' && val(d4, 5, '区分') === '処置' && val(d4, 5, 'メモ') === undefined, row(d4, 5));
  check('B4-3 数にならない体重は文字のまま', val(d4, 5, '体重') === '約500', row(d4, 5));
  check('B4-4 No は前からのいちばん大きい番号+1', val(d4, 5, 'No') === 4, row(d4, 5));
  check('B4-5 前からのセル(コメント・数式・入れ替えた値)は変わらない', sameOld(dU, d4).length === 0, sameOld(dU, d4));
  check('B4-6 数式が残る', d4.cells[`${dU.header['経過日数']}2`] && d4.cells[`${dU.header['経過日数']}2`].v === '=TODAY()-B2', d4.cells[`${dU.header['経過日数']}2`]);
  check('B4-7 別のシートも残る', JSON.stringify(d4.sheets) === '["症例一覧","集計"]', d4.sheets);
  const changedParts = Object.keys(dU.zip).filter((k) => dU.zip[k] !== d4.zip[k]);
  check('B4-8 中の部品で変わるのはシートと関係するものだけ', changedParts.every((k) => /^xl\/(worksheets\/sheet1\.xml|worksheets\/_rels\/sheet1\.xml\.rels|workbook\.xml)$/.test(k)), changedParts);
  check('B4-9 足した行の日付にも日付の書式', /y/.test((row(d4, 5)['年月日'] || {}).fmt || ''), row(d4, 5)['年月日']);
  check('B4-10 LibreOffice でも開ける', libreOpens(f4));

  // ---- 5. 書式だけの空の行が下にある ----
  const fT = tmpFile('template'); py('edit_ledger.py', f4, fT, 'template'); await putLedger(fT);
  const dT = dump(fT);
  await newCase({ date: '2026-12-12', farm: 'D牧場', horse: 'クロ', proc: '関節鏡' });
  const d5 = dump(await getLedger('after_template'));
  check('B5-1 値のある最後の行のすぐ下に入る(書式だけの行の下にはしない)', val(d5, 6, '名号') === 'クロ' && !Object.keys(d5.rows).some((r) => Number(r) > 6), Object.keys(d5.rows));
  check('B5-2 前からのセルは変わらない', sameOld(dT, d5).length === 0, sameOld(dT, d5));

  // ---- 6. テーブル(テーブルとして書式設定)の範囲が広がる ----
  const fTb = tmpFile('table'); py('edit_ledger.py', await getLedger('before_table'), fTb, 'table'); await putLedger(fTb);
  await newCase({ date: '2026-12-13', farm: 'E牧場', horse: 'シロ', proc: '内視鏡' });
  const f6 = await getLedger('after_table'); const d6 = dump(f6);
  check('B6-1 テーブルの範囲に足した行が入る', Object.values(d6.tables)[0] && Object.values(d6.tables)[0].endsWith('7') && val(d6, 7, '名号') === 'シロ', d6.tables);
  check('B6-2 LibreOffice でも開ける', libreOpens(f6));

  // ---- 7. 見出しを消した/壊れたファイル → 書かずに理由を知らせる(台帳はそのまま) ----
  const good = await getLedger('good');
  const fN = tmpFile('noheader'); py('edit_ledger.py', good, fN, 'noheader'); await putLedger(fN); await reopen();
  check('B7-1 見出しがないときはホームに理由', (await page.textContent('#ledgerBox')).includes('見出し'), await page.textContent('#ledgerBox'));
  let bN = await ledgerBytes();
  const r7 = await newCase({ date: '2026-12-14', farm: 'E牧場', horse: 'アオ', proc: '骨折' });
  check('B7-2 見出しがないときは書かない', r7.msg.includes('見出し') && (await ledgerBytes()) === bN, r7.msg);
  const broken = fs.readFileSync(good).subarray(0, 3000); const fB = tmpFile('broken'); fs.writeFileSync(fB, broken);
  await putLedger(fB); await reopen();
  check('B7-3 壊れた台帳でもツールは開き、ホームに理由と戻し方', await H.visible(page, 'vHome') && (await page.textContent('#ledgerBox')).includes('台帳のバックアップ'), await page.textContent('#ledgerBox'));
  bN = await ledgerBytes();
  const r7b = await newCase({ date: '2026-12-15', farm: 'E牧場', horse: 'キ', proc: '骨折' });
  check('B7-4 壊れた台帳には書かない(上書きして消さない)', r7b.msg.includes('読めない') && (await ledgerBytes()) === bN, r7b.msg);

  // ---- 8. 台帳がない状態で、手で作ったフォルダも含めて「そろえる」 ----
  await page.evaluate(async (R) => {
    await window.__rm(`${R}/手術記録台帳.xlsx`);
    await window.__dir(`${R}/2026年度/20261201_F牧場_テツ_検査`);   // 手で作ったフォルダ(区分も詳細もなし)
  }, R);
  await reopen();
  const box8 = await page.textContent('#ledgerBox');
  check('B8-1 台帳がなければ「まだありません」と「そろえる」', box8.includes('まだありません') && box8.includes('台帳をそろえる'), box8);
  await page.click('#btnGoLedger');
  const nPending = await page.$$eval('.lChk', (xs) => xs.length);
  check('B8-2 台帳に入っていない症例が全部出る', nPending === 9, nPending);
  await page.uncheck('.lChk[data-i="0"]');
  await H.clickAndWait(page, '#btnLedgerWrite');
  check('B8-3 チェックしたものだけで台帳を作る', (await H.msg(page)).includes('作って、8 行'), await H.msg(page));
  check('B8-4 チェックしなかった1件はまだ残る', (await page.$$eval('.lChk', (xs) => xs.length)) === 1);
  const d8 = dump(await getLedger('rebuilt'));
  const horses = Object.values(d8.rows).map((x) => x['名号'] && x['名号'].v);
  check('B8-5 手で作ったフォルダの症例も入る(フォルダ名から)', horses.includes('テツ'), horses);
  check('B8-6 詳細を入れた症例は詳細も入る', Object.values(d8.rows).some((x) => x['名号'] && x['名号'].v === 'ハナの2025' && x['病名'] && x['病名'].v === '右前 OCD'), d8.rows);
  // 同じ症例を2回書こうとしても二重にならない
  const again = await page.evaluate(async () => { const c = TEST_HOOKS.state.cases.find((x) => x.horse === 'テツ'); return (await TEST_HOOKS.ledger.writeLedger([TEST_HOOKS.ledger.ledgerRowOf(c)])).added; });
  check('B8-7 すでに台帳にある症例は二重に書かない', again === 0, again);
  await page.click('#btnLedgerBack');

  // ---- 9. 開き直し・file:// をネットなしで ----
  await ctx.setOffline(false); await page.reload(); await ctx.setOffline(true); await H.installOpfs(page);   // ページの読み込みだけはテスト用サーバーから
  await page.waitForFunction(() => !document.getElementById('vHome').hidden);
  check('B9-1 開き直しても台帳の行数が出る', (await page.textContent('#ledgerBox')).includes('症例 8 行'), await page.textContent('#ledgerBox'));
  await page.click('#btnGoNew');
  check('B9-2 入力欄の候補に台帳の値(麻酔方法)', (await page.innerHTML('#dlAnesthesia')).includes('吸入麻酔') && (await page.innerHTML('#dlSex')).includes('セン'));
  await page.screenshot({ path: path.join(work, 'new_case_form.png'), fullPage: true });
  await page.click('#btnNewCancel');
  await page.screenshot({ path: path.join(work, 'home_with_ledger.png'), fullPage: true });

  // ---- 10. 壊しにいく:書いた後の確認で食い違い/Excel に足した行を消された/控えがたまる/長すぎる文 ----
  const b10 = await ledgerBytes();
  await page.evaluate(() => { TEST_HOOKS.ledger.flags.failAfterWrite = true; });
  const r10 = await newCase({ date: '2026-12-16', farm: 'G牧場', horse: 'モモ', proc: '骨折' });
  check('B10-1 書いた後の確認で食い違ったら、書く前に戻して知らせる', r10.msg.includes('書く前の状態に戻しました') && (await ledgerBytes()) === b10, r10.msg);
  const fOld = tmpFile('older'); fs.writeFileSync(fOld, Buffer.from(b10.split(',').map(Number)));
  await page.click('#btnGoLedger'); await H.clickAndWait(page, '#btnLedgerWrite'); await page.click('#btnLedgerBack');
  const pendBefore = (await page.textContent('#ledgerBox')).match(/(\d+) 件あります/);
  await putLedger(f1); await reopen();   // Excel で古い版を保存して、ツールが足した行が消えた場合のかわり
  const pendAfter = (await page.textContent('#ledgerBox')).match(/(\d+) 件あります/);
  check('B10-2 足した行が消されても「台帳に入っていない症例」として出る(そろえれば戻る)', pendAfter && Number(pendAfter[1]) === 10 - 1 && !pendBefore, { pendBefore, pendAfter });
  await page.evaluate(async (R) => {
    for (let m = 1; m <= 3; m++) for (let d = 1; d <= 15; d++) {
      const name = `手術記録台帳_2026${String(8 + m).padStart(2, '0')}${String(d).padStart(2, '0')}-0900${String(d).padStart(2, '0')}.xlsx`;
      await window.__write(`${R}/_ツールの記録/台帳のバックアップ/${name}`, [1]);
    }
    await window.__write(`${R}/_ツールの記録/台帳のバックアップ/自分で残したメモ.xlsx`, [1]);
  }, R);
  const nBefore = Object.keys(await page.evaluate((R) => window.__tree(`${R}/_ツールの記録/台帳のバックアップ`), R)).length;
  const long = 'あ'.repeat(40000);
  await page.evaluate(async (long) => { const c = TEST_HOOKS.state.cases.find((x) => x.horse === 'モモ'); const row = { ...TEST_HOOKS.ledger.ledgerRowOf(c), before: long }; return TEST_HOOKS.ledger.writeLedger([row]); }, long);
  const left = Object.keys(await page.evaluate((R) => window.__tree(`${R}/_ツールの記録/台帳のバックアップ`), R));
  const bk = left.filter((x) => x.startsWith('手術記録台帳_')).sort().reverse();
  const firsts = ['手術記録台帳_20260901-090001.xlsx', '手術記録台帳_20261001-090001.xlsx', '手術記録台帳_20261101-090001.xlsx'];
  check('B10-3 控えは新しい30個+各月の最初の1つだけ残す(自分で置いたファイルは消さない)', nBefore > 45 && bk.length > 30 && bk.slice(30).every((x) => firsts.includes(x))
    && firsts.every((x) => left.includes(x)) && left.includes('自分で残したメモ.xlsx'), { nBefore, kept: bk.length, older: bk.slice(30) });
  const d10 = dump(await getLedger('long_text'));
  const mono = Object.values(d10.rows).find((x) => x['名号'] && x['名号'].v === 'モモ');
  check('B10-4 Excel の上限(32,767文字)を超える文は上限で切る', mono && mono['before comment'] && mono['before comment'].v.length === 32767, mono && mono['before comment'] && mono['before comment'].v.length);

  check('画面にエラーが出ていない', errors.length === 0, errors);
  await browser.close(); server.close();
  process.exit(finish());
})().catch((e) => { console.error(e); process.exit(1); });
