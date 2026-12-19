"""本番そっくりの大きな模擬の年度フォルダ(実データではない。test_rehearsal.js が使う)。診断レポート(2026-12-08、伏せ字)の数字に合わせる。
- 症例フォルダ 167 件(2026-04-03〜12-08)、名前は日付8桁で始まり、後ろの書き方がばらばら
- 3,175 ファイル:XX-0001-0001.jpg 1,446/000001.jpg 574/日付-_…_0001.JPG・MP4 367/00000001.DAT+html 50/そのほか 738
- 入れ子は最大6階層。古い Excel:Sheet1(麻酔記録 17 行)・症例一覧(18 列、約43 行)・メモ
正解(牧場名・名号・手術名)を truth.json に出す。
使い方: python3 make_migration_large.py <出力先>
"""
import datetime
import json
import os
import random
import shutil
import sys

from openpyxl import Workbook

R = random.Random(20261210)
ROOT = "20260401-20270331"
FARMS = ["山本牧場", "北斗ファーム", "日高", "社台", "ノーザン", "岡田牧場", "静内スタッド", "千代田牧場", "下河辺", "グランド牧場",
         "白老ファーム", "坂東牧場", "ヤナガワ牧場", "浦河", "新冠", "桜井牧場", "Kファーム", "上水牧場", "沖田", "ビッグレッドファーム",
         "富田牧場", "三石", "門別牧場", "笠松牧場", "大北牧場"]
HORSES = ["サクラ", "ミドリ", "ハナ", "ソラ", "モモ", "ユキ", "キララ", "ルーシー", "カリン", "ヒカリ", "コハク", "ナナ", "タロウ", "ハヤテ",
          "アオイ", "リン", "マリー", "ジョー", "ケイ", "ルビー", "ダイヤ", "ゴールド", "シルバー", "ミライ", "ユメ", "ノゾミ", "カゼ", "ホシ",
          "ツキ", "ウミ", "ヤマ", "カワ", "モリ", "ハル", "ナツ", "アキ", "フユ", "レイ", "メイ", "ラン", "スズ", "チヨ", "トモ", "ミサキ",
          "アスカ", "ベル", "ピース", "ラッキー", "サニー", "クイーン"]
PROCS = [  # (手術・検査名, 区分, 機器)
    ("関節鏡", "手術", ["arthro", "xray"]), ("右前球節OCD", "手術", ["arthro", "xray"]), ("左後飛節OCD", "手術", ["arthro", "xray"]),
    ("去勢", "手術", ["photo"]), ("喉頭形成", "手術", ["endo"]), ("骨折", "手術", ["xray"]), ("骨折整復", "手術", ["xray", "photo"]),
    ("腹腔鏡", "手術", ["endo"]), ("臍ヘルニア", "手術", ["echo", "photo"]), ("腫瘍切除", "手術", ["photo"]), ("抜歯", "手術", ["xray"]),
    ("開腹", "手術", ["echo", "photo"]), ("屈腱炎", "手術", ["echo"]), ("エコー検査", "検査", ["echo"]), ("X線検査", "検査", ["xray"]),
    ("上気道内視鏡", "検査", ["endo"]), ("跛行検査", "検査", ["xray", "echo"]), ("副鼻腔", "手術", ["xray", "endo"]), ("種子骨", "手術", ["xray", "arthro"]),
    ("創傷縫合", "処置", ["photo"]),
]


def blob(n):
    return bytes(R.randrange(256) for _ in range(n))


def main(out):
    root = os.path.join(out, ROOT)
    if os.path.exists(root):
        shutil.rmtree(root)
    os.makedirs(root)
    start = datetime.date(2026, 4, 3)
    days = sorted(R.sample(range((datetime.date(2026, 12, 8) - start).days + 1), 150))
    dates = [start + datetime.timedelta(d) for d in days]
    dates += R.sample(dates, 17)   # 同じ日に2頭
    dates = sorted(dates)
    dates[0] = start
    dates[-1] = datetime.date(2026, 12, 8)
    cases = []
    used_names = set()
    for i, d in enumerate(dates):
        farm = R.choice(FARMS)
        h = R.choice(HORSES)
        year = ""
        if R.random() < 0.3:   # 当歳・1歳(母名+生年)
            year = R.choice(["2025", "2024", "2026"])
        proc, kubun, devs = R.choice(PROCS)
        cases.append({"date": d, "farm": farm, "horse": h, "year": year, "proc": proc, "kubun": kubun, "devs": devs})

    # 名前の書き方(本人の癖:多くは「日付_牧場_名号_手術」)
    def name_of(c, i):
        d = c["date"].strftime("%Y%m%d")
        y = c["year"]
        r = R.random()
        horse = c["horse"]
        hy = {"": horse, "2025": None}.get(y, None)
        if y:
            style = R.choice(["no", "2", "sp4", "4"])
            hy = {"no": f"{horse}の{y}", "2": f"{horse}{y[2:]}", "sp4": f"{horse} {y}", "4": f"{horse}{y}"}[style]
        f, p = c["farm"], c["proc"]
        if r < 0.50:
            pat, n = "A 日付_牧場_名号_手術", f"{d}_{f}_{hy}_{p}"
        elif r < 0.60:
            pat, n = "B 空白区切り", f"{d} {f} {hy} {p}"
        elif r < 0.68:
            pat, n = "C 牧場なし", f"{d}_{hy}_{p}"
        elif r < 0.73:
            pat, n = "D 牧場が最後", f"{d} {hy} {p} {f}"
        elif r < 0.77:
            pat, n = "E ハイフン", f"{d}-{f}-{hy}-{p}"
        elif r < 0.80:
            pat, n = "F 全角空白", f"{d}　{f}　{hy}　{p}"
        elif r < 0.85:
            extra = R.choice(["2回目", "術後", "再診", "追加"])
            pat, n = "G 後ろに追記", f"{d}_{f}_{hy}_{p}_{extra}"
        elif r < 0.88:
            pat, n = "H 手術名なし", f"{d}_{f}_{hy}"
        elif r < 0.91:
            pat, n = "I 区切りなし", f"{d}{hy}{p}"
        elif r < 0.94:
            hk = "".join(chr(ord(ch) - 0x30A0 + 0xFF60) if False else ch for ch in horse)
            import unicodedata
            table = {"ア": "ｱ", "イ": "ｲ", "ウ": "ｳ", "エ": "ｴ", "オ": "ｵ", "カ": "ｶ", "キ": "ｷ", "ク": "ｸ", "ケ": "ｹ", "コ": "ｺ", "サ": "ｻ", "シ": "ｼ", "ス": "ｽ", "セ": "ｾ", "ソ": "ｿ", "タ": "ﾀ", "チ": "ﾁ", "ツ": "ﾂ", "テ": "ﾃ", "ト": "ﾄ", "ナ": "ﾅ", "ニ": "ﾆ", "ヌ": "ﾇ", "ネ": "ﾈ", "ノ": "ﾉ", "ハ": "ﾊ", "ヒ": "ﾋ", "フ": "ﾌ", "ヘ": "ﾍ", "ホ": "ﾎ", "マ": "ﾏ", "ミ": "ﾐ", "ム": "ﾑ", "メ": "ﾒ", "モ": "ﾓ", "ヤ": "ﾔ", "ユ": "ﾕ", "ヨ": "ﾖ", "ラ": "ﾗ", "リ": "ﾘ", "ル": "ﾙ", "レ": "ﾚ", "ロ": "ﾛ", "ワ": "ﾜ", "ン": "ﾝ", "ー": "ｰ", "ド": "ﾄﾞ", "ダ": "ﾀﾞ", "ジ": "ｼﾞ", "ゴ": "ｺﾞ", "ベ": "ﾍﾞ", "ビ": "ﾋﾞ", "ピ": "ﾋﾟ", "ズ": "ｽﾞ", "ョ": "ｮ", "ッ": "ｯ", "ィ": "ｨ", "ー": "ｰ"}
            hk = "".join(table.get(ch, ch) for ch in horse)
            if not y:
                pat, n = "J 半角カナ", f"{d}_{f}_{hk}_{p}"
            else:
                pat, n = "A 日付_牧場_名号_手術", f"{d}_{f}_{hy}_{p}"
        elif r < 0.97:
            pat, n = "K 日付が点区切り", f"{c['date']:%Y.%m.%d} {f} {hy} {p}"
        else:
            pat, n = "L 名号_手術_牧場", f"{d}_{hy}_{p}_{f}"
        while n in used_names:
            n += "_2"
        used_names.add(n)
        return pat, n

    # ファイルの割り当て(全体の数を診断に合わせる)
    target = {"xray": 1446, "echo": 574, "arthro": 367, "endo": 50, "other": 738}
    have = {k: [] for k in target}
    for i, c in enumerate(cases):
        for dv in c["devs"]:
            if dv == "photo":
                continue
            have[dv].append(i)
    alloc = {}
    have["endo"] = R.sample(have["endo"], min(5, len(have["endo"])))   # 内視鏡の書き出しは数件(1件に10ファイルほど)
    for dv, idx in have.items():
        if dv == "other":
            continue
        if not idx:
            continue
        per = [1] * len(idx)
        rest = target[dv] - len(idx)
        for _ in range(rest):
            per[R.randrange(len(idx))] += 1
        for i, n in zip(idx, per):
            alloc.setdefault(i, {})[dv] = n
    # そのほか(スマホ写真・動画・書類)
    for _ in range(target["other"]):
        i = R.randrange(len(cases))
        alloc.setdefault(i, {}).setdefault("other", 0)
        alloc[i]["other"] += 1

    truth = []
    xr = 0
    total = 0
    for i, c in enumerate(cases):
        pat, name = name_of(c, i)
        c["name"] = name
        c["pat"] = pat
        base = os.path.join(root, name)
        os.makedirs(base, exist_ok=True)
        d8 = c["date"].strftime("%Y%m%d")
        a = alloc.get(i, {})
        files = []
        mixed_usb = R.random() < 0.06   # USB の中身をまるごと入れた(X線とエコーが同じ親の下)
        for dv, n in a.items():
            if dv == "xray":
                xr += 1
                style = R.random()
                for k in range(n):
                    fn = f"XX-{xr:04d}-{k + 1:04d}.jpg"
                    if style < 0.15:
                        rel = [fn]   # 症例フォルダの直下
                    elif style < 0.6:
                        rel = ["EXPORT", d8, "ST0001", f"SE{k % 3 + 1:04d}", fn]   # 6階層
                    else:
                        rel = ["X線" if R.random() < 0.5 else "レントゲン", fn]
                    if mixed_usb and len(rel) > 1:
                        rel = ["USB"] + rel
                    files.append((rel, 900 + R.randrange(400)))
            elif dv == "echo":
                sub = R.choice([["エコー"], ["US", d8], ["検査1"], []])
                if mixed_usb:
                    sub = ["USB"] + (sub or ["ECHO"])
                for k in range(n):
                    files.append((sub + [f"{k + 1:06d}.jpg"], 700 + R.randrange(300)))
            elif dv == "arthro":
                for k in range(n):
                    ext = "MP4" if k % 4 == 3 else "JPG"
                    files.append((["DCIM", "100ARTHR", f"{d8}-_ABC_{d8}_ARTHRO-_L-R_{k + 1:04d}.{ext}"], 800 + R.randrange(500)))
            elif dv == "endo":
                atroot = R.random() < 0.4
                pre = [] if atroot else ["ENDO"]
                files.append((pre + ["index.html"], 300))
                for k in range(n - 1):
                    files.append((pre + ["DATA", f"{k + 1:08d}.DAT"], 500 + R.randrange(200)))
            elif dv == "other":
                for k in range(n):
                    kind = R.random()
                    if kind < 0.55:
                        fn = f"IMG_{R.randrange(10000):04d}.JPG"
                    elif kind < 0.65:
                        fn = f"IMG_{R.randrange(10000):04d}.HEIC"
                    elif kind < 0.72:
                        fn = f"IMG_{R.randrange(10000):04d}.MOV"
                    elif kind < 0.80:
                        fn = f"LINE_ALBUM_{d8}_{R.randrange(100):02d}.jpg"
                    elif kind < 0.86:
                        fn = R.choice(["麻酔記録.pdf", "同意書.pdf", "検査結果.pdf", "見積書.xlsx", "紹介状.docx"])
                    elif kind < 0.92:
                        fn = f"スクリーンショット 2026-{c['date'].month:02d}-{c['date'].day:02d} {R.randrange(240000):06d}.png"
                    else:
                        fn = f"写真{R.randrange(1, 30)}.jpg"
                    files.append(([fn] if R.random() < 0.8 else ["写真", fn], 400 + R.randrange(600)))
        seen = set()
        for rel, size in files:
            p = os.path.join(base, *rel)
            if p.lower() in seen:   # 同じ名前は1つだけ(実際のフォルダでも1つ)
                continue
            seen.add(p.lower())
            os.makedirs(os.path.dirname(p), exist_ok=True)
            with open(p, "wb") as fh:
                fh.write(blob(size))
            total += 1
        horse_true = f"{c['horse']}の{c['year']}" if c["year"] else c["horse"]
        truth.append({"old": name, "pat": pat, "iso": c["date"].isoformat(), "farm": c["farm"], "horse": horse_true, "proc": c["proc"], "kubun": c["kubun"]})

    # 直下のファイル
    with open(os.path.join(root, "desktop.ini"), "wb") as fh:
        fh.write(b"[.ShellClassInfo]\r\n")

    # 古い Excel
    wb = Workbook()
    s1 = wb.active
    s1.title = "Sheet1"
    s1.append(["日付", "名号"] + [f"項目{k}" for k in range(3, 75)])
    for c in cases[:17]:
        s1.append([c["date"], c["horse"]] + ["" for _ in range(72)])
    ws = wb.create_sheet("症例一覧")
    ws.append(["No", "年月日", "担当獣医", "牧場名", "名号", "年齢", "年齢(単位)", "性別", "体重", "家畜種類", "病名", "手術",
               "執刀医", "麻酔医", "麻酔方法", "before comment", "after comment", "反省点"])
    picked = sorted(R.sample(range(len(cases)), 41), key=lambda k: cases[k]["date"])
    no = 0
    ledger = []
    for k in picked:
        c = cases[k]
        no += 1
        dv = c["date"] if R.random() < 0.85 else c["date"].strftime("%Y/%-m/%-d")
        horse = f"{c['horse']}の{c['year']}" if c["year"] else c["horse"]
        farm = c["farm"] if R.random() < 0.85 else c["farm"].replace("牧場", "")   # 台帳では「牧場」を省くことも
        w = R.choice([450, 480, "約500kg", None, 420])
        ws.append([no, dv, R.choice(["山田", "鈴木"]), farm, horse, R.choice([0, 1, 2, 3, 5]), "歳", R.choice(["牡", "牝", "セン"]), w,
                   "サラブレッド", "", c["proc"], "山田", "佐藤", "吸入麻酔", "", R.choice(["", "経過良好", "抜糸10日後"]), ""])
        ledger.append(c["name"])
    # フォルダのない行2つ・日付の書き間違い1つ
    ws.append([no + 1, datetime.date(2026, 7, 7), "山田", "東牧場", "ハヤテ", 5, "歳", "セン", 500, "サラブレッド", "疝痛", "開腹", "山田", "佐藤", "吸入麻酔", "", "", ""])
    ws.append([no + 2, datetime.date(2026, 9, 1), "鈴木", "西牧場", "ノゾミ", 2, "歳", "牝", 430, "サラブレッド", "", "去勢", "鈴木", "", "静脈麻酔", "", "", ""])
    for r in range(2, ws.max_row + 1):
        if isinstance(ws.cell(row=r, column=2).value, datetime.date):
            ws.cell(row=r, column=2).number_format = "yyyy/m/d"
    memo = wb.create_sheet("注意点")
    memo["B2"] = "酸素の注文"
    wb.save(os.path.join(root, "20260401－20270331.xlsx"))
    with open(os.path.join(out, "truth.json"), "w", encoding="utf-8") as fh:
        json.dump({"cases": truth, "ledger": ledger}, fh, ensure_ascii=False, indent=1)
    pats = {}
    for t in truth:
        pats[t["pat"]] = pats.get(t["pat"], 0) + 1
    print(len(cases), "cases", total, "files", sorted(pats.items()))


if __name__ == "__main__":
    main(sys.argv[1])
