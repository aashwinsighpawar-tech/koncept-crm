# n8n Automation: Website Consultation → Koncept Philosophy CRM

This workflow automatically captures every consultation booked from the **Request a consultation** form on `index.html`, normalizes the lead details, and creates a new Lead inside Koncept Philosophy CRM (`POST /api/leads/webhook`).

## Architecture

```text
Website (#consult-form)
   ├──► Primary: POST http://localhost:5678/webhook/koncept-consultation  (n8n)
   │        └──► Normalize Lead (phone, Hot/Warm, IST follow-up date)
   │               └──► POST http://localhost:3000/api/leads/webhook (x-n8n-webhook-secret)
   │                      └──► SQLite CRM `leads` table + Staff/Admin Notifications
   └──► Fallback (if n8n is offline): POST /api/leads/public (direct CRM capture)
```

## Setup Steps

1. **Start the CRM server** (port `3000`):
   ```powershell
   .\start-crm.ps1
   ```
2. **Copy your CRM Webhook Secret**:
   - Open `http://localhost:3000/crm`, sign in as Admin, and go to **Admin Settings → n8n Consultation Automation** to copy your **Webhook Secret** (or set `N8N_WEBHOOK_SECRET` in `.env`).
3. **Start n8n** (port `5678`) with the secret environment variable:
   ```powershell
   $env:CRM_BASE_URL = "http://localhost:3000"
   $env:CRM_WEBHOOK_SECRET = "<paste-your-secret-here>"
   npx n8n start
   ```
4. **Import & Activate the Workflow**:
   - Open `http://localhost:5678` in your browser.
   - Click **Workflows → Import from File** and select `n8n/consultation-to-crm-workflow.json`.
   - Toggle the workflow **Active** (ON).
5. **Test It**:
   - Click **Test n8n Webhook** in CRM **Admin Settings**, or submit the consultation form on the website (`http://localhost:3000/` or `http://localhost:8080/`).
   - The new lead appears immediately in **CRM → Leads** with `Lead Source: Website` and an automatic notification for the advisor.
