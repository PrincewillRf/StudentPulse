import { CAMPUSES } from "@/modules/core/config";
import {
  MAX_POST_BODY_LENGTH,
  type CreatePostInput,
  type LostKind,
  type PostType,
} from "./types";

const VALID_TYPES = new Set<PostType>(["notice", "event", "deal", "lost", "other"]);
const VALID_CAMPUS_IDS = new Set(CAMPUSES.map((c) => c.id));
const VALID_LEVELS = new Set([100, 200, 300, 400, 500]);
const VALID_LOST_KINDS = new Set<LostKind>(["lost", "found"]);

export function validateCreatePostInput(input: CreatePostInput):
  | { ok: true; data: CreatePostInput }
  | { ok: false; fieldErrors: Record<string, string> } {
  const fieldErrors: Record<string, string> = {};

  if (!VALID_TYPES.has(input.type)) {
    fieldErrors.type = "Choose a valid post type.";
  }

  const body = (input.body ?? "").trim();
  if (!body) {
    fieldErrors.body = "Write your post before publishing.";
  } else if (body.length > MAX_POST_BODY_LENGTH) {
    fieldErrors.body = `Keep your post within ${MAX_POST_BODY_LENGTH} characters.`;
  }

  const whereCampusId = input.whereCampusId?.trim() || null;
  if (whereCampusId && !VALID_CAMPUS_IDS.has(whereCampusId)) {
    fieldErrors.whereCampusId = "Select a valid campus for Where.";
  }

  const whereSpot = input.whereSpot?.trim() || null;
  if (whereSpot && whereSpot.length > 120) {
    fieldErrors.whereSpot = "Keep the spot description under 120 characters.";
  }

  let eventDate: string | null = null;
  let eventEndDate: string | null = null;
  let eventTime: string | null = null;
  let eventVenue: string | null = null;
  if (input.type === "event") {
    eventDate = input.eventDate?.trim() || null;
    if (!eventDate) {
      fieldErrors.eventDate = "Event date is required.";
    }
    eventEndDate = input.eventEndDate?.trim() || null;
    if (eventDate && eventEndDate && eventEndDate < eventDate) {
      fieldErrors.eventEndDate = "End date cannot be before the start date.";
    }
    eventTime = input.eventTime?.trim() || null;
    eventVenue = input.eventVenue?.trim() || null;
    if (eventVenue && eventVenue.length > 120) {
      fieldErrors.eventVenue = "Keep the venue under 120 characters.";
    }
  }

  let lostKind: LostKind | null = null;
  let lostDate: string | null = null;
  let lostContact: string | null = null;
  if (input.type === "lost") {
    if (!input.lostKind || !VALID_LOST_KINDS.has(input.lostKind)) {
      fieldErrors.lostKind = "Choose Lost or Found.";
    } else {
      lostKind = input.lostKind;
    }
    lostDate = input.lostDate?.trim() || null;
    lostContact = input.lostContact?.trim() || null;
    if (lostContact && lostContact.length > 120) {
      fieldErrors.lostContact = "Keep contact info under 120 characters.";
    }
  }

  const cleanCampuses = Array.from(
    new Set((input.audienceCampuses ?? []).filter((c) => VALID_CAMPUS_IDS.has(c)))
  );
  if (!input.isAllCampuses && cleanCampuses.length === 0) {
    fieldErrors.audience = "Pick All campuses or at least one campus.";
  }

  const cleanLevels = Array.from(
    new Set((input.narrowLevels ?? []).filter((l) => VALID_LEVELS.has(l)))
  ).sort((a, b) => a - b);

  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, fieldErrors };
  }

  return {
    ok: true,
    data: {
      type: input.type,
      body,
      whereCampusId,
      whereSpot,
      eventDate,
      eventTime,
      eventEndDate,
      eventVenue,
      lostKind,
      lostDate,
      lostContact,
      isAllCampuses: Boolean(input.isAllCampuses),
      audienceCampuses: input.isAllCampuses ? [] : cleanCampuses,
      narrowFacultyId: input.narrowFacultyId || null,
      narrowDepartmentId: input.narrowDepartmentId || null,
      narrowLevels: cleanLevels,
    },
  };
}
