"use client";

import { useState } from "react";
import { useT } from "./I18n";
import { Icon } from "./Icon";
import { ErrorBox } from "./ui";

/** Makes any picture a small JPEG in the browser, so photos from a phone keep the software and the backup fast. */
async function smallJpeg(file: File): Promise<string> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 640 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(bmp.width * k));
  c.height = Math.max(1, Math.round(bmp.height * k));
  const g = c.getContext("2d")!;
  g.fillStyle = "#ffffff"; // a see-through picture gets a white background, not black
  g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingQuality = "high";
  g.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return c.toDataURL("image/jpeg", 0.8);
}

/** The photo with its buttons. On a phone the button also offers the camera. */
export default function PhotoPicker({ photo, disabled, error, onPick }: {
  photo: string | null; disabled?: boolean; error?: string | null; onPick: (photo: string | null) => void;
}) {
  const tr = useT();
  const [bad, setBad] = useState(false);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-4">
        <div className={`grid size-32 shrink-0 place-items-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 text-slate-400 ${disabled ? "opacity-50" : ""}`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- may be a picture that is not saved yet */}
          {photo ? <img src={photo} alt={tr("photo")} className="size-full object-cover" /> : <Icon name="package" className="size-10" />}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className={`btn-light focus-within:ring-4 focus-within:ring-brand-100 ${disabled ? "pointer-events-none opacity-50" : "cursor-pointer"}`}>
            <Icon name="upload" className="size-4" />{tr(photo ? "photoChange" : "photoAdd")}
            <input type="file" accept="image/*" className="sr-only" disabled={disabled} onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              try { const small = await smallJpeg(file); setBad(false); onPick(small); } catch { setBad(true); }
            }} />
          </label>
          {photo && <button type="button" className="btn-ghost" disabled={disabled} onClick={() => { setBad(false); onPick(null); }}>{tr("logoRemove")}</button>}
        </div>
      </div>
      <ErrorBox error={bad ? tr("logoBad") : error} />
    </div>
  );
}
