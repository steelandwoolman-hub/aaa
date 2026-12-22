"""台帳(xlsx)の中身を JSON で出す(テスト用)。
使い方: python3 dump_xlsx.py <xlsxのパス>
"""
import datetime
import json
import sys
import zipfile

import openpyxl


def cell_value(c):
    v = c.value
    if isinstance(v, (datetime.datetime, datetime.date)):
        return {'date': v.strftime('%Y-%m-%d')}
    return v


def main(path):
    wb = openpyxl.load_workbook(path)
    ws = wb['症例一覧'] if '症例一覧' in wb.sheetnames else wb.worksheets[0]
    header = {}
    for c in ws[1]:
        if isinstance(c.value, str):
            header[c.value] = c.column_letter
    cells, rows = {}, {}
    names = {v: k for k, v in header.items()}
    for row in ws.iter_rows():
        for c in row:
            if c.value is None and not c.hyperlink:
                continue
            item = {'v': cell_value(c), 'fmt': c.number_format, 'link': c.hyperlink.target if c.hyperlink else None}
            cells[c.coordinate] = item
            if c.row > 1 and c.column_letter in names:
                rows.setdefault(str(c.row), {})[names[c.column_letter]] = item
    with zipfile.ZipFile(path) as z:
        crcs = {i.filename: i.CRC for i in z.infolist()}
    out = {
        'sheets': wb.sheetnames, 'max_row': ws.max_row, 'freeze': ws.freeze_panes,
        'autofilter': ws.auto_filter.ref, 'tables': {t.name: t.ref for t in ws.tables.values()},
        'header': header, 'header_order': [c.value for c in ws[1]], 'rows': rows, 'cells': cells, 'zip': crcs,
    }
    print(json.dumps(out, ensure_ascii=False, default=str))


if __name__ == '__main__':
    main(sys.argv[1])
