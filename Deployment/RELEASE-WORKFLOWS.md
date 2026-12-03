# Concierge release workflows

Run from a clean, committed worktree. The single-target builder is
`Deployment/Build-ConciergeRelease.ps1`; it makes a fresh output directory on
each invocation and never deploys or publishes. It writes a `build.json`
beside the package, binding its SHA-256 to the source commit. Pass that file
as `-BuildRecordPath` when staging the package. Run
`Deployment/Test-ConciergeReleasePreflight.ps1` and
`Deployment/Test-Stage-ConciergeRelease.ps1` before producing a candidate.
The builder runs the identity/manifest preflight itself. Staging is a separate
explicit call to `Deployment/Stage-ConciergeRelease.ps1`; every staged manifest
starts with `publishReady: false`.
Release restore uses nuget.org and the repository's `local-packages` folder;
it does not depend on an optional sibling CircleAI source being present.

| Target | Build host | Command | Package and remaining acceptance |
| --- | --- | --- | --- |
| Windows x64 | Windows with .NET 10 MAUI workload | `./Deployment/Build-ConciergeRelease.ps1 -Platform windows-x64` | Unpackaged ZIP with the Windows App SDK bundled; .NET 10 runtime remains a machine prerequisite. Install and smoke-test on a clean Windows machine; verify executable signing if distributing outside a trusted channel. |
| Android phone | Windows with Android workload and production keystore | `./Deployment/Build-ConciergeRelease.ps1 -Platform android-aab` | Signed AAB. Verify certificate, package ID/version, 16 KB native libraries, Play validation and a release-mode device journey. |
| Android Wear | Windows with Android workload and production keystore | `./Deployment/Build-ConciergeRelease.ps1 -Platform wear-aab` | Signed AAB. Verify the watch ABI, SDK target, certificate and a real watch journey. |
| Web | Any .NET 10 build host | `./Deployment/Build-ConciergeRelease.ps1 -Platform web` | ASP.NET ZIP. Run live browser journeys on the intended host and verify person-bound sign-in before opening the public route. |
| Linux x64 | Native Linux with .NET 10 SDK, Bash and Python 3 | `bash Deployment/build-concierge-linux.sh` | Self-contained ASP.NET host tarball. This is the Concierge Web experience in a browser, **not a native Linux GUI**. Install and smoke-test on a clean Linux machine. |
| macOS | Native Mac with Xcode, .NET 10 MAUI workload, Developer ID app/installer identities and provision | `./Deployment/Build-ConciergeRelease.ps1 -Platform macos-pkg` | Signed Mac Catalyst PKG. Verify `pkgutil --check-signature`, notarization/Gatekeeper and a clean-Mac journey. Set `CONCIERGE_MAC_CODESIGN_KEY`, `CONCIERGE_MAC_INSTALLER_KEY` and `CONCIERGE_MAC_PROVISION` in the Mac build environment. |

For Android, provide the production keystore through
`-AndroidKeystorePath` or `CONCIERGE_ANDROID_KEYSTORE_PATH`, and put its
password in `ANDROID_KEYSTORE_PASS` in the operator's environment. The
keystore is never copied into the source tree or archive.

For Web acceptance, extract the ZIP and start `dotnet Concierge.Web.dll`
**from the extracted publish directory**. ASP.NET uses the working directory
as its content root; starting the DLL from elsewhere can render HTML while
serving every `wwwroot` asset as an empty response. Check that a CSS or
JavaScript asset returns nonzero bytes, then run the pinned browser journeys
with `CONCIERGE_WEB_TEST_URL` set to the local host URL. The 2026-12-02
candidate passed both desktop and phone-width Chrome journeys when launched
this way. The isolated test profile had no configured AI runtime, so its
`/healthz` result was degraded; this browser check does not prove AI answers
or public sign-in.

For a proxy that preserves the `/concierge` request prefix, configure
`Web__PathBase=/concierge`. The app strips that prefix before route matching
and emits `<base href="/concierge/">` so scripts and UI links stay mounted.
Run the mounted browser journeys with
`CONCIERGE_WEB_TEST_PATH_BASE=/concierge`. This routing support does not
enable public access: the production host still requires phone-approved,
person-bound sign-in and owner isolation. Do not use the shared-key pilot
switch as a public sign-in substitute.

Use `-DryRun` to check host selection and the target project without producing
an artifact. The builder prints a path and SHA-256 when a package is made. It
does not set a release ready flag. The staging script checks archive structure
and copy integrity; it does not substitute for signature, installation or
behavioral acceptance.

Run `Deployment/Test-ConciergeReleaseMatrix.ps1 -VersionName VERSION
-VersionCode CODE` before any public rollout. It requires all six targets
(including Wear) from one source commit, unmodified source, matching archive
hashes, verified clean-build provenance, and manifest records stating that applicable signatures and runtime
smoke tests passed. Those records must be backed by retained verifier output
and test receipts; the matrix script checks the recorded fields and hashes,
not the actual installation or behavior. The previously staged 1.0.1-2
candidate fails this gate; it must not be described as a release.

The older `Build-Maui.ps1` covers Android/iOS only and is not this five-target
release gate. The Mac Catalyst workflow runs on the Mac itself; it does not
connect through a Windows-to-Mac helper. The Linux workflow likewise runs on
Linux and requires no PowerShell there. This keeps each build within its actual
host toolchain.

Concierge Code is a separate application and repository. Its four-RID desktop
verification script and CI matrix must pass natively on Windows, Linux and
macOS; its Web and Android integration need their own acceptance. A Concierge
artifact does not prove a Concierge Code release.
