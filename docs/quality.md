# Quality test

`npm run quality -- <label>` runs the app's real pipeline (Claude, then Undetectable AI, then Claude's check) for a set of jobs and scores the text after each step. Use it before and after changing a prompt, model or humanizer setting.

It calls the real APIs with the keys in `.env`, so it costs a little: about 60 Undetectable AI credits per job, plus Claude tokens. `--reuse <label>` takes the drafts and humanized texts of an earlier run, so only the check runs again and no Undetectable AI credits are used. Run it without a label to see all options.

- **Jobs:** six made-up ones in `scripts/quality/cases.ts`, each with something that has gone wrong before. `--local` adds the jobs of drafts saved in `.data/` on your computer.
- **Scores:** Claude reads each text as a hiring manager and gives 1 to 5 for clarity (makes sense on first reading), accuracy (true to the resume and job), fit (speaks to this job and follows its instructions) and natural (reads like a person wrote it). It also lists problems; serious ones could cost the interview.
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
