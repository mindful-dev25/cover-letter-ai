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
npm install
cp .env.example .env.local   # then fill in the values
npm run dev                  # http://localhost:3000
```

From Phase 1 on, use `netlify dev` instead of `npm run dev` so the app can use a local Netlify Blobs store.

## Scripts

| Command                           | What it does                                                          |
| --------------------------------- | --------------------------------------------------------------------- |
| `npm run dev`                     | Start the dev server                                                  |
| `npm run build`                   | Production build                                                      |
| `npm run lint`                    | ESLint                                                                |
| `npm run typecheck`               | TypeScript check                                                      |
| `npm run format` / `format:check` | Prettier write / check                                                |
| `npm test`                        | Unit tests (Vitest)                                                   |
| `npm run test:e2e`                | End-to-end tests (Playwright; starts its own dev server on port 3100) |
| `npm run check`                   | Lint, typecheck, format check and unit tests                          |

First-time Playwright setup: `npx playwright install chromium`.

## Environment variables

See [.env.example](.env.example). In production, set them in Netlify under **Site configuration → Environment variables**.

| Name                    | Secret | Purpose                                            |
| ----------------------- | ------ | -------------------------------------------------- |
| `APP_PASSWORD`          | yes    | Login password                                     |
| `SESSION_SECRET`        | yes    | Signs the session cookie (≥ 32 random bytes)       |
| `ANTHROPIC_API_KEY`     | yes    | Claude API                                         |
| `UNDETECTABLE_API_KEY`  | yes    | Undetectable AI API                                |
| `DAILY_DRAFT_LIMIT`     | no     | New drafts per IP per 24 h (default 3)             |
| `STORAGE_DRIVER`        | no     | `blobs` (default), `memory` or `file` (tests only) |
| `UNDETECTABLE_BASE_URL` | no     | Defaults to `https://humanize.undetectable.ai`     |

## Deploying to Netlify

1. Push this repository to GitHub, GitLab or Bitbucket.
2. In Netlify: **Add new project → Import an existing project**, pick the repository. Build settings come from `netlify.toml`.
3. Add the environment variables above.
4. Deploy. Every push to `main` deploys to production; other branches and pull requests get preview deploys.
