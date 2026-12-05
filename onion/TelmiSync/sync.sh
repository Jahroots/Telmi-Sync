#!/bin/sh
# Telmi Sync for Onion: lists the packs prepared by the Telmi gateway and installs the chosen ones in
# Stories/. A pack is downloaded file by file (resumable) outside Stories, checked, then moved into place
# with one rename: Telmi Story Teller never sees a half-copied story.

appdir=$(cd "$(dirname "$0")" && pwd)
sdcard=${SDCARD:-/mnt/SDCARD}          # overridable to test on a PC
sysdir=$sdcard/.tmp_update
stories=$sdcard/Stories
work=$sdcard/.telmisync               # outside Stories: TST lists every folder there, hidden ones included
installed=$appdir/installed.tsv       # uuid \t version \t folder
cacert=$appdir/cacert.pem
tmp=/tmp/telmisync
tab=$(printf '\t')

export PATH="$sysdir/bin:$PATH"       # Onion's curl and ntpdate
export LD_LIBRARY_PATH="$sysdir/lib:$LD_LIBRARY_PATH"

say() { printf '%s\n' "$*"; }
fsize() { wc -c < "$1" | tr -d ' '; }
quit() {
    rm -rf "$tmp"
    sync
    printf '\n%s' "Press A to exit"
    read -n 1 -s -r _ 2>/dev/null || read -r _
    exit "${1:-0}"
}
fail() {
    say ""
    say "ERROR: $*"
    quit 1
}

rm -rf "$tmp"
mkdir -p "$tmp" "$stories" "$work" || fail "cannot create the work folders"
chmod 700 "$tmp"

[ -f "$appdir/telmisync.conf" ] || fail "telmisync.conf missing (copy telmisync.conf.example and fill it in)"
. "$appdir/telmisync.conf"
[ -n "$TOKEN" ] || fail "TOKEN is empty in telmisync.conf"

# Headers in a file read by curl: the token never shows in the process list.
umask 077
{
    printf 'Authorization: Bearer %s\n' "$TOKEN"
    if [ -n "$CF_ACCESS_CLIENT_ID" ]; then
        printf 'CF-Access-Client-Id: %s\nCF-Access-Client-Secret: %s\n' "$CF_ACCESS_CLIENT_ID" "$CF_ACCESS_CLIENT_SECRET"
    fi
} > "$tmp/headers"

ip route get 1 > /dev/null 2>&1 || fail "no network: turn Wi-Fi on in Settings"

# With "power save on" the Wi-Fi chip sleeps between packets: latency jumps to hundreds of ms and a TLS
# handshake can time out. Turn it off (a runtime setting, Onion does the same when it starts the Wi-Fi).
iw dev wlan0 set power_save off > /dev/null 2>&1

# Home network first (short timeout), then the public address.
if [ -n "$LAN_URL" ] && curl -fsS -m 4 -o /dev/null "$LAN_URL/health" 2> /dev/null; then
    base=$LAN_URL
    say "Gateway: home network"
elif [ -n "$PUBLIC_URL" ]; then
    base=$PUBLIC_URL
    say "Gateway: internet"
else
    fail "gateway not reachable on the home network, and no PUBLIC_URL"
fi

tls=""
case "$base" in
https://*)
    [ -f "$cacert" ] || fail "cacert.pem missing in $appdir (see README)"
    # Certificates cannot be checked with a wrong clock, and the Miyoo's is rarely right (1970, or the day it
    # was last switched off): always set it, as Onion does (ntpdate -t 3 -u time.google.com).
    say "Setting the clock (needed for HTTPS)..."
    ntpdate -t 3 -u time.google.com > /dev/null 2>&1 || ntpdate -t 3 -u pool.ntp.org > /dev/null 2>&1 ||
        say "Cannot set the clock: HTTPS may fail with 'certificate is not yet valid'"
    tls="--cacert $cacert"
    ;;
esac

http() {
    # shellcheck disable=SC2086
    # The Miyoo's Wi-Fi is slow and spiky: wait longer and retry timeouts and 5xx (not a 401).
    curl -fsS --connect-timeout 20 --retry 3 --retry-delay 2 -H "@$tmp/headers" $tls "$@" < /dev/null
}

http -o /dev/null "$base/health" || fail "gateway not reachable: $base"
http -o "$tmp/packs" "$base/packs" || fail "cannot list the packs (wrong TOKEN?)"
if [ ! -s "$tmp/packs" ]; then
    say "No pack on the gateway: tag books \"telmi\" in Audiobookshelf."
    quit 0
fi

status_of() { # uuid version -> NEW | UPDATE | OK
    line=$(grep "^$1$tab" "$installed" 2> /dev/null | head -1)
    if [ -z "$line" ]; then
        echo NEW
    elif [ "$(printf '%s' "$line" | cut -f2)" = "$2" ]; then
        echo OK
    else
        echo UPDATE
    fi
}

install_pack() { # uuid version folder title
    dst=$work/$1
    say ""
    say "== $4"
    http -o "$tmp/manifest" "$base/packs/$1/manifest" || { say "   cannot read the manifest"; return 1; }
    total=$(sed -n '$=' "$tmp/manifest")
    n=0
    while IFS="$tab" read -r idx size rel; do
        n=$((n + 1))
        f=$dst/$rel
        mkdir -p "$(dirname "$f")"
        have=0
        [ -f "$f" ] && have=$(fsize "$f")
        if [ "$have" -gt "$size" ]; then
            rm -f "$f"
            have=0
        fi
        if [ "$have" -lt "$size" ]; then
            say "   [$n/$total] $rel"
            http -C - -o "$f" "$base/packs/$1/files/$idx" || { say "   download failed (it resumes next time)"; return 1; }
        fi
        [ "$(fsize "$f")" -eq "$size" ] || { say "   wrong size: $rel"; return 1; }
    done < "$tmp/manifest"

    # The previous version goes away and the new one appears with a single rename.
    old=$(grep "^$1$tab" "$installed" 2> /dev/null | cut -f3 | head -1)
    [ -n "$old" ] && rm -rf "$stories/$old"
    rm -rf "$stories/$3"
    mv "$dst" "$stories/$3" || { say "   cannot move the story into place"; return 1; }
    { grep -v "^$1$tab" "$installed" 2> /dev/null; printf '%s\t%s\t%s\n' "$1" "$2" "$3"; } > "$installed.tmp"
    mv "$installed.tmp" "$installed"
    sync
    say "   installed"
}

# Menu: "0) all new and updated", one line per pack, "q) quit".
k=0
todo=0
: > "$tmp/menu"
while IFS="$tab" read -r uuid version bytes dir title; do
    k=$((k + 1))
    s=$(status_of "$uuid" "$version")
    [ "$s" != OK ] && todo=$((todo + 1))
    printf '%s) [%s] %s (%s MB)\n' "$k" "$s" "$title" "$((bytes / 1048576))" >> "$tmp/menu"
done < "$tmp/packs"

if [ -n "$TELMISYNC_CHOICE" ]; then
    choice=$TELMISYNC_CHOICE          # tests on a PC, without Onion's menu
else
    choice=$({ printf '0) Install all new and updated (%s)\n' "$todo"; cat "$tmp/menu"; printf 'q) Quit\n'; } |
        sh "$sysdir/script/shellect.sh" -t "Telmi Sync: $k pack(s)" -b "A: choose")
fi
sel=${choice%%)*}
case "$sel" in
'' | q) quit 0 ;;
esac

k=0
done_count=0
failed=0
while IFS="$tab" read -r uuid version bytes dir title; do
    k=$((k + 1))
    if [ "$sel" = 0 ]; then
        [ "$(status_of "$uuid" "$version")" = OK ] && continue
    elif [ "$sel" != "$k" ]; then
        continue
    fi
    if install_pack "$uuid" "$version" "$dir" "$title"; then
        done_count=$((done_count + 1))
    else
        failed=$((failed + 1))
    fi
done < "$tmp/packs"

say ""
say "Done: $done_count installed, $failed failed."
quit 0
