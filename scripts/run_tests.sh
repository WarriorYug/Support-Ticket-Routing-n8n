#!/usr/bin/env bash
set -euo pipefail

WEBHOOK_URL="${N8N_WEBHOOK_URL:-http://localhost:5678/webhook/support-ticket}"
python3 "$(dirname "$0")/test_workflow.py" --url "$WEBHOOK_URL"
