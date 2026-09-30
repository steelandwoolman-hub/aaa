// 使い方: リポジトリ直下で `npm install pptxgenjs && node tools/make_slide_template.js`(雛形を再生成する)
const pptxgen = require('pptxgenjs');
const pres = new pptxgen();
pres.layout = 'LAYOUT_WIDE';
pres.title = '症例発表スライド雛形';
const F = 'Yu Gothic';
const DARK='0B4F5C', TEAL='1C7C87', LIGHT='EAF4F5', AMBER='FFF1D6', AMBERTXT='7A4B00', INK='1F2A2E', MUTE='5B6B70';

const slides = [
 {t:'症例のタイトル', kind:'title'},
 {t:'はじめに', msg:'この症例を報告する理由を1文で',
  ph:['背景:【疾患の概要と、なぜ臨床で困るか】','目的:本症例は【　】の点で【　】と異なり、【　】を示唆する'],
  guide:['背景は2〜3行まで。教科書的な説明は書かない','目的=「この症例の一文」','聴衆の関心(自分の診療に関係する)を最初に示す'],
  note:'【時間:約50秒】まず聴衆が困る場面から入る。最後に「この症例の一文」を読み上げて、何を聞いてほしいかを伝える。'},
 {t:'症例概要・初診時所見', msg:'誰に何が起き、初診で何が分かったか',
  ph:['動物種・品種・年齢・性別・体重','主訴・発症からの経過・既往','(ここに表)主要な検査値。異常値は太字・色で'],
  guide:['名前・飼主・牧場名は書かない','検査値は診断に効くものだけ。単位と基準値を併記','2例報告は症例1・症例2を並列の表に','解釈・診断名は書かない'],
  note:'【時間:約50秒】signalmentと主訴を簡潔に。異常値だけを拾って説明する。診断名はまだ言わない。'},
 {t:'画像・検査所見', msg:'画像が何を示していたか',
  ph:['(ここにX線・超音波・CT・内視鏡などの画像)','矢印+1行の説明'],
  guide:['画像は大きく1〜2枚。多いときはバックアップへ','矢印と凡例を付ける','個体名・IDの焼き込みを消す'],
  note:'【時間:約40秒】画像の見方を先に言い、矢印の位置を示してから所見を述べる。'},
 {t:'診断', msg:'どう診断したか',
  ph:['鑑別リスト:【　】、【　】、【　】','絞り込みの根拠','確定診断の方法:【　】'],
  guide:['鑑別は3〜5個まで','何を根拠に何を除外したかを示す','確定できていなければ「暫定診断」と明記'],
  note:'【時間:約45秒】診断の考え方の流れを説明する。若手が学びを得やすい部分。'},
 {t:'治療', msg:'何をしたか、なぜそうしたか',
  ph:['内科:【薬剤(一般名)・用量mg/kg・経路・回数・期間】','外科:【術式の要点】','選んだ理由'],
  guide:['用量は4点セット(用量・経路・回数・期間)','手技の細部は質疑用のバックアップへ','治療を選んだ理由を一言添える'],
  note:'【時間:約40秒】治療方針を選んだ理由を先に述べる。'},
 {t:'経過・転帰', msg:'時間とともに何が変わり、最終的にどうなったか',
  ph:['(ここに時系列の表またはグラフ)','最終結果:【　】/ 追跡期間:【　】','有害事象・合併症:【　】'],
  guide:['日付は「第〇病日」に統一','不利な転帰(合併症・死亡・安楽死)も省かない','追跡期間を明記。不明なら「不明」','解釈は考察で述べる'],
  note:'【時間:約55秒】主要な変化点を3つ以内に絞り、最後に転帰を正直に述べる。追跡期間の限界も添える。'},
 {t:'考察', msg:'過去の報告と比べて何が言え、何が言えないか',
  ph:['比較:本症例と過去の報告で、似る点・異なる点','教訓:【　】','限界:1例のため一般化はできない'],
  guide:['考察で使う文献は3〜5本に絞る','経過に書いていない新情報は出さない','「有効である」と断定しない(示唆される、と書く)','限界を先に言うと信頼される'],
  note:'【時間:約60秒】比較→教訓→限界の順に。長くなるなら比較を1つに絞る。'},
 {t:'まとめ', msg:'持ち帰ってほしいことは3つ以内',
  ph:['1.【　】','2.【　】','3.【　】'],
  guide:['新しい情報は入れない','文にして、短く言い切る','質疑の間ずっと表示するスライドなので読みやすく'],
  note:'【時間:約35秒】3点を読み上げて「ご清聴ありがとうございました」で終わる。'},
 {t:'参考文献・謝辞', msg:'引用文献と謝辞(質疑用に控える)',
  ph:['1) 著者. 題名. 雑誌名 巻:頁, 年.','2) …','謝辞:【　】'],
  guide:['3〜8本が目安【要確認】','すべて考察で使った文献のみ','書式は学会の要領に従う','手技の詳細など、質疑用のバックアップは11枚目以降へ'],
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
    s.addText('COI:【なし / あり】 / 飼主の同意:取得済み / 個体・飼主・牧場が特定される情報は除外済み',{x:0.9,y:6.05,w:11.5,h:0.4,fontFace:F,fontSize:16,color:'CFE7EA',isTextBox:true,margin:0});
    s.addText('雛形:【　】を書き換え、この注記を削除',{x:0.9,y:6.6,w:11.5,h:0.4,fontFace:F,fontSize:14,color:'9CC5CB',isTextBox:true,margin:0});
    s.addNotes('【時間:約15秒】演題名、所属、共同演者を述べ、COIと同意・匿名化を一言で伝える。「本日は、〇〇の1例について報告します。」から始める。');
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

pres.writeFile({fileName:'templates/症例発表スライド雛形.pptx'}).then(()=>console.log('ok'));
