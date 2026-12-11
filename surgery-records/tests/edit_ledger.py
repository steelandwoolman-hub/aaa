"""Excel で台帳を手で編集したような状態を作る(テスト用)。
使い方: python3 edit_ledger.py <元のxlsx> <出力xlsx> <user|template|table|noheader>
"""
import sys

import openpyxl
from openpyxl.styles import PatternFill
from openpyxl.worksheet.table import Table


def col_of(ws, name):
    for c in ws[1]:
        if c.value == name:
            return c.column
    raise SystemExit(f'見出し {name} がない')


def main(src, dst, mode):
    wb = openpyxl.load_workbook(src)
    ws = wb['症例一覧']
    last = max(c.row for row in ws.iter_rows() for c in row if c.value is not None)   # 値のある最後の行
    if mode == 'user':
        # 術後のコメントを書く/2行目と3行目の値を入れ替える(並べ替えのかわり)/列を足す/数式/別のシート
        ws.cell(row=2, column=col_of(ws, 'after comment'), value='経過良好。抜糸 12/22')
        ws.cell(row=2, column=col_of(ws, '反省点'), value='止血に時間がかかった')
        for col in range(1, ws.max_column + 1):
            a, b = ws.cell(row=2, column=col), ws.cell(row=3, column=col)
            a.value, b.value = b.value, a.value
        ws.insert_cols(3)
        ws.cell(row=1, column=3, value='メモ')
        ws.cell(row=2, column=3, value='保険あり')
        n = ws.max_column + 1
        ws.cell(row=1, column=n, value='経過日数')
        ws.cell(row=2, column=n, value='=TODAY()-B2')
        wb.create_sheet('集計')['A1'] = '件数'
    elif mode == 'template':
        # 下の空の行に色だけ付けておく(書式だけの行)
        fill = PatternFill('solid', fgColor='FFFFF2CC')
        for r in range(last + 1, 31):
            for col in range(1, 4):
                ws.cell(row=r, column=col).fill = fill
    elif mode == 'table':
        ref = f'A1:{openpyxl.utils.get_column_letter(ws.max_column)}{last}'
        ws.auto_filter.ref = None
        ws.add_table(Table(displayName='台帳', ref=ref))
    elif mode == 'noheader':
        ws.cell(row=1, column=col_of(ws, '年月日'), value='日付メモ')
    else:
        raise SystemExit('mode?')
    wb.save(dst)


if __name__ == '__main__':
    main(*sys.argv[1:4])
