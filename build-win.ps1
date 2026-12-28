$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$version = '45.8.2'
$sha = '995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3'
if (-not (Test-Path 'tools')) { New-Item -Path 'tools' -ItemType Directory | Out-Null }
$archive = "tools\electron-v$version-win32-x64.zip"
if (-not (Test-Path $archive)) {
 Invoke-WebRequest -Uri "https://github.com/electron/electron/releases/download/v$version/electron-v$version-win32-x64.zip" -OutFile $archive
}
if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $sha) { throw 'Unexpected Electron checksum.' }
Expand-Archive -LiteralPath $archive -DestinationPath 'tools\win32' -Force
npm.cmd ci
if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed.' }
node .\node_modules\typescript\bin\tsc --noEmit
if ($LASTEXITCODE -ne 0) { throw 'Types failed.' }
node .\make.mjs
if ($LASTEXITCODE -ne 0) { throw 'Bundle failed.' }
node .\test.cjs
if ($LASTEXITCODE -ne 0) { throw 'Tests failed.' }
node .\pack.mjs
if ($LASTEXITCODE -ne 0) { throw 'Windows packaging failed.' }
# Verify the icon returned by the Windows shell, not only the source file.
Add-Type -AssemblyName System.Drawing
$executable = Join-Path -Path $PSScriptRoot -ChildPath 'build\Bibliotheca-1.0.0\Bibliotheca.exe'
$shellIcon = [System.Drawing.Icon]::ExtractAssociatedIcon($executable)
if (-not $shellIcon) { throw 'Missing Windows application icon.' }
try {
    $bitmap = $shellIcon.ToBitmap()
    try {
        $dark = 0
        $light = 0
        for ($y = 0; $y -lt $bitmap.Height; $y++) {
            for ($x = 0; $x -lt $bitmap.Width; $x++) {
                $c = $bitmap.GetPixel($x, $y)
                if ($c.A -lt 128) { continue }
                if ([Math]::Abs([int]$c.G - $c.R) -gt 4 -or [Math]::Abs([int]$c.B - $c.R) -gt 4) { throw 'Unexpected color in the Windows application icon.' }
                if ($c.R -lt 60) { $dark++ }
                if ($c.R -gt 170) { $light++ }
            }
        }
        if ($dark -eq 0 -or $light -eq 0) { throw 'Incomplete Windows icon.' }
    } finally { $bitmap.Dispose() }
} finally { $shellIcon.Dispose() }
Write-Output 'Ready in build\Bibliotheca-1.0.0\Bibliotheca.exe'

