# Cover Letter AI — Implementation Plan

Status: Draft v1 (2026-12-04). Based on [requirements.md](requirements.md) (approved v1). Nothing implemented yet.

Requirement IDs (FR-x, CL-x, NFR-x) refer to requirements.md.

---

## 1. Tech stack

| Area | Choice | Notes |
|---|---|---|
| Framework | Next.js 16.4.6, pinned (App Router), TypeScript `strict` | 16.5.0's Turbopack fails to write build files on the Windows dev machine (os error 32); revisit on the next 16.5.x patch. Bundled docs in `node_modules/next/dist/docs/` |
| Hosting | Netlify (free plan), Next.js adapter applied automatically | Route handlers run as Netlify Functions, **60 s** limit |
| Package manager | npm | `package-lock.json` committed |
| UI | Tailwind CSS + shadcn/ui | Components: Button, Input, Textarea, Select, RadioGroup, Switch, Dialog, AlertDialog, Toast (Sonner), Tabs, Card, Badge. Look: indigo primary with violet/pink accents on a lightly tinted background, colour tokens in `app/globals.css` (contrast checked by axe); shared `PageHeader`, `IconChip` and `Brand` in `components/layout`; short entrance animations (`animate-rise`), turned off for `prefers-reduced-motion` |
| Forms / validation | Zod (shared client + server schemas) with plain React state; no form library (the forms are small) | NFR-5 |
| Auth | `jose` (signed JWT in an HTTP-only cookie), Next.js `proxy.ts` (Next.js 16's renamed middleware, Node.js runtime) | FR-1 – FR-4 |
| Storage | `@netlify/blobs` behind a small storage interface | §6 of requirements |
| PDF text extraction | `pdfjs-dist` in the browser | FR-6 |
| LLM | `@anthropic-ai/sdk` (server only) | CL-1 – CL-7 |
| Humanizer | Undetectable AI REST API via `fetch` (server only) | FR-21 – FR-27 |
| PDF export | `pdf-lib` in the browser, loaded on demand | FR-35 – FR-37 |
| Unit tests | Vitest | |
| End-to-end tests | Playwright, with a local mock server for Claude and Undetectable AI; `@axe-core/playwright` for accessibility | NFR-7 |
| Lint / format | ESLint (Next config) + Prettier | |

## 2. Key design decisions

1. **REST route handlers, not Server Actions**, for every data change. They can return proper status codes (429 for the daily limit), are easy to test with Playwright, and keep validation in one place.
2. **Storage behind an interface** (`lib/storage/`). Two implementations:
   - `BlobsStore` (Netlify Blobs) for production and `netlify dev`.
   - `MemoryStore` / `FileStore` for unit and end-to-end tests, selected with `STORAGE_DRIVER=memory|file`.
   This keeps tests independent of Netlify and of a network connection.
3. **Claude writes only the body, the sentence around the portfolio link and the subject.** `lib/letter/templates.ts` assembles the greeting, that sentence with the address filled in, and the sign-off. These are pure functions and get thorough unit tests (FR-15 – FR-18).
4. **External API base URLs come from env** (`CLAUDE_API_BASE_URL`, passed to the SDK explicitly so a stray `ANTHROPIC_BASE_URL` in the environment is ignored, and `UNDETECTABLE_BASE_URL`). End-to-end tests point both at a local mock server, so the real client code is exercised without spending credits.
5. **The browser drives Undetectable polling** (NFR-3): `POST /api/humanize` submits and returns an `id`, the browser polls `GET /api/humanize/[id]` every 5 s for up to 90 s, and then asks for the review with `POST /api/humanize/[id]/review` (FR-59). Each call is well inside the 60 s function limit.
6. **The Claude call is one non-streaming request.** The body is short, effort is `low`, and the 60 s limit leaves plenty of room. Add streaming only if timings show it's needed.
7. **A draft is one Blobs record** containing its versions, plus an `_index` record for History (requirements §6).
8. **Autosave doesn't flood the history:** while the newest version is an `edited` version from the current editing session, autosaves update it in place. A new `edited` version starts after any other kind of version.

## 3. Project structure

```
cover-letter-ai/
├─ app/
│  ├─ (auth)/login/page.tsx
│  ├─ (app)/layout.tsx              # nav: Generator, Resumes, History, Settings, Logout
│  ├─ (app)/page.tsx                # Generator
│  ├─ (app)/resumes/page.tsx
│  ├─ (app)/history/page.tsx
│  ├─ (app)/settings/page.tsx
│  └─ api/
│     ├─ auth/login/route.ts        # POST
│     ├─ auth/logout/route.ts       # POST
│     ├─ resumes/route.ts           # GET list, POST create
│     ├─ resumes/[id]/route.ts      # GET, PATCH, DELETE
│     ├─ generate/route.ts          # POST  (daily limit + Claude)
│     ├─ drafts/route.ts            # GET index
│     ├─ drafts/[id]/route.ts       # GET, DELETE
│     ├─ drafts/[id]/revise/route.ts    # POST feedback revision
│     ├─ drafts/[id]/versions/route.ts  # POST manual edit / restore
│     ├─ humanize/route.ts          # POST submit
│     ├─ humanize/[docId]/route.ts  # GET status
│     ├─ humanize/[docId]/review/route.ts  # POST review, saves the version
│     ├─ usage/route.ts             # GET remaining drafts for caller IP
│     └─ undetectable/credits/route.ts  # GET
├─ components/
│  ├─ ui/                           # shadcn/ui generated
│  ├─ resumes/ (UploadDropzone, ResumeForm, ResumeList, DuplicateDialog)
│  ├─ generator/ (InputsPanel, ResultPanel, LetterEditor, FeedbackBox,
│                 VersionHistory, VersionToggle, LimitBadge, ExportButtons)
├─ lib/
│  ├─ auth/ (session.ts, password.ts, loginRateLimit.ts)
│  ├─ storage/ (types.ts, blobsStore.ts, memoryStore.ts, fileStore.ts, index.ts)
│  ├─ repos/ (resumes.ts, drafts.ts, usage.ts)
│  ├─ schemas/ (resume.ts, draft.ts, generate.ts, humanize.ts)   # Zod
│  ├─ claude/ (client.ts, prompts.ts, generate.ts, revise.ts, outputSchema.ts)
│  ├─ undetectable/ (client.ts, options.ts)
│  ├─ letter/ (templates.ts, fileName.ts)
│  ├─ limits/dailyLimit.ts
│  ├─ http/ (clientIp.ts, errors.ts)
│  └─ pdf/ (extractText.ts, layout.ts, letterPdf.ts)  # pdf.js reading, pdf-lib export
├─ proxy.ts                         # session check (Next.js 16 name for middleware)
├─ tests/
│  ├─ unit/…                        # Vitest
│  ├─ e2e/…                         # Playwright specs
│  ├─ e2e/mock-server.ts            # fake Anthropic + Undetectable APIs
│  └─ fixtures/ (resume-1.pdf, resume-2.pdf, scanned.pdf, jd-*.txt)
├─ netlify.toml
├─ .env.example
├─ playwright.config.ts
├─ vitest.config.ts
└─ README.md
```

## 4. Environment variables

| Name | Used by | Secret | Notes |
|---|---|---|---|
| `APP_PASSWORD` | owner login | yes | optional: empty means nobody can log in and everyone is a guest (startup warning) |
| `SESSION_SECRET` | jose signing | yes | optional: if empty, generated once and stored in the `auth` store (`lib/auth/sessionSecret.ts`); ≥ 32 characters when set |
| `ANTHROPIC_API_KEY` | Claude client | yes | |
| `UNDETECTABLE_API_KEY` | humanizer | yes | |
| `DAILY_DRAFT_LIMIT` | guests' daily limit (drafts + revisions) | no | default `6` |
| `CLAUDE_API_BASE_URL` | tests only | no | points at the mock server in e2e; the Claude client always passes `baseURL` explicitly (default `https://api.anthropic.com`), so `ANTHROPIC_BASE_URL` is ignored |
| `UNDETECTABLE_BASE_URL` | humanizer | no | default `https://humanize.undetectable.ai` |
| `STORAGE_DRIVER` | storage | no | optional: default `file` locally, `blobs` on Netlify (incl. `netlify dev`); `memory` for tests |
| `FILE_STORE_DIR` | storage | no | folder for the `file` driver, default `.data` |
| `ALLOW_TEST_SETTINGS` | tests only | no | `1` lets a production build use test-only settings; set only by Playwright |

Production safety (`lib/config.ts`, checked in `instrumentation.ts` at startup and again before storage is used): on a deployed Netlify site only the Blobs store is allowed, with no mock API addresses and no `ALLOW_TEST_SETTINGS`. In any other production build, the memory store and mock API addresses need `ALLOW_TEST_SETTINGS=1`; the file store is allowed.

---

## 5. Phases

Each phase ends with: unit tests passing, its Playwright specs passing, a manual check, one git commit, and (from Phase 1 on) a Netlify deploy preview.

### Phase 0 — Project setup
- `create-next-app` (TypeScript, App Router, ESLint, Tailwind); add Prettier.
- `shadcn` init; add the components listed in §1.
- Vitest + Testing Library; Playwright with `webServer` running a production build (`scripts/e2e-server.mjs`, built into `.next-e2e`) and `STORAGE_DRIVER=memory`.
- `netlify.toml`, `.env.example`, README skeleton (local dev, env vars, deploy).
- Create the Netlify site from the Git repo; set env vars; deploy a placeholder page.
- **Done when:** `npm run lint`, `npm test`, `npm run test:e2e` all pass on an empty app, and the Netlify URL serves the placeholder.

### Phase 1 — Storage layer and auth (FR-1 – FR-4, NFR-1)
- `lib/storage`: interface `get / set / delete / list` per named store; Blobs, memory and file implementations; a shared contract test that runs against memory and file.
- `lib/auth/session.ts`: create/verify a JWT (HS256, 30 days) in an `HttpOnly; Secure; SameSite=Lax` cookie.
- `lib/auth/password.ts`: constant-time comparison (hash both values, then `timingSafeEqual`).
- `lib/auth/loginRateLimit.ts`: 5 failed attempts per 15 min per IP, stored in the `auth` store.
- `lib/http/clientIp.ts`: `x-nf-client-connection-ip`, then the first `x-forwarded-for` entry, then `unknown` (FR-48).
- `proxy.ts`: every route except `/login`, `/api/auth/login` and static assets needs a valid session. Pages redirect to `/login`; API routes return 401. *(Changed later: see "Optional login and guests" below.)*
- Login page, logout button in the app layout.
- **Tests:** unit tests for session, password, rate limit, client IP. E2E: redirected when logged out, wrong password shows an error, the 6th bad attempt is blocked, login and logout work, an API route returns 401 without a cookie.

### Phase 2 — Resume management (FR-5 – FR-12)
- `lib/pdf/extractText.ts`: `pdfjs-dist`, dynamically imported (client only). Its worker is copied to `public/pdf.worker.min.mjs` by a `postinstall` script (`scripts/copy-pdf-worker.mjs`) and loaded from there; `proxy.ts` skips `.mjs` files so the worker loads without a session. `lib/pdf/normalizeText.ts` joins the text of all pages and normalizes whitespace; under 50 characters is rejected as "no text found".
- Zod `ResumeSchema`; `lib/repos/resumes.ts` (list, get, create, update, delete). Deleting a resume sets `resumeId = null` on its drafts and keeps their copies (FR-11); since drafts arrive in Phase 3, that part is built there.
- API: `GET/POST /api/resumes`, `GET/PATCH/DELETE /api/resumes/[id]`. Request size cap well below the 6 MB function limit (text only).
- UI `/resumes`:
  - Dropzone + file picker, multiple files, `.pdf` only, ≤ 5 MB (FR-5, FR-7).
  - Per file: extract → a card with label (from the file name), applicant name, portfolio URL, collapsible text preview → Save.
  - Duplicate file name → dialog: *Replace text* / *Keep both* (FR-12).
  - List with label, file name, name, URL, date; Edit (including the extracted text) and Delete with confirmation (FR-9 – FR-11).
- Fixture PDFs are generated by `tests/fixtures/generate-pdfs.mjs` (pdf-lib, fictional person) and committed.
- `POST /api/test/reset` empties the memory stores between E2E tests; it answers 404 unless `STORAGE_DRIVER=memory` and `ALLOW_TEST_SETTINGS=1`.
- **Tests:** unit tests for text cleanup, the repo, the schema (URL validation, required fields) and the API handlers. E2E: upload 3 fixture PDFs at once → 3 resumes; a scanned PDF shows an error and isn't saved; edit; delete; duplicate dialog; the stored record has only text and file name (FR-6, acceptance 1 and 9).

### Phase 3 — Generation with Claude and the daily limit (FR-13 – FR-20, FR-44 – FR-50, CL-1 – CL-7)
- `lib/letter/templates.ts`: `greeting()` (email: contact's first name or "Hiring Team"; cover letter: contact's name or "Hiring Manager"), `portfolioLine()` (Claude's sentence with the address in place of `{link}`, or the app's own), `signOff()`, `assembleLetter()`. A version's `fullText` is the letter without the email subject, which has its own field. `fileName.ts` (FR-36) moves to Phase 6 with the PDF export.
- `lib/claude/`:
  - `client.ts`: one Anthropic client (`@anthropic-ai/sdk` 1.17), `baseURL` always passed explicitly, `maxRetries: 1`.
  - `output.ts`: JSON schema `{ subject, body, company, role, contact_name }` for `output_config.format`, the Zod check, and the format check (number of sentences and words, no greeting, sign-off, URL or portfolio line; email subject under 80 characters).
  - `prompts.ts`: system prompt with the CL-5 rules, one per output type; resume and job description in `<resume>` / `<job_description>` tags, marked as data.
  - `generate.ts`: `client.beta.messages.create` with `output_config: { effort, format }`, `max_tokens` 4000 at low effort (twice that at medium, three times at high), no `thinking` (adaptive is the default) and no `temperature`. Checks `stop_reason` (`refusal`, `max_tokens`) before parsing. If the format check fails, retries once with the problems listed, but only with at least 15 s left of a 50 s budget (Netlify's limit is 60 s).
  - `models.ts`: the models to choose from (CL-2), from the Models API, kept in memory for an hour, and for a minute after a failure. `listModels(viewer)` gives the newest of each family to `GET /api/models`, without Fable for guests (`GUEST_FAMILIES`). `isOffered(viewer, id)` also accepts older models, for saved drafts and pages opened before a new model came; `POST /api/generate` refuses the rest, and `modelOf(viewer, draft)` replaces them. In the browser, `useModels` starts from the built-in list, so a Fable remembered from the owner's session never shows to a guest.
  - Refusal fallback (CL-6): every request sends `fallbacks: "default"` with the `server-side-fallback-2026-07-01` beta. A model with no fallback, such as Haiku 5.5, accepts it and runs alone.
  - `errors.ts`: typed SDK errors mapped to user messages (CL-7). Claude's own rate limit answers 503, so the browser never confuses it with the app's daily limit (429).
- `lib/limits/dailyLimit.ts`: `check(ip)` and `record(ip)` return `{ limit, remaining, nextAvailableAt }`; one `usage` record per IP; entries older than 24 h are dropped on write. The limit comes from `DAILY_DRAFT_LIMIT` (0–1000, default 3).
- `lib/repos/drafts.ts`: `get`, `save` (record + `_index`), `list`, `delete`, `detachResume`. The index entries also hold `resumeId`, so deleting a resume can find its drafts without reading them all; deleting a resume now unlinks its drafts (FR-11).
- `POST /api/generate`: validate → `check(ip)`, 429 with `Retry-After` if over (FR-47) → load the resume → Claude → assemble → save the draft → `record(ip)` only after success (FR-45) → `{ draft, usage }`.
- `GET /api/usage` and `GET /api/drafts/[id]`.
- UI Generator (left panel): resume, job description with a character counter, output type, model, humanizer switch with its three options (FR-13). Dropdowns are native `<select>` elements (accessible and phone-friendly). Output type, model, humanizer options and the last resume are saved in `localStorage` (FR-14). `LimitBadge` shows "N of 3 drafts left today"; at 0 the Generate button is disabled and the badge shows "Next draft available tomorrow at 3:42 PM" (FR-46). Errors keep the inputs and offer **Try again** (NFR-6). The humanizer options are saved with the draft but do nothing until Phase 4.
- UI Generator (right panel): subject (emails) and letter text, read-only for now.
- **Tests:**
  - Unit: templates, output checks and sentence counting, prompts, the daily limit (rolling window, slot frees after exactly 24 h, IPv6, `unknown`), the drafts repo, `generateLetter` with a stubbed SDK (request shape, fallback only for Opus/Sonnet, retry, refusal, `max_tokens`, error mapping), and the API routes (429 without a Claude call, failed generate doesn't count, resume delete keeps drafts).
  - E2E with `tests/e2e/mock-server.ts` (a fake Messages API on port 3199 that records requests and can queue refusals or errors): email format, cover letter format, the limit (4th → 429, no Claude request, another IP unaffected), retry after a refusal, input checks, remembered settings (acceptance 2, 3, 10, 11).

### Phase 4 — Humanizer (FR-21 – FR-27)
- `lib/undetectable/client.ts`: `submit`, `getDocument`, `getCredits`, with the `apikey` header, `UNDETECTABLE_BASE_URL` (trailing slash trimmed) and a 20 s timeout per call. Answers are checked with Zod; `output` missing, null or blank means "still working".
- `errors.ts`: 401/403 → key rejected, 402 **or** "Insufficient credits" in any answer (the docs show it as a 400) → out of credits, 429 → rate limited (the app answers 503, so it's never confused with the daily limit), 5xx → unavailable, plus timeout, connection and unreadable answers. Messages never include the key.
- `options.ts`: `purpose` from the output type (`Cover Letter` / `Business Material`), the 50-character minimum, and tidying the output into one paragraph like Claude's body.
- `POST /api/humanize { draftId, versionId }`: sends **only the body** of that version with the draft's saved humanizer settings → `202 { docId }`. A body under 50 characters → `422 too_short` with no Undetectable call (FR-24); a version that is already humanized → 409.
- `GET /api/humanize/[docId]?draftId=&versionId=`: one `/document` call → `pending`, or `ready` when Undetectable has finished. The text itself isn't sent along, so an unreviewed text is never shown. `done` with the draft when it was already reviewed and saved, without another call. The document id must be a plain id (letters, digits, `-`, `_`).
- Review (FR-59): `POST /api/humanize/[docId]/review { draftId, versionId }` fetches the finished text again (free) and calls `reviewHumanized` (`lib/claude/reviewHumanized.ts`). The app numbers the sentences (`lib/text/sentences.ts`); Claude answers one verdict per number, with a new sentence where one is needed, and the app puts the text together, so a sentence called fine can't change. `lib/text/facts.ts` compares numbers and technical names without a model: before the review as hints for Claude, after it as a gate. A result that fails the gate is sent back once; then the route answers `422 review_rejected` with the reason and saves nothing. Any other failure (`review_*`) can be repeated without a new Undetectable call. On success it saves a `humanized` version (body replaced, greeting / link / sign-off kept) and makes it the current one. The draft is read again before saving, as the review takes a few seconds.
- Answers (FR-57) work the same way: `…/answers/humanize/status` only reports which are ready, and `…/answers/humanize/review` reviews and saves them.
- Versions gain `sourceVersionId` (nullable, default null for older records): a humanized version points at the version it came from. `lib/letter/versions.ts` has `buildHumanizedVersion`, `withNewVersion` and `humanizePair` (the two sides of the switch).
- Browser: `runHumanize` (pure, unit-tested) submits, polls every 5 s and gives up once 90 s have passed, with one last check at the deadline. Then it asks for the review; when only that failed, a retry goes straight back to it. `useHumanize` wraps it and cancels on a new Generate or when leaving the page.
- Generate flow: when the draft's humanizer is on, humanizing starts as soon as the Claude draft is shown. Progress, the skip note and failures (with **Retry humanize**) appear above the letter; the Claude draft stays visible throughout (FR-25). Humanizing and retries never use a daily draft (FR-44).
- Version switch *Claude original* / *Humanized* (FR-26): a two-button group with `aria-pressed`, shown once both exist. It changes only what's displayed; the humanized version stays the current one.
- `GET /api/undetectable/credits` for Settings (FR-27); the Settings page itself comes in Phase 7.
- **Tests:**
  - Unit: the client (request shape, `apikey`, every error mapping, pending vs done, timeouts), options, the routes (only the body sent, settings and purpose, 50-character skip, 404/409/400, saving and repeat checks), `runHumanize` (polling, 90 s deadline, skip, cancel) and the version helpers.
  - E2E (the mock server also fakes `/submit`, `/document` and `/check-user-credits`): humanized body replaces the original while subject, greeting, URL line and sign-off are unchanged, and switching back; exactly the body and chosen settings sent; 402 and "Insufficient credits" → message, then Retry works without using a draft; a document that takes two polls; a document that never finishes → timeout message, using Playwright's fake clock; a short body is skipped; switch off → no Undetectable calls (acceptance 4).

### Phase 5 — Feedback revisions, manual editing, version history (FR-28 – FR-34)
- Every action starts from the **version shown** (the side of the *Claude original* / *Humanized* switch that is on screen), and every change makes a new current version whose `sourceVersionId` points at the version it came from.
- `lib/claude/revise.ts`: `reviseLetter` sends the resume, job description, the shown version's subject and full text (including manual edits), and the feedback. It shares `writeLetter` with generate: same model (the draft's), schema, format check, one retry and time budget. The system prompt gained a paragraph on revisions: apply the feedback, keep the rest, and the rules win over feedback. If the resume was deleted, the message says so and Claude works from the letter alone. Company, role and contact from the first draft are kept.
- `POST /api/drafts/[id]/revise { versionId, feedback }` (feedback 1–2,000 characters): saves a `revised` version with its feedback, the letter assembled again around the new body. *(Later: a guest's revisions count toward the daily limit; see "Optional login and guests".)* The browser humanizes it again when the draft's humanizer is on (FR-30).
- `POST /api/drafts/[id]/versions`:
  - `{ kind: "edited", baseVersionId, replaceVersionId?, subject, fullText }` saves a manual edit (text up to 10,000 characters; emails need a subject, cover letters store none). Autosave rule (§2.8): when `replaceVersionId` is the newest version, is `edited` and is still current, it is updated in place; otherwise a new `edited` version starts.
  - `{ kind: "restored", versionId }` copies an older version as the new current one (409 if it already is).
- `lib/letter/split.ts`: finds the body in a full text, even one edited by hand. It is everything between the greeting paragraph (any "Hi/Hello/Hey/Dear/Greetings …" first line) and the last paragraph with the portfolio's address (or any other address, if that one was changed). Humanizing sends that body and puts the humanized body back in the same place, so edits to the greeting, the link sentence or the sign-off survive. If the structure is gone, humanizing that version is refused (422 `no_body`), and the UI disables **Humanize** with a note explaining why.
- UI:
  - `useDraftEditor` + `LetterEditor`: the subject and letter are editable plain text. **Save**, or autosave after 2 s without typing (FR-33), with a status line, and a warning before leaving the page with unsaved text. The editor is read-only while generating, revising, humanizing or restoring. Revising, humanizing, restoring, switching versions and generating a new draft all save pending edits first.
  - A **Humanize** button for a version that has no humanized version yet, for example after a manual edit or when the switch was off.
  - `FeedbackBox`: feedback, **Revise**, errors with **Try again**; the feedback is kept on failure.
  - `VersionHistory`: newest first, with number, kind (*Generated*, *Humanized*, *Revised*, *Manual edit*, *Restored*), time, feedback and *Current*. **View** opens a dialog with the full text and **Restore this version** (FR-34).
- **Tests:**
  - Unit: body splitting and replacing, the version builders, the autosave rule, the version shown, both routes (feedback and current text sent, the draft's model, no daily-limit use, deleted resume, Claude failure leaves the draft unchanged, in-place vs new edits, subject rules, restore), and humanizing an edited body.
  - E2E: revise twice with the request checked; revise after the daily limit is used up; a refusal, then Try again; autosave and Save updating one *Manual edit* version, then a new one after a revision; view and restore; a revision humanized again; humanizing a hand-edited letter keeps the edited sign-off, and **Humanize** is disabled without a greeting (acceptance 5, 6, 11).
- Coming back to a saved edit was checked through the API here; reopening a draft from History came in Phase 7.

### Phase 6 — Export and copy (FR-35 – FR-38)
- **`pdf-lib` instead of `@react-pdf/renderer`** (both allowed by FR-37). It was already in the project for the test fixtures, is lighter, and gives exact control over margins, wrapping and the link. It is loaded only when **Download PDF** is clicked.
- `lib/pdf/layout.ts` (pure, unit-tested):
  - word wrapping, breaking words longer than a line;
  - links: any `http(s)://` or `www.` word becomes a link, with punctuation such as the final "." kept outside;
  - text clean-up for the standard fonts: characters they can't draw are replaced by a plain equivalent, then the letter without its accent, then "?";
  - paper size from the browser locale: US Letter for the US and nearby countries (including a bare `en`), A4 elsewhere.
- `lib/pdf/letterPdf.ts`: 11 pt Helvetica, 1-inch margins, 15.5 pt line height, more pages when needed, `Subject:` (bold label) at the top for emails. Links are dark blue, underlined and clickable. Title and author are set in the PDF's properties.
- `lib/letter/fileName.ts` (FR-36): `<Applicant name> - <Company> - <Role> - Cover Letter.pdf` / `- Email.pdf`. Unknown parts are left out, characters that are unsafe in file names are removed, and each part is limited to 60 characters.
- `ExportButtons`: **Download PDF**, *Copy subject* and *Copy body* (emails), *Copy all* (both types; for emails it is `Subject: …`, a blank line, then the letter), with a toast. They export **what's on screen**, including unsaved edits. *Copy body* is the letter without the subject, ready to paste into an email. None of this uses a daily draft.
- **Tests:**
  - Unit: file names, wrapping, links, text clean-up, paper size, and the PDF itself read back with pdf.js (text, page size, link target, title, page breaks, unsupported characters). `tests/support/readPdf.ts` is shared with the end-to-end tests.
  - E2E: the download event and file name, the PDF's text, page size and link; an unsaved edit is exported; A4 under `en-GB`; clipboard contents for each copy button; only *Copy all* for cover letters (acceptance 7).

### Phase 7 — History and Settings (FR-39 – FR-43)
- Routes:
  - `GET /api/drafts` returns the History index (summaries, newest first); `DELETE /api/drafts/[id]` removes the draft and its index entry (204, or 404 for a missing or malformed id) (FR-41).
  - `GET /api/settings` says only *whether* `ANTHROPIC_API_KEY` and `UNDETECTABLE_API_KEY` are set and whether `APP_PASSWORD` is on, plus the daily draft limit. Key values never leave the server (FR-43).
- History page (`HistoryView`): search by company or role (every word must match, case ignored, filtered in the browser), newest first, with type, resume and date. **Delete** asks for confirmation, then shows a toast. An empty History links to the Generator (FR-40, FR-41).
- Opening a draft: History links to `/?draft=<id>`. The Generator reads it with `useSearchParams` (inside `<Suspense>`, which Next 16's cache components require), saves pending edits, then loads the draft with all its versions and fills in its job description. A deleted draft gets a clear message. After **Generate**, the address becomes `/?draft=<new id>` (`history.replaceState`), so a reload keeps the draft. The *Generator* link in the menu starts fresh.
- Settings page (`SettingsView`): drafts left for this IP, Undetectable credits (base + boost, with **Refresh**), which keys are set (with where to set them in Netlify), and the defaults: output type, Claude model, effort and humanizer settings (FR-42). The defaults use the same `localStorage` entry as the Generator (FR-14), so a change in either place is what the next visit starts with. The fields are shared components (`OptionFields`), so both pages show the same labels.
- **Tests:**
  - Unit: listing, empty list, delete (draft and index entry gone, 404s), key status without values, the search filter.
  - E2E: newest first and search; open from History, then revise and edit; reload after Generate keeps the draft; a deleted draft's message; delete with confirmation; empty History; Settings shows credits, drafts left and key status; defaults set in Settings are used by the Generator.

### Phase 8 — Hardening and release (NFR-2 – NFR-9)
- **Errors (NFR-6):**
  - Every API route is wrapped in `withErrors` (`lib/http/handler.ts`). An unexpected failure (storage down, a bug) still answers `{ error, message }`: `server_error`, or `not_configured` for a bad environment variable. Next.js's own control-flow errors are rethrown.
  - Pages: `app/(app)/error.tsx` (the menu stays, with **Try again**), `app/global-error.tsx` and `app/not-found.tsx`.
  - The login route's body is size-capped like the others.
- **Logs (NFR-1, NFR-2):** `lib/log.ts` logs an error's name, status, a shortened message and code locations, never whole error objects or causes. Messages are redacted: keys, bearer tokens and quoted text (`JSON.parse` quotes its input). The Claude and Undetectable clients use it.
- **Accessibility (NFR-7):**
  - The app layout has a *Skip to main content* link and one `<main>` landmark.
  - Focus is easier to see: `--ring` is darker, and links and plain buttons get a 2 px outline.
  - The destructive red is darker so text on its tinted background passes contrast.
  - `@axe-core/playwright` (WCAG 2.1 A/AA plus best practices) checks every page and dialog, waiting for animations to finish first.
- **Responsive:** checked at 375 px (one column, no sideways scrolling on any page) and 1280 px (form and result side by side).
- **Security headers** in `next.config.ts` from `lib/securityHeaders.ts`, rather than in `netlify.toml`, so they also apply locally and in the tests:
  - The CSP allows only this site, with `frame-ancestors 'none'`. Scripts and styles allow `'unsafe-inline'` because the pages are prerendered (no per-request nonce). `'unsafe-eval'` is allowed in development only.
  - Also `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, a `Permissions-Policy` and COOP.
  - Zod's `new Function` probe would trip the CSP in the browser, so the shared schemas use `z.config({ jitless: true })` (`lib/schemas/zod.ts`).
- **README:** `netlify dev`, changing the daily limit (and that changed variables need a redeploy), the free-plan note, *Checking a deploy* (real-API run, timings against NFR-4, the acceptance criteria), security and privacy, troubleshooting.
- **Tests:**
  - Unit: `withErrors` (JSON 500, misconfiguration, rethrowing Next.js errors, nothing from the request logged), safe error descriptions, redaction, the login size cap, the CSP and headers.
  - E2E:
    - `accessibility.spec.ts`: axe on each page and dialog; the Generator done by keyboard alone, with visible focus on every stop.
    - `responsive.spec.ts`: both widths.
    - `security.spec.ts`: headers on pages, the API and static files; upload (pdf.js worker), generate, PDF download and copy with no CSP violations; no key or password in the browser; the site can't be framed.
- **Still to do on the live site (needs a deploy, and spends a little credit):** the real-API run, timings against NFR-4 and the acceptance criteria (requirements §10), following the README's *Checking a deploy*.

---

### After Phase 8 — Optional login and guests (FR-1 – FR-4, FR-42, FR-44 – FR-47)
- **Who is asking** (`lib/auth/viewer.ts`): the **owner** has a valid session cookie (`cla_session`, only possible with `APP_PASSWORD` set); anyone else is a **guest** named by the guest cookie (`cla_guest`: a random UUID v4, one year). Like a session id, it can't be guessed, and it gives no rights beyond that guest's own space.
- `proxy.ts` no longer blocks anyone. It gives a browser without a valid guest cookie a new one, on the response and on the forwarded request, so the first page or API call already has it. Page visits renew it. Netlify runs the proxy as an **Edge Function**, which can't read files or Blobs, so it uses no storage, secrets or env (`lib/auth/guestCookie.ts` only). The login page itself sends the owner, or everyone when there is no password, on to the app.
- Route handlers call `requireViewer` (401 only when cookies are blocked) or `requireOwner` (settings and credits; 403 for guests while a password is set).
- **Separate data** (`lib/storage/scoped.ts`): `resumeRepoFor(viewer)` / `draftRepoFor(viewer)` prefix a guest's keys with `guests/<id>/`; the owner's keys stay unprefixed and their lists skip `guests/`. No cleanup of old guest data.
- **Limit** (`createAllowance` in `lib/limits/dailyLimit.ts`): guests only, per IP, counting successful generates **and** revisions, default 6. The owner gets `{ unlimited: true }`. Generate and revise check before calling Claude and record after success; both return `usage`.
- UI: the header shows a *Guest* badge and **Log in** (or **Log out** for the owner, which reloads into the guest space); the login page offers **Continue as a guest**; `LimitBadge` shows "Unlimited drafts" for the owner; Revise is disabled when a guest has used up the day; Settings hides credits and keys from guests.
- **Tests:** unit tests for the proxy, guest tokens, `getViewer`, the scoped store, `createAllowance`, and the routes as owner and guest (`tests/unit/helpers/viewer.ts`). E2E: guests and the owner see only their own data, logging in removes the limit and logging out returns to the guest space, guest revisions count, guest Settings, and the open-access server treats everyone as a guest.

### Writing quality (FR-59 – FR-63)
Goal: subjects and bodies that make sense, are true to the resume and answer the job, also after humanizing. Measured with `npm run quality` ([docs/quality.md](docs/quality.md)); one commit per step.
1. **Traceability and baseline.** A humanized version keeps Undetectable's raw text and each fix with its reason (`review`). `scripts/quality/` runs the real pipeline over fixed jobs and scores it. Vite, already installed for Vitest, loads the app's TypeScript modules for it.
2. **Review with full context.** Replaces the check against Claude's draft alone (see Phase 4, *Review*). It is a request of its own, so it has the whole function time and can be repeated for free.
3. **Better first drafts** (FR-61, FR-62). The JSON schema puts `job_need`, `instructions`, `opening_words`, `evidence`, `impact` and `draw` before `body`, so Claude settles them first. `findOutputFlaws` (`lib/claude/output.ts`) compares the draft with its sources; `requestChecked` asks once more about flaws but falls back to the first draft, while format problems still fail. `openingWords` is saved with the draft for the review, `subjectOptions` with each version for the editor.
4. **Settings by measurement.** Humanizer: `v2` with strength `Quality` is the default, because it garbled the fewest sentences and still passed the detector. After the review most final texts are taken for AI again, and allowing 70 words instead of 60 did not change that (docs/quality.md, step 7); that is open. `npm run quality` can choose the strength and model (`--strength`, `--humanizer`) and run Undetectable's AI detector (`--detect`). Claude: medium effort and Opus 5.6 wrote no better drafts or corrections, so nothing was changed (step 6). Medium effort and the newest Opus became the defaults later, at the user's request, together with the two dropdowns.
5. **A link that belongs to the letter** (FR-16). Claude returns `portfolio_line` with `{link}` in it. `cleanLinkLine` (`lib/claude/output.ts`) checks it; a problem is a flaw, so it never fails a draft. The review gets it as `<link_line>` when `claudesLinkLine` (`lib/letter/versions.ts`) finds that the applicant didn't write it. That also mends the fixed line of older drafts when they are humanized again.
6. **The applicant's voice** (FR-63). An optional writing sample, edited in Settings and kept in the browser. `voiceSample` goes with `POST /api/generate` and is saved on the draft for revisions and answers. `voiceBlock` (`lib/claude/voice.ts`) puts it in the user message together with its rules, so the system prompt, and every request without a sample, stay as measured. Its effect on real drafts isn't measured yet.
7. **A longer letter that says why** (FR-15). The body grew from 3 sentences to 4 or 5, at the user's request: why the experience fits, the impact on the company, and why this job is exciting. The limits are constants in `lib/claude/output.ts`; the review of humanized texts uses the same one. Results: docs/quality.md, step 9.

## 6. Testing approach

- **Unit (Vitest):** pure logic and server modules with the memory store and mocked HTTP: templates, file names, prompts, output validation, daily limit, login rate limit, session, storage contract, Undetectable client, body extraction.
- **End-to-end (Playwright):**
  - `webServer` starts the mock server (`tests/e2e/mock-server.ts`, run directly by Node, which strips the types) and a production build (`scripts/e2e-server.mjs`) with `STORAGE_DRIVER=memory`, `CLAUDE_API_BASE_URL` and `UNDETECTABLE_BASE_URL` pointing at the mock, and `DAILY_DRAFT_LIMIT=3`.
  - The mock server returns canned Claude responses (structured JSON in the Messages API shape) and simulates Undetectable's submit → pending → done, plus error modes picked per test via a control endpoint.
  - Tests simulate different IPs by sending `x-nf-client-connection-ip`.
  - Storage is reset between tests through `POST /api/test/reset`, which exists only when `STORAGE_DRIVER=memory` and `ALLOW_TEST_SETTINGS=1`.
- **Real-API smoke test (manual; not yet run, now part of the README's *Checking a deploy*):** one real generation and one real humanization on a deploy preview, to confirm the request shapes against the live APIs. This spends a little Claude and Undetectable credit.
- CI is not part of v1. Tests run locally before each commit; Netlify runs only the build.



## 7. Requirement → phase map

| Requirements | Phase |
|---|---|
| FR-1 – FR-4, NFR-1 | 1 |
| FR-5 – FR-12 | 2 |
| FR-13 – FR-20, CL-1 – CL-7, FR-44 – FR-50 | 3 |
| FR-21 – FR-27 | 4 |
| FR-28 – FR-34 | 5 |
| FR-35 – FR-38 | 6 |
| FR-39 – FR-43 | 7 |
| NFR-2 – NFR-9 | 8 (and checked throughout) |

## 8. Risks and how they're handled

| Risk | Handling |
|---|---|
| pdf.js worker setup in Next.js is fiddly | Done first in Phase 2 with fixture PDFs; fallback is the `pdfjs-dist/legacy` build |
| Claude writes too many sentences or adds a greeting | Server-side check + one retry (Phase 3); prompt tested on several job descriptions |
| Undetectable output changes length or meaning | Only the body is sent; Claude reviews every sentence against the draft, the resume and the job, and rewrites the ones that went wrong (FR-59); the Claude original stays one click away (FR-26) |
| Netlify Blobs writes aren't atomic | Single user; accepted in FR-50; generate button disabled while busy |
| Free-plan credit cap (NFR-9) | Low traffic; check usage in the Netlify dashboard after the first week |
| API shapes change (Claude SDK, Undetectable) | Clients isolated in `lib/claude` and `lib/undetectable`; real-API smoke tests in Phases 3–4 |
| A mock or memory store enabled in production | Startup guard on `CONTEXT=production` (§4) |

## 9. Before starting Phase 0

You will need:
1. A Netlify account and a Git repository (GitHub, GitLab or Bitbucket) for the site.
2. An Anthropic API key and an Undetectable AI API key with some credits.
3. Node.js 24 or newer (Netlify builds with Node 24, set in `netlify.toml`), and the Netlify CLI (`npm i -g netlify-cli`).
