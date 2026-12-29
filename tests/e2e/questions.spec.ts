import { expect, test, type Page } from "@playwright/test";
import {
  addResume,
  claudeRequests,
  JOB,
  resetTestData,
  startAsGuest,
  useUniqueIp,
} from "./helpers";

const QUESTION_1 = "Why do you want to work at Acme? (max 100 words)";
const QUESTION_2 = "Which project are you most proud of?";
const JOB_WITH_QUESTIONS = `${JOB}

Application questions:
- ${QUESTION_1}
- ${QUESTION_2}`;

const badge = (page: Page) => page.getByTestId("limit-badge");
const questions = (page: Page) => page.getByRole("region", { name: "Result" });
const answerFor = (page: Page, n: number) =>
  questions(page).getByLabel(`Answer to question ${n}`, { exact: true });

test.beforeEach(async ({ page, context }) => {
  await useUniqueIp(context);
  await startAsGuest(page);
  await resetTestData(page);
  await page.evaluate(() => window.localStorage.clear());
});

async function generate(page: Page, job = JOB_WITH_QUESTIONS) {
  await addResume(page);
  await page.goto("/");
  await expect(badge(page)).toHaveText("3 of 3 drafts left today");
  await page.getByLabel("Job description").fill(job);
  await page.getByRole("button", { name: "Generate", exact: true }).click();
  await expect(page.getByLabel("Letter", { exact: true })).not.toHaveValue("");
}

test("finds the job's questions, answers them and saves edits (FR-51 – FR-56)", async ({
  page,
}) => {
  await generate(page);
  const region = questions(page);
  await expect(region.getByRole("heading", { name: "Application questions" })).toBeVisible();
  await expect(region.getByLabel("Question 1", { exact: true })).toHaveValue(QUESTION_1);
  await expect(region.getByLabel("Question 2", { exact: true })).toHaveValue(QUESTION_2);
  await expect(answerFor(page, 1)).toHaveValue("");
  await expect(badge(page)).toHaveText("2 of 3 drafts left today");

  // One click answers both and uses one of today's drafts.
  await region.getByRole("button", { name: "Answer 2 questions" }).click();
  await expect(answerFor(page, 1)).toHaveValue(
    new RegExp(`^Answering "${QUESTION_1.replace("?", "").replace(/[()]/g, "\\$&")}"`),
  );
  await expect(answerFor(page, 2)).toHaveValue(/^Answering "Which project/);
  await expect(badge(page)).toHaveText("1 of 3 drafts left today");
  await expect(region.getByText(/\d+ \/ 100 words/)).toBeVisible();

  const [, answerRequest] = await claudeRequests(page);
  const prompt = (answerRequest?.body.messages as Array<{ content: string }>)[0]!.content;
  expect(prompt).toContain("<cover_letter>");
  expect(prompt).toContain(QUESTION_2);

  // Edits are saved when the field loses focus.
  await answerFor(page, 2).fill("My own words about the dashboard rebuild.");
  await answerFor(page, 2).blur();
  // An added question is answered on its own.
  await region.getByLabel("Add a question").fill("What is your notice period?");
  await region.getByRole("button", { name: "Add question" }).click();
  await expect(region.getByLabel("Question 3", { exact: true })).toHaveValue(
    "What is your notice period?",
  );
  await region.getByRole("button", { name: "Answer question 3" }).click();
  await expect(answerFor(page, 3)).toHaveValue(/^Answering "What is your notice period"/);
  await expect(badge(page)).toContainText("0 of 3 drafts left today");
  await expect(answerFor(page, 2)).toHaveValue("My own words about the dashboard rebuild.");

  await region.getByRole("button", { name: "Remove question 1" }).click();
  await expect(region.getByLabel("Question 2", { exact: true })).toHaveValue(
    "What is your notice period?",
  );

  // Everything is kept with the draft.
  await expect
    .poll(async () => {
      const list = await page.request.get("/api/drafts");
      const { drafts } = (await list.json()) as { drafts: Array<{ id: string }> };
      const draft = await page.request.get(`/api/drafts/${drafts[0]!.id}`);
      return (
        (await draft.json()).draft.questions as Array<{ question: string; answer: string }>
      ).map((q) => [q.question, q.answer.slice(0, 20)]);
    })
    .toEqual([
      [QUESTION_2, "My own words about t"],
      ["What is your notice period?", 'Answering "What is y'],
    ]);

  // With no drafts left, answering is paused.
  await expect(region.getByRole("button", { name: "Rewrite question 1" })).toBeDisabled();
});

test("revises all answers with one piece of feedback (FR-58)", async ({ page }) => {
  await generate(page);
  const region = questions(page);
  await region.getByRole("button", { name: "Answer 2 questions" }).click();
  await expect(answerFor(page, 2)).toHaveValue(/^Answering "Which project/);
  await answerFor(page, 2).fill("My own words about the dashboard rebuild.");
  await answerFor(page, 2).blur();

  await region.getByRole("button", { name: "Feedback on all answers" }).click();
  await region
    .getByLabel("Feedback on all answers", { exact: true })
    .fill("Sound more enthusiastic.");
  await region.getByRole("button", { name: "Revise 2 answers" }).click();
  await expect(answerFor(page, 1)).toHaveValue(/^Revised answer to "Why do you want/);
  await expect(answerFor(page, 2)).toHaveValue(/^Revised answer to "Which project/);
  await expect(region.getByLabel("Feedback on all answers", { exact: true })).toHaveCount(0);
  // One click is one use, and Claude saw each current answer, hand edits included.
  await expect(badge(page)).toContainText("0 of 3 drafts left today");
  const requests = await claudeRequests(page);
  const revision = (requests.at(-1)?.body.messages as Array<{ content: string }>)[0]!.content;
  expect(revision).toContain("<feedback>\nSound more enthusiastic.\n</feedback>");
  expect(revision).toContain("<current_answer>\nMy own words about the dashboard rebuild.");
  expect(revision).toContain('<current_answer>\nAnswering "Why do you want');
});

test("offers to add questions when the job lists none", async ({ page }) => {
  await generate(page, JOB);
  const region = questions(page);
  await expect(region.getByText("No questions found in the job description.")).toBeVisible();
  await expect(region.getByRole("button", { name: /^Answer \d+ question/ })).toHaveCount(0);
  await region.getByLabel("Add a question").fill("Why Acme?");
  await region.getByRole("button", { name: "Add question" }).click();
  await expect(region.getByRole("button", { name: "Answer 1 question" })).toBeEnabled();
});

test("humanizes answers when the humanizer is on, and revises one with feedback (FR-57, FR-58)", async ({
  page,
}) => {
  await addResume(page);
  await page.goto("/");
  await page.getByRole("switch", { name: "Humanize with Undetectable AI" }).click();
  await page.getByLabel("Job description").fill(JOB_WITH_QUESTIONS);
  await page.getByRole("button", { name: "Generate", exact: true }).click();
  const region = questions(page);
  const shown = region.getByRole("group", { name: "Version shown" });
  await expect(shown.getByRole("button", { name: "Humanized" })).toBeVisible({ timeout: 20_000 });

  // Claude answers first, then Undetectable AI humanizes each answer.
  await region.getByRole("button", { name: "Answer 2 questions" }).click();
  await expect(answerFor(page, 1)).toHaveValue(/^Answering "Why do you want/);
  await expect(region.getByText(/Humanizing with Undetectable AI/).first()).toBeVisible();
  await expect(answerFor(page, 1)).toHaveValue(/^Humanized answer to "Why do you want/, {
    timeout: 20_000,
  });
  await expect(answerFor(page, 2)).toHaveValue(/^Humanized answer to "Which project/);
  await expect(region.getByText("Humanized by Undetectable AI.")).toHaveCount(2);

  // Claude's own answer is one click away.
  await region.getByRole("button", { name: "Use Claude's answer to question 2" }).click();
  await expect(answerFor(page, 2)).toHaveValue(/^Answering "Which project/);
  await expect(region.getByRole("button", { name: "Humanize answer 2" })).toBeVisible();

  // Feedback rewrites the answer shown, then it is humanized again.
  await region.getByRole("button", { name: "Give feedback on answer 1" }).click();
  await region
    .getByLabel("Feedback on answer 1", { exact: true })
    .fill("Mention my mentoring work.");
  await region.getByRole("button", { name: "Revise answer" }).click();
  await expect(answerFor(page, 1)).toHaveValue(/^Revised answer to "Why do you want/);
  await expect(answerFor(page, 1)).toHaveValue(/^Humanized revised answer to "Why do you want/, {
    timeout: 20_000,
  });
  await expect(region.getByLabel("Feedback on answer 1", { exact: true })).toHaveCount(0);
  const prompts = (await claudeRequests(page)).map(
    (r) => (r.body.messages as Array<{ content: string }>)[0]!.content,
  );
  const revision = prompts.find((p) =>
    p.includes("<feedback>\nMention my mentoring work.\n</feedback>"),
  );
  expect(revision).toContain('<current_answer>\nHumanized answer to "Why do you want');
  await expect(badge(page)).toContainText("0 of 3 drafts left today");
});

const savedQuestions = async (page: Page) => {
  const list = await page.request.get("/api/drafts");
  const { drafts } = (await list.json()) as { drafts: Array<{ id: string }> };
  const draft = await page.request.get(`/api/drafts/${drafts[0]!.id}`);
  return ((await draft.json()).draft.questions as Array<{ question: string; answer: string }>).map(
    (q) => [q.question, q.answer.slice(0, 9)],
  );
};

test("asks, answers and revises from the keyboard (FR-52, FR-53, FR-58)", async ({ page }) => {
  await generate(page, JOB);
  const region = questions(page);
  const box = region.getByLabel("Add a question");

  // A pasted list is split, and Enter adds and answers all of it as one use.
  await box.fill("1. Why Acme?\n(max 50 words)\n2. What is your notice period?");
  await expect(region.getByRole("button", { name: "Add and answer 2 questions" })).toBeEnabled();
  await box.press("Enter");
  await expect(region.getByLabel("Question 1", { exact: true })).toHaveValue(
    "Why Acme? (max 50 words)",
  );
  await expect(answerFor(page, 1)).toHaveValue(/^Answering "Why Acme/);
  await expect(answerFor(page, 2)).toHaveValue(/^Answering "What is your notice period/);
  await expect(badge(page)).toHaveText("1 of 3 drafts left today");
  await expect(box).toHaveValue("");
  await expect(box).toBeFocused();

  // Shift+Enter only starts a new line.
  await box.press("Shift+Enter");
  await expect(box).toHaveValue("\n");
  await expect(region.getByRole("listitem").filter({ hasText: "Question 3" })).toHaveCount(0);
  await box.fill("");

  // The feedback box is ready to type in, and Enter sends it.
  await region.getByRole("button", { name: "Give feedback on answer 1" }).click();
  await expect(region.getByLabel("Feedback on answer 1", { exact: true })).toBeFocused();
  await page.keyboard.type("Sound warmer.");
  await page.keyboard.press("Enter");
  await expect(answerFor(page, 1)).toHaveValue(/^Revised answer to "Why Acme/);
  await expect(badge(page)).toContainText("0 of 3 drafts left today");

  // With no drafts left, Enter still adds the question, unanswered.
  await box.fill("Why now?");
  await box.press("Enter");
  await expect(answerFor(page, 3)).toHaveValue("");
  await expect.poll(async () => (await savedQuestions(page)).at(-1)).toEqual(["Why now?", ""]);
});

test("keeps a question added while Claude is answering another", async ({ page }) => {
  await generate(page, JOB);
  const region = questions(page);
  const box = region.getByLabel("Add a question");
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/drafts/*/answers", async (route) => {
    await held;
    await route.continue();
  });

  await box.fill("Why Acme?");
  await box.press("Enter");
  await expect(region.getByText("Claude is writing this answer…")).toBeVisible();
  await box.fill("Why now?");
  await box.press("Enter");
  await expect(region.getByLabel("Question 2", { exact: true })).toHaveValue("Why now?");
  release();
  await expect(answerFor(page, 1)).toHaveValue(/^Answering "Why Acme/);
  await expect
    .poll(() => savedQuestions(page))
    .toEqual([
      ["Why Acme?", "Answering"],
      ["Why now?", ""],
    ]);
  await expect(region.getByRole("button", { name: "Answer 1 question" })).toBeEnabled();
});

test("keeps an asked question when Claude fails to answer it", async ({ page }) => {
  await generate(page, JOB);
  const region = questions(page);
  await page.route("**/api/drafts/*/answers", (route) =>
    route.fulfill({ status: 502, json: { error: "claude_error", message: "Claude failed." } }),
  );
  await region.getByLabel("Add a question").fill("Why Acme?");
  await region.getByLabel("Add a question").press("Enter");
  await expect(region.getByText("Claude failed.")).toBeVisible();
  await expect.poll(() => savedQuestions(page)).toEqual([["Why Acme?", ""]]);
  await expect(region.getByText("Claude failed.")).toBeVisible();
});
