<div align="center">

# HACKMATE

**Zero-install, offline-first hackathon judging, fair normalized leaderboards, and private team scorecards.**

[![Live Portal](https://img.shields.io/badge/Live_Portal-hackmate--tech.vercel.app-000000?style=for-the-badge&logo=vercel&logoColor=white)](https://hackmate-tech.vercel.app)
[![Backend API](https://img.shields.io/badge/API-Render_Express_5-18181B?style=for-the-badge&logo=render&logoColor=white)](https://hackmate-ti3h.onrender.com/health)
[![Next.js](https://img.shields.io/badge/Next.js-16-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-18181B?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![MongoDB](https://img.shields.io/badge/MongoDB-GridFS-18181B?style=for-the-badge&logo=mongodb&logoColor=white)](https://www.mongodb.com/)
[![License: MIT](https://img.shields.io/badge/License-MIT-28282A?style=for-the-badge)](./LICENSE)

[Live Demo](https://hackmate-tech.vercel.app) · [Organizer Console](https://hackmate-tech.vercel.app/login) · [Judge & Mentor Portal](https://hackmate-tech.vercel.app/judge/login) · [Team Scorecard](https://hackmate-tech.vercel.app/team/login)

</div>

---

## Why HackMate Exists

Most college hackathons run on spreadsheets, clipboards, and black-box judging:

1. **Zero Feedback for 90% of Builders:** 60 teams build through the night, 3 winners are announced on stage, and the remaining 57 teams leave never knowing their score, rank, or where they lost marks.
2. **Event-Day Friction:** Judges walk in 10 minutes before Round 1 on mixed iOS and Android devices—asking them to sideload an `.apk` or manually type 24-character Event IDs breaks the floor workflow.
3. **Unfair Cross-Panel Scoring:** One judge never evaluates all 60 teams. Different panels score subsets of ~20 teams, and a strict judge scoring out of 75 can unfairly penalize a strong team compared to a lenient judge scoring out of 95.
4. **Dead Auditorium Wi-Fi:** When 250+ participants connect to campus Wi-Fi simultaneously, standard web forms drop scores mid-submission.

**HackMate solves all four** with Smart URL Table QR codes, an installable Offline-First PWA backed by IndexedDB, multi-round Judge-Wise Z-Score Normalization, anonymized AI team scorecards, and organizer-uploaded custom certificates.

---

## Core Features by Role

### 1. Organizer Console (`/organizer/*`)
* **Multi-Round Weighted Judging Builder:** Configure 1 to 5 judging rounds with custom round names, weights, and per-round criteria, and switch the active round live during the event.
* **Flexible CSV Roster Importer:** Upload or paste any real-world registration sheet with auto-alias detection, interactive column remapping, alphanumeric room/table locations (`Room-204 / T-12`, `Lab-B / 05`, `Hall A - 03`), and case-insensitive per-event uniqueness.
* **Registration Desk Automation:** Auto-generates unique Team IDs and AES-encrypted 6-character PINs (`Download Credentials CSV`) plus printable **A4 Smart URL Table QR PDFs**.
* **Separate Judges & Mentors Hub:** Invite judges and mentors independently with 6-character PINs, 1-click **Direct Login Links**, a printable **Judge Desk Check-In QR**, live per-person evaluation/mentoring counts, and instant access revocation.
* **Fair Partial-Coverage Leaderboard & Floor Monitor:** Supports `Overall` and per-round views, toggles between **Raw Score** and **Judge-Wise Z-Score Normalized** rankings, flags missed tables via the **Needs Judges** filter, and expands any team row to inspect judge evaluations and mentor check-in notes.
* **Custom Certificate Template Studio:** Upload your official PNG/JPEG certificate template to MongoDB GridFS, position dynamic fields (`Participant Name`, `Team Name`, `Event Name`, `Rank`, `Project Title`, `Date`) visually against real imported teams, and unlock per-member downloads automatically on publish—with zero hardcoded dummy templates.
* **Controlled Release & 24h Auto-Email:** Two-stage event lifecycle (`Draft` → `Live` → `Published`) with optional automated 24-hour delayed scorecard email dispatch.

### 2. Zero-Install Judge & Mentor Portal (`/judge/login`, `/judge`)
* **Normal-Camera Smart QR Check-In:** Printed table QRs encode deep-link URLs (`/judge?e=<eventId>&t=<teamCode>`). Judges scan with their native iPhone or Android camera, sign in once via 2-step email discovery + 6-character PIN (no Event ID required), and land straight on that exact team's card.
* **Partial-Criteria Panel Scoring:** When multiple judges split criteria at the same table (e.g., one scores *Pitching*, another scores *Tech Stack*), judges can toggle **Skip / Not Evaluating** so skipped criteria save as `null` rather than skewing totals with `0`.
* **1-Tap Feedback Chips & 30s Voice Notes:** Combine instant positive/negative tags, optional comments, and browser `MediaRecorder` voice notes (`audio/webm`, `audio/ogg`, `audio/mp4`) stored in GridFS and transcribed for AI feedback.
* **Offline-First IndexedDB Sync Engine:** Caches the active v2 event bundle locally (`hackmate_offline_v2`), queues scores, mentor notes, and audio blobs while offline, and auto-flushes to the server on reconnect.
* **Dedicated Mentor Track:** Mentors log separate checkpoint check-ins (`On Track`, `Needs Help`, `Blocked`) with actionable suggestions that never alter judge leaderboard scores.
* **Persistent Personal Checklists:** Serial **My Scored Teams** and **My Mentored Teams** tabs stay synced across reloads with inline editing while a round is live.

### 3. Team Private Scorecard Portal (`/team/login`, `/team/scorecard`)
* **100% Private Access:** Teams log in with their assigned Team ID and 6-character PIN to view only their own scores, rank, and percentile once results are published.
* **Winner vs. Team Benchmark Radar:** Compares category-by-category performance against the anonymized average of the Top 3 winning teams.
* **Anonymized AI Feedback & GitHub Auto-Audit:** Structures judge comments and voice notes into *What Worked Well*, *Where Marks Were Cut*, and *Next Steps* (with automatic judge-name redaction), paired with an SSRF-hardened GitHub repository and live-deployment audit.
* **Scorecard Summary & Official Certificates:** Download a clean Scorecard Summary PDF plus individual per-member **Official Event Certificates (PNG / PDF)** rendered at native resolution onto the organizer's uploaded template.

### 4. Native Companion App (`mobile`)
* Optional Expo React Native (SDK 54) companion app sharing the exact `v2` API contract, featuring native `expo-camera` QR scanning, `expo-av` audio recording, `expo-secure-store` auth, and multi-round `expo-sqlite` (`outbox_queue_v2`) offline synchronization.

---

## System Architecture

```text
┌──────────────────────┐    ┌──────────────────────────┐    ┌──────────────────────┐
│  Organizer Laptop    │    │  Judge & Mentor Phones   │    │  Team Devices        │
│  Setup · CSV · QRs   │    │  Normal Camera -> PWA    │    │  Private Scorecard   │
│  Coverage · Certs    │    │  IndexedDB Offline Sync  │    │  Radar · AI · Certs  │
└──────────┬───────────┘    └────────────┬─────────────┘    └──────────┬───────────┘
           │                             │                             │
           └─────────────────────────────┼─────────────────────────────┘
                                         ▼
                   ┌───────────────────────────────────────────┐
                   │   frontend — Next.js 16 (App Router PWA)  │
                   │   Hosted on Vercel · Tailwind · jsPDF     │
                   └─────────────────────┬─────────────────────┘
                                         │ HTTPS REST + JWT
                                         ▼
                   ┌───────────────────────────────────────────┐
                   │   backend — Express 5 + TypeScript API   │
                   │   Hosted on Render · Zod · Fair Math      │
                   └──┬───────────┬─────────────┬───────────┬──┘
                      │           │             │           │
                      ▼           ▼             ▼           ▼
             ┌────────────┐ ┌──────────┐ ┌───────────┐ ┌──────────┐
             │  MongoDB   │ │  GridFS  │ │ Gemini /  │ │  GitHub  │
             │  Models &  │ │ Audio &  │ │ Groq AI   │ │  Audit & │
             │  Indexes   │ │ Cert PNG │ │ Feedback  │ │  SMTP    │
             └────────────┘ └──────────┘ └───────────┘ └──────────┘
```

---

## End-to-End Event Workflow

1. **Configure (`Draft`):** Organizer creates an event, sets up 1–5 weighted rounds, imports the team CSV with room/table mapping, and optionally uploads the official certificate template.
2. **Prepare Floor Assets:** Organizer downloads the **Team Credentials CSV** for the registration desk, prints the **A4 Smart URL Table QR PDF**, and invites Judges & Mentors.
3. **Go Live (`Live`):** Organizer clicks **Publish Event (Go Live)**, unlocking email-first discovery for all invited staff.
4. **Judge & Mentor on the Floor:** Judges and mentors scan table QRs with their regular phone cameras, score criteria or log mentor check-ins (online or offline), and track progress in their personal checklists.
5. **Monitor Coverage & Generate Reports:** Organizer monitors the **Live Leaderboard** and **Needs Judges** alerts, switches active rounds as the event progresses, and runs **Generate AI Reports** (combining judge feedback, voice transcripts, and GitHub audits).
6. **Publish (`Published`):** Organizer clicks **Publish Results** (and optionally enables **Auto-email 24h**). Teams log in to view private scorecards, benchmarks, AI feedback, and download per-member certificates.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Web Frontend (`frontend`)** | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 3, Lucide Icons, jsPDF, QRCode, jsQR, PapaParse, IndexedDB, Web App Manifest (PWA) |
| **Backend API (`backend`)** | Node.js (≥ 22), Express 5, TypeScript, Mongoose 8, MongoDB + GridFS, Zod 4, JWT, bcryptjs, Nodemailer, csv-parse, `ipaddr.js` |
| **AI & Integrations** | Gemini API & Groq API (structured feedback & voice transcription), GitHub REST API (SSRF-protected repo audit), SMTP Email Scheduler |
| **Mobile Companion (`mobile`)** | Expo SDK 54, React Native 0.81, Expo Router, NativeWind, Expo SQLite, Expo Camera, Expo AV, Expo Secure Store, TanStack Query |
| **Testing & Hosting** | Node Test Runner + `mongodb-memory-server` (28 integration/unit tests and three browser suites), Vercel (`frontend`), Render (`backend`), MongoDB Atlas |

---

## Monorepo Structure

```text
HACKMATE/
├── backend/
│   ├── src/
│   │   ├── config/          # MongoDB connection
│   │   ├── middleware/      # JWT auth, role guards, Zod validation
│   │   ├── models/          # Hackathon, Team, Judge, Evaluation, MentorNote, TeamReport
│   │   ├── routes/          # auth, organizer, organizerRounds, judge, team
│   │   └── services/        # scoring, normalization, coverage, aiFeedback, githubAudit,
│   │                        # certificate, email, teamImport, teamCredentials, migrations
│   └── test/                # Unit & MongoDB integration tests
├── frontend/
│   ├── public/icons/        # PWA icon assets
│   └── src/
│       ├── app/
│       │   ├── organizer/   # setup, judges, leaderboard, certificates
│       │   ├── judge/       # login (2-step email discovery) & offline PWA workspace
│       │   ├── team/        # private login & scorecard / certificate downloads
│       │   └── manifest.ts  # Installable PWA manifest
│       ├── components/      # Sidebar, QrScannerModal
│       └── lib/             # api, roster, offlineJudge (IndexedDB), certificate canvas
├── mobile/                  # Optional Expo React Native v2 companion app
└── packages/
    └── shared/                  # Shared constants and TypeScript contracts
```

---

## Local Development Setup

### Prerequisites
* **Node.js `>= 22.x`** and `npm`
* **MongoDB** (local instance or MongoDB Atlas connection string)

### 1. Clone & Install Dependencies

```bash
git clone [https://github.com/RUDRO-PRO/HACKMATE.git](https://github.com/RUDRO-PRO/HACKMATE.git)
cd HACKMATE

npm --prefix backend install
npm --prefix frontend install
# Optional (mobile companion only):
npm --prefix mobile install
```

### 2. Configure Environment Variables

#### Backend (`backend/.env`)
```env
PORT=5000
# Optional number of trusted reverse proxies. Direct connections default to 0, Render to 1.
# TRUST_PROXY_HOPS=1
MONGO_URI=mongodb+srv://<user>:<password>@<cluster>.mongodb.net/hackmate
JWT_SECRET=<generate-a-strong-64-char-secret>
TEAM_CREDENTIALS_KEY=<generate-a-64-char-hex-key-for-AES-PIN-encryption>
TEAM_PORTAL_URL=https://hackmate-tech.vercel.app/team/login
CERTIFICATE_PUBLIC_ORIGIN=https://hackmate-tech.vercel.app

# Optional — AI Feedback & Voice Transcription
GEMINI_API_KEY=
GROQ_API_KEY=

# Optional — Higher GitHub API Rate Limits for Repo Auto-Audit
GITHUB_TOKEN=

# Optional — 24h Automated Scorecard & Staff Invite Emails
SMTP_HOST=
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=
SMTP_PASS=
EMAIL_FROM=
```

> Generate a stable 64-character hex key for `TEAM_CREDENTIALS_KEY`:
> ```bash
> node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
> ```
> Keep `TEAM_CREDENTIALS_KEY` constant in production so previously imported team PINs remain decryptable for organizer credential exports.

#### Web Frontend (`frontend/.env.local`)
```env
NEXT_PUBLIC_API_URL=http://localhost:5000
```

#### Mobile Companion (`mobile/.env`) *(optional)*
```env
EXPO_PUBLIC_API_URL=http://localhost:5000
```

### 3. Run Locally

```bash
# Terminal 1 — Start Express API (http://localhost:5000)
npm --prefix backend run dev

# Terminal 2 — Start Next.js Web App (http://localhost:3000)
npm --prefix frontend run dev
```

### 4. Typecheck, Build & Test

```bash
# Backend typecheck, build, and 28-test suite (uses mongodb-memory-server)
npm --prefix backend run typecheck
npm --prefix backend run build
npm --prefix backend test

# Frontend typecheck and production build
npm --prefix frontend run typecheck
npm --prefix frontend run build

# Run these against the local builds with Playwright Chromium installed.
# To use an installed Microsoft Edge in PowerShell, set $env:BROWSER_CHANNEL='msedge'.
npm --prefix frontend run test:auth
npm --prefix frontend run test:certificates
npm --prefix frontend run test:simulation
```

### Event history and recovery

Open **Events Archive / History** in the organizer console to download an encrypted, versioned JSON snapshot. The snapshot includes credentials, drafts, assignments, evaluations, mentor feedback, audit history, team reports, certificate records, custom fonts and stored artwork and audio. Regenerate temporary ZIPs and background jobs from the restored event. Keep the file private and retain the original organizer account and encryption key. The maximum JSON upload is 128 MB. Use a MongoDB replica set or Atlas with transaction support.

Restore creates a new event with the original lifecycle state and PINs, new team codes and verification links, and no scheduled email. Reprint credentials for that copy. Restoring never replaces an existing event. Archive only published events. The archive preserves read-only standings, CSV and PDF exports, private scorecards and original certificate links. Keep the verification domain and database available.

For deployment, set the public origins above to the actual HTTPS web host and set the web and mobile API URLs to the HTTPS backend origin. Keep the shared package available to each build. Monitor `GET /health` for uptime, database connectivity and ping latency. It returns HTTP 503 when the database cannot be reached.

---

## Core API Overview

| Domain | Endpoints | Purpose |
| :--- | :--- | :--- |
| **Health** | `GET /health` | Lightweight keep-alive & uptime probe |
| **Auth** | `POST /api/auth/organizer/register`, `/login`, `/team/login` | Organizer & private team authentication |
| **Recovery** | `GET .../backup`, `POST /api/organizer/restore`, `GET /api/organizer/history`, `POST .../archive` | Organizer-only snapshot, restore into a new event, and read-only history |
| **Organizer Setup** | `POST/GET /api/organizer/hackathons`, `PATCH .../rounds`, `PATCH .../active-round`, `PATCH .../go-live` | Event setup, multi-round config, and lifecycle transitions |
| **Team Roster** | `POST/GET/DELETE .../teams`, `POST .../teams/bulk` | Flexible CSV import, encrypted PIN export, single/bulk cleanup |
| **Staff** | `POST/GET .../staff`, `DELETE .../staff/:staffId` | Judge & Mentor invites, activity stats, revocation |
| **Certificates** | `POST/GET/DELETE .../certificate-template`, `PATCH .../certificate-template/layout` | GridFS PNG/JPEG template upload & field layout |
| **Leaderboard** | `GET .../leaderboard`, `GET .../coverage`, `GET .../evaluations`, `POST .../generate-reports`, `PATCH .../publish-results`, `PATCH .../email-schedule` | Fair multi-round rankings, coverage alerts, AI reports, release controls |
| **Judge & Mentor** | `POST /api/judge/discover`, `POST /api/judge/login`, `GET /api/judge/hackathon-bundle?version=2`, `POST /api/judge/evaluations/sync`, `GET /api/judge/my-evaluations`, `POST/GET /api/judge/audio`, `POST/GET /api/judge/mentor-notes` | Email-first login, v2 offline bundle, partial-criteria scoring, audio uploads, mentor check-ins |
| **Team Portal** | `GET /api/team/scorecard`, `GET /api/team/certificate-template/image` | Published private scorecard, radar gaps, AI feedback, official certificate asset |

---

## Production Deployment

* **Web (`frontend`):** Deployed on **Vercel** with Root Directory set to `frontend` and `NEXT_PUBLIC_API_URL` pointed to the live Render backend.
* **API (`backend`):** Deployed on **Render** with Root Directory set to `backend`, Build Command `npm install && npm run build`, and Start Command `npm start`.
* **Cold-Start Prevention (Free Tier):** Point a free uptime monitor (such as UptimeRobot) at `GET https://hackmate-ti3h.onrender.com/health` every 10 minutes during hackathon hours to eliminate free-tier cold starts.

---

## Author & License

Built by **Rudro Chakraborty** ([@RUDRO-PRO](https://github.com/RUDRO-PRO)) · [Portfolio](https://rudro-me.vercel.app)

Released under the [MIT License](./LICENSE).
