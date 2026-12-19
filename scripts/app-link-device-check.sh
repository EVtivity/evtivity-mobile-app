#!/usr/bin/env bash
# Checks the portal link routing of an installed Android build on a device or
# emulator: a /qr/ and a /charge/ URL on the link domain open the app, and the
# same page under the browser-only /web/ path opens the browser.
#
# Usage: scripts/app-link-device-check.sh <package> <link host>
#   scripts/app-link-device-check.sh com.evtivity.driver portal.example.com
# --approve marks the host approved for the package first (pm set-app-links),
# for a test domain that does not serve assetlinks.json.
# Exit 0 when every check passes, 1 otherwise.
set -uo pipefail

approve=0
if [ "${1:-}" = "--approve" ]; then approve=1; shift; fi
pkg="${1:-}"
host="${2:-}"
if [ -z "$pkg" ] || [ -z "$host" ]; then
  echo "usage: $0 [--approve] <package> <link host>" >&2
  exit 2
fi
ADB="${ADB:-adb}"
if [ "$approve" = 1 ]; then "$ADB" shell pm set-app-links --package "$pkg" STATE_APPROVED all; fi

fail=0
opens() {
  local url="$1" want="$2" got
  "$ADB" shell am force-stop "$pkg"
  got="$("$ADB" shell am start -W -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d "$url" 2>/dev/null | sed -n 's/^Activity: //p' | tr -d '\r')"
  if [[ "$got" == "$want"* ]]; then
    echo "ok   $url -> $got"
  else
    echo "FAIL $url -> ${got:-nothing} (want $want)"
    fail=1
  fi
}

opens "https://$host/qr/CS-CHECK/1/00000000/v1" "$pkg/"
opens "https://$host/charge/CS-CHECK/1" "$pkg/"
# The browser-only path stays out of the app (any package but the app).
got="$("$ADB" shell am start -W -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d "https://$host/web/qr/CS-CHECK/1/00000000/v1" 2>/dev/null | sed -n 's/^Activity: //p' | tr -d '\r')"
if [ -n "$got" ] && [[ "$got" != "$pkg/"* ]]; then echo "ok   /web/ -> $got"; else echo "FAIL /web/ -> ${got:-nothing} (want a browser)"; fail=1; fi
"$ADB" shell pm get-app-links "$pkg" | sed -n '/Domain verification state/,$p' | head -5
exit "$fail"
