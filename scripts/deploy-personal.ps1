<#
.SYNOPSIS
  ClientFlow 个人正式版一体化检查、Supabase 数据库迁移与安全上线脚本。

.DESCRIPTION
  按顺序执行 6 道检查与发布步骤（兼容 Windows PowerShell 5.1）：
    1. Git 分支核对与隐私泄露扫描（拦截 .xlsx/.xls/.csv/.env.local）
    2. 代码质量验证（npm run verify，或 -SkipVerify 走快速验证）
    3. 核对 Supabase 已关联的个人正式库并打印 migration list
    4. Supabase db push --dry-run 预览即将执行的 SQL
    5. 人工二次确认后执行 npx supabase db push --linked 并复核结果
    6. 仅推送到私有远端 personal (HEAD:main) 触发 Vercel 部署（绝不碰 origin）

.EXAMPLE
  npm run deploy:personal:check
  npm run deploy:personal
  powershell -ExecutionPolicy Bypass -File scripts/deploy-personal.ps1 -SkipVerify
#>

[CmdletBinding()]
param(
  [switch]$CheckOnly,
  [switch]$SkipVerify,
  [switch]$SkipGitPush,
  [string]$ExpectedProjectRef = ""
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
Set-Location $RepoRoot

function Write-Step([string]$Title) {
  Write-Host ""
  Write-Host "============================================================" -ForegroundColor Cyan
  Write-Host "  $Title" -ForegroundColor Cyan
  Write-Host "============================================================" -ForegroundColor Cyan
}

function Write-Ok([string]$Msg) {
  Write-Host "[OK] $Msg" -ForegroundColor Green
}

function Write-Warn([string]$Msg) {
  Write-Host "[WARN] $Msg" -ForegroundColor Yellow
}

function Fail([string]$Msg) {
  Write-Host "[FAIL] $Msg" -ForegroundColor Red
  exit 1
}

function Invoke-Checked([string]$Command, [string[]]$Arguments, [string]$FailMessage) {
  & $Command @Arguments
  if ($LASTEXITCODE -ne 0) {
    Fail "$FailMessage (exit code: $LASTEXITCODE)"
  }
}

# ---------------------------------------------------------------------------
# [1/6] Git 分支与敏感文件/工作簿泄露检查
# ---------------------------------------------------------------------------
Write-Step "[1/6] Git 分支与敏感文件/工作簿泄露检查"

$currentBranch = (git rev-parse --abbrev-ref HEAD).Trim()
if ($LASTEXITCODE -ne 0) {
  Fail "无法读取当前 Git 分支，请确认在仓库目录运行。"
}
if ($currentBranch -ne "personal") {
  Fail "当前分支是 '$currentBranch'，个人正式版上线必须在 'personal' 分支执行，已中止。"
}
Write-Ok "当前分支: $currentBranch"

$personalRemote = (git remote get-url personal 2>$null)
if (-not $personalRemote) {
  Fail "未找到私有远端 'personal'，请先配置 git remote add personal <私有仓库地址>。"
}
Write-Ok "私有远端 personal: $personalRemote"

# 检查已追踪或待提交文件是否混入真实 Excel / CSV / 本地 .env 密钥
$trackedFiles = git ls-files
$statusLines = git status --porcelain
$candidatePaths = @()
$candidatePaths += $trackedFiles
foreach ($line in $statusLines) {
  if ($line.Length -gt 3) {
    $candidatePaths += $line.Substring(3).Trim().Trim('"')
  }
}
$candidatePaths = $candidatePaths | Sort-Object -Unique

$leaks = @()
foreach ($path in $candidatePaths) {
  if ($path -match '(?i)\.(xlsx|xls|csv)$') {
    # 允许测试夹具目录以外的真实表格拦截
    if ($path -notmatch '(?i)^tests/') {
      $leaks += $path
    }
  }
  elseif ($path -match '(?i)(^|/)\.env(\.|$)' -and $path -notmatch '(?i)\.env\.example$') {
    $leaks += $path
  }
}

if ($leaks.Count -gt 0) {
  Write-Host "检测到疑似真实表格或本地密钥文件：" -ForegroundColor Red
  foreach ($f in $leaks) {
    Write-Host "  - $f" -ForegroundColor Red
  }
  Fail "为防止泄露客户数据或密钥，脚本已中止！请先移出工作区或加入 .gitignore。"
}
Write-Ok "敏感文件与工作簿扫描通过（未发现 .xlsx/.xls/.csv 或 .env.local 混入）。"

# ---------------------------------------------------------------------------
# [2/6] 代码质量与单元测试验证
# ---------------------------------------------------------------------------
Write-Step "[2/6] 代码质量与单元测试验证"

if ($SkipVerify) {
  Write-Warn "已启用 -SkipVerify：仅执行 TypeScript 检查与 OTI 核心单测。"
  Invoke-Checked "npx.cmd" @("tsc", "--noEmit") "TypeScript 类型检查失败"
  Invoke-Checked "npx.cmd" @("vitest", "run", "tests/unit/oti-search.test.ts", "tests/unit/directory.test.ts") "OTI 单元测试失败"
  Write-Ok "快速验证全部通过。"
}
else {
  Write-Host "正在运行 npm run verify（Lint + Format + Typecheck + Test + Build）..."
  Invoke-Checked "npm.cmd" @("run", "verify") "npm run verify 未通过，请先修复报错再上线"
  Write-Ok "全仓 verify 全部通过。"
}

# ---------------------------------------------------------------------------
# [3/6] Supabase 目标库核对与迁移状态检查
# ---------------------------------------------------------------------------
Write-Step "[3/6] Supabase 目标库核对与迁移状态检查"

$linkedJsonPath = Join-Path $RepoRoot "supabase\.temp\linked-project.json"
$linkedRefPath = Join-Path $RepoRoot "supabase\.temp\project-ref"
$linkedRef = ""
$linkedName = "(未知项目名)"

if (Test-Path $linkedJsonPath) {
  try {
    $meta = Get-Content $linkedJsonPath -Raw | ConvertFrom-Json
    if ($meta.ref) { $linkedRef = [string]$meta.ref }
    if ($meta.name) { $linkedName = [string]$meta.name }
  }
  catch {
    Write-Warn "读取 supabase/.temp/linked-project.json 失败，尝试回退读取 project-ref。"
  }
}
if (-not $linkedRef -and (Test-Path $linkedRefPath)) {
  $linkedRef = (Get-Content $linkedRefPath -Raw).Trim()
}

if (-not $linkedRef) {
  Fail "当前仓库尚未关联 Supabase 项目。请先运行: npx supabase link --project-ref <你的个人正式库ref>"
}

Write-Host "当前关联的 Supabase 项目：" -ForegroundColor White
Write-Host "  项目名     : $linkedName" -ForegroundColor Yellow
Write-Host "  ProjectRef : $linkedRef" -ForegroundColor Yellow

if ($ExpectedProjectRef -and $linkedRef -ne $ExpectedProjectRef) {
  Fail "关联的 ProjectRef ($linkedRef) 与期望的个人正式库 ($ExpectedProjectRef) 不一致！请重新 link 后再运行。"
}

Write-Host ""
Write-Host "正在查询远端迁移对照表（只读）..."
Invoke-Checked "npx.cmd" @("supabase", "migration", "list", "--linked") "无法读取 Supabase 迁移列表，请检查登录态或网络"

# ---------------------------------------------------------------------------
# [4/6] Supabase 迁移演练预览（Dry-Run）
# ---------------------------------------------------------------------------
Write-Step "[4/6] Supabase 迁移演练预览（db push --dry-run）"

Invoke-Checked "npx.cmd" @("supabase", "db", "push", "--linked", "--dry-run") "Supabase dry-run 演练失败，请先排查 SQL 或历史迁移状态"
Write-Ok "Dry-Run 预览完成。"

if ($CheckOnly) {
  Write-Host ""
  Write-Ok "CheckOnly 模式完成：未修改数据库，未推送 Git。如需正式上线，请不带 -CheckOnly 再运行一次。"
  exit 0
}

# ---------------------------------------------------------------------------
# [5/6] 二次确认并正式执行数据库迁移
# ---------------------------------------------------------------------------
Write-Step "[5/6] 执行 Supabase 数据库迁移"

$dbAnswer = Read-Host "确认将待应用的迁移推送到个人正式库 [$linkedName / $linkedRef]？（输入 yes 执行 / skip 跳过迁移 / 其他键退出）"
if ($dbAnswer -eq "yes") {
  Invoke-Checked "npx.cmd" @("supabase", "db", "push", "--linked") "Supabase db push 失败"
  Write-Ok "数据库迁移推送成功！正在复核远端迁移表..."
  Invoke-Checked "npx.cmd" @("supabase", "migration", "list", "--linked") "复核 migration list 失败"
}
elseif ($dbAnswer -eq "skip") {
  Write-Warn "已按你的要求跳过数据库迁移步骤。"
}
else {
  Fail "用户取消上线流程。"
}

# ---------------------------------------------------------------------------
# [6/6] 安全推送代码到私有仓库 personal/main（触发 Vercel 部署）
# ---------------------------------------------------------------------------
Write-Step "[6/6] 推送代码到私有远端 personal (HEAD -> main)"

if ($SkipGitPush) {
  Write-Warn "已启用 -SkipGitPush，跳过 Git 推送。"
  Write-Ok "全部流程结束！"
  exit 0
}

$dirty = git status --porcelain
if ($dirty) {
  Write-Warn "工作区存在尚未提交的修改："
  git status -sb
  Write-Host ""
  Write-Host "请先 git add / git commit 提交你想上线的改动后再运行推送，避免误推未整理的代码。" -ForegroundColor Yellow
  exit 0
}

$aheadCount = (git rev-list --count personal/main..HEAD 2>$null)
if (-not $aheadCount -or [int]$aheadCount -eq 0) {
  Write-Ok "本地 personal 分支已与 personal/main 同步，无需重复推送。"
  exit 0
}

Write-Host "即将推送以下 $aheadCount 个提交到私有仓库 personal/main（不会触碰公开库 origin）：" -ForegroundColor White
git log --oneline personal/main..HEAD
Write-Host ""

$pushAnswer = Read-Host "确认执行 git push personal HEAD:main 触发 Vercel 个人正式版部署？（输入 yes 继续，其他键取消）"
if ($pushAnswer -ne "yes") {
  Write-Warn "已取消 Git 推送（数据库迁移已完成）。"
  exit 0
}

Invoke-Checked "git" @("push", "personal", "HEAD:main") "推送到 personal/main 失败"

Write-Host ""
Write-Ok "上线完成！代码已安全推送到 personal/main，Vercel 将自动开始构建部署。"
Write-Host "后续确认清单：" -ForegroundColor Cyan
Write-Host "  1. 在 Vercel 个人正式版 Deployments 页等待状态变为 Ready"
Write-Host "  2. 登录个人正式站打开 /clients/directory 验证新界面与并发搜索"
Write-Host "  3. 确认 Demo 站点未开启 ENABLE_OTI_DIRECTORY / ENABLE_OTI_SEARCH"
