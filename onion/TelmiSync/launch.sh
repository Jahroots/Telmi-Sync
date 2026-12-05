#!/bin/sh
# Telmi Sync for Onion: runs sync.sh in Onion's terminal, like the OTA update app.
appdir=$(cd "$(dirname "$0")" && pwd)

# Without this flag keymon SIGSTOPs every process when the screen turns off, which would stall the download.
# The runtime removes it when the app exits.
touch /tmp/stay_awake

cd "$appdir"
st -q -e sh "$appdir/sync.sh"
