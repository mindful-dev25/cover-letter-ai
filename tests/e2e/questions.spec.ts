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

test("offers to add questions when the job lists none", async ({ page }) => {
  await generate(page, JOB);
  const region = questions(page);
  await expect(region.getByText("No questions found in the job description.")).toBeVisible();
  await expect(region.getByRole("button", { name: /^Answer \d+ question/ })).toHaveCount(0);
  await region.getByLabel("Add a question").fill("Why Acme?");
  await region.getByRole("button", { name: "Add question" }).click();
  await expect(region.getByRole("button", { name: "Answer 1 question" })).toBeEnabled();
});
