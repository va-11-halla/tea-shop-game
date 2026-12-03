#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""策划案双端同步：design/gdd/*.md -> 同名 HTML + 飞书云文档。

只用标准库。幂等：没有改动就什么都不做，可以直接挂定时任务。

用法（在任意目录执行均可，路径由脚本自身位置推导）：
    python sync.py                 # 同步全部
    python sync.py --check         # 只看差异，不写任何东西
    python sync.py --only 03       # 只同步文件名以 03 开头的那份
    python sync.py --json          # 输出机器可读汇总（给自动化用）
    python sync.py --create-missing# 新增的 md 自动在飞书建文档并回写 config
    python sync.py --force         # 忽略"飞书被手改过"的保护，强制覆盖

退出码：0 全部正常 / 1 有失败 / 2 有冲突或推送后校验不一致
"""

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

BASE = Path(__file__).resolve().parent
DOCS = BASE.parent
CONFIG_PATH = BASE / "config.json"
STATE_PATH = BASE / "state.json"
LOG_DIR = BASE / "logs"
TMP_DIR = BASE / ".tmp"
LOCK_PATH = BASE / ".lock"
LOCK_STALE_SECONDS = 15 * 60

SKILL_SCRIPTS = [
    DOCS / "_skill" / "casual-game-design-doc" / "scripts",
    Path.home() / ".workbuddy" / "skills" / "casual-game-design-doc" / "scripts",
]


class SyncError(Exception):
    pass


# ---------------------------------------------------------------- 基础工具

def now_text():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def die(msg):
    print(f"[FATAL] {msg}", file=sys.stderr)
    sys.exit(1)


def run(cmd, cwd=None, timeout=240):
    try:
        p = subprocess.run(cmd, cwd=cwd, capture_output=True, timeout=timeout)
    except FileNotFoundError as e:
        raise SyncError(f"命令不存在：{cmd[0]}（{e}）")
    except subprocess.TimeoutExpired:
        raise SyncError(f"命令超时 {timeout}s：{' '.join(map(str, cmd[:3]))}")
    out = (p.stdout or b"").decode("utf-8", "replace")
    err = (p.stderr or b"").decode("utf-8", "replace")
    return p.returncode, out, err


def parse_json(text):
    text = (text or "").strip()
    if not text:
        return None
    try:
        return json.loads(text)
    except ValueError:
        pass
    idx = text.find("{")
    while idx != -1:
        try:
            obj, _ = json.JSONDecoder().raw_decode(text[idx:])
            if isinstance(obj, dict):
                return obj
        except ValueError:
            pass
        idx = text.find("{", idx + 1)
    return None


def norm_hash(text):
    """忽略空白差异的正文哈希，避免换行归一化造成假冲突。"""
    return hashlib.sha256(re.sub(r"\s+", "", text or "").encode("utf-8")).hexdigest()


def file_hash(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def load_json(path, default):
    if not path.exists():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except ValueError as e:
        die(f"{path.name} 不是合法 JSON：{e}")


def save_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, path)


def append_log(line):
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    f = LOG_DIR / f"sync-{datetime.now():%Y-%m-%d}.log"
    with f.open("a", encoding="utf-8") as fh:
        fh.write(line.rstrip() + "\n")


# ---------------------------------------------------------------- 外部依赖

def resolve_script(name):
    for d in SKILL_SCRIPTS:
        p = d / name
        if p.exists():
            return p
    raise SyncError(f"找不到 {name}；请确认 design/gdd/_skill/casual-game-design-doc/scripts/ 存在")


def resolve_lark():
    env = os.environ.get("LARK_CLI")
    if env and Path(env).exists():
        return env
    found = shutil.which("lark-cli")
    if found:
        return found
    root = Path.home() / ".workbuddy" / "binaries" / "node" / "cli-connector-packages"
    for name in ("lark-cli.exe", "lark-cli.cmd", "lark-cli"):
        p = root / name
        if p.exists():
            return str(p)
    raise SyncError("找不到 lark-cli；请先安装飞书连接器，或设置环境变量 LARK_CLI 指向它")


def lark(args, cwd=None, timeout=240):
    exe = resolve_lark()
    cmd = (["cmd", "/c", exe] if exe.lower().endswith((".cmd", ".bat")) else [exe]) + args
    rc, out, err = run(cmd, cwd=cwd, timeout=timeout)
    return rc, out, err, parse_json(out)


def lark_ok(rc, payload, raw):
    """飞书 CLI 成功判定的兜底：退出码 + 可能的 code/ok 字段。"""
    if rc != 0:
        return False
    if isinstance(payload, dict):
        if payload.get("code") not in (None, 0):
            return False
        if payload.get("ok") is False:
            return False
        if payload.get("success") is False:
            return False
    return True


def feishu_fetch(token):
    rc, out, err, payload = lark(["docs", "+fetch", "--doc", token, "--as", "user"])
    if not lark_ok(rc, payload, out):
        raise SyncError(f"拉取飞书文档失败：{(err or out).strip()[:180]}")
    content = (((payload or {}).get("data") or {}).get("document") or {}).get("content")
    if not isinstance(content, str):
        raise SyncError("拉取飞书文档失败：返回里没有正文")
    return content


def feishu_push(token, xml_name):
    rc, out, err, payload = lark(
        ["docs", "+update", "--doc", token, "--command", "overwrite",
         "--doc-format", "xml", "--content", "@" + xml_name, "--as", "user"],
        cwd=str(TMP_DIR),
    )
    if not lark_ok(rc, payload, out):
        raise SyncError(f"推送飞书失败：{(err or out).strip()[:180]}")


def _find_first(obj, keys):
    """递归找第一个命中的键，兼容飞书返回结构的变化。"""
    if isinstance(obj, dict):
        for k in keys:
            v = obj.get(k)
            if isinstance(v, str) and v:
                return v
        for v in obj.values():
            hit = _find_first(v, keys)
            if hit:
                return hit
    elif isinstance(obj, list):
        for v in obj:
            hit = _find_first(v, keys)
            if hit:
                return hit
    return None


def feishu_create(xml_name, folder_token, title):
    rc, out, err, payload = lark(
        ["docs", "+create", "--doc-format", "xml", "--content", "@" + xml_name,
         "--parent-token", folder_token, "--as", "user"],
        cwd=str(TMP_DIR),
    )
    if not lark_ok(rc, payload, out):
        raise SyncError(f"新建飞书文档失败：{(err or out).strip()[:180]}")
    token = _find_first(payload, ("document_id", "documentId", "obj_token", "objToken", "token", "doc_token"))
    if not token:
        raise SyncError("新建飞书文档失败：返回里找不到文档 id，请手工建库后把 token 填进 config.json")
    return token


# ---------------------------------------------------------------- 结构校验

STRUCT_PATTERNS = {
    "h1": r"<h1[ >]",
    "h2": r"<h2[ >]",
    "h3": r"<h3[ >]",
    "table": r"<table[ >]",
    "ul": r"<ul[ >]",
    "whiteboard": r"<whiteboard[ >]",
}


def struct_counts(text):
    return {k: len(re.findall(v, text or "")) for k, v in STRUCT_PATTERNS.items()}


def struct_diff(source, remote):
    a, b = struct_counts(source), struct_counts(remote)
    return {k: (a[k], b[k]) for k in a if a[k] != b[k]}


# ---------------------------------------------------------------- 单份文档

def render_html(md_path, html_path):
    script = resolve_script("render_html.py")
    rc, out, err = run([sys.executable, str(script), md_path.name, html_path.name], cwd=str(DOCS))
    if rc != 0:
        raise SyncError(f"渲染 HTML 失败：{(err or out).strip()[:180]}")


def build_xml(md_path, xml_path):
    script = resolve_script("md_to_lark_xml.py")
    rc, out, err = run([sys.executable, str(script), md_path.name, str(xml_path)], cwd=str(DOCS))
    if rc != 0 or not xml_path.exists():
        raise SyncError(f"生成飞书 XML 失败：{(err or out).strip()[:180]}")
    return xml_path.read_text(encoding="utf-8")


def sync_one(entry, cfg, state, opts):
    fname = entry["file"]
    md_path = DOCS / fname
    html_path = md_path.with_suffix(".html")
    token = entry.get("feishu_token") or None
    rec = state["docs"].get(fname)
    if rec is None:
        rec = {}
        state["docs"][fname] = rec
    result = {"file": fname, "action": "skip", "status": "ok", "detail": ""}

    if not md_path.exists():
        result.update(action="missing", status="error", detail="本地 md 不存在")
        return result

    md_h = file_hash(md_path)
    md_changed = (md_h != rec.get("md")) or opts.force

    # 1. 网页产物（项目内文档）
    html_missing = not html_path.exists()
    if html_missing or md_changed or rec.get("html") != md_h:
        if opts.check:
            result["detail"] += "HTML 待重渲染；"
        else:
            render_html(md_path, html_path)
            result["action"] = "html"
            rec["html"] = md_h
    html_dirty = html_missing or md_changed

    # 2. 飞书
    if not token:
        result["action"] = "html" if html_dirty else "skip"
        rec["md"] = md_h
        if result["action"] == "html" and not opts.check:
            result["detail"] += "仅网页，未登记飞书；"
        return result

    if not md_changed:
        result["action"] = "skip"
        return result

    # 首次接管：只登记现状，不覆盖已有飞书文档
    if not rec.get("feishu"):
        try:
            remote = feishu_fetch(token)
        except SyncError as e:
            result.update(action="error", status="error", detail=str(e))
            return result
        if opts.check:
            drift = struct_diff(build_xml_text(md_path), remote)
            result.update(action="adopt", detail="待接管；" + ("结构与本地不一致" if drift else "结构一致"))
            return result
        rec.update(md=md_h, feishu=norm_hash(remote), token=token,
                   synced_at=now_text(), verify="ok", note="首次接管，未覆盖")
        result.update(action="adopt", detail="首次接管，未覆盖飞书原文；改动本地 md 后才会推送")
        return result

    # 只有在本地真的改了，才去比对飞书，省掉无谓请求
    if not rec.get("feishu"):
        pass
    else:
        try:
            remote = feishu_fetch(token)
        except SyncError as e:
            result.update(action="error", status="error", detail=str(e))
            return result
        if norm_hash(remote) != rec["feishu"] and not opts.force:
            result.update(action="conflict", status="conflict",
                          detail="飞书正文与上次同步不一致（疑似被手工编辑），已跳过；确认要覆盖请加 --force")
            return result

    try:
        xml_path = TMP_DIR / (entry["key"] + ".xml")
        source = build_xml(md_path, xml_path)
        if opts.check:
            result.update(action="push", detail="待推送；")
            return result
        feishu_push(token, xml_path.name)
        remote_after = feishu_fetch(token)
        diff = struct_diff(source, remote_after)
        rec.update(md=md_h, feishu=norm_hash(remote_after), token=token,
                   synced_at=now_text(), note="")
        if diff:
            rec["verify"] = "drift"
            result.update(action="pushed", status="drift",
                          detail=f"推送完成但结构不一致：{diff}")
        else:
            rec["verify"] = "ok"
            result.update(action="pushed", detail="网页 + 飞书已同步")
    except SyncError as e:
        result.update(action="error", status="error", detail=str(e))
    return result


def build_xml_text(md_path):
    tmp = TMP_DIR / "_probe.xml"
    return build_xml(md_path, tmp)


# ---------------------------------------------------------------- 主流程

def acquire_lock():
    if LOCK_PATH.exists():
        age = time.time() - LOCK_PATH.stat().st_mtime
        if age < LOCK_STALE_SECONDS:
            print(f"[SKIP] 另一个同步进程正在运行（锁 {int(age)}s），本次退出")
            sys.exit(0)
        LOCK_PATH.unlink(missing_ok=True)
    LOCK_PATH.write_text(str(os.getpid()), encoding="utf-8")


def release_lock():
    LOCK_PATH.unlink(missing_ok=True)


def discover_missing(cfg):
    known = {e["file"] for e in cfg["docs"]}
    found = sorted(p.name for p in DOCS.glob("*.md") if re.match(r"^\d{2}_.+\.md$", p.name))
    return [n for n in found if n not in known]


def main():
    ap = argparse.ArgumentParser(description="策划案 Markdown 双端同步")
    ap.add_argument("--check", action="store_true", help="只检测差异，不落盘不推送")
    ap.add_argument("--only", default=None, help="只处理文件名以此开头的文档，如 03")
    ap.add_argument("--force", action="store_true", help="忽略手改保护，强制覆盖飞书")
    ap.add_argument("--create-missing", action="store_true", help="为新 md 在飞书建文档并回写配置")
    ap.add_argument("--json", action="store_true", help="输出 JSON 汇总")
    ap.add_argument("--quiet", action="store_true", help="只在有问题时输出")
    ap.add_argument("--watch", type=int, default=0, metavar="分钟", help="轮询模式（终端手工使用）")
    opts = ap.parse_args()

    if not CONFIG_PATH.exists():
        die(f"缺少 {CONFIG_PATH}")
    if opts.watch:
        print(f"[WATCH] 每 {opts.watch} 分钟检查一次，Ctrl+C 退出")
        while True:
            _run_once(opts)
            time.sleep(max(1, opts.watch) * 60)
    sys.exit(_run_once(opts))


def _run_once(opts):
    if not opts.watch:
        acquire_lock()
    TMP_DIR.mkdir(parents=True, exist_ok=True)
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    try:
        cfg = load_json(CONFIG_PATH, {"docs": []})
        state = load_json(STATE_PATH, {"version": 1, "docs": {}})
        state.setdefault("docs", {})

        entries = cfg.get("docs", [])
        if opts.only:
            entries = [e for e in entries if e["file"].startswith(opts.only)]
        for i, e in enumerate(entries):
            e.setdefault("key", f"doc{i:02d}")
            if not e.get("key") or not re.match(r"^[0-9a-zA-Z_]+$", e["key"]):
                e["key"] = "doc%02d" % i

        missing = discover_missing(cfg)
        if missing and opts.create_missing and not opts.check:
            for name in missing:
                md_path = DOCS / name
                key = "new_" + hashlib.md5(name.encode()).hexdigest()[:8]
                xml_path = TMP_DIR / (key + ".xml")
                build_xml(md_path, xml_path)
                title = re.sub(r"^\d{2}_", "", name)[:-3]
                token = feishu_create(xml_path.name, cfg.get("feishu_folder_token"), title)
                entry = {"file": name, "key": key, "feishu_token": token, "title": title}
                cfg["docs"].append(entry)
                if entries is not cfg["docs"]:
                    entries.append(entry)
                save_json(CONFIG_PATH, cfg)
                print(f"[NEW] {name} -> 已建飞书文档 {token}")
            missing = []

        results = []
        for e in entries:
            try:
                r = sync_one(e, cfg, state, opts)
            except Exception as exc:
                r = {"file": e["file"], "action": "error", "status": "error", "detail": f"未捕获异常：{exc}"}
            results.append(r)

        state["updated_at"] = now_text()
        if not opts.check:
            save_json(STATE_PATH, state)

        pushed = [r for r in results if r["action"] in ("pushed", "html")]
        conflicts = [r for r in results if r["status"] == "conflict"]
        errors = [r for r in results if r["status"] == "error"]
        drifts = [r for r in results if r["status"] == "drift"]

        if opts.json:
            print(json.dumps({
                "time": now_text(),
                "synced": [{"file": r["file"], "action": r["action"]} for r in pushed],
                "skipped": [r["file"] for r in results if r["action"] == "skip"],
                "conflicts": [{"file": r["file"], "detail": r["detail"]} for r in conflicts],
                "errors": [{"file": r["file"], "detail": r["detail"]} for r in errors],
                "drift": [{"file": r["file"], "detail": r["detail"]} for r in drifts],
                "unregistered": missing,
                "exit": 2 if (conflicts or drifts) else (1 if errors else 0),
            }, ensure_ascii=False, indent=2))
        elif not opts.quiet or conflicts or errors or drifts or missing:
            print(f"[{now_text()}] 同步 {len(pushed)} 份 / 跳过 {len([r for r in results if r['action']=='skip'])} 份")
            for r in results:
                if r["action"] != "skip":
                    print(f"  - {r['file']}: {r['action']} {r['detail']}")
            for name in missing:
                print(f"  ! 未登记：{name}（用 --create-missing 自动建飞书文档）")

        append_log(
            f"{now_text()} synced={len(pushed)} skipped="
            f"{len([r for r in results if r['action']=='skip'])} conflicts={len(conflicts)} "
            f"errors={len(errors)} drift={len(drifts)} unregistered={len(missing)}"
        )
        for r in conflicts + errors + drifts:
            append_log(f"  ! {r['file']}: {r['action']} {r['detail']}")

        if conflicts or drifts:
            return 2
        if errors:
            return 1
        return 0
    finally:
        if not opts.watch:
            release_lock()


if __name__ == "__main__":
    main()
