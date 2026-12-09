export interface VeyraEventRow {
  id: string;
  title: string;
  tags?: string[] | string | null;
  repeat_rule?: unknown;
  recurrence_rule?: unknown;
  is_birthday_like?: boolean | number | null;
  deleted?: number | null;
  start_time_ms?: number | string | null;
  end_time_ms?: number | string | null;
  last_modified_ms?: number | string | null;
}

export interface MatchCandidate {
  eventId: string;
  title: string;
  score: number;
  nameScore: number;
  isClass: boolean;
  isRecurrent: boolean;
}

export type MatchDecision = "auto_link" | "create_class";
export type MatchSource =
  | "auto_high"
  | "auto_recurrent"
  | "auto_low"
  | "auto_created"
  | "user_confirmed";

export interface CourseMatchResult {
  decision: MatchDecision;
  matchSource: MatchSource;
  needsReview: boolean;
  confidence: number;
  matchedEvent: VeyraEventRow | null;
  candidates: MatchCandidate[];
}

const STOPWORDS = new Set([
  "de",
  "la",
  "el",
  "y",
  "en",
  "los",
  "las",
  "del",
  "para",
  "con",
  "a",
  "por",
  "al",
  "e",
  "o",
  "un",
  "una",
]);

const ROMAN_NUMERALS = new Set(["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x"]);

export function normalizeTagSlug(raw: string): string {
  return raw
    .trim()
    .replace(/^#/, "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function parseEventTags(rawTags: unknown): string[] {
  if (!rawTags) return [];
  if (Array.isArray(rawTags)) {
    return rawTags
      .map((t) => String(t).trim().replace(/^#/, "").toLowerCase())
      .filter(Boolean);
  }
  if (typeof rawTags === "string") {
    try {
      const parsed = JSON.parse(rawTags);
      if (Array.isArray(parsed)) {
        return parsed
          .map((t) => String(t).trim().replace(/^#/, "").toLowerCase())
          .filter(Boolean);
      }
    } catch {
      return rawTags
        .split(",")
        .map((t) => t.trim().replace(/^#/, "").toLowerCase())
        .filter(Boolean);
    }
  }
  return [];
}

/**
 * Normalizes a Moodle course title or Veyra event title for semantic comparison.
 * Strips diacritics, academic period/code prefixes, hashtags, and "clase de" prefixes.
 */
export function normalizeCourseName(raw: string): string {
  let s = (raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  // Strip hashtags like #clase, #universidad, #trabajo
  s = s.replace(/#[a-z0-9_-]+/gi, " ");
  // Strip Moodle course codes like TIN-S-NO-7-1, MAT-101, SIS-2026-A
  s = s.replace(/\b[a-z]{2,6}(?:-[a-z0-9]{1,6})+\b/gi, " ");
  // Strip academic years / cycles like "2026 - 2027 cii", "2026-2027 ci", "cii", "c1"
  s = s.replace(/\b20\d{2}\s*[-/]\s*20\d{2}(?:\s*c[i12]+)?\b/gi, " ");
  s = s.replace(/\b(?:cii|ci|c1|c2|virtual|presencial|hibrida)\b/gi, " ");
  s = s.replace(/\b(?:paralelo|grupo)\s+[a-z0-9]+\b/gi, " ");
  // Strip common class prefixes
  s = s.replace(/\b(?:clases?\s+de|materia\s+de|asignatura\s+de|curso\s+de|materia|asignatura)\b/gi, " ");
  // Strip punctuation and collapse whitespace
  s = s.replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  return s;
}

/**
 * Formats a clean readable course title when creating a new class event from a Moodle name.
 */
export function cleanCourseTitleForDisplay(raw: string): string {
  let s = (raw || "").trim();
  s = s.replace(/\b[A-Z]{2,6}(?:-[A-Z0-9]{1,6})+\b/g, " ");
  s = s.replace(/\b20\d{2}\s*[-/]\s*20\d{2}(?:\s*C[I12]+)?\b/gi, " ");
  s = s.replace(/\b(?:VIRTUAL|PRESENCIAL)\b/gi, " ");
  s = s.replace(/^[\s\-–—•|:]+|[\s\-–—•|:]+$/g, "");
  s = s.replace(/\s+/g, " ").trim();
  return s || raw.trim() || "Materia Campus";
}

export function tokenize(normalized: string): string[] {
  return normalized
    .split(/\s+/)
    .filter((tok) => tok.length > 0)
    .filter((tok) => !STOPWORDS.has(tok))
    .filter((tok) => tok.length >= 2 || ROMAN_NUMERALS.has(tok));
}

function tokenMatchScore(a: string, b: string): number {
  if (a === b) return 1.0;
  // Handle abbreviations (e.g. "mkt" vs "marketing", "arq" vs "arquitectura")
  const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a];
  if (shorter.length >= 3 && longer.startsWith(shorter)) {
    return 0.75;
  }
  // Consonant skeleton check for short abbreviations like "mkt" -> "marketing"
  if (shorter.length >= 3 && shorter.length <= 5 && longer.length >= 5) {
    let idx = 0;
    for (const ch of longer) {
      if (ch === shorter[idx]) idx++;
      if (idx === shorter.length) return 0.7;
    }
  }
  return 0;
}

export function computeNameSimilarity(a: string, b: string): number {
  const na = normalizeCourseName(a);
  const nb = normalizeCourseName(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1.0;

  const shorter = na.length <= nb.length ? na : nb;
  const longer = na.length <= nb.length ? nb : na;
  if (shorter.length >= 4 && longer.includes(shorter)) {
    return 0.85;
  }

  const ta = tokenize(na);
  const tb = tokenize(nb);
  if (ta.length === 0 || tb.length === 0) return 0;

  // Greedy bipartite token matching so a token isn't double-counted
  const usedB = new Set<number>();
  let matchSum = 0;
  for (const tokA of ta) {
    let bestVal = 0;
    let bestIdx = -1;
    for (let j = 0; j < tb.length; j++) {
      if (usedB.has(j)) continue;
      const val = tokenMatchScore(tokA, tb[j]);
      if (val > bestVal) {
        bestVal = val;
        bestIdx = j;
      }
    }
    if (bestIdx !== -1 && bestVal > 0) {
      usedB.add(bestIdx);
      matchSum += bestVal;
    }
  }

  const dice = (2 * matchSum) / (ta.length + tb.length);
  return Math.min(0.85, Number(dice.toFixed(4)));
}

export function isClassTagged(ev: VeyraEventRow): boolean {
  const tags = parseEventTags(ev.tags);
  if (tags.includes("clase") || tags.includes("clases")) return true;
  return /(?:^|\s|#)clase(?:s)?\b/i.test(ev.title || "");
}

function hasActiveRecurrence(rule: unknown): boolean {
  if (!rule) return false;
  if (typeof rule === "string") {
    const trimmed = rule.trim();
    if (!trimmed || trimmed === "null" || trimmed === "{}") return false;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === "object" && parsed.type === "yearly") return false;
      return Boolean(parsed);
    } catch {
      return trimmed.length > 0;
    }
  }
  if (typeof rule === "object") {
    const obj = rule as Record<string, unknown>;
    if (obj.type === "yearly") return false;
    return Object.keys(obj).length > 0;
  }
  return false;
}

export function isRecurrentEvent(
  ev: VeyraEventRow,
  titleCounts?: Map<string, number>,
): boolean {
  if (ev.is_birthday_like) return false;
  if (hasActiveRecurrence(ev.repeat_rule) || hasActiveRecurrence(ev.recurrence_rule)) {
    return true;
  }
  if (titleCounts) {
    const norm = normalizeCourseName(ev.title);
    if (norm && (titleCounts.get(norm) ?? 0) >= 2) {
      return true;
    }
  }
  return false;
}

export function matchCourseToEvent(
  courseName: string,
  userEvents: VeyraEventRow[],
  excludedEventIds: Set<string> = new Set(),
): CourseMatchResult {
  const activeEvents = userEvents.filter(
    (ev) => (ev.deleted ?? 0) === 0 && !excludedEventIds.has(ev.id),
  );

  const titleCounts = new Map<string, number>();
  for (const ev of activeEvents) {
    const norm = normalizeCourseName(ev.title);
    if (norm) {
      titleCounts.set(norm, (titleCounts.get(norm) ?? 0) + 1);
    }
  }

  const scored: Array<{ ev: VeyraEventRow; candidate: MatchCandidate }> = [];

  for (const ev of activeEvents) {
    const nameScore = computeNameSimilarity(courseName, ev.title);
    if (nameScore < 0.35) continue;

    const isClass = isClassTagged(ev);
    const isRecurrent = isRecurrentEvent(ev, titleCounts);
    const tags = parseEventTags(ev.tags);

    let signalBoost = 0;
    if (isClass) signalBoost += 0.2;
    if (isRecurrent) signalBoost += 0.15;
    if (tags.includes("universidad")) signalBoost += 0.05;
    if (
      tags.includes("examen") ||
      tags.includes("deberes") ||
      tags.includes("tarea") ||
      tags.includes("trabajo")
    ) {
      signalBoost -= 0.25;
    }
    if (ev.is_birthday_like || tags.includes("personal") || tags.includes("cumpleanos")) {
      signalBoost -= 0.3;
    }

    const score = Math.max(0, Math.min(1, Number((nameScore + signalBoost).toFixed(4))));

    scored.push({
      ev,
      candidate: {
        eventId: ev.id,
        title: ev.title,
        score,
        nameScore,
        isClass,
        isRecurrent,
      },
    });
  }

  scored.sort((a, b) => {
    if (b.candidate.score !== a.candidate.score) {
      return b.candidate.score - a.candidate.score;
    }
    if (b.candidate.isRecurrent !== a.candidate.isRecurrent) {
      return b.candidate.isRecurrent ? 1 : -1;
    }
    if (b.candidate.isClass !== a.candidate.isClass) {
      return b.candidate.isClass ? 1 : -1;
    }
    return b.candidate.nameScore - a.candidate.nameScore;
  });

  const candidates = scored.slice(0, 5).map((s) => s.candidate);
  const top = scored[0];

  if (!top) {
    return {
      decision: "create_class",
      matchSource: "auto_created",
      needsReview: false,
      confidence: 0,
      matchedEvent: null,
      candidates: [],
    };
  }

  const best = top.candidate;
  if (best.score >= 0.7 || best.nameScore >= 0.85) {
    return {
      decision: "auto_link",
      matchSource: best.isRecurrent ? "auto_recurrent" : "auto_high",
      needsReview: false,
      confidence: best.score,
      matchedEvent: top.ev,
      candidates,
    };
  }

  if (best.score >= 0.45) {
    return {
      decision: "auto_link",
      matchSource: "auto_low",
      needsReview: true,
      confidence: best.score,
      matchedEvent: top.ev,
      candidates,
    };
  }

  return {
    decision: "create_class",
    matchSource: "auto_created",
    needsReview: false,
    confidence: best.score,
    matchedEvent: null,
    candidates,
  };
}

function getTimeZoneOffsetMs(utcMs: number, timeZone: string): number {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const parts = fmt.formatToParts(new Date(utcMs));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? "0");
  const tzAsUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour") % 24,
    get("minute"),
    get("second"),
  );
  return tzAsUtc - utcMs;
}

/**
 * Parses an ISO date string into epoch milliseconds.
 * Naive strings without timezone offset (e.g. "2026-10-17T20:00:00") are interpreted
 * in the specified IANA timezone (default "America/Guayaquil").
 */
export function parseCampusIsoToMs(
  iso: string | null | undefined,
  timeZone = "America/Guayaquil",
): number | null {
  if (!iso || typeof iso !== "string") return null;
  const trimmed = iso.trim();
  if (!trimmed) return null;

  if (/([zZ]|[+-]\d{2}:?\d{2})$/.test(trimmed)) {
    const parsed = Date.parse(trimmed);
    return Number.isNaN(parsed) ? null : parsed;
  }

  const m = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m) {
    const fallback = Date.parse(trimmed);
    return Number.isNaN(fallback) ? null : fallback;
  }

  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = Number(m[6] ?? "0");

  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, second);
  try {
    const offset1 = getTimeZoneOffsetMs(utcGuess, timeZone);
    const approx = utcGuess - offset1;
    const offset2 = getTimeZoneOffsetMs(approx, timeZone);
    return utcGuess - offset2;
  } catch {
    return utcGuess;
  }
}
