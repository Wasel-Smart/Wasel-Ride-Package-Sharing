# =============================================================================
# scripts/purge-git-history.ps1
#
# Windows PowerShell equivalent of purge-git-history.sh.
# Purges committed secrets from git history using git-filter-repo.
# Run this ONCE after rotating all credentials at their providers.
#
# Prerequisites:
#   pip install git-filter-repo
#   All collaborators must re-clone after this runs.
#
# Usage:
#   .\scripts\purge-git-history.ps1           # interactive
#   .\scripts\purge-git-history.ps1 -Yes      # non-interactive (CI)
# =============================================================================

param(
  [switch]$Yes
)

$ErrorActionPreference = 'Stop'

Write-Host ""
Write-Host "=== Wasel git history purge ==="
Write-Host ""
Write-Host "This script removes committed secrets from git history."
Write-Host "It is DESTRUCTIVE and rewrites all commits."
Write-Host ""
Write-Host "Before running:"
Write-Host "  1. Confirm all credentials have been rotated at their providers"
Write-Host "  2. Confirm you have a backup of the repo"
Write-Host "  3. Confirm all collaborators know they must re-clone after this"
Write-Host ""

if (-not $Yes) {
  $confirm = Read-Host "Type YES to continue"
  if ($confirm -ne "YES") {
    Write-Host "Aborted."
    exit 1
  }
} else {
  Write-Host "Non-interactive mode (-Yes): skipping confirmation prompt."
}

# Check git-filter-repo is installed
if (-not (Get-Command git-filter-repo -ErrorAction SilentlyContinue)) {
  Write-Host ""
  Write-Host "ERROR: git-filter-repo is not installed."
  Write-Host "Install it with: pip install git-filter-repo"
  exit 1
}

# Confirm we are in the repo root
if (-not (Test-Path "package.json") -or -not (Test-Path ".git")) {
  Write-Host "ERROR: Run this script from the repo root (Wasel14.online/)."
  exit 1
}

Write-Host ""
Write-Host "--- Step 1: Purging committed secret files from history ---"

git filter-repo --invert-paths `
  --path "docs/wasel-planning-with-ai.json" `
  --force

git filter-repo --invert-paths `
  --path-glob "client_secret_*.json" `
  --path-glob "*firebase-adminsdk*.json" `
  --path-glob "*service-account*.json" `
  --path-glob "*.pem" `
  --path-glob "*.p8" `
  --path-glob "_SECRETS_NEEDS_ROTATION_THEN_DELETE/" `
  --force

Write-Host ""
Write-Host "--- Step 2: Verifying the files are gone from history ---"

$historyCheck = git log --all --full-history -- "docs/wasel-planning-with-ai.json" 2>&1
if ($historyCheck -match "commit") {
  Write-Host "WARNING: docs/wasel-planning-with-ai.json still appears in history. Re-run the purge."
} else {
  Write-Host "OK: docs/wasel-planning-with-ai.json not found in history."
}

Write-Host ""
Write-Host "--- Step 3: Verifying no tracked env files ---"

foreach ($f in @(".env", ".env.local", ".env.production")) {
  $tracked = git ls-files --error-unmatch $f 2>&1
  if ($LASTEXITCODE -eq 0) {
    Write-Host "WARNING: $f is tracked by git. Run: git rm --cached $f"
  } else {
    Write-Host "OK: $f is not tracked."
  }
}

Write-Host ""
Write-Host "--- Step 4: Verifying no .pem/.key files are tracked ---"

$trackedCerts = git ls-files | Select-String -Pattern '\.(pem|key|crt|cer|p12|pfx)$'
if ($trackedCerts) {
  Write-Host "WARNING: The following cert/key files are tracked:"
  $trackedCerts | ForEach-Object { Write-Host "  $_" }
} else {
  Write-Host "OK: No cert/key files tracked."
}

Write-Host ""
Write-Host "=== Purge complete ==="
Write-Host ""
Write-Host "Next steps:"
Write-Host "  1. Force-push to remote:"
Write-Host "     git push origin --force --all"
Write-Host "     git push origin --force --tags"
Write-Host ""
Write-Host "  2. Notify all collaborators to re-clone:"
Write-Host "     git clone <repo-url>"
Write-Host ""
Write-Host "  3. Enable GitHub Secret Scanning + Push Protection:"
Write-Host "     GitHub -> Settings -> Security -> Secret scanning -> Enable"
Write-Host "     GitHub -> Settings -> Security -> Push protection -> Enable"
Write-Host ""
Write-Host "  4. Mark C-01 as resolved in SECURITY_AUDIT_FINDINGS.md"
