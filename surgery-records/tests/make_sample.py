"""検証用の模擬データ(実データではない)を作る。

使い方: python3 make_sample.py <出力先フォルダ> [年度フォルダ名(省略時 20260415ー20270331)]

実務で起きる汚れを意図的に混ぜている:
- 日本語のフォルダ名・名前の付け方の混在・日付のない名前
- Excel 台帳:タイトル行・結合セル・日付書式・プルダウン・ふりがな付き文字列
- リンク:絶対パス(C:\\…)・相対パス・リンク切れ・HYPERLINK 数式・OneDrive の Web アドレス
- Excel の一時ファイル(~$)・desktop.ini・旧形式 .xls・壊れた .xlsx・Shift-JIS の CSV
- 非常に長いパス・拡張子なしファイル(DICOM 想定)・動画
"""
import datetime
import os
import shutil
import sys

from openpyxl import Workbook
from openpyxl.worksheet.datavalidation import DataValidation

DEFAULT_ROOT = "20260415ー20270331"

# (フォルダ名, 飼主名, 患者名, 術式, 手術日, サブフォルダを作るか)
CASES = [
    ("20260420_サクラ_去勢", "山田太郎", "サクラ", "去勢", datetime.date(2026, 4, 20), True),
    ("20260502_ミドリ_骨折", "佐藤花子", "ミドリ", "骨折整復", datetime.date(2026, 5, 2), True),
    ("20260515_ハナコ_開腹", "鈴木一郎", "ハナコ", "開腹", datetime.date(2026, 5, 15), True),
    ("20260601_コタロウ_去勢", "高橋次郎", "コタロウ", "去勢", datetime.date(2026, 6, 1), True),
    ("20260618_モモ_関節鏡", "田中三郎", "モモ", "関節鏡", datetime.date(2026, 6, 18), True),
    ("2026.07.03 キララ 開腹", "伊藤四郎", "キララ", "開腹", datetime.date(2026, 7, 3), False),
    ("カルテ1234_タロウ", "渡辺五郎", "タロウ", "喉頭形成", datetime.date(2026, 8, 9), False),
    ("20260910_ソラ_去勢", "中村六子", "ソラ", "去勢", datetime.date(2026, 9, 10), True),
]


def write(path, size=10, data=None):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(data if data is not None else os.urandom(size))


def main(out, root_name=DEFAULT_ROOT):
    abs_base = "C:\\Users\\vet\\OneDrive\\デスクトップ\\" + root_name + "\\"
    root = os.path.join(out, root_name)
    if os.path.exists(root):
        shutil.rmtree(root)
    os.makedirs(root)

    # 症例フォルダ
    for name, _, _, _, _, sub in CASES:
        base = os.path.join(root, name)
        if sub:
            for i in range(1, 4):
                write(os.path.join(base, "術前", f"IMG_{1000 + i}.JPG"), 3000)
                write(os.path.join(base, "術後", f"IMG_{2000 + i}.JPG"), 3000)
            write(os.path.join(base, "術中", "MOV_0001.mp4"), 150_000)
            write(os.path.join(base, "X線", "IM0001"), 8000)  # 拡張子なし(DICOM 想定)
        else:
            write(os.path.join(base, "写真1.jpg"), 2500)
            write(os.path.join(base, "麻酔記録.pdf"), 4000)
    # 非常に長いパス
    long_dir = os.path.join(
        root, CASES[0][0], "術後",
        "経過観察の写真(退院後の再診時に飼主さんから送ってもらったもの)",
        "2026年5月分の追加の写真と動画をまとめたフォルダ",
        "飼主さんとのメッセージのやりとりで受け取った画像をそのまま保存したもの(未整理・後で整理する予定)",
        "院長確認用に選んだ写真と学会発表の候補として残しておく写真(スライド作成時に再確認)",
    )
    write(os.path.join(long_dir, "再診時の患部の様子を飼主さんがスマートフォンで撮影した写真その1(明るさ調整前の元の画像).jpg"), 2000)

    # 直下のファイル
    write(os.path.join(root, "desktop.ini"), data=b"[.ShellClassInfo]\r\n")
    write(os.path.join(root, "~$手術台帳2026.xlsx"), 165)
    write(os.path.join(root, "古い台帳.xls"), 5000)
    write(os.path.join(root, "壊れた台帳.xlsx"), data=b"this is not a zip file")
    write(os.path.join(root, "メモ.txt"), data="来年度の準備".encode("utf-8"))
    write(os.path.join(root, "検査一覧.csv"), data="カルテ番号,患者名,検査日\r\n1234,タロウ,2026/08/09\r\n".encode("shift_jis"))

    # Excel 台帳
    wb = Workbook()
    ws = wb.active
    ws.title = "台帳"
    ws["A1"] = "2026年度 手術台帳"
    ws.merge_cells("A1:J1")
    headers = ["No", "手術日", "カルテ番号", "飼主名", "患者名", "品種", "術式", "麻酔時間(分)", "合併症", "フォルダ"]
    ws.append(headers)
    for i, (name, owner, patient, proc, day, _) in enumerate(CASES, start=1):
        ws.append([i, day, f"K{1000 + i}", owner, patient, "サラブレッド", proc, 60 + i * 5, "なし" if i % 3 else "術後出血", "開く"])
        ws.cell(row=ws.max_row, column=2).number_format = "yyyy/m/d"
    # リンク:1〜5 は絶対パス、6 は相対パス、7 は数式、8 は OneDrive Web
    for i, (name, *_rest) in enumerate(CASES, start=1):
        c = ws.cell(row=2 + i, column=10)
        if i <= 5:
            c.hyperlink = abs_base + name
        elif i == 6:
            c.hyperlink = name
        elif i == 7:
            c.value = f'=HYPERLINK("{abs_base}"&"{name}","開く")'
        else:
            c.hyperlink = "https://contoso-my.sharepoint.com/personal/vet_contoso_com/Documents/デスクトップ/" + root_name + "/" + name
    # リンク切れ(フォルダ名を変えた想定)
    ws.append([9, datetime.date(2026, 10, 1), "K1009", "小林七海", "ヒカリ", "サラブレッド", "去勢", 70, "なし", "開く"])
    ws.cell(row=ws.max_row, column=2).number_format = "yyyy/m/d"
    ws.cell(row=ws.max_row, column=10).hyperlink = abs_base + "20261001_ヒカリ_去勢"
    dv = DataValidation(type="list", formula1='"去勢,開腹,骨折整復,関節鏡,喉頭形成"', allow_blank=True)
    ws.add_data_validation(dv)
    dv.add("G3:G500")
    # 時刻・時間の列(Excel は短い時刻を指数表記で保存することがある)
    ws.cell(row=2, column=11, value="麻酔開始")
    ws.cell(row=2, column=12, value="麻酔時間")
    for r in range(3, ws.max_row + 1):
        ws.cell(row=r, column=11, value=0.30694444444444446).number_format = "h:mm"   # 7:22
        ws.cell(row=r, column=12, value=0.0736111111111111 + (r - 3) * 0.01).number_format = "h:mm"  # 1:46〜
    # 月ごとのシート(よくある形)
    for m in ["4月", "5月"]:
        s = wb.create_sheet(m)
        s.append(["日付", "患者名", "術式", "備考"])
        s.append([datetime.date(2026, 4 if m == "4月" else 5, 20), "サクラ", "去勢", ""])
    memo = wb.create_sheet("注意点")
    memo["B2"] = "酸素切れ。"
    memo["C2"] = "長期休養に関しては必ず多めに酸素の注文。酸素注文してもらった際の確認大切。"
    agg = wb.create_sheet("集計")
    agg.append(["術式", "件数"])
    agg.append(["去勢", '=COUNTIF(台帳!G:G,"去勢")'])
    wb.save(os.path.join(root, "手術台帳2026.xlsx"))
    print(root)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else ".", sys.argv[2] if len(sys.argv) > 2 else DEFAULT_ROOT)
