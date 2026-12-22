"""段階C(前の年度フォルダを移す)の検証用の模擬データ(実データではない)を作る。

使い方: python3 make_migration_sample.py <出力先フォルダ>
→ <出力先>/20260401-20270331/ を作る(前にあれば作り直す)

実際の診断結果(2026-12-08)で見えた形をまねている:
- 症例フォルダ名は日付で始まるが、区切り・並び順・半角カナ・生年の書き方がばらばら。日付のない名前、症例でないフォルダも混ざる
- 中は機器の書き出しがそのまま入れ子(X線 EXPORT\\日付\\A・B と DICOMDIR、関節鏡 DCIM\\100…、内視鏡 DAT+html、エコー 000001.jpg)
- 台帳 20260401－20270331.xlsx:「Sheet1」(麻酔記録)・「症例一覧」(18列。年月日が日付と文字の混在、体重が数と文字の混在)・メモのシート
"""
import datetime
import os
import shutil
import sys

from openpyxl import Workbook

ROOT = "20260401-20270331"


def put(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(data)


def blob(seed, size):
    return bytes((seed * 31 + i * 7) % 256 for i in range(size))


def main(out):
    root = os.path.join(out, ROOT)
    if os.path.exists(root):
        shutil.rmtree(root)
    os.makedirs(root)
    j = lambda *p: os.path.join(root, *p)

    # 1. 台帳あり・X線(A・B に同じ名前で中身が違うファイル)+関節鏡
    c = "20260403_テスト牧場_サクラ_右前OCD"
    put(j(c, "EXPORT", "20260403", "A", "IM-0001-0001.jpg"), blob(1, 1000))
    put(j(c, "EXPORT", "20260403", "A", "IM-0001-0002.jpg"), blob(2, 1100))
    put(j(c, "EXPORT", "20260403", "B", "IM-0001-0001.jpg"), blob(3, 1200))
    put(j(c, "EXPORT", "20260403", "B", "IM-0001-0002.jpg"), blob(4, 1300))
    put(j(c, "DCIM", "100ARTHR", "20260403-_ABC_20260403_ARTHRO-_L-R_0001.JPG"), blob(5, 900))
    put(j(c, "DCIM", "100ARTHR", "20260403-_ABC_20260403_ARTHRO-_L-R_0002.JPG"), blob(6, 950))
    put(j(c, "DCIM", "100ARTHR", "20260403-_ABC_20260403_ARTHRO-_L-R_0001.MP4"), blob(7, 2 * 1024 * 1024))
    put(j(c, "EXPORT", "DICOMDIR"), blob(8, 210))          # 書き出しの目次(拡張子なし)。X線のファイルと離さない
    put(j(c, "EXPORT", "README.TXT"), b"X-ray export")     # 書き出しの中の文字ファイル。X線のほうに入る
    # 2. 並び順が違う・空白区切り・台帳の年月日が文字
    c = "20260410 ミドリ 去勢 北野ファーム"
    for i in range(1, 5):
        put(j(c, "検査1", f"{i:06d}.jpg"), blob(10 + i, 800 + i))
    put(j(c, "検査1", "所見.txt"), "エコー所見".encode("utf-8"))   # エコーの書き出しの中の文字ファイル
    # 3. 生年つき・牧場名なし(台帳から牧場名が入る)
    c = "20260415-ハナの2025-関節鏡"
    put(j(c, "DCIM", "101ARTHR", "20260415-_ABC_20260415_ARTHRO-_L-R_0001.JPG"), blob(20, 700))
    put(j(c, "DCIM", "101ARTHR", "20260415-_ABC_20260415_ARTHRO-_L-R_0002.JPG"), blob(21, 710))
    put(j(c, "DCIM", "101ARTHR", "20260415-_ABC_20260415_ARTHRO-_L-R_0001.MP4"), blob(22, 5000))
    # 4. 区切りなし(台帳の名号で見分ける)
    c = "20260420ソラ26喉頭"
    put(j(c, "IM-0003-0001.jpg"), blob(30, 600))
    # 5. 台帳なし・X線+スマホ写真+書類(症例フォルダの直下)
    c = "20260502_ユキ_骨折_C牧場"
    put(j(c, "IM-0002-0001.jpg"), blob(40, 640))
    put(j(c, "IM-0002-0002.jpg"), blob(41, 650))
    put(j(c, "IMG_1234.JPG"), blob(42, 500))
    put(j(c, "麻酔記録.pdf"), blob(43, 400))
    put(j(c, "経過.txt"), "経過メモ".encode("utf-8"))           # 症例フォルダの直下の文字ファイル。選んだ「書類」に入る
    # 6. 同じ日にもう1頭・内視鏡(DAT と html。並びを崩さないこと)
    c = "20260502_モモ_腹腔鏡"
    put(j(c, "ENDO", "index.html"), "<html><body>内視鏡</body></html>".encode("utf-8"))
    for i in range(1, 4):
        put(j(c, "ENDO", "DATA", f"{i:08d}.DAT"), blob(50 + i, 300 + i))
    # 6b. 内視鏡の書き出しを症例フォルダの直下に置いたもの(index.html と DATA\ を離さない)
    c = "20260705_ナナ_胃内視鏡"
    put(j(c, "index.html"), "<html><body>内視鏡</body></html>".encode("utf-8"))
    for i in range(1, 4):
        put(j(c, "DATA", f"{i:08d}.DAT"), blob(140 + i, 310 + i))
    # 7. 点区切りの日付
    c = "2026.06.03 キララ 開腹"
    put(j(c, "写真1.jpg"), blob(60, 450))
    put(j(c, "写真2.jpg"), blob(61, 460))
    # 8. 日付のない名前(ファイルの日付を使う)
    c = "カルテ1234_タロウ"
    put(j(c, "IMG_0001.JPG"), blob(70, 480))
    t = datetime.datetime(2026, 8, 9, 12, 0).timestamp()
    os.utime(j(c, "IMG_0001.JPG"), (t, t))
    # 8b. 決まりの並び(日付 牧場名 名号 手術名)で、牧場名が「〇〇牧場」でないもの(古い台帳にない症例の多く)
    put(j("20260812_社台_ヒカリ_関節鏡", "IM-0011-0001.jpg"), blob(150, 580))
    put(j("20260815 田中 コハク 25 喉頭エコー検査", "IM-0012-0001.jpg"), blob(151, 590))   # 生年が別の言葉・検査
    # 9. 症例ではないフォルダ
    put(j("書類テンプレート", "同意書.docx"), blob(80, 333))
    # 10. 同じ症例のフォルダが2つ(名前の区切りだけ違う)
    put(j("20260910_ソラ_去勢", "IM-0004-0001.jpg"), blob(90, 520))
    put(j("20260910 ソラ 去勢", "IM-0004-0002.jpg"), blob(91, 530))
    # 11. 手術記録フォルダにすでにある症例(お試しで取り込んだもの)と同じ症例
    put(j("20261001_サクラ_関節鏡", "IM-0005-0001.jpg"), blob(100, 540))
    # 12. 「ー」を含む名号・台帳の手術名が詳しい
    c = "20261105_ルーシー_腱"
    put(j(c, "DCIM", "102ARTHR", "20261105-_ABC_20261105_ARTHRO-_L-R_0001.MP4"), blob(110, 4000))
    # 13. 半角カナ
    put(j("20261120_ｶﾘﾝ_去勢", "IM-0006-0001.jpg"), blob(120, 560))
    # 14. 名前が長すぎる
    put(j("20260601_シロ_関節鏡" + "A" * 90, "IM-0007-0001.jpg"), blob(130, 570))   # 新しい名前が100文字を超える

    # 直下のファイル(移さない)
    put(j("desktop.ini"), b"[.ShellClassInfo]\r\n")
    put(j("~$20260401－20270331.xlsx"), b"lock")
    put(j("メモ.txt"), "来年度の準備".encode("utf-8"))

    # 台帳
    wb = Workbook()
    s1 = wb.active
    s1.title = "Sheet1"
    s1.append(["日付", "名号", "麻酔薬", "導入", "維持"])
    s1.append([datetime.date(2026, 4, 3), "サクラ", "ケタミン", "7:20", "1:30"])
    ws = wb.create_sheet("症例一覧")
    head = ["No", "年月日", "担当獣医", "牧場名", "名号", "年齢", "年齢(単位)", "性別", "体重", "家畜種類", "病名", "手術",
            "執刀医", "麻酔医", "麻酔方法", "before comment", "after comment", "反省点"]
    ws.append(head)
    rows = [
        [1, datetime.date(2026, 4, 3), "山田", "テスト牧場", "サクラ", 2, "歳", "牝", 450, "サラブレッド", "右前 OCD", "関節鏡(右前OCD)", "山田", "佐藤", "吸入麻酔", "跛行2/5", "経過良好", "止血に時間"],
        [2, "2026/4/10", "山田", "北野ファーム", "ミドリ", 1, "歳", "牡", "約480kg", "サラブレッド", "", "去勢", "山田", "", "静脈麻酔", "", "", ""],
        [3, datetime.date(2026, 4, 15), "鈴木", "南牧場", "ハナの2025", 1, "歳", "牝", 380, "サラブレッド", "", "関節鏡", "鈴木", "佐藤", "吸入麻酔", "", "", ""],
        [4, datetime.date(2026, 4, 20), "山田", "西牧場", "ソラ", 0, "歳", "牡", None, "サラブレッド", "喉頭片麻痺", "喉頭形成", "山田", "佐藤", "吸入麻酔", "", "抜糸10日後", ""],
        [5, datetime.date(2026, 7, 7), "山田", "東牧場", "ハヤテ", 5, "歳", "セン", 500, "サラブレッド", "疝痛", "開腹", "山田", "佐藤", "吸入麻酔", "", "", ""],
        [6, datetime.date(2026, 11, 5), "鈴木", "東牧場", "ルーシー", 3, "歳", "牝", 470, "サラブレッド", "屈腱炎", "屈腱炎手術", "鈴木", "", "吸入麻酔", "", "", ""],
        [7, datetime.date(2026, 11, 20), "山田", "南牧場", "カリン", 1, "歳", "牡", 400, "サラブレッド", "", "去勢", "山田", "", "静脈麻酔", "", "", ""],
    ]
    for r in rows:
        ws.append(r)
    for r in range(2, ws.max_row + 1):
        if isinstance(ws.cell(row=r, column=2).value, datetime.date):
            ws.cell(row=r, column=2).number_format = "yyyy/m/d"
    memo = wb.create_sheet("注意点")
    memo["B2"] = "酸素の注文を忘れない"
    wb.save(j("20260401－20270331.xlsx"))
    print(root)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else ".")
