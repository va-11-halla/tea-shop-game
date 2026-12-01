<#
.SYNOPSIS
    把 gamedev 技能库链接进 WorkBuddy 的 skills 目录，换主机后一条命令恢复。

.DESCRIPTION
    技能库本体放在 D:\gamedev\tools\awesome-gamedev-agent-skills，
    通过目录联接（junction）挂到 %USERPROFILE%\.workbuddy\skills\<技能名>，
    这样 79 个技能 + 1 个 router 能被自动加载，而不用把文件复制两份。

    junction 不需要管理员权限，但需要目标卷为 NTFS。
    已存在同名真实目录时不会覆盖，只报冲突。

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts\link-skills.ps1

.EXAMPLE
    # 先看会做什么，不实际创建
    powershell -ExecutionPolicy Bypass -File scripts\link-skills.ps1 -WhatIf
#>
[CmdletBinding(SupportsShouldProcess = $true)]
param(
    [string]$SkillSource = 'D:\gamedev\tools\awesome-gamedev-agent-skills',

    [string]$Target = (Join-Path $env:USERPROFILE '.workbuddy\skills'),

    # 目标已存在且是链接时，删掉重建
    [switch]$Force
)

$ErrorActionPreference = 'Stop'

function Write-Step($msg) { Write-Host "  $msg" }
function Write-Ok($msg) { Write-Host "  [ OK ] $msg" -ForegroundColor Green }
function Write-Skip($msg) { Write-Host "  [SKIP] $msg" -ForegroundColor DarkGray }
function Write-Warn2($msg) { Write-Host "  [WARN] $msg" -ForegroundColor Yellow }

Write-Host ""
Write-Host "gamedev 技能挂载" -ForegroundColor Cyan
Write-Host ("-" * 60)

# ── 检查源 ────────────────────────────────────────────────
if (-not (Test-Path $SkillSource)) {
    Write-Warn2 "技能源不存在：$SkillSource"
    Write-Host ""
    Write-Host "  先克隆（国内建议配代理或走镜像）：" -ForegroundColor Yellow
    Write-Host "    git clone https://github.com/gamedev-skills/awesome-gamedev-agent-skills.git `"$SkillSource`""
    Write-Host ""
    exit 1
}

$skillsRoot = Join-Path $SkillSource 'skills'
$routerDir = Join-Path $SkillSource 'router'

if (-not (Test-Path $skillsRoot)) {
    Write-Warn2 "源仓库结构不对，找不到 $skillsRoot"
    exit 1
}

if (-not (Test-Path $Target)) {
    if ($PSCmdlet.ShouldProcess($Target, '创建目录')) {
        New-Item -ItemType Directory -Path $Target -Force | Out-Null
    }
}

Write-Step "源   : $SkillSource"
Write-Step "目标 : $Target"
Write-Host ""

# ── 收集技能 ──────────────────────────────────────────────
$pairs = @()
Get-ChildItem -Path $skillsRoot -Recurse -Filter 'SKILL.md' -File | ForEach-Object {
    $dir = $_.Directory
    $pairs += [pscustomobject]@{ Name = $dir.Name; Path = $dir.FullName }
}

# router 单独一条，改名成 gamedev-router 免得和其他叫 router 的技能撞名
if (Test-Path (Join-Path $routerDir 'SKILL.md')) {
    $pairs += [pscustomobject]@{ Name = 'gamedev-router'; Path = $routerDir }
}

if ($pairs.Count -eq 0) {
    Write-Warn2 "没找到任何 SKILL.md，检查源仓库是否完整"
    exit 1
}

$dupes = $pairs | Group-Object Name | Where-Object Count -gt 1
if ($dupes) {
    Write-Warn2 "存在重名技能，只保留第一个："
    $dupes | ForEach-Object { Write-Step ("  " + $_.Name) }
    $seen = @{}
    $pairs = $pairs | Where-Object {
        if ($seen[$_.Name]) { $false } else { $seen[$_.Name] = $true; $true }
    }
}

Write-Step "待挂载 $($pairs.Count) 项"
Write-Host ""

# ── 建链接 ────────────────────────────────────────────────
$created = 0
$skipped = 0
$conflict = 0
$failed = 0

foreach ($item in $pairs) {
    $link = Join-Path $Target $item.Name
    $existing = $null
    try { $existing = Get-Item -LiteralPath $link -Force -ErrorAction Stop } catch { $existing = $null }

    if ($existing) {
        $isLink = ($existing.LinkType -eq 'Junction') -or ($existing.LinkType -eq 'SymbolicLink')
        if ($isLink -and $Force) {
            if ($PSCmdlet.ShouldProcess($link, '删除旧链接并重建')) {
                # 只删链接本身，不动源目录
                [System.IO.Directory]::Delete($link, $false)
            }
        }
        elseif ($isLink) {
            Write-Skip "$($item.Name)（已挂载）"
            $skipped++
            continue
        }
        else {
            Write-Warn2 "$($item.Name) 目标是真实目录，不覆盖。请手动确认后删除"
            $conflict++
            continue
        }
    }

    if ($PSCmdlet.ShouldProcess($link, "链接到 $($item.Path)")) {
        try {
            New-Item -ItemType Junction -Path $link -Target $item.Path -ErrorAction Stop | Out-Null
            $created++
        }
        catch {
            Write-Warn2 "$($item.Name) 创建失败：$($_.Exception.Message)"
            $failed++
        }
    }
}

Write-Host ""
Write-Host ("-" * 60)
Write-Host ("  新建 $created   已存在 $skipped   冲突 $conflict   失败 $failed") -ForegroundColor Cyan

if ($failed -eq 0 -and $conflict -eq 0) {
    Write-Host ""
    Write-Host "  技能已就位。重开一次会话，让 WorkBuddy 重新扫描 skills 目录。" -ForegroundColor Green
    Write-Host "  验证：node scripts/check-toolchain.mjs" -ForegroundColor Green
}
else {
    Write-Host ""
    Write-Warn2 "有未完成的项，按上面的提示处理后重跑本脚本"
    exit 2
}
