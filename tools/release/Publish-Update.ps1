param(
    [Parameter(Mandatory)]
    [ValidatePattern('^[0-9]+\.[0-9]+\.[0-9]+$')]
    [string]$Version,
    [string]$Repo = 'Jokerister/ReCollectioN',
    [switch]$AddOnOnly,
    [string]$MigrateToUrl,
    [string]$SevenZip,
    [string]$Notes
)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$updateUrl = "https://github.com/$Repo/releases/latest/download/feed.json"
$releaseBaseUrl = "https://github.com/$Repo/releases/download/v$Version"
$keepLauncherFile = $null

Push-Location $repoRoot
try {
    if ($AddOnOnly) {
        try {
            $remoteFeed = Invoke-RestMethod -Uri $updateUrl -TimeoutSec 15
            if ($remoteFeed -and $remoteFeed.launcher) {
                $keepLauncherFile = Join-Path $env:TEMP "recollection-launcher-$Version.json"
                $json = $remoteFeed.launcher | ConvertTo-Json -Depth 10
                [System.IO.File]::WriteAllText($keepLauncherFile, $json, [System.Text.UTF8Encoding]::new($false))
            }
        } catch {
            Write-Warning "Could not fetch existing launcher metadata from ${updateUrl}: $_"
        }
    }

    $buildParams = @{
        Version = $Version
        UpdateUrl = $updateUrl
        ReleaseBaseUrl = $releaseBaseUrl
    }
    if ($AddOnOnly) { $buildParams['AddOnOnly'] = $true }
    if ($keepLauncherFile) { $buildParams['KeepLauncherJson'] = $keepLauncherFile }
    if ($MigrateToUrl) { $buildParams['MigrateUrl'] = $MigrateToUrl }
    if ($SevenZip) { $buildParams['SevenZip'] = $SevenZip }

    & "$repoRoot\Build-Release.ps1" @buildParams

    $remoteFeedPath = Join-Path $repoRoot 'out\feed-remote.json'
    $feedUploadPath = Join-Path $repoRoot 'out\feed.json'
    Copy-Item -LiteralPath $remoteFeedPath -Destination $feedUploadPath -Force

    $assets = @(
        $feedUploadPath,
        (Join-Path $repoRoot "out\ReCollectioN-AddOn-$Version.zip")
    )
    if (-not $AddOnOnly) {
        $assets += (Join-Path $repoRoot "out\ReCollectioN-Launcher-$Version.zip")
    }

    $releaseNotes = if ($Notes) { $Notes } elseif ($AddOnOnly) { "ReCollectioN add-on update v$Version" } else { "ReCollectioN v$Version" }
    gh release create "v$Version" @assets -R $Repo --title "v$Version" --notes $releaseNotes
    if ($LASTEXITCODE -ne 0) { throw "gh release create failed ($LASTEXITCODE)" }
} finally {
    if ($keepLauncherFile -and (Test-Path -LiteralPath $keepLauncherFile)) {
        Remove-Item -LiteralPath $keepLauncherFile -Force -ErrorAction SilentlyContinue
    }
    Pop-Location
}
