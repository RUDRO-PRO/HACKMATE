# HackMate

**Transparent, offline-first hackathon judging and private post-event scorecards.**

HackMate eliminates "black-box judging" where 50 teams build through the night, top 3 winners are announced, and the remaining 47 teams never learn their score, rank, or where they lost points.

---

## Core Modules

### 1. Judge Mobile App (`apps/mobile` — Expo / React Native)
* **Table QR Code Scanner:** Scan a team's table QR to open their rubric scorecard in under a second.
* **Paperless Tactile Scoring:** Haptic category sliders (e.g., Innovation, Tech Stack, Deployment, Pitching) with live total calculation.
* **Voice-to-Feedback AI Pipeline:** Record 10–30 second voice notes at the table; AI transcribes and structures feedback into *What Worked Well*, *Where Marks Were Cut*, and *Next Steps*.
* **1-Tap Quick Feedback Chips:** Instant positive and negative tags for zero-typing evaluation.
* **Offline-First SQLite Sync:** Caches teams and rubrics locally and queues scores + audio offline when venue Wi-Fi drops, auto-syncing on reconnect.

### 2. Organizer Web Console (`apps/web` — Next.js)
* **5-Minute Setup:** Custom 100-point rubric builder and bulk CSV team importer.
* **Credential & QR Automation:** Auto-generates unique private Team IDs + PINs and exports printable A4 table QR code sheets (PDF).
* **Verified Judge Monitor:** Dedicated judge accounts with live per-judge evaluation progress tracking.
* **Fair Ranking & Controlled Release:** Real-time 1–50 leaderboard with optional **Judge-Wise Z-Score Normalization**, manual publish lock, and 24-hour delayed email dispatch.

### 3. Team Private Scorecard & AI Analytics (`apps/mobile` & `apps/web`)
* **100% Private Access:** Teams log in with private credentials to view only their own scores, rank, and percentile—while individual judge identities remain anonymized.
* **Winner vs. Team Radar Chart:** Visualizes category-by-category score gaps against the anonymized average of the Top 3 winning teams.
* **GitHub Repository Auto-Audit:** Evaluates commit consistency, README quality, and live deployment status.
* **Shareable Export:** One-click high-resolution scorecard and percentile certificate download (PNG/PDF).

---

## Monorepo Structure

```text
HACKMATE/
├── apps/
│   ├── api/          # Node.js, Express, TypeScript, MongoDB, JWT Auth & AI Pipelines
│   ├── mobile/       # React Native (Expo SDK 54), NativeWind, Expo SQLite, Expo Camera/AV
│   └── web/          # Next.js (App Router), Tailwind CSS, jsPDF, QRCode
└── packages/
    └── shared/       # Shared TypeScript interfaces, Zod schemas & feedback constants
