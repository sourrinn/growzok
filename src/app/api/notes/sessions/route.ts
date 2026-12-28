import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { createSession, listSessions } from "@/lib/notes";
import {
  NoteConflictError,
  NoteInputError,
  isValidSessionStatus,
} from "@/lib/notesValidation";

function handleRouteError(error: unknown, fallbackMessage: string) {
  if (error instanceof NoteInputError || error instanceof NoteConflictError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error(fallbackMessage, error);
  return NextResponse.json({ error: fallbackMessage }, { status: 500 });
}

export async function GET(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const statusParam = searchParams.get("status");
    const status = statusParam && isValidSessionStatus(statusParam) ? statusParam : "active";
    if (statusParam && !isValidSessionStatus(statusParam)) {
      return NextResponse.json({ error: "Invalid status filter." }, { status: 400 });
    }
    const search = searchParams.get("search") || undefined;

    const sessionsList = await listSessions(session.user.id, { status, search });
    return NextResponse.json({ sessions: sessionsList });
  } catch (error) {
    return handleRouteError(error, "Failed to fetch sessions");
  }
}

export async function POST(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const { title, initialContent } = body as { title?: string; initialContent?: string };
    const newSession = await createSession(session.user.id, title, initialContent);
    return NextResponse.json({ session: newSession }, { status: 201 });
  } catch (error) {
    return handleRouteError(error, "Failed to create session");
  }
}
