$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$Compiler = Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$Output = Join-Path $Root 'src\DesktopBridge.exe'
& $Compiler /nologo /target:exe /optimize+ /codepage:65001 /out:$Output (Join-Path $Root 'launcher\DesktopBridge.cs')
if ($LASTEXITCODE -ne 0) { throw 'DesktopBridge compilation failed' }
