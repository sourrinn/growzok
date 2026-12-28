import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { addConnectorToSession, deleteConnectorFromSession } from "@/lib/notes";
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

    const { fromNodeId, toNodeId, label, color } = body as {
      fromNodeId?: string;
      toNodeId?: string;
      label?: string;
      color?: string;
    };

    if (!fromNodeId || !toNodeId) {
      return NextResponse.json({ error: "fromNodeId and toNodeId are required" }, { status: 400 });
    }

    const updatedSession = await addConnectorToSession(session.user.id, sessionId, {
      fromNodeId,
      toNodeId,
      label: label || "",
      color: color || "#406852",
    });

    if (!updatedSession) {
      return NextResponse.json({ error: "Session not found" }, { status: 404 });
    }

    return NextResponse.json({ session: updatedSession }, { status: 201 });
  } catch (error) {
    return handleRouteError(error, "Failed to add connector");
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
    const connectorId = searchParams.get("connectorId");

    if (!connectorId) {
      return NextResponse.json({ error: "connectorId param is required" }, { status: 400 });
    }

    const updatedSession = await deleteConnectorFromSession(session.user.id, sessionId, connectorId);

    if (!updatedSession) {
      return NextResponse.json({ error: "Session or connector not found" }, { status: 404 });
    }

    return NextResponse.json({ session: updatedSession });
  } catch (error) {
    return handleRouteError(error, "Failed to delete connector");
  }
}
