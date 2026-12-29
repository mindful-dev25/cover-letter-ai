"use client";

import {
  Copy,
  Loader2Icon,
  MessageCircleQuestionIcon,
  MessageSquareTextIcon,
  PlusIcon,
  SparklesIcon,
  Trash2Icon,
  Undo2Icon,
} from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { IconChip } from "@/components/layout/IconChip";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiFetch, postJson } from "@/lib/http/client";
import {
  isUsedUp,
  FEEDBACK_MAX_CHARS,
  QUESTION_LIMITS,
  type Draft,
  type DraftQuestion,
  type UsageStatus,
} from "@/lib/schemas/draft";
import { countWords, statedLimit } from "@/lib/text/limits";
import { cn } from "@/lib/utils";
import { humanizeAnswers, type AnswerJob } from "./answerHumanize";
import { sleep } from "./humanizePoll";
import { formatNextAvailable, limitReachedUsage } from "./LimitBadge";
import { splitQuestions } from "./splitQuestions";

type Props = {
  draft: Draft;
  /** Something else is running (generating, revising, humanizing): no Claude calls now. */
  disabled: boolean;
  usage: UsageStatus | null;
  onUsage: (usage: UsageStatus) => void;
  /** The questions were saved; the draft comes back with them. */
  onSaved: (draft: Draft) => void;
  /** Saves pending letter edits first, so two saves of the draft never cross. */
  flush: () => Promise<unknown>;
};

/** `feedbackFor` when the feedback box for all answers is open (FR-58). */
const ALL_ANSWERS = "all";

const EMPTY_QUESTION = "Write each question, or remove the empty one.";
const SAVE_FAILED = "Couldn't save the questions.";

/** Enter submits the box's form, so no trip to its button is needed; Shift+Enter adds a line. */
function submitOnEnter(e: KeyboardEvent<HTMLTextAreaElement>) {
  if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
  e.preventDefault();
  e.currentTarget.form?.requestSubmit();
}

const snapshot = (list: readonly DraftQuestion[]) =>
  JSON.stringify(
    list.map((q) => [q.id, q.question.trim(), q.answer.trim(), q.claudeAnswer, q.humanizeDocId]),
  );
const trimmed = (list: readonly DraftQuestion[]) =>
  list.map((q) => ({
    id: q.id,
    question: q.question.trim(),
    answer: q.answer.trim(),
    claudeAnswer: q.claudeAnswer,
    humanizeDocId: q.humanizeDocId,
  }));

/** "question 2", "questions 1 and 3": the numbers of some questions in the list. */
function numbered(list: readonly DraftQuestion[], ids: readonly string[]): string {
  const ns = list.flatMap((q, i) => (ids.includes(q.id) ? [i + 1] : []));
  if (ns.length <= 1) return `question ${ns[0] ?? ""}`.trim();
  return `questions ${ns.slice(0, -1).join(", ")} and ${ns.at(-1)}`;
}

/**
 * The application's own questions and their answers (FR-51 – FR-58): found in the job
 * description when the draft is written, or added here. Claude answers from the resume, the
 * job description and the letter; answers can be edited, rewritten with feedback, humanized
 * with Undetectable AI when the draft's humanizer is on, and copied. Mounted per draft, so its
 * list starts from the draft it shows.
 */
export function QuestionsPanel({ draft, disabled, usage, onUsage, onSaved, flush }: Props) {
  const [items, setItems] = useState<DraftQuestion[]>(draft.questions);
  const [newQuestion, setNewQuestion] = useState("");
  const [answering, setAnswering] = useState<ReadonlySet<string>>(new Set());
  const [humanizing, setHumanizing] = useState<ReadonlySet<string>>(new Set());
  /** Of those, the ones Undetectable has finished and Claude is reviewing. */
  const [reviewing, setReviewing] = useState<ReadonlySet<string>>(new Set());
  /** The answer whose feedback box is open (or ALL_ANSWERS), and what's typed in it. */
  const [feedbackFor, setFeedbackFor] = useState<string | null>(null);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const saved = useRef(snapshot(draft.questions));
  /** The list as of now, also between a change and the next render. */
  const latest = useRef(items);
  const newQuestionBox = useRef<HTMLTextAreaElement>(null);
  const answerRun = useRef(false);
  const humanizeRun = useRef<AbortController | null>(null);
  /** Humanized answers whose review failed, with the answer that was sent (FR-59). */
  const notReviewed = useRef(new Map<string, AnswerJob & { answer: string }>());
  /** Saves wait while answers are written or humanized, so neither overwrites the other. */
  const saveLater = useRef(false);
  /** The last save asked for: saves run one after another. */
  const lastSave = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => () => humanizeRun.current?.abort(), []);

  const usedUp = isUsedUp(usage);
  const humanizeOn = draft.humanize.enabled;
  const busy = answering.size > 0 || humanizing.size > 0;
  const unanswered = items.filter((q) => q.question.trim() && !q.answer.trim());
  const full = items.length >= QUESTION_LIMITS.maxQuestions;
  const entered = splitQuestions(newQuestion);

  function change(update: (list: DraftQuestion[]) => DraftQuestion[]) {
    latest.current = update(latest.current);
    setItems(latest.current);
  }

  /** Saves the list as it is once any earlier save is done. */
  function save() {
    lastSave.current = lastSave.current.then(saveNow, saveNow);
  }

  async function saveNow() {
    const list = latest.current;
    if (snapshot(list) === saved.current) return;
    if (answerRun.current || humanizeRun.current) {
      saveLater.current = true;
      return;
    }
    if (list.some((q) => !q.question.trim())) {
      setError(EMPTY_QUESTION);
      return;
    }
    await flush();
    const result = await apiFetch<{ draft: Draft }>(`/api/drafts/${draft.id}/questions`, {
      method: "PUT",
      body: JSON.stringify({ questions: trimmed(list) }),
    });
    if (!result.ok) {
      setError(`${SAVE_FAILED} ${result.message}`);
      return;
    }
    // Only what this save settles: a message about answering stays.
    setError((now) => (now === EMPTY_QUESTION || now?.startsWith(SAVE_FAILED) ? null : now));
    saved.current = snapshot(result.data.draft.questions);
    onSaved(result.data.draft);
  }

  /** Does the save that waited for answers to be written or humanized, if any. */
  function saveWaiting() {
    if (!saveLater.current) return;
    saveLater.current = false;
    save();
  }

  function edit(id: string, patch: Partial<Omit<DraftQuestion, "id">>) {
    change((list) => list.map((q) => (q.id === id ? { ...q, ...patch } : q)));
  }

  function remove(id: string) {
    change((list) => list.filter((q) => q.id !== id));
    save();
  }

  /**
   * Adds the questions in the box, one per line, and has Claude answer them in one go if
   * `andAnswer`. The box keeps the focus, ready for the next one.
   */
  function add(andAnswer: boolean) {
    if (entered.length === 0 || full) return;
    if (entered.some((question) => question.length > QUESTION_LIMITS.questionChars)) {
      setError(
        `Keep each question under ${QUESTION_LIMITS.questionChars.toLocaleString("en-US")} characters.`,
      );
      return;
    }
    const room = QUESTION_LIMITS.maxQuestions - items.length;
    const added = entered.slice(0, room).map((question) => ({
      id: crypto.randomUUID(),
      question,
      answer: "",
      claudeAnswer: "",
      humanizeDocId: "",
    }));
    change((list) => [...list, ...added]);
    // Anything over the most a draft can hold stays in the box.
    setNewQuestion(entered.slice(room).join("\n"));
    newQuestionBox.current?.focus();
    // Answering saves the list too.
    if (andAnswer) void answer(added.map((q) => q.id));
    else save();
  }

  /** Takes these questions' answers from a saved draft, keeping anything typed in the others. */
  function takeAnswers(from: Draft, ids: readonly string[]) {
    const byId = new Map(from.questions.map((q) => [q.id, q]));
    change((list) =>
      list.map((q) => {
        const theirs = byId.get(q.id);
        return ids.includes(q.id) && theirs
          ? {
              ...q,
              answer: theirs.answer,
              claudeAnswer: theirs.claudeAnswer,
              humanizeDocId: theirs.humanizeDocId,
            }
          : q;
      }),
    );
    saved.current = snapshot(from.questions);
    onSaved(from);
  }

  /**
   * Humanizes answers with Undetectable AI (FR-57), showing each once it is reviewed. An answer
   * whose review failed before only repeats that, unless it was changed since.
   */
  async function humanize(ids: string[]) {
    if (ids.length === 0 || humanizeRun.current) return;
    const run = new AbortController();
    humanizeRun.current = run;
    setHumanizing(new Set(ids));
    const answers = new Map(latest.current.map((q) => [q.id, q.answer.trim()]));
    const toReview = ids.flatMap((id) => {
      const job = notReviewed.current.get(id);
      return job && job.answer === answers.get(id)
        ? [{ questionId: job.questionId, docId: job.docId }]
        : [];
    });
    const toSend = ids.filter((id) => !toReview.some((j) => j.questionId === id));
    const url = `/api/drafts/${draft.id}/answers/humanize`;
    const outcome = await humanizeAnswers({
      start: toSend.length > 0 ? () => postJson(url, { questionIds: toSend }) : null,
      toReview,
      check: (jobs) => postJson(`${url}/status`, { jobs }),
      review: (jobs) => postJson(`${url}/review`, { jobs }),
      onReview: (started) => setReviewing(new Set(started)),
      onProgress: (savedDraft, finished) => {
        takeAnswers(savedDraft, finished);
        setHumanizing((now) => new Set([...now].filter((id) => !finished.includes(id))));
      },
      sleep,
      now: Date.now,
      signal: run.signal,
    });
    if (outcome.type === "cancelled") return;
    humanizeRun.current = null;
    setHumanizing(new Set());
    setReviewing(new Set());
    ids.forEach((id) => notReviewed.current.delete(id));
    saveWaiting();
    if (outcome.type === "failed") {
      setError(`Not humanized: ${outcome.message} Claude's answers are shown.`);
      return;
    }
    for (const job of outcome.toReview) {
      notReviewed.current.set(job.questionId, {
        ...job,
        answer: answers.get(job.questionId) ?? "",
      });
    }
    const list = latest.current;
    const next = outcome.kept.map(
      ({ questionId, why }) =>
        `Kept Claude's answer to ${numbered(list, [questionId])}. The humanized one was still wrong after the review: ${why}.`,
    );
    if (outcome.tooShort.length > 0) {
      next.push(
        `The answer to ${numbered(list, outcome.tooShort)} wasn't humanized: Undetectable AI needs at least 50 characters.`,
      );
    }
    if (outcome.failed.length > 0) {
      next.push(
        `The answer to ${numbered(list, outcome.failed)} wasn't humanized. ${outcome.message ?? "Try again."}`,
      );
    }
    setNotes(next);
    if (outcome.humanized.length > 0) {
      toast.success(
        outcome.humanized.length === 1
          ? "Answer humanized."
          : `${outcome.humanized.length} answers humanized.`,
      );
    }
  }

  /** Goes back to Claude's answer from a humanized one. */
  function restoreClaudeAnswer(id: string) {
    change((list) =>
      list.map((q) =>
        q.id === id && q.claudeAnswer
          ? { ...q, answer: q.claudeAnswer, claudeAnswer: "", humanizeDocId: "" }
          : q,
      ),
    );
    save();
  }

  /** Has Claude answer the questions, or with `feedbackText`, revise their answers (FR-58). */
  async function answer(ids: string[], feedbackText?: string) {
    if (ids.length === 0 || answerRun.current || humanizeRun.current) return;
    if (latest.current.some((q) => !q.question.trim())) {
      setError(EMPTY_QUESTION);
      return;
    }
    setError(null);
    setNotes([]);
    setAnswering(new Set(ids));
    answerRun.current = true;
    await lastSave.current;
    await flush();
    const result = await postJson<{ draft: Draft; usage: UsageStatus; warning: string | null }>(
      `/api/drafts/${draft.id}/answers`,
      {
        questions: trimmed(latest.current),
        answerIds: ids,
        ...(feedbackText ? { feedback: feedbackText } : {}),
      },
    );
    answerRun.current = false;
    setAnswering(new Set());
    if (!result.ok) {
      // Nothing was saved with the answers, so save any question added for them.
      saveLater.current = false;
      save();
      if (result.error === "daily_limit_reached") {
        const limited = limitReachedUsage(result.body);
        onUsage(limited);
        const next = limited.nextAvailableAt
          ? ` Next one available ${formatNextAvailable(limited.nextAvailableAt)}.`
          : "";
        setError(`${result.message}${next}`);
        return;
      }
      setError(result.message);
      return;
    }
    // Take the new answers; keep anything typed meanwhile in the other questions.
    takeAnswers(result.data.draft, ids);
    onUsage(result.data.usage);
    if (feedbackText) {
      setFeedbackFor(null);
      setFeedback("");
    }
    if (result.data.warning) setError(result.data.warning);
    else if (!humanizeOn) {
      toast.success(
        feedbackText
          ? ids.length === 1
            ? "Answer revised."
            : `${ids.length} answers revised.`
          : ids.length === 1
            ? "Answer written."
            : `${ids.length} answers written.`,
      );
    }
    // Humanize the new answers too when the draft's humanizer is on (FR-57).
    const written = result.data.draft.questions
      .filter((q) => ids.includes(q.id) && q.answer.trim())
      .map((q) => q.id);
    if (humanizeOn && written.length > 0) void humanize(written);
    else saveWaiting();
  }

  async function copy(text: string, what: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`Copied ${what}.`);
    } catch {
      toast.error("Couldn't copy. Select the text and copy it with Ctrl+C or ⌘C.");
    }
  }

  const answeredItems = items.filter((q) => q.answer.trim());
  const blocked = disabled || busy || usedUp;
  const hint = usedUp
    ? "You've used today's drafts and revisions, so answering is paused until one frees up."
    : usage && !usage.unlimited
      ? `Claude answers from your resume, the job description and the letter${humanizeOn ? ", then Undetectable AI humanizes the answers" : ""}. Answering or revising uses one of today's drafts each time, however many questions it covers.`
      : `Claude answers from your resume, the job description and the letter${humanizeOn ? ", then Undetectable AI humanizes the answers" : ""}.`;

  return (
    <section aria-labelledby="questions-heading" className="flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <IconChip icon={MessageCircleQuestionIcon} tone="violet" />
        <div className="flex flex-col gap-0.5">
          <h3 id="questions-heading" className="font-semibold">
            Application questions
          </h3>
          <p className="text-xs text-muted-foreground">
            {items.length > 0
              ? "Found in the job description or added by you. Edit them, then let Claude answer."
              : "No questions found in the job description. Add any the application asks."}
          </p>
        </div>
      </div>

      {items.length > 0 && (
        <ol className="flex flex-col gap-4" aria-label="Questions">
          {items.map((q, index) => {
            const n = index + 1;
            const writing = answering.has(q.id);
            const limit = statedLimit(q.question);
            const words = countWords(q.answer);
            const over = limit
              ? "words" in limit
                ? words > limit.words
                : q.answer.trim().length > limit.chars
              : false;
            const count = limit
              ? "words" in limit
                ? `${words} / ${limit.words} words`
                : `${q.answer.trim().length} / ${limit.chars} characters`
              : `${words} words`;
            const smoothing = humanizing.has(q.id);
            const answered = Boolean(q.answer.trim());
            const feedbackOpen = feedbackFor === q.id;
            const revising = feedbackOpen || feedbackFor === ALL_ANSWERS;
            return (
              <li
                key={q.id}
                className="flex flex-col gap-3 rounded-xl border bg-muted/20 p-4"
                aria-busy={writing || smoothing || undefined}
              >
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`question-${q.id}`}>Question {n}</Label>
                  <Textarea
                    id={`question-${q.id}`}
                    value={q.question}
                    rows={2}
                    readOnly={writing || smoothing}
                    maxLength={QUESTION_LIMITS.questionChars}
                    onChange={(e) => edit(q.id, { question: e.target.value })}
                    onBlur={save}
                    className="font-medium"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`answer-${q.id}`}>Answer to question {n}</Label>
                  {writing ? (
                    <p
                      role="status"
                      className="flex items-center gap-2 rounded-lg bg-accent/60 px-3 py-2 text-sm text-accent-foreground"
                    >
                      <Loader2Icon aria-hidden className="size-4 animate-spin" />
                      {revising
                        ? "Claude is revising this answer…"
                        : "Claude is writing this answer…"}
                    </p>
                  ) : (
                    <>
                      <Textarea
                        id={`answer-${q.id}`}
                        value={q.answer}
                        rows={q.answer ? 6 : 2}
                        readOnly={smoothing}
                        maxLength={QUESTION_LIMITS.answerChars}
                        placeholder="Not answered yet."
                        onChange={(e) => edit(q.id, { answer: e.target.value })}
                        onBlur={save}
                        aria-describedby={`answer-count-${q.id}`}
                        className="bg-card leading-relaxed"
                      />
                      {smoothing && (
                        <p
                          role="status"
                          className="flex items-center gap-2 text-xs text-muted-foreground"
                        >
                          <Loader2Icon aria-hidden className="size-3.5 animate-spin" />
                          {reviewing.has(q.id)
                            ? "Reviewing the humanized answer…"
                            : "Humanizing with Undetectable AI…"}{" "}
                          Claude&apos;s answer is shown until it&apos;s done.
                        </p>
                      )}
                      {!smoothing && q.claudeAnswer && (
                        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                          <SparklesIcon aria-hidden className="size-3.5 text-primary" />
                          Humanized by Undetectable AI.
                          <Button
                            type="button"
                            size="xs"
                            variant="link"
                            className="h-auto p-0 text-xs"
                            aria-label={`Use Claude's answer to question ${n}`}
                            onClick={() => restoreClaudeAnswer(q.id)}
                          >
                            <Undo2Icon aria-hidden />
                            Use Claude&apos;s answer
                          </Button>
                        </p>
                      )}
                    </>
                  )}
                </div>
                {feedbackOpen && (
                  <form
                    className="flex flex-col gap-1.5"
                    noValidate
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (feedback.trim() && !blocked) void answer([q.id], feedback.trim());
                    }}
                  >
                    <Label htmlFor={`answer-feedback-${q.id}`}>Feedback on answer {n}</Label>
                    <Textarea
                      id={`answer-feedback-${q.id}`}
                      value={feedback}
                      rows={2}
                      autoFocus
                      readOnly={writing}
                      maxLength={FEEDBACK_MAX_CHARS}
                      placeholder="For example: mention my mentoring work, or make it more enthusiastic."
                      onChange={(e) => setFeedback(e.target.value)}
                      onKeyDown={submitOnEnter}
                      className="bg-card"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <Button type="submit" size="sm" disabled={blocked || !feedback.trim()}>
                        Revise answer
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={writing}
                        onClick={() => {
                          setFeedbackFor(null);
                          setFeedback("");
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  </form>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={answered ? "outline" : "default"}
                    disabled={blocked || !q.question.trim()}
                    aria-label={`${answered ? "Rewrite" : "Answer"} question ${n}`}
                    onClick={() => void answer([q.id])}
                  >
                    {answered ? "Rewrite" : "Answer"}
                  </Button>
                  {answered && !feedbackOpen && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={blocked}
                      aria-label={`Give feedback on answer ${n}`}
                      onClick={() => {
                        setFeedbackFor(q.id);
                        setFeedback("");
                      }}
                    >
                      <MessageSquareTextIcon aria-hidden />
                      Feedback
                    </Button>
                  )}
                  {humanizeOn && answered && !q.claudeAnswer && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy || disabled}
                      aria-label={`Humanize answer ${n}`}
                      onClick={() => {
                        setNotes([]);
                        setError(null);
                        void humanize([q.id]);
                      }}
                    >
                      <SparklesIcon aria-hidden />
                      Humanize
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!answered}
                    aria-label={`Copy answer ${n}`}
                    onClick={() => void copy(q.answer.trim(), "the answer")}
                  >
                    <Copy aria-hidden />
                    Copy
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={writing || smoothing}
                    aria-label={`Remove question ${n}`}
                    onClick={() => remove(q.id)}
                  >
                    <Trash2Icon aria-hidden />
                    Remove
                  </Button>
                  {answered && (
                    <span
                      id={`answer-count-${q.id}`}
                      className={cn(
                        "ml-auto text-xs",
                        over ? "font-medium text-destructive" : "text-muted-foreground",
                      )}
                    >
                      {count}
                      {over && " (over the limit)"}
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}

      <form
        className="flex flex-col gap-1.5"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          add(!blocked);
        }}
      >
        <Label htmlFor="new-question">Add a question</Label>
        <Textarea
          ref={newQuestionBox}
          id="new-question"
          value={newQuestion}
          rows={2}
          maxLength={QUESTION_LIMITS.questionChars * QUESTION_LIMITS.maxQuestions}
          disabled={full}
          placeholder="For example: Why do you want to work with us? (max 150 words)"
          aria-describedby="new-question-hint"
          onChange={(e) => setNewQuestion(e.target.value)}
          onKeyDown={submitOnEnter}
        />
        <p id="new-question-hint" className="text-xs text-muted-foreground">
          {blocked ? "Press Enter to add it." : "Press Enter to add it and have Claude answer."} To
          add several at once, paste them one per line.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" size="sm" disabled={blocked || full || entered.length === 0}>
            <SparklesIcon aria-hidden />
            {entered.length > 1 ? `Add and answer ${entered.length} questions` : "Add and answer"}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={full || entered.length === 0}
            onClick={() => add(false)}
          >
            <PlusIcon aria-hidden />
            {entered.length > 1 ? `Add ${entered.length} questions` : "Add question"}
          </Button>
          {full && (
            <p className="text-xs text-muted-foreground">
              That&apos;s the most a draft can hold ({QUESTION_LIMITS.maxQuestions}).
            </p>
          )}
        </div>
      </form>

      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          {unanswered.length > 0 && (
            <Button
              type="button"
              size="sm"
              disabled={blocked}
              onClick={() => void answer(unanswered.map((q) => q.id))}
            >
              {busy
                ? "Answering…"
                : unanswered.length === 1
                  ? "Answer 1 question"
                  : `Answer ${unanswered.length} questions`}
            </Button>
          )}
          {answeredItems.length > 1 && feedbackFor !== ALL_ANSWERS && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setFeedbackFor(ALL_ANSWERS);
                setFeedback("");
              }}
            >
              <MessageSquareTextIcon aria-hidden />
              Feedback on all answers
            </Button>
          )}
          {answeredItems.length > 1 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                void copy(
                  answeredItems
                    .map((q) => `${q.question.trim()}\n\n${q.answer.trim()}`)
                    .join("\n\n\n"),
                  "all questions and answers",
                )
              }
            >
              <Copy aria-hidden />
              Copy all answers
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>

      {feedbackFor === ALL_ANSWERS && (
        <form
          className="flex flex-col gap-1.5"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (feedback.trim() && !blocked) {
              void answer(
                answeredItems.map((q) => q.id),
                feedback.trim(),
              );
            }
          }}
        >
          <Label htmlFor="answers-feedback-all">Feedback on all answers</Label>
          <Textarea
            id="answers-feedback-all"
            value={feedback}
            rows={2}
            autoFocus
            readOnly={answering.size > 0}
            maxLength={FEEDBACK_MAX_CHARS}
            placeholder="For example: sound more enthusiastic, or mention my React experience where it fits."
            onChange={(e) => setFeedback(e.target.value)}
            onKeyDown={submitOnEnter}
          />
          <p className="text-xs text-muted-foreground">
            Claude revises every answered question with this feedback, in one go.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" size="sm" disabled={blocked || !feedback.trim()}>
              {answering.size > 0 ? "Revising…" : `Revise ${answeredItems.length} answers`}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={answering.size > 0}
              onClick={() => {
                setFeedbackFor(null);
                setFeedback("");
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}

      {notes.length > 0 && (
        <div role="status" className="flex flex-col gap-1 text-sm text-muted-foreground">
          {notes.map((note) => (
            <p key={note}>{note}</p>
          ))}
        </div>
      )}
      {error && (
        <p id="questions-error" role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
