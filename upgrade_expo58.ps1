# PowerShell script to upgrade an Expo project from SDK 55 to SDK 58
# ---------------------------------------------------------------
# 1. Ensure you have a recent Node (>=18) and npm installed.
# 2. This script uses the new Expo CLI (npm package "expo").
# ---------------------------------------------------------------

# Create a writable .expo folder inside the project
if (-Not (Test-Path -Path ".expo")) {
  New-Item -ItemType Directory -Path ".expo" | Out-Null
}

# Tell Expo to use this folder for its config/cache
$env:EXPO_HOME = "$(Get-Location)\.expo"

# Install the new Expo CLI locally (adds "expo" to node_modules/.bin)
# If you prefer a global install, run "npm i -g expo" in a normal terminal.
Write-Host "Installing the new Expo CLI..."
npm install expo@latest --save-dev

# Verify the CLI version (should be v2.x.x, not the legacy expo-cli)
Write-Host "Checking Expo CLI version..."
$expoVersion = npx expo --version
Write-Host "Expo version: $expoVersion"

# Run the upgrade to SDK 58
Write-Host "Running expo upgrade to SDK 58..."
npx expo upgrade --sdk-version 58

# After upgrade, install any freshly added native dependencies
Write-Host "Installing project dependencies..."
npm install

# Optional: clean Android build artifacts
if (Test-Path -Path "android") {
  Write-Host "Cleaning Android build..."
  cd android
  ./gradlew clean
  cd ..
}

# Show diagnostics to confirm the SDK version
Write-Host "Running expo diagnostics..."
npx expo diagnostics

Write-Host "=== Upgrade script completed ==="