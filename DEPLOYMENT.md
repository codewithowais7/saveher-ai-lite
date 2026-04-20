# SaveHer AI Lite — Deployment Guide 🚀

## Project Structure
```
saveher-ai-lite/
├── backend/
│   ├── server.js          ← Node.js Express + Gemini API
│   ├── package.json
│   ├── Dockerfile         ← For Google Cloud Run
│   ├── .dockerignore
│   └── .env.example       ← Copy to .env for local dev
└── frontend/
    ├── index.html
    ├── style.css
    └── app.js
```

---

## Step 1 — Local Development

### 1a. Setup Backend
```bash
cd backend
npm install
cp .env.example .env
# Edit .env — add your GEMINI_API_KEY
npm run dev        # starts on port 8080
```

Get your Gemini API Key free at: https://aistudio.google.com/app/apikey

### 1b. Run Frontend
Open `frontend/index.html` directly in browser **OR** use Live Server (VS Code extension).

> The frontend auto-detects `localhost` and calls `http://localhost:8080/analyze`.

---

## Step 2 — Deploy Backend to Google Cloud Run

### Prerequisites
- [Google Cloud CLI](https://cloud.google.com/sdk/docs/install) installed
- A GCP project with billing enabled
- Gemini API enabled in that project

### 2a. Login & Set Project
```bash
gcloud auth login
gcloud config set project YOUR_PROJECT_ID
gcloud services enable run.googleapis.com artifactregistry.googleapis.com
```

### 2b. Build & Deploy (one command)
```bash
cd backend

gcloud run deploy saveher-ai-backend \
  --source . \
  --region asia-south1 \
  --platform managed \
  --allow-unauthenticated \
  --set-env-vars GEMINI_API_KEY=YOUR_API_KEY_HERE \
  --set-env-vars ALLOWED_ORIGIN=https://YOUR_BUCKET_URL \
  --memory 512Mi \
  --cpu 1 \
  --min-instances 0 \
  --max-instances 3
```

This will:
1. Build Docker image automatically
2. Push to Artifact Registry
3. Deploy to Cloud Run
4. Give you a public HTTPS URL like: `https://saveher-ai-backend-xxxx-el.a.run.app`

### 2c. Note your URL
```
Service URL: https://saveher-ai-backend-xxxx-el.a.run.app
```

---

## Step 3 — Update Frontend with Backend URL

Edit `frontend/app.js` line 10:
```js
// Change this:
: "https://YOUR_CLOUD_RUN_URL"
// To your actual URL:
: "https://saveher-ai-backend-xxxx-el.a.run.app"
```

---

## Step 4 — Host Frontend on GCS (Google Cloud Storage)

### 4a. Create a bucket
```bash
gcloud storage buckets create gs://saveher-ai-lite-frontend \
  --location=asia-south1 \
  --public-access-prevention=inherited \
  --uniform-bucket-level-access
```

### 4b. Allow public read
```bash
gcloud storage buckets add-iam-policy-binding gs://saveher-ai-lite-frontend \
  --member=allUsers \
  --role=roles/storage.objectViewer
```

### 4c. Upload frontend files
```bash
gcloud storage cp frontend/index.html gs://saveher-ai-lite-frontend/
gcloud storage cp frontend/style.css  gs://saveher-ai-lite-frontend/
gcloud storage cp frontend/app.js     gs://saveher-ai-lite-frontend/
```

### 4d. Enable website serving
```bash
gcloud storage buckets update gs://saveher-ai-lite-frontend \
  --web-main-page-suffix=index.html \
  --web-error-page=index.html
```

Your frontend is now live at:
```
https://storage.googleapis.com/saveher-ai-lite-frontend/index.html
```

### 4e. Update CORS on backend
```bash
gcloud run services update saveher-ai-backend \
  --region asia-south1 \
  --update-env-vars ALLOWED_ORIGIN=https://storage.googleapis.com
```

---

## Verification Checklist
- [ ] Backend `/health` returns `{"status":"healthy"}`
- [ ] Backend `/analyze` accepts POST with image/text
- [ ] Frontend loads at GCS URL
- [ ] Frontend successfully calls backend and displays results
- [ ] PDF report download works

---

## Helpline Numbers (India)
| Service | Number |
|---------|--------|
| National Cyber Crime | **1930** |
| Women Helpline | **181** |
| Police | **100** |
| Emergency | **112** |
| Report Online | [cybercrime.gov.in](https://cybercrime.gov.in) |
