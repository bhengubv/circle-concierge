#Requires -Version 7.0
[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [ValidateSet('windows-x64', 'android-aab', 'wear-aab', 'web', 'linux-x64', 'macos-pkg')]
    [string]$Platform,

    [ValidateSet('arm64', 'x64')]
    [string]$MacArchitecture = 'arm64',

    [string]$OutputRoot = (Join-Path $PSScriptRoot 'output'),
    [string]$AndroidKeystorePath,
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$mobile = Join-Path $root 'Concierge/Concierge.csproj'
$wear = Join-Path $root 'Concierge.Wear/Concierge.Wear.csproj'
$web = Join-Path $root 'Concierge.Web/Concierge.Web.csproj'

& (Join-Path $PSScriptRoot 'Test-ConciergeReleasePreflight.ps1') | Out-Null

$requiredHost = switch ($Platform) {
    'windows-x64' { 'Windows' }
    { $_ -in 'android-aab', 'wear-aab' } { 'Windows' }
    'linux-x64' { 'Linux' }
    'macos-pkg' { 'macOS' }
    default { 'Any' }
}
$actualHost = if ($IsWindows) { 'Windows' } elseif ($IsLinux) { 'Linux' } elseif ($IsMacOS) { 'macOS' } else { 'Unknown' }
if ($requiredHost -ne 'Any' -and $actualHost -ne $requiredHost) {
    throw "$Platform must be published on $requiredHost; this host is $actualHost."
}

# Every invocation gets a new directory. A failed publish cannot be mistaken for
# yesterday's successful package, and this script never overwrites an old release.
$runId = [DateTimeOffset]::UtcNow.ToString('yyyyMMddTHHmmssZ') + '-' + [guid]::NewGuid().ToString('N').Substring(0, 8)
$runRoot = Join-Path $OutputRoot "$Platform/$runId"
$publish = Join-Path $runRoot 'publish'
$artifact = Join-Path $runRoot 'artifact'
$args = [Collections.Generic.List[string]]::new()
$args.Add('publish')
switch ($Platform) {
    'windows-x64' {
        $args.AddRange([string[]]@($mobile, '-c', 'Release', '-f', 'net10.0-windows10.0.19041.0',
            '-r', 'win-x64', '-p:TargetFrameworks=net10.0-windows10.0.19041.0',
            '-p:RuntimeIdentifierOverride=win-x64', '-p:WindowsPackageType=None',
            '-p:WindowsAppSDKSelfContained=true', '-p:SelfContained=true', '-o', $publish))
    }
    'android-aab' {
        $args.AddRange([string[]]@($mobile, '-c', 'Release', '-f', 'net10.0-android',
            '-p:AndroidPackageFormat=aab', '-o', $publish))
    }
    'wear-aab' {
        $args.AddRange([string[]]@($wear, '-c', 'Release', '-f', 'net10.0-android',
            '-p:AndroidPackageFormat=aab', '-o', $publish))
    }
    'web' {
        $args.AddRange([string[]]@($web, '-c', 'Release', '-f', 'net10.0', '-o', $publish))
    }
    'linux-x64' {
        # Linux runs the ASP.NET web head in a local browser; MAUI has no Linux
        # desktop target in Concierge.csproj. This is not a native Linux GUI.
        $args.AddRange([string[]]@($web, '-c', 'Release', '-f', 'net10.0',
            '-r', 'linux-x64', '--self-contained', 'true', '-o', $publish))
    }
    'macos-pkg' {
        $entitlements = Join-Path $root 'Concierge/Platforms/MacCatalyst/Entitlements.plist'
        $args.AddRange([string[]]@($mobile, '-c', 'Release', '-f', 'net10.0-maccatalyst',
            '-r', "maccatalyst-$MacArchitecture", '-p:TargetFrameworks=net10.0-maccatalyst',
            '-p:CreatePackage=true', '-p:EnableCodeSigning=true',
            '-p:EnablePackageSigning=true', '-p:UseHardenedRuntime=true',
            "-p:CodesignKey=$env:CONCIERGE_MAC_CODESIGN_KEY",
            "-p:CodesignProvision=$env:CONCIERGE_MAC_PROVISION",
            "-p:PackageSigningKey=$env:CONCIERGE_MAC_INSTALLER_KEY",
            "-p:CodesignEntitlements=$entitlements", '-o', $publish))
    }
}

# The repository's optional sibling CircleAI source is not present in an
# isolated checkout. Release restores use only the public feed and the
# checked-in local package folder; %3B is MSBuild's escaped list separator.
$localPackageFeed = Join-Path $root 'local-packages'
$args.Add("-p:RestoreSources=https://api.nuget.org/v3/index.json%3B$localPackageFeed")
$args.Add('--tl:off')

if (-not $DryRun -and $Platform -eq 'macos-pkg') {
    foreach ($key in @('CONCIERGE_MAC_CODESIGN_KEY', 'CONCIERGE_MAC_INSTALLER_KEY',
        'CONCIERGE_MAC_PROVISION')) {
        if (-not [Environment]::GetEnvironmentVariable($key)) {
            throw "$key is required for a signed Mac Catalyst package."
        }
    }
}
if (-not $DryRun -and $Platform -in 'android-aab', 'wear-aab') {
    if (-not $AndroidKeystorePath) {
        $AndroidKeystorePath = if ($env:CONCIERGE_ANDROID_KEYSTORE_PATH) {
            $env:CONCIERGE_ANDROID_KEYSTORE_PATH
        } else {
            Join-Path $env:USERPROFILE 'keystore/TheGeekAlias.keystore'
        }
    }
    if (-not (Test-Path -LiteralPath $AndroidKeystorePath -PathType Leaf) -or
        -not $env:ANDROID_KEYSTORE_PASS) {
        throw 'The production Android keystore and ANDROID_KEYSTORE_PASS are required.'
    }
    $keystore = (Resolve-Path -LiteralPath $AndroidKeystorePath).Path
    $args.Add("-p:AndroidSigningKeyStore=$keystore")
}
if ($DryRun) {
    # Signing identities and paths may be private. Show only the target and
    # projects; never print the full command or environment.
    Write-Output "Dry run: $Platform on $actualHost; project=$($args[1]); output=$runRoot"
    return
}

$sourceCommit = (& git -C $root rev-parse HEAD).Trim()
if ($LASTEXITCODE -ne 0 -or $sourceCommit -notmatch '^[0-9a-f]{40}$') {
    throw 'A source commit could not be established.'
}
$sourceStatus = @(& git -C $root status --porcelain=v1 --untracked-files=all)
if ($LASTEXITCODE -ne 0 -or $sourceStatus.Count) {
    throw 'Release builds require a clean, committed worktree.'
}
[IO.Directory]::CreateDirectory($publish) | Out-Null
[IO.Directory]::CreateDirectory($artifact) | Out-Null
& dotnet @args
if ($LASTEXITCODE -ne 0) { throw "$Platform publish failed with exit code $LASTEXITCODE." }

$package = switch ($Platform) {
    'windows-x64' {
        if (-not (Test-Path -LiteralPath (Join-Path $publish 'Concierge.exe'))) {
            throw 'Windows publish has no Concierge.exe.'
        }
        $path = Join-Path $artifact 'Concierge-Windows-x64.zip'
        Compress-Archive -Path (Join-Path $publish '*') -DestinationPath $path
        $path
    }
    { $_ -in 'android-aab', 'wear-aab' } {
        $found = @(Get-ChildItem -LiteralPath $publish -Filter '*Signed.aab' -File -Recurse)
        if ($found.Count -ne 1) { throw "Expected exactly one signed AAB; found $($found.Count)." }
        $path = Join-Path $artifact $found[0].Name
        Copy-Item -LiteralPath $found[0].FullName -Destination $path
        $path
    }
    'web' {
        if (-not (Test-Path -LiteralPath (Join-Path $publish 'Concierge.Web.dll'))) {
            throw 'Web publish has no Concierge.Web.dll.'
        }
        $path = Join-Path $artifact 'Concierge-Web.zip'
        Compress-Archive -Path (Join-Path $publish '*') -DestinationPath $path
        $path
    }
    'linux-x64' {
        if (-not (Test-Path -LiteralPath (Join-Path $publish 'Concierge.Web'))) {
            throw 'Linux publish has no Concierge.Web executable.'
        }
        $path = Join-Path $artifact 'Concierge-Linux-x64.tar.gz'
        & tar -czf $path -C $publish .
        if ($LASTEXITCODE -ne 0) { throw 'Linux archive creation failed.' }
        $path
    }
    'macos-pkg' {
        $found = @(Get-ChildItem -LiteralPath $publish -Filter '*.pkg' -File -Recurse)
        if ($found.Count -ne 1) { throw "Expected exactly one Mac Catalyst package; found $($found.Count)." }
        & pkgutil --check-signature $found[0].FullName
        if ($LASTEXITCODE -ne 0) { throw 'Mac Catalyst package signature verification failed.' }
        $path = Join-Path $artifact $found[0].Name
        Copy-Item -LiteralPath $found[0].FullName -Destination $path
        $path
    }
}

$hash = (Get-FileHash -LiteralPath $package -Algorithm SHA256).Hash.ToLowerInvariant()
$sourceStatusAfter = @(& git -C $root status --porcelain=v1 --untracked-files=all)
if ($LASTEXITCODE -ne 0 -or $sourceStatusAfter.Count) {
    throw 'The source worktree changed during the release build.'
}
$buildRecord = [ordered]@{
    app = 'Concierge'
    platform = $Platform
    sourceCommit = $sourceCommit
    sourceClean = $true
    artifact = (Split-Path $package -Leaf)
    bytes = (Get-Item -LiteralPath $package).Length
    sha256 = $hash
    builtAtUtc = [DateTimeOffset]::UtcNow.ToString('o')
    releaseReady = $false
}
$buildRecord | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $artifact 'build.json') -Encoding utf8
Write-Output "Artifact: $package"
Write-Output "Build record: $(Join-Path $artifact 'build.json')"
Write-Output "SHA-256: $hash"
Write-Output 'Release status: candidate; installation, runtime acceptance and distribution checks remain separate.'
