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
- **Password:** with no `APP_PASSWORD`, there is no login at all, locally **and on Netlify**: anyone who can open the app can use it and spend your API credits. The server logs a warning at startup. Changing `APP_PASSWORD` logs out every existing session.
- **Session secret:** with no `SESSION_SECRET`, a random secret is generated on first login and saved in storage (key `session-secret` in the `auth` store), so every server instance uses the same one.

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

## Environment variables

See [.env.example](.env.example). In production, set them in Netlify under **Site configuration → Environment variables**.

| Name                    | Secret | Purpose                                                                                    |
| ----------------------- | ------ | ------------------------------------------------------------------------------------------ |
| `APP_PASSWORD`          | yes    | Login password. Optional: empty means no login (open to anyone)                            |
| `SESSION_SECRET`        | yes    | Signs the session cookie (≥ 32 characters). Optional: generated and stored if empty        |
| `ANTHROPIC_API_KEY`     | yes    | Claude API                                                                                 |
| `UNDETECTABLE_API_KEY`  | yes    | Undetectable AI API. Without it, drafts still work but humanizing shows an error           |
| `DAILY_DRAFT_LIMIT`     | no     | New drafts per IP per rolling 24 h (default 3). Revisions, edits and downloads don't count |
| `STORAGE_DRIVER`        | no     | Optional. Default: `file` locally, `blobs` on Netlify. `memory` is for tests               |
| `UNDETECTABLE_BASE_URL` | no     | Defaults to `https://humanize.undetectable.ai`                                             |

## Deploying to Netlify

1. Push this repository to GitHub, GitLab or Bitbucket.
2. In Netlify: **Add new project → Import an existing project**, pick the repository. Build settings come from `netlify.toml`.
3. Add the environment variables above.
4. Deploy. Every push to `main` deploys to production; other branches and pull requests get preview deploys.
