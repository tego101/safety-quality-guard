#!/bin/sh
# Copy the plugin into a Claude Code skills directory.
# Usage: ./install.sh --user
#        ./install.sh --project [directory]

set -eu

ROOT=$(CDPATH= cd -- "$(dirname "$0")" && pwd)
MODE=${1:-}
TARGET=${2:-.}

case "$MODE" in
  --user)
    dest="$HOME/.claude/skills/safety-quality-guard"
    ;;
  --project)
    proj=$(CDPATH= cd -- "$TARGET" && pwd)
    dest="$proj/.claude/skills/safety-quality-guard"
    ;;
  *)
    echo "Usage: ./install.sh --user | --project [directory]" >&2
    exit 1
    ;;
esac

mkdir -p "$(dirname "$dest")"
rm -rf "$dest"
cp -R "$ROOT/plugin" "$dest"
echo "Installed Safety & Quality Guard to $dest"
echo "Copy a config template if you want to change the preset:"
echo "  cp \"$ROOT/plugin/config/guard.config.json\" guard.config.json"
echo "Paste plugin/snippets/CLAUDE.md into the project CLAUDE.md."
echo "Node.js 18 or newer must be on PATH. Without it, onFailure=block stops prompts and tools."
