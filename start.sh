#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
BACKEND_PID_FILE="$ROOT_DIR/.backend.pid"
FRONTEND_PID_FILE="$ROOT_DIR/.frontend.pid"

# ── Kill precedenti ──────────────────────────────────────────────────────────
kill_prev() {
  local pidfile="$1"
  local name="$2"
  if [[ -f "$pidfile" ]]; then
    local pid
    pid=$(cat "$pidfile")
    if kill -0 "$pid" 2>/dev/null; then
      echo "Stopping previous $name (PID $pid)..."
      kill "$pid"
    fi
    rm -f "$pidfile"
  fi
}

kill_prev "$BACKEND_PID_FILE"  "backend"
kill_prev "$FRONTEND_PID_FILE" "frontend"

# ── Backend ──────────────────────────────────────────────────────────────────
echo "Starting backend..."
cd "$ROOT_DIR/backend"

# Carica .env se presente (parser sicuro, non esegue valori come comandi)
if [[ -f "$ROOT_DIR/backend/.env" ]]; then
  while IFS='=' read -r key value || [[ -n "$key" ]]; do
    [[ "$key" =~ ^[[:space:]]*# ]] && continue
    [[ -z "${key// }" ]] && continue
    export "$key=$value"
  done < "$ROOT_DIR/backend/.env"
fi

# Usa il venv di Poetry dentro backend/ se esiste, altrimenti python di sistema
UVICORN="$ROOT_DIR/backend/.venv/bin/uvicorn"
if [[ ! -x "$UVICORN" ]]; then
  UVICORN="uvicorn"
fi

"$UVICORN" app.main:app --host 0.0.0.0 --port 8000 --reload \
  > "$ROOT_DIR/backend.log" 2>&1 &
echo $! > "$BACKEND_PID_FILE"
echo "  Backend PID $(cat "$BACKEND_PID_FILE") → http://localhost:8000"

# ── Frontend ─────────────────────────────────────────────────────────────────
echo "Starting frontend..."
cd "$ROOT_DIR/frontend"
npm run dev > "$ROOT_DIR/frontend.log" 2>&1 &
echo $! > "$FRONTEND_PID_FILE"
echo "  Frontend PID $(cat "$FRONTEND_PID_FILE") → http://localhost:5173"

echo ""
echo "Logs:  tail -f $ROOT_DIR/backend.log"
echo "       tail -f $ROOT_DIR/frontend.log"
echo ""
echo "To stop: kill \$(cat $ROOT_DIR/.backend.pid) \$(cat $ROOT_DIR/.frontend.pid)"
