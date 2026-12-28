"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CanvasNode, NoteSession } from "@/types/note";
import type { SessionStatus } from "@/lib/notesValidation";

export function useNotesSessions() {
  const [sessions, setSessions] = useState<NoteSession[]>([]);
  const [activeSession, setActiveSession] = useState<NoteSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<SessionStatus>("active");

  const abortRef = useRef<AbortController | null>(null);
  const nodeMutationSeqRef = useRef<Map<string, number>>(new Map());
  const activeSessionRef = useRef<NoteSession | null>(null);

  useEffect(() => {
    activeSessionRef.current = activeSession;
  }, [activeSession]);

  // Debounce search to prevent request storms & flickering
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const sortSessions = (list: NoteSession[]) =>
    [...list].sort((a, b) => {
      if (a.isPinned !== b.isPinned) return Number(b.isPinned) - Number(a.isPinned);
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });

  const syncUpdatedSession = useCallback((updated: NoteSession) => {
    setActiveSession((curr) => (curr && curr.id === updated.id ? updated : curr));
    setSessions((prev) => sortSessions(prev.map((s) => (s.id === updated.id ? updated : s))));
  }, []);

  const readError = async (res: Response, fallback: string): Promise<string> => {
    const data = await res.json().catch(() => null);
    return data && typeof data.error === "string" ? data.error : fallback;
  };

  const fetchSessions = useCallback(async () => {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      setLoading(true);
      const params = new URLSearchParams();
      params.set("status", statusFilter);
      if (debouncedSearch) params.set("search", debouncedSearch);

      const res = await fetch(`/api/notes/sessions?${params.toString()}`, {
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(await readError(res, "Failed to fetch sessions"));
      const data = await res.json();
      const list: NoteSession[] = Array.isArray(data.sessions) ? data.sessions : [];
      setSessions(list);
      setError(null);

      setActiveSession((curr) => {
        if (list.length === 0) return null;
        if (!curr) return list[0];
        const found = list.find((s) => s.id === curr.id);
        return found || list[0];
      });
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setError(err instanceof Error ? err.message : "Error fetching sessions");
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [debouncedSearch, statusFilter]);

  useEffect(() => {
    fetchSessions();
    return () => {
      if (abortRef.current) abortRef.current.abort();
    };
  }, [fetchSessions]);

  const clearError = useCallback(() => setError(null), []);

  // Create session
  const createNewSession = async (
    title?: string,
    initialContent?: string
  ): Promise<NoteSession | null> => {
    try {
      const res = await fetch("/api/notes/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, initialContent }),
      });
      if (!res.ok) throw new Error(await readError(res, "Failed to create session"));
      const data = await res.json();
      const newSess: NoteSession = data.session;
      setError(null);
      if (statusFilter === "active") {
        setSessions((prev) => sortSessions([newSess, ...prev]));
        setActiveSession(newSess);
      } else {
        setStatusFilter("active");
        setActiveSession(newSess);
      }
      return newSess;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to create session");
      return null;
    }
  };

  // Toggle Pin session
  const togglePinSession = async (id: string): Promise<boolean> => {
    const sess = sessions.find((s) => s.id === id);
    if (!sess) return false;
    try {
      const res = await fetch(`/api/notes/sessions/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isPinned: !sess.isPinned }),
      });
      if (!res.ok) throw new Error(await readError(res, "Failed to toggle pin"));
      const data = await res.json();
      syncUpdatedSession(data.session);
      setError(null);
      return true;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to toggle pin");
      return false;
    }
  };

  // Rename session
  const renameSession = async (id: string, title: string): Promise<boolean> => {
    const trimmed = title.trim();
    if (!trimmed) {
      setError("Session title cannot be empty.");
      return false;
    }
    try {
      const res = await fetch(`/api/notes/sessions/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: trimmed }),
      });
      if (!res.ok) throw new Error(await readError(res, "Failed to rename session"));
      const data = await res.json();
      syncUpdatedSession(data.session);
      setError(null);
      return true;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to rename session");
      return false;
    }
  };

  // Archive / restore session
  const setSessionStatus = async (id: string, status: SessionStatus): Promise<boolean> => {
    try {
      const res = await fetch(`/api/notes/sessions/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error(await readError(res, "Failed to update session status"));
      const data = await res.json();
      const updated: NoteSession = data.session;
      setError(null);
      if (status !== statusFilter) {
        setSessions((prev) => {
          const remaining = prev.filter((s) => s.id !== id);
          setActiveSession((curr) => (curr?.id === id ? remaining[0] || null : curr));
          return remaining;
        });
      } else {
        syncUpdatedSession(updated);
      }
      return true;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to update session status");
      return false;
    }
  };

  // Delete session (stale-closure safe)
  const deleteSession = async (id: string): Promise<boolean> => {
    try {
      const res = await fetch(`/api/notes/sessions/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error(await readError(res, "Failed to delete session"));
      setError(null);
      setSessions((prev) => {
        const remaining = prev.filter((s) => s.id !== id);
        setActiveSession((curr) => (curr?.id === id ? remaining[0] || null : curr));
        return remaining;
      });
      return true;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to delete session");
      return false;
    }
  };

  // Add Node to active session
  const addNode = async (
    nodeData: Omit<CanvasNode, "id" | "createdAt" | "updatedAt">
  ): Promise<boolean> => {
    const current = activeSessionRef.current;
    if (!current) return false;
    try {
      const res = await fetch(`/api/notes/sessions/${encodeURIComponent(current.id)}/nodes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(nodeData),
      });
      if (!res.ok) throw new Error(await readError(res, "Failed to add element"));
      const data = await res.json();
      syncUpdatedSession(data.session);
      setError(null);
      return true;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to add element");
      return false;
    }
  };

  // Local-only position update for smooth 60fps dragging (no API call)
  const updateNodePositionLocal = useCallback((nodeId: string, position: { x: number; y: number }) => {
    setActiveSession((curr) => {
      if (!curr) return curr;
      return {
        ...curr,
        nodes: curr.nodes.map((n) => (n.id === nodeId ? { ...n, position } : n)),
      };
    });
  }, []);

  // Update Node in active session with per-node sequence guard so older responses never clobber newer drags/edits
  const updateNode = async (
    nodeId: string,
    patch: Partial<Omit<CanvasNode, "id" | "createdAt" | "updatedAt">>
  ): Promise<boolean> => {
    const current = activeSessionRef.current;
    if (!current) return false;

    const seq = (nodeMutationSeqRef.current.get(nodeId) || 0) + 1;
    nodeMutationSeqRef.current.set(nodeId, seq);

    const prevNode = current.nodes.find((n) => n.id === nodeId);
    if (prevNode) {
      setActiveSession((curr) =>
        curr && curr.id === current.id
          ? {
              ...curr,
              nodes: curr.nodes.map((n) =>
                n.id === nodeId ? { ...n, ...patch } : n
              ),
            }
          : curr
      );
    }

    try {
      const res = await fetch(`/api/notes/sessions/${encodeURIComponent(current.id)}/nodes`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nodeId, ...patch }),
      });
      if (!res.ok) throw new Error(await readError(res, "Failed to update element"));
      const data = await res.json();
      const updatedSession: NoteSession = data.session;
      const serverNode = updatedSession.nodes.find((n) => n.id === nodeId);

      // Ignore stale responses if a newer mutation for this node has already fired
      if (nodeMutationSeqRef.current.get(nodeId) === seq && serverNode) {
        setActiveSession((curr) =>
          curr && curr.id === updatedSession.id
            ? {
                ...curr,
                updatedAt: updatedSession.updatedAt,
                nodes: curr.nodes.map((n) => (n.id === nodeId ? serverNode : n)),
              }
            : curr
        );
        setSessions((prev) =>
          prev.map((s) =>
            s.id === updatedSession.id
              ? {
                  ...s,
                  updatedAt: updatedSession.updatedAt,
                  nodes: s.nodes.map((n) => (n.id === nodeId ? serverNode : n)),
                }
              : s
          )
        );
      }
      setError(null);
      return true;
    } catch (err: unknown) {
      // Roll back only if this is still the latest mutation for the node
      if (prevNode && nodeMutationSeqRef.current.get(nodeId) === seq) {
        setActiveSession((curr) =>
          curr && curr.id === current.id
            ? {
                ...curr,
                nodes: curr.nodes.map((n) => (n.id === nodeId ? prevNode : n)),
              }
            : curr
        );
      }
      setError(err instanceof Error ? err.message : "Failed to update element");
      return false;
    }
  };

  // Delete Node from active session
  const deleteNode = async (nodeId: string): Promise<boolean> => {
    const current = activeSessionRef.current;
    if (!current) return false;
    try {
      const res = await fetch(
        `/api/notes/sessions/${encodeURIComponent(current.id)}/nodes?nodeId=${encodeURIComponent(nodeId)}`,
        { method: "DELETE" }
      );
      if (!res.ok) throw new Error(await readError(res, "Failed to delete element"));
      const data = await res.json();
      syncUpdatedSession(data.session);
      setError(null);
      return true;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to delete element");
      return false;
    }
  };

  // Add Connector between nodes
  const addConnector = async (
    fromNodeId: string,
    toNodeId: string,
    label?: string
  ): Promise<boolean> => {
    const current = activeSessionRef.current;
    if (!current) return false;
    if (fromNodeId === toNodeId) {
      setError("Cannot connect an element to itself.");
      return false;
    }
    const alreadyExists = current.connectors.some(
      (c) =>
        (c.fromNodeId === fromNodeId && c.toNodeId === toNodeId) ||
        (c.fromNodeId === toNodeId && c.toNodeId === fromNodeId)
    );
    if (alreadyExists) {
      setError("These two elements are already connected.");
      return false;
    }

    try {
      const res = await fetch(`/api/notes/sessions/${encodeURIComponent(current.id)}/connectors`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fromNodeId, toNodeId, label }),
      });
      if (!res.ok) throw new Error(await readError(res, "Failed to connect elements"));
      const data = await res.json();
      syncUpdatedSession(data.session);
      setError(null);
      return true;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to connect elements");
      return false;
    }
  };

  // Delete Connector
  const deleteConnector = async (connectorId: string): Promise<boolean> => {
    const current = activeSessionRef.current;
    if (!current) return false;
    try {
      const res = await fetch(
        `/api/notes/sessions/${encodeURIComponent(current.id)}/connectors?connectorId=${encodeURIComponent(connectorId)}`,
        { method: "DELETE" }
      );
      if (!res.ok) throw new Error(await readError(res, "Failed to remove connection"));
      const data = await res.json();
      syncUpdatedSession(data.session);
      setError(null);
      return true;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to remove connection");
      return false;
    }
  };

  return {
    sessions,
    activeSession,
    setActiveSession,
    loading,
    error,
    clearError,
    searchQuery,
    setSearchQuery,
    statusFilter,
    setStatusFilter,
    createNewSession,
    togglePinSession,
    renameSession,
    setSessionStatus,
    deleteSession,
    addNode,
    updateNode,
    updateNodePositionLocal,
    deleteNode,
    addConnector,
    deleteConnector,
    refreshSessions: fetchSessions,
  };
}
