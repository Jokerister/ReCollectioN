param(
    [ValidatePattern('^[0-9]+\.[0-9]+\.[0-9]+$')]
    [string]$Version = '0.3.0',
    [string]$SevenZip,
    [switch]$SkipBuild,
    [string]$UpdateUrl,
    [string]$ReleaseBaseUrl,
    [switch]$AddOnOnly,
    [string]$KeepLauncherJson,
    [string]$MigrateUrl,
    [string]$AndroidApk,
    [string]$NoticeJson
)

$ErrorActionPreference = 'Stop'
if (-not $AddOnOnly) {
    if (-not $SevenZip) {
        $onPath = Get-Command 7z.exe -ErrorAction SilentlyContinue
        $SevenZip = if ($onPath) { $onPath.Source } else { Join-Path $env:ProgramFiles '7-Zip/7z.exe' }
    }
    if (-not (Test-Path -LiteralPath $SevenZip -PathType Leaf)) {
        throw 'Install 7-Zip or pass -SevenZip with the path to 7z.exe.'
    }
    $SevenZip = (Resolve-Path -LiteralPath $SevenZip).Path
}

Push-Location $PSScriptRoot
try {
    if (-not $SkipBuild) {
        npm --prefix viewer ci --no-audit --no-fund
        if ($LASTEXITCODE -ne 0) { throw "npm ci failed ($LASTEXITCODE)" }
        npm --prefix viewer run build
        if ($LASTEXITCODE -ne 0) { throw "Viewer build failed ($LASTEXITCODE)" }
        if (-not $AddOnOnly) {
            dotnet publish launcher/ReZeroSetup.csproj -c Release -r win-x64 --self-contained true -p:RuntimeFrameworkVersion=8.0.34 -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:DebugType=None -p:Version=$Version -o out/publish
            if ($LASTEXITCODE -ne 0) { throw "Launcher build failed ($LASTEXITCODE)" }
        }
    }

    $pyArgs = @('tools/package_release.py', '--version', $Version)
    if ($SevenZip) { $pyArgs += @('--seven-zip', $SevenZip) }
    if ($UpdateUrl) { $pyArgs += @('--update-url', $UpdateUrl) }
    if ($ReleaseBaseUrl) { $pyArgs += @('--release-base-url', $ReleaseBaseUrl) }
    if ($AddOnOnly) { $pyArgs += '--addon-only' }
    if ($KeepLauncherJson) { $pyArgs += @('--keep-launcher-json', $KeepLauncherJson) }
    if ($MigrateUrl) { $pyArgs += @('--migrate-url', $MigrateUrl) }
    if ($AndroidApk) { $pyArgs += @('--android-apk', $AndroidApk) }
    if ($NoticeJson) { $pyArgs += @('--notice-json', $NoticeJson) }

    python @pyArgs
    if ($LASTEXITCODE -ne 0) { throw "Packaging failed ($LASTEXITCODE)" }
} finally {
    Pop-Location
}
