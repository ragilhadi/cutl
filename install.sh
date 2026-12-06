#!/bin/bash
set -e

# cutl CLI installer (Bun source build)
# Builds the standalone CLI binary from source and installs it.
# For release binaries use install-from-release.sh instead.

INSTALL_DIR="${INSTALL_DIR:-$HOME/.local/bin}"
BINARY_NAME="cutl"

# Detect OS and architecture for Bun compile targets
OS="$(uname -s)"
ARCH="$(uname -m)"

case "$ARCH" in
    x86_64|amd64) ARCH_TYPE="x64" ;;
    aarch64|arm64) ARCH_TYPE="arm64" ;;
    *)
        echo "Unsupported architecture: $ARCH"
        exit 1
        ;;
esac

echo "Installing cutl CLI from source..."
echo "Install directory: $INSTALL_DIR"

# Build with Bun: standalone executable, no Bun required at runtime for users
bun run --cwd apps/cli "compile:${OSTYPE}-${ARCH_TYPE}" 2>/dev/null || \
    bun run --cwd apps/cli compile

mkdir -p "$INSTALL_DIR"
cp apps/cli/dist/cutl "$INSTALL_DIR/$BINARY_NAME"
chmod +x "$INSTALL_DIR/$BINARY_NAME"

echo "✓ Installed to $INSTALL_DIR/$BINARY_NAME"

if [[ ":$PATH:" != *":$INSTALL_DIR:"* ]]; then
    echo ""
    echo "⚠️  WARNING: $INSTALL_DIR is not in your PATH"
    echo ""
    echo "Add this to your ~/.bashrc or ~/.zshrc:"
    echo "  export PATH=\"$INSTALL_DIR:\$PATH\""
    echo ""
fi

echo ""
echo "Installation complete! Run: cutl --help"
