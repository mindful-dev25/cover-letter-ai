import { z } from "./zod";

/** Options shared by the browser and the server (FR-13, CL-2). */
export const OUTPUT_TYPES = ["cover_letter", "email"] as const;
export type OutputType = (typeof OUTPUT_TYPES)[number];
export const OUTPUT_TYPE_LABELS: Record<OutputType, string> = {
  cover_letter: "Cover letter",
  email: "Email",
};

/** The id of a Claude model. Which ones there are is asked from Claude (lib/claude/models.ts). */
export const ClaudeModelSchema = z
  .string()
  .regex(/^claude-[a-z0-9-]{1,60}$/, "Pick a Claude model.");
export type ClaudeModel = z.infer<typeof ClaudeModelSchema>;
export type ModelOption = { id: ClaudeModel; label: string };
/** `GET /api/models` answers: the newest model of each family the viewer may use. */
export type ModelList = { models: ModelOption[] };
export const DEFAULT_MODEL: ClaudeModel = "claude-opus-5-6";
/** Offered until Claude's own list has loaded, or when it can't be loaded. */
export const KNOWN_MODELS: readonly ModelOption[] = [
  { id: DEFAULT_MODEL, label: "Opus 5.6" },
  { id: "claude-sonnet-5-6", label: "Sonnet 5.6" },
  { id: "claude-haiku-5-5", label: "Haiku 5.5" },
];

/** "opus" for "claude-opus-5-6": the newest of a family replaces the older ones. */
export const modelFamily = (id: string): string => /^claude-([a-z]+)-/.exec(id)?.[1] ?? id;

/**
 * The model itself when it is in the list. Otherwise the one of its family, so that a remembered
 * Opus becomes the newest Opus, or else the one of the default's family.
 */
export function pickModel(id: string, models: readonly ModelOption[]): ClaudeModel {
  const ofFamily = (of: string) => models.find((m) => modelFamily(m.id) === modelFamily(of));
  const picked =
    models.find((m) => m.id === id) ?? ofFamily(id) ?? ofFamily(DEFAULT_MODEL) ?? models[0];
  return picked?.id ?? DEFAULT_MODEL;
}

/** "Opus 5.5" for "claude-opus-5-5", so a draft can name its model without the list. */
export function modelLabel(id: string): string {
  const [, line, major, minor] = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(id) ?? [];
  if (!line) return id;
  return `${line[0]!.toUpperCase()}${line.slice(1)} ${minor ? `${major}.${minor}` : major}`;
}

/**
 * How much Claude thinks before it writes (CL-3). Claude also has "xhigh" and "max", but those
 * don't fit the time a request may take.
 */
export const EFFORT_LEVELS = ["low", "medium", "high"] as const;
export type Effort = (typeof EFFORT_LEVELS)[number];
export const EFFORT_LABELS: Record<Effort, string> = {
  low: "Low (faster)",
  medium: "Medium",
  high: "High (slower)",
};
export const DEFAULT_EFFORT: Effort = "medium";

export const READABILITY_LEVELS = [
  "High School",
  "University",
  "Doctorate",
  "Journalist",
  "Marketing",
] as const;
export const HUMANIZER_STRENGTHS = ["Quality", "Balanced", "More Human"] as const;
export const HUMANIZER_MODELS = ["v2", "v11", "v11sr"] as const;

/**
 * The humanizer modes offered, named as on undetectable.ai's own humanizer page. Each is one of
 * the API's models (Humanization API v2): v2 "medium humanization", v11 "high humanization",
 * v11sr "best humanization", slightly slower. The API docs don't name the modes; this mapping
 * pairs them by strength. Readability and strength stay at the defaults below.
 */
export const HUMANIZER_MODES = [
  { model: "v2", label: "Basic", hint: "Closest to the draft" },
  { model: "v11", label: "Stealth", hint: "Bypasses most detectors" },
  { model: "v11sr", label: "Undetectable", hint: "Strongest, a little slower" },
] as const satisfies ReadonlyArray<{
  model: (typeof HUMANIZER_MODELS)[number];
  label: string;
  hint: string;
}>;

export const HumanizeSettingsSchema = z.strictObject({
  enabled: z.boolean(),
  readability: z.enum(READABILITY_LEVELS),
  strength: z.enum(HUMANIZER_STRENGTHS),
  model: z.enum(HUMANIZER_MODELS),
});
export type HumanizeSettings = z.infer<typeof HumanizeSettingsSchema>;
/**
 * Chosen by measuring (docs/quality.md, step 4): this model and strength garbled the fewest
 * sentences, and Undetectable's own detector still took every text for human.
 */
export const DEFAULT_HUMANIZE: HumanizeSettings = {
  enabled: false,
  readability: "University",
  strength: "Quality",
  model: "v2",
};

export const JOB_DESCRIPTION_LIMITS = { min: 100, max: 20_000 } as const;

/** The applicant's writing sample (FR-63): long enough for a style, short enough to stay cheap. */
export const MAX_VOICE_SAMPLE_CHARS = 3_000;

/** Body of `POST /api/generate` (FR-13). */
export const GenerateRequestSchema = z.strictObject({
  resumeId: z.uuid("Pick a resume."),
  jobDescription: z
    .string()
    .trim()
    .min(
      JOB_DESCRIPTION_LIMITS.min,
      `Paste the full job description (at least ${JOB_DESCRIPTION_LIMITS.min} characters).`,
    )
    .max(
      JOB_DESCRIPTION_LIMITS.max,
      `The job description is too long (over ${JOB_DESCRIPTION_LIMITS.max.toLocaleString("en-US")} characters).`,
    ),
  outputType: z.enum(OUTPUT_TYPES),
  model: ClaudeModelSchema,
  effort: z.enum(EFFORT_LEVELS).default(DEFAULT_EFFORT),
  humanize: HumanizeSettingsSchema,
  voiceSample: z
    .string()
    .trim()
    .max(
      MAX_VOICE_SAMPLE_CHARS,
      `Your writing sample is too long (over ${MAX_VOICE_SAMPLE_CHARS.toLocaleString("en-US")} characters).`,
    )
    .optional(),
});
export type GenerateRequest = z.infer<typeof GenerateRequestSchema>;

const isoDate = z.iso.datetime();
const nullableText = z.string().nullable();

export const VERSION_KINDS = ["generated", "humanized", "revised", "edited", "restored"] as const;

/** Why the review rewrites a sentence of a humanized text (FR-59). */
export const FIX_REASONS = [
  "makes_no_sense",
  "wrong_fact",
  "off_job",
  "lost_meaning",
  "ignores_instruction",
  "too_long",
] as const;

/**
 * How a humanized text was reviewed (FR-60): what Undetectable wrote, and each correction with
 * its reason, so a bad result can be traced to the step that caused it.
 */
export const HumanizeReviewSchema = z.object({
  /** Undetectable's text, tidied to one paragraph, before any correction. */
  rawText: z.string(),
  fixes: z.array(
    z.object({
      part: z.enum(["body", "subject", "link"]),
      reason: z.enum(FIX_REASONS),
      problem: z.string(),
      before: z.string(),
      after: z.string(),
    }),
  ),
});
export type HumanizeReview = z.infer<typeof HumanizeReviewSchema>;

/** One saved state of a draft (requirements §6). `body` is the 2–3 sentences only. */
export const DraftVersionSchema = z.object({
  id: z.uuid(),
  kind: z.enum(VERSION_KINDS),
  subject: nullableText,
  body: z.string(),
  fullText: z.string(),
  feedback: nullableText,
  undetectableDocumentId: nullableText,
  /**
   * The version this one was made from: humanized, revised or edited from, or restored from.
   * Null for `generated` and for records saved before Phase 4.
   */
  sourceVersionId: z.uuid().nullable().default(null),
  /** For emails: subjects Claude wrote to choose from, the first one included (FR-62). */
  subjectOptions: z.array(z.string()).optional(),
  /** For `humanized`; missing on other kinds and on records saved before FR-60. */
  review: HumanizeReviewSchema.optional(),
  createdAt: isoDate,
});
export type DraftVersion = z.infer<typeof DraftVersionSchema>;

/** Limits for application questions (FR-51). */
export const QUESTION_LIMITS = {
  maxQuestions: 15,
  questionChars: 1_000,
  answerChars: 5_000,
} as const;

/**
 * A question the application asks, found in the job description or added by the applicant,
 * with its answer: "" until Claude answers it, then editable (FR-51 – FR-55). When the answer
 * shown was humanized (FR-57), `claudeAnswer` keeps Claude's own answer so the applicant can go
 * back to it, and `humanizeDocId` is the Undetectable document it came from; both are "" when
 * the answer shown is Claude's or the applicant's.
 */
export const DraftQuestionSchema = z.object({
  id: z.uuid(),
  question: z.string(),
  answer: z.string(),
  claudeAnswer: z.string().default(""),
  humanizeDocId: z.string().default(""),
  /** How the humanized answer was reviewed (FR-60); missing when it isn't humanized. */
  review: HumanizeReviewSchema.optional(),
});
export type DraftQuestion = z.infer<typeof DraftQuestionSchema>;

export const DraftSchema = z.object({
  id: z.uuid(),
  resumeId: z.uuid().nullable(),
  resumeLabel: z.string(),
  applicantName: z.string(),
  portfolioUrl: z.string(),
  jobDescription: z.string(),
  company: nullableText,
  role: nullableText,
  contactName: nullableText,
  outputType: z.enum(OUTPUT_TYPES),
  model: z.string(),
  /** Missing on drafts from before it could be chosen; they are revised with the default. */
  effort: z.enum(EFFORT_LEVELS).optional(),
  humanize: HumanizeSettingsSchema,
  currentVersionId: z.uuid(),
  versions: z.array(DraftVersionSchema).min(1),
  /** Words the job description says the application must start with (FR-61). */
  openingWords: nullableText.optional(),
  /** The writing sample it was written with, so revisions and answers match it (FR-63). */
  voiceSample: z.string().optional(),
  /** Application questions and answers; drafts saved before them have none. */
  questions: z.array(DraftQuestionSchema).default([]),
  createdAt: isoDate,
  updatedAt: isoDate,
});
export type Draft = z.infer<typeof DraftSchema>;

/** One entry of the `_index` record that History reads (requirements §6). */
export const DraftSummarySchema = DraftSchema.pick({
  id: true,
  resumeId: true,
  company: true,
  role: true,
  outputType: true,
  resumeLabel: true,
  createdAt: true,
  updatedAt: true,
});
export type DraftSummary = z.infer<typeof DraftSummarySchema>;

export function currentVersion(draft: Draft): DraftVersion {
  return draft.versions.find((v) => v.id === draft.currentVersionId) ?? draft.versions.at(-1)!;
}

/** Body of `POST /api/humanize` (FR-21): humanize this version's body. */
export const HumanizeRequestSchema = z.strictObject({
  draftId: z.uuid(),
  versionId: z.uuid(),
});
export type HumanizeRequest = z.infer<typeof HumanizeRequestSchema>;

/** `GET /api/humanize/:docId` answers (FR-23): `ready` for the review, or `done` with it. */
export type HumanizeStatus =
  { status: "pending" } | { status: "ready" } | { status: "done"; draft: Draft };

/** `POST /api/humanize/:docId/review` answers (FR-59): the draft with its humanized version. */
export type HumanizeReviewed = { draft: Draft };

export const FEEDBACK_MAX_CHARS = 2_000;
export const LETTER_MAX_CHARS = 10_000;
export const SUBJECT_MAX_CHARS = 200;

/** Body of `POST /api/drafts/:id/revise` (FR-28, FR-29): revise the version that is shown. */
export const ReviseRequestSchema = z.strictObject({
  versionId: z.uuid(),
  feedback: z
    .string()
    .trim()
    .min(1, "Write what you'd like changed.")
    .max(
      FEEDBACK_MAX_CHARS,
      `Keep the feedback under ${FEEDBACK_MAX_CHARS.toLocaleString("en-US")} characters.`,
    ),
});
export type ReviseRequest = z.infer<typeof ReviseRequestSchema>;

/**
 * Body of `POST /api/drafts/:id/versions`: a manual edit (FR-32, FR-33) or a restore (FR-34).
 * `replaceVersionId` is the edit this editing session already saved, for the autosave rule.
 */
export const EditVersionRequestSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("edited"),
    baseVersionId: z.uuid(),
    replaceVersionId: z.uuid().nullable().optional(),
    subject: z
      .string()
      .trim()
      .max(SUBJECT_MAX_CHARS, `Keep the subject under ${SUBJECT_MAX_CHARS} characters.`)
      .nullable(),
    fullText: z
      .string()
      .trim()
      .min(1, "The letter can't be empty.")
      .max(
        LETTER_MAX_CHARS,
        `The letter is too long (over ${LETTER_MAX_CHARS.toLocaleString("en-US")} characters).`,
      ),
  }),
  z.strictObject({ kind: z.literal("restored"), versionId: z.uuid() }),
]);
export type EditVersionRequest = z.infer<typeof EditVersionRequestSchema>;

const QuestionInputSchema = z.strictObject({
  id: z.uuid(),
  question: z
    .string()
    .trim()
    .min(1, "Write the question, or remove it.")
    .max(
      QUESTION_LIMITS.questionChars,
      `Keep each question under ${QUESTION_LIMITS.questionChars.toLocaleString("en-US")} characters.`,
    ),
  answer: z
    .string()
    .trim()
    .max(
      QUESTION_LIMITS.answerChars,
      `Keep each answer under ${QUESTION_LIMITS.answerChars.toLocaleString("en-US")} characters.`,
    ),
  claudeAnswer: z.string().trim().max(QUESTION_LIMITS.answerChars).default(""),
  humanizeDocId: z
    .string()
    .regex(/^[A-Za-z0-9_-]{0,128}$/)
    .default(""),
});
const QuestionListSchema = z
  .array(QuestionInputSchema)
  .max(QUESTION_LIMITS.maxQuestions, `Add up to ${QUESTION_LIMITS.maxQuestions} questions.`)
  .refine((list) => new Set(list.map((q) => q.id)).size === list.length, "Duplicate question.");

/** Body of `PUT /api/drafts/:id/questions`: the whole list, as edited (FR-52, FR-54). */
export const SaveQuestionsRequestSchema = z.strictObject({ questions: QuestionListSchema });
export type SaveQuestionsRequest = z.infer<typeof SaveQuestionsRequestSchema>;

/**
 * Body of `POST /api/drafts/:id/answers`: saves the list, then has Claude answer the questions
 * in `answerIds` (FR-53). One request counts as one use for a guest (FR-56).
 */
export const AnswerQuestionsRequestSchema = z
  .strictObject({
    questions: QuestionListSchema,
    answerIds: z.array(z.uuid()).min(1, "Pick a question to answer."),
    /** What to change in the current answers (FR-58); without it, Claude answers afresh. */
    feedback: z
      .string()
      .trim()
      .max(
        FEEDBACK_MAX_CHARS,
        `Keep feedback under ${FEEDBACK_MAX_CHARS.toLocaleString("en-US")} characters.`,
      )
      .optional(),
  })
  .refine(
    (body) => body.answerIds.every((id) => body.questions.some((q) => q.id === id)),
    "A question to answer is not in the list.",
  );
export type AnswerQuestionsRequest = z.infer<typeof AnswerQuestionsRequestSchema>;

/**
 * `GET /api/usage` and the `usage` part of generate and revise responses (FR-46). Guests have a
 * daily limit on new drafts and revisions together; the owner (logged in) has none.
 */
export type UsageStatus =
  | {
      unlimited: false;
      limit: number;
      remaining: number;
      /** When the next use frees up; null while some are left. */
      nextAvailableAt: string | null;
    }
  | { unlimited: true; limit: null; remaining: null; nextAvailableAt: null };

/** The owner's usage: no limit. */
export const UNLIMITED_USAGE: UsageStatus = {
  unlimited: true,
  limit: null,
  remaining: null,
  nextAvailableAt: null,
};

/** True when a guest has used all of today's drafts and revisions. */
export const isUsedUp = (usage: UsageStatus | null) =>
  usage !== null && !usage.unlimited && usage.remaining === 0;

/** Body of `POST /api/drafts/:id/answers/humanize`: the answers to humanize (FR-57). */
export const HumanizeAnswersRequestSchema = z.strictObject({
  questionIds: z.array(z.uuid()).min(1).max(QUESTION_LIMITS.maxQuestions),
});

/**
 * Its answer: the Undetectable document of each answer sent, the answers too short to send, and
 * the ones Undetectable refused, with its reason.
 */
export type HumanizeAnswersStarted = {
  jobs: { questionId: string; docId: string }[];
  tooShort: string[];
  failed: string[];
  message: string | null;
};

/** Body of `POST /api/drafts/:id/answers/humanize/status` and `…/review`: answers' documents. */
export const HumanizeAnswersJobsSchema = z.strictObject({
  jobs: z
    .array(
      z.strictObject({
        questionId: z.uuid(),
        docId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
      }),
    )
    .min(1)
    .max(QUESTION_LIMITS.maxQuestions),
});

/**
 * The status answer: questions `ready` for the review, still `pending`, and the ones whose
 * document couldn't be checked (`failed`), with the reason.
 */
export type HumanizeAnswersStatus = {
  ready: string[];
  pending: string[];
  failed: string[];
  message: string | null;
};

/**
 * The review answer: the draft with every reviewed answer saved, the ones where Claude's answer
 * was `kept` with the reason, and the ones whose review `failed`, with the first reason.
 */
export type HumanizeAnswersReviewed = {
  draft: Draft;
  kept: Array<{ questionId: string; why: string }>;
  failed: string[];
  message: string | null;
};
