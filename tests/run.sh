#!/bin/bash
# All tests of Hisob, or the ones named:  tests/run.sh   |   tests/run.sh cabinet site
# Needs python3 with playwright and openpyxl (pip install playwright openpyxl; playwright install chromium) and node.
# Each browser test gets a fresh stand-in for Uzum (tests/cabinet/mock.py) with invented shops; the real Uzum is never asked.
cd "$(dirname "$0")/.." || exit 1
PORT=${PORT:-8787}; export BASE="http://localhost:$PORT/" HISOB_URL="http://localhost:$PORT/"
bad=0
run() { # name, command…
  local name=$1; shift
  PORT=$PORT python3 tests/cabinet/mock.py >/dev/null 2>&1 & local mock=$!
  for _ in $(seq 40); do curl -sf -o /dev/null "$BASE""app.html" && break; sleep 0.25; done
  mkdir -p tests/cabinet/.out; local log=tests/cabinet/.out/$name.log
  if "$@" >"$log" 2>&1; then echo "OK    $name  $(grep -oE '"checks": [0-9]+|[0-9]+ OK, 0 FAIL|calc checks [0-9]+|Ran [0-9]+ tests' "$log" | tail -1)"
  else bad=1; echo "FAIL  $name  (everything it said: $log)"; grep -E '^FAIL |File "[^"]*/tests/' "$log" | head -40; tail -12 "$log"; fi
  kill $mock 2>/dev/null; wait $mock 2>/dev/null
}
want=" ${*:-cabinet edge assistant extension site numbers prices autobid} "
[[ $want == *" cabinet "* ]] && run cabinet python3 tests/cabinet/test_cabinet.py
[[ $want == *" edge "* ]] && run edge python3 tests/cabinet/test_edge.py
[[ $want == *" assistant "* ]] && run assistant python3 tests/assistant/test_assistant.py
# the extension talks only to the addresses in its manifest: the site and localhost:8787
[[ $want == *" extension "* ]] && { [ "$PORT" = 8787 ] && run extension python3 tests/extension/test_extension.py || { [ "$PORT" = 8787 ] || echo "SKIP  extension  works only with PORT=8787"; }; }
[[ $want == *" site "* ]] && run site python3 tests/site/test_site.py
[[ $want == *" numbers "* ]] && run numbers node tests/assistant/test_numcheck.mjs
[[ $want == *" prices "* ]] && run prices node tests/extension/test_calc.mjs
[[ $want == *" autobid "* ]] && run autobid python3 tests/test_autobid.py
exit $bad
