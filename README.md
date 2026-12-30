# n8n Intelligent Support Ticket Routing (Ollama + Deterministic Guardrails)

An **n8n intelligent workflow automation** project for the **Support Ticket Routing** use case (Course Outcome **CO4 — L4**). It accepts anonymized support tickets via webhook, calls a **local Ollama LLM** for structured classification, validates and enforces deterministic safety/escalation rules in a JavaScript **Code** node, routes requests using an **IF** node, and returns structured JSON via **Respond to Webhook**.

> **Privacy Note:** All sample payloads and test cases use strictly **fictional or anonymized data**.

## Workflow Architecture

```text
Webhook (POST /webhook/support-ticket)
   │
   ▼
HTTP Request ──► Local Ollama API (/api/chat, JSON mode)
   │  (onError: continueRegularOutput)
   ▼
Code Node ──► Input validation + JSON parsing + schema checks + deterministic escalation rules
   │
   ▼
IF Node ──► route === "auto_respond" ?
   ├── TRUE  ──► Set (Auto Response Payload)  ──► Respond to Webhook (HTTP 200)
   └── FALSE ──► Set (Escalation Payload)     ──► Respond to Webhook (HTTP 202)
```

## Key Features

- **Webhook Intake (`POST /webhook/support-ticket`)**: Accepts structured JSON (`ticket_id`, `sender_role`, `channel`, `subject`, `message`).
- **Local LLM via Ollama**: Calls `http://host.docker.internal:11434/api/chat` with `format: "json"` and `temperature: 0.1` using `llama3.2:3b` (easily swappable with `mistral`, `qwen2.5:3b`, etc.).
- **Structured Output Schema**: Requests `category`, `priority`, `confidence`, `summary`, `suggested_response`, `contains_sensitive_content`, and `requests_human`.
- **Safe Parsing & Validation (Code Node)**:
  - Handles missing/malformed ticket payloads without crashing.
  - Strips accidental markdown code fences and catches malformed JSON or Ollama API errors.
  - Validates enum values (`category`, `priority`) and numeric range (`confidence` in `[0.0, 1.0]`).
- **Deterministic Escalation Guardrails** (override the LLM when needed):
  - **Low confidence**: `confidence < 0.75`
  - **Sensitive content**: harassment, abuse, self-harm, threats, legal issues, privacy/data breaches
  - **Explicit human request**: `"speak to a human"`, `"escalate"`, `"supervisor"`, `"dean"`, etc.
  - **High-risk priority/category**: `CRITICAL` priority or high-priority `BILLING_FEES` disputes
  - **Malformed input / invalid model output**
- **Conditional Routing & Structured Response**: `IF` node splits safe auto-responses (`HTTP 200`, `AUTO_RESPOND`) from human escalations (`HTTP 202`, `HUMAN_ESCALATION`).

## Repository Structure

```text
n8n-intelligent-support-routing/
├── README.md
├── LICENSE
├── .gitignore
├── .env.example
├── docker-compose.yml
├── workflows/
│   └── support_ticket_routing.json   # Import directly into n8n
├── scripts/
│   ├── validate_logic.js             # Standalone copy of the n8n Code node JS
│   ├── test_workflow.py              # Automated webhook test runner (+ --dry-run)
│   └── run_tests.sh                  # Convenience bash wrapper
├── test-data/                        # Fictional/anonymized test payloads
│   ├── 01_normal_password_reset.json
│   ├── 02_normal_course_registration.json
│   ├── 03_uncertain_low_confidence.json
│   ├── 04_malformed_input_missing_fields.json
│   ├── 05_escalation_sensitive_harassment.json
│   ├── 06_escalation_human_request.json
│   ├── 07_escalation_mental_health_safety.json
│   └── expected_outcomes.json
└── docs/
    ├── ARCHITECTURE.md
    └── TESTING.md
```

## Quick Start

### 1. Prerequisites
- **Ollama** installed and running locally with a model pulled:
  ```bash
  ollama pull llama3.2:3b
  ollama serve
  ```
- **n8n** running locally (via `npx n8n` or Docker Compose).

### 2. Start n8n (Optional Docker Compose)
```bash
cp .env.example .env
docker compose up -d
```
Open `http://localhost:5678`.

> **URL Tip:** If running **n8n via Docker**, keep the HTTP Request node URL as `http://host.docker.internal:11434/api/chat`. If running **n8n natively via Node/npx**, change it to `http://localhost:11434/api/chat`.

### 3. Import & Activate the Workflow
1. In n8n, go to **Workflows → Import from File**.
2. Select `workflows/support_ticket_routing.json`.
3. Toggle the workflow **Active** (for `/webhook/support-ticket`), or click **Execute workflow** to use the test URL `/webhook-test/support-ticket`.

### 4. Run Automated Tests
Validate test fixtures offline first:
```bash
python3 scripts/test_workflow.py --dry-run
```
Run against your live n8n webhook:
```bash
python3 scripts/test_workflow.py --url http://localhost:5678/webhook/support-ticket
```
Or send a single test ticket with `curl`:
```bash
curl -X POST http://localhost:5678/webhook/support-ticket \
  -H "Content-Type: application/json" \
  -d @test-data/01_normal_password_reset.json
```

## Example Responses

**Auto-Respond (`HTTP 200`):**
```json
{
  "status": "processed",
  "decision": "AUTO_RESPOND",
  "ticket_id": "TKT-2026-0001",
  "category": "ACCOUNT_ACCESS",
  "priority": "LOW",
  "confidence": 0.92,
  "summary": "Student forgot campus Wi-Fi password after switching laptops.",
  "response_message": "You can reset your campus Wi-Fi password via the IT self-service portal...",
  "assigned_queue": "it-service-desk",
  "requires_human_review": false,
  "escalation_reasons": [],
  "validation_status": "passed",
  "validation_warnings": [],
  "processed_at": "2026-12-30T08:40:00.000Z"
}
```

**Human Escalation (`HTTP 202`):**
```json
{
  "status": "escalated",
  "decision": "HUMAN_ESCALATION",
  "ticket_id": "TKT-2026-0005",
  "category": "SAFETY_SENSITIVE",
  "priority": "CRITICAL",
  "confidence": 0.88,
  "summary": "Student reports repeated harassment and threatening messages in a lab group.",
  "response_message": "Thank you for contacting Student Support. Your request has been escalated to our trust-safety-team team for personalized review. A staff member will follow up shortly.",
  "assigned_queue": "trust-safety-team",
  "requires_human_review": true,
  "escalation_reasons": ["sensitive_content_detected"],
  "validation_status": "passed",
  "validation_warnings": [],
  "processed_at": "2026-12-30T08:41:00.000Z"
}
```

## License

Released under the [MIT License](LICENSE).
