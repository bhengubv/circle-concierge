#Requires -Version 7.0
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$androidNamespace = 'http://schemas.android.com/apk/res/android'

[xml]$mobileProject = Get-Content -LiteralPath (Join-Path $root 'Concierge/Concierge.csproj') -Raw
[xml]$wearProject = Get-Content -LiteralPath (Join-Path $root 'Concierge.Wear/Concierge.Wear.csproj') -Raw
[xml]$mobileManifest = Get-Content -LiteralPath (Join-Path $root 'Concierge/Platforms/Android/AndroidManifest.xml') -Raw
[xml]$wearManifest = Get-Content -LiteralPath (Join-Path $root 'Concierge.Wear/Properties/AndroidManifest.xml') -Raw

$mobileId = $mobileProject.SelectSingleNode('/Project/PropertyGroup/ApplicationId')?.InnerText
$wearId = $wearProject.SelectSingleNode('/Project/PropertyGroup/ApplicationId')?.InnerText
if ($mobileId -ne 'za.co.thegeeknetwork.concierge' -or $wearId -ne "$mobileId.wear") {
    throw "Unexpected release identities: Mobile=$mobileId Wear=$wearId"
}

$mobileVersion = $mobileProject.SelectSingleNode('/Project/PropertyGroup/ApplicationDisplayVersion')?.InnerText
$wearVersion = $wearProject.SelectSingleNode('/Project/PropertyGroup/ApplicationDisplayVersion')?.InnerText
$mobileCode = $mobileProject.SelectSingleNode('/Project/PropertyGroup/ApplicationVersion')?.InnerText
$wearCode = $wearProject.SelectSingleNode('/Project/PropertyGroup/ApplicationVersion')?.InnerText
if ($mobileVersion -ne $wearVersion -or $mobileCode -ne $wearCode) {
    throw "Mobile and Wear release versions differ: Mobile=$mobileVersion-$mobileCode Wear=$wearVersion-$wearCode"
}

$mobileBackup = $mobileManifest.manifest.application.GetAttribute('allowBackup', $androidNamespace)
$wearBackup = $wearManifest.manifest.application.GetAttribute('allowBackup', $androidNamespace)
if ($mobileBackup -ne 'false' -or $wearBackup -ne 'false') {
    throw "Device-owned data must not be backed up: Mobile=$mobileBackup Wear=$wearBackup"
}

$downloadService = @($mobileManifest.manifest.application.service | Where-Object {
    $_.GetAttribute('node', 'http://schemas.android.com/tools') -ne 'remove'
}) | Select-Object -First 1
$downloadService = $downloadService.GetAttribute('name', $androidNamespace)
if ($downloadService -ne "$mobileId.AndroidModelDownloadForegroundService") {
    throw "The download service still has an old package name: $downloadService"
}

# Evaluate MSBuild rather than reading only XML: Directory.Build.props is
# imported before UseMaui is declared in the app project, so a condition that
# looks correct in the file can silently leave a release unsigned.
foreach ($project in @('Concierge/Concierge.csproj', 'Concierge.Wear/Concierge.Wear.csproj')) {
    $projectPath = Join-Path $root $project
    $evaluated = & dotnet msbuild $projectPath '-p:TargetFramework=net10.0-android' '-p:Configuration=Release' '-getProperty:AndroidKeyStore' '-getProperty:AndroidPackageFormat' '-getProperty:AndroidSigningKeyAlias'
    if ($LASTEXITCODE -ne 0) { throw "MSBuild evaluation failed for $project." }
    $signing = $evaluated | ConvertFrom-Json
    if ($signing.Properties.AndroidKeyStore -ne 'true' -or
        $signing.Properties.AndroidPackageFormat -ne 'aab' -or
        $signing.Properties.AndroidSigningKeyAlias -ne 'TheGeekAlias') {
        throw "Production Android signing is not configured for $project."
    }
}

Write-Output "Concierge release preflight passed: $mobileVersion-$mobileCode, $mobileId, $wearId, backup disabled."
