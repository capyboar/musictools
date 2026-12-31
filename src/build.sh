#!/bin/sh
set -eu
cd "$(dirname "$0")"
LIST=$(grep -ohE "EXPORT [^(]*c_[a-z_]+" main.c spa.inc piano.inc | grep -oE "c_[a-z_]+$" | sort -u | sed 's/^/_/' | paste -sd,)
emcc main.c -o ../capy.js --js-library glue.js -O2 -sALLOW_MEMORY_GROWTH=1 -sENVIRONMENT=web -sEXPORTED_FUNCTIONS=_main,_malloc,_free,$LIST
