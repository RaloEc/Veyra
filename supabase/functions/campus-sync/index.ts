import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2";
import {
  cleanCourseTitleForDisplay,
  computeNameSimilarity,
  MatchCandidate,
  matchCourseToEvent,
  MatchSource,
  normalizeCourseName,
  normalizeTagSlug,
  parseCampusIsoToMs,
  parseEventTags,
  VeyraEventRow,
} from "./matcher.ts";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

interface CampusCourseInput {
  institutionId: string;
  courseId: string;
  courseName: string;
}

interface CampusItemInput {
  externalId: string;
  institutionId: string;
  courseId: string;
  courseName: string;
  unitName?: string;
  weekName?: string;
  title: string;
  type: "assignment" | "exam";
  openingDate?: string | null;
  dueDate?: string | null;
  description?: string;
  attachments?: { name: string; url: string }[];
  sourceUrl: string;
  status: "pending" | "submitted" | "finished" | "overdue" | "unknown";
  lastSyncedAt?: string;
}

interface CampusCourseLinkRow {
  id: string;
  user_id: string;
  institution_id: string;
  course_id: string;
  course_name: string;
  event_id: string;
  confidence: number;
  match_source: MatchSource;
  needs_review: boolean;
}

interface CampusItemLinkRow {
  id: string;
  user_id: string;
  institution_id: string;
  external_id: string;
  course_id: string;
  course_event_id: string | null;
  deadline_event_id: string | null;
  reminder_map: Record<string, string> | null;
  item_type: string;
  title: string;
  due_date_iso: string | null;
  status: string;
  source_url: string | null;
}

interface ReminderRow {
  id: string;
  title: string;
  description?: string | null;
  due_date_ms: number | string;
  status: string;
  event_id: string | null;
  deleted: number | null;
  control_level?: string | null;
  priority?: number | null;
  links?: string | null;
  attachments?: string | null;
}

interface TagRow {
  id: string;
  name: string;
  slug: string;
  color: string | null;
}

export interface CourseLinkSummary {
  institutionId: string;
  courseId: string;
  courseName: string;
  eventId: string;
  eventTitle: string;
  confidence: number;
  matchSource: MatchSource;
  needsReview: boolean;
  candidates: MatchCandidate[];
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

function buildDisplayTitle(courseTitle: string, itemTitle: string): string {
  // El recordatorio ya queda enlazado al evento de la materia: no repetirla en el titulo.
  void courseTitle;
  return (itemTitle || "Actividad Campus").trim();
}

function formatTimeInZone(ms: number, timeZone: string): string {
  try {
    return new Date(ms).toLocaleString("es-EC", {
      timeZone,
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return new Date(ms).toISOString();
  }
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function linkifyHtml(escapedText: string): string {
  return escapedText.replace(
    /https?:\/\/[^\s<>"'()]+(?:\([^\s<>"']*\)[^\s<>"'()]*)*/gi,
    (rawUrl) => {
      const cleaned = rawUrl.replace(/[.,;:!?]+$/, "");
      const trailing = rawUrl.slice(cleaned.length);
      return `<a href="${cleaned}" target="_blank" rel="noopener noreferrer">${cleaned}</a>${trailing}`;
    },
  );
}

interface AttachmentEntry {
  name: string;
  uri: string;
}

function parseStoredAttachments(raw?: string | null): AttachmentEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: AttachmentEntry[] = [];
    for (const entry of parsed) {
      if (typeof entry === "string" && entry.trim()) {
        const uri = entry.trim();
        out.push({ name: uri.split("/").pop() || "Archivo", uri });
      } else if (entry && typeof entry === "object" && typeof entry.uri === "string" && entry.uri.trim()) {
        out.push({
          name: typeof entry.name === "string" && entry.name.trim() ? entry.name.trim() : "Archivo",
          uri: entry.uri.trim(),
        });
      }
    }
    return out;
  } catch {
    return [];
  }
}

function mergeCampusAttachments(
  existingRaw: string | null | undefined,
  campusAttachments: { name: string; url: string }[] | undefined,
): string | null {
  const existing = parseStoredAttachments(existingRaw);
  const byUri = new Map<string, AttachmentEntry>();
  for (const att of existing) {
    byUri.set(att.uri, att);
  }
  for (const att of campusAttachments ?? []) {
    const uri = (att?.url || "").trim();
    if (!uri) continue;
    const name = (att?.name || "").trim() || uri.split("/").pop()?.split("?")[0] || "Archivo EVAUG";
    if (!byUri.has(uri)) {
      byUri.set(uri, { name, uri });
    }
  }
  const merged = Array.from(byUri.values());
  return merged.length > 0 ? JSON.stringify(merged) : null;
}

function buildDescription(
  item: CampusItemInput,
  courseTitle: string,
  openMs: number | null,
  dueMs: number | null,
  timeZone: string,
): string {
  const metaLines: string[] = [];
  metaLines.push(`<strong>Materia:</strong> ${escapeHtml(courseTitle)}`);
  const meta = [item.unitName, item.weekName].filter(Boolean).join(" • ");
  if (meta) {
    metaLines.push(`<strong>Ubicación:</strong> ${escapeHtml(meta)}`);
  }
  if (openMs !== null) {
    metaLines.push(`<strong>Apertura:</strong> ${escapeHtml(formatTimeInZone(openMs, timeZone))}`);
  }
  if (dueMs !== null) {
    metaLines.push(`<strong>Cierre:</strong> ${escapeHtml(formatTimeInZone(dueMs, timeZone))}`);
  }

  const blocks: string[] = [`<p>${metaLines.join("<br>")}</p>`];

  if (item.description) {
    const normalized = item.description
      .replace(/\r\n/g, "\n")
      .split("\n")
      .map((line) => line.replace(/[ \t]+/g, " ").trim())
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

    if (normalized) {
      const clipped = normalized.length > 800 ? `${normalized.slice(0, 797)}...` : normalized;
      const paragraphs = clipped.split(/\n{2,}/);
      for (const para of paragraphs) {
        const htmlLines = para
          .split("\n")
          .map((l) => linkifyHtml(escapeHtml(l)))
          .join("<br>");
        blocks.push(`<p>${htmlLines}</p>`);
      }
    }
  }

  if (item.sourceUrl) {
    const safeUrl = escapeHtml(item.sourceUrl);
    blocks.push(
      `<p><a href="${safeUrl}" target="_blank" rel="noopener noreferrer">Abrir en EVAUG ↗</a></p>`,
    );
  }

  return blocks.join("");
}

async function createTagHelper(adminClient: SupabaseClient, userId: string) {
  const { data: existingTags } = await adminClient
    .from("tags")
    .select("id, name, slug, color")
    .eq("user_id", userId);

  const slugMap = new Map<string, TagRow>();
  for (const t of (existingTags ?? []) as TagRow[]) {
    slugMap.set(t.slug, t);
  }

  return async function ensureTagsForItem(
    itemType: "event" | "reminder",
    itemId: string,
    tagNames: string[],
  ): Promise<void> {
    const cleanSlugs = Array.from(
      new Set(
        tagNames
          .map((t) => ({ raw: t.trim().replace(/^#/, ""), slug: normalizeTagSlug(t) }))
          .filter((x) => x.slug.length > 0),
      ),
    );
    if (cleanSlugs.length === 0) return;

    const nowMs = Date.now();
    const itemTagRows: Array<{
      user_id: string;
      item_type: string;
      item_id: string;
      tag_id: string;
    }> = [];

    for (const { raw, slug } of cleanSlugs) {
      let tag = slugMap.get(slug);
      if (!tag) {
        const newTag: TagRow = {
          id: crypto.randomUUID(),
          name: raw.toLowerCase(),
          slug,
          color: slug === "clase" ? "#6366F1" : "#3B82F6",
        };
        const { data: inserted, error: insertErr } = await adminClient
          .from("tags")
          .upsert(
            {
              id: newTag.id,
              user_id: userId,
              name: newTag.name,
              slug: newTag.slug,
              color: newTag.color,
              created_at: nowMs,
              updated_at: nowMs,
            },
            { onConflict: "user_id,slug" },
          )
          .select("id, name, slug, color")
          .single();

        if (insertErr) {
          console.warn("[campus-sync] tag upsert warning:", insertErr.message);
          continue;
        }
        tag = (inserted as TagRow) ?? newTag;
        slugMap.set(slug, tag);
      }

      itemTagRows.push({
        user_id: userId,
        item_type: itemType,
        item_id: itemId,
        tag_id: tag.id,
      });
    }

    if (itemTagRows.length > 0) {
      const { error: linkErr } = await adminClient
        .from("item_tags")
        .upsert(itemTagRows, { onConflict: "item_type,item_id,tag_id" });
      if (linkErr) {
        console.warn("[campus-sync] item_tags upsert warning:", linkErr.message);
      }
    }
  };
}

function mergeCandidatesWithClassEvents(
  matchedCandidates: MatchCandidate[],
  userEvents: VeyraEventRow[],
  excludedEventIds: Set<string>,
): MatchCandidate[] {
  const seen = new Set(matchedCandidates.map((c) => c.eventId));
  const merged = [...matchedCandidates];

  for (const ev of userEvents) {
    if ((ev.deleted ?? 0) !== 0 || excludedEventIds.has(ev.id) || seen.has(ev.id)) continue;
    const tags = parseEventTags(ev.tags);
    const isClass = tags.includes("clase") || /(?:^|\s|#)clase(?:s)?\b/i.test(ev.title || "");
    if (!isClass) continue;
    seen.add(ev.id);
    merged.push({
      eventId: ev.id,
      title: ev.title,
      score: 0.25,
      nameScore: 0.25,
      isClass: true,
      isRecurrent: Boolean(ev.repeat_rule || ev.recurrence_rule),
    });
    if (merged.length >= 12) break;
  }

  return merged;
}

async function handleSync(
  adminClient: SupabaseClient,
  userId: string,
  items: CampusItemInput[],
  timeZone: string,
  courses: CampusCourseInput[] = [],
): Promise<Response> {
  if (!Array.isArray(items)) {
    return jsonResponse({ error: "items must be an array" }, 400);
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const ensureTagsForItem = await createTagHelper(adminClient, userId);

  const [eventsRes, remindersRes, courseLinksRes, itemLinksRes] = await Promise.all([
    adminClient
      .from("events")
      .select(
        "id, title, tags, repeat_rule, recurrence_rule, is_birthday_like, deleted, start_time_ms, end_time_ms, last_modified_ms",
      )
      .eq("user_id", userId)
      .eq("deleted", 0),
    adminClient
      .from("reminders")
      .select("id, title, description, due_date_ms, status, event_id, deleted, control_level, priority, links, attachments")
      .eq("user_id", userId)
      .eq("deleted", 0),
    adminClient
      .from("campus_course_links")
      .select("*")
      .eq("user_id", userId),
    adminClient
      .from("campus_item_links")
      .select("*")
      .eq("user_id", userId),
  ]);

  if (eventsRes.error) throw eventsRes.error;
  if (remindersRes.error) throw remindersRes.error;
  if (courseLinksRes.error) throw courseLinksRes.error;
  if (itemLinksRes.error) throw itemLinksRes.error;

  const userEvents = (eventsRes.data ?? []) as VeyraEventRow[];
  const userReminders = (remindersRes.data ?? []) as ReminderRow[];
  const existingCourseLinks = (courseLinksRes.data ?? []) as CampusCourseLinkRow[];
  const existingItemLinks = (itemLinksRes.data ?? []) as CampusItemLinkRow[];

  const eventById = new Map(userEvents.map((e) => [e.id, e]));
  const reminderById = new Map(userReminders.map((r) => [r.id, r]));
  const courseLinkMap = new Map(
    existingCourseLinks.map((c) => [`${c.institution_id}:${c.course_id}`, c]),
  );
  const itemLinkMap = new Map(
    existingItemLinks.map((i) => [`${i.institution_id}:${i.external_id}`, i]),
  );

  // Exclude events created as activity deadlines from being matched as parent classes
  const excludedDeadlineEventIds = new Set<string>(
    existingItemLinks
      .map((l) => l.deadline_event_id)
      .filter((id): id is string => Boolean(id)),
  );

  // 1. Resolve courses -> Veyra class events
  const uniqueCourses = new Map<string, CampusCourseInput>();
  if (Array.isArray(courses)) {
    for (const c of courses) {
      if (!c?.institutionId || !c?.courseId) continue;
      const key = `${c.institutionId}:${c.courseId}`;
      if (!uniqueCourses.has(key)) {
        uniqueCourses.set(key, {
          institutionId: c.institutionId,
          courseId: c.courseId,
          courseName: c.courseName || "Materia Campus",
        });
      }
    }
  }
  for (const item of items) {
    if (!item.institutionId || !item.courseId) continue;
    const key = `${item.institutionId}:${item.courseId}`;
    if (!uniqueCourses.has(key)) {
      uniqueCourses.set(key, {
        institutionId: item.institutionId,
        courseId: item.courseId,
        courseName: item.courseName || "Materia Campus",
      });
    }
  }

  const courseSummaries = new Map<string, CourseLinkSummary>();

  for (const [courseKey, course] of uniqueCourses) {
    const existing = courseLinkMap.get(courseKey);
    const linkedEvent = existing ? eventById.get(existing.event_id) : undefined;

    if (existing && linkedEvent) {
      const matchPreview = matchCourseToEvent(
        course.courseName,
        userEvents,
        excludedDeadlineEventIds,
      );
      courseSummaries.set(courseKey, {
        institutionId: course.institutionId,
        courseId: course.courseId,
        courseName: course.courseName,
        eventId: linkedEvent.id,
        eventTitle: linkedEvent.title,
        confidence: existing.confidence,
        matchSource: existing.match_source,
        needsReview: existing.needs_review,
        candidates: mergeCandidatesWithClassEvents(
          matchPreview.candidates,
          userEvents,
          excludedDeadlineEventIds,
        ),
      });
      continue;
    }

    const match = matchCourseToEvent(
      course.courseName,
      userEvents,
      excludedDeadlineEventIds,
    );

    let targetEventId = "";
    let targetEventTitle = "";

    if (match.decision === "auto_link" && match.matchedEvent) {
      targetEventId = match.matchedEvent.id;
      targetEventTitle = match.matchedEvent.title;

      const currentTags = parseEventTags(match.matchedEvent.tags);
      if (!currentTags.includes("clase")) {
        const updatedTags = Array.from(new Set([...currentTags, "clase"]));
        const { error: tagUpdateErr } = await adminClient
          .from("events")
          .update({
            tags: updatedTags,
            updated_at_ms: nowMs,
            last_modified_ms: nowMs,
          })
          .eq("id", targetEventId)
          .eq("user_id", userId);

        if (!tagUpdateErr) {
          match.matchedEvent.tags = updatedTags;
          await ensureTagsForItem("event", targetEventId, updatedTags);
        }
      }
    } else {
      const newEventId = crypto.randomUUID();
      const readableTitle = cleanCourseTitleForDisplay(course.courseName);
      const classTags = ["clase", "universidad"];

      const { error: insertClassErr } = await adminClient.from("events").insert({
        id: newEventId,
        user_id: userId,
        title: readableTitle,
        description: `Materia sincronizada desde EVAUG (${course.courseName})`,
        start_time_ms: nowMs,
        end_time_ms: nowMs + 3600_000,
        location: "EVAUG • Campus Virtual",
        color: "#6366F1",
        notification_offset_min: 15,
        notification_offsets: JSON.stringify([15]),
        tags: classTags,
        is_all_day: false,
        is_birthday_like: false,
        control_level: "normal",
        created_at_ms: nowMs,
        updated_at_ms: nowMs,
        last_modified_ms: nowMs,
        deleted: 0,
      });

      if (insertClassErr) throw insertClassErr;

      await ensureTagsForItem("event", newEventId, classTags);

      targetEventId = newEventId;
      targetEventTitle = readableTitle;

      const createdRow: VeyraEventRow = {
        id: newEventId,
        title: readableTitle,
        tags: classTags,
        deleted: 0,
        start_time_ms: nowMs,
        end_time_ms: nowMs + 3600_000,
        last_modified_ms: nowMs,
      };
      userEvents.push(createdRow);
      eventById.set(newEventId, createdRow);
    }

    const { data: savedLink, error: saveLinkErr } = await adminClient
      .from("campus_course_links")
      .upsert(
        {
          user_id: userId,
          institution_id: course.institutionId,
          course_id: course.courseId,
          course_name: course.courseName,
          event_id: targetEventId,
          confidence: match.confidence,
          match_source: match.matchSource,
          needs_review: match.needsReview,
          updated_at: nowIso,
        },
        { onConflict: "user_id,institution_id,course_id" },
      )
      .select("*")
      .single();

    if (saveLinkErr) throw saveLinkErr;
    courseLinkMap.set(courseKey, savedLink as CampusCourseLinkRow);

    courseSummaries.set(courseKey, {
      institutionId: course.institutionId,
      courseId: course.courseId,
      courseName: course.courseName,
      eventId: targetEventId,
      eventTitle: targetEventTitle,
      confidence: match.confidence,
      matchSource: match.matchSource,
      needsReview: match.needsReview,
      candidates: mergeCandidatesWithClassEvents(
        match.candidates,
        userEvents,
        excludedDeadlineEventIds,
      ),
    });
  }

  // 2. Upsert deadline events & reminders for each CampusItem
  let created = 0;
  let updated = 0;
  let completed = 0;
  let unchanged = 0;

  for (const item of items) {
    if (!item.externalId || !item.institutionId) continue;

    const courseKey = `${item.institutionId}:${item.courseId}`;
    const courseSummary = courseSummaries.get(courseKey);
    const courseEventId = courseSummary?.eventId ?? null;
    const courseDisplayName = courseSummary?.eventTitle ?? item.courseName;

    const itemKey = `${item.institutionId}:${item.externalId}`;
    const existingLink = itemLinkMap.get(itemKey);

    const dueMs = parseCampusIsoToMs(item.dueDate, timeZone);
    const openMs = parseCampusIsoToMs(item.openingDate, timeZone);
    const isDone = item.status === "submitted" || item.status === "finished";

    const displayTitle = buildDisplayTitle(courseDisplayName, item.title);
    const description = buildDescription(item, courseDisplayName, openMs, dueMs, timeZone);
    const courseSlug = normalizeTagSlug(courseDisplayName);
    const itemTags = Array.from(
      new Set(
        ["universidad", item.type === "exam" ? "examen" : "deberes", courseSlug].filter(Boolean),
      ),
    );

    let itemHadChange = false;
    const oldReminderMap: Record<string, string> = { ...(existingLink?.reminder_map ?? {}) };
    let nextReminderMap: Record<string, string> = { ...oldReminderMap };

    // 2a. Clean up legacy extra deadline event (activities sync as reminders only, linked to the class event)
    if (
      existingLink?.deadline_event_id &&
      existingLink.deadline_event_id !== courseEventId
    ) {
      const legacyEv = eventById.get(existingLink.deadline_event_id);
      if (legacyEv) {
        const { error: delEvErr } = await adminClient
          .from("events")
          .update({
            deleted: 1,
            updated_at_ms: nowMs,
            last_modified_ms: nowMs,
          })
          .eq("id", existingLink.deadline_event_id)
          .eq("user_id", userId);
        if (delEvErr) throw delEvErr;
        legacyEv.deleted = 1;
        itemHadChange = true;
      }
    }

    // 2b. Upsert or Complete single Reminder per activity
    if (isDone) {
      const linkedReminderIds = Array.from(
        new Set(Object.values(oldReminderMap).filter(Boolean)),
      );
      for (const remId of linkedReminderIds) {
        const existingRem = reminderById.get(remId);
        if (existingRem && existingRem.status !== "completed") {
          const { error: compErr } = await adminClient
            .from("reminders")
            .update({
              status: "completed",
              next_attempt_ms: null,
              last_modified_ms: nowMs,
            })
            .eq("id", remId)
            .eq("user_id", userId);

          if (compErr) throw compErr;
          existingRem.status = "completed";
          completed += 1;
          itemHadChange = true;
        }
      }
    } else if (dueMs !== null && dueMs > nowMs) {
      let targetDueMs = dueMs;
      if (item.type === "exam") {
        const baseMs =
          openMs !== null && openMs < dueMs && dueMs - openMs <= 12 * 3600_000
            ? openMs
            : dueMs;
        // El recordatorio se crea exactamente a la hora de apertura del examen
        targetDueMs = baseMs;
      }

      const remTitle = displayTitle;
      const controlLevel = item.type === "exam" ? "critical" : "normal";
      const priority = item.type === "exam" ? 2 : 1;
      const linksJson = JSON.stringify(item.sourceUrl ? [item.sourceUrl] : []);

      let primaryId: string | undefined =
        oldReminderMap.main ?? oldReminderMap["2h"] ?? oldReminderMap["24h"];

      // Adopt matching manual reminder if unlinked
      if (!primaryId) {
        const manualRem = userReminders.find((r) => {
          const rDue = Number(r.due_date_ms ?? 0);
          if (Math.abs(rDue - dueMs) > 24 * 3600_000) return false;
          const sim = Math.max(
            computeNameSimilarity(displayTitle, r.title),
            computeNameSimilarity(item.title, r.title),
          );
          return sim >= 0.75;
        });
        if (manualRem) {
          primaryId = manualRem.id;
        }
      }

      // Soft-delete duplicate legacy slot reminders (e.g. both 24h & 2h) keeping primaryId
      const duplicateIds = Array.from(
        new Set(
          Object.values(oldReminderMap).filter(
            (id): id is string => Boolean(id) && id !== primaryId,
          ),
        ),
      );
      for (const dupId of duplicateIds) {
        const dupRem = reminderById.get(dupId);
        if (dupRem) {
          const { error: delRemErr } = await adminClient
            .from("reminders")
            .update({
              deleted: 1,
              deleted_at_ms: nowMs,
              last_modified_ms: nowMs,
            })
            .eq("id", dupId)
            .eq("user_id", userId);
          if (delRemErr) throw delRemErr;
          dupRem.deleted = 1;
          itemHadChange = true;
        }
      }

      const existingRem = primaryId ? reminderById.get(primaryId) : undefined;
      if (existingRem) {
        if (existingRem.status !== "completed") {
          const shouldUpdateDue =
            existingLink?.due_date_iso !== (item.dueDate ?? null) ||
            !existingLink?.reminder_map?.main;
          const nextDueMs = shouldUpdateDue
            ? targetDueMs
            : Number(existingRem.due_date_ms);
          const mergedAttachmentsJson = mergeCampusAttachments(
            existingRem.attachments,
            item.attachments,
          );

          const needsUpdate =
            existingRem.title !== remTitle ||
            (existingRem.description ?? null) !== description ||
            existingRem.event_id !== courseEventId ||
            Number(existingRem.due_date_ms) !== nextDueMs ||
            existingRem.control_level !== controlLevel ||
            Number(existingRem.priority ?? 1) !== priority ||
            (existingRem.links ?? null) !== linksJson ||
            (existingRem.attachments ?? null) !== mergedAttachmentsJson;

          if (needsUpdate) {
            const { error: remUpdErr } = await adminClient
              .from("reminders")
              .update({
                title: remTitle,
                description,
                due_date_ms: nextDueMs,
                next_attempt_ms: nextDueMs,
                control_level: controlLevel,
                priority,
                links: linksJson,
                attachments: mergedAttachmentsJson,
                event_id: courseEventId,
                offset_minutes: null,
                last_modified_ms: nowMs,
              })
              .eq("id", existingRem.id)
              .eq("user_id", userId);

            if (remUpdErr) throw remUpdErr;
            await ensureTagsForItem("reminder", existingRem.id, itemTags);
            existingRem.title = remTitle;
            existingRem.description = description;
            existingRem.due_date_ms = nextDueMs;
            existingRem.event_id = courseEventId;
            existingRem.control_level = controlLevel;
            existingRem.priority = priority;
            existingRem.links = linksJson;
            existingRem.attachments = mergedAttachmentsJson;
            itemHadChange = true;
          }
        }
      } else {
        const newRemId = crypto.randomUUID();
        const initialAttachmentsJson = mergeCampusAttachments(null, item.attachments);
        const { error: remInsErr } = await adminClient.from("reminders").insert({
          id: newRemId,
          user_id: userId,
          title: remTitle,
          description,
          due_date_ms: targetDueMs,
          control_level: controlLevel,
          priority,
          status: "pending",
          next_attempt_ms: targetDueMs,
          retry_count: 0,
          max_retries: 3,
          last_modified_ms: nowMs,
          deleted: 0,
          links: linksJson,
          attachments: initialAttachmentsJson,
          event_id: courseEventId,
          offset_minutes: null,
        });

        if (remInsErr) throw remInsErr;
        await ensureTagsForItem("reminder", newRemId, itemTags);
        primaryId = newRemId;
        const createdRem: ReminderRow = {
          id: newRemId,
          title: remTitle,
          description,
          due_date_ms: targetDueMs,
          status: "pending",
          event_id: courseEventId,
          deleted: 0,
          control_level: controlLevel,
          priority,
          links: linksJson,
          attachments: initialAttachmentsJson,
        };
        userReminders.push(createdRem);
        reminderById.set(newRemId, createdRem);
        itemHadChange = true;
      }

      nextReminderMap = primaryId ? { main: primaryId } : {};
    }

    // 2c. Upsert campus_item_links
    const { error: itemLinkErr } = await adminClient.from("campus_item_links").upsert(
      {
        user_id: userId,
        institution_id: item.institutionId,
        external_id: item.externalId,
        course_id: item.courseId,
        course_event_id: courseEventId,
        deadline_event_id: null,
        reminder_map: nextReminderMap,
        item_type: item.type,
        title: item.title,
        due_date_iso: item.dueDate ?? null,
        status: item.status,
        source_url: item.sourceUrl ?? null,
        last_synced_at: nowIso,
        updated_at: nowIso,
      },
      { onConflict: "user_id,institution_id,external_id" },
    );

    if (itemLinkErr) throw itemLinkErr;

    if (!existingLink) {
      created += 1;
    } else if (itemHadChange || existingLink.status !== item.status) {
      updated += 1;
    } else {
      unchanged += 1;
    }
  }

  return jsonResponse({
    success: true,
    syncedAt: nowIso,
    stats: {
      total: items.length,
      created,
      updated,
      completed,
      unchanged,
    },
    courseLinks: Array.from(courseSummaries.values()),
  });
}

async function handleConfirmCourseLink(
  adminClient: SupabaseClient,
  userId: string,
  body: {
    institutionId?: string;
    courseId?: string;
    courseName?: string;
    eventId?: string;
  },
): Promise<Response> {
  const { institutionId, courseId, courseName, eventId } = body;
  if (!institutionId || !courseId || !eventId) {
    return jsonResponse(
      { error: "institutionId, courseId, and eventId are required" },
      400,
    );
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const ensureTagsForItem = await createTagHelper(adminClient, userId);

  const { data: targetEvent, error: evErr } = await adminClient
    .from("events")
    .select("id, title, tags, deleted")
    .eq("id", eventId)
    .eq("user_id", userId)
    .eq("deleted", 0)
    .maybeSingle();

  if (evErr) throw evErr;
  if (!targetEvent) {
    return jsonResponse({ error: "Target event not found" }, 404);
  }

  // Ensure "clase" tag on confirmed event
  const existingTags = parseEventTags(targetEvent.tags);
  if (!existingTags.includes("clase")) {
    const newTags = Array.from(new Set([...existingTags, "clase"]));
    await adminClient
      .from("events")
      .update({
        tags: newTags,
        updated_at_ms: nowMs,
        last_modified_ms: nowMs,
      })
      .eq("id", eventId)
      .eq("user_id", userId);
    await ensureTagsForItem("event", eventId, newTags);
  }

  const resolvedCourseName = courseName || targetEvent.title;
  const { error: upsertErr } = await adminClient
    .from("campus_course_links")
    .upsert(
      {
        user_id: userId,
        institution_id: institutionId,
        course_id: courseId,
        course_name: resolvedCourseName,
        event_id: eventId,
        confidence: 1.0,
        match_source: "user_confirmed",
        needs_review: false,
        updated_at: nowIso,
      },
      { onConflict: "user_id,institution_id,course_id" },
    );

  if (upsertErr) throw upsertErr;

  // Re-link any existing campus_item_links and reminders for this course
  const { data: linkedItems, error: liErr } = await adminClient
    .from("campus_item_links")
    .select("id, reminder_map")
    .eq("user_id", userId)
    .eq("institution_id", institutionId)
    .eq("course_id", courseId);

  if (liErr) throw liErr;

  const reminderIdsToRelink: string[] = [];
  for (const li of (linkedItems ?? []) as Array<{
    id: string;
    reminder_map: Record<string, string> | null;
  }>) {
    if (li.reminder_map) {
      for (const remId of Object.values(li.reminder_map)) {
        if (remId) reminderIdsToRelink.push(remId);
      }
    }
  }

  await adminClient
    .from("campus_item_links")
    .update({ course_event_id: eventId, updated_at: nowIso })
    .eq("user_id", userId)
    .eq("institution_id", institutionId)
    .eq("course_id", courseId);

  if (reminderIdsToRelink.length > 0) {
    await adminClient
      .from("reminders")
      .update({ event_id: eventId, last_modified_ms: nowMs })
      .in("id", reminderIdsToRelink)
      .eq("user_id", userId);
  }

  return jsonResponse({
    success: true,
    courseLink: {
      institutionId,
      courseId,
      courseName: resolvedCourseName,
      eventId,
      eventTitle: targetEvent.title,
      confidence: 1.0,
      matchSource: "user_confirmed" as MatchSource,
      needsReview: false,
      candidates: [],
    },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!jwt) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: `Bearer ${jwt}` } },
      auth: { persistSession: false },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser(jwt);
    if (userErr || !userData?.user) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }
    const userId = userData.user.id;

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false },
    });

    const body = await req.json();
    const action = body?.action ?? "sync";

    if (action === "confirm_course_link") {
      return await handleConfirmCourseLink(adminClient, userId, body);
    }

    const items = (body?.items ?? []) as CampusItemInput[];
    const courses = (Array.isArray(body?.courses) ? body.courses : []) as CampusCourseInput[];
    const timeZone =
      typeof body?.timezone === "string" && body.timezone.trim()
        ? body.timezone.trim()
        : "America/Guayaquil";

    return await handleSync(adminClient, userId, items, timeZone, courses);
  } catch (err) {
    console.error("[campus-sync] unhandled error:", err);
    return jsonResponse(
      { error: err instanceof Error ? err.message : "Internal server error" },
      500,
    );
  }
});
