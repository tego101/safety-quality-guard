#!/bin/sh
# Run the simulated-hook demo. Requires Node.js 18+.
set -eu
ROOT=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
exec node "$ROOT/examples/demo.js"
