#!/usr/bin/env bash
set -euo pipefail

echo "=========================================="
echo "  DOT MIND — Linux Local Installer"
echo "=========================================="

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js 22.5+ (with built-in node:sqlite) is required."
  echo "Install Node.js 22+ from https://nodejs.org or your distribution package manager."
  exit 1
fi

NODE_MAJOR=$(node -p "process.versions.node.split('.')[0]")
if [ "$NODE_MAJOR" -lt 22 ]; then
  echo "Error: Detected Node.js $(node -v). DOT MIND requires Node.js 22 or newer."
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
DEFAULT_MOTHER_DIR="$HOME/DotMindVaults"

echo ""
read -r -p "Choose mother storage directory for your vaults [$DEFAULT_MOTHER_DIR]: " USER_MOTHER_DIR
MOTHER_DIR="${USER_MOTHER_DIR:-$DEFAULT_MOTHER_DIR}"
mkdir -p "$MOTHER_DIR"

DATA_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/dot-mind"
mkdir -p "$DATA_DIR"

cat > "$DATA_DIR/storage-config.json" <<EOF
{
  "motherDir": "$MOTHER_DIR",
  "setupCompleted": true,
  "updatedAt": "$(date -u +"%Y-%m-%dT%H:%M:%SZ")"
}
EOF

echo ""
echo "Installing dependencies and building production bundle..."
cd "$APP_DIR"
npm install
npm run build

BIN_DIR="$HOME/.local/bin"
mkdir -p "$BIN_DIR"
LAUNCHER="$BIN_DIR/dot-mind"

cat > "$LAUNCHER" <<EOF
#!/usr/bin/env bash
set -euo pipefail
export NODE_ENV=production
export DOTMIND_DESKTOP=1
export DOTMIND_DATA_DIR="$DATA_DIR"
export DOTMIND_CONFIG_DIR="$DATA_DIR"
cd "$APP_DIR"
echo "Starting DOT MIND at http://localhost:3000 ..."
if command -v xdg-open >/dev/null 2>&1; then
  (sleep 2 && xdg-open "http://localhost:3000" >/dev/null 2>&1 || true) &
fi
exec npm run start
EOF
chmod +x "$LAUNCHER"

DESKTOP_DIR="$HOME/.local/share/applications"
mkdir -p "$DESKTOP_DIR"
cat > "$DESKTOP_DIR/dot-mind.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=DOT MIND
Comment=Local-first Knowledge OS & 3D Neural Memory Workspace
Exec=$LAUNCHER
Terminal=false
Categories=Office;Utility;Education;
StartupNotify=true
EOF

echo ""
echo "DOT MIND installed successfully!"
echo "  Mother Vault Folder : $MOTHER_DIR"
echo "  Database Directory  : $DATA_DIR"
echo "  Command Launcher    : $LAUNCHER"
echo "  Desktop Entry       : $DESKTOP_DIR/dot-mind.desktop"
echo ""
echo "Run 'dot-mind' or launch DOT MIND from your application menu."
