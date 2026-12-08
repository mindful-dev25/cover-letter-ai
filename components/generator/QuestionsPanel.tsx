"use client";

import { Copy, Loader2Icon, MessageCircleQuestionIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { IconChip } from "@/components/layout/IconChip";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiFetch, postJson } from "@/lib/http/client";
import {
  isUsedUp,
  QUESTION_LIMITS,
  type Draft,
  type DraftQuestion,
  type UsageStatus,
} from "@/lib/schemas/draft";
import { countWords, statedLimit } from "@/lib/text/limits";
import { cn } from "@/lib/utils";
import { formatNextAvailable, limitReachedUsage } from "./LimitBadge";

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

const snapshot = (list: readonly DraftQuestion[]) =>
  JSON.stringify(list.map((q) => [q.id, q.question.trim(), q.answer.trim()]));
const trimmed = (list: readonly DraftQuestion[]) =>
  list.map((q) => ({ id: q.id, question: q.question.trim(), answer: q.answer.trim() }));

/**
 * The application's own questions and their answers (FR-51 – FR-56): found in the job
 * description when the draft is written, or added here. Claude answers from the resume, the
 * job description and the letter; answers can be edited, rewritten and copied. Mounted per
 * draft, so its list starts from the draft it shows.
 */
export function QuestionsPanel({ draft, disabled, usage, onUsage, onSaved, flush }: Props) {
  const [items, setItems] = useState<DraftQuestion[]>(draft.questions);
  const [newQuestion, setNewQuestion] = useState("");
  const [answering, setAnswering] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const saved = useRef(snapshot(draft.questions));

  const usedUp = isUsedUp(usage);
  const busy = answering.size > 0;
  const unanswered = items.filter((q) => q.question.trim() && !q.answer.trim());
  const full = items.length >= QUESTION_LIMITS.maxQuestions;

  async function save(list: DraftQuestion[]): Promise<boolean> {
    if (snapshot(list) === saved.current) return true;
    if (list.some((q) => !q.question.trim())) {
      setError("Write each question, or remove the empty one.");
      return false;
    }
    await flush();
    const result = await apiFetch<{ draft: Draft }>(`/api/drafts/${draft.id}/questions`, {
      method: "PUT",
      body: JSON.stringify({ questions: trimmed(list) }),
    });
    if (!result.ok) {
      setError(`Couldn't save the questions. ${result.message}`);
      return false;
    }
    setError(null);
    saved.current = snapshot(result.data.draft.questions);
    onSaved(result.data.draft);
    return true;
  }

  function edit(id: string, patch: Partial<Pick<DraftQuestion, "question" | "answer">>) {
    setItems((list) => list.map((q) => (q.id === id ? { ...q, ...patch } : q)));
  }

  function remove(id: string) {
    const next = items.filter((q) => q.id !== id);
    setItems(next);
    void save(next);
  }

  function add() {
    const question = newQuestion.trim();
    if (!question || full) return;
    const next = [...items, { id: crypto.randomUUID(), question, answer: "" }];
    setItems(next);
    setNewQuestion("");
    void save(next);
  }

  async function answer(ids: string[]) {
    if (ids.length === 0 || busy) return;
    if (items.some((q) => !q.question.trim())) {
      setError("Write each question, or remove the empty one.");
      return;
    }
    setError(null);
    setAnswering(new Set(ids));
    await flush();
    const result = await postJson<{ draft: Draft; usage: UsageStatus; warning: string | null }>(
      `/api/drafts/${draft.id}/answers`,
      { questions: trimmed(items), answerIds: ids },
    );
    setAnswering(new Set());
    if (!result.ok) {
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
    const answered = new Map(result.data.draft.questions.map((q) => [q.id, q.answer]));
    // Take the new answers; keep anything typed meanwhile in the other questions.
    setItems((list) =>
      list.map((q) =>
        ids.includes(q.id) && answered.has(q.id) ? { ...q, answer: answered.get(q.id)! } : q,
      ),
    );
    saved.current = snapshot(result.data.draft.questions);
    onSaved(result.data.draft);
    onUsage(result.data.usage);
    if (result.data.warning) setError(result.data.warning);
    else toast.success(ids.length === 1 ? "Answer written." : `${ids.length} answers written.`);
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
      ? "Claude answers from your resume, the job description and the letter. Each click on Answer uses one of today's drafts, however many questions it answers."
      : "Claude answers from your resume, the job description and the letter.";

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
            return (
              <li
                key={q.id}
                className="flex flex-col gap-3 rounded-xl border bg-muted/20 p-4"
                aria-busy={writing || undefined}
              >
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`question-${q.id}`}>Question {n}</Label>
                  <Textarea
                    id={`question-${q.id}`}
                    value={q.question}
                    rows={2}
                    readOnly={writing}
                    maxLength={QUESTION_LIMITS.questionChars}
                    onChange={(e) => edit(q.id, { question: e.target.value })}
                    onBlur={() => void save(items)}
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
                      Claude is writing this answer…
                    </p>
                  ) : (
                    <Textarea
                      id={`answer-${q.id}`}
                      value={q.answer}
                      rows={q.answer ? 6 : 2}
                      maxLength={QUESTION_LIMITS.answerChars}
                      placeholder="Not answered yet."
                      onChange={(e) => edit(q.id, { answer: e.target.value })}
                      onBlur={() => void save(items)}
                      aria-describedby={`answer-count-${q.id}`}
                      className="bg-card leading-relaxed"
                    />
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={q.answer.trim() ? "outline" : "default"}
                    disabled={blocked || !q.question.trim()}
                    aria-label={`${q.answer.trim() ? "Rewrite" : "Answer"} question ${n}`}
                    onClick={() => void answer([q.id])}
                  >
                    {q.answer.trim() ? "Rewrite" : "Answer"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!q.answer.trim()}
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
                    disabled={writing}
                    aria-label={`Remove question ${n}`}
                    onClick={() => remove(q.id)}
                  >
                    <Trash2Icon aria-hidden />
                    Remove
                  </Button>
                  {q.answer.trim() && (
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
          add();
        }}
      >
        <Label htmlFor="new-question">Add a question</Label>
        <Textarea
          id="new-question"
          value={newQuestion}
          rows={2}
          maxLength={QUESTION_LIMITS.questionChars}
          disabled={full}
          placeholder="For example: Why do you want to work with us? (max 150 words)"
          onChange={(e) => setNewQuestion(e.target.value)}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" size="sm" variant="outline" disabled={full || !newQuestion.trim()}>
            <PlusIcon aria-hidden />
            Add question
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
        {items.length > 0 && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>

      {error && (
        <p id="questions-error" role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
