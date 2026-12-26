#!/usr/bin/env bash
# Аудит зависимостей: находки — предупреждение, сорванная проверка — ошибка.
# Запуск: .github/scripts/audit.sh backend|frontend
set -uo pipefail

part="$1"
report="$(mktemp)"
cd "$part" || exit 1

# Код выхода 1 и при находках, и при сбое сети, поэтому судим по JSON
bun audit --json > "$report"
if ! jq -e 'type == "object"' "$report" > /dev/null 2>&1; then
  echo "::error::Аудит $part не выполнен: реестр не вернул отчёт"
  exit 1
fi

# --audit-level в режиме JSON не действует
rows="$(jq -r '
  to_entries
  | map(.key as $name | (.value | map(select(.severity == "critical" or .severity == "high"))) as $found
      | select($found | length > 0)
      | {name: $name,
         critical: ($found | map(select(.severity == "critical")) | length),
         high: ($found | map(select(.severity == "high")) | length),
         url: ($found | sort_by(.severity) | .[0].url)})
  | sort_by(-.critical, -.high, .name)
  | .[] | "| \(.name) | \(.critical) | \(.high) | \(.url) |"' "$report")"
critical="$(jq '[.[][] | select(.severity == "critical")] | length' "$report")"
high="$(jq '[.[][] | select(.severity == "high")] | length' "$report")"

{
  echo "### Аудит $part: critical $critical, high $high"
  if [ -n "$rows" ]; then
    echo
    echo "| Пакет | Critical | High | Пример |"
    echo "|---|---|---|---|"
    echo "$rows"
  fi
} | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"

if [ "$((critical + high))" -gt 0 ]; then
  echo "::warning::Аудит $part: critical $critical, high $high — список в сводке запуска"
fi
