"use client";

import { useState } from "react";
import { ELEMENT_REGISTRY, getElementCategoryConfig } from "@/lib/nodeRegistry";
import { isValidHttpUrl } from "@/lib/notesValidation";

interface ElementPaletteFormProps {
  onAddElement: (data: {
    category: string;
    title: string;
    content: string;
    mediaUrl: string;
  }) => Promise<boolean>;
}

const TITLE_CATEGORIES = new Set(["shape", "text", "detailed", "image"]);

export default function ElementPaletteForm({ onAddElement }: ElementPaletteFormProps) {
  const [category, setCategory] = useState<string>("sticky");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [mediaUrl, setMediaUrl] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const supportsTitle = TITLE_CATEGORIES.has(category);
  const catConfig = getElementCategoryConfig(category);

  const handleCategoryChange = (nextId: string) => {
    setCategory(nextId);
    setFormError(null);
    if (!TITLE_CATEGORIES.has(nextId)) {
      setTitle("");
    }
    if (nextId !== "image") {
      setMediaUrl("");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const cleanContent = content.trim();
    const cleanUrl = mediaUrl.trim();
    const cleanTitle = supportsTitle ? title.trim() : "";

    if (cleanUrl && !isValidHttpUrl(cleanUrl)) {
      setFormError("Image URL must start with http:// or https://");
      return;
    }

    if (!cleanContent && !cleanUrl) {
      setFormError(
        category === "image"
          ? "Add an image URL or caption first."
          : "Write something before adding."
      );
      return;
    }

    setSubmitting(true);
    const ok = await onAddElement({
      category,
      title: cleanTitle,
      content: cleanContent,
      mediaUrl: cleanUrl,
    });
    setSubmitting(false);

    if (ok) {
      setContent("");
      setTitle("");
      setMediaUrl("");
    }
  };

  const canSubmit = Boolean(content.trim() || mediaUrl.trim()) && !submitting;

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-2xl border border-[#e5e1d7] bg-white p-3.5 sm:p-4 dark:border-[#27272a] dark:bg-[#18181b] shadow-xs space-y-3"
    >
      {/* Scrollable Palette Chips with right-edge scroll fade affordance */}
      <div className="relative">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 pr-6 no-scrollbar">
          <span className="text-[11px] font-bold text-[#737970] dark:text-[#a1a1aa] shrink-0 mr-1 hidden sm:inline">
            Add:
          </span>
          {Object.values(ELEMENT_REGISTRY).map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => handleCategoryChange(cat.id)}
              className={`flex items-center gap-1.5 rounded-xl px-3 py-2 md:py-1.5 text-xs font-bold transition-all shrink-0 min-h-[38px] md:min-h-0 ${
                category === cat.id
                  ? "bg-[#232f26] text-white dark:bg-[#f4f4f5] dark:text-[#18181b] shadow-xs"
                  : "bg-[#fbf9f5] text-[#737970] dark:bg-[#27272a] dark:text-[#a1a1aa] hover:text-[#232f26] dark:hover:text-white"
              }`}
            >
              <span aria-hidden="true">{cat.icon}</span>
              <span>{cat.label}</span>
            </button>
          ))}
        </div>
        {/* Visual fade cue on mobile showing more categories exist horizontally */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-0 top-0 bottom-1 w-8 bg-gradient-to-l from-white dark:from-[#18181b] to-transparent sm:hidden"
        />
      </div>

      <div className="space-y-2">
        {category === "image" && (
          <input
            type="url"
            value={mediaUrl}
            onChange={(e) => {
              setMediaUrl(e.target.value);
              setFormError(null);
            }}
            placeholder="Paste Image / Diagram URL (https://...)"
            aria-label="Image URL"
            className="w-full rounded-xl border border-[#e5e1d7] bg-[#fbf9f5] p-2.5 text-base md:text-xs text-[#232f26] outline-none focus:border-[#406852] dark:border-[#3f3f46] dark:bg-[#27272a] dark:text-[#f4f4f5]"
          />
        )}

        {supportsTitle && (
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={120}
            placeholder={
              category === "image"
                ? "Caption title (optional)..."
                : "Title / Container Header (optional)..."
            }
            aria-label="Element title"
            className="w-full bg-transparent font-semibold text-base md:text-xs text-[#232f26] dark:text-[#f4f4f5] outline-none placeholder:text-[#737970] dark:placeholder:text-[#a1a1aa]"
          />
        )}

        <textarea
          value={content}
          onChange={(e) => {
            setContent(e.target.value);
            setFormError(null);
          }}
          maxLength={5000}
          placeholder={
            category === "sticky"
              ? "Write a quick sticky note thought..."
              : category === "shape"
              ? "Write container notes or concepts..."
              : category === "action"
              ? "Write an actionable task starter..."
              : category === "image"
              ? "Optional note or caption for this image..."
              : "Write freeform note content..."
          }
          rows={2}
          aria-label="Element content"
          className="w-full resize-none bg-transparent text-base md:text-xs text-[#232f26] dark:text-[#f4f4f5] outline-none placeholder:text-[#737970] dark:placeholder:text-[#a1a1aa]"
        />
      </div>

      {formError && (
        <p role="alert" className="text-xs font-semibold text-[#be5a38]">
          {formError}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e5e1d7]/60 pt-2.5 dark:border-[#27272a]/60">
        <span className="text-[11px] text-[#737970] dark:text-[#a1a1aa]">
          {catConfig.description}
        </span>
        <button
          type="submit"
          disabled={!canSubmit}
          className="rounded-xl bg-[#232f26] px-4 py-2 md:py-1.5 text-xs font-bold text-white dark:bg-[#f4f4f5] dark:text-[#18181b] shadow-xs disabled:opacity-40 min-h-[40px] md:min-h-0"
        >
          {submitting ? "Adding..." : "+ Add Element"}
        </button>
      </div>
    </form>
  );
}
