param(
    [string]$Sdk = "$env:LOCALAPPDATA\Android\Sdk",
    [string]$Jdk = 'C:\Program Files\Android\Android Studio\jre',
    [string]$DebugKey = "$env:USERPROFILE\.android\debug.keystore",
    [string]$Keystore = '',
    [string]$KeyAlias = 'androiddebugkey',
    [string]$KeystorePass = 'android',
    [string]$KeyPass = 'android',
    [string]$ViewerVersion = '',
    [switch]$Release
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$tools = Join-Path $Sdk 'build-tools\31.0.0'
$androidJar = Join-Path $Sdk 'platforms\android-31\android.jar'
$bin = Join-Path $Jdk 'bin'
$stage = Join-Path $repo ('out\android-work\' + [Guid]::NewGuid().ToString('N'))
[xml]$manifest = Get-Content -Raw "$PSScriptRoot\AndroidManifest.xml"
$version = $manifest.manifest.GetAttribute('versionName', 'http://schemas.android.com/apk/res/android')
$out = Join-Path $repo "out\ReCollectioN-Android-$version.apk"
function Invoke-BuildTool([string]$Tool, [string[]]$ArgumentList) {
    & $Tool @ArgumentList
    if ($LASTEXITCODE -ne 0) { throw "Build tool failed: $Tool ($LASTEXITCODE)" }
}
$cache = Join-Path $repo 'out\android-dependencies'
New-Item -ItemType Directory -Force -Path "$stage\classes", "$stage\assets\notices", $cache | Out-Null
$dexer = Join-Path $cache 'r8-8.3.37.jar'
$dexerHash = '59753e70a74f918389cc87f1b7d66b5c0862932559167425708ded159e3de439'
if (-not (Test-Path -LiteralPath $dexer) -or (Get-FileHash -LiteralPath $dexer).Hash -ne $dexerHash) {
    Invoke-WebRequest -UseBasicParsing -Uri 'https://dl.google.com/dl/android/maven2/com/android/tools/r8/8.3.37/r8-8.3.37.jar' -OutFile $dexer -TimeoutSec 60
}
if ((Get-FileHash -LiteralPath $dexer).Hash -ne $dexerHash) { throw 'Bad D8 checksum' }
Copy-Item -LiteralPath "$repo\launcher\Startup.html" -Destination "$stage\assets\startup.html"
Invoke-BuildTool 'npm.cmd' @('--prefix',"$repo\viewer",'run','build')
# Use jar for nested viewer files. aapt2 on Windows can write backslashes in nested APK entry names.
$viewerPayload = Join-Path $stage 'viewer-payload'
New-Item -ItemType Directory -Path "$viewerPayload\assets" | Out-Null
Copy-Item -LiteralPath "$repo\viewer\dist" -Destination "$viewerPayload\assets\viewer" -Recurse
if (-not $ViewerVersion) {
    [xml]$csproj = Get-Content -Raw "$repo\launcher\ReZeroSetup.csproj"
    $ViewerVersion = ($csproj.Project.PropertyGroup | Where-Object { $_.Version } | Select-Object -First 1 -ExpandProperty Version).Trim()
}
if ($ViewerVersion) {
    [IO.File]::WriteAllText("$viewerPayload\assets\viewer\.version", $ViewerVersion, [Text.UTF8Encoding]::new($false))
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$jars = @(foreach ($item in (Get-Content -Raw "$PSScriptRoot\dependencies.json" | ConvertFrom-Json)) {
    $name = [IO.Path]::GetFileName(([Uri]$item.url).AbsolutePath)
    $file = Join-Path $cache $name
    if (-not (Test-Path -LiteralPath $file) -or (Get-FileHash -LiteralPath $file).Hash -ne $item.sha256) {
        Invoke-WebRequest -UseBasicParsing -Uri $item.url -OutFile $file -TimeoutSec 60
    }
    if ((Get-FileHash -LiteralPath $file).Hash -ne $item.sha256) { throw "Bad dependency checksum: $name" }
    $archive = [IO.Compression.ZipFile]::OpenRead($file)
    try {
        foreach ($entry in $archive.Entries) {
            if ($entry.Name -match '^(LICENSE|NOTICE|COPYING)(\..*)?$') {
                $notice = Join-Path "$stage\assets\notices" ($name + '-' + $entry.Name)
                [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $notice, $true)
            }
        }
    } finally { $archive.Dispose() }
    $file
})
$sources = @(Get-ChildItem "$PSScriptRoot\src" -Recurse -File -Filter '*.java' | ForEach-Object FullName)
Invoke-BuildTool "$bin\javac.exe" (@('--release','8','-encoding','UTF-8','-classpath',((@($androidJar) + $jars) -join ';'),'-d',"$stage\classes") + $sources)
Invoke-BuildTool "$bin\jar.exe" @('cf',"$stage\classes.jar",'-C',"$stage\classes",'.')
Invoke-BuildTool "$bin\java.exe" (@('-cp',$dexer,'com.android.tools.r8.D8','--min-api','26','--lib',$androidJar,'--output',$stage,"$stage\classes.jar") + $jars)
Invoke-BuildTool "$tools\aapt2.exe" @('compile','--dir',"$PSScriptRoot\res",'-o',"$stage\resources.zip")
Invoke-BuildTool "$tools\aapt2.exe" @('link','-I',$androidJar,'-A',"$stage\assets",'--manifest',"$PSScriptRoot\AndroidManifest.xml",'-o',"$stage\raw.apk","$stage\resources.zip")
Invoke-BuildTool "$bin\jar.exe" @('uf',"$stage\raw.apk",'-C',$viewerPayload,'assets/viewer')
foreach ($dex in (Get-ChildItem -LiteralPath $stage -Filter 'classes*.dex')) {
    Invoke-BuildTool "$bin\jar.exe" @('uf',"$stage\raw.apk",'-C',$stage,$dex.Name)
}
Invoke-BuildTool "$tools\zipalign.exe" @('-f','4',"$stage\raw.apk","$stage\aligned.apk")
$signingKey = if ($Keystore) { $Keystore } else { $DebugKey }
if ($Release -and -not $Keystore) {
    throw 'Release builds require -Keystore <path> (and -KeyAlias).'
}
if ($Keystore) {
    if (-not (Test-Path -LiteralPath $signingKey)) {
        throw "Release keystore not found: $signingKey"
    }
    if ($env:RECOLLECTION_KS_PASS -and $KeystorePass -eq 'android') { $KeystorePass = $env:RECOLLECTION_KS_PASS }
    if ($env:RECOLLECTION_KEY_PASS -and $KeyPass -eq 'android') { $KeyPass = $env:RECOLLECTION_KEY_PASS }
} else {
    if (-not (Test-Path -LiteralPath $signingKey)) {
        New-Item -ItemType Directory -Force -Path (Split-Path -Parent $signingKey) | Out-Null
        Invoke-BuildTool "$bin\keytool.exe" @('-genkeypair','-keystore',$signingKey,'-storepass','android','-keypass','android','-alias','androiddebugkey','-keyalg','RSA','-keysize','2048','-validity','10000','-dname','CN=Android Debug,O=Android,C=US')
    }
}
Invoke-BuildTool "$bin\java.exe" @('-jar',"$tools\lib\apksigner.jar",'sign','--ks',$signingKey,'--ks-key-alias',$KeyAlias,'--ks-pass',"pass:$KeystorePass",'--key-pass',"pass:$KeyPass",'--v4-signing-enabled','false','--out',$out,"$stage\aligned.apk")
Invoke-BuildTool "$bin\java.exe" @('-jar',"$tools\lib\apksigner.jar",'verify','--verbose',$out)
$archive = [IO.Compression.ZipFile]::OpenRead($out)
try {
    $viewerRoot = "$viewerPayload\assets\viewer"
    foreach ($file in (Get-ChildItem -LiteralPath $viewerRoot -Recurse -File)) {
        $relative = $file.FullName.Substring($viewerRoot.Length + 1).Replace('\','/')
        $entry = $archive.GetEntry("assets/viewer/$relative")
        if ($null -eq $entry -or $entry.Length -ne $file.Length) {
            throw "Incorrect viewer entry in signed APK: assets/viewer/$relative"
        }
    }
} finally {
    $archive.Dispose()
}
$hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $out).Hash.ToLowerInvariant()
Set-Content -Encoding ascii -LiteralPath "$out.sha256" -Value "$hash  $([IO.Path]::GetFileName($out))"
Write-Output $out
