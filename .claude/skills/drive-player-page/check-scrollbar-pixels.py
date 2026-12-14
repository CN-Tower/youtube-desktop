#!/usr/bin/env python3
"""量 Tube Desktop 截图里页面滚动条 thumb 的可见上下沿（单位：CSS px）。

用法（截图默认是 Retina 2x，Windows 1x 传 --scale 1）：

    python3 check-scrollbar-pixels.py /tmp/shots/main-top.png --scale 2 --expect-top 68
    python3 check-scrollbar-pixels.py /tmp/shots/player-top.png --scale 2 --expect-top 52
    python3 check-scrollbar-pixels.py /tmp/shots/main-top-dark.png --scale 2 --invert --expect-top 68

原理：页面滚动条固定在窗口最右侧 16px（CSS px）内，thumb 的可见部分居中（YouTube 的 thumb
两侧各 4px 透明边框），所以取 x = 宽 - 8*scale 这一列，找和背景色明显不同的连续行。
浅色背景找暗于 --threshold 的像素，深色背景加 --invert 找亮于 --threshold 的像素。
"""
import argparse
import sys
from PIL import Image


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('image')
    p.add_argument('--scale', type=float, default=2, help='截图相对 CSS px 的缩放（Retina 2x 用 2，Windows 100%% 用 1）')
    p.add_argument('--edge', type=float, default=8, help='取样列距图片右边缘的 CSS px，默认 8（滚动条中心）')
    p.add_argument('--threshold', type=int, default=235, help='浅色背景：暗于此值算 thumb；深色背景：亮于此值算 thumb')
    p.add_argument('--invert', action='store_true', help='深色主题：找亮于阈值的 thumb')
    p.add_argument('--expect-top', type=float, help='期望的 thumb 可见上沿（CSS px），误差超过 2px 时退出码为 1')
    args = p.parse_args()

    im = Image.open(args.image).convert('RGB')
    x = im.width - max(1, round(args.edge * args.scale))
    rows = []
    for y in range(im.height):
        r, g, b = im.getpixel((x, y))
        lum = (r + g + b) / 3
        hit = lum > args.threshold if args.invert else lum < args.threshold
        if hit:
            rows.append(y)

    # 连续行合并成段，过滤掉 2px 以下的抗锯齿碎点
    runs = []
    for y in rows:
        if runs and y == runs[-1][1] + 1:
            runs[-1][1] = y
        else:
            runs.append([y, y])
    runs = [(a / args.scale, b / args.scale) for a, b in runs if b - a >= 2]

    print(f'{args.image}  {im.width}x{im.height}  x={x}  scale={args.scale}  invert={args.invert}')
    if not runs:
        print('没有找到 thumb；检查 --scale / --invert / --edge')
        return 1
    print('thumb 段（CSS px）：' + ', '.join(f'{a:.1f}~{b:.1f}' for a, b in runs[:8]))
    if args.expect_top is None:
        return 0
    top = runs[0][0]
    ok = abs(top - args.expect_top) <= 2
    print(f'{"PASS" if ok else "FAIL"} thumb 可见上沿 {top:.1f}px，期望 {args.expect_top:.1f}px')
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main())
