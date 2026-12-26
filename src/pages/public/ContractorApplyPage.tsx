import { FormEvent, useMemo, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useTheme } from "@/hooks/useTheme";
import Footer from "@/components/Footer";
import logoWhite from "@/assets/fieldlynk-logo-white.png";
import logoCard from "@/assets/fieldlynk-logo-card.png";
import {
  APPLY_COPY,
  BOTTLENECKS,
  MONTHLY_VOLUME_LABELS,
  MONTHLY_VOLUMES,
  OWNER_INVOLVEMENTS,
  QUOTE_CALC_DEFAULT,
  QUOTE_CALC_MAX,
  QUOTE_CALC_MIN,
  QUOTING_SETUPS,
  SARACCA_STATUSES,
  TEAM_COUNTS,
  WORK_FOCUSES,
  YEARS_IN_BUSINESS,
  clampQuoteCount,
  contractorApplicationRpcArgs,
  formatRand,
  leakedInstallMaths,
  toggleWorkFocus,
  validateContractorApplication,
  type Bottleneck,
  type MonthlyVolume,
  type OwnerInvolvement,
  type QuotingSetup,
  type SaraccaStatus,
  type TeamCount,
  type WorkFocus,
  type YearsInBusiness,
} from "@/lib/contractorApplication";
import "./apply.css";

const BEFORE_TARGET = [
  {
    breaks: "After-hours & busy-day leads",
    before: "Missed calls go straight to the next Google result",
    target: "Captured 24/7 into one lead inbox",
  },
  {
    breaks: "Quote turnaround",
    before: "Sent 2–3 days later after typing up spreadsheets at night",
    target: "Built on site from live supplier lists in minutes",
  },
  {
    breaks: "Client acceptance",
    before: "PDFs sit unread; endless chasing for a signed copy",
    target: "Clean mobile quote link — client taps Accept",
  },
  {
    breaks: "Deposit & scheduling",
    before: "Techs booked before deposit clears, or forgotten follow-ups",
    target: "Deposit invoice fires first, then passes to Technical",
  },
  {
    breaks: "Data privacy",
    before: "Scattered across personal phones and spreadsheets",
    target: "100% private company workspace, role-locked for sales vs techs",
  },
] as const;

const FIT_CHECK = [
  {
    q: "Who is this built for?",
    a: "South African HVAC and aircon installation/service businesses tired of quoting at night and chasing deposits.",
  },
  {
    q: "Do other contractors see my clients or quotes?",
    a: "Never. Approved companies work off shared supplier lists, and every client, quote, job, and invoice stays strictly private to your company.",
  },
  {
    q: "Do I get instant access?",
    a: "No — every application stays pending until our team vets your business so the network stays clean and reputable.",
  },
  {
    q: "How fast can we run on it?",
    a: "Once approved, your sales lane, quote links, and deposit-first job flow work straight from your phone.",
  },
] as const;

function scrollToForm() {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.getElementById("apply-form")?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
}

function ChoicePills<T extends string>({
  label,
  options,
  value,
  onChange,
  columns,
  multi = false,
}: {
  label: string;
  options: readonly T[];
  value: T | "" | readonly T[];
  onChange: (next: T) => void;
  columns: "three" | "four";
  multi?: boolean;
}) {
  const selected = (option: T) => (Array.isArray(value) ? value.includes(option) : value === option);
  return (
    <fieldset className="fl-apply-field" style={{ marginTop: 16, border: 0, padding: 0 }}>
      <legend className="fl-apply-choice-label">{label}</legend>
      <div
        className={`fl-apply-choices ${columns}`}
        role={multi ? "group" : "radiogroup"}
        aria-label={label}
      >
        {options.map((option) => (
          <button
            key={option}
            type="button"
            role={multi ? "checkbox" : "radio"}
            aria-checked={selected(option)}
            className="fl-apply-choice"
            onClick={() => onChange(option)}
          >
            {option}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export default function ContractorApplyPage() {
  const { resolvedTheme, toggleTheme } = useTheme();
  const dark = resolvedTheme === "dark";
  const [fullName, setFullName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [mobile, setMobile] = useState("");
  const [email, setEmail] = useState("");
  const [serviceAreas, setServiceAreas] = useState("");
  const [monthlyVolume, setMonthlyVolume] = useState<MonthlyVolume | "">("");
  const [bottleneck, setBottleneck] = useState<Bottleneck | "">("");
  const [teamCount, setTeamCount] = useState<TeamCount | "">("");
  const [ownerInvolvement, setOwnerInvolvement] = useState<OwnerInvolvement | "">("");
  const [yearsInBusiness, setYearsInBusiness] = useState<YearsInBusiness | "">("");
  const [workFocus, setWorkFocus] = useState<WorkFocus[]>([]);
  const [currentQuotingSetup, setCurrentQuotingSetup] = useState<QuotingSetup | "">("");
  const [saraccaStatus, setSaraccaStatus] = useState<SaraccaStatus | "">("");
  const [websiteOrFacebookUrl, setWebsiteOrFacebookUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [received, setReceived] = useState(false);
  const [quotes, setQuotes] = useState(QUOTE_CALC_DEFAULT);
  const maths = leakedInstallMaths(quotes);

  const input = useMemo(
    () => ({
      fullName,
      companyName,
      mobile,
      email,
      serviceAreas,
      monthlyVolume,
      bottleneck,
      teamCount,
      ownerInvolvement,
      yearsInBusiness,
      workFocus,
      currentQuotingSetup,
      saraccaStatus,
      websiteOrFacebookUrl,
    }),
    [
      fullName,
      companyName,
      mobile,
      email,
      serviceAreas,
      monthlyVolume,
      bottleneck,
      teamCount,
      ownerInvolvement,
      yearsInBusiness,
      workFocus,
      currentQuotingSetup,
      saraccaStatus,
      websiteOrFacebookUrl,
    ],
  );

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const problem = validateContractorApplication(input);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const { data, error: rpcError } = await (supabase as unknown as {
        rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: { ok?: boolean; status?: string } | null; error: { message: string } | null }>;
      }).rpc("submit_contractor_application", contractorApplicationRpcArgs(input));
      if (rpcError) throw new Error(rpcError.message);
      if (data && data.status && data.status !== "pending") {
        throw new Error("Application could not be queued for review.");
      }
      setReceived(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send the application. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={`fl-apply ${dark ? "dark" : "light"}`} data-testid="apply-page">
      <div className="fl-apply-wrap">
        <header className="fl-apply-top">
          <div className="fl-apply-brand">
            <img src={dark ? logoWhite : logoCard} alt="Field Lynk" />
            <span>FIELD LYNK</span>
          </div>
          <button type="button" className="fl-apply-theme" onClick={toggleTheme} aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}>
            {dark ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </header>

        {received ? (
          <section className="fl-apply-card fl-apply-received" data-testid="apply-received">
            <h1>{APPLY_COPY.receivedHeadline}</h1>
            <p>{APPLY_COPY.receivedBody}</p>
          </section>
        ) : (
          <>
            <section className="fl-apply-card fl-apply-hero" data-testid="apply-hero">
              <p className="fl-apply-eyebrow">{APPLY_COPY.eyebrow}</p>
              <h1>{APPLY_COPY.headline}</h1>
              <p className="sub">{APPLY_COPY.subheadline}</p>
              <button type="button" className="fl-apply-cta" onClick={scrollToForm}>
                {APPLY_COPY.primaryCta}
              </button>
              <p className="fl-apply-trust">{APPLY_COPY.trustLine}</p>
            </section>

            <section className="fl-apply-section" data-testid="apply-maths">
              <div className="fl-apply-card fl-apply-maths">
                <p className="fl-apply-example">Example maths</p>
                <label className="fl-apply-calc-label" htmlFor="apply-quote-count">{APPLY_COPY.calcLabel}</label>
                <div className="fl-apply-calc-controls">
                  <input
                    id="apply-quote-slider"
                    className="fl-apply-slider"
                    type="range"
                    min={QUOTE_CALC_MIN}
                    max={QUOTE_CALC_MAX}
                    step={1}
                    value={quotes}
                    aria-label="Monthly quote volume slider"
                    onChange={(e) => setQuotes(clampQuoteCount(Number(e.target.value)))}
                  />
                  <input
                    id="apply-quote-count"
                    className="fl-apply-calc-number"
                    type="number"
                    inputMode="numeric"
                    min={QUOTE_CALC_MIN}
                    max={QUOTE_CALC_MAX}
                    value={quotes}
                    onChange={(e) => {
                      const next = Number(e.target.value);
                      if (e.target.value === "") return;
                      setQuotes(clampQuoteCount(next));
                    }}
                  />
                </div>
                <p className="fl-apply-calc-out" data-testid="apply-calc-output">
                  Illustrative example: ~<strong className="fl-apply-num">{maths.leakedJobs}</strong> leaked installs/month ≈{" "}
                  <strong className="fl-apply-num">{formatRand(maths.monthlyRand)}/month</strong>{" "}
                  (<span className="fl-apply-num">{formatRand(maths.yearlyRand)}/year</span>) walking out the door without spending an extra rand on ads.
                </p>
                <p className="fl-apply-calc-note">{APPLY_COPY.calcNote}</p>
                <button type="button" className="fl-apply-cta" onClick={scrollToForm}>
                  {APPLY_COPY.calcCta}
                </button>
              </div>
            </section>

            <section className="fl-apply-section" data-testid="apply-before-target">
              <h2>Before → Target</h2>
              <div className="fl-apply-card fl-apply-table-wrap">
                <table className="fl-apply-table">
                  <thead>
                    <tr>
                      <th>What breaks today</th>
                      <th>Typical HVAC Contractor (Before)</th>
                      <th>On Field Lynk Sync (Target)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {BEFORE_TARGET.map((row) => (
                      <tr key={row.breaks}>
                        <td>{row.breaks}</td>
                        <td>{row.before}</td>
                        <td>
                          {row.breaks === "Client acceptance" ? (
                            <>Clean mobile quote link — client taps <strong>Accept</strong></>
                          ) : row.breaks === "Deposit & scheduling" ? (
                            <><strong>Deposit invoice fires first</strong>, then passes to Technical</>
                          ) : (
                            row.target
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="fl-apply-stack">
                {BEFORE_TARGET.map((row) => (
                  <article key={row.breaks} className="fl-apply-card fl-apply-row">
                    <h3>{row.breaks}</h3>
                    <div className="fl-apply-pair">
                      <p><span className="fl-apply-kicker">Before</span>{row.before}</p>
                      <p>
                        <span className="fl-apply-kicker">Target</span>
                        {row.breaks === "Client acceptance" ? (
                          <>Clean mobile quote link — client taps <strong>Accept</strong></>
                        ) : row.breaks === "Deposit & scheduling" ? (
                          <><strong>Deposit invoice fires first</strong>, then passes to Technical</>
                        ) : (
                          row.target
                        )}
                      </p>
                    </div>
                  </article>
                ))}
              </div>
            </section>

            <section className="fl-apply-section" data-testid="apply-fit">
              <h2>Quick 4-Question Fit Check</h2>
              <div className="fl-apply-faq">
                {FIT_CHECK.map((item, i) => (
                  <article key={item.q} className="fl-apply-card">
                    <h3>{i + 1}. {item.q}</h3>
                    <p>{item.a}</p>
                  </article>
                ))}
              </div>
            </section>

            <section className="fl-apply-section" id="apply-form" data-testid="apply-form">
              <form className="fl-apply-card fl-apply-form" onSubmit={onSubmit} noValidate>
                <h2>{APPLY_COPY.formHeading}</h2>
                <p className="lead">Every application stays pending until it is reviewed. Access is never opened automatically.</p>
                <div className="fl-apply-grid two">
                  <div className="fl-apply-field">
                    <label htmlFor="apply-full-name">Full Name</label>
                    <input id="apply-full-name" name="fullName" autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
                  </div>
                  <div className="fl-apply-field">
                    <label htmlFor="apply-company-name">Company Name</label>
                    <input id="apply-company-name" name="companyName" autoComplete="organization" value={companyName} onChange={(e) => setCompanyName(e.target.value)} />
                  </div>
                  <div className="fl-apply-field">
                    <label htmlFor="apply-mobile">Mobile Number</label>
                    <input id="apply-mobile" name="mobile" type="tel" autoComplete="tel" value={mobile} onChange={(e) => setMobile(e.target.value)} />
                  </div>
                  <div className="fl-apply-field">
                    <label htmlFor="apply-email">Email</label>
                    <input id="apply-email" name="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
                  </div>
                </div>

                <div className="fl-apply-field" style={{ marginTop: 16 }}>
                  <label htmlFor="apply-areas">Question 1: Which province / metro areas in South Africa do you service?</label>
                  <textarea id="apply-areas" name="serviceAreas" value={serviceAreas} onChange={(e) => setServiceAreas(e.target.value)} />
                </div>

                <fieldset className="fl-apply-field" style={{ marginTop: 16, border: 0, padding: 0 }}>
                  <legend className="fl-apply-choice-label">Question 2: Roughly how many aircon quotes or service jobs does your team handle per month?</legend>
                  <div className="fl-apply-choices three" role="radiogroup" aria-label="Monthly quote or job volume">
                    {MONTHLY_VOLUMES.map((value) => (
                      <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={monthlyVolume === value}
                        className="fl-apply-choice"
                        onClick={() => setMonthlyVolume(value)}
                      >
                        {MONTHLY_VOLUME_LABELS[value]}
                      </button>
                    ))}
                  </div>
                </fieldset>

                <fieldset className="fl-apply-field" style={{ marginTop: 16, border: 0, padding: 0 }}>
                  <legend className="fl-apply-choice-label">Question 3: What is your biggest bottleneck right now?</legend>
                  <div className="fl-apply-choices four" role="radiogroup" aria-label="Biggest bottleneck">
                    {BOTTLENECKS.map((value) => (
                      <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={bottleneck === value}
                        className="fl-apply-choice"
                        onClick={() => setBottleneck(value)}
                      >
                        {value}
                      </button>
                    ))}
                  </div>
                </fieldset>

                <ChoicePills
                  label="Question 4: Number of installation / service teams"
                  options={TEAM_COUNTS}
                  value={teamCount}
                  onChange={(value) => setTeamCount(value)}
                  columns="four"
                />
                <ChoicePills
                  label="Question 5: Is the owner hands-on?"
                  options={OWNER_INVOLVEMENTS}
                  value={ownerInvolvement}
                  onChange={(value) => setOwnerInvolvement(value)}
                  columns="three"
                />
                <ChoicePills
                  label="Question 6: Years in HVAC business"
                  options={YEARS_IN_BUSINESS}
                  value={yearsInBusiness}
                  onChange={(value) => setYearsInBusiness(value)}
                  columns="four"
                />
                <ChoicePills
                  label="Question 7: Main work focus"
                  options={WORK_FOCUSES}
                  value={workFocus}
                  onChange={(value) => setWorkFocus((current) => toggleWorkFocus(current, value))}
                  columns="four"
                  multi
                />
                <ChoicePills
                  label="Question 8: Current quoting setup"
                  options={QUOTING_SETUPS}
                  value={currentQuotingSetup}
                  onChange={(value) => setCurrentQuotingSetup(value)}
                  columns="four"
                />
                <ChoicePills
                  label="Question 9: SARACCA registered?"
                  options={SARACCA_STATUSES}
                  value={saraccaStatus}
                  onChange={(value) => setSaraccaStatus(value)}
                  columns="three"
                />

                <div className="fl-apply-field" style={{ marginTop: 16 }}>
                  <label htmlFor="apply-website">Website or Facebook page URL (optional)</label>
                  <input
                    id="apply-website"
                    name="websiteOrFacebookUrl"
                    type="text"
                    inputMode="url"
                    autoComplete="url"
                    placeholder="https://..."
                    value={websiteOrFacebookUrl}
                    onChange={(e) => setWebsiteOrFacebookUrl(e.target.value)}
                  />
                  <p className="fl-apply-optional-hint">Used only for a 1-click reputation check. Leave blank if you do not have a page.</p>
                </div>

                {error ? <p className="fl-apply-error" role="alert">{error}</p> : null}

                <button type="submit" className="fl-apply-cta fl-apply-submit" disabled={submitting}>
                  {submitting ? "Sending application…" : APPLY_COPY.submit}
                </button>
              </form>
            </section>
          </>
        )}
      </div>
      <Footer />
    </div>
  );
}
