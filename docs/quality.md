# Quality test

`npm run quality -- <label>` runs the app's real pipeline (Claude, then Undetectable AI, then Claude's review) for a set of jobs and scores the text after each step. Use it before and after changing a prompt, model or humanizer setting.

It calls the real APIs with the keys in `.env`, so it costs a little: about 90 Undetectable AI credits per job (one per word), plus Claude tokens. `--reuse <label>` takes the drafts and humanized texts of an earlier run, so only the review runs again and no Undetectable AI credits are used. Run it without a label to see all options.

- **Jobs:** six made-up ones in `scripts/quality/cases.ts`, each with something that has gone wrong before. `--local` adds the jobs of drafts saved in `.data/` on your computer.
- **Scores:** Claude reads each text as a hiring manager and gives 1 to 5 for clarity (makes sense on first reading), accuracy (true to the resume and job), fit (speaks to this job and follows its instructions) and natural (reads like a person wrote it). It also lists problems; serious ones could cost the interview.
- **Wording:** how much of Claude's wording is in the text before and after the review, and how many of Undetectable's sentences it left alone. A review that puts Claude's own sentences back would score well, but undo the humanizing.
- **Side by side:** `--versus <label>` shows Claude the texts of two runs in pairs, without saying which is which and in both orders, and counts how often the new one is better. Use it for changes the scores are too coarse to show. Compare a setting with a second run of itself too: 16 drafts can win or lose by 4 to 8 through luck alone.
- **Claude's settings:** `--model` and `--effort` choose what writes and reviews. `--judge` chooses who compares for `--versus`. `--max-words` tries another length limit for the humanized text. Time and cost per draft and review are in the summary.
- **Drafts only:** `--drafts-only --times 2` writes every draft twice and doesn't humanize, for changes to the first prompt.
- **Humanizer settings:** `--drafts <label>` takes only the Claude drafts of an earlier run and humanizes them again, with `--strength` and `--humanizer` to choose the setting. Adding `--no-review --no-judge` needs no Claude at all: it writes Undetectable's texts and counts the numbers and technical names it lost or made up.
- **AI detector:** `--detect` runs Undetectable's own detector on every text, for about 9 credits each. It is meant for 200 words or more and a body has about 90, so look at how many texts it flags, not at one score.
- **Results:** `.data/quality/<label>.md`, not committed, since they can hold a real resume.

The scores come from one reading by a model, so treat a difference under about 0.35 as noise and read the texts too.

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

### 3. Better first drafts, 2026-12-30

Claude's drafts only, all eight jobs written twice (16 texts), without humanizing.

| Text                            | Clarity | Accuracy | Fit  | Natural | Serious problems | Words |
| ------------------------------- | ------- | -------- | ---- | ------- | ---------------- | ----- |
| Old prompt                      | 4.19    | 4.25     | 3.25 | 4.06    | 10               | 59    |
| New prompt, first version       | 4.13    | 4.31     | 3.31 | 4.00    | 9                | 63    |
| New prompt, as it is in the app | 4.31    | 4.31     | 3.50 | 4.13    | 6                | 59    |

The scores are close to the noise, so the new and the old drafts were also compared side by side, without saying which was which:

| Question                                               | New better | Old better | Same |
| ------------------------------------------------------ | ---------- | ---------- | ---- |
| Easier to follow on first reading                      | 12         | 0          | 4    |
| Better shows the applicant can do this job, truthfully | 11         | 1          | 4    |
| Sounds more like a capable person wrote it             | 9          | 4          | 3    |
| Which applicant would you rather call                  | 13         | 1          | 2    |

- A second batch of 16 new drafts, written for step 6, was preferred 12 times and the old ones 2 times (14 to 2 with Opus 5.6 as the judge), so luck does not explain it.
- The new drafts use evidence the job asks for (a required licence, the email a job asked about) and end on something the applicant would do, instead of a comparison such as "a close cousin of that".
- Every required opening and subject format was followed.
- Still weak: 14 of 16 drafts end with "I'd enjoy", 9 of 48 sentences are longer than the 25 words asked for, and the serious problems left are mostly missing evidence, which three sentences can't always hold.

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
- Claude's effort and model are step 6.

### 5. Everything together, 2026-12-30

First only the humanizer setting: the same six Claude drafts, humanized with the old and the new default, then reviewed.

| After the review        | Clarity | Accuracy | Fit  | Natural | Serious problems | Undetectable's sentences kept | Taken for AI |
| ----------------------- | ------- | -------- | ---- | ------- | ---------------- | ----------------------------- | ------------ |
| Stealth, Balanced (old) | 4.00    | 4.00     | 2.67 | 3.33    | 6                | 19%                           | 4 of 6       |
| Basic, Quality (new)    | 3.67    | 4.17     | 3.00 | 3.67    | 5                | 47%                           | 4 of 6       |

- Straight from Undetectable, the new default is better on every score except fit, which is the same (clarity 3.00 instead of 2.33, 13 serious problems instead of 18), so the review leaves more than twice as many sentences alone.
- After the review the two are about equally good: the new one was preferred 4 times, the old one 2 times.
- It did not help against the detector, as we had hoped in step 4.

Then the whole app as it is now, with new drafts, against step 2. All eight jobs:

| Text               | Clarity | Accuracy | Fit  | Natural | Serious problems | Words | Taken for AI   |
| ------------------ | ------- | -------- | ---- | ------- | ---------------- | ----- | -------------- |
| Claude's draft     | 4.13    | 4.50     | 3.25 | 4.00    | 2                | 61    | 6 of 8         |
| After Undetectable | 3.38    | 3.88     | 2.63 | 3.25    | 9                | 72    | 0 of 8         |
| Final              | 3.88    | 4.38     | 3.25 | 3.88    | 5                | 63    | 6 of 8         |
| Final in step 2    | 4.13    | 4.13     | 2.75 | 3.38    | 7                | 61    | not run on all |

- Side by side, the new final text was preferred 6 times and the old one 2 times. It fits the job better and reads more naturally; clarity is no better. With eight jobs this is a good sign, not proof: in step 6 the same setting differed from itself by 4 to 8.
- Humanizing still costs a little quality: the final text is close to Claude's draft, not better.
- **The final text is mostly taken for AI again** (on the six made-up jobs 4 of 6, as in step 2). Undetectable's text passes, the reviewed one doesn't.
- 10 of the 17 corrected sentences were rewritten only because the text was over 60 words: Undetectable makes a text about 18% longer, and Claude's draft already uses the whole limit. Allowing humanized texts a few words more, or cutting in the draft instead, would leave more of its sentences alone. Step 7 tried the first: it did not help.
- Times: 6 s for the draft, 7 s for humanizing and 6 s for the review on average.

The same drafts scored twice differed by up to 0.33, so read smaller differences as equal.

### 6. Claude's effort and model, 2026-12-30

**Result: nothing changes.** Opus 5.5 with low effort stays the default.

_Later that day the app got dropdowns for the effort and for the newest models only. Medium effort and Opus 5.6 are the defaults by choice, not because of these results. `npm run quality` uses them too, so add `--effort low --model claude-opus-5-5` to compare with the runs above._

Drafts: 16 per setting, compared side by side with two batches of the current setting. Each cell is how often the applicant was preferred (this setting, then the current one; the rest were equal), judged by Opus 5.5 and by Opus 5.6.

| Setting                          | Against batch 1  | Against batch 2 | Seconds, average (slowest) | Cost per draft |
| -------------------------------- | ---------------- | --------------- | -------------------------- | -------------- |
| Opus 5.5, low (current), batch 2 | 4 to 8, 3 to 9   |                 | 7 (12)                     | 2.9 cents      |
| Opus 5.5, medium                 | 3 to 8, 6 to 8   | 6 to 8, 6 to 9  | 15 (24)                    | 5.0 cents      |
| Opus 5.6, low                    | 2 to 13, 2 to 11 | 6 to 9, 5 to 9  | 5 (8)                      | 2.7 cents      |
| Opus 5.6, medium                 | 2 to 11, 3 to 12 | 5 to 8, 6 to 8  | 6 (20)                     | 3.1 cents      |

- The current setting lost to its own first batch, so batch 1 was a lucky one, and only clear and repeated differences count.
- Medium effort is no better and takes twice as long, over the 15 seconds a draft should take. It does keep every sentence within 25 words.
- Opus 5.6 was preferred less often in all eight comparisons, by both judges. Its drafts are shorter (55 words) and leave out evidence, such as the nurses an applicant trained. It was usually judged to sound more like a person, so it is worth another try if the prompt changes.

Reviews: the eight humanized texts of step 5's full run, reviewed again. "Easier to follow" and "preferred" compare the final text with that run's.

| Setting                 | Easier to follow | Preferred | Claude's wording in the final text | Taken for AI | Seconds, average (slowest) | Cost      |
| ----------------------- | ---------------- | --------- | ---------------------------------- | ------------ | -------------------------- | --------- |
| Opus 5.5, low (current) | 1 to 0           | 1 to 0    | 34%                                | 6 of 8       | 8 (16)                     | 3.4 cents |
| Opus 5.5, medium        | 5 to 1           | 1 to 1    | 29%                                | 6 of 8       | 13 (24)                    | 4.4 cents |
| Opus 5.6, low           | 3 to 2           | 2 to 3    | 22%                                | 6 of 8       | 13 (21)                    | 4.2 cents |
| Opus 5.6, medium        | 4 to 1           | 2 to 1    | 21%                                | 6 of 8       | 13 (21)                    | 4.3 cents |

The wording, time and cost of the Opus 5.5 rows are averages of four runs; everything else is one run.

- The text is no better with medium effort. Three runs of each Opus 5.5 setting compared directly, 24 pairs: medium preferred 5 times, low 3 times, equal 16 times. It takes about 6 seconds more on every review, so low stays.
- **Corrected in step 7:** this step first said that low effort needed a second attempt for 9 of 32 reviews and failed once, and medium never. That came from the test script, which held every text to 60 words. The app lets a text be as long as the draft that was sent, and five of these eight drafts are over 60 words. With the app's rule, low effort needed a second attempt for 1 of 28 reviews and none failed.
- No setting gets the final text past the detector, not even the ones that put back the least of Claude's wording.
- Opus 5.6 would also need the account to keep data for 30 days.

### 7. Up to 70 words after humanizing, 2026-12-30

**Result: dropped.** Humanized letters keep the limit of 60 words, or the length of the draft when that is longer.

The 14 humanized texts of step 5, reviewed twice with each limit. The detector ran on the first round.

| Limit | Words, average | Sentences corrected for length | Taken for AI | Detector, average | Second attempts | Seconds |
| ----- | -------------- | ------------------------------ | ------------ | ----------------- | --------------- | ------- |
| 60    | 63             | 18                             | 8 of 14      | 51                | 1 of 28         | 5.5     |
| 70    | 66             | 6                              | 7 of 14      | 52                | 0 of 28         | 4.8     |

- Two thirds of the corrections for length disappear, but the detector's answer doesn't change. Only one text changed sides, with 51 against 26.
- Side by side the longer text was preferred 2 times and the shorter one 7 times; 19 were equal. It is also less easy to follow (3 to 9), because more of Undetectable's filler stays.
- So corrections for length were not the reason that final texts are taken for AI, as step 5 suspected.
- What does go with it, in all 77 different final texts scored so far: mostly the job. Of the eight jobs, four were always taken for AI, one never and one once. Also the opening: where the review kept Undetectable's first sentence, 3 of 11 texts were taken for AI, and where it rewrote it 47 of 66. That is a lead, not proof, because for those four jobs it always rewrote it.

### 8. A portfolio link that fits the letter, 2026-12-30

**Result: Claude writes the sentence around the link.** Until now every letter ended with "You can see my work at …", whatever came before it.

Opus 5.6 with medium effort, the eight jobs, read by hand. It cost about $1.50 of Claude and no Undetectable AI credits.

- **First wording, "pick up from the last sentence":** all eight lines were tied to the letter, but half of them forced it, such as "Before we get to the tables, you can see some of my work at …".
- **Second wording, in use:** the usual step is an offer to see more before the two talk, and a forced bridge is one of the examples of what not to do. All eight read on naturally, such as "There's more of my engineering work at …, if you'd like a look before we talk." None claims that a certain project is on the site. No draft needed a second attempt.
- **After humanizing:** eight humanized texts of step 5, reviewed with the old fixed line and with a good new one. The review rewrote the old line 8 of 8 times and left the new one alone 8 of 8 times.
- **Revisions:** three, one each. The line stayed when the feedback was about something else, also one in the applicant's own words, and when the feedback asked to remove the link.
- The lines are alike from letter to letter. That is fine, since each goes to a different employer.

### 9. A longer letter that says why, 2026-12-30

**Result: 4 or 5 sentences instead of 3, about 80 words and 100 at most.** The user asked for letters and emails that say why the applicant is excited about this position, why their experience matches it and what impact they can make. Three sentences had no room for that.

Opus 5.6 with medium effort, the eight jobs, read by hand and not scored. It cost about $1 of Claude and no Undetectable AI credits. Before the body, Claude now also notes the impact and what about the job would excite this applicant (`impact` and `draw`).

| Version                                | Words, average | Seconds, average (slowest) | Cost per draft | Second attempts |
| -------------------------------------- | -------------- | -------------------------- | -------------- | --------------- |
| Aiming for 85 words                    | 95             | 14 (28)                    | 5.0 cents      | 0 of 8          |
| Aiming for 80 words, past work limited | 91             | 12 (23)                    | 4.4 cents      | 0 of 8          |

- **First version:** two of the eight drafts listed three achievements in a row, which left little room for the job. Past work may now take two sentences at most.
- **Second version, in use:** every draft says what the applicant would do for the company and why this job excites them, such as "What excites me most is hearing how people are doing once they're home, because in the ICU my part ends before then." None uses the stock phrases ("a perfect match", "make an impact").
- **Revisions:** three, one each. A 3-sentence letter from before gained only the sentence the feedback asked for, "make it shorter" gave 3 sentences, and "sound more excited" added no made-up facts.
- **Not measured:** humanizing the longer letters, which costs about half again as many credits per letter as before, and whether the detector judges them differently.
