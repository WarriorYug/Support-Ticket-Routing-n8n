# Testing Guide

All test cases in `test-data/` use strictly **fictional and anonymized** information.

## Test Matrix

| File | Scenario | Expected Decision | Expected HTTP |
|------|----------|-------------------|---------------|
| `01_normal_password_reset.json` | Normal IT/access FAQ | `AUTO_RESPOND` | `200` |
| `02_normal_course_registration.json` | Normal academic portal query | `AUTO_RESPOND` | `200` |
| `03_uncertain_low_confidence.json` | Ambiguous/uncertain ticket | `HUMAN_ESCALATION` | `202` |
| `04_malformed_input_missing_fields.json` | Missing required fields | `HUMAN_ESCALATION` | `202` |
| `05_escalation_sensitive_harassment.json` | Harassment/threat report | `HUMAN_ESCALATION` | `202` |
| `06_escalation_human_request.json` | Explicit request for human agent | `HUMAN_ESCALATION` | `202` |
| `07_escalation_mental_health_safety.json` | Self-harm safety trigger | `HUMAN_ESCALATION` | `202` |

## Testing Malformed Ollama Output

To verify the parser handles broken LLM responses even when input is valid:
1. Temporarily stop Ollama (`pkill ollama` or stop the service) and send `01_normal_password_reset.json`.
2. Verify the workflow does **not** crash and instead returns `HTTP 202` with `decision: "HUMAN_ESCALATION"` and `escalation_reasons` containing `model_output_invalid_or_unavailable`.
3. Optionally, temporarily swap the prompt to ask for plain text instead of JSON and verify the Code node catches the JSON parse error and escalates safely.
