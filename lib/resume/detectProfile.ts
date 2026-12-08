import { isHttpUrl, RESUME_LIMITS } from "@/lib/schemas/resume";

/**
 * Guesses the applicant's name and portfolio URL from a resume, to pre-fill the upload form.
 * Deliberately cautious: each value is returned only when it is obvious, otherwise null, and the
 * user checks both before saving.
 */
export type DetectedProfile = { applicantName: string | null; portfolioUrl: string | null };

/** Only the top of a resume holds the name and contact links; later URLs are often employers'. */
const HEADER_LINES = 12;
const NAME_LINES = 5;

const HEADINGS = new Set([
  "resume",
  "résumé",
  "cv",
  "curriculum vitae",
  "contact",
  "profile",
  "summary",
  "experience",
  "education",
  "skills",
  "about",
  "about me",
  "objective",
]);
// Words in job titles and section names, so "Product Designer" isn't taken for a name.
const NOT_NAME_WORDS = new Set(
  "engineer developer designer manager director consultant analyst specialist lead senior junior intern scientist architect officer assistant coordinator administrator founder freelance product software frontend backend fullstack full-stack data web ux ui experience education skills summary profile contact references projects portfolio resume".split(
    " ",
  ),
);

// Letters (any language), with hyphens and apostrophes inside a word, or an initial like "J.".
const NAME_WORD = /^(?:\p{Lu}\.|\p{L}+(?:[-'’]\p{L}+)*)$/u;

/** Splits "Alex Example | Frontend Engineer" into its parts. */
const SEPARATORS = /\s+[|•·–—-]\s+|\s*[|•·]\s*|,\s+/;

function titleCase(word: string): string {
  return word
    .split(/([-'’])/)
    .map((part) =>
      /^\p{L}/u.test(part) ? part[0]!.toUpperCase() + part.slice(1).toLowerCase() : part,
    )
    .join("");
}

/** A line (or its first part) that looks like a person's name: 2–4 capitalised words. */
function nameFrom(line: string): string | null {
  const first = line.split(SEPARATORS)[0]!.trim();
  if (HEADINGS.has(first.toLowerCase())) return null;
  const words = first.split(/\s+/);
  if (words.length < 2 || words.length > 4) return null;
  if (!words.every((w) => NAME_WORD.test(w) && /^\p{Lu}/u.test(w))) return null;
  if (words.some((w) => NOT_NAME_WORDS.has(w.toLowerCase()))) return null;
  if (words.filter((w) => !w.endsWith(".")).length < 2) return null;
  // "ALEX EXAMPLE" → "Alex Example"; "Alex McKay" stays as written.
  const allCaps = words.every((w) => w === w.toUpperCase());
  const name = (allCaps ? words.map(titleCase) : words).join(" ");
  return name.length <= RESUME_LIMITS.maxNameChars ? name : null;
}

export function detectName(text: string): string | null {
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, NAME_LINES);
  for (const line of lines) {
    const name = nameFrom(line);
    if (name) return name;
  }
  return null;
}

// Sites that are profiles rather than a portfolio. LinkedIn is never used; the others are
// used only when there is no personal site.
const NEVER =
  /(^|\.)(linkedin\.com|lnkd\.in|twitter\.com|x\.com|facebook\.com|instagram\.com|t\.me|wa\.me|calendly\.com|gmail\.com|outlook\.com|hotmail\.com|yahoo\.com|icloud\.com)$/;
const SHOWCASE =
  /(^|\.)(github\.com|gitlab\.com|behance\.net|dribbble\.com|codepen\.io|medium\.com|dev\.to|notion\.site|carrd\.co|read\.cv|figma\.com)$/;
// Top-level domains accepted for addresses written without http(s)://, so that "Node.js" or
// "config.yaml" aren't mistaken for websites.
const BARE_TLDS = new Set(
  "com net org io dev me co app ai design tech site xyz page studio art info online website so sh ca uk de fr nl es it se no dk fi pl au nz in us eu ch at be ie pt cz jp br mx".split(
    " ",
  ),
);

const URL_LIKE =
  /(?:https?:\/\/)?(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?::\d+)?(?:\/[^\s<>"'()[\]{}|]*)?/gi;

/** Turns "alex.dev/work," into "https://alex.dev/work", or null if it isn't a usable web address. */
export function normalizeUrl(raw: string): string | null {
  let value = raw.trim().replace(/[.,;:!?)\]}>'"]+$/, "");
  const hasScheme = /^https?:\/\//i.test(value);
  // Email addresses and other kinds of link (mailto:, tel:) aren't websites.
  if (value.includes("@") || (!hasScheme && /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(value))) return null;
  if (!hasScheme) {
    const host = value.split("/")[0]!;
    // Written without a scheme: lower-case host and a known top-level domain only (not "ASP.NET").
    if (host !== host.toLowerCase()) return null;
    if (!BARE_TLDS.has(host.split(".").pop()!)) return null;
    value = `https://${value}`;
  }
  if (!isHttpUrl(value) || value.length > RESUME_LIMITS.maxUrlChars) return null;
  const url = new URL(value);
  // Drop a lone trailing slash so "https://alex.dev/" and "alex.dev" match.
  return url.pathname === "/" && !url.search && !url.hash ? url.origin : url.href;
}

type Candidate = { url: string; labelled: boolean; host: string };

function rank(c: Candidate): number {
  if (NEVER.test(c.host)) return 0;
  if (c.labelled) return 3;
  // GitHub, Behance and the like only when there's no personal site (including *.github.io).
  return SHOWCASE.test(c.host) ? 1 : 2;
}

const LABEL =
  /\b(portfolio|website|web site|personal site|homepage|home page|web|site)\b\s*[:：-]?/i;

/** Every web address in the resume's header lines, plus links attached to text in the PDF. */
function candidates(text: string, links: readonly string[]): Candidate[] {
  const found: Candidate[] = [];
  const add = (raw: string, labelled: boolean) => {
    const url = normalizeUrl(raw);
    if (url) found.push({ url, labelled, host: new URL(url).hostname.replace(/^www\./, "") });
  };
  const lines = text
    .split("\n")
    .filter((l) => l.trim())
    .slice(0, HEADER_LINES);
  for (const line of lines) {
    // Email addresses aren't websites: blank them out first.
    const clean = line.replace(/\S+@\S+/g, " ");
    // A label counts for the address right after it: "Portfolio: alex.dev | github.com/alex".
    let from = 0;
    for (const match of clean.matchAll(URL_LIKE)) {
      add(match[0], LABEL.test(clean.slice(from, match.index)));
      from = match.index + match[0].length;
    }
  }
  for (const link of links) add(link, false);
  return found;
}

/**
 * The portfolio URL, if one stands out: a link labelled "Portfolio" or "Website", else a single
 * personal site, else a single GitHub, Behance, Dribbble or similar page. LinkedIn and social
 * profiles are never picked. Two equally likely candidates mean it isn't obvious: null.
 */
export function detectPortfolioUrl(text: string, links: readonly string[] = []): string | null {
  const ranked = candidates(text, links)
    .map((c) => ({ ...c, score: rank(c) }))
    .filter((c) => c.score > 0);
  if (ranked.length === 0) return null;
  const best = Math.max(...ranked.map((c) => c.score));
  const top = [...new Set(ranked.filter((c) => c.score === best).map((c) => c.url))];
  return top.length === 1 ? top[0]! : null;
}

export function detectProfile(text: string, links: readonly string[] = []): DetectedProfile {
  return { applicantName: detectName(text), portfolioUrl: detectPortfolioUrl(text, links) };
}
