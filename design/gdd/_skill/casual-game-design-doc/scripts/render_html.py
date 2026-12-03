#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
把按本技能规范书写的 Markdown 策划文档渲染为单文件 HTML 页面。
样式对齐云文档/知识库的阅读态：浅灰底 + 白色纸张、灰底表头表格、方括号红字、勾选框。

用法:
    python render_html.py <input.md> [output.html]

支持的 Markdown 子集（刻意保持克制，避免排版漂移）:
    # 标题                          -> 文档标题（28px 加粗）
    ## 1. 章节                      -> 一级标题（22px 加粗）
    ### 2.1 小节                    -> 二级标题（17px 加粗）
    #### 三级                       -> 三级标题（15px 加粗）
    - 条目 / · 条目                 -> 项目符号（按缩进层级）
    1. / a. 条目                    -> 编号条目（保留原编号）
    > 说明                          -> 灰色小字提示
    ---                             -> 分隔线
    | a | b |                       -> 表格（第二行分隔行可选），表头灰底
    **粗体**   ==红字加粗==   `代码`  -> 行内样式
    !!文字!!                        -> 黄色高亮（用于标记本版新增/改动内容）
    %%文字%%                        -> 红色浅底（用于标记最新一版改动）
    ~~文字~~                        -> 删除线（用于标记本版删除）
    ```svg / ```html 围栏块         -> 原样嵌入（流程图、示意图，不经过 Markdown 解析）
    NO CONTENTS BELOW THIS AREA     -> 红色加粗收尾线
"""
import html
import os
import re
import sys

INLINE_RE = re.compile(r"(\*\*.+?\*\*|==.+?==|`[^`]+`)")
H2_RE = re.compile(r"^##\s+(.*)$")
MARK_RE = re.compile(r"!!(.+?)!!")          # 黄底：历史版本改动
REDMARK_RE = re.compile(r"%%(.+?)%%")       # 红底：本版改动
DEL_RE = re.compile(r"~~(.+?)~~")           # 删除线：本版删除


# ---------------- 行内解析 ----------------

def inline(text):
    text = (text.replace("[ ]", "☐").replace("[x]", "☑").replace("[X]", "☑"))
    out = []
    for seg in INLINE_RE.split(text):
        if not seg:
            continue
        if seg.startswith("**") and seg.endswith("**") and len(seg) > 4:
            out.append("<strong>%s</strong>" % html.escape(seg[2:-2]))
        elif seg.startswith("==") and seg.endswith("==") and len(seg) > 4:
            out.append('<strong class="hl">%s</strong>' % html.escape(seg[2:-2]))
        elif seg.startswith("`") and seg.endswith("`") and len(seg) > 2:
            out.append("<code>%s</code>" % html.escape(seg[1:-1]))
        else:
            s = html.escape(seg)
            s = re.sub(r"(https?://[^\s<）)]+)", r'<a href="\1" target="_blank">\1</a>', s)
            s = s.replace("☑", '<span class="cb on">☑</span>').replace("☐", '<span class="cb">☐</span>')
            out.append(s)
    # 修订标记在整行拼装后统一处理，允许跨 **粗体** / `代码` / ==红字== 分段
    s = "".join(out)
    s = DEL_RE.sub(r"<del>\1</del>", s)
    s = REDMARK_RE.sub(r'<mark class="rhl">\1</mark>', s)
    return MARK_RE.sub(r'<mark class="yhl">\1</mark>', s)


def cell_html(text):
    """表格单元格：支持 <br> 强制换行，用于单元格内写多级要点。"""
    if not text:
        return "&nbsp;"
    parts = []
    for seg in text.split("<br>"):
        seg = seg.strip()
        if seg.startswith("◦"):
            parts.append('<span class="ind1">%s</span>' % inline(seg))
        else:
            parts.append('<span class="cl">%s</span>' % inline(seg))
    return "".join(parts)


def indent_level(raw):
    return min((len(raw) - len(raw.lstrip(" "))) // 2, 4)


def is_separator(line):
    s = line.strip().strip("|")
    if not s or "-" not in s:
        return False
    cells = [c.strip() for c in s.split("|") if c.strip() != ""]
    return bool(cells) and all(re.fullmatch(r":?-{2,}:?", c) for c in cells)


BULLET_RE = re.compile(r"^(\s*)[-·•]\s+(.*)$")
NUMBER_RE = re.compile(r"^(\s*)(\d+[.、)]|[a-zA-Z][.、)]|[①②③④⑤⑥⑦⑧⑨⑩])\s+(.*)$")

NARROW_KEYS = ("序号", "版本", "数量", "适用实验组", "涉及实验组", "完成录屏", "开关", "次数", "阈值")
WIDE_KEYS = ("说明", "具体需求", "方案", "内容", "备注", "需求描述")
MID_KEYS = ("图示", "参考素材", "参考视频", "界面")


def col_weight(header_text):
    h = (header_text or "").strip()
    if any(k in h for k in WIDE_KEYS):
        return 2.6
    if any(k in h for k in NARROW_KEYS):
        return 0.8
    if any(k in h for k in MID_KEYS):
        return 1.6
    return 1.3


def build_list(items):
    """items: [(level, html_text)] -> 嵌套 ul 字符串（子列表嵌在父 li 内部）"""
    if not items:
        return ""
    # 首层 ul 必须显式开启：顶级项的 level 为 0，若不预开一层，
    # 循环里永远走不到 depth 增加的分支，会输出裸 <li>（无 <ul> 包裹）。
    out = ['<ul class="bul">']
    depth = 1
    pending_close = [False]  # 每层嵌套是否需要补父 li 的闭合标签
    for lvl, txt in items:
        lvl += 1
        if lvl > depth:
            while depth < lvl:
                if out and out[-1].endswith("</li>"):
                    out[-1] = out[-1][:-5]      # 打开父 li，子列表插到它里面
                    pending_close.append(True)
                else:
                    pending_close.append(False)
                out.append('<ul class="bul">')
                depth += 1
        elif lvl < depth:
            while depth > lvl:
                out.append("</ul>")
                if pending_close.pop():
                    out.append("</li>")
                depth -= 1
        out.append("<li>%s</li>" % txt)
    while depth > 0:
        out.append("</ul>")
        if pending_close.pop():
            out.append("</li>")
        depth -= 1
    return "".join(out)


def build_numbered(items):
    """items: [(level, number, html_text)] -> 编号块，保留原编号"""
    if not items:
        return ""
    out = ['<div class="nums">']
    last = 0
    for lvl, num, txt in items:
        cls = "num sub" if lvl > 0 else "num"
        # 层级缩进通过内联 style 控制，保证 a./b. 子项对齐
        ind = "" if lvl == 0 else ' style="margin-left:%.2fem"' % (1.9 * lvl)
        out.append('<div class="%s"%s><span class="no">%s</span>%s</div>' % (cls, ind, html.escape(num), txt))
        last = lvl
    out.append("</div>")
    return "".join(out)



def split_row(line):
    line = line.strip()
    if line.startswith("|"):
        line = line[1:]
    if line.endswith("|"):
        line = line[:-1]
    return [c.strip() for c in line.split("|")]


# ---------------- 模板 ----------------

CSS = """
:root{
  --ink:#1f2329; --sub:#646a73; --hint:#8f959e;
  --line:#dee0e3; --line-soft:#eff0f1; --head:#f2f3f5;
  --blue:#3370ff; --red:#e33d3d; --bg:#f2f3f5;
}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{
  margin:0; background:var(--bg); color:var(--ink);
  font:15px/1.8 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;
  -webkit-font-smoothing:antialiased;
}
.page{
  max-width:940px; margin:28px auto 80px; background:#fff;
  border-radius:8px; padding:56px 72px 72px;
  box-shadow:0 1px 4px rgba(31,35,41,.08);
}
h1.title{font-size:28px; line-height:1.45; font-weight:700; margin:0 0 10px; letter-spacing:.2px}
.meta{font-size:13px; color:var(--hint); margin:0 0 34px; padding-bottom:18px; border-bottom:1px solid var(--line-soft)}
.meta span+span::before{content:" ｜ "; color:#c9cdd4}
h2{font-size:22px; font-weight:700; line-height:1.5; margin:38px 0 14px; scroll-margin-top:24px}
h3{font-size:17px; font-weight:700; line-height:1.6; margin:26px 0 10px; scroll-margin-top:24px}
h4{font-size:15px; font-weight:700; line-height:1.6; margin:20px 0 8px}
p{margin:10px 0}
ul.bul{margin:8px 0; padding:0; list-style:none}
ul.bul li{position:relative; padding-left:1.05em; margin:4px 0}
ul.bul li::before{content:"·"; position:absolute; left:.25em; color:var(--ink); font-weight:700}
ul.bul ul.bul li::before{content:"·"; color:var(--sub)}
ul.bul ul.bul{margin:2px 0 2px 1.05em}
.nums{margin:8px 0}
.num{position:relative; padding-left:1.15em; margin:5px 0}
.num>.no{position:absolute; left:0; color:var(--ink)}
.num.sub{color:var(--ink)}
.num.sub>.no{color:var(--sub)}
.note{color:var(--hint); font-size:13.5px; margin:8px 0; padding-left:2px}
hr{border:0; border-top:1px solid var(--line-soft); margin:22px 0}
strong{font-weight:600}
.hl{color:var(--red)!important; font-weight:600}
mark.yhl{
  background:#fff3a8; color:inherit; border-radius:2px; padding:0 2px;
  box-decoration-break:clone; -webkit-box-decoration-break:clone;
}
mark.rhl{
  background:#ffd5d5; color:inherit; border-radius:2px; padding:0 2px;
  box-decoration-break:clone; -webkit-box-decoration-break:clone;
}
del{color:#8f959e; text-decoration:line-through; text-decoration-thickness:1px}
code{
  background:#f5f6f7; border-radius:3px; padding:1px 5px; font-size:13px;
  overflow-wrap:anywhere; word-break:break-all;
  font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace;
}
a{color:var(--blue); text-decoration:none}
a:hover{text-decoration:underline}
.cb{color:#8f959e; font-size:15px}
.cb.on{color:var(--blue)}
table{width:100%; border-collapse:collapse; margin:12px 0 22px; font-size:14px; table-layout:auto}
th,td{border:1px solid var(--line); padding:9px 12px; text-align:left; vertical-align:top; line-height:1.7; overflow-wrap:anywhere; word-break:break-word}
th{background:var(--head); font-weight:600; color:var(--ink); white-space:nowrap}
tbody tr:hover{background:#fafbfc}
.table-wrap{overflow-x:auto; margin:12px 0 22px; padding-bottom:2px}
.table-wrap table{margin:0}
table.wide{font-size:13.5px}
table.wide th{white-space:normal; line-height:1.5}
table.wide th,table.wide td{padding:8px 10px}
.cl{display:block}
.ind1{display:block; padding-left:1.2em}
.end{
  margin-top:26px; padding-top:12px; border-top:2px solid var(--red);
  color:var(--red); font-weight:700; letter-spacing:.4px;
}
.fig{margin:20px 0 6px; padding:4px 0; overflow-x:auto}
.fig svg{width:100%; height:auto; display:block}
.figcap{color:var(--hint); font-size:13px; margin:0 0 20px; text-align:center}
pre.code{
  background:#f5f6f7; border-radius:4px; padding:12px 14px; overflow-x:auto;
  font-size:13px; line-height:1.6; margin:12px 0 18px;
  font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace;
}
.toc{
  position:fixed; top:96px; right:max(20px, calc((100vw - 940px)/2 - 186px));
  width:170px; font-size:13px; color:var(--hint);
}
.toc .t{font-weight:600; color:var(--sub); margin-bottom:8px}
.toc a{display:block; color:var(--sub); padding:3px 0 3px 10px; border-left:2px solid var(--line); line-height:1.5}
.toc a:hover{color:var(--blue); border-color:var(--blue); text-decoration:none}
.toc a.active{color:var(--blue); border-color:var(--blue); font-weight:600}
@media (max-width:1360px){.toc{display:none}}
@media (max-width:720px){
  .page{margin:0; border-radius:0; padding:28px 20px 56px}
  h1.title{font-size:23px} h2{font-size:19px} h3{font-size:16px}
  table{font-size:13px} th,td{padding:7px 8px}
}
@media print{
  body{background:#fff}
  .page{box-shadow:none; margin:0; max-width:none; padding:0}
  .toc{display:none}
  h2,h3{break-after:avoid}
  table,tr{break-inside:avoid}
}
"""

JS = """
(function(){
  var links=[].slice.call(document.querySelectorAll('.toc a'));
  var heads=links.map(function(a){return document.getElementById(a.dataset.id);}).filter(Boolean);
  if(!heads.length) return;
  function onScroll(){
    var y=window.scrollY+120, cur=heads[0];
    heads.forEach(function(h){ if(h.offsetTop<=y) cur=h; });
    links.forEach(function(a){ a.classList.toggle('active', a.dataset.id===cur.id); });
  }
  window.addEventListener('scroll',onScroll,{passive:true}); onScroll();
})();
"""


def build_toc(sections):
    if len(sections) < 3:
        return ""
    items = "".join(
        '<a href="#%s" data-id="%s">%s</a>' % (sid, sid, html.escape(txt)) for sid, txt in sections
    )
    return '<nav class="toc"><div class="t">目录</div>%s</nav>' % items


# ---------------- 渲染 ----------------

def render(md_path, out_path):
    with open(md_path, "r", encoding="utf-8") as f:
        lines = f.read().replace("\r\n", "\n").split("\n")

    body = []
    sections = []
    title = ""
    meta_parts = []
    i, n = 0, len(lines)
    sec_idx = 0
    pending_meta_scan = []

    while i < n:
        raw = lines[i]
        line = raw.strip()

        if not line:
            i += 1
            continue

        # ---------- 围栏块（```svg / ```html 原样嵌入） ----------
        if line.startswith("```"):
            lang = line[3:].strip().lower()
            i += 1
            buf = []
            while i < n and not lines[i].strip().startswith("```"):
                buf.append(lines[i])
                i += 1
            i += 1  # 跳过结束围栏
            code = "\n".join(buf)
            if lang in ("svg", "html"):
                body.append('<div class="fig">%s</div>' % code)
            else:
                body.append('<pre class="code">%s</pre>' % html.escape(code))
            continue

        # ---------- 表格 ----------
        if line.startswith("|"):
            block = []
            while i < n and lines[i].strip().startswith("|"):
                block.append(lines[i].strip())
                i += 1
            rows = [split_row(b) for b in block if not is_separator(b)]
            if not rows:
                continue
            cols = max(len(r) for r in rows)
            # 采集变更记录用于生成 meta 行
            header = rows[0]
            if not meta_parts and "版本" in header and "作者" in header and len(rows) > 1:
                hmap = {h: idx for idx, h in enumerate(header)}
                first = rows[1]
                au = first[hmap["作者"]] if "作者" in hmap and hmap["作者"] < len(first) else ""
                dt = first[hmap.get("日期", -1)] if "日期" in hmap and hmap["日期"] < len(first) else ""
                au = re.sub(r"^@", "", au.strip()).replace("(", "（").replace(")", "）")
                if au:
                    meta_parts.append(au)
                if dt:
                    meta_parts.append("%s 创建" % dt)
            # 表头：空单元格并入左侧非空表头（对应"用户类型| |平台|"这类双栏小表）
            head_cells = []
            k = 0
            while k < cols:
                cell = rows[0][k] if k < len(rows[0]) else ""
                span = 1
                if cell.strip():
                    while k + span < cols:
                        nxt = rows[0][k + span] if k + span < len(rows[0]) else ""
                        if nxt.strip():
                            break
                        span += 1
                else:
                    # 首个单元格就为空，不合并
                    span = 1
                head_cells.append((cell, span))
                k += span

            wrapper = cols >= 6
            if wrapper:
                widths = []
                for c, sp in head_cells:
                    for _ in range(sp):
                        widths.append(col_weight(c))
                t = ['<div class="table-wrap"><table class="wide" style="table-layout:fixed;width:100%">',
                     "<colgroup>"]
                total = float(sum(widths)) or 1.0
                for w in widths:
                    t.append('<col style="width:%.2f%%">' % (w / total * 100))
                t.append("</colgroup>")
            else:
                t = ["<table>"]

            t.append("<thead><tr>")
            for cell, span in head_cells:
                attr = ' colspan="%d"' % span if span > 1 else ""
                t.append("<th%s>%s</th>" % (attr, cell_html(cell.replace("**", ""))))
            t.append("</tr></thead><tbody>")
            for r in rows[1:]:
                t.append("<tr>")
                for ci in range(cols):
                    cell = r[ci] if ci < len(r) else ""
                    t.append("<td>%s</td>" % cell_html(cell))
                t.append("</tr>")
            t.append("</tbody></table>")
            if wrapper:
                t.append("</div>")
            body.append("".join(t))
            continue

        # ---------- 分隔线 ----------
        if re.fullmatch(r"-{3,}", line):
            body.append("<hr>")
            i += 1
            continue

        # ---------- 收尾 ----------
        if line == "NO CONTENTS BELOW THIS AREA":
            body.append('<div class="end">NO CONTENTS BELOW THIS AREA</div>')
            i += 1
            continue

        # ---------- 标题 ----------
        m = re.match(r"^(#{1,4})\s+(.*)$", line)
        if m:
            level = len(m.group(1))
            text = m.group(2).strip()
            if level == 1 and not title:
                title = text
            elif level == 2:
                sec_idx += 1
                sid = "sec%d" % sec_idx
                sections.append((sid, text))
                body.append('<h2 id="%s">%s</h2>' % (sid, inline(text)))
            elif level == 3:
                body.append("<h3>%s</h3>" % inline(text))
            else:
                body.append("<h4>%s</h4>" % inline(text))
            i += 1
            continue

        # ---------- 引用提示 / 图注 ----------
        if line.startswith(">"):
            txt = line.lstrip("> ").strip()
            cls = "figcap" if re.match(r"^图\s*\d", txt) else "note"
            body.append('<div class="%s">%s</div>' % (cls, inline(txt)))
            i += 1
            continue

        # ---------- 项目符号 ----------
        if BULLET_RE.match(raw):
            items = []
            while i < n and BULLET_RE.match(lines[i]):
                mm = BULLET_RE.match(lines[i])
                items.append((indent_level(lines[i]), inline(mm.group(2).strip())))
                i += 1
            body.append(build_list(items))
            continue

        # ---------- 编号条目 ----------
        if NUMBER_RE.match(raw):
            items = []
            while i < n and NUMBER_RE.match(lines[i]):
                mm = NUMBER_RE.match(lines[i])
                items.append((indent_level(lines[i]), mm.group(2), inline(mm.group(3).strip())))
                i += 1
            body.append(build_numbered(items))
            continue

        # ---------- 普通段落 ----------
        body.append("<p>%s</p>" % inline(line))
        i += 1

    body_html = "\n".join(body)

    meta_html = ""
    if meta_parts:
        meta_html = '<div class="meta">%s</div>' % "".join("<span>%s</span>" % html.escape(p) for p in meta_parts)

    doc = """<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>%s</title>
<style>%s</style>
</head>
<body>
%s
<article class="page">
<h1 class="title">%s</h1>
%s
%s
</article>
<script>%s</script>
</body>
</html>
""" % (
        html.escape(title or "策划文档"),
        CSS,
        build_toc(sections),
        inline(title),
        meta_html,
        body_html,
        JS,
    )

    with open(out_path, "w", encoding="utf-8") as f:
        f.write(doc)
    return out_path


def main():
    if len(sys.argv) < 2:
        print("usage: python render_html.py <input.md> [output.html]")
        sys.exit(1)
    src = sys.argv[1]
    dst = sys.argv[2] if len(sys.argv) > 2 else os.path.splitext(src)[0] + ".html"
    print(render(src, dst))


if __name__ == "__main__":
    main()
