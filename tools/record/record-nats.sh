#!/bin/sh
# Record a read-only fixture from a NATS UNS (JetStream) with nats-box: the last message per subject of the
# factory streams and the receipts, and windows of history. Only subscribes; never publishes. Credentials stay where
# they are (mounted read-only into the container) and never land in the output.
# Every take is bounded: last-per-subject by the stream's subject count, windows by a count cap and a timeout —
# a live stream never runs dry, so `--wait` alone would never end.
#
#   NATS_URL=tls://host:port CREDS=/path/x.creds CA=/path/ca.pem [ADD_HOST=name:ip] OUT=/tmp/rec \
#   [FT_SINCE=60m] [FTEL_SINCE=60s] [BIZ_SINCE=30m] [MAX=5000] [BIZ_MAX=5000] [TAKE_TIMEOUT=600] \
#     tools/record/record-nats.sh
#   node tools/record/nats-dump-to-jsonl.mjs --exclude unsac.edge-key. $OUT/dump > recording.jsonl
set -eu
: "${NATS_URL:?}" "${CREDS:?}" "${CA:?}" "${OUT:?}"
IMG=natsio/nats-box:0.14.5
mkdir -p "$OUT/dump" "$OUT/info"
docker_nats() { # dump-dir, then nats arguments
  d="$1"; shift
  docker run --rm -i -u "$(id -u):$(id -g)" --network host ${ADD_HOST:+--add-host "$ADD_HOST"} \
    -v "$CREDS:/c:ro" -v "$CA:/ca.pem:ro" -v "$d:/d" "$IMG" nats -s "$NATS_URL" --creds /c --tlsca /ca.pem "$@"
}
for s in BUSINESS FACTORY_TELEMETRY FACTORY_TRANSACTIONAL UNSAC_REPORTS; do
  docker_nats "$OUT/info" stream info "$s" --json > "$OUT/info/$s.json"
done
subjects() { # number of subjects in a stream (from its info)
  grep -o '"num_subjects": *[0-9]*' "$OUT/info/$1.json" | grep -o '[0-9]*$' || echo 0
}
take() { # name stream subject count mode...
  n="$1"; st="$2"; sub="$3"; cnt="$4"; shift 4
  mkdir -p "$OUT/dump/$n"
  [ "$cnt" -gt 0 ] || return 0
  # docker run proxies SIGINT to nats, so the timeout ends the container too
  timeout -s INT "${TAKE_TIMEOUT:-600}" docker run --rm -i -u "$(id -u):$(id -g)" --network host ${ADD_HOST:+--add-host "$ADD_HOST"} \
    -v "$CREDS:/c:ro" -v "$CA:/ca.pem:ro" -v "$OUT/dump/$n:/d" "$IMG" nats -s "$NATS_URL" --creds /c --tlsca /ca.pem \
    sub --stream "$st" "$@" "$sub" --count "$cnt" --dump /d --wait 10s >/dev/null 2>&1 || true
}
take ft-last   FACTORY_TRANSACTIONAL 'factory.>'  "$(subjects FACTORY_TRANSACTIONAL)" --last-per-subject
take ftel-last FACTORY_TELEMETRY     'factory.>'  "$(subjects FACTORY_TELEMETRY)"     --last-per-subject
take rep-last  UNSAC_REPORTS         'unsac.>'    "$(subjects UNSAC_REPORTS)"         --last-per-subject
take ft-win    FACTORY_TRANSACTIONAL 'factory.>'  "${MAX:-5000}"     --since "${FT_SINCE:-60m}"
take ftel-win  FACTORY_TELEMETRY     'factory.>'  "${MAX:-5000}"     --since "${FTEL_SINCE:-60s}"
take biz-win   BUSINESS              'business.>' "${BIZ_MAX:-5000}" --since "${BIZ_SINCE:-30m}"
