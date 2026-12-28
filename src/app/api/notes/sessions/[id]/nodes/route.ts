import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { addNodeToSession, deleteNodeFromSession, updateNodeInSession } from "@/lib/notes";
import { NoteConflictError, NoteInputError } from "@/lib/notesValidation";

function handleRouteError(error: unknown, fallbackMessage: string) {
  if (error instanceof NoteInputError || error instanceof NoteConflictError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error(fallbackMessage, error);
  return NextResponse.json({ error: fallbackMessage }, { status: 500 });
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id: sessionId } = await params;
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const { category, title, content, mediaUrl, position, metadata, isCompleted } = body as {
      category?: string;
      title?: string;
      content?: string;
      mediaUrl?: string;
      position?: { x: number; y: number };
      metadata?: Record<string, unknown>;
      isCompleted?: boolean;
    };

    const updatedSession = await addNodeToSession(session.user.id, sessionId, {
      category: category || "sticky",
      title: title || "",
      content: content || "",
      mediaUrl: mediaUrl || "",
      isCompleted: Boolean(isCompleted),
      metadata: metadata || {},
      position: position || { x: 24, y: 24 },
    });

    if (!updatedSession) {
      return NextResponse.json({ error: "Session not found" }, { status: 404 });
    }

    return NextResponse.json({ session: updatedSession }, { status: 201 });
  } catch (error) {
    return handleRouteError(error, "Failed to add node");
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id: sessionId } = await params;
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const { nodeId, ...patch } = body as { nodeId?: string; [key: string]: unknown };

    if (!nodeId || typeof nodeId !== "string") {
      return NextResponse.json({ error: "nodeId is required" }, { status: 400 });
    }

    const updatedSession = await updateNodeInSession(session.user.id, sessionId, nodeId, patch);

    if (!updatedSession) {
      return NextResponse.json({ error: "Session or node not found" }, { status: 404 });
    }

    return NextResponse.json({ session: updatedSession });
  } catch (error) {
    return handleRouteError(error, "Failed to update node");
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id: sessionId } = await params;
    const { searchParams } = new URL(req.url);
    const nodeId = searchParams.get("nodeId");

    if (!nodeId) {
      return NextResponse.json({ error: "nodeId param is required" }, { status: 400 });
    }

    const updatedSession = await deleteNodeFromSession(session.user.id, sessionId, nodeId);

    if (!updatedSession) {
      return NextResponse.json({ error: "Session or node not found" }, { status: 404 });
    }

    return NextResponse.json({ session: updatedSession });
  } catch (error) {
    return handleRouteError(error, "Failed to delete node");
  }
}
