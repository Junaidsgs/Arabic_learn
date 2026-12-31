#!/usr/bin/env bash
set -e
PORT="${1:-8080}"
DIR="$(cd "$(dirname "$0")" && pwd)"
IP="$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || echo 'localhost')"

echo ""
echo "=================================================="
echo "  Quranic Arabic Studio — Mobile Web Server"
echo "=================================================="
echo "  On this Mac:    http://localhost:${PORT}"
echo "  On your Phone:  http://${IP}:${PORT}"
echo "  (Make sure phone & Mac are on the same Wi-Fi)"
echo "=================================================="
echo ""
echo "Press Ctrl+C to stop."
cd "$DIR"
python3 -m http.server "$PORT" --bind 0.0.0.0
