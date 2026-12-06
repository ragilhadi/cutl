# cutl Windows PowerShell Installer
# Downloads and installs the latest cutl CLI release for Windows

$ErrorActionPreference = "Stop"

Write-Host "Installing cutl CLI for Windows..." -ForegroundColor Cyan

# Detect architecture (only x86_64 builds are released)
$arch = "x86_64"
$platform = "windows-$arch"

# Installation directory
$installDir = "$env:LOCALAPPDATA\cutl\bin"
Write-Host "Install directory: $installDir"

# Create directory if it doesn't exist
New-Item -ItemType Directory -Force -Path $installDir | Out-Null

# Fetch latest release info
Write-Host "Fetching latest release..."
$releaseUrl = "https://api.github.com/repos/ragilhadi/cutl/releases/latest"
$release = Invoke-RestMethod -Uri $releaseUrl
$version = $release.tag_name
Write-Host "Latest version: $version"

# Find the Windows asset (tar.gz, same naming as the shell platform targets)
$assetName = "cutl-$platform.tar.gz"
$asset = $release.assets | Where-Object { $_.name -eq $assetName }

if (-not $asset) {
    Write-Host "Error: Could not find $assetName in release assets" -ForegroundColor Red
    exit 1
}

$downloadUrl = $asset.browser_download_url
Write-Host "Downloading from: $downloadUrl"

# Download the archive and its SHA256 checksum
$archivePath = "$env:TEMP\cutl-$platform.tar.gz"
Invoke-WebRequest -Uri $downloadUrl -OutFile $archivePath

$sha256 = $null
try {
    $checksum = Invoke-RestMethod -Uri "$downloadUrl.sha256"
    if ($checksum) {
        $sha256 = ($checksum -split '\s+')[0]
    }
} catch {
    Write-Host "Checksum asset not available; skipping verification" -ForegroundColor Yellow
}

if ($sha256) {
    Write-Host "Verifying checksum..."
    $actual = (Get-FileHash -Path $archivePath -Algorithm SHA256).Hash.ToLower()
    if ($actual -ne $sha256.ToLower()) {
        Write-Host "Error: Checksum verification failed" -ForegroundColor Red
        exit 1
    }
    Write-Host "Checksum OK"
}

# Extract (tar is available on Windows 10+)
Write-Host "Extracting..."
$extractDir = "$env:TEMP\cutl-extract"
New-Item -ItemType Directory -Force -Path $extractDir | Out-Null
tar -xzf $archivePath -C $extractDir

# Move binary to install directory
Move-Item -Path "$extractDir\cutl.exe" -Destination "$installDir\cutl.exe" -Force

# Clean up
Remove-Item -Path $archivePath -Force
Remove-Item -Path $extractDir -Recurse -Force

Write-Host "`n✓ Installed to $installDir\cutl.exe" -ForegroundColor Green

# Check if directory is in PATH
$userPath = [Environment]::GetEnvironmentVariable("Path", "User")
if ($userPath -notlike "*$installDir*") {
    Write-Host "`n⚠️  WARNING: $installDir is not in your PATH" -ForegroundColor Yellow
    Write-Host "`nTo add it to your PATH, run this command in PowerShell (as Administrator):"
    Write-Host "  [Environment]::SetEnvironmentVariable('Path', `$env:Path + ';$installDir', 'User')" -ForegroundColor Cyan
    Write-Host "`nThen restart your terminal."
} else {
    Write-Host "`n✓ $installDir is already in your PATH" -ForegroundColor Green
}

Write-Host "`nInstallation complete! Run: cutl --help"
Write-Host "Version: $version"
