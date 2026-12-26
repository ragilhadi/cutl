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

# Prefer XZ archives and support older gzip releases.
$asset = $release.assets | Where-Object { $_.name -eq "cutl-$platform.tar.xz" } | Select-Object -First 1
if (-not $asset) {
    $asset = $release.assets | Where-Object { $_.name -eq "cutl-$platform.tar.gz" } | Select-Object -First 1
}

if (-not $asset) {
    Write-Host "Error: Could not find a release archive for $platform" -ForegroundColor Red
    exit 1
}

$assetName = $asset.name
$downloadUrl = $asset.browser_download_url
Write-Host "Downloading from: $downloadUrl"

# Download and verify in a unique temporary directory.
$extractDir = Join-Path $env:TEMP ("cutl-" + [Guid]::NewGuid().ToString())
New-Item -ItemType Directory -Path $extractDir | Out-Null
try {
    $archivePath = Join-Path $extractDir $assetName
    Invoke-WebRequest -Uri $downloadUrl -OutFile $archivePath
    $checksum = Invoke-RestMethod -Uri "$downloadUrl.sha256"
    $sha256 = ($checksum.ToString().Trim() -split '\s+')[0]

    Write-Host "Verifying checksum..."
    $actual = (Get-FileHash -Path $archivePath -Algorithm SHA256).Hash.ToLower()
    if ($actual -ne $sha256.ToLower()) {
        throw "Checksum verification failed"
    }
    Write-Host "Checksum OK"

    Write-Host "Extracting..."
    tar -xf $archivePath -C $extractDir
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to extract the release archive"
    }
    Move-Item -Path "$extractDir\cutl.exe" -Destination "$installDir\cutl.exe" -Force
} finally {
    Remove-Item -Path $extractDir -Recurse -Force
}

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
