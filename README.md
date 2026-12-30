# FacheeBook

[![CI](https://github.com/anuwar-abdujebar/facheebook/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/anuwar-abdujebar/facheebook/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Platform: Web](https://img.shields.io/badge/platform-Web-blue)](#supported-platforms)
[![Platform: Android](https://img.shields.io/badge/platform-Android-green)](#android)

### Make room for learning.

FacheeBook is a local-first student study workspace for organizing learning materials, tracking reading progress, planning daily study, practicing active recall, and sharing moderated community resources.

[Live site](https://facheebook.onrender.com) · [Open the study app](https://facheebook.onrender.com/app) · [GitHub Wiki](https://github.com/anuwar-abdujebar/facheebook/wiki)

![FacheeBook landing page](docs/assets/facheebook-landing.png)

> The live site is declared in the repository and Render blueprint. Verify `/api/health` and the current deployment before relying on live availability or production configuration.

## Why FacheeBook

Students often lose study time moving between documents, notes, links, quizzes, timers, and reminders. FacheeBook brings those workflows into one calm study space:

- Keep a personal library of materials, documents, links, notes, definitions, and takeaways.
- Continue reading with status, page progress, priority, rating, and review dates.
- Plan daily pages/materials, track streaks, and see upcoming study work.
- Practice with flashcards, spaced repetition, generated quizzes, and a focus timer.
- Use Gemini-backed summaries, quiz generation, and study tips with labeled offline fallback.
- Use a local library without Supabase, or sign in for supported account sync and community features.
- Run the web app or package the same web assets as an Android app through Capacitor.

The app is under active development. Verify the current build and configured services before release claims.

## Core workflows

| Workflow | What it does |
| --- | --- |
| Home | Shows the current study material, daily goal, upcoming work, alerts, progress, and shortcuts |
| Library | Searches, filters, sorts, adds, edits, and deletes study materials |
| Material detail | Opens notes, definitions, takeaways, documents, photos, video links, short videos, progress, and sharing |
| Today | Sets daily page/material targets, reviews completion, streak history, and goal achievement |
| Cards | Reviews flashcards and spaced-repetition schedules |
| AI Quiz | Generates practice questions from material details or returns labeled fallback questions |
| Focus timer | Runs a timed study session with pause/resume/reset behavior |
| Progress | Shows roadmap and study progress |
| Tips | Stores personal tips and submits community tips for moderation |
| Peers | Browses approved community tips/materials, likes, comments, reports, and moderation workflows |
| Settings/profile | Changes theme/preferences, student profile, account, backup, and maintenance actions |

## Supported platforms

- **Web:** React/Vite frontend served by Express in development and production.
- **Android:** Capacitor wraps the Vite build in `android/`; debug/release APK workflows exist.
- **iOS:** No iOS project or iOS workflow exists in the repository.

## Mobile app preview

These are browser-emulated mobile views, not captures from a physical Android device.

| Sign in | Home | Study library |
| --- | --- | --- |
| <img src="docs/assets/mobile-signin.png" width="180" alt="Mobile student sign-in screen"> | <img src="docs/assets/mobile-home.png" width="180" alt="Mobile home dashboard with study progress"> | <img src="docs/assets/mobile-library.png" width="180" alt="Mobile study library with reading progress"> |

| Daily plan | Progress and roadmap | Focus timer |
| --- | --- | --- |
| <img src="docs/assets/mobile-today.png" width="180" alt="Mobile daily reading and review goals"> | <img src="docs/assets/mobile-progress.png" width="180" alt="Mobile progress and study roadmap"> | <img src="docs/assets/mobile-timer.png" width="180" alt="Mobile focus sprint timer"> |

## Quick start

### Requirements

- Node.js 22 for the CI/test/build workflow
- npm
- Android Studio + Android SDK only for Android builds
- Java 21 for Android workflows
- Supabase project only for account/cloud/community features
- Google Chrome only for optional production smoke tests

The repository has `bun.lock`, but CI and documented setup use `npm ci`.

### Install and run

```bash
git clone https://github.com/anuwar-abdujebar/facheebook.git
cd facheebook
npm ci
npm run dev
```

Open:

- `http://localhost:3000/` for the landing page
- `http://localhost:3000/app` for the study app
- `http://localhost:3000/api/health` for server readiness

`npm run dev` runs `tsx server.ts`. The development server binds to `127.0.0.1`; set `PORT` to use another port.

Local library mode works without Supabase credentials.

### Optional Supabase setup

```powershell
Copy-Item .env.example .env.local
```

macOS/Linux:

```bash
cp .env.example .env.local
```

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env.local`. The legacy `VITE_SUPABASE_ANON_KEY` is accepted when the publishable key is unset.

Keep `.env.local` private. Never put a Supabase secret/service-role key in a `VITE_` variable.

## Configuration

The server loads `.env`, then `.env.local`; local values take precedence.

| Variable | Required? | Example/format | Purpose |
| --- | --- | --- | --- |
| `VITE_SUPABASE_URL` | Supabase features | `https://project-ref.supabase.co` | Browser Supabase project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase features | `sb_publishable_...` | Browser publishable key |
| `VITE_SUPABASE_ANON_KEY` | Legacy alternative | `eyJ...` | Accepted when publishable key is unset |
| `GEMINI_API_KEY` | No | `AIza...` | Server-side Gemini key; missing key returns labeled fallback |
| `GEMINI_MODEL` | No | `gemini-3.8-flash` | Primary model |
| `GEMINI_FALLBACK_MODELS` | No | comma-separated model names | Ordered fallback model chain |
| `AI_MAX_ATTEMPTS` | No | `3` | Transient retry attempts |
| `AI_ATTEMPT_TIMEOUT_MS` | No | `20000` | Per-attempt timeout in milliseconds |
| `AI_TIMEOUT_MS` | No | `120000` | Overall AI request timeout |
| `AI_RETRY_BASE_DELAY_MS` | No | `800` | Retry backoff base |
| `PORT` | No | `3000` | Express port |
| `PUBLIC_SITE_URL` | No | `https://example.com` | Public HTTPS origin; no path/query/fragment |
| `VITE_API_BASE_URL` | Android API calls | `https://api.example.com` | Hosted API origin embedded in Android assets |
| `API_ALLOWED_ORIGINS` | No | comma-separated exact origins | Additional browser origins allowed to call `/api` |
| `SUPABASE_URL` | Server auth alternative | `https://project-ref.supabase.co` | Server auth verification URL |
| `SUPABASE_PUBLISHABLE_KEY` | Server auth alternative | publishable key | Server auth verification key |
| `NODE_ENV` | Deployment | `production` | Enables production mode/trust proxy |
| `RENDER_EXTERNAL_URL` | Render fallback | `https://service.onrender.com` | Public origin fallback |
| `DISABLE_HMR` | Development | `true` | Disables Vite HMR/watch |
| `VITE_APP_BUILD_NUMBER` | Android update banner | `123` | Build number |
| `VITE_GITHUB_REPOSITORY` | Android update banner | `owner/repository` | Repository slug |

The complete template is `.env.example`.

## Build and verify

| Command | Behavior |
| --- | --- |
| `npm run dev` | Start Express + Vite development server |
| `npm run build` | Build Vite frontend and bundle server to `dist/server.cjs` |
| `npm start` | Run `node dist/server.cjs` |
| `npm run preview` | Preview the Vite frontend build |
| `npm test` | Run focused Node tests through `tsx --test` |
| `npm run lint` | Run `tsc --noEmit` |
| `npm run clean` | Remove `dist` |
| `node smoke-test.cjs` | Run production browser smoke checks; Chrome required |

Before submitting changes:

```bash
npm test
npm run lint
npm run build
```

The build and type check do not verify live Supabase policies, real Gemini availability, Android devices, or end-to-end cloud workflows.

## Architecture

```text
Browser / Android WebView
          |
          v
React 19 + TypeScript
          |
          +---- IndexedDB / localStorage
          |
          +---- Supabase Auth / PostgreSQL / Storage
          |
          +---- Express API
                    |
                    +---- Supabase auth.getUser
                    +---- Gemini / labeled fallback
```

- `src/App.tsx` owns main app state, tabs, filters, cloud sync, profile, goals, and modals.
- `src/components/` contains feature UI.
- `src/lib/` contains AuthGate, local demo auth, and Supabase client.
- `src/utils/` contains storage, sync, community, AI, goals, gamification, and document logic.
- `server.ts` serves the app and exposes AI/health routes.
- `supabase/migrations/` contains ordered PostgreSQL/RLS/storage migrations.
- `android/` contains the Capacitor Android project.

## AI API

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Readiness, AI configured/model chain; never returns credentials |
| POST | `/api/study-summary` | Generate summary, takeaways, flashcards, and study tip |
| POST | `/api/ai-generate-quiz` | Generate practice quiz questions |
| POST | `/api/ai-study-tip` | Generate a study tip |

AI endpoints require a Supabase bearer token. Responses include `source: "ai"` or `source: "fallback"`. Missing Gemini credentials or model failure returns labeled fallback content.

## Supabase and cloud boundaries

Apply migrations from `supabase/migrations/` in filename order using the Supabase SQL Editor:

1. `202610160001_facheebook_cloud.sql`
2. `202610190001_student_profiles_and_ids.sql`
3. `202610200001_study_data_sync.sql`
4. `202610240001_community_tips.sql`
5. `202610240002_community_materials.sql`
6. `202610240003_community_material_media.sql`
7. `202610240004_community_post_interactions.sql`
8. `202612170001_immutable_student_profile_ids.sql`
9. `202612180001_expand_facheebook_id_counter.sql`
10. `202612270001_repair_facheebook_id_counter.sql`
11. `202612290001_block_suspended_tip_reports.sql`
12. `202612300001_personal_material_storage.sql`

The app does not apply migrations automatically.

Current personal cloud sync:

- Reading-material records and personal study tips.
- Personal material attachment file contents through private `personal-study-files` storage.
- Attachment metadata includes `storage_path`; another device downloads private files when opened.

Current local-only state:

- Voice recordings.
- Flashcards and spaced-repetition schedules.
- Daily goals.
- Focus timer state.
- Gamification state.
- Other independent progress without a cloud sync implementation.

Existing signed-out/local data remains separate until the user explicitly imports it into an account.

Community tips/materials use separate approval-gated Supabase workflows. Local demo accounts cannot publish community posts.

## Android

Set `VITE_API_BASE_URL` to the hosted HTTPS Express origin before building Android web assets:

```powershell
$env:VITE_API_BASE_URL="https://api.example.com"
npm run build
npx cap sync android
.\android\gradlew.bat -p android assembleDebug --no-daemon
```

The Capacitor app ID is `com.facheebook.app`, web directory is `dist`, and Android scheme is `https`.

Release distribution additionally requires signing, redirect configuration, privacy/data-safety review, permissions, and physical-device testing.

## Project layout

```text
src/
  components/       Feature UI components
  hooks/            Reusable React hooks
  lib/              Auth, demo auth, Supabase client
  utils/            Storage, sync, community, AI, goals, documents
supabase/
  migrations/       Ordered database/storage/policy migrations
android/            Capacitor Android project
docs/               Guides, assets, samples
public/             Landing page/static assets
test/               Focused Node tests
scripts/            Gemini model probe
smoke-scripts/      Browser smoke flows
server.ts           Express server and AI API
render.yaml         Render deployment blueprint
```

## Further reading

- [GitHub Wiki](https://github.com/anuwar-abdujebar/facheebook/wiki)
- [Repository wiki source](docs/WIKI.md)
- [Testing guide](docs/TESTING.md)
- [Supabase setup and cloud-data guide](docs/SUPABASE-SETUP.md)
- [Product/usability guide](docs/PRODUCT-AND-USABILITY-GUIDE.md)
- [Contributing](CONTRIBUTING.md)
- [Security policy](SECURITY.md)

## Contributing and license

Bug reports, product ideas, and focused improvements are welcome. Use GitHub Discussions for questions and early discussion; use Issues for actionable bugs/features.

Before a pull request:

```bash
npm test
npm run lint
npm run build
```

FacheeBook is licensed under the [MIT License](LICENSE). Use, modification, and redistribution are permitted, including commercially, provided the copyright/license notice is retained. The software is provided without warranty.
