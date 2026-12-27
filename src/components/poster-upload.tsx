"use client";

import { useState } from "react";

/** Shrink big phone photos to max 1600px JPEG so uploads are fast and under the size limit. */
async function compress(file: File): Promise<Blob> {
  const webSafe = ["image/jpeg", "image/png", "image/webp"].includes(file.type);
  if (webSafe && file.size < 800 * 1024) return file;
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not read that image"))), "image/jpeg", 0.85)
  );
}

/**
 * Poster picker. Uploads the file when storage is set up, otherwise takes a pasted link.
 * Writes the chosen address into a hidden input called `imageUrl`.
 */
export function PosterUpload({
  uploads,
  initialUrl = "",
  onChange,
  onBusy,
}: {
  uploads: boolean;
  initialUrl?: string;
  onChange?: (url: string) => void;
  onBusy?: (busy: boolean) => void;
}) {
  const [imageUrl, setImageUrlState] = useState(initialUrl);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");

  function setImageUrl(url: string) {
    setImageUrlState(url);
    onChange?.(url);
  }

  async function upload(file: File) {
    setUploadError("");
    if (!file.type.startsWith("image/")) {
      setUploadError("Choose an image file (JPG or PNG).");
      return;
    }
    setUploading(true);
    onBusy?.(true);
    try {
      const blob = await compress(file);
      if (blob.size > 4 * 1024 * 1024) throw new Error("That image is too large. Try a smaller one.");
      const fd = new FormData();
      fd.append("file", blob, blob === file ? file.name : "poster.jpg");
      const r = await fetch("/api/upload", { method: "POST", body: fd });
      const j = (await r.json()) as { url?: string; error?: string };
      if (!r.ok || !j.url) throw new Error(j.error || "Upload failed");
      setImageUrl(j.url);
    } catch (e) {
      setUploadError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploading(false);
      onBusy?.(false);
    }
  }

  return (
    <div>
      {uploads ? (
        <>
          <label
            className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
              imageUrl ? "border-green-400 bg-green-50" : "border-zinc-300 bg-zinc-50 hover:border-brand-500 hover:bg-brand-50"
            }`}
          >
            {imageUrl && !uploading ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={imageUrl} alt="Poster preview" className="max-h-72 rounded-lg shadow" />
            ) : (
              <span className="text-4xl" aria-hidden="true">🖼️</span>
            )}
            <span className="font-bold text-zinc-900">
              {uploading ? "Uploading…" : imageUrl ? "Change poster" : "Tap to upload your poster"}
            </span>
            <span className="text-sm text-zinc-500">JPG or PNG from your phone or computer</span>
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              disabled={uploading}
              onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
            />
          </label>
          <input type="hidden" name="imageUrl" value={imageUrl} />
        </>
      ) : (
        <>
          <input
            className="input"
            name="imageUrl"
            value={imageUrl}
            onChange={(e) => setImageUrl(e.target.value)}
            placeholder="Paste a link to the poster image"
          />
          {imageUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={imageUrl} alt="Poster preview" className="mt-3 max-h-60 rounded-lg" />
          )}
        </>
      )}
      {uploadError && <p className="mt-2 text-sm font-semibold text-red-700">{uploadError}</p>}
    </div>
  );
}
