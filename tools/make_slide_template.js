// 使い方: リポジトリ直下で `npm install pptxgenjs && node tools/make_slide_template.js`(雛形を再生成する)
const pptxgen = require('pptxgenjs');
const pres = new pptxgen();
pres.layout = 'LAYOUT_WIDE';
pres.title = '症例発表スライド雛形';
const F = 'Yu Gothic';
const DARK='0B4F5C', TEAL='1C7C87', LIGHT='EAF4F5', AMBER='FFF1D6', AMBERTXT='7A4B00', INK='1F2A2E', MUTE='5B6B70';

const slides = [
 {t:'症例のタイトル', kind:'title'},
 {t:'COI・倫理', msg:'利益相反の有無と、同意・匿名化を明示する',
  ph:['COI:申告すべき事項は【なし / あり】','飼主(管理者)の同意:取得済み','個体・飼主・牧場が特定される情報は除外済み'],
  guide:['学会の様式に従って記載【要確認】','同意は口頭・書面のどちらでも、記録を残す','画像内の氏名・IDも消す'],
  note:'【時間:約10秒】COIと倫理を読み上げる。学会の様式があればそれに従う。'},
 {t:'はじめに', msg:'この症例を報告する理由を1文で',
  ph:['背景:【疾患の概要と、なぜ臨床で困るか】','目的:本症例は【　】の点で【　】と異なり、【　】を示唆する'],
  guide:['背景は2〜3行まで。教科書的な説明は書かない','目的=「この症例の一文」','聴衆の関心(自分の診療に関係する)を最初に示す'],
  note:'【時間:約1分】まず聴衆が困る場面から入る。最後に「この症例の一文」を読み上げて、何を聞いてほしいかを伝える。'},
 {t:'症例概要', msg:'誰に、何が起きたか',
  ph:['動物種・品種・年齢・性別・体重','主訴・発症からの経過','既往歴・ワクチン・飼育環境'],
  guide:['名前・飼主・牧場名は書かない','馬・産業動物は用途や飼養形態(群)も','事実のみ。解釈は書かない'],
  note:'【時間:約40秒】signalmentを読み上げ、主訴と経過を簡潔に。診断名はまだ言わない。'},
 {t:'初診時所見', msg:'初診時に分かったことは何か',
  ph:['(ここに表)身体検査・血液検査など','異常値は太字か色で示し、単位と基準値を併記'],
  guide:['表は主要項目に絞る(全項目は載せない)','解釈・診断名は書かない','数値はカルテと照合済みか確認'],
  note:'【時間:約40秒】異常値だけを拾って説明する。全部は読まない。'},
 {t:'画像・検査所見', msg:'画像が何を示していたか',
  ph:['(ここにX線・超音波・CT・内視鏡などの画像)','矢印+1行の説明'],
  guide:['画像は大きく1〜2枚。多いときは分ける','矢印と凡例を付ける','個体名・IDの焼き込みを消す'],
  note:'【時間:約40秒】画像の見方を先に言い、矢印の位置を示してから所見を述べる。'},
 {t:'診断', msg:'どう診断したか',
  ph:['鑑別リスト:【　】、【　】、【　】','絞り込みの根拠','確定診断の方法:【　】'],
  guide:['鑑別は3〜5個まで','何を根拠に何を除外したかを示す','確定できていなければ「暫定診断」と明記'],
  note:'【時間:約1分】診断の考え方の流れを説明する。若手が学びを得やすい部分。'},
 {t:'治療', msg:'何をしたか、なぜそうしたか',
  ph:['内科:【薬剤(一般名)・用量mg/kg・経路・回数・期間】','外科:【術式の要点】','変更した点と理由'],
  guide:['用量は4点セット(用量・経路・回数・期間)','手技の細部は必要なときだけ別スライド','治療を選んだ理由を一言添える'],
  note:'【時間:約50秒】治療方針を選んだ理由を先に述べる。'},
 {t:'経過', msg:'時間とともに何が変わったか',
  ph:['(ここに時系列の表またはグラフ)','検査値の推移は折れ線グラフ'],
  guide:['日付は「第〇病日」に統一','治療のタイミングをグラフに印す','解釈は考察で述べる'],
  note:'【時間:約50秒】主要な変化点を3つ以内に絞る。'},
 {t:'転帰', msg:'最終的にどうなったか',
  ph:['最終結果:【　】','追跡期間:【　】','有害事象・合併症:【　】'],
  guide:['不利な転帰(合併症・死亡・安楽死)も省かない','追跡期間を明記。不明なら「不明」','飼主の評価があれば一言'],
  note:'【時間:約30秒】結果を正直に。追跡期間の限界も述べる。'},
 {t:'考察① 文献との比較', msg:'過去の報告と、何が同じで何が違うか',
  ph:['(ここに比較表)本症例 / 過去の報告','似ている点 / 異なる点'],
  guide:['考察で使う文献は3〜5本に絞る','経過に書いていない新情報は出さない','違いを説明できる仮説を1つ'],
  note:'【時間:約1分10秒】比較表で示し、違いの理由を述べる。'},
 {t:'考察② 教訓と限界', msg:'この症例から、明日何が言えるか',
  ph:['教訓:【　】','限界:1例のため一般化はできない','今後の課題:【　】'],
  guide:['「有効である」と断定しない(示唆される、と書く)','限界を先に言うと信頼される','課題は1〜2個'],
  note:'【時間:約1分10秒】教訓と限界をセットで。'},
 {t:'まとめ', msg:'持ち帰ってほしいことは3つ以内',
  ph:['1.【　】','2.【　】','3.【　】'],
  guide:['新しい情報は入れない','文にして、短く言い切る','質疑の間ずっと表示するスライドなので読みやすく'],
  note:'【時間:約40秒】3点を読み上げて終わる。'},
 {t:'参考文献・謝辞', msg:'引用文献と謝辞',
  ph:['1) 著者. 題名. 雑誌名 巻:頁, 年.','2) …','謝辞:【　】'],
  guide:['3〜8本が目安【要確認】','すべて考察で使った文献のみ','書式は学会の要領に従う'],
  note:'【時間:なし(質疑用に表示)】質疑で聞かれそうな文献は手元にメモしておく。'},
];

function guideBox(s, items){
  const x=8.45,y=2.05,w=4.4,h=4.75;
  s.addShape(pres.shapes.ROUNDED_RECTANGLE,{x,y,w,h,fill:{color:AMBER},line:{color:AMBER},rectRadius:0.15});
  s.addText('ここに書くこと(発表前に削除)',{x:x+0.2,y:y+0.15,w:w-0.4,h:0.45,fontFace:F,fontSize:16,bold:true,color:AMBERTXT,isTextBox:true,margin:0});
  s.addText(items.map((t,i)=>({text:t,options:{bullet:true,breakLine:i<items.length-1,paraSpaceAfter:8}})),
    {x:x+0.2,y:y+0.7,w:w-0.4,h:h-0.85,fontFace:F,fontSize:16,color:INK,valign:'top',isTextBox:true,margin:0});
}

slides.forEach((d,i)=>{
  const s = pres.addSlide();
  if(d.kind==='title'){
    s.background={color:DARK};
    s.addText('【演題名】',{x:0.9,y:1.4,w:11.5,h:1.7,fontFace:F,fontSize:54,bold:true,color:'FFFFFF',valign:'middle',isTextBox:true,margin:0});
    s.addText('【動物種】における【疾患名・所見】の【1例 / 2例】',{x:0.9,y:3.2,w:11.5,h:0.7,fontFace:F,fontSize:24,color:'CFE7EA',isTextBox:true,margin:0});
    s.addText('【発表者】(所属)/ 共同演者:【　】\n【学会名】 【日付】',{x:0.9,y:4.8,w:11.5,h:1.2,fontFace:F,fontSize:22,color:'FFFFFF',isTextBox:true,margin:0});
    s.addText('雛形:【　】を書き換え、この注記を削除',{x:0.9,y:6.5,w:11.5,h:0.4,fontFace:F,fontSize:14,color:'9CC5CB',isTextBox:true,margin:0});
    s.addNotes('【時間:約10秒】演題名、所属、共同演者を述べる。「本日は、〇〇の1例について報告します。」から始める。');
    return;
  }
  s.background={color:'FFFFFF'};
  s.addText(d.t,{x:0.65,y:0.4,w:12,h:0.9,fontFace:F,fontSize:40,bold:true,color:DARK,valign:'middle',isTextBox:true,margin:0});
  s.addText('言いたいこと:'+d.msg,{x:0.65,y:1.35,w:12,h:0.55,fontFace:F,fontSize:22,color:TEAL,isTextBox:true,margin:0});
  s.addShape(pres.shapes.ROUNDED_RECTANGLE,{x:0.65,y:2.05,w:7.5,h:4.75,fill:{color:LIGHT},line:{color:'B7D6DA',dashType:'dash',width:1},rectRadius:0.15});
  s.addText(d.ph.map((t,k)=>({text:t,options:{bullet:true,breakLine:k<d.ph.length-1,paraSpaceAfter:12}})),
    {x:0.95,y:2.35,w:6.9,h:4.15,fontFace:F,fontSize:24,color:INK,valign:'top',isTextBox:true,margin:0});
  guideBox(s,d.guide);
  s.addText(String(i+1),{x:12.0,y:6.95,w:0.7,h:0.35,fontFace:F,fontSize:14,color:MUTE,align:'right',isTextBox:true,margin:0});
  s.addNotes(d.note);
});

// closing / Q&A
const q = pres.addSlide(); q.background={color:DARK};
q.addText('ご清聴ありがとうございました',{x:0.9,y:2.2,w:11.5,h:1.3,fontFace:F,fontSize:48,bold:true,color:'FFFFFF',isTextBox:true,margin:0});
q.addText('ご質問をお待ちしています(質疑用にまとめスライドを併記してもよい)',{x:0.9,y:3.7,w:11.5,h:0.6,fontFace:F,fontSize:22,color:'CFE7EA',isTextBox:true,margin:0});
q.addNotes('想定質問:①なぜその診断・治療を選んだか ②他の選択肢は ③予後・再発は。答え方は「結論→理由→限界」。');
pres.writeFile({fileName:'templates/症例発表スライド雛形.pptx'}).then(()=>console.log('ok'));
