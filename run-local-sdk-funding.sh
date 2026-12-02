#!/usr/bin/env bash
set -euo pipefail
umask 077
KIT=$(cd -- "$(dirname -- "$0")" && pwd -P)
(cd "$KIT" && sha256sum -c SHA256SUMS)
G="$HOME/ghost-dev-gates"
W="$HOME/ghost-amm-atomic-cpi.8usAW3"
FIRST="$G/first-buy.YGKHWm/ghost-v4-local-first-buy"
V4="$G/custom-ring-settlement.MQe369/ghost-custom-ring-settlement-candidate"
APP="$G/native-v45.H3z4WO/privacycash-ghost-v45-native-composition"
RUNTIME="$HOME/ghost-v4-private-prover-hjl74_7k"
for p in "$W" "$FIRST" "$V4" "$APP" "$RUNTIME";do [[ -e "$p" ]] || { echo "Required retained local path missing: $p" >&2;exit 1; };done
exec bash "$KIT/runtime/run-sdk-owned-funding.sh" "$W" "$FIRST" "$V4" "$APP" "$RUNTIME"
