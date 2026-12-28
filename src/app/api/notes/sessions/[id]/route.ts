import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { deleteSession, getSession, updateSession } from "@/lib/notes";
import { NoteConflictError, NoteInputError } from "@/lib/notesValidation";

function handleRouteError(error: unknown, fallbackMessage: string) {
  if (error instanceof NoteInputError || error instanceof NoteConflictError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error(fallbackMessage, error);
  return NextResponse.json({ error: fallbackMessage }, { status: 500 });
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const sessionData = await getSession(session.user.id, id);

    if (!sessionData) {
      return NextResponse.json({ error: "Session not found" }, { status: 404 });
    }

    return NextResponse.json({ session: sessionData });
  } catch (error) {
    return handleRouteError(error, "Failed to fetch session");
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

    const { id } = await params;
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const { title, isPinned, status } = body as {
      title?: string;
      isPinned?: boolean;
      status?: "active" | "archived";
    };

    const updatedSession = await updateSession(session.user.id, id, {
      title,
      isPinned,
      status,
    });

    if (!updatedSession) {
      return NextResponse.json({ error: "Session not found or not updated" }, { status: 404 });
    }

    return NextResponse.json({ session: updatedSession });
  } catch (error) {
    return handleRouteError(error, "Failed to update session");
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

    const { id } = await params;
    const success = await deleteSession(session.user.id, id);

    if (!success) {
      return NextResponse.json({ error: "Session not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    return handleRouteError(error, "Failed to delete session");
  }
}
