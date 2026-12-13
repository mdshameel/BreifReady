# BriefReady

**Turn scattered client conversations into verified, client-ready requirements.**

BriefReady collects what a client said across WhatsApp threads, PDF briefs, voice notes and transcripts, uses Google Gemini to extract structured requirements, proves each one with the client's own words, and produces a document you can send back for sign-off. A human reviews everything before it leaves the app.

![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Gemini](https://img.shields.io/badge/Google-Gemini%20API-4285F4?logo=google&logoColor=white)
![Firebase](https://img.shields.io/badge/Firebase-Firestore%20%26%20Auth-FFCA28?logo=firebase&logoColor=black)

Hackathon project by team **mdshameel738**: Mohammed Shameel H and Chaitanya G Goravar.

![Analysis screen: a requirement selected and its quote highlighted in the source](docs/screenshots/analysis.png)

## The problem

Clients explain what they want in pieces: a chat message here, a PDF there, a voice note after a call. Teams start building from guesses, and the misunderstandings surface weeks later. A summary does not fix this, because it cannot show *where* each claim came from or *what nobody decided yet*.

BriefReady is **not a text summarizer** and **not a project-management tool**. It is a requirements-collection layer that stays honest about what is known.

## How requirements are classified

Every extracted item gets exactly one label, and the rules are enforced both in the prompt and in code.

| Label | Meaning | Must have |
|---|---|---|
| **Confirmed** | The client explicitly stated it. | A verbatim quote, the source, and its location (page, time or timestamp). |
| **Unclear** | Mentioned, but vague or explicitly undecided. | A quote, the decision needed, and a question for the client. |
| **Missing** | An important decision no source mentions. | No quote. Phrased as a question for the client. |

Principles that are never relaxed:

- Gemini never invents requirements and never turns vague wording ("modern", "simple", "ASAP") into a specification.
- A client saying they **will send** something (a spreadsheet, a logo) is a dependency, not a build requirement, so it is **Unclear**.
- **Confirmed never means the client approved.** Four concepts stay separate: the category label, **Reviewed** (a human checked the extraction), **Completed** (work done, disabled until Reviewed) and **Client confirmed** (not sent / awaiting / confirmed).
- Anything not established reads **To be confirmed**. There are no confidence scores.

## Features

- **Multiple inputs:** paste text or a transcript, upload a PDF, or upload audio (MP3, M4A, WAV, OGG, WebM, AAC, FLAC). Video is not enabled in this build.
- **Gemini ingestion:** PDFs become page-marked text (`[Page N]`); audio becomes timestamped, speaker-labelled segments (`[0:14] Speaker: ...`).
- **One structured analysis call:** a JSON schema forces a consistent shape for every requirement.
- **Server-side quote verification:** every quote is checked against the cited source text. If it is not found, a Confirmed item is downgraded to Unclear and shown as an unverified quote.
- **Traceable review screen:** click a requirement to see its quote highlighted in the source, with a "Quote verified" badge.
- **Safe re-analysis:** re-running analysis never deletes manual, reviewed, completed or edited requirements.
- **Custom sections:** create, rename, delete, reorder and move requirements between sections, with a lead per section. Items whose owner is uncertain stay **Unassigned**.
- **Board and Checklist views:** a Kanban-style board, and a checklist with Reviewed / Completed / Client confirmed columns and an unresolved-questions panel.
- **Editable document:** a requirements specification built deterministically from stored data (not free-written by AI), editable inline, exported to **DOCX** or printed to PDF.
- **Team and Settings:** workspace members and roles, default sections, document defaults, and a live Gemini connection test.
- **Persistence:** Cloud Firestore per signed-in Google account, or a temporary in-memory session.
- **Google Drive import and export (experimental):** requires Google sign-in.

| Board | Checklist | Document |
|---|---|---|
| ![Sections board](docs/screenshots/sections.png) | ![Checklist](docs/screenshots/checklist.png) | ![Document](docs/screenshots/document.png) |

## How it works

```mermaid
flowchart LR
  A["Sources<br/>text, PDF, audio, transcript"] --> B["Ingest<br/>Gemini reads PDF and audio"]
  B --> C["Analyze<br/>one structured Gemini call"]
  C --> D["Verify quotes<br/>server-side substring check"]
  D --> E["Human review<br/>Reviewed, Completed"]
  E --> F["Document<br/>deterministic DOCX / PDF"]
```

1. **Ingest.** Text is stored as-is. PDFs and audio go to Gemini, which returns text with page markers or timestamps. Files over about 14 MB are sent through the Gemini Files API instead of inline.
2. **Analyze.** All ready sources are sent in a single call with a strict system instruction and a JSON response schema. The request runs as a background job that the browser polls, so slow calls do not hit gateway timeouts.
3. **Verify.** Each quote is normalized (case, curly quotes, dashes, whitespace) and must be a substring of the cited source. Missing items are forced to carry no quote.
4. **Save and review.** Results are merged into the project without overwriting human work, then reviewed by a person.
5. **Export.** The document is assembled from stored requirements, never regenerated by the model.

**Gemini proposes, code verifies, a human approves.**

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite 8, Tailwind CSS 4, Lucide icons |
| Server | Node.js, Express 4 (also serves the built SPA in production) |
| AI | Google Gemini via `@google/genai` (server-side only) |
| Data and auth | Cloud Firestore and Firebase Authentication (Google sign-in) |
| Export | `docx` for Word files |
| Tests | Node's built-in test runner with `tsx` |

## Getting started

### Prerequisites

- Node.js 24 or newer recommended (some Firebase packages declare `>=24.12`)
- A Gemini API key from [Google AI Studio](https://aistudio.google.com/)
- A Firebase project with Firestore and Google sign-in enabled (optional; without it the app runs in a temporary in-memory session)

### Install and run

```bash
npm install --legacy-peer-deps   # drop the flag if your npm resolves peers cleanly
cp .env.example .env
# edit .env and set GEMINI_API_KEY
npm run dev
```

Open http://localhost:3000. The dev server runs Express and Vite together, and all `/api/*` routes are registered before the SPA fallback.

> The server loads `.env` through `dotenv`. A `.env.local` file is not read.

### Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the Express + Vite dev server on port 3000 |
| `npm run build` | Production build of the client into `dist/` |
| `npm run lint` | Type-check with `tsc --noEmit` |
| `npm test` | Run the unit tests (quote verification, Gemini response parsing, document generation) |

### Production

```bash
npm run build
NODE_ENV=production PORT=3000 npx tsx server.ts
```

In production the server serves `dist/` and keeps `/api/*` on JSON responses only. The app is designed to deploy to Cloud Run from Google AI Studio.

## Configuration

| Variable | Required | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | Yes | Gemini API key. Used only on the server and never sent to the browser. |
| `APP_URL` | No | Public URL of the deployment (injected automatically by AI Studio). |
| `PORT` | No | Production port (default 3000). |

The model is a single constant, `GEMINI_MODEL`, in `server/gemini.ts`. Change it there to switch models for ingestion and analysis.

**Firebase.** Put your web app config in `firebase-applet-config.json` and deploy `firestore.rules`. The rules are owner-only: every read and write requires a signed-in, email-verified user and validates document shape and size.

## API

All routes live under `/api` and always return JSON, including errors (`{ ok: false, error, code }`).

| Method and path | Purpose |
|---|---|
| `GET /api/health` | Server status, key configured, model, size limit |
| `GET /api/gemini/health` | Live Gemini check with a minimal request |
| `POST /api/ingest/pdf` | Base64 PDF in, page-marked text out |
| `POST /api/ingest/audio` | Base64 audio in, timestamped transcript out |
| `POST /api/ingest/video` | Returns `501`, not enabled in this build |
| `POST /api/analyze` | Start analysis, returns `202` with a `jobId` |
| `GET /api/analyze/jobs/:jobId` | Poll a job: `running`, `completed` or `failed` |

Uploads are limited to 20 MB per file. Gemini responses are parsed defensively: code fences are stripped, block and finish reasons are checked, output is validated against a schema, and a parse failure is retried once.

## Data model

Stored under each project in Firestore: **sources**, **sections**, **requirements** and a **document**. A requirement carries its category, source reference, location, quote, `quoteVerified`, decision needed, question for the client, section and assignee, and the separate `reviewed`, `completed` and `clientConfirmed` fields.

## Project structure

```
server.ts                 Express entry: JSON body limits, /api first, then Vite or static SPA
server/
  gemini.ts               Client, ingestion, analysis prompt and schema, error mapping
  verifyQuotes.ts         Quote normalization and verification
  routes.ts               API router and in-memory analysis jobs
src/
  App.tsx                 App shell, auth, routing, analysis flow
  pages/                  Dashboard, Sources, Analysis, Sections, Document, Team, Settings
  components/             Sidebar, modals, status badges, auth gate
  lib/
    store.ts              Firestore and in-memory stores
    mergeAnalysis.ts      Merge plan that protects human edits
    documentGenerator.ts  Deterministic document draft
    exportDocx.ts         DOCX export
    api.ts                Shared JSON fetch helper and polling
firestore.rules           Owner-only security rules
design/                   Approved Stitch screen exports
```

## Testing

```bash
npm test
```

Covers quote normalization and verification, Gemini response parsing and error handling, and deterministic document generation including a valid DOCX output.

## Trying it with sample data

The Dashboard has a **Load sample project** button that loads the Meridian Online Store example (WhatsApp thread, PDF brief, voice-note transcript) so every screen can be tested without a key.

## Known limitations

- Quote verification checks quotes against the **extracted** text. For PDFs and audio that is Gemini's reading of the file, not the original, which is why human review is part of the flow.
- API routes have **no authentication or rate limiting**. Anyone who can reach a deployment can spend its Gemini quota, so put it behind auth before sharing publicly.
- Analysis jobs are held in server memory, so they do not survive a restart or span multiple instances.
- The set of user-edited requirements that re-analysis protects is not persisted across a page refresh. Reviewed, completed and manual items are always protected.
- Client confirmation is displayed as "Not sent" only; there is no client-facing review flow yet.
- Supported inputs are text, transcripts, PDF and audio. Video and DOCX upload are not supported.
- Workspace name and team members are demo data; per-account workspace profiles are planned.
- Desktop only, designed at 1440 px.
- On a free Gemini key, submitted content may be used by Google to improve its products. Use sample data only.

## Roadmap

**Round 3: three planned improvements**

1. **Follow-up loop with change tracking.** Add the client's reply as a new source and see what it Resolved, Changed, added as New or Contradicted, with a per-requirement history. Nothing is applied until the user accepts it.
2. **Client review link.** A private, expiring, read-only link where the client can Confirm, Request change or Answer open questions without an account. Answers become a new quoted source and drive the Client confirmed status, with an audit trail.
3. **Trust layer.** Detect contradictions and duplicates across sources, and audit each Confirmed quote against the original PDF page or audio segment, not only the extracted text.

**From the original plan, not built yet:** copy-paste text divided into segments, and High priority marking.

**Later ideas:** video input and DOCX upload as sources.

## Design

Warm minimalism with glassmorphism only on dialogs. Ivory background, charcoal text, muted blue primary, Inter type and Lucide icons. Category tags (sage, amber, terracotta) always carry text labels, and source-status pills never reuse the category colours.

## Team

Team **mdshameel738**: Mohammed Shameel H and Chaitanya G Goravar.
