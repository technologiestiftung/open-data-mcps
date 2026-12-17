# ABOUTME: Verifies the deployed MCP containers over HTTPS without changing app data.
# ABOUTME: Checks health, MCP initialization, and tool discovery.
# shellcheck shell=bash
set -euo pipefail

outputs=$(bash scripts/state.sh deploy output -json)
services=$(jq -er '
  .health_urls.value as $health | .mcp_urls.value | to_entries[]
  | [.key, $health[.key], .value] | @tsv
' <<< "$outputs")

mcp_post() {
  curl --fail --silent --show-error --max-time 60 \
    -H 'Content-Type: application/json' \
    -H 'Accept: application/json, text/event-stream' \
    -H 'MCP-Protocol-Version: 2025-03-26' \
    --data "$2" "$1"
}

while IFS=$'\t' read -r service health_url mcp_url; do
  printf 'Checking %s at %s\n' "$service" "$mcp_url"
  curl --fail --silent --show-error --max-time 30 --retry 5 --retry-all-errors "$health_url" \
    | jq -e --arg service "$service" '.status == "ok" and .service == $service' >/dev/null
  mcp_post "$mcp_url" '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"deploy-smoke","version":"1.0.0"}}}' \
    | jq -e '.id == 1 and (.result.protocolVersion | type == "string")' >/dev/null
  mcp_post "$mcp_url" '{"jsonrpc":"2.0","method":"notifications/initialized"}' >/dev/null
  mcp_post "$mcp_url" '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}' \
    | jq -e '.id == 2 and (.result.tools | type == "array" and length > 0)' >/dev/null
done <<< "$services"
