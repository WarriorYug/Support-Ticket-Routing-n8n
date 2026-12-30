// n8n Code Node: Parse, Validate & Apply Deterministic Routing Rules
// Input: Output of "HTTP Request - Ollama LLM" (with access to original Webhook payload)

const CONFIDENCE_THRESHOLD = 0.75;

const ALLOWED_CATEGORIES = [
  "IT_SUPPORT",
  "ACADEMIC_ADMIN",
  "BILLING_FEES",
  "ACCOUNT_ACCESS",
  "GENERAL_INQUIRY",
  "SAFETY_SENSITIVE",
  "OTHER"
];

const ALLOWED_PRIORITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];

const SENSITIVE_KEYWORDS = [
  "harassment", "harass", "bully", "bullying", "abuse", "assault",
  "self-harm", "self harm", "suicide", "hurt myself", "kill myself",
  "threat", "threatening", "legal action", "lawyer", "attorney",
  "subpoena", "discrimination", "data breach", "privacy breach",
  "hacked account", "compromised", "unauthorized access"
];

const HUMAN_REQUEST_KEYWORDS = [
  "speak to a human", "talk to a human", "real person", "human agent",
  "escalate", "supervisor", "manager", "dean", "human support",
  "representative", "someone call me", "not a bot"
];

function extractTicketInput() {
  try {
    const webhookData = $('Webhook - Ticket Intake').first().json;
    const body = (webhookData && webhookData.body && typeof webhookData.body === 'object')
      ? webhookData.body
      : (webhookData || {});
    return body;
  } catch (e) {
    return {};
  }
}

function validateInput(ticket) {
  const warnings = [];
  if (!ticket || typeof ticket !== 'object' || Array.isArray(ticket)) {
    return { valid: false, warnings: ["Request body must be a JSON object."], sanitized: null };
  }
  const ticketId = typeof ticket.ticket_id === 'string' && ticket.ticket_id.trim()
    ? ticket.ticket_id.trim()
    : null;
  const subject = typeof ticket.subject === 'string' && ticket.subject.trim()
    ? ticket.subject.trim()
    : null;
  const message = typeof ticket.message === 'string' && ticket.message.trim()
    ? ticket.message.trim()
    : null;

  if (!ticketId) warnings.push("Missing or empty 'ticket_id'.");
  if (!subject) warnings.push("Missing or empty 'subject'.");
  if (!message) warnings.push("Missing or empty 'message'.");

  return {
    valid: Boolean(ticketId && subject && message),
    warnings,
    sanitized: {
      ticket_id: ticketId || "UNKNOWN-TICKET",
      sender_role: (typeof ticket.sender_role === 'string' && ticket.sender_role.trim())
        ? ticket.sender_role.trim()
        : "student",
      channel: (typeof ticket.channel === 'string' && ticket.channel.trim())
        ? ticket.channel.trim()
        : "web_portal",
      subject: subject || "",
      message: message || ""
    }
  };
}

function parseOllamaJson(rawItem) {
  const parseWarnings = [];
  if (!rawItem || rawItem.error) {
    parseWarnings.push("Ollama API request failed or returned an error.");
    return { parsed: null, parseWarnings };
  }

  let content = "";
  if (rawItem.message && typeof rawItem.message.content === 'string') {
    content = rawItem.message.content;
  } else if (typeof rawItem.response === 'string') {
    content = rawItem.response;
  } else if (typeof rawItem === 'string') {
    content = rawItem;
  }

  content = content.trim();
  if (!content) {
    parseWarnings.push("Ollama returned an empty response.");
    return { parsed: null, parseWarnings };
  }

  // Strip accidental markdown code fences if the model included them
  content = content.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();

  try {
    const obj = JSON.parse(content);
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      parseWarnings.push("Model JSON output is not an object.");
      return { parsed: null, parseWarnings };
    }
    return { parsed: obj, parseWarnings };
  } catch (err) {
    parseWarnings.push("Malformed JSON returned by model: " + err.message);
    return { parsed: null, parseWarnings };
  }
}

function keywordMatch(text, keywords) {
  const lower = (text || "").toLowerCase();
  return keywords.filter((kw) => lower.includes(kw));
}

function selectQueue(category, isSensitive) {
  if (isSensitive || category === "SAFETY_SENSITIVE") return "trust-safety-team";
  switch (category) {
    case "IT_SUPPORT":
    case "ACCOUNT_ACCESS":
      return "it-service-desk";
    case "ACADEMIC_ADMIN":
      return "academic-registrar";
    case "BILLING_FEES":
      return "student-accounts-billing";
    case "GENERAL_INQUIRY":
      return "student-helpdesk-tier1";
    default:
      return "general-triage-queue";
  }
}

// --- Main Execution ---
const rawInput = extractTicketInput();
const inputCheck = validateInput(rawInput);
const ticket = inputCheck.sanitized || {
  ticket_id: "UNKNOWN-TICKET",
  sender_role: "unknown",
  channel: "unknown",
  subject: "",
  message: ""
};

const combinedText = `${ticket.subject} ${ticket.message}`;
const sensitiveHits = keywordMatch(combinedText, SENSITIVE_KEYWORDS);
const humanHits = keywordMatch(combinedText, HUMAN_REQUEST_KEYWORDS);

const ollamaRaw = $input.first().json;
const { parsed, parseWarnings } = parseOllamaJson(ollamaRaw);

const validationWarnings = [...inputCheck.warnings, ...parseWarnings];
const escalationReasons = [];

if (!inputCheck.valid) {
  escalationReasons.push("malformed_input");
}

// Normalize & validate model fields
let category = "OTHER";
let priority = "MEDIUM";
let confidence = 0.0;
let summary = "Unable to generate reliable summary; routed for manual review.";
let suggestedResponse = "";
let modelSensitiveFlag = false;
let modelHumanFlag = false;
let modelValid = false;

if (parsed) {
  if (typeof parsed.category === 'string' && ALLOWED_CATEGORIES.includes(parsed.category.toUpperCase())) {
    category = parsed.category.toUpperCase();
  } else {
    validationWarnings.push(`Invalid or missing category '${parsed.category}'. Defaulted to OTHER.`);
  }

  if (typeof parsed.priority === 'string' && ALLOWED_PRIORITIES.includes(parsed.priority.toUpperCase())) {
    priority = parsed.priority.toUpperCase();
  } else {
    validationWarnings.push(`Invalid or missing priority '${parsed.priority}'. Defaulted to MEDIUM.`);
  }

  const confNum = Number(parsed.confidence);
  if (Number.isFinite(confNum) && confNum >= 0 && confNum <= 1) {
    confidence = Number(confNum.toFixed(2));
  } else {
    validationWarnings.push(`Invalid or out-of-range confidence '${parsed.confidence}'. Defaulted to 0.0.`);
    confidence = 0.0;
  }

  if (typeof parsed.summary === 'string' && parsed.summary.trim().length > 0) {
    summary = parsed.summary.trim();
  } else {
    validationWarnings.push("Missing 'summary' field from model output.");
  }

  if (typeof parsed.suggested_response === 'string' && parsed.suggested_response.trim().length > 0) {
    suggestedResponse = parsed.suggested_response.trim();
  } else {
    validationWarnings.push("Missing 'suggested_response' field from model output.");
  }

  modelSensitiveFlag = Boolean(parsed.contains_sensitive_content);
  modelHumanFlag = Boolean(parsed.requests_human);
  modelValid = validationWarnings.length === inputCheck.warnings.length;
} else {
  escalationReasons.push("model_output_invalid_or_unavailable");
}

// Deterministic escalation rules (override model autonomy)
const isSensitive = modelSensitiveFlag || sensitiveHits.length > 0 || category === "SAFETY_SENSITIVE";
const requestsHuman = modelHumanFlag || humanHits.length > 0;

if (isSensitive) {
  escalationReasons.push("sensitive_content_detected");
  category = "SAFETY_SENSITIVE";
  priority = "CRITICAL";
}
if (requestsHuman) {
  escalationReasons.push("explicit_human_support_request");
}
if (confidence < CONFIDENCE_THRESHOLD) {
  escalationReasons.push(`low_confidence_below_${CONFIDENCE_THRESHOLD}`);
}
if (priority === "CRITICAL" && !escalationReasons.includes("sensitive_content_detected")) {
  escalationReasons.push("critical_priority");
}
if (category === "BILLING_FEES" && (priority === "HIGH" || priority === "CRITICAL")) {
  escalationReasons.push("high_priority_billing_review");
}
if (!modelValid && !escalationReasons.includes("model_output_invalid_or_unavailable")) {
  escalationReasons.push("schema_validation_failed");
}

const shouldEscalate = escalationReasons.length > 0;
const route = shouldEscalate ? "escalate_human" : "auto_respond";
const assignedQueue = selectQueue(category, isSensitive);

return [
  {
    json: {
      ticket_id: ticket.ticket_id,
      sender_role: ticket.sender_role,
      channel: ticket.channel,
      route,
      requires_human_review: shouldEscalate,
      assigned_queue: assignedQueue,
      category,
      priority,
      confidence,
      summary,
      suggested_response: shouldEscalate
        ? "Thank you for contacting Student Support. Your request has been escalated to our " +
          assignedQueue + " team for personalized review. A staff member will follow up shortly."
        : suggestedResponse,
      escalation_reasons: [...new Set(escalationReasons)],
      validation_status: shouldEscalate && !modelValid ? "failed" : "passed",
      validation_warnings: validationWarnings,
      matched_keywords: {
        sensitive: sensitiveHits,
        human_request: humanHits
      },
      processed_at: new Date().toISOString()
    }
  }
];
