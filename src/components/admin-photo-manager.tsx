"use client";

import Image from "next/image";
import { useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";

export type ManagedPhoto = {
  id: string;
  storage_path: string;
  alt_en: string | null;
  alt_ar: string | null;
  sort_order: number;
};

type PhotoKind = "trip" | "product";

function tableFor(kind: PhotoKind) {
  return kind === "trip" ? "trip_media" : "store_product_media";
}

function entityColumn(kind: PhotoKind) {
  return kind === "trip" ? "trip_id" : "product_id";
}

export function publicPhotoUrl(path: string) {
  return createClient().storage.from("adventure-media").getPublicUrl(path).data.publicUrl;
}

export function AdminPhotoManager({
  kind,
  entityId,
  initialPhotos,
}: {
  kind: PhotoKind;
  entityId: string;
  initialPhotos: ManagedPhoto[];
}) {
  const [photos, setPhotos] = useState(initialPhotos);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const table = tableFor(kind);
  const foreignKey = entityColumn(kind);
  const supabase = useMemo(() => createClient(), []);
  const photoUrls = useMemo(
    () => new Map(photos.map((photo) => [photo.id, supabase.storage.from("adventure-media").getPublicUrl(photo.storage_path).data.publicUrl])),
    [photos, supabase],
  );

  async function uploadFiles(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    setError("");
    setMessage("");
    const chosen = Array.from(files);
    if (photos.length + chosen.length > 20) {
      setError("A gallery can contain up to 20 photos.");
      setBusy(false);
      return;
    }
    const invalid = chosen.find(
      (file) =>
        !["image/jpeg", "image/png", "image/webp", "image/avif"].includes(file.type) ||
        file.size > 5 * 1024 * 1024,
    );
    if (invalid) {
      setError("Choose JPG, PNG, WebP or AVIF photos under 5 MB each.");
      setBusy(false);
      return;
    }

    const uploaded: ManagedPhoto[] = [];
    try {
      for (const file of chosen) {
        const extension = file.name.split(".").pop()?.toLowerCase() || "jpg";
        const path = `${kind}/${entityId}/${crypto.randomUUID()}.${extension}`;
        const { error: uploadError } = await supabase.storage
          .from("adventure-media")
          .upload(path, file, { contentType: file.type, cacheControl: "31536000" });
        if (uploadError) throw uploadError;

        const row = {
          [foreignKey]: entityId,
          storage_path: path,
          alt_en: file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " "),
          alt_ar: null,
          ...(kind === "trip" ? { media_kind: "image" } : {}),
          sort_order: photos.length + uploaded.length,
        };
        const { data, error: insertError } = await supabase
          .from(table)
          .insert(row)
          .select("id,storage_path,alt_en,alt_ar,sort_order")
          .single();
        if (insertError) {
          await supabase.storage.from("adventure-media").remove([path]);
          throw insertError;
        }
        uploaded.push(data as ManagedPhoto);
      }
      setPhotos((current) => [...current, ...uploaded]);
      setMessage(`${uploaded.length} ${uploaded.length === 1 ? "photo" : "photos"} added.`);
    } catch (caught) {
      if (uploaded.length) setPhotos((current) => [...current, ...uploaded]);
      const failure = caught instanceof Error ? caught.message.toLowerCase() : "";
      if (failure.includes("permission denied") || failure.includes("row-level security")) {
        setError("Supabase denied saving this photo. Confirm the latest database migration is applied and that your administrator session is active.");
      } else if (failure.includes("payload too large") || failure.includes("file size")) {
        setError("A photo is larger than the 5 MB upload limit. Choose a smaller image and try again.");
      } else {
        setError("Some photos could not be uploaded. Check that the photo is JPG, PNG, WebP or AVIF and under 5 MB, then try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function removePhoto(photo: ManagedPhoto) {
    setBusy(true);
    setError("");
    const { error: rowError } = await supabase.from(table).delete().eq("id", photo.id);
    if (rowError) {
      setError("This photo could not be removed. Check your administrator access.");
      setBusy(false);
      return;
    }
    const remaining = photos.filter((item) => item.id !== photo.id);
    const reorderResults = await Promise.all(
      remaining.map((item, sort_order) =>
        supabase.from(table).update({ sort_order }).eq("id", item.id),
      ),
    );
    const { error: fileError } = await supabase.storage
      .from("adventure-media")
      .remove([photo.storage_path]);
    setPhotos(remaining.map((item, sort_order) => ({ ...item, sort_order })));
    if (fileError) setError("The photo was unlinked, but its stored file could not be deleted.");
    else if (reorderResults.some((result) => result.error)) setError("The photo was removed, but the remaining photo order could not be saved.");
    setBusy(false);
  }

  async function movePhoto(index: number, direction: -1 | 1) {
    const otherIndex = index + direction;
    if (otherIndex < 0 || otherIndex >= photos.length || busy) return;
    const next = [...photos];
    [next[index], next[otherIndex]] = [next[otherIndex], next[index]];
    setBusy(true);
    setError("");
    const updates = await Promise.all(
      next.map((photo, sort_order) =>
        supabase.from(table).update({ sort_order }).eq("id", photo.id),
      ),
    );
    if (updates.some((result) => result.error)) {
      setError("Photo order could not be saved. Try again.");
    } else {
      setPhotos(next.map((photo, sort_order) => ({ ...photo, sort_order })));
    }
    setBusy(false);
  }

  return (
    <section className="admin-photo-manager" aria-label={kind === "trip" ? "Journey photos" : "Product photos"}>
      <div className="admin-photo-manager-heading">
        <div>
          <h3>{kind === "trip" ? "Journey photos" : "Product photos"}</h3>
          <p>Upload up to 20 JPG, PNG, WebP or AVIF images. Maximum 5 MB per photo.</p>
        </div>
        <label className="secondary-button admin-photo-picker">
          {busy ? "Please wait…" : "Choose photos"}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,image/avif"
            multiple
            disabled={busy}
            onChange={(event) => {
              void uploadFiles(event.currentTarget.files);
              event.currentTarget.value = "";
            }}
          />
        </label>
      </div>
      {photos.length > 0 ? (
        <div className="admin-photo-grid">
          {photos.map((photo, index) => (
            <article className="admin-photo-item" key={photo.id}>
              <Image
                src={photoUrls.get(photo.id) ?? publicPhotoUrl(photo.storage_path)}
                alt={photo.alt_en ?? "Uploaded gallery photo"}
                width={320}
                height={220}
                unoptimized
              />
              <span>Photo {index + 1}{index === 0 ? " · Cover" : ""}</span>
              <div>
                <button type="button" disabled={busy || index === 0} onClick={() => void movePhoto(index, -1)} aria-label="Move photo left">←</button>
                <button type="button" disabled={busy || index === photos.length - 1} onClick={() => void movePhoto(index, 1)} aria-label="Move photo right">→</button>
                <button type="button" disabled={busy} onClick={() => void removePhoto(photo)}>Remove</button>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <p className="admin-photo-empty">No photos uploaded yet.</p>
      )}
      {message && <p className="admin-photo-success" role="status">{message}</p>}
      {error && <p className="auth-error" role="alert">{error}</p>}
    </section>
  );
}
