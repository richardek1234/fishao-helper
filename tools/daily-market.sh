#!/bin/bash
# Raz za herný deň (UTC, t. j. od 01:00 SEČ / 02:00 SELČ) stiahne ceny z marketu a pushne ich na GitHub,
# kde sa stránka sama nasadí. Spúšťa ho launchd pri prihlásení a potom každých 30 minút;
# kým sa to v daný deň nepodarí (Mac bez internetu, wiki nedostupná), skúša to pri každom spustení znova.
set -u
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
cd "$(dirname "$0")/.." || exit 1

MARKER="data/.market-day"
FILE="public/data/market.json"
today=$(date -u +%F)
log() { echo "$(date '+%F %T') $*"; }

[ "$(cat "$MARKER" 2>/dev/null)" = "$today" ] && exit 0

# hneď po polnoci UTC ešte wiki nemusí mať nové ceny
[ "$(date -u +%H%M)" -lt 0010 ] && exit 0

if ! out=$(node tools/update-data.mjs --market-only 2>&1); then
  log "stiahnutie zlyhalo, skúsim neskôr: $(echo "$out" | grep -m1 -i error || echo "$out" | tail -1)"
  exit 0
fi

if ! git diff --quiet -- "$FILE"; then
  git commit -q -m "Market prices $today" -- "$FILE" || { log "commit zlyhal"; exit 0; }
fi

# push len vtedy, keď sme na main a je čo poslať (aj commit z minulého neúspešného pokusu)
if [ "$(git rev-parse --abbrev-ref HEAD)" != "main" ]; then
  log "nie som na vetve main, push preskakujem"
  exit 0
fi
if [ -n "$(git log origin/main..main --oneline 2>/dev/null)" ]; then
  if ! err=$(git push -q origin main 2>&1); then
    log "push zlyhal, skúsim neskôr: $(echo "$err" | tr '\n' ' ')"
    exit 0
  fi
fi

mkdir -p data
echo "$today" > "$MARKER"
log "ceny za $today sú na GitHube"
