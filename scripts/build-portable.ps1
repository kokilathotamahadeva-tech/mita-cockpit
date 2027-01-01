param(
  [string]$Version = ''
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$AppRoot = Split-Path -Parent $ScriptDir
$OutDir = Split-Path -Parent $AppRoot
$BundleName = '米塔驾驶舱_便携版'
$BundleDir = Join-Path $OutDir $BundleName
$BundleAppDir = Join-Path $BundleDir 'mita-cockpit'
$ReleaseDir = Join-Path $AppRoot 'release'
$ZipPath = Join-Path $ReleaseDir ''
$ExePath = Join-Path $OutDir '米塔驾驶舱.exe'

$PkgPath = Join-Path $AppRoot 'package.json'
$PkgJson = Get-Content -LiteralPath $PkgPath -Raw -Encoding UTF8 | ConvertFrom-Json
if ([string]::IsNullOrWhiteSpace($Version)) {
  $Version = [string]$PkgJson.version
} elseif ($Version -ne $PkgJson.version) {
  $PkgJson.version = $Version
  [System.IO.File]::WriteAllText($PkgPath, ($PkgJson | ConvertTo-Json -Depth 10), [System.Text.UTF8Encoding]::new($false))
}

Write-Host "[portable] Packaging Mita Cockpit v$Version (zero-aggression clean build)..."

# 1. Run AV hygiene check & build fresh native EXE first
node (Join-Path $ScriptDir 'verify-av-hygiene.mjs')
if ($LASTEXITCODE -ne 0) { throw 'verify-av-hygiene.mjs 未通过' }

& (Join-Path $ScriptDir 'build-exe.ps1')
if ($LASTEXITCODE -ne 0) { throw 'build-exe.ps1 失败' }

# 2. Locate official signed node.exe to bundle into runtime\node.exe
$NodeCmd = Get-Command node -ErrorAction Stop
$NodeExeSrc = $NodeCmd.Source
$NodeVer = (& $NodeExeSrc -v).Trim()
Write-Host "[portable] Bundling official Node runtime: $NodeExeSrc ($NodeVer)"

# 3. Clean & stage portable bundle directory (STRICTLY excluding local personal data/)
if (Test-Path -LiteralPath $BundleDir) {
  Remove-Item -LiteralPath $BundleDir -Recurse -Force
}
New-Item -ItemType Directory -Path $BundleAppDir -Force | Out-Null

Copy-Item -LiteralPath $ExePath -Destination (Join-Path $BundleDir '米塔驾驶舱.exe')
foreach ($f in @('package.json', 'cockpit-update.json', 'cockpit-announcement.json', 'mita-cockpit.cmd', 'LICENSE', 'README.md')) {
  $srcF = Join-Path $AppRoot $f
  if (Test-Path -LiteralPath $srcF) {
    Copy-Item -LiteralPath $srcF -Destination (Join-Path $BundleAppDir $f)
  }
}

foreach ($sub in @('src', 'public')) {
  Copy-Item -LiteralPath (Join-Path $AppRoot $sub) -Destination (Join-Path $BundleAppDir $sub) -Recurse -Force
}

$RuntimeDst = Join-Path $BundleAppDir 'runtime'
New-Item -ItemType Directory -Path $RuntimeDst -Force | Out-Null
Copy-Item -LiteralPath $NodeExeSrc -Destination (Join-Path $RuntimeDst 'node.exe')

$ReadmeText = @"
米塔驾驶舱 (Mita Cockpit) v$Version · 新电脑零依赖便携版
========================================================
官方模型对比站：https://compare.mitaaita.com/
GitHub 仓库：https://github.com/kokilathotamahadeva-tech/mita-cockpit

1. 直接双击本目录下的「米塔驾驶舱.exe」即可启动，无需安装 Node.js 或任何依赖。
2. 所有账号与凭据严格遵循零假数据原则，按账号独立目录使用 AES-256-GCM 离线加密存放在 mita-cockpit\data\，隐私零上传。
3. 官方登录默认通过系统默认浏览器隐私/无痕模式打开，多账号登录互不串号。
4. 支持 Codex / Claude CLI 原子热切、系统托盘右键同模型快捷切号，以及本地 OpenAI 兼容网关 429 自动故障接管。
5. 右键左上角袖珍米塔可换装 4K 原版米塔形象，连点 3 次可触发《MiSide》经典衣柜打响指剧情彩蛋。
"@
[System.IO.File]::WriteAllText((Join-Path $BundleDir '新电脑使用说明.txt'), $ReadmeText, [System.Text.UTF8Encoding]::new($true))

# 4. Create distributable ZIP in release/ + compute SHA-256
New-Item -ItemType Directory -Path $ReleaseDir -Force | Out-Null
$ReleaseZip = Join-Path $ReleaseDir "Mita-Cockpit-Portable-v$Version.zip"
if (Test-Path -LiteralPath $ReleaseZip) {
  Remove-Item -LiteralPath $ReleaseZip -Force
}
Write-Host "[portable] Compressing $ReleaseZip ..."
[System.IO.Compression.ZipFile]::CreateFromDirectory($BundleDir, $ReleaseZip, [System.IO.Compression.CompressionLevel]::Optimal, $true)

$zipInfo = Get-Item -LiteralPath $ReleaseZip
$sha256 = (Get-FileHash -LiteralPath $ReleaseZip -Algorithm SHA256).Hash.ToLowerInvariant()
$mb = [math]::Round($zipInfo.Length / 1MB, 2)

Write-Host "[portable] Done! Portable dir: $BundleDir"
Write-Host "[portable] Done! Portable ZIP: $($zipInfo.FullName) ($mb MB)"
Write-Host "[portable] Done! SHA-256: $sha256"
