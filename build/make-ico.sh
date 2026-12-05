#!/bin/sh
# 用 logo.png 生成 Windows icon.ico（包含 16/24/32/48/64/128/256 多个尺寸）
# 依赖：macOS 自带的 sips 和 python3，无需安装其他工具

set -e

# 切换到脚本所在目录，在任意位置执行都可以
cd "$(dirname "$0")"

SRC=logo.png
DST=icon.ico
SIZES="16 24 32 48 64 128 256"

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

# 生成各尺寸的 PNG
for s in $SIZES; do
  sips -z "$s" "$s" "$SRC" --out "$TMP/$s.png" >/dev/null
done

# 把所有 PNG 打包成 ICO（Vista 及以上支持内嵌 PNG 的 ICO）
python3 -I - "$DST" "$TMP" $SIZES <<'EOF'
import os, struct, sys

dst, tmp, sizes = sys.argv[1], sys.argv[2], [int(s) for s in sys.argv[3:]]
pngs = [open(os.path.join(tmp, f'{s}.png'), 'rb').read() for s in sizes]

# ICONDIR：reserved=0, type=1(图标), 图片数量
header = struct.pack('<HHH', 0, 1, len(sizes))
offset = 6 + 16 * len(sizes)
entries = b''
for s, data in zip(sizes, pngs):
    dim = 0 if s >= 256 else s  # 宽高字段为 0 表示 256
    # ICONDIRENTRY：宽, 高, 调色板数, 保留, 色彩平面, 位深, 数据长度, 数据偏移
    entries += struct.pack('<BBBBHHII', dim, dim, 0, 0, 1, 32, len(data), offset)
    offset += len(data)

with open(dst, 'wb') as f:
    f.write(header + entries + b''.join(pngs))
EOF

echo "已生成 $(pwd)/$DST"
