#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
把本技能规范的策划文档 Markdown 转为飞书云文档 DocxXML（供 lark-cli docs +create 使用）。

用法:
    python md_to_lark_xml.py <input.md> [output.xml]

映射约定（与 render_html.py 保持同一份内容）:
    # 标题                      -> <title>
    ## 1.章节                  -> <h1>（保留原有编号，不用 seq 自动编号）
    ### 3.1小节                -> <h2>
    #### 三级                  -> <h3>
    - / · 条目                 -> 嵌套 <ul><li>
    1. / a. / i. 条目          -> 段落 + 原编号（按层级缩进全角空格）
    > 说明                     -> <blockquote>；"图 x-x" 开头 -> 居中灰色图注
    | 表格 |                   -> <table> + colgroup + 表头 light-gray
    ```svg 围栏                -> <whiteboard type="svg">
    **粗体** ==红字== !!黄底!! %%红底%% ~~删除~~ `代码`
    NO CONTENTS BELOW...       -> 红色高亮块
"""
import html
import os
import re
import sys

HEAD_RE = re.compile(r"^(#{1,4})\s+(.*)$")
BULLET_RE = re.compile(r"^(\s*)[-·•]\s+(.*)$")
NUMBER_RE = re.compile(r"^(\s*)(\d+[.、)]|[a-zA-Z][.、)]|[①②③④⑤⑥⑦⑧⑨⑩])\s+(.*)$")
TABLE_SEP_RE = re.compile(r"^\s*\|?[\s:|-]+\|?\s*$")

NARROW_KEYS = ("序号", "版本", "数量", "完成录屏", "开关", "次数", "阈值")
WIDE_KEYS = ("说明", "具体需求", "方案", "内容", "备注", "需求描述")
MID_KEYS = ("图示", "参考素材", "参考视频", "界面", "命名")
FIT_KEYS = ("适用实验组", "涉及实验组")


def esc(text):
    return html.escape(text, quote=False)


def inline(text):
    """行内标记 -> Feishu 行内标签。先取代码占位，避免被其它规则污染。"""
    codes = []

    def stash(m):
        codes.append(m.group(1))
        return "\x00%d\x00" % (len(codes) - 1)

    text = re.sub(r"`([^`]+)`", stash, text)
    text = esc(text)
    text = re.sub(r"~~(.+?)~~", r"<del>\1</del>", text)
    text = re.sub(
        r"==(.+?)==",
        r'<b><span text-color="red">\1</span></b>',
        text,
    )
    text = re.sub(
        r"!!(.+?)!!",
        r'<span background-color="light-yellow">\1</span>',
        text,
    )
    text = re.sub(
        r"%%(.+?)%%",
        r'<span background-color="light-red">\1</span>',
        text,
    )
    text = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", text)
    text = text.replace("[ ]", "☐").replace("[x]", "☑").replace("[X]", "☑")

    def restore(m):
        return '<span background-color="light-gray">%s</span>' % esc(codes[int(m.group(1))])

    return re.sub(r"\x00(\d+)\x00", restore, text)


def is_sep(line):
    s = line.strip().strip("|")
    if not s or "-" not in s:
        return False
    cells = [c.strip() for c in s.split("|") if c.strip()]
    return bool(cells) and all(re.fullmatch(r":?-{2,}:?", c) for c in cells)


def split_row(line):
    line = line.strip()
    if line.startswith("|"):
        line = line[1:]
    if line.endswith("|"):
        line = line[:-1]
    return [c.strip() for c in line.split("|")]


def col_weight(header):
    h = (header or "").strip()
    if any(k in h for k in WIDE_KEYS):
        return 2.6
    if any(k in h for k in NARROW_KEYS):
        return 0.8
    if any(k in h for k in MID_KEYS):
        return 1.6
    if any(k in h for k in FIT_KEYS):
        return 1.0
    return 1.3


def indent_level(raw):
    return min((len(raw) - len(raw.lstrip(" "))) // 2, 4)


def cell_text(text):
    """单元格：支持 <br> 换行，◦ 子项加全角缩进。"""
    parts = []
    for seg in text.split("<br>"):
        seg = seg.strip()
        if not seg:
            continue
        if seg.startswith("◦"):
            parts.append("　　" + inline(seg))
        else:
            parts.append(inline(seg))
    return "<br/>".join(parts)


def build_table(rows):
    cols = max(len(r) for r in rows)
    header = rows[0]
    # 表头空单元格并入左侧非空表头（"用户类型 | | 平台 | |" 这类双栏表）
    heads = []
    k = 0
    while k < cols:
        cell = header[k] if k < len(header) else ""
        span = 1
        if cell.strip():
            while k + span < cols:
                nxt = header[k + span] if k + span < len(header) else ""
                if nxt.strip():
                    break
                span += 1
        heads.append((cell, span))
        k += span

    weights = []
    for cell, span in heads:
        for _ in range(span):
            weights.append(col_weight(cell))
    total = float(sum(weights)) or 1.0
    raw = [max(52.0, w / total * 820) for w in weights]
    scale = 820.0 / sum(raw)
    widths = [int(round(w * scale)) for w in raw]
    widths[-1] += 820 - sum(widths)

    out = ["<table>", "<colgroup>"]
    for w in widths:
        out.append('<col width="%d"/>' % w)
    out.append("</colgroup><thead><tr>")
    for cell, span in heads:
        attr = ' colspan="%d"' % span if span > 1 else ""
        out.append(
            '<th%s background-color="light-gray" vertical-align="top"><p><b>%s</b></p></th>'
            % (attr, cell_text(cell.replace("**", "")))
        )
    out.append("</tr></thead><tbody>")
    for r in rows[1:]:
        out.append("<tr>")
        for ci in range(cols):
            cell = r[ci] if ci < len(r) else ""
            out.append('<td vertical-align="top"><p>%s</p></td>' % cell_text(cell))
        out.append("</tr>")
    out.append("</tbody></table>")
    return "".join(out)


def build_bullets(items):
    """items: [(level, html)] -> 嵌套 ul。"""
    if not items:
        return ""
    out = ["<ul>"]
    depth = 0
    opened_li = []
    for lvl, txt in items:
        if lvl > depth:
            while depth < lvl:
                if out and out[-1].endswith("</li>"):
                    out[-1] = out[-1][: -len("</li>")]
                    opened_li.append(True)
                else:
                    opened_li.append(False)
                out.append("<ul>")
                depth += 1
        elif lvl < depth:
            while depth > lvl:
                out.append("</ul>")
                if opened_li.pop():
                    out.append("</li>")
                depth -= 1
        out.append("<li>%s</li>" % txt)
    while depth > 0:
        out.append("</ul>")
        if opened_li.pop():
            out.append("</li>")
        depth -= 1
    out.append("</ul>")
    return "".join(out)


def convert(md_path):
    lines = open(md_path, encoding="utf-8").read().replace("\r\n", "\n").split("\n")
    out = []
    title_done = False
    i, n = 0, len(lines)

    while i < n:
        raw = lines[i]
        line = raw.strip()

        if not line:
            i += 1
            continue

        # 代码 / 图形围栏
        if line.startswith("```"):
            lang = line[3:].strip().lower()
            i += 1
            buf = []
            while i < n and not lines[i].strip().startswith("```"):
                buf.append(lines[i])
                i += 1
            i += 1
            code = "\n".join(buf)
            if lang == "svg":
                out.append('<whiteboard type="svg">%s</whiteboard>' % code)
            elif lang == "html":
                out.append("<p>%s</p>" % esc(code))
            else:
                out.append("<pre><code>%s</code></pre>" % esc(code))
            continue

        # 表格
        if line.startswith("|"):
            block = []
            while i < n and lines[i].strip().startswith("|"):
                block.append(lines[i].strip())
                i += 1
            rows = [split_row(b) for b in block if not is_sep(b)]
            if rows:
                out.append(build_table(rows))
            continue

        if re.fullmatch(r"-{3,}", line):
            out.append("<hr/>")
            i += 1
            continue

        if line == "NO CONTENTS BELOW THIS AREA":
            out.append(
                '<callout emoji="🚫" background-color="light-red" border-color="red">'
                '<p align="center"><b><span text-color="red">NO CONTENTS BELOW THIS AREA</span></b></p>'
                "</callout>"
            )
            i += 1
            continue

        m = HEAD_RE.match(line)
        if m:
            level, text = len(m.group(1)), m.group(2).strip()
            if level == 1 and not title_done:
                out.append("<title>%s</title>" % esc(text))
                title_done = True
            else:
                tag = {2: "h1", 3: "h2", 4: "h3"}.get(level, "h3")
                out.append("<%s>%s</%s>" % (tag, inline(text), tag))
            i += 1
            continue

        if line.startswith(">"):
            txt = line.lstrip("> ").strip()
            if re.match(r"^图\s*\d", txt):
                out.append('<p align="center"><span text-color="gray">%s</span></p>' % inline(txt))
            else:
                out.append("<blockquote>%s</blockquote>" % inline(txt))
            i += 1
            continue

        if BULLET_RE.match(raw):
            items = []
            while i < n and BULLET_RE.match(lines[i]):
                mm = BULLET_RE.match(lines[i])
                items.append((indent_level(lines[i]), inline(mm.group(2).strip())))
                i += 1
            out.append(build_bullets(items))
            continue

        if NUMBER_RE.match(raw):
            while i < n and NUMBER_RE.match(lines[i]):
                mm = NUMBER_RE.match(lines[i])
                lvl = indent_level(lines[i])
                label = mm.group(2)
                text = inline(mm.group(3).strip())
                pad = "　　" * lvl
                out.append("<p>%s%s %s</p>" % (pad, esc(label), text))
                i += 1
            continue

        out.append("<p>%s</p>" % inline(line))
        i += 1

    if not title_done:
        out.insert(0, "<title>策划文档</title>")
    return "".join(out)


def main():
    if len(sys.argv) < 2:
        print("usage: md_to_lark_xml.py <input.md> [output.xml]")
        sys.exit(1)
    src = sys.argv[1]
    dst = sys.argv[2] if len(sys.argv) > 2 else os.path.splitext(src)[0] + ".lark.xml"
    xml = convert(src)
    with open(dst, "w", encoding="utf-8") as f:
        f.write(xml)
    print(dst)


if __name__ == "__main__":
    main()
