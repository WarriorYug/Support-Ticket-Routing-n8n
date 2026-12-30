# Architecture & Deterministic Routing Rules

## Design Goal

Combine the flexibility of a local LLM (Ollama) for classifying unstructured support messages with **deterministic guardrails** so unsafe, ambiguous, or malformed tickets never receive unchecked automated replies.

## Node-by-Node Breakdown

| Step | Node Name | Type | Purpose |
|------|-----------|------|---------|
| 1 | `Webhook - Ticket Intake` | Webhook (`POST`) | Accepts JSON ticket input at `/webhook/support-ticket`. |
| 2 | `HTTP Request - Ollama LLM` | HTTP Request | Sends ticket text + strict JSON schema instructions to local Ollama (`/api/chat`). Configured with `onError: continueRegularOutput` so outages fall through safely to escalation. |
| 3 | `Code - Parse & Validate` | Code (JS) | Validates input fields, parses and sanitizes LLM JSON, enforces enums/ranges, and runs deterministic keyword + threshold rules. |
| 4 | `IF - Auto-Respond Safe?` | IF | Routes `route === "auto_respond"` to the True branch and everything else to the False branch. |
| 5 | `Set - Auto Response Payload` | Set | Formats standardized `AUTO_RESPOND` JSON payload. |
| 6 | `Set - Escalation Payload` | Set | Formats standardized `HUMAN_ESCALATION` JSON payload. |
| 7 | `Respond to Webhook - Auto` | Respond to Webhook | Returns HTTP `200` JSON for automated replies. |
| 8 | `Respond to Webhook - Escalation` | Respond to Webhook | Returns HTTP `202` JSON for tickets queued for human review. |

## Allowed Categories & Queue Mapping

| Category | Assigned Queue |
|----------|----------------|
| `IT_SUPPORT` | `it-service-desk` |
| `ACCOUNT_ACCESS` | `it-service-desk` |
| `ACADEMIC_ADMIN` | `academic-registrar` |
| `BILLING_FEES` | `student-accounts-billing` |
| `GENERAL_INQUIRY` | `student-helpdesk-tier1` |
| `SAFETY_SENSITIVE` | `trust-safety-team` |
| `OTHER` | `general-triage-queue` |

## Deterministic Escalation Conditions

Any **single** condition below forces `route = "escalate_human"`:

1. `malformed_input`: Missing/empty `ticket_id`, `subject`, or `message`.
2. `model_output_invalid_or_unavailable`: Ollama timeout, connection error, empty output, or invalid JSON.
3. `schema_validation_failed`: Invalid enum value, missing required text fields, or out-of-range confidence.
4. `sensitive_content_detected`: Model flag OR deterministic keyword hit (harassment, abuse, self-harm, threats, legal, data/privacy breach). Overrides category to `SAFETY_SENSITIVE` and priority to `CRITICAL`.
5. `explicit_human_support_request`: Model flag OR keyword hit (`speak to a human`, `escalate`, `supervisor`, `dean`, etc.).
6. `low_confidence_below_0.75`: Confidence score `< 0.75`.
7. `critical_priority`: Priority is `CRITICAL`.
8. `high_priority_billing_review`: `BILLING_FEES` ticket with `HIGH` or `CRITICAL` priority.
