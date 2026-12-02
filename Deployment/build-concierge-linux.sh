#!/usr/bin/env bash
set -euo pipefail

if [[ "$(uname -s)" != Linux ]]; then
  echo 'This release target must be built on Linux.' >&2
  exit 1
fi

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"
commit="$(git rev-parse HEAD)"
if [[ ! "$commit" =~ ^[0-9a-f]{40}$ ]] || [[ -n "$(git status --porcelain=v1 --untracked-files=all)" ]]; then
  echo 'A clean, committed source tree is required.' >&2
  exit 1
fi

if [[ "${1:-}" == --dry-run ]]; then
  echo "Dry run: linux-x64 on Linux; source=$commit"
  exit 0
fi
if [[ $# -ne 0 ]]; then
  echo 'Usage: build-concierge-linux.sh [--dry-run]' >&2
  exit 2
fi

command -v dotnet >/dev/null
command -v python3 >/dev/null
command -v sha256sum >/dev/null

run_id="$(date -u +%Y%m%dT%H%M%SZ)-$(python3 -c 'import secrets; print(secrets.token_hex(4))')"
run_root="$root/Deployment/output/linux-x64/$run_id"
publish="$run_root/publish"
artifact_dir="$run_root/artifact"
mkdir -p "$publish" "$artifact_dir"

dotnet publish "$root/Concierge.Web/Concierge.Web.csproj" \
  -c Release -f net10.0 -r linux-x64 --self-contained true \
  -p:RestoreSources="https://api.nuget.org/v3/index.json%3B$root/local-packages" \
  --tl:off -o "$publish"

if [[ ! -f "$publish/Concierge.Web" ]]; then
  echo 'Linux publish has no Concierge.Web executable.' >&2
  exit 1
fi
package="$artifact_dir/Concierge-Linux-x64.tar.gz"
tar -czf "$package" -C "$publish" .
tar -tzf "$package" | grep -E '^\./Concierge\.Web$' >/dev/null
if [[ -n "$(git status --porcelain=v1 --untracked-files=all)" ]]; then
  echo 'The source tree changed during publish.' >&2
  exit 1
fi

python3 - "$package" "$commit" <<'PY'
import datetime
import hashlib
import json
import pathlib
import sys

package = pathlib.Path(sys.argv[1])
with package.open("rb") as stream:
    digest = hashlib.file_digest(stream, "sha256").hexdigest()
record = {
    "app": "Concierge",
    "platform": "linux-x64",
    "sourceCommit": sys.argv[2],
    "sourceClean": True,
    "artifact": package.name,
    "bytes": package.stat().st_size,
    "sha256": digest,
    "builtAtUtc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
    "releaseReady": False,
}
(package.parent / "build.json").write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8")
print(f"Artifact: {package}")
print(f"Build record: {package.parent / 'build.json'}")
print(f"SHA-256: {record['sha256']}")
print("Release status: candidate; installation, runtime and distribution checks remain separate.")
PY
