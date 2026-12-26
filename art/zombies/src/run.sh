set -e
cd "$(dirname "$0")"
node victim.mjs
node build-zombie.mjs | tail -1
node build-aboms.mjs
node build-viewer.mjs
