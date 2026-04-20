const express = require("express");
const cors = require("cors");
const multer = require("multer");
const { GoogleGenerativeAI } = require("@google/generative-ai");

const app = express();
const PORT = process.env.PORT || 8080;

// ── CORS ──────────────────────────────────────────────────────────────────────
// In Cloud Run: set ALLOWED_ORIGIN env var to your frontend URL
// e.g. "https://storage.googleapis.com,https://your-app.web.app"
const allowedOrigins = process.env.ALLOWED_ORIGIN
  ? process.env.ALLOWED_ORIGIN.split(",").map((o) => o.trim())
  : [];

app.use(
  cors({
    origin: (origin, cb) => {
      // Allow: no origin (curl/mobile), 'null' (file://), or whitelisted origins
      if (!origin || origin === "null" || allowedOrigins.includes(origin)) {
        return cb(null, true);
      }
      cb(new Error(`CORS: origin '${origin}' not allowed`));
    },
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["Content-Type"],
  })
);

// Parse JSON bodies (not used for multipart, but keep for health checks etc.)
app.use(express.json({ limit: "1mb" }));

// ── Multer — memory storage, no temp files ───────────────────────────────────
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 }, // 8 MB
  fileFilter: (_req, file, cb) => {
    const allowed = ["image/jpeg", "image/png", "image/webp", "image/gif"];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error("Only JPEG, PNG, WEBP, and GIF images are supported."));
    }
  },
});

// ── Gemini client — initialised once at startup ───────────────────────────────
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "";
const genAI = new GoogleGenerativeAI(GEMINI_API_KEY);

// ── System prompt ─────────────────────────────────────────────────────────────
const SYSTEM_PROMPT = `You are an expert cybercrime legal analyst specializing in Indian law.
Analyze the following harassment content (extracted from image or user text) with precision.

Respond ONLY in this exact JSON format — no markdown fences, no extra text:
{
  "harassment_type": "Threat | Abuse | Sexual Harassment | Stalking | Blackmail | Impersonation | Spam | Morphed Content | None",
  "severity": "Low | Medium | High | Critical",
  "suggested_action": "Ignore | Block | Report to Platform | File Police Complaint | Immediate Action Required",
  "summary": "3-4 sentences describing exactly what happened and why it is harmful",
  "applicable_laws": [
    { "act": "IT Act 2000", "section": "Section 66A", "description": "Offensive/threatening electronic messages" }
  ],
  "complaint_points": [
    "Specific evidence point 1 with exact quote if available",
    "Specific evidence point 2"
  ],
  "platform_report_steps": "Brief step-by-step instructions to report on the platform where harassment occurred",
  "urgency_note": "One sentence on how urgent this matter is",
  "should_report": true
}

Pick ALL relevant laws from:
- IT Act 2000 Section 66A: Offensive/threatening electronic messages
- IT Act 2000 Section 66C: Identity theft / impersonation
- IT Act 2000 Section 66E: Privacy violation / morphed images
- IT Act 2000 Section 67: Obscene content online
- IT Act 2000 Section 67A: Sexually explicit content
- IT Act 2000 Section 67B: Child exploitation content
- IPC Section 292: Obscene material
- IPC Section 354A: Sexual harassment
- IPC Section 354D: Cyberstalking
- IPC Section 499: Defamation
- IPC Section 503: Criminal intimidation / threats
- IPC Section 506: Punishment for criminal intimidation
- IPC Section 507: Anonymous criminal threats
- IPC Section 509: Insulting modesty of a woman
- POCSO Act: If victim is a minor
- Protection of Women from Domestic Violence Act: If from intimate partner

Only include genuinely applicable sections. Do NOT hallucinate.`;

// ── Helpers ───────────────────────────────────────────────────────────────────
function toInlinePart(buffer, mimeType) {
  return { inlineData: { data: buffer.toString("base64"), mimeType } };
}

function parseJSON(text) {
  const cleaned = text
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();
  return JSON.parse(cleaned);
}

// ── Routes ────────────────────────────────────────────────────────────────────

app.get("/", (_req, res) => {
  res.json({ status: "ok", service: "SaveHer AI Lite API", version: "1.0.0" });
});

app.get("/health", (_req, res) => {
  res.json({ status: "healthy", timestamp: new Date().toISOString() });
});

// POST /analyze — multipart/form-data: optional "image" file + optional "text"
app.post("/analyze", upload.single("image"), async (req, res) => {
  // 1. Guard: API key must be present
  if (!GEMINI_API_KEY) {
    return res.status(500).json({ error: "GEMINI_API_KEY is not configured on the server." });
  }

  // 2. Guard: must have at least image or text
  const userText = (req.body && req.body.text) ? req.body.text.trim() : "";
  const hasImage = !!req.file;

  if (!hasImage && !userText) {
    return res.status(400).json({ error: "Please provide an image or a description to analyze." });
  }

  try {
    const model = genAI.getGenerativeModel({
      model: "gemini-2.0-flash",
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: 2048,
      },
    });

    // Build content parts
    const parts = [{ text: SYSTEM_PROMPT }];
    if (hasImage) parts.push(toInlinePart(req.file.buffer, req.file.mimetype));
    if (userText)  parts.push({ text: `\n\nUser description:\n${userText}` });

    const result  = await model.generateContent(parts);
    const rawText = result.response.text();

    let analysis;
    try {
      analysis = parseJSON(rawText);
    } catch {
      console.error("[/analyze] JSON parse failed. Raw:", rawText.slice(0, 200));
      return res.status(502).json({
        error: "AI returned an unexpected format. Please try again.",
      });
    }

    // Attach metadata
    analysis.analyzed_at = new Date().toISOString();
    analysis.has_image   = hasImage;

    return res.json({ success: true, analysis });

  } catch (err) {
    const msg = (err && err.message) ? err.message : String(err);
    console.error("[/analyze] Gemini error:", msg);

    if (msg.includes("API_KEY_INVALID") || msg.includes("API key not valid")) {
      return res.status(401).json({ error: "Invalid Gemini API key." });
    }
    if (msg.includes("RESOURCE_EXHAUSTED") || msg.includes("quota") || msg.includes("429")) {
      return res.status(429).json({ error: "Gemini API quota exceeded. Please wait a moment and try again." });
    }
    if (msg.includes("SAFETY") || msg.includes("safety")) {
      return res.status(422).json({
        success: true,
        analysis: {
          harassment_type: "Blocked — Sensitive Content",
          severity: "High",
          suggested_action: "File Police Complaint",
          summary: "The content was automatically blocked by AI safety filters, which typically indicates highly sensitive or explicit material that requires immediate attention.",
          applicable_laws: [],
          complaint_points: ["Content blocked by AI safety filters — treat as high-priority evidence."],
          platform_report_steps: "Report directly at cybercrime.gov.in and contact helpline 1930.",
          urgency_note: "Treat this as high urgency — seek legal help immediately.",
          should_report: true,
          analyzed_at: new Date().toISOString(),
          has_image: hasImage,
        },
      });
    }

    return res.status(500).json({ error: `Analysis error: ${msg.slice(0, 150)}` });
  }
});

// ── Global error handler (catches multer errors etc.) ─────────────────────────
app.use((err, _req, res, _next) => {
  console.error("[Global]", err.message);
  res.status(err.status || 400).json({ error: err.message || "Bad request" });
});

// ── Start ─────────────────────────────────────────────────────────────────────
app.listen(PORT, "0.0.0.0", () => {
  console.log(`✅  SaveHer AI Lite API listening on 0.0.0.0:${PORT}`);
});

module.exports = app;
