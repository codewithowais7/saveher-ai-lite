/**
 * SaveHer AI Lite — app.js
 * Vanilla JS frontend: Image upload, camera capture, Gemini API call, report render, PDF download
 */

"use strict";

// ── CONFIG ────────────────────────────────────────────────────────────────────
// Change this to your deployed Cloud Run URL after backend deployment
const API_BASE = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1" || window.location.protocol === "file:"
  ? "http://localhost:8080"
  : "https://YOUR_CLOUD_RUN_URL"; // ← Replace after deployment

const ENDPOINTS = {
  analyze: `${API_BASE}/analyze`,
};

// ── STATE ─────────────────────────────────────────────────────────────────────
let selectedFile = null;    // File object from upload or camera capture
let cameraStream = null;    // MediaStream for camera
let lastAnalysis = null;    // Last API response for PDF generation

// ── DOM REFS ──────────────────────────────────────────────────────────────────
const uploadZone       = document.getElementById("upload-zone");
const imageInput       = document.getElementById("image-input");
const previewContainer = document.getElementById("preview-container");
const imagePreview     = document.getElementById("image-preview");
const removeImageBtn   = document.getElementById("remove-image-btn");

const cameraBtn        = document.getElementById("camera-btn");
const cameraFeed       = document.getElementById("camera-feed");
const cameraControls   = document.getElementById("camera-controls");
const captureBtn       = document.getElementById("capture-btn");
const stopCameraBtn    = document.getElementById("stop-camera-btn");
const captureCanvas    = document.getElementById("capture-canvas");

const textInput        = document.getElementById("text-input");
const analyzeBtn       = document.getElementById("analyze-btn");
const analyzeBtnText   = document.getElementById("analyze-btn-text");
const analyzeSpinner   = document.getElementById("analyze-spinner");
const errorBanner      = document.getElementById("error-banner");

const reportSection    = document.getElementById("report");
const riskBadge        = document.getElementById("risk-badge");
const resThreaten      = document.getElementById("res-threat");
const resEvidence      = document.getElementById("res-evidence");
const resShouldReport  = document.getElementById("res-should-report");
const resTime          = document.getElementById("res-time");
const resSummary       = document.getElementById("res-summary");
const resAction        = document.getElementById("res-action");
const resUrgency       = document.getElementById("res-urgency");
const resLaws          = document.getElementById("res-laws");
const resComplaints    = document.getElementById("res-complaints");
const resPlatformSteps = document.getElementById("res-platform-steps");

const downloadBtn      = document.getElementById("download-report-btn");
const analyzeAgainBtn  = document.getElementById("analyze-again-btn");

// ── UPLOAD ZONE ───────────────────────────────────────────────────────────────

uploadZone.addEventListener("click", () => imageInput.click());
uploadZone.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); imageInput.click(); }
});

// Drag-and-drop
uploadZone.addEventListener("dragover", (e) => {
  e.preventDefault(); uploadZone.classList.add("drag-over");
});
uploadZone.addEventListener("dragleave", () => uploadZone.classList.remove("drag-over"));
uploadZone.addEventListener("drop", (e) => {
  e.preventDefault(); uploadZone.classList.remove("drag-over");
  const file = e.dataTransfer.files[0];
  if (file) setFile(file);
});

imageInput.addEventListener("change", () => {
  if (imageInput.files[0]) setFile(imageInput.files[0]);
});

removeImageBtn.addEventListener("click", clearFile);

function setFile(file) {
  if (!file.type.startsWith("image/")) {
    showError("Please upload an image file (JPG, PNG, WEBP, GIF).");
    return;
  }
  if (file.size > 8 * 1024 * 1024) {
    showError("Image size must be under 8MB.");
    return;
  }
  selectedFile = file;
  const url = URL.createObjectURL(file);
  imagePreview.src = url;
  previewContainer.classList.remove("hidden");
  uploadZone.classList.add("hidden");
  clearError();
}

function clearFile() {
  selectedFile = null;
  imagePreview.src = "";
  previewContainer.classList.add("hidden");
  uploadZone.classList.remove("hidden");
  imageInput.value = "";
}

// ── CAMERA ────────────────────────────────────────────────────────────────────

cameraBtn.addEventListener("click", startCamera);
stopCameraBtn.addEventListener("click", stopCamera);
captureBtn.addEventListener("click", capturePhoto);

async function startCamera() {
  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment", width: { ideal: 1280 } },
    });
    cameraFeed.srcObject = cameraStream;
    cameraFeed.classList.remove("hidden");
    cameraControls.classList.remove("hidden");
    cameraBtn.classList.add("hidden");
    uploadZone.classList.add("hidden");
    previewContainer.classList.add("hidden");
    clearError();
  } catch (err) {
    showError("Camera access denied. Please allow camera permission or upload an image instead.");
  }
}

function stopCamera() {
  if (cameraStream) { cameraStream.getTracks().forEach((t) => t.stop()); cameraStream = null; }
  cameraFeed.classList.add("hidden");
  cameraControls.classList.add("hidden");
  cameraBtn.classList.remove("hidden");
  if (!selectedFile) uploadZone.classList.remove("hidden");
}

function capturePhoto() {
  captureCanvas.width  = cameraFeed.videoWidth;
  captureCanvas.height = cameraFeed.videoHeight;
  captureCanvas.getContext("2d").drawImage(cameraFeed, 0, 0);
  captureCanvas.toBlob((blob) => {
    const file = new File([blob], `capture-${Date.now()}.jpg`, { type: "image/jpeg" });
    stopCamera();
    setFile(file);
  }, "image/jpeg", 0.92);
}

// ── ANALYZE ───────────────────────────────────────────────────────────────────

analyzeBtn.addEventListener("click", runAnalysis);

async function runAnalysis() {
  const text = textInput.value.trim();
  if (!selectedFile && !text) {
    showError("Please upload an image or describe the incident before analyzing.");
    return;
  }

  setLoading(true);
  clearError();
  reportSection.classList.add("hidden");

  try {
    const formData = new FormData();
    if (selectedFile) formData.append("image", selectedFile);
    if (text)         formData.append("text", text);

    const response = await fetch(ENDPOINTS.analyze, {
      method: "POST",
      body: formData,
    });

    const data = await response.json();

    if (!response.ok) {
      // Backend might return analysis even for 422 (safety block)
      if (data.analysis) {
        lastAnalysis = data.analysis;
        renderReport(data.analysis);
      } else {
        throw new Error(data.error || `Server error (${response.status})`);
      }
      return;
    }

    if (!data.success || !data.analysis) {
      throw new Error("Unexpected response from server. Please try again.");
    }

    lastAnalysis = data.analysis;
    renderReport(data.analysis);

  } catch (err) {
    console.error("[runAnalysis]", err);
    if (err.message === "Failed to fetch") {
      showError("⚠️ Cannot connect to the backend server. Make sure the backend is running on port 8080.");
    } else {
      showError(`Analysis failed: ${err.message}`);
    }
  } finally {
    setLoading(false);
  }
}

// ── RENDER REPORT ─────────────────────────────────────────────────────────────

function renderReport(a) {
  // Risk badge
  const level = (a.severity || a.risk_level || "low").toLowerCase();
  riskBadge.textContent = `${riskEmoji(level)} ${a.severity || a.risk_level || "Low"} Risk`;
  riskBadge.className = `risk-badge ${level}`;

  // Fields
  resThreaten.textContent     = a.harassment_type || a.threat_type || "None detected";
  resEvidence.textContent     = a.evidence_strength || "AI Assessed";
  resShouldReport.textContent = a.should_report ? "✅ Yes — Report Now" : "ℹ️ Review Manually";
  resShouldReport.style.color = a.should_report ? "var(--clr-danger)" : "var(--clr-warning)";
  resTime.textContent         = a.analyzed_at ? formatDate(a.analyzed_at) : "Just now";
  resSummary.textContent      = a.summary              || "No summary available.";
  resAction.textContent       = a.suggested_action || a.recommended_action || "No specific action recommended.";
  resUrgency.textContent      = a.urgency_note         || "Review the incident to determine urgency.";
  resPlatformSteps.textContent = a.platform_report_steps || "Check the platform's help center for reporting options.";

  // Render laws
  resLaws.innerHTML = "";
  if (a.applicable_laws && a.applicable_laws.length > 0) {
    a.applicable_laws.forEach(law => {
      const li = document.createElement("li");
      li.style.marginBottom = "0.5rem";
      li.innerHTML = `<strong>${law.act} ${law.section}</strong>: ${law.description}`;
      resLaws.appendChild(li);
    });
  } else {
    resLaws.innerHTML = "<li>No specific laws identified.</li>";
  }

  // Render complaint points
  resComplaints.innerHTML = "";
  if (a.complaint_points && a.complaint_points.length > 0) {
    a.complaint_points.forEach(point => {
      const li = document.createElement("li");
      li.style.marginBottom = "0.25rem";
      li.textContent = point;
      resComplaints.appendChild(li);
    });
  } else {
    resComplaints.innerHTML = "<li>No specific points extracted.</li>";
  }

  // Show report section
  reportSection.classList.remove("hidden");

  // Smooth scroll to report
  setTimeout(() => reportSection.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
}

function riskEmoji(level) {
  const map = { low: "🟢", medium: "🟡", high: "🔴", critical: "🚨" };
  return map[level] || "⚠️";
}

function formatDate(iso) {
  try {
    return new Date(iso).toLocaleString("en-IN", {
      day: "2-digit", month: "short", year: "numeric",
      hour: "2-digit", minute: "2-digit",
    });
  } catch { return iso; }
}

// ── ANALYZE AGAIN ─────────────────────────────────────────────────────────────

analyzeAgainBtn.addEventListener("click", () => {
  reportSection.classList.add("hidden");
  clearFile();
  textInput.value = "";
  lastAnalysis = null;
  document.getElementById("analyzer").scrollIntoView({ behavior: "smooth" });
});

// ── PDF REPORT ────────────────────────────────────────────────────────────────

downloadBtn.addEventListener("click", generatePDF);

function generatePDF() {
  if (!lastAnalysis) { showError("No analysis to download."); return; }

  const a = lastAnalysis;
  const date = a.analyzed_at ? formatDate(a.analyzed_at) : new Date().toLocaleString("en-IN");
  
  // Helpers to format laws and points for PDF
  const lawsHTML = (a.applicable_laws && a.applicable_laws.length > 0) 
    ? a.applicable_laws.map(l => `<li><strong>${l.act} ${l.section}</strong>: ${l.description}</li>`).join("")
    : "<li>No specific laws identified.</li>";
    
  const pointsHTML = (a.complaint_points && a.complaint_points.length > 0)
    ? a.complaint_points.map(p => `<li>${p}</li>`).join("")
    : "<li>No specific points extracted.</li>";

  // Build a printable HTML page in a new window
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8"/>
  <title>SaveHer AI Lite — Threat Analysis Report</title>
  <style>
    body { font-family: Arial, sans-serif; margin: 0; padding: 0; background: #fff; color: #111; }
    .page { max-width: 700px; margin: 40px auto; padding: 40px; border: 2px solid #7c3aed; border-radius: 12px; }
    .header { text-align: center; border-bottom: 2px solid #7c3aed; padding-bottom: 20px; margin-bottom: 24px; }
    .header h1 { color: #7c3aed; margin: 0 0 4px; font-size: 22px; }
    .header p { color: #666; margin: 0; font-size: 13px; }
    .badge { display: inline-block; padding: 6px 20px; border-radius: 999px; font-weight: 800; font-size: 18px; margin: 16px 0; }
    .badge.low      { background: #d1fae5; color: #065f46; }
    .badge.medium   { background: #fef3c7; color: #92400e; }
    .badge.high     { background: #fee2e2; color: #991b1b; }
    .badge.critical { background: #fca5a5; color: #7f1d1d; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
    td { padding: 10px 12px; border: 1px solid #e5e7eb; font-size: 14px; vertical-align: top; }
    td:first-child { font-weight: 700; background: #f9f5ff; color: #5b21b6; width: 35%; }
    .section-title { font-size: 15px; font-weight: 700; color: #7c3aed; margin: 20px 0 8px; border-left: 3px solid #7c3aed; padding-left: 10px; }
    .box { background: #f9f5ff; border: 1px solid #ddd6fe; border-radius: 8px; padding: 14px; font-size: 14px; line-height: 1.6; margin-bottom: 12px; }
    .action-box { background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 8px; padding: 14px; font-size: 14px; line-height: 1.6; }
    .footer { margin-top: 32px; text-align: center; font-size: 12px; color: #9ca3af; border-top: 1px solid #e5e7eb; padding-top: 16px; }
    .helpline { background: #fff1f2; border: 1px solid #fecdd3; border-radius: 8px; padding: 12px 16px; font-size: 13px; margin-top: 20px; }
    .helpline strong { color: #be123c; }
  </style>
</head>
<body>
<div class="page">
  <div class="header">
    <h1>🛡️ SaveHer AI Lite</h1>
    <p>AI-Powered Women Safety Threat Analysis Report</p>
    <p>Generated: ${date}</p>
    <div class="badge ${(a.severity || a.risk_level || 'low').toLowerCase()}">${riskEmoji((a.severity || a.risk_level || 'low').toLowerCase())} ${a.severity || a.risk_level || 'Low'} Risk Level</div>
  </div>

  <div class="section-title">Threat Details</div>
  <table>
    <tr><td>Threat Type</td><td>${a.harassment_type || a.threat_type || 'None detected'}</td></tr>
    <tr><td>Risk Level</td><td>${a.severity || a.risk_level || '—'}</td></tr>
    <tr><td>Evidence Strength</td><td>${a.evidence_strength || 'AI Assessed'}</td></tr>
    <tr><td>Should Report</td><td>${a.should_report ? 'YES — Report Immediately' : 'Review Manually'}</td></tr>
    <tr><td>Analyzed At</td><td>${date}</td></tr>
  </table>

  <div class="section-title">AI Summary & Urgency</div>
  <div class="box">
    <strong>Summary:</strong> ${a.summary || 'No summary available.'}<br/><br/>
    <strong>Urgency:</strong> ${a.urgency_note || '—'}
  </div>

  <div class="section-title">Legal & Reporting Information</div>
  <div class="box">
    <strong>Applicable Laws (India):</strong>
    <ul>${lawsHTML}</ul>
    <strong>Key Complaint Points:</strong>
    <ul>${pointsHTML}</ul>
    <strong>Platform Reporting Steps:</strong><br/>
    ${a.platform_report_steps || '—'}
  </div>

  <div class="section-title">Recommended Action</div>
  <div class="action-box">✅ ${a.suggested_action || a.recommended_action || 'No specific action recommended.'}</div>

  <div class="helpline">
    <strong>🚨 Emergency Helplines</strong><br/>
    • National Cyber Crime Helpline: <strong>1930</strong><br/>
    • Women Helpline: <strong>181</strong><br/>
    • Police Emergency: <strong>100</strong><br/>
    • Report Online: <strong>cybercrime.gov.in</strong>
  </div>

  <div class="footer">
    This report was generated by SaveHer AI Lite using Google Gemini AI.<br/>
    It is intended to assist victims in documenting and reporting incidents.<br/>
    This is not a substitute for legal advice. Please consult a legal professional.
  </div>
</div>
</body>
</html>`;

  const win = window.open("", "_blank");
  if (!win) { showError("Popup blocked. Please allow popups to download the report."); return; }
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  // Trigger print dialog (user can Save as PDF from there)
  win.addEventListener("load", () => { win.print(); });
}

// ── UI HELPERS ────────────────────────────────────────────────────────────────

function setLoading(loading) {
  analyzeBtn.disabled = loading;
  analyzeBtn.setAttribute("aria-busy", String(loading));
  analyzeBtnText.textContent = loading ? "Analyzing…" : "🔍 Analyze Threat";
  analyzeSpinner.classList.toggle("hidden", !loading);
}

function showError(msg) {
  errorBanner.textContent = msg;
  errorBanner.classList.remove("hidden");
  errorBanner.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function clearError() {
  errorBanner.textContent = "";
  errorBanner.classList.add("hidden");
}

// ── SMOOTH SCROLL for navbar links ────────────────────────────────────────────
document.querySelectorAll('a[href^="#"]').forEach((link) => {
  link.addEventListener("click", (e) => {
    const target = document.querySelector(link.getAttribute("href"));
    if (target) { e.preventDefault(); target.scrollIntoView({ behavior: "smooth" }); }
  });
});

console.log("✅ SaveHer AI Lite loaded. Endpoint:", ENDPOINTS.analyze);
