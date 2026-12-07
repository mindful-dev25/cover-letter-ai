# Cover Letter AI

A personal web app that writes short, tailored cover letters and job-application emails from your resumes with Claude, optionally humanized with Undetectable AI.

- What it does: [requirements.md](requirements.md)
- How it's being built: [plan.md](plan.md)

## Requirements

- Node.js 24 or newer (Netlify builds with Node 24, set in `netlify.toml`)
- npm
- [Netlify CLI](https://docs.netlify.com/cli/get-started/) (`npm i -g netlify-cli`) for local Netlify Blobs from Phase 1 on

## Local development

```bash
npm install                  # also copies the PDF.js worker to public/
cp .env.example .env.local   # then fill in the values
npm run dev                  # http://localhost:3000
```

Every setting except the API keys is optional:

- **Storage:** with no `STORAGE_DRIVER`, data is kept as JSON files in `.data/` (git-ignored) locally, and in Netlify Blobs on Netlify or under `netlify dev`.
- **Password:** logging in is optional. With the password you are the owner: your own resumes and drafts, and no daily limit. Anyone else uses the app as a **guest**, with their own separate resumes and drafts in their browser and `DAILY_DRAFT_LIMIT` new drafts and revisions a day. With no `APP_PASSWORD`, nobody can log in and everyone is a guest, locally **and on Netlify**; the server logs a warning at startup. Guests still spend your API credits, within their limit. Changing `APP_PASSWORD` logs out every existing session.
- **Session secret:** with no `SESSION_SECRET`, a random secret is generated on first login and saved in storage (key `session-secret` in the `auth` store), so every server instance uses the same one.

### With Netlify Blobs (`netlify dev`)

To run the app the way Netlify runs it, with a local Netlify Blobs store instead of `.data/`:

```bash
netlify link     # once: connect this folder to your Netlify site (or `netlify init` for a new one)
netlify dev      # http://localhost:8888, with your site's environment variables and local Blobs
```

`netlify dev` reads `.env.local` too. Data stored this way stays on your computer; it is separate from the live site's data.

Resumes are read in the browser: only the extracted text and the file name are sent to the server and stored; the PDF itself is never uploaded. Scanned PDFs (images with no text layer) can't be read. Test PDFs are in `tests/fixtures/` (run `node tests/fixtures/generate-pdfs.mjs` to rebuild them).

## Scripts

| Command                           | What it does                                                                                                                                                       |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm run dev`                     | Start the dev server                                                                                                                                               |
| `npm run build`                   | Production build                                                                                                                                                   |
| `npm run lint`                    | ESLint                                                                                                                                                             |
| `npm run typecheck`               | TypeScript check                                                                                                                                                   |
| `npm run format` / `format:check` | Prettier write / check                                                                                                                                             |
| `npm test`                        | Unit tests (Vitest)                                                                                                                                                |
| `npm run test:e2e`                | End-to-end tests (Playwright; builds the app and serves it on ports 3100 and 3101, with fake Claude and Undetectable AI APIs on port 3199, so no credits are used) |
| `npm run check`                   | Lint, typecheck, format check and unit tests                                                                                                                       |

First-time Playwright setup: `npx playwright install chromium`.

The end-to-end tests also check accessibility with axe on every page and dialog, keyboard use and visible focus, the layout at 375 px and 1280 px, the security headers, and that nothing breaks the Content Security Policy.

## Environment variables

See [.env.example](.env.example). In production, set them in Netlify under **Site configuration → Environment variables**.

| Name                    | Secret | Purpose                                                                                 |
| ----------------------- | ------ | --------------------------------------------------------------------------------------- |
| `APP_PASSWORD`          | yes    | Owner password (unlimited use). Optional: empty means nobody can log in, all are guests |
| `SESSION_SECRET`        | yes    | Signs the session cookie (≥ 32 characters). Optional: generated and stored if empty     |
| `ANTHROPIC_API_KEY`     | yes    | Claude API                                                                              |
| `UNDETECTABLE_API_KEY`  | yes    | Undetectable AI API. Without it, drafts still work but humanizing shows an error        |
| `DAILY_DRAFT_LIMIT`     | no     | Guests' new drafts + revisions per IP per rolling 24 h (default 6). Owner: no limit     |
| `STORAGE_DRIVER`        | no     | Optional. Default: `file` locally, `blobs` on Netlify. `memory` is for tests            |
| `UNDETECTABLE_BASE_URL` | no     | Defaults to `https://humanize.undetectable.ai`                                          |

### Changing the daily draft limit

Set `DAILY_DRAFT_LIMIT` (for example `5`) under **Site configuration → Environment variables**, then redeploy (**Deploys → Trigger deploy → Deploy site**): Netlify applies changed variables only to new deploys. Drafts and revisions already made in the last 24 hours keep counting against the new limit. The limit applies to guests only; the owner (logged in) has none. Humanizing, edits and downloads never count. The Settings page shows the limit in use.

## Deploying to Netlify

1. Push this repository to GitHub, GitLab or Bitbucket.
2. In Netlify: **Add new project → Import an existing project**, pick the repository. Build settings come from `netlify.toml`.
3. Add the environment variables above.
4. Deploy. Every push to `main` deploys to production; other branches and pull requests get preview deploys.

The site runs on Netlify's free plan (NFR-9). If it ever stops responding near the end of a month, check **Usage** in the Netlify dashboard: the free plan pauses a site that uses up its monthly credits.

## Checking a deploy

Do this after the first deploy and after big changes. It spends a little Claude and Undetectable AI credit.

1. **Real APIs.** Generate one draft with the humanizer on. This confirms the live Claude and Undetectable AI APIs accept the app's requests (the automated tests only use fake APIs).
2. **Timings (NFR-4).** In the browser's developer tools (**Network** tab), the `generate` request should take about 15 seconds or less, and humanizing (the `humanize` request plus the `humanize/…` checks every 5 seconds) usually under 60 seconds. Try a few drafts, as the first request after a quiet period is slower.
3. **Acceptance criteria** ([requirements.md §10](requirements.md#10-acceptance-criteria-summary)) on the live site:
   - upload 3 PDFs at once and set each one's name and portfolio URL;
   - an email: subject, "Hi …,", 2–3 sentences, the portfolio line, "Thank you," and the name;
   - a cover letter: no subject, the portfolio line at the end;
   - humanizing changes only the body, and the Claude original is one click away;
   - feedback makes a new version (humanized again when the switch is on);
   - a hand edit is saved as a version, still there after a reload;
   - **Download PDF**: the file name, readable text and a clickable link;
   - in a private window you're a guest: none of your resumes or drafts show, and Settings hides the keys and credits;
   - in Netlify under **Blobs**, the stores hold resume text and file names but no PDF files;
   - as a guest, a 7th draft or revision in 24 hours is refused with the time the next one is available; logged in, there's no limit.

## Security and privacy

- **What leaves the server:** resume text and job descriptions go only to Anthropic, and the letter body only to Undetectable AI. PDFs never leave the browser. There are no analytics or trackers.
- **Secrets** live only in Netlify's environment variables. The Settings page shows whether each key is set, never its value.
- **Logs** record what failed and where, never request contents: no resume text, job descriptions, letters or keys (`lib/log.ts`).
- **Headers** (`lib/securityHeaders.ts`, applied in `next.config.ts`): a Content Security Policy that only allows this site, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` and a strict `Referrer-Policy`.
- **Errors:** every API failure answers with `{ error, message }` and a readable message, and the page keeps what you typed.

## Troubleshooting

| What you see                                                 | What to do                                                                                                                             |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| "The server isn't set up correctly"                          | An environment variable has an invalid value (for example `STORAGE_DRIVER`). The Netlify function log names it. Fix it, then redeploy. |
| "The Claude API key is not set" / "Humanizing is not set up" | Set `ANTHROPIC_API_KEY` or `UNDETECTABLE_API_KEY` in Netlify, then redeploy. **Settings** shows which keys the site sees.              |
| "Netlify Blobs is not available" locally                     | Use `netlify dev`, or leave `STORAGE_DRIVER` empty to use files in `.data/`.                                                           |
| Logged out after changing `APP_PASSWORD`                     | Expected: changing the password ends every session.                                                                                    |
| Humanizing says the account is "out of credits"              | Top up your Undetectable AI account; **Settings** shows the balance. The Claude draft is still there.                                  |
