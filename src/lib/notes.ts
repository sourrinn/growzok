import { ObjectId } from "mongodb";
import { getDb } from "@/lib/mongodb";
import {
  type CanvasConnector,
  type CanvasNode,
  type NoteSession,
  type NoteSessionDoc,
  serializeNoteSession,
} from "@/types/note";
import {
  NOTES_LIMITS,
  NoteConflictError,
  NoteInputError,
  escapeRegex,
  isValidObjectIdString,
  isValidSessionStatus,
  sanitizeNewNodePayload,
  sanitizeNodePatch,
} from "@/lib/notesValidation";

const COLLECTION = "note_sessions";

async function collection() {
  const db = await getDb();
  return db.collection<NoteSessionDoc>(COLLECTION);
}

function assertValidSessionId(sessionId: string): ObjectId {
  if (!isValidObjectIdString(sessionId)) {
    throw new NoteInputError("Invalid session ID.", 400);
  }
  return new ObjectId(sessionId);
}

// List sessions for the left sidebar
export async function listSessions(
  userId: string,
  options: { status?: "active" | "archived"; search?: string } = {}
): Promise<NoteSession[]> {
  const col = await collection();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const query: any = { userId };

  query.status = isValidSessionStatus(options.status) ? options.status : "active";

  if (options.search && options.search.trim()) {
    const safeSearch = escapeRegex(
      options.search.trim().slice(0, NOTES_LIMITS.MAX_SEARCH_LEN)
    );
    query.$or = [
      { title: { $regex: safeSearch, $options: "i" } },
      { "nodes.content": { $regex: safeSearch, $options: "i" } },
      { "nodes.title": { $regex: safeSearch, $options: "i" } },
    ];
  }

  const docs = await col
    .find(query)
    .sort({ isPinned: -1, updatedAt: -1 })
    .toArray();

  return docs.map(serializeNoteSession);
}

// Create a new session thread
export async function createSession(
  userId: string,
  title?: string,
  initialContent?: string
): Promise<NoteSession> {
  const col = await collection();
  const now = new Date();
  const safeTitle =
    typeof title === "string" && title.trim()
      ? title.trim().slice(0, NOTES_LIMITS.MAX_TITLE_LEN)
      : "Untitled Session";

  const trimmedInitial =
    typeof initialContent === "string"
      ? initialContent.trim().slice(0, NOTES_LIMITS.MAX_CONTENT_LEN)
      : "";

  const initialNodes: CanvasNode[] = trimmedInitial
    ? [
        {
          id: new ObjectId().toString(),
          category: "optimistic",
          title: "",
          content: trimmedInitial,
          position: { x: 24, y: 24 },
          createdAt: now.toISOString(),
          updatedAt: now.toISOString(),
        },
      ]
    : [];

  const doc: Omit<NoteSessionDoc, "_id"> = {
    userId,
    title: safeTitle,
    nodes: initialNodes,
    connectors: [],
    isPinned: false,
    status: "active",
    createdAt: now,
    updatedAt: now,
  };

  const res = await col.insertOne(doc as NoteSessionDoc);
  return serializeNoteSession({ ...doc, _id: res.insertedId });
}

// Fetch a single session by ID
export async function getSession(
  userId: string,
  sessionId: string
): Promise<NoteSession | null> {
  const oid = assertValidSessionId(sessionId);
  const col = await collection();
  const doc = await col.findOne({ _id: oid, userId });
  return doc ? serializeNoteSession(doc) : null;
}

// Update session title, pin, or status
export async function updateSession(
  userId: string,
  sessionId: string,
  patch: { title?: string; isPinned?: boolean; status?: "active" | "archived" }
): Promise<NoteSession | null> {
  const oid = assertValidSessionId(sessionId);
  const col = await collection();
  const now = new Date();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const updateData: any = { updatedAt: now };
  if (patch.title !== undefined) {
    if (typeof patch.title !== "string" || !patch.title.trim()) {
      throw new NoteInputError("Session title cannot be empty.");
    }
    updateData.title = patch.title.trim().slice(0, NOTES_LIMITS.MAX_TITLE_LEN);
  }
  if (patch.isPinned !== undefined) updateData.isPinned = Boolean(patch.isPinned);
  if (patch.status !== undefined) {
    if (!isValidSessionStatus(patch.status)) {
      throw new NoteInputError("Invalid session status.");
    }
    updateData.status = patch.status;
  }

  const res = await col.findOneAndUpdate(
    { _id: oid, userId },
    { $set: updateData },
    { returnDocument: "after" }
  );

  return res ? serializeNoteSession(res) : null;
}

// Delete session
export async function deleteSession(
  userId: string,
  sessionId: string
): Promise<boolean> {
  const oid = assertValidSessionId(sessionId);
  const col = await collection();
  const res = await col.deleteOne({ _id: oid, userId });
  return res.deletedCount > 0;
}

// Node CRUD within session
export async function addNodeToSession(
  userId: string,
  sessionId: string,
  nodeData: Omit<CanvasNode, "id" | "createdAt" | "updatedAt">
): Promise<NoteSession | null> {
  const oid = assertValidSessionId(sessionId);
  const col = await collection();

  const existing = await col.findOne(
    { _id: oid, userId },
    { projection: { nodes: 1 } }
  );
  if (!existing) return null;

  const currentCount = Array.isArray(existing.nodes) ? existing.nodes.length : 0;
  if (currentCount >= NOTES_LIMITS.MAX_NODES_PER_SESSION) {
    throw new NoteInputError(
      `Maximum of ${NOTES_LIMITS.MAX_NODES_PER_SESSION} elements per session reached.`,
      400
    );
  }

  const safeData = sanitizeNewNodePayload(nodeData as Record<string, unknown>, currentCount);
  const now = new Date();
  const newNode: CanvasNode = {
    ...safeData,
    id: new ObjectId().toString(),
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };

  const res = await col.findOneAndUpdate(
    { _id: oid, userId },
    {
      $push: { nodes: newNode },
      $set: { updatedAt: now },
    },
    { returnDocument: "after" }
  );

  return res ? serializeNoteSession(res) : null;
}

export async function updateNodeInSession(
  userId: string,
  sessionId: string,
  nodeId: string,
  patch: Partial<Omit<CanvasNode, "id" | "createdAt" | "updatedAt">>
): Promise<NoteSession | null> {
  const oid = assertValidSessionId(sessionId);
  if (!nodeId || typeof nodeId !== "string") {
    throw new NoteInputError("Invalid node ID.");
  }

  const cleanPatch = sanitizeNodePatch(patch as Record<string, unknown>);
  if (Object.keys(cleanPatch).length === 0) {
    throw new NoteInputError("No valid fields provided to update.");
  }

  const col = await collection();
  const now = new Date();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const setFields: any = {
    updatedAt: now,
    "nodes.$[elem].updatedAt": now.toISOString(),
  };

  for (const [key, val] of Object.entries(cleanPatch)) {
    setFields[`nodes.$[elem].${key}`] = val;
  }

  const res = await col.findOneAndUpdate(
    { _id: oid, userId, "nodes.id": nodeId },
    { $set: setFields },
    {
      arrayFilters: [{ "elem.id": nodeId }],
      returnDocument: "after",
    }
  );

  return res ? serializeNoteSession(res) : null;
}

export async function deleteNodeFromSession(
  userId: string,
  sessionId: string,
  nodeId: string
): Promise<NoteSession | null> {
  const oid = assertValidSessionId(sessionId);
  if (!nodeId || typeof nodeId !== "string") {
    throw new NoteInputError("Invalid node ID.");
  }

  const col = await collection();
  const now = new Date();

  const res = await col.findOneAndUpdate(
    { _id: oid, userId },
    {
      $pull: {
        nodes: { id: nodeId },
        connectors: { $or: [{ fromNodeId: nodeId }, { toNodeId: nodeId }] },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } as any,
      $set: { updatedAt: now },
    },
    { returnDocument: "after" }
  );

  return res ? serializeNoteSession(res) : null;
}

// Connector CRUD within session (atomic self-loop, existence & duplicate guards)
export async function addConnectorToSession(
  userId: string,
  sessionId: string,
  connectorData: Omit<CanvasConnector, "id" | "createdAt">
): Promise<NoteSession | null> {
  const oid = assertValidSessionId(sessionId);
  const fromNodeId = typeof connectorData.fromNodeId === "string" ? connectorData.fromNodeId.trim() : "";
  const toNodeId = typeof connectorData.toNodeId === "string" ? connectorData.toNodeId.trim() : "";

  if (!fromNodeId || !toNodeId) {
    throw new NoteInputError("Both source and target node IDs are required.");
  }
  if (fromNodeId === toNodeId) {
    throw new NoteInputError("Cannot connect a note element to itself.");
  }

  const col = await collection();
  const now = new Date();

  const newConnector: CanvasConnector = {
    id: new ObjectId().toString(),
    fromNodeId,
    toNodeId,
    label:
      typeof connectorData.label === "string"
        ? connectorData.label.trim().slice(0, 60)
        : "",
    color:
      typeof connectorData.color === "string" && /^#[0-9a-f]{3,8}$/i.test(connectorData.color.trim())
        ? connectorData.color.trim()
        : "#406852",
    createdAt: now.toISOString(),
  };

  // Atomic guard: session exists, both nodes exist, connector not already present in either direction
  const res = await col.findOneAndUpdate(
    {
      _id: oid,
      userId,
      "nodes.id": { $all: [fromNodeId, toNodeId] },
      $nor: [
        { connectors: { $elemMatch: { fromNodeId, toNodeId } } },
        { connectors: { $elemMatch: { fromNodeId: toNodeId, toNodeId: fromNodeId } } },
      ],
    },
    {
      $push: { connectors: newConnector },
      $set: { updatedAt: now },
    },
    { returnDocument: "after" }
  );

  if (res) {
    return serializeNoteSession(res);
  }

  // Disambiguate why atomic update did not match
  const doc = await col.findOne({ _id: oid, userId }, { projection: { nodes: 1, connectors: 1 } });
  if (!doc) return null;

  const nodeIds = new Set((doc.nodes || []).map((n) => n.id));
  if (!nodeIds.has(fromNodeId) || !nodeIds.has(toNodeId)) {
    throw new NoteInputError("One or both connected elements no longer exist.", 404);
  }

  if ((doc.connectors || []).length >= NOTES_LIMITS.MAX_CONNECTORS_PER_SESSION) {
    throw new NoteInputError(
      `Maximum of ${NOTES_LIMITS.MAX_CONNECTORS_PER_SESSION} connectors per session reached.`,
      400
    );
  }

  throw new NoteConflictError("These two elements are already connected.", 409);
}

export async function deleteConnectorFromSession(
  userId: string,
  sessionId: string,
  connectorId: string
): Promise<NoteSession | null> {
  const oid = assertValidSessionId(sessionId);
  if (!connectorId || typeof connectorId !== "string") {
    throw new NoteInputError("Invalid connector ID.");
  }

  const col = await collection();
  const now = new Date();

  const res = await col.findOneAndUpdate(
    { _id: oid, userId },
    {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      $pull: { connectors: { id: connectorId } } as any,
      $set: { updatedAt: now },
    },
    { returnDocument: "after" }
  );

  return res ? serializeNoteSession(res) : null;
}
