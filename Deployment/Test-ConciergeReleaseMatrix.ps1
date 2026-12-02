#Requires -Version 7.0
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$VersionName,
    [Parameter(Mandatory)][int]$VersionCode,
    [string]$DestinationRoot = 'C:\Deployment\repos\thegeeknetwork\Apps'
)

$ErrorActionPreference = 'Stop'
$required = [ordered]@{
    'windows-x64' = 'Microsoft'
    'android-aab' = 'Google'
    'wear-aab' = 'Google'
    'web' = 'TheGeek'
    'linux-x64' = 'Linux'
    'macos-pkg' = 'Apple'
}
$signaturesRequired = @('android-aab', 'wear-aab', 'macos-pkg')
$problems = [Collections.Generic.List[string]]::new()
$sourceCommits = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
foreach ($platform in $required.Keys) {
    $channel = $required[$platform]
    $directory = Join-Path $DestinationRoot "$channel/Concierge/$VersionName-$VersionCode"
    $manifestPath = Join-Path $directory 'release.json'
    if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) {
        $problems.Add("${platform}: release.json is missing.")
        continue
    }
    try { $manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json }
    catch {
        $problems.Add("${platform}: release.json is unreadable.")
        continue
    }
    if ($manifest.app -ne 'Concierge' -or $manifest.versionName -ne $VersionName -or
        [int]$manifest.versionCode -ne $VersionCode) {
        $problems.Add("${platform}: manifest identity/version differs.")
    }
    if ($manifest.sourceIncludesUncommittedChanges) {
        $problems.Add("${platform}: artifact includes uncommitted source.")
    }
    if ($manifest.sourceCommit -notmatch '^[0-9a-f]{40}$') {
        $problems.Add("${platform}: source commit is missing.")
    } else {
        [void]$sourceCommits.Add($manifest.sourceCommit)
    }
    if ($manifest.publishReady -ne $true) {
        $problems.Add("${platform}: publishReady is false.")
    }
    $matches = @($manifest.artifacts | Where-Object { $_.platform -eq $platform })
    if ($matches.Count -ne 1) {
        $problems.Add("${platform}: expected one artifact; found $($matches.Count).")
        continue
    }
    $item = $matches[0]
    if ([IO.Path]::GetFileName([string]$item.artifact) -ne [string]$item.artifact) {
        $problems.Add("${platform}: manifest artifact path is not a file name.")
        continue
    }
    $path = Join-Path $directory $item.artifact
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
        $problems.Add("${platform}: artifact is missing.")
        continue
    }
    $file = Get-Item -LiteralPath $path
    $hash = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($file.Length -ne [long]$item.bytes -or $hash -ne $item.sha256) {
        $problems.Add("${platform}: artifact byte count or SHA-256 differs.")
    }
    if ($item.structure -in @('not-checked', $null, '')) {
        $problems.Add("${platform}: archive structure is unverified.")
    }
    if ($item.buildProvenanceVerified -ne $true) {
        $problems.Add("${platform}: build provenance is unverified.")
    }
    if ($platform -in $signaturesRequired -and $item.signatureVerified -ne $true) {
        $problems.Add("${platform}: production signature is unverified.")
    }
    if ($item.deviceSmokeTest -ne 'passed') {
        $problems.Add("${platform}: runtime smoke test has not passed.")
    }
}
if ($sourceCommits.Count -gt 1) {
    $problems.Add('The platform artifacts came from different source commits.')
}
if ($problems.Count) {
    $problems | ForEach-Object { Write-Error $_ -ErrorAction Continue }
    throw "Concierge $VersionName-$VersionCode is not release-ready ($($problems.Count) failed checks)."
}
Write-Output "Concierge $VersionName-$VersionCode release matrix passed for all $($required.Count) targets."
