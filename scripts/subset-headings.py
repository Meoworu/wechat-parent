"""用 fonttools 4.69.1 从解压后的 RHR-CN-0.990.7z 生成离线标题字形。

python scripts/subset-headings.py <字体目录>
https://github.com/CyanoHao/Resource-Han-Rounded/releases/tag/v0.990
"""
import sys
from base64 import b64encode
from io import BytesIO
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

styles = Path(__file__).resolve().parents[1] / "apps/miniprogram/src/styles"
license_text = (styles / "OFL.txt").read_text(encoding="utf-8")
faces = [
    (900, "Heavy", "我家待办整理通知我的家庭春游清单班级帮个忙邀请家人等待接受一起照顾孩子"
                   "老师的通知加入家庭核对加入申请叫上朋友一起我的活动报名中报名已结束活动已取消"
                   "取消前记录报名统计首次领取我发布的任务"),
    (700, "Bold", "提醒家庭邀请家人怎么称呼你加入前切换可爱小日程待办详情加一件模拟场景我家安排请人帮忙单次收卡可见确认后仅接手核实先联系本怎么称呼你等已由临时婉拒以重新回应"
                  "我的家庭孩子家人添加修改事项通知原文更正消息核对清单分享预览班级春游"
                  "小橘子记得分工设置自动规则没空时间忆管理暂时无法打开已逾期日期待确认今天明天月日 · 周一二三四五六0123456789"
                  "活动邀请预览参加不参加取消活动修改活动查看报名我的活动查看领取我发布的任务"
                  "家庭资料家庭名称邀请管理员身份加入这个家庭怎么称呼你？已婉拒，可以重新回应"
                  "准备偏好示例网络与时间对方打开后会看到先核对哪一场？本版第老师要求含我共大小橘建议小橘整理已发起"),
]
css = ["// 由 scripts/subset-headings.py 生成，授权见 OFL.txt。"]
for weight, style, text in faces:
    path = Path(sys.argv[1]) / f"ResourceHanRoundedCN-{style}.ttf"
    font = TTFont(path, recalcTimestamp=False)
    missing = set(map(ord, text)) - font.getBestCmap().keys()
    if missing:
        raise ValueError(f"{path} 缺少 {sorted(missing)}")
    options = subset.Options()
    options.hinting = False
    options.layout_features = []
    cutter = subset.Subsetter(options)
    cutter.populate(text=text)
    cutter.subset(font)
    names = font["name"]
    names.names = [n for n in names.names if n.nameID in (0, 5)]
    for key, value in {
        1: "Orange Rounded", 2: style, 3: f"Orange Rounded {style} 0.990",
        4: f"Orange Rounded {style}", 6: f"OrangeRounded-{style}", 13: license_text,
        14: "https://openfontlicense.org/",
    }.items():
        names.setName(value, key, 3, 1, 0x409)
    font.flavor = "woff"
    data = BytesIO()
    font.save(data)
    encoded = b64encode(data.getvalue()).decode("ascii")
    css.append(f"""@font-face {{
  font-family: 'Orange Rounded';
  font-weight: {weight};
  src: url('data:font/woff;base64,{encoded}') format('woff');
}}""")
(styles / "_headings.scss").write_text("\n".join(css) + "\n", encoding="utf-8")
