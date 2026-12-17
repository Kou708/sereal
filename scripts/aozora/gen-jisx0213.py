"""JIS X 0213 の面区点 → Unicode 対応表を生成する（Python 標準の euc_jis_2004 コーデックを使用）。
青空文庫の外字注記「第3水準1-88-85」「第4水準2-12-93」を Unicode 文字に置き換えるために使う。
  python3 -I scripts/aozora/gen-jisx0213.py > scripts/aozora/jisx0213.json
"""
import json
table = {}
for men in (1, 2):
    for ku in range(1, 95):
        for ten in range(1, 95):
            b = bytes([0xA0 + ku, 0xA0 + ten])
            if men == 2:
                b = b'\x8f' + b
            try:
                ch = b.decode('euc_jis_2004')
            except UnicodeDecodeError:
                continue
            table[f"{men}-{ku}-{ten}"] = ch
print(json.dumps(table, ensure_ascii=False, separators=(',', ':')))
