# Quality test

`npm run quality -- <label>` runs the app's real pipeline (Claude, then Undetectable AI, then Claude's review) for a set of jobs and scores the text after each step. Use it before and after changing a prompt, model or humanizer setting.

It calls the real APIs with the keys in `.env`, so it costs a little: about 60 Undetectable AI credits per job, plus Claude tokens. `--reuse <label>` takes the drafts and humanized texts of an earlier run, so only the review runs again and no Undetectable AI credits are used. Run it without a label to see all options.

- **Jobs:** six made-up ones in `scripts/quality/cases.ts`, each with something that has gone wrong before. `--local` adds the jobs of drafts saved in `.data/` on your computer.
- **Scores:** Claude reads each text as a hiring manager and gives 1 to 5 for clarity (makes sense on first reading), accuracy (true to the resume and job), fit (speaks to this job and follows its instructions) and natural (reads like a person wrote it). It also lists problems; serious ones could cost the interview.
- **Wording:** how much of Claude's wording is in the text before and after the review, and how many of Undetectable's sentences it left alone. A review that puts Claude's own sentences back would score well, but undo the humanizing.
- **Side by side:** `--versus <label>` shows Claude the texts of two runs in pairs, without saying which is which and in both orders, and counts how often the new one is better. Use it for changes the scores are too coarse to show.
- **Drafts only:** `--drafts-only --times 2` writes every draft twice and doesn't humanize, for changes to the first prompt.
- **Humanizer settings:** `--drafts <label>` takes only the Claude drafts of an earlier run and humanizes them again, with `--strength` and `--humanizer` to choose the setting. Adding `--no-review --no-judge` needs no Claude at all: it writes Undetectable's texts and counts the numbers and technical names it lost or made up.
- **AI detector:** `--detect` runs Undetectable's own detector on every text, for about 6 credits each. It is meant for 200 words or more and a body has about 60, so look at how many texts it flags, not at one score.
- **Results:** `.data/quality/<label>.md`, not committed, since they can hold a real resume.

The scores come from one reading by a model, so treat a difference under about 0.3 as noise and read the texts too.

## Results

Eight jobs each: the six made-up ones and two saved ones. "Final" is what the applicant sees.

### 1. Baseline, 2026-12-29

| Text               | Clarity | Accuracy | Fit  | Natural | Serious problems | Words |
| ------------------ | ------- | -------- | ---- | ------- | ---------------- | ----- |
| Claude's draft     | 4.25    | 4.25     | 3.13 | 4.00    | 5                | 58    |
| After Undetectable | 2.25    | 2.63     | 2.13 | 2.25    | 24               | 73    |
| Final, after check | 3.63    | 4.00     | 2.50 | 3.13    | 9                | 65    |

- Undetectable does most of the damage: it invents work the applicant never did, breaks sentences and drops required opening words.
- The check repairs much of it, but it missed a hard-to-follow sentence, wrote a broken one itself, and didn't restore either required opening.
- Claude's own drafts are weakest on fit: they stretch for a link to the job and leave out stronger evidence.

### 2. Review with the resume and the job, 2026-12-29

The same drafts and Undetectable texts as in the baseline, so only the last step differs.

| Text                | Clarity | Accuracy | Fit  | Natural | Serious problems | Words |
| ------------------- | ------- | -------- | ---- | ------- | ---------------- | ----- |
| Claude's draft      | 4.25    | 4.25     | 3.13 | 4.00    | 5                | 58    |
| After Undetectable  | 2.25    | 2.63     | 2.13 | 2.25    | 24               | 73    |
| Final, old check    | 3.63    | 4.00     | 2.50 | 3.13    | 9                | 65    |
| Final, after review | 4.13    | 4.13     | 2.75 | 3.38    | 7                | 61    |

- The final text is now about as clear and as accurate as Claude's own draft. Both required openings are back, and work the applicant never did is gone.
- Nearly all serious problems left are about what the draft chose to say, which the review doesn't change.
- 29% of the wording is shared with Claude's draft (34% with the old check, 6% straight from Undetectable). The first version of the review shared 54%: it put Claude's sentences back, so it now has to start from Undetectable's sentence.
- Few of Undetectable's sentences survive untouched (18%), because most of them had something wrong. Settings that garble less are step 4.

### 3. Better first drafts, 2026-12-30: final wording not measured

Claude's drafts only, every job written twice (16 texts), without humanizing.

| Text                            | Clarity | Accuracy | Fit  | Natural | Serious problems | Words |
| ------------------------------- | ------- | -------- | ---- | ------- | ---------------- | ----- |
| Old prompt                      | 4.19    | 4.25     | 3.25 | 4.06    | 10               | 59    |
| New prompt, first version       | 4.13    | 4.31     | 3.31 | 4.00    | 9                | 63    |
| New prompt, as it is in the app | -       | -        | -    | -       | -                | -     |

- The scores can't tell the first version from the old prompt: every difference is within the noise.
- Read side by side, the first version chose more relevant evidence (a required licence, the email a job asked about), but packed too much into a sentence and repeated phrases from the prompt. The version in the app limits a sentence to 25 words and drops those phrases.
- That version hasn't been tried with real drafts, because the Claude API account ran out of credits. To measure it: `npm run quality -- 3b-prompt --local --drafts-only --times 2 --versus 3-old-prompt`.

### 4. Humanizer settings, 2026-12-30

The baseline's Claude drafts for the six made-up jobs, humanized with each setting. The Claude API account had no credits, so instead of the usual scores the assistant that built this read all 24 texts, shuffled and without knowing the setting, and scored them from 1 to 5. A bad sentence is one that makes no sense or says something untrue.

| Undetectable setting                   | Clarity | Truth | Bad sentences | Taken for AI | Wording shared with the draft |
| -------------------------------------- | ------- | ----- | ------------- | ------------ | ----------------------------- |
| Stealth (`v11`), Balanced: old default | 2.67    | 2.67  | 9             | 0 of 6       | 7%                            |
| Stealth (`v11`), Quality               | 3.00    | 2.33  | 9             | 0 of 6       | 4%                            |
| Basic (`v2`), Balanced                 | 3.00    | 3.33  | 5             | 0 of 6       | 11%                           |
| Basic (`v2`), Quality: new default     | 3.67    | 3.83  | 2             | 0 of 6       | 13%                           |

- The model matters most: `v2` wrote 7 bad sentences in 12 texts, `v11` 18. `v11` also invented the worst claims, such as phone calls a nurse never made.
- Strength is less certain. Quality helped `v2` and did nothing for `v11`, with only six texts each. The detector passed it with both, so every mode uses it.
- `v11sr` (the Undetectable mode) wasn't tested.

The detector also showed something the scores don't: Claude's corrections bring AI wording back.

| Text (Stealth, Balanced)  | Taken for AI | Average AI score |
| ------------------------- | ------------ | ---------------- |
| Claude's draft            | 5 of 6       | 71               |
| After Undetectable        | 0 of 6       | 9                |
| Final, with the old check | 3 of 6       | 44               |
| Final, with the review    | 4 of 6       | 55               |

- The review and the old check don't differ clearly here. With two or three sentences of a three-sentence body rewritten, much of the text is Claude's again.
- The new default should leave the review less to rewrite. That is a guess until it is measured with Claude: `npm run quality -- 4-final --detect --versus 2-review`.
- Claude's effort (medium or low) and model (Opus 5.6) haven't been tested, so they are unchanged.
