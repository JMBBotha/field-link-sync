import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { Calendar, Camera, CheckCircle2, Home, Loader2, Trash2 } from "lucide-react";
import logoWhite from "@/assets/brand/logo-white.png";
import { Button } from "@/components/ui/button";
import {
  PREP_ROOM_COUNT_OPTIONS,
  PREP_ROOM_TYPE_OPTIONS,
  type PrepRoomCount,
  type PrepRoomType,
} from "@/lib/presalesBrief";

export interface VisitPrepInitialData {
  companyName: string;
  marketingName: string;
  visitWhen: string | null;
  answers?: {
    roomCount?: PrepRoomCount | null;
    roomTypes?: PrepRoomType[];
    photoCount?: number;
    skipped?: boolean;
  };
}

export interface VisitPrepSubmitPayload {
  roomCount: PrepRoomCount | null;
  roomTypes: PrepRoomType[];
  photoBase64?: string | null;
  photoMime?: string | null;
  skipped: boolean;
}

interface PublicVisitPrepViewProps {
  initialData: VisitPrepInitialData;
  onSubmit: (payload: VisitPrepSubmitPayload) => Promise<void>;
}

/**
 * Quote-link-style optional 3-tap customer pre-visit step:
 *   1. Roughly how many rooms (1, 2, 3, 4+)
 *   2. Which rooms (multi-select: Bedroom, Lounge, Office, Kitchen, Other)
 *   3. Optional photo upload
 * All skippable. No reminders or chasers.
 */
export function PublicVisitPrepView({ initialData, onSubmit }: PublicVisitPrepViewProps) {
  const [roomCount, setRoomCount] = useState<PrepRoomCount | null>(initialData.answers?.roomCount ?? null);
  const [roomTypes, setRoomTypes] = useState<PrepRoomType[]>(initialData.answers?.roomTypes ?? []);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoMime, setPhotoMime] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [doneState, setDoneState] = useState<"saved" | "skipped" | null>(
    initialData.answers?.skipped ? "skipped" : null,
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const toggleRoomType = (rt: PrepRoomType) => {
    setRoomTypes((prev) => (prev.includes(rt) ? prev.filter((x) => x !== rt) : [...prev, rt]));
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setErrorMsg("Please choose an image file (JPG or PNG).");
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      setErrorMsg("Please choose a photo smaller than 6 MB.");
      return;
    }
    setErrorMsg(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setPhotoPreview(reader.result);
        setPhotoMime(file.type || "image/jpeg");
      }
    };
    reader.readAsDataURL(file);
  };

  const submitForm = async (skipped: boolean) => {
    setSaving(true);
    setErrorMsg(null);
    try {
      await onSubmit({
        roomCount: skipped ? null : roomCount,
        roomTypes: skipped ? [] : roomTypes,
        photoBase64: skipped ? null : photoPreview,
        photoMime: skipped ? null : photoMime,
        skipped,
      });
      setDoneState(skipped ? "skipped" : "saved");
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not save right now. You can skip this and we will chat on site.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F7F9] text-[#1E293B] flex flex-col">
      {/* Quote-link-style teal-navy header with transparent white logo */}
      <header className="bg-[#0E4A6B] text-white">
        <div className="mx-auto max-w-xl px-4 py-5 flex items-center justify-between gap-4">
          <img src={logoWhite} alt="Massair CT — 0800-BE-COOL" className="h-10 w-auto object-contain" />
          <div className="text-right">
            <p className="text-caption font-semibold text-[#F5C400]">Sales site visit</p>
            <p className="text-caption text-white/85">{initialData.companyName}</p>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-xl flex-1 px-4 py-6 space-y-5">
        {/* Appointment summary strip */}
        {initialData.visitWhen && (
          <div className="flex items-center gap-2.5 rounded-2xl border border-[#0E4A6B]/15 bg-white px-4 py-3 shadow-sm">
            <Calendar className="h-5 w-5 shrink-0 text-[#0E4A6B]" />
            <div>
              <p className="text-caption text-[#475569]">Your booked site visit</p>
              <p className="text-body font-semibold text-[#0F172A]">{initialData.visitWhen}</p>
            </div>
          </div>
        )}

        {doneState ? (
          <section
            data-testid="visit-prep-done"
            className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm space-y-3"
          >
            <CheckCircle2 className="mx-auto h-10 w-10 text-[#0E4A6B]" />
            <h1 className="text-title font-semibold text-[#0F172A]">
              {doneState === "saved" ? "Thanks — we've saved your notes" : "No problem at all"}
            </h1>
            <p className="text-body text-[#475569] max-w-md mx-auto">
              {doneState === "saved"
                ? "Your salesperson will have this ready before arriving, and we'll measure and confirm everything together on site."
                : "You don't need to fill anything in. We'll measure up and work out the best options with you on site."}
            </p>
          </section>
        ) : (
          <section
            data-testid="visit-prep-card"
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-6"
          >
            <div className="space-y-1.5">
              <h1 className="text-title font-semibold text-[#0F172A]">Quick prep for your visit (optional)</h1>
              <p className="text-body text-[#475569]">
                Tap anything you already know below — or skip it completely and we'll work everything out on site.
              </p>
            </div>

            {/* Step 1: Roughly how many rooms */}
            <fieldset className="space-y-2.5">
              <legend className="flex items-center gap-2 text-headline font-semibold text-[#0F172A]">
                <Home className="h-4 w-4 text-[#0E4A6B]" />
                1. Roughly how many rooms?
              </legend>
              <div className="grid grid-cols-4 gap-2">
                {PREP_ROOM_COUNT_OPTIONS.map((opt) => {
                  const selected = roomCount === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setRoomCount(selected ? null : opt)}
                      aria-pressed={selected}
                      className={`min-h-[48px] rounded-xl border text-headline font-semibold transition-colors ${
                        selected
                          ? "border-[#0E4A6B] bg-[#0E4A6B] text-white"
                          : "border-slate-200 bg-slate-50 text-[#0F172A] hover:border-[#0E4A6B]/40"
                      }`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>
            </fieldset>

            {/* Step 2: Which rooms (multi-select) */}
            <fieldset className="space-y-2.5">
              <legend className="text-headline font-semibold text-[#0F172A]">
                2. Which rooms? <span className="text-caption font-normal text-[#475569]">(pick any)</span>
              </legend>
              <div className="flex flex-wrap gap-2">
                {PREP_ROOM_TYPE_OPTIONS.map((opt) => {
                  const selected = roomTypes.includes(opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => toggleRoomType(opt.value)}
                      aria-pressed={selected}
                      className={`min-h-[44px] rounded-xl border px-4 text-body font-semibold transition-colors ${
                        selected
                          ? "border-[#0E4A6B] bg-[#0E4A6B] text-white"
                          : "border-slate-200 bg-slate-50 text-[#0F172A] hover:border-[#0E4A6B]/40"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </fieldset>

            {/* Step 3: Optional photo */}
            <div className="space-y-2.5">
              <label className="flex items-center gap-2 text-headline font-semibold text-[#0F172A]">
                <Camera className="h-4 w-4 text-[#0E4A6B]" />
                3. Optional photo of a room or outside wall
              </label>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                className="sr-only"
                aria-label="Upload optional room photo"
              />
              {photoPreview ? (
                <div className="relative overflow-hidden rounded-xl border border-slate-200">
                  <img src={photoPreview} alt="Uploaded room preview" className="max-h-48 w-full object-cover" />
                  <button
                    type="button"
                    onClick={() => {
                      setPhotoPreview(null);
                      setPhotoMime(null);
                      if (fileInputRef.current) fileInputRef.current.value = "";
                    }}
                    className="absolute right-2 top-2 inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-white/95 px-3 text-caption font-semibold text-[#0F172A] shadow-sm"
                  >
                    <Trash2 className="h-4 w-4" />
                    Remove
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 text-body font-semibold text-[#0E4A6B] hover:border-[#0E4A6B]/50 hover:bg-slate-100/70"
                >
                  <Camera className="h-5 w-5" />
                  Add a photo (optional)
                </button>
              )}
            </div>

            {errorMsg && (
              <p role="alert" className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-caption text-red-700">
                {errorMsg}
              </p>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
              <Button
                type="button"
                disabled={saving}
                onClick={() => void submitForm(false)}
                className="min-h-[48px] flex-1 bg-[#0E4A6B] hover:bg-[#0B3B56] !text-white text-body font-semibold"
              >
                {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Save details
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                onClick={() => void submitForm(true)}
                className="min-h-[48px] sm:w-auto border-slate-300 text-[#475569] text-body font-semibold"
              >
                Skip for now
              </Button>
            </div>
          </section>
        )}
      </main>

      {/* Grey Powered by SAMSUNG footer matching Field Lynk brand rules */}
      <footer className="mt-auto border-t border-slate-200 bg-slate-100 px-4 py-4 text-center">
        <p className="text-caption font-semibold text-slate-600">Powered by SAMSUNG</p>
        <p className="mt-0.5 text-caption text-slate-500">
          Massair CT (Pty) Ltd · 0800-BE-COOL · Throughout most of South Africa
        </p>
      </footer>
    </div>
  );
}

export default function PublicVisitPrepPage() {
  const { token } = useParams<{ token: string }>();
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [data, setData] = useState<VisitPrepInitialData | null>(null);

  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || "https://rvzapfbifggovccebrjp.supabase.co";

  useEffect(() => {
    if (!token) {
      setNotFound(true);
      setLoading(false);
      return;
    }
    let cancelled = false;
    fetch(`${supabaseUrl}/functions/v1/visit-prep?token=${encodeURIComponent(token)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (cancelled) return;
        if (!json?.ok) {
          setNotFound(true);
        } else {
          setData({
            companyName: json.companyName || "Massair CT (Pty) Ltd",
            marketingName: json.marketingName || "0800-BE-COOL",
            visitWhen: json.visitWhen ?? null,
            answers: json.answers ?? undefined,
          });
        }
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) {
          setNotFound(true);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token, supabaseUrl]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F4F7F9]">
        <Loader2 className="h-6 w-6 animate-spin text-[#0E4A6B]" />
      </div>
    );
  }

  if (notFound || !data) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#F4F7F9] px-4 text-center">
        <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-2">
          <h1 className="text-title font-semibold text-[#0F172A]">This visit link is no longer active</h1>
          <p className="text-body text-[#475569]">
            No worries — you don't need to fill anything in ahead of time. We'll cover everything during your visit.
          </p>
        </div>
      </div>
    );
  }

  return (
    <PublicVisitPrepView
      initialData={data}
      onSubmit={async (payload) => {
        const res = await fetch(`${supabaseUrl}/functions/v1/visit-prep`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token, ...payload }),
        });
        if (!res.ok) throw new Error("Could not save right now.");
      }}
    />
  );
}
