#!/bin/sh
# Build dist/safety-quality-guard-1.0.0.zip with one top-level folder.
set -eu

ROOT=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
VERSION=$(node -p "require('$ROOT/plugin/.claude-plugin/plugin.json').version")
STAGE=$(mktemp -d)
NAME="safety-quality-guard-$VERSION"
mkdir -p "$ROOT/dist" "$STAGE/$NAME"

cp "$ROOT/README.md" "$ROOT/LICENSE" "$ROOT/CHANGELOG.md" "$ROOT/package.json" "$ROOT/install.sh" "$ROOT/guard" "$STAGE/$NAME/"
cp -R "$ROOT/plugin" "$ROOT/examples" "$ROOT/test" "$STAGE/$NAME/"
mkdir -p "$STAGE/$NAME/.claude-plugin" "$STAGE/$NAME/scripts"
cp "$ROOT/.claude-plugin/marketplace.json" "$STAGE/$NAME/.claude-plugin/marketplace.json"
cp "$ROOT/scripts/pack.sh" "$STAGE/$NAME/scripts/pack.sh"
chmod +x "$STAGE/$NAME/guard" "$STAGE/$NAME/install.sh"

rm -f "$ROOT/dist/$NAME.zip"
(
  cd "$STAGE"
  zip -r -X "$ROOT/dist/$NAME.zip" "$NAME"
)

CORE="$STAGE/safety-quality-guard-core-$VERSION"
mkdir -p "$CORE"
cp -R "$STAGE/$NAME/." "$CORE/"
rm -rf "$CORE/plugin/modules" "$CORE/plugin/skills/report"
rm -f "$CORE/test/audit.test.js" "$CORE/test/quality.test.js" "$CORE/test/pre-commit.test.js"
printf '%s\n' 'This is the standalone core. The audit log, /done quality gate, and git pre-commit hook are the bundle modules and are not in this zip.' > "$CORE/CORE.txt"
rm -f "$ROOT/dist/safety-quality-guard-core-$VERSION.zip"
(
  cd "$STAGE"
  zip -r -X "$ROOT/dist/safety-quality-guard-core-$VERSION.zip" "safety-quality-guard-core-$VERSION"
)
rm -rf "$STAGE"
echo "$ROOT/dist/$NAME.zip"
echo "$ROOT/dist/safety-quality-guard-core-$VERSION.zip"
