param(
    [ValidatePattern('^[0-9]+\.[0-9]+\.[0-9]+$')]
    [string]$Version = '0.2.0',
    [string]$SevenZip,
    [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'
if (-not $SevenZip) {
    $onPath = Get-Command 7z.exe -ErrorAction SilentlyContinue
    $SevenZip = if ($onPath) { $onPath.Source } else { Join-Path $env:ProgramFiles '7-Zip/7z.exe' }
}
if (-not (Test-Path -LiteralPath $SevenZip -PathType Leaf)) {
    throw 'Install 7-Zip or pass -SevenZip with the path to 7z.exe.'
}
$SevenZip = (Resolve-Path -LiteralPath $SevenZip).Path

Push-Location $PSScriptRoot
try {
    if (-not $SkipBuild) {
        npm --prefix viewer ci --no-audit --no-fund
        if ($LASTEXITCODE -ne 0) { throw "npm ci failed ($LASTEXITCODE)" }
        npm --prefix viewer run build
        if ($LASTEXITCODE -ne 0) { throw "Viewer build failed ($LASTEXITCODE)" }
        dotnet publish launcher/ReZeroSetup.csproj -c Release -r win-x64 --self-contained true -p:RuntimeFrameworkVersion=8.0.34 -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:DebugType=None -o out/publish
        if ($LASTEXITCODE -ne 0) { throw "Launcher build failed ($LASTEXITCODE)" }
    }
    python tools/package_release.py --version $Version --seven-zip $SevenZip
    if ($LASTEXITCODE -ne 0) { throw "Packaging failed ($LASTEXITCODE)" }
} finally {
    Pop-Location
}
