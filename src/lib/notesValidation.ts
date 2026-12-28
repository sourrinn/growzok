export const ALLOWED_SESSION_STATUSES = ["active", "archived"] as const;
export type SessionStatus = (typeof ALLOWED_SESSION_STATUSES)[number];

export const NOTES_LIMITS = {
  MAX_TITLE_LEN: 120,
  MAX_CONTENT_LEN: 5000,
  MAX_URL_LEN: 2048,
  MAX_SEARCH_LEN: 120,
  MAX_CATEGORY_LEN: 48,
  MAX_NODES_PER_SESSION: 200,
  MAX_CONNECTORS_PER_SESSION: 400,
  MIN_POS: 16,
  MAX_POS: 20000,
  MIN_WIDTH: 140,
  MAX_WIDTH: 800,
  MIN_HEIGHT: 60,
  MAX_HEIGHT: 1200,
} as const;

export const ALLOWED_NODE_PATCH_FIELDS = [
  "category",
  "title",
  "content",
  "mediaUrl",
  "isCompleted",
  "position",
  "width",
  "height",
  "metadata",
] as const;

const OBJECT_ID_RE = /^[a-f0-9]{24}$/i;
const CATEGORY_RE = /^[a-z0-9][a-z0-9_-]*$/i;

export class NoteInputError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "NoteInputError";
    this.status = status;
  }
}

export class NoteConflictError extends Error {
  status: number;
  constructor(message: string, status = 409) {
    super(message);
    this.name = "NoteConflictError";
    this.status = status;
  }
}

/** Escape regex metacharacters so MongoDB $regex performs literal substring search safely. */
export function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function isValidObjectIdString(id: unknown): id is string {
  return typeof id === "string" && OBJECT_ID_RE.test(id);
}

export function isValidSessionStatus(status: unknown): status is SessionStatus {
  return status === "active" || status === "archived";
}

export function isValidHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (trimmed.length > NOTES_LIMITS.MAX_URL_LEN) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function normalizePosition(
  pos: unknown,
  fallbackIndex = 0
): { x: number; y: number } {
  const defaultX = 24 + (fallbackIndex % 3) * 300;
  const defaultY = 24 + Math.floor(fallbackIndex / 3) * 210;

  if (!pos || typeof pos !== "object") {
    return { x: defaultX, y: defaultY };
  }

  const record = pos as Record<string, unknown>;
  return {
    x: clampNumber(record.x, NOTES_LIMITS.MIN_POS, NOTES_LIMITS.MAX_POS, defaultX),
    y: clampNumber(record.y, NOTES_LIMITS.MIN_POS, NOTES_LIMITS.MAX_POS, defaultY),
  };
}

export function sanitizeCategory(raw: unknown, fallback = "sticky"): string {
  if (typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > NOTES_LIMITS.MAX_CATEGORY_LEN) return fallback;
  if (!CATEGORY_RE.test(trimmed)) return fallback;
  return trimmed.toLowerCase();
}

export function sanitizeMediaUrl(raw: unknown): string {
  if (raw === undefined || raw === null || raw === "") return "";
  if (typeof raw !== "string") {
    throw new NoteInputError("Image URL must be a string.");
  }
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (!isValidHttpUrl(trimmed)) {
    throw new NoteInputError("Image URL must start with http:// or https:// and be valid.");
  }
  return trimmed;
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/**
 * Strictly allow-list and validate fields permitted in a node PATCH request.
 * Prevents mass-assignment of id, createdAt, dotted MongoDB paths, or oversized values.
 */
export function sanitizeNodePatch(
  raw: Record<string, unknown>
): Record<string, unknown> {
  const clean: Record<string, unknown> = {};

  if ("category" in raw && raw.category !== undefined) {
    if (typeof raw.category !== "string" || !CATEGORY_RE.test(raw.category.trim())) {
      throw new NoteInputError("Invalid element category.");
    }
    clean.category = sanitizeCategory(raw.category);
  }

  if ("title" in raw && raw.title !== undefined) {
    if (typeof raw.title !== "string") {
      throw new NoteInputError("Title must be a string.");
    }
    clean.title = raw.title.trim().slice(0, NOTES_LIMITS.MAX_TITLE_LEN);
  }

  if ("content" in raw && raw.content !== undefined) {
    if (typeof raw.content !== "string") {
      throw new NoteInputError("Content must be a string.");
    }
    clean.content = raw.content.trim().slice(0, NOTES_LIMITS.MAX_CONTENT_LEN);
  }

  if ("mediaUrl" in raw && raw.mediaUrl !== undefined) {
    clean.mediaUrl = sanitizeMediaUrl(raw.mediaUrl);
  }

  if ("isCompleted" in raw && raw.isCompleted !== undefined) {
    clean.isCompleted = Boolean(raw.isCompleted);
  }

  if ("position" in raw && raw.position !== undefined) {
    if (!isPlainObject(raw.position)) {
      throw new NoteInputError("Position must be an object with numeric x and y.");
    }
    const { x, y } = raw.position;
    if (typeof x !== "number" || !Number.isFinite(x) || typeof y !== "number" || !Number.isFinite(y)) {
      throw new NoteInputError("Position coordinates must be finite numbers.");
    }
    clean.position = {
      x: clampNumber(x, NOTES_LIMITS.MIN_POS, NOTES_LIMITS.MAX_POS, NOTES_LIMITS.MIN_POS),
      y: clampNumber(y, NOTES_LIMITS.MIN_POS, NOTES_LIMITS.MAX_POS, NOTES_LIMITS.MIN_POS),
    };
  }

  if ("width" in raw && raw.width !== undefined) {
    clean.width = clampNumber(raw.width, NOTES_LIMITS.MIN_WIDTH, NOTES_LIMITS.MAX_WIDTH, 260);
  }

  if ("height" in raw && raw.height !== undefined) {
    clean.height = clampNumber(raw.height, NOTES_LIMITS.MIN_HEIGHT, NOTES_LIMITS.MAX_HEIGHT, 150);
  }

  if ("metadata" in raw && raw.metadata !== undefined) {
    if (!isPlainObject(raw.metadata)) {
      throw new NoteInputError("Metadata must be a plain object.");
    }
    const safeMeta: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(raw.metadata)) {
      if (k.startsWith("$") || k.includes(".") || k === "__proto__" || k === "constructor" || k === "prototype") {
        continue;
      }
      if (typeof v === "string" || typeof v === "number" || typeof v === "boolean" || v === null) {
        safeMeta[k] = typeof v === "string" ? v.slice(0, 500) : v;
      }
    }
    clean.metadata = safeMeta;
  }

  return clean;
}

export function sanitizeNewNodePayload(raw: Record<string, unknown>, currentCount: number) {
  const category = sanitizeCategory(raw.category, "sticky");
  const title = typeof raw.title === "string" ? raw.title.trim().slice(0, NOTES_LIMITS.MAX_TITLE_LEN) : "";
  const content = typeof raw.content === "string" ? raw.content.trim().slice(0, NOTES_LIMITS.MAX_CONTENT_LEN) : "";
  const mediaUrl = sanitizeMediaUrl(raw.mediaUrl);

  if (!content && !mediaUrl) {
    throw new NoteInputError(
      category === "image"
        ? "Provide an image URL or caption content."
        : "Element content is required."
    );
  }

  const metadata: Record<string, unknown> = {};
  if (isPlainObject(raw.metadata)) {
    for (const [k, v] of Object.entries(raw.metadata)) {
      if (k.startsWith("$") || k.includes(".") || k === "__proto__" || k === "constructor" || k === "prototype") {
        continue;
      }
      if (typeof v === "string" || typeof v === "number" || typeof v === "boolean" || v === null) {
        metadata[k] = typeof v === "string" ? v.slice(0, 500) : v;
      }
    }
  }

  return {
    category,
    title,
    content,
    mediaUrl,
    isCompleted: Boolean(raw.isCompleted),
    metadata,
    position: normalizePosition(raw.position, currentCount),
  };
}
