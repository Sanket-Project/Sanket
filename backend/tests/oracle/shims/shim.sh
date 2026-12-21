#!/usr/bin/env bash
# Test double for an external command; conftest.py copies it under each name a
# test needs (docker, curl, iptables, ...) into a folder put first on PATH.
#
# Records "<name> <args>" to $SHIM_LOG, and anything piped in to
# "$SHIM_LOG.stdin". Behaviour comes from $SHIM_RULES, one rule per line:
#     <substring of "name args">|<exit code>|<times, 0 = always>|<stdout, \n escapes>
# The first rule that matches and has uses left decides; no rule means exit 0
# with no output. $SHIM_FAIL, when it is a substring of the call, forces exit 1.
set -u
name=$(basename "$0")
line="$name $*"
printf '%s\n' "$line" >>"${SHIM_LOG:?SHIM_LOG is not set}"
if [[ "$line" == *pg_export_snapshot* ]]; then
  printf '00000001-00000001-1\n'
  while IFS='|' read -r pattern code times output; do
    if [[ "$pattern" == 'count(*)' ]]; then printf '%b' "$output"; fi
  done <"$SHIM_RULES"
  cat >/dev/null
  exit 0
fi
if [ ! -t 0 ] && [ -z "${SHIM_NO_STDIN:-}" ]; then
  input=$(cat)
  if [ -n "$input" ]; then
    printf '%s <<< %s\n' "$line" "$input" >>"$SHIM_LOG.stdin"
  fi
fi
if [ -n "${SHIM_FAIL:-}" ] && [[ "$line" == *"$SHIM_FAIL"* ]]; then
  echo "$name: forced failure" >&2
  exit 1
fi
if [ -n "${SHIM_RULES:-}" ] && [ -f "$SHIM_RULES" ]; then
  n=0
  while IFS='|' read -r pattern code times output || [ -n "${pattern:-}" ]; do
    n=$((n + 1))
    [ -n "$pattern" ] || continue
    [[ "$line" == *"$pattern"* ]] || continue
    if [ "${times:-0}" != 0 ]; then
      counter="$SHIM_LOG.count.$n"
      used=$(cat "$counter" 2>/dev/null || echo 0)
      [ "$used" -lt "$times" ] || continue
      echo $((used + 1)) >"$counter"
    fi
    [ -z "$output" ] || printf '%b' "$output"
    exit "${code:-0}"
  done <"$SHIM_RULES"
fi
exit 0
