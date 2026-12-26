#!/bin/bash
set -e

# cutl CLI installer script - GitHub Release version
# Downloads and installs the latest cutl CLI from GitHub releases

REPO="ragilhadi/cutl"  # Change this to your GitHub username/repo
INSTALL_DIR="${INSTALL_DIR:-$HOME/.local/bin}"
BINARY_NAME="cutl"

# Detect OS and architecture
OS="$(uname -s)"
ARCH="$(uname -m)"

case "$OS" in
    Linux*)
        OS_TYPE="linux"
        ;;
    Darwin*)
        OS_TYPE="darwin"
        ;;
    MINGW*|MSYS*|CYGWIN*)
        OS_TYPE="windows"
        BINARY_NAME="cutl.exe"
        ;;
    *)
        echo "Unsupported operating system: $OS"
        exit 1
        ;;
esac

case "$ARCH" in
    x86_64|amd64)
        ARCH_TYPE="x86_64"
        ;;
    aarch64|arm64)
        ARCH_TYPE="aarch64"
        ;;
    *)
        echo "Unsupported architecture: $ARCH"
        exit 1
        ;;
esac

PLATFORM="${OS_TYPE}-${ARCH_TYPE}"
if [ "$PLATFORM" = "windows-aarch64" ]; then
    echo "Unsupported platform: $PLATFORM (Windows releases are x86_64)"
    exit 1
fi

echo "Installing cutl CLI for $PLATFORM..."
echo "Install directory: $INSTALL_DIR"

# Get the latest release version
echo "Fetching latest release..."
LATEST_RELEASE=$(curl -fsSL "https://api.github.com/repos/$REPO/releases/latest" | grep '"tag_name":' | sed -E 's/.*"([^"]+)".*/\1/')

if [ -z "$LATEST_RELEASE" ]; then
    echo "Error: Could not fetch latest release information"
    echo "Please check if the repository has any releases published"
    exit 1
fi

echo "Latest version: $LATEST_RELEASE"

# Create temporary directory
TMP_DIR=$(mktemp -d)
trap 'rm -rf "$TMP_DIR"' EXIT

# Prefer compact XZ archives, falling back only when the asset is absent.
DOWNLOAD_BASE="https://github.com/$REPO/releases/download/$LATEST_RELEASE/cutl-${PLATFORM}"
DOWNLOAD_URL="$DOWNLOAD_BASE.tar.xz"
ARCHIVE="$TMP_DIR/cutl.tar.xz"
echo "Downloading from: $DOWNLOAD_URL"
if STATUS=$(curl -fL -o "$ARCHIVE" -w '%{http_code}' "$DOWNLOAD_URL"); then
    :
elif [ "$STATUS" = "404" ]; then
    DOWNLOAD_URL="$DOWNLOAD_BASE.tar.gz"
    ARCHIVE="$TMP_DIR/cutl.tar.gz"
    echo "XZ archive unavailable, downloading legacy gzip archive..."
    if ! curl -fL -o "$ARCHIVE" "$DOWNLOAD_URL"; then
        echo "Error: Failed to download release"
        echo "URL: $DOWNLOAD_URL"
        exit 1
    fi
else
    echo "Error: Failed to download release"
    echo "URL: $DOWNLOAD_URL"
    exit 1
fi

# Verify the SHA256 checksum published alongside the asset
CHECKSUM_URL="$DOWNLOAD_URL.sha256"
if ! curl -fsL -o "$ARCHIVE.sha256" "$CHECKSUM_URL"; then
    echo "Error: checksum file unavailable"
    exit 1
fi
echo "Verifying checksum..."
EXPECTED=$(awk 'NR == 1 { print $1 }' "$ARCHIVE.sha256")
if command -v sha256sum >/dev/null 2>&1; then
    ACTUAL=$(sha256sum "$ARCHIVE" | awk '{print $1}')
else
    ACTUAL=$(shasum -a 256 "$ARCHIVE" | awk '{print $1}')
fi
if [ "$EXPECTED" != "$ACTUAL" ]; then
    echo "Error: Checksum verification failed"
    exit 1
fi
echo "Checksum OK"

# Extract the binary
echo "Extracting..."
if ! tar -xf "$ARCHIVE" -C "$TMP_DIR"; then
    echo "Error: Failed to extract the release archive. Ensure your tar supports XZ and gzip."
    exit 1
fi

# Create install directory if it doesn't exist
mkdir -p "$INSTALL_DIR"

# Install the binary
cp "$TMP_DIR/$BINARY_NAME" "$INSTALL_DIR/$BINARY_NAME"
chmod +x "$INSTALL_DIR/$BINARY_NAME"

echo "✓ Installed to $INSTALL_DIR/$BINARY_NAME"

# Check if INSTALL_DIR is in PATH
if [[ ":$PATH:" != *":$INSTALL_DIR:"* ]]; then
    echo ""
    echo "⚠️  WARNING: $INSTALL_DIR is not in your PATH"
    echo ""
    echo "Add this to your ~/.bashrc or ~/.zshrc:"
    echo "  export PATH=\"$INSTALL_DIR:\$PATH\""
    echo ""
    echo "Then run: source ~/.bashrc  (or source ~/.zshrc)"
fi

echo ""
echo "Installation complete! Run: cutl --help"
echo "Version: $LATEST_RELEASE"
