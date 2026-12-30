# Cover Letter AI

A personal web app that writes short, tailored cover letters and job-application emails from your resumes with Claude, optionally humanized with Undetectable AI.

![The Generator with a humanized email](docs/screenshots/generator-result.png)

- How to use it: [the guide below](#how-to-use-the-app)
- What it does: [requirements.md](requirements.md)
- How it's being built: [plan.md](plan.md)

## How to use the app

The usual path: upload your resume once, then for each job paste the description, generate a letter or email, adjust it, answer the application's questions and download or copy the result.

1. [Log in, or continue as a guest](#1-log-in-or-continue-as-a-guest)
2. [Add your resumes](#2-add-your-resumes)
3. [Generate a letter or email](#3-generate-a-letter-or-email)
4. [Read, edit and export the result](#4-read-edit-and-export-the-result)
5. [Ask for changes with feedback](#5-ask-for-changes-with-feedback)
6. [Go back to an earlier version](#6-go-back-to-an-earlier-version)
7. [Answer the application questions](#7-answer-the-application-questions)
8. [Find past drafts in History](#8-find-past-drafts-in-history)
9. [Check credits and set defaults in Settings](#9-check-credits-and-set-defaults-in-settings)
10. [Use it on a phone](#10-use-it-on-a-phone)

The screenshots show made-up people and companies. They are taken with the fake Claude and Undetectable AI APIs used by the tests: `npm run docs:screenshots` takes them again (see [Scripts](#scripts)).

### 1. Log in, or continue as a guest

![The login page](docs/screenshots/login.png)

Open the site and choose how to use it:

- **Log in** with the owner password (the `APP_PASSWORD` environment variable). You get your own resumes and drafts and no daily limit. You stay logged in on this browser until you click **Log out** at the top right.
- **Continue as a guest** to try the app without the password. Guests get their own resumes and drafts, kept separately in their browser, and a daily limit of new drafts (6 by default, set with `DAILY_DRAFT_LIMIT`).

![The Generator as a guest, with the daily limit under the Generate button](docs/screenshots/guest-generator.png)

As a guest you see a **Guest** badge and a **Log in** button in the top bar, and the number of drafts left today next to **Generate**. Generating a draft, each feedback revision and each **Answer** click for application questions use one; editing, humanizing, copying and downloading never do. When the limit is reached, the app says when the next draft is available. If nobody has set `APP_PASSWORD`, everyone is a guest.

### 2. Add your resumes

Open **Resumes** in the top bar. You can keep several resumes, for example one for frontend jobs and one for design jobs, and pick the right one for each application.

![Two resumes uploaded, with their details filled in from the PDFs](docs/screenshots/resumes-upload.png)

1. Drag PDF files onto the upload area, or click **Choose PDF files**. You can add several at once (PDF only, up to 5 MB each).
2. The text is read in your browser; the PDF itself is never uploaded. For each file the app fills in what it found:
   - **Label**: the name shown in the resume picker, such as "Frontend". Change it to something you'll recognise.
   - **Applicant name**: used to sign the letter.
   - **Portfolio URL**: added to every letter, in a sentence that follows from the rest.
3. Check the details, open **Show extracted text** if you want to see what was read, then click **Save resume**. **Discard** drops a file you don't want.

![The saved resumes](docs/screenshots/resumes-saved.png)

Saved resumes show their name, portfolio link and upload date. **Edit** changes the label, name, portfolio URL or the extracted text; **Delete** removes the resume (drafts made with it keep their own copy of the details). Scanned PDFs (pictures of text) can't be read: export your resume as a PDF with real text instead.

### 3. Generate a letter or email

Open **Generator** (the home page).

![The Generator, filled in and ready to generate](docs/screenshots/generator-inputs.png)

1. **Resume**: pick one of your saved resumes.
2. **Job description**: paste the whole job posting (at least 100 characters). Include the hiring manager's name if the posting has one, so the greeting can use it, and any application questions, so the app can find them (see [step 7](#7-answer-the-application-questions)).
3. **Output type**:
   - **Cover letter**: "Dear …," then the body, the portfolio line and "Sincerely," with your name.
   - **Email**: a subject line, "Hi …," then the body, the portfolio line and "Thank you," with your name.
4. **Claude model** and **Effort**:
   - The list has the newest Opus, Sonnet and Haiku, and also Fable when you're logged in; guests never see or use it. It comes from Claude itself, so a new model takes the place of the older one on its own, within about an hour. The newest **Opus** (now 5.6) is the default. Sonnet and Haiku are cheaper, Fable costs more ([prices](https://platform.claude.com/docs/en/about-claude/pricing)). Some models, such as Opus 5.6 and Fable, need an Anthropic account that keeps data for 30 days. That is the standard; an account with zero data retention gets an error.
   - Effort is how much Claude thinks before it writes: **Low**, **Medium** (the default) or **High**. More effort takes longer and costs more. If a draft takes too long, pick a lower one.
   - A draft keeps its model and effort for its revisions, its answers and the review of humanized text, also after a newer model has come out.
5. **Humanize with Undetectable AI** (optional): rewrites the body so it reads less like AI text. Pick a mode:
   - **Basic** (the default): a light rewrite that stays closest to the draft. In our [tests](docs/quality.md) it garbled the fewest sentences.
   - **Stealth**: passes most AI detectors.
   - **Undetectable**: the strongest rewrite, a little slower.
6. Click **Generate**. Claude writes the draft in about 15 seconds with medium effort; humanizing then usually takes under a minute, and you can read the Claude version while you wait. Before the humanized text is shown, Claude reviews every sentence against its own draft, your resume and the job description, and rewrites only the ones that make no sense, get a fact wrong or lost something important. Rewritten sentences can read more like AI text to a detector again. If a text can't be saved, the Claude draft stays and a note says why.

The body is short: 4 or 5 warm, friendly sentences (100 words at most). It says why your experience fits the role, what you would make better at the company, and why you're excited about this job in particular. Claude first works out what the job mainly needs, which part of your resume proves you can do it, and what about the job would appeal to someone with your background. For a shorter letter, ask for it in the feedback box. If the job description tells applicants what to write, such as words to start with or a subject format, Claude follows it. After the body comes one sentence with your portfolio link. Claude writes it to follow from the last thing the letter says, and the app fills in the exact address. An email's subject is the job title, then your strongest point. Claude uses only facts from your resume, so the more concrete details it has (results, projects, tools), the better the draft. The output type, model, effort and humanizer choices are remembered for next time.

### 4. Read, edit and export the result

![The result: subject, letter and export buttons](docs/screenshots/generator-result.png)

The **Result** panel shows the company and role Claude found, the output type and model, and the draft:

- **Claude original / Humanized**: when humanizing is on, switch between the two versions of the body. Only the body is humanized; the greeting and sign-off stay as they are, and the sentence with your portfolio link changes only when it no longer fits.
- **Subject** (emails only) and **Letter**: edit them directly, then click **Save**. Your edit is saved as a new version. Under the subject are two others to choose from; click one to use it.
- Export with the buttons under the letter:

  ![The export buttons](docs/screenshots/export.png)

  - **Download PDF** saves a PDF named like `Alex Example - Acme - Senior Frontend Engineer - Email.pdf`, with a clickable portfolio link.
  - **Copy subject**, **Copy body** (emails) and **Copy all** put the text on your clipboard, ready to paste into an email or an application form.

### 5. Ask for changes with feedback

![The feedback box](docs/screenshots/feedback.png)

Under the result, type what you want changed in **Feedback**, for example "make it less formal" or "mention my React Native experience", and click **Revise**. Claude rewrites the body of the letter shown above and saves it as a new version. If humanizing is on, the revision is humanized again.

### 6. Go back to an earlier version

![The version history](docs/screenshots/versions.png)

**Version history** lists every version of the draft, newest first: **Generated**, **Humanized**, **Revised** (with the feedback you gave) and **Edited** (your own changes). **Current** marks the one shown. Click **View** to open an older version; it stays in the list, so nothing is lost.

### 7. Answer the application questions

Many job postings ask questions besides the cover letter, such as "Why do you want to work here?" or "What is your notice period?". When you generate a draft, Claude finds these questions in the job description and lists them under **Application questions**.

![Questions found in the job description, not answered yet](docs/screenshots/questions-found.png)

- **Add a question** for anything the posting didn't list, for example a question from the application form. Type it and press **Enter**: Claude answers it straight away, and the box is ready for the next one (Shift+Enter starts a new line). To ask several at once, paste them one per line; they're answered together, as one use. **Add question** adds without answering. You can reword or **Remove** any question.
- **Answer N questions** answers every unanswered question at once; **Answer** on a question answers just that one.
- Answers are short, usually two sentences and never more than 3 sentences or 60 words, and stay within any limit the question states, such as "(max 100 words)".
- With **Humanize with Undetectable AI** on (the same switch as for the letter), each answer is humanized after Claude writes it, using the same mode. Claude's answer stays in the box until Undetectable AI is done, usually under a minute.

![The questions answered, with word counts](docs/screenshots/questions-answered.png)

Claude answers in your voice using only facts from your resume, the job description and the letter. Answers are meant to be sent as they are. Questions about why you want the job, your strengths or your experience always get a real answer. For salary, start date or availability you get a friendly, open answer, such as being open to discussing pay. Only a question that asks for one fact only you know, like your exact notice period or work authorization, gets a placeholder in square brackets, such as `[your notice period]`: replace it before you send. Each answer shows its word count (against the question's limit, if it has one). Edit an answer by hand, **Rewrite** it, **Copy** it, or **Copy all answers** to get every question with its answer. Questions and answers are saved with the draft.

To change an answer without rewriting it from scratch, click **Feedback** under it, say what you want (for example "mention my mentoring work" or "make it more enthusiastic") and press **Enter** or click **Revise answer**. Claude rewrites the answer shown, including your own edits, and it's humanized again if the humanizer is on. To change every answer the same way, click **Feedback on all answers** under the questions instead, then **Revise N answers**: Claude revises them all in one go. Like **Answer**, each revision click uses one of a guest's daily drafts, however many answers it revises.

![Feedback on one answer](docs/screenshots/answer-feedback.png)

A humanized answer says **Humanized by Undetectable AI**; **Use Claude's answer** switches back, and **Humanize** sends it again. Some answers stay as Claude wrote them, with a note saying why:

- answers under 50 characters, which Undetectable AI doesn't accept;
- answers that were still wrong after Claude's review, for example with a `[placeholder]` missing or over the length the question allows.

Humanizing answers uses Undetectable AI credits for every answer, just like the letter.

### 8. Find past drafts in History

![History, with one saved draft](docs/screenshots/history.png)

**History** lists every draft, newest first, with its company and role, output type, resume and dates. Type in **Search by company or role** to filter the list. Click a draft to open it in the Generator, where you can keep revising, editing, answering questions and downloading. **Delete** removes a draft for good (the app asks first).

### 9. Check credits and set defaults in Settings

![Settings](docs/screenshots/settings.png)

- **Drafts today**: your daily limit and how much of it is left (logged in: unlimited).
- **Undetectable AI credits**: the humanizer balance, with **Refresh** (logged in only).
- **API keys**: whether each key is set on the server. Keys are never shown or entered here; set them as environment variables (see [Environment variables](#environment-variables)).
- **Defaults**: the output type, Claude model, effort and humanizer mode the Generator starts with. They are saved in this browser.
- **Your writing voice** (optional): paste a few sentences you wrote yourself, such as an email, and Claude writes new drafts, their revisions and the answers to application questions in that style. It takes only the style, never facts. The sample is saved in this browser, sent to Claude, and kept with each draft you write with it. Humanizing rewrites the text, so less of your style is left when it's on.

### 10. Use it on a phone

![The Generator on a phone](docs/screenshots/mobile.png)

The app works on phones too: the menu moves under the title, and the inputs and the result are stacked instead of side by side.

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
- **Password:** logging in is optional. With the password you are the owner: your own resumes and drafts, and no daily limit. Anyone else uses the app as a **guest**, with their own separate resumes and drafts in their browser and `DAILY_DRAFT_LIMIT` new drafts and revisions a day. With no `APP_PASSWORD`, nobody can log in and everyone is a guest, locally **and on Netlify**; the server logs a warning at startup. Guests still spend your API credits, within their limit and without the Fable models. Changing `APP_PASSWORD` logs out every existing session.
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
| `npm run quality -- <label>`      | Score the writing of the real pipeline over a set of jobs; uses Claude and Undetectable AI credits (see [docs/quality.md](docs/quality.md))                        |
| `npm run docs:screenshots`        | Retake the README screenshots in `docs/screenshots/` (same fake APIs and test build as the end-to-end tests)                                                       |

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
2. **Timings (NFR-4).** In the browser's developer tools (**Network** tab), the `generate` request should take about 15 seconds or less, and humanizing (the `humanize` request, the `humanize/…` checks every 5 seconds and the `review` at the end) usually under 60 seconds. Try a few drafts, as the first request after a quiet period is slower.
3. **Acceptance criteria** ([requirements.md §10](requirements.md#10-acceptance-criteria-summary)) on the live site:
   - upload 3 PDFs at once and set each one's name and portfolio URL;
   - an email: subject, "Hi …,", 4 or 5 short sentences, the portfolio line, "Thank you," and the name;
   - a cover letter: no subject, the portfolio line at the end;
   - humanizing changes only the body, and the Claude original is one click away;
   - feedback makes a new version (humanized again when the switch is on);
   - application questions in the job description are listed under the letter, and **Answer** fills them in with short answers;
   - a hand edit is saved as a version, still there after a reload;
   - **Download PDF**: the file name, readable text and a clickable link;
   - in a private window you're a guest: none of your resumes or drafts show, and Settings hides the keys and credits;
   - in Netlify under **Blobs**, the stores hold resume text and file names but no PDF files;
   - as a guest, a 7th draft or revision in 24 hours is refused with the time the next one is available; logged in, there's no limit.

## Security and privacy

- **What leaves the server:** resume text, job descriptions and your writing sample go only to Anthropic, and the letter body and application answers only to Undetectable AI. PDFs never leave the browser. There are no analytics or trackers.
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
| "The humanized text couldn't be reviewed"                    | Click **Retry review**. The humanized text is kept, so this uses no Undetectable AI credits.                                           |
| Humanizing says the account is "out of credits"              | Top up your Undetectable AI account; **Settings** shows the balance. The Claude draft is still there.                                  |
