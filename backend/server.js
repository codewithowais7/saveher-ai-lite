require("dotenv").config();
const express = require("express");
const cors = require("cors");
const multer = require("multer");
const { GoogleGenerativeAI } = require("@google/generative-ai");

const app = express();
const PORT = process.env.PORT || 8080;

// ── CORS ──────────────────────────────────────────────────────────────────────
const allowedOrigins = process.env.ALLOWED_ORIGIN
  ? process.env.ALLOWED_ORIGIN.split(",").map((o) => o.trim())
  : ["http://localhost:3000", "http://127.0.0.1:5500"];

app.use(
  cors({
    origin: (origin, cb) => {
      // Allow requests with no origin (e.g. mobile apps, curl) or file:// requests ('null' origin)
      if (!origin || origin === "null" || allowedOrigins.includes(origin)) return cb(null, true);
      cb(new Error("Not allowed by CORS"));
    },
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["Content-Type"],
  })
);

app.use(express.json({ limit: "10mb" }));

// ── Multer (memory storage – no disk writes needed) ───────────────────────────
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 }, // 8 MB max
  fileFilter: (_, file, cb) => {
    const allowed = ["image/jpeg", "image/png", "image/webp", "image/gif"];
    allowed.includes(file.mimetype)
      ? cb(null, true)
      : cb(new Error("Only JPEG, PNG, WEBP and GIF images are supported."));
  },
});

// ── Gemini client ─────────────────────────────────────────────────────────────
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || "");

const SYSTEM_PROMPT = `You are an expert cybercrime legal analyst specializing in Indian law.
Analyze the following harassment content (extracted from image or user text) with precision.

Perform deep analysis and respond ONLY in this exact JSON format, no markdown, no extra text:
{
  "harassment_type": "one of: Threat | Abuse | Sexual Harassment | Stalking | Blackmail | Impersonation | Spam | Morphed Content | None",
  "severity": "one of: Low | Medium | High | Critical",
  "suggested_action": "one of: Ignore | Block | Report to Platform | File Police Complaint | Immediate Action Required",
  "summary": "3-4 sentences describing exactly what happened and why it is harmful",
  "applicable_laws": [
    {
      "act": "IT Act 2000",
      "section": "Section 66C",
      "description": "Identity theft"
    }
  ],
  "complaint_points": [
    "Specific evidence point 1 with exact quote if available",
    "Specific evidence point 2",
    "Specific evidence point 3"
  ],
  "platform_report_steps": "Brief instructions on how to report this on the platform where harassment occurred",
  "urgency_note": "One sentence on how urgent this matter is",
  "should_report": true
}

For applicable_laws, pick ALL relevant ones from this list based on actual content:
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
- IPC Section 509: Words or gestures insulting modesty of a woman
- POCSO Act: If victim is a minor
- Protection of Women from Domestic Violence Act: If from intimate partner

Only include sections that are genuinely applicable. Do not include irrelevant ones.`;

// ── Helper: convert buffer to Gemini inline part ──────────────────────────────
function bufferToGenerativePart(buffer, mimeType) {
  return {
    inlineData: {
      data: buffer.toString("base64"),
      mimeType,
    },
  };
}

// ── Helper: parse Gemini's JSON safely ───────────────────────────────────────
function parseGeminiJSON(text) {
  // Strip possible markdown fences
  const cleaned = text
    .replace(/```json\s*/gi, "")
    .replace(/```\s*/g, "")
    .trim();
  return JSON.parse(cleaned);
}

// ── Routes ────────────────────────────────────────────────────────────────────

// Health check
app.get("/", (req, res) => {
  res.json({ status: "ok", service: "SaveHer AI Lite API", version: "1.0.0" });
});

app.get("/health", (req, res) => {
  res.json({ status: "healthy", timestamp: new Date().toISOString() });
});

// ── POST /analyze ─────────────────────────────────────────────────────────────
// Accepts multipart/form-data with optional "image" file + optional "text" field
app.post("/analyze", upload.single("image"), async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res
        .status(500)
        .json({ error: "API key not configured on server." });
    }

    const userText = req.body.text || "";
    const hasImage = !!req.file;

    if (!hasImage && !userText.trim()) {
      return res
        .status(400)
        .json({ error: "Please provide an image or text to analyze." });
    }

    const model = genAI.getGenerativeModel({
      model: "gemini-2.0-flash",
      generationConfig: {
        // Note: responseMimeType removed — incompatible with multimodal (image) requests
        temperature: 0.2,
        maxOutputTokens: 2048,
      },
    });

    // Build prompt parts
    const parts = [{ text: SYSTEM_PROMPT }];

    if (hasImage) {
      parts.push(bufferToGenerativePart(req.file.buffer, req.file.mimetype));
    }

    if (userText.trim()) {
      parts.push({ text: `\n\nUser-provided text/description:\n${userText}` });
    }

    const result = await model.generateContent(parts);
    const rawText = result.response.text();

    let analysis;
    try {
      analysis = parseGeminiJSON(rawText);
    } catch {
      // Fallback if JSON parse fails
      return res.status(502).json({
        error: "AI returned an unexpected format. Please try again.",
        raw: rawText.slice(0, 300),
      });
    }

    // Attach metadata
    analysis.analyzed_at = new Date().toISOString();
    analysis.has_image = hasImage;

    return res.json({ success: true, analysis });
  } catch (err) {
    const msg = err.message || String(err);
    console.error("[/analyze] Error:", msg);

    if (msg.includes("API_KEY_INVALID") || msg.includes("API key")) {
      return res.status(401).json({ error: "Invalid Gemini API key. Please check your .env file." });
    }
    if (msg.includes("RESOURCE_EXHAUSTED") || msg.includes("quota")) {
      return res.status(429).json({ error: "Gemini API quota exceeded. Please wait and try again." });
    }
    if (msg.includes("SAFETY") || msg.includes("safety")) {
      return res.status(422).json({
        error: "Content was blocked by safety filters.",
        analysis: {
          harassment_type: "Blocked by Safety Filter",
          severity: "High",
          summary: "The uploaded content was flagged by AI safety systems. This may indicate highly sensitive or explicit material.",
          suggested_action: "File Police Complaint",
          applicable_laws: [],
          complaint_points: ["Content was automatically blocked by safety filters."],
          platform_report_steps: "Report this content directly to the National Cyber Crime Portal at cybercrime.gov.in.",
          urgency_note: "Review manually to determine if immediate police action is required.",
          should_report: true,
          analyzed_at: new Date().toISOString(),
          has_image: !!req.file,
        },
      });
    }

    return res.status(500).json({ error: `Server error: ${msg.slice(0, 120)}` });
  }
});

// ── Global error handler ──────────────────────────────────────────────────────
app.use((err, req, res, _next) => {
  console.error("[Global Error]", err.message);
  res.status(err.status || 500).json({ error: err.message || "Server error" });
});

// ── Start ─────────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`✅  SaveHer AI Lite API running on port ${PORT}`);
});

module.exports = app;
