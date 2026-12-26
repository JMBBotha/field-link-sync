/**
 * Signed-out preview of post-job Google review requests.
 * Real app CSS and components. Sample names only. Not a live send.
 *
 * Query: theme=light|dark  view=desktop|phone  state=ready|sent
 */
import "./index.css";
import "@/components/v8/v8.css";
import { useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { ThemeProvider } from "next-themes";
import { Toaster } from "@/components/ui/sonner";
import { ReviewRequestSettingsForm } from "@/components/settings/ReviewRequestSettingsCard";
import ReviewRequestPanel from "@/components/jobs/ReviewRequestPanel";
import { JobCard } from "@/components/jobs/calm/JobCardsView";
import { buildJobCard } from "@/lib/jobCards";

const params = new URLSearchParams(location.search);
const dark = params.get("theme") === "dark";
const phone = params.get("view") === "phone";
const startSent = params.get("state") !== "ready";

const rootEl = document.documentElement;
rootEl.classList.add("v7-shell");
rootEl.classList.toggle("dark", dark);
rootEl.classList.toggle("light", !dark);
rootEl.style.colorScheme = dark ? "dark" : "light";

const COMPANY = "Cape Air Care";
const REVIEW_URL = "https://g.page/r/cape-air-care-review";
const NOW = new Date("2026-12-26T16:40:00+02:00");

function Harness() {
  const [url, setUrl] = useState(REVIEW_URL);
  const [autoSend, setAutoSend] = useState(false);
  const [requestedAt, setRequestedAt] = useState<string | null>(null);
  const card = useMemo(() => buildJobCard({
    id: "job-demo",
    title: "Lounge split service",
    job_type: "service",
    status: "completed",
    scheduled_for: "2026-12-26T09:00:00+02:00",
    started_at: "2026-12-26T09:10:00+02:00",
    clientName: "Thabo Nkosi",
    place: "Rondebosch",
    assignees: ["Amina Patel"],
  }, NOW), []);

  return (
    <div className={`min-h-screen bg-background text-foreground ${phone ? "px-3 py-4" : "px-8 py-6"}`} data-testid="review-harness">
      <p className="mb-4 rounded-xl bg-[#136386] px-3 py-2 text-sm font-semibold text-white">
        Demo harness. Sample data, not a live send. {dark ? "Dark mode." : "Light mode."} {phone ? "Phone 390." : "Desktop 1440."}
      </p>
      <div className={`mx-auto grid gap-4 ${phone ? "max-w-[390px]" : "max-w-5xl md:grid-cols-2"}`}>
        <section data-testid="preview-settings">
          <h1 className="mb-2 text-lg font-semibold">Company Settings</h1>
          <ReviewRequestSettingsForm
            url={url}
            autoSend={autoSend}
            onUrl={setUrl}
            onAutoSend={setAutoSend}
            onSave={() => {}}
          />
        </section>
        <section className="space-y-3" data-testid="preview-job">
          <h1 className="text-lg font-semibold">Completed job</h1>
          <JobCard
            c={card}
            onOpen={() => {}}
            extra={(
              <ReviewRequestPanel
                compact
                status="completed"
                googleReviewUrl={url}
                companyName={COMPANY}
                customerName="Thabo Nkosi"
                customerFirstName="Thabo"
                contact={{ email: "thabo@example.com", phone: "0820000000" }}
                reviewRequestedAt={requestedAt}
                onSend={() => setRequestedAt(new Date().toISOString())}
              />
            )}
          />
          {(startSent || requestedAt) && (
            <JobCard
              c={{ ...card, id: "job-sent", title: "Bedroom install, already asked" }}
              onOpen={() => {}}
              extra={(
                <ReviewRequestPanel
                  compact
                  status="completed"
                  googleReviewUrl={url}
                  companyName={COMPANY}
                  customerName="Lerato Mokoena"
                  customerFirstName="Lerato"
                  contact={{ email: "lerato@example.com", phone: "0830000000" }}
                  reviewRequestedAt="2026-12-26T14:05:00+02:00"
                />
              )}
            />
          )}
        </section>
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <ThemeProvider attribute="class" defaultTheme={dark ? "dark" : "light"}>
    <Harness />
    <Toaster />
  </ThemeProvider>,
);
