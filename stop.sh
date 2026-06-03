#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
BACKEND_PID_FILE="$ROOT_DIR/.backend.pid"
FRONTEND_PID_FILE="$ROOT_DIR/.frontend.pid"

stop_service() {
  local pidfile="$1"
  local name="$2"
  if [[ -f "$pidfile" ]]; then
    local pid
    pid=$(cat "$pidfile")
    if kill -0 "$pid" 2>/dev/null; then
      echo "Stopping $name (PID $pid)..."
      kill "$pid"
    else
      echo "$name (PID $pid) already stopped."
    fi
    rm -f "$pidfile"
  else
    echo "No PID file found for $name."
  fi
}

stop_service "$BACKEND_PID_FILE"  "backend"
stop_service "$FRONTEND_PID_FILE" "frontend"

echo "Done."
