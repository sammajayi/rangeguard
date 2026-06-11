#!/usr/bin/env bash
set -e

echo "==============================="
echo "  RangeGuard — Quick Demo"
echo "==============================="
echo ""

# Check prerequisites
if ! docker info > /dev/null 2>&1; then
  echo "Error: Docker is not running"
  exit 1
fi

if [ ! -f .env ]; then
  echo "No .env found — copying from .env.example"
  cp .env.example .env
fi

# Start Speculos if not running
if ! docker compose ps | grep -q "Up"; then
  echo "Starting Speculos emulator..."
  docker compose up -d
  sleep 3
fi

echo ""
echo "Speculos UI  → http://localhost:41000"
echo "Dashboard    → http://localhost:3000"
echo ""

# Start agent in background
echo "Starting agent..."
pnpm dev:agent &
AGENT_PID=$!
sleep 3

# Trigger payout
echo ""
echo "Triggering payout..."
pnpm trigger 2>/dev/null || echo "Trigger sent"

echo ""
echo "Watch the Speculos screen at http://localhost:41000"
echo "Agent logs are streaming below..."
echo "Press Ctrl+C to stop"
echo ""

# Follow logs
tail -f logs.jsonl 2>/dev/null | while IFS= read -r line; do
  ts=$(echo "$line" | jq -r '.ts // empty' 2>/dev/null)
  step=$(echo "$line" | jq -r '.step // empty' 2>/dev/null)
  msg=$(echo "$line" | jq -r '.message // empty' 2>/dev/null)
  if [ -n "$step" ]; then
    printf "\033[90m%s\033[0m \033[1m%-14s\033[0m %s\n" \
      "$(date -r $((ts/1000)) '+%H:%M:%S' 2>/dev/null || echo '--:--:--')" \
      "$step" "$msg"
  fi
done

cleanup() {
  echo ""
  echo "Stopping agent..."
  kill $AGENT_PID 2>/dev/null
  wait $AGENT_PID 2>/dev/null
  echo "Done."
}
trap cleanup EXIT INT TERM
