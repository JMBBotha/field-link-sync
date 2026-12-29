import { useState, useEffect, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { useTheme } from "@/hooks/useTheme";
import {
  Loader2, Mail, Lock, User, Eye, EyeOff, Building2, Wrench, Tag, Repeat, Star, Phone, Sun, Moon, Check, Info,
} from "lucide-react";
import { AuthOrb, AuthSamsungFooter, PwBars, AUTH_TITLE, signInSuccessBeatMs } from "@/components/auth/FlAuthFrame";
import { withTimeout } from "@/lib/withTimeout";
import { resolvePostLoginPath } from "@/lib/postLoginRedirect";
import { SIGNUP_ROLES, signupMetadata, type SignupRole } from "@/lib/signupRoles";
import { useBlurValidation } from "@/lib/formValidation";
import "./auth.css";

/** Covers post-login profile lookup (8s + one retry) and a stuck same-page redirect. */
export const SIGN_IN_REDIRECT_TIMEOUT_MS = 20000;
export const SIGN_IN_REDIRECT_TIMEOUT_MESSAGE = "Signing you in is taking too long. Check your connection and try again.";
const AUTH_REQUEST_TIMEOUT_MS = 12000;

const ROLE_ICONS: Record<SignupRole, typeof Building2> = {
  company_new: Building2, company_tech: Wrench, company_sales: Tag, massair_dual: Repeat, independent: Star,
};

const Auth = () => {
  const [loading, setLoading] = useState(false);
  const [redirecting, setRedirecting] = useState(false);
  const redirectingRef = useRef(false);
  const beatHoldRef = useRef(false);
  const hadSessionRef = useRef(false);
  const [signedInBeat, setSignedInBeat] = useState(false);
  const [isLogin, setIsLogin] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [role, setRole] = useState<SignupRole>("company_new");
  const [indKind, setIndKind] = useState<"tech" | "sales">("tech");
  const [companyName, setCompanyName] = useState("");
  const [phone, setPhone] = useState("");
  const authValidation = useBlurValidation<"email" | "password">({
    email: (v) => {
      const trimmed = v.trim();
      if (!trimmed) return "Enter your email address.";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return "Enter a valid email address (for example name@company.co.za).";
      return undefined;
    },
    password: (v) => {
      if (!v) return "Enter your password.";
      const minLen = isLogin ? 6 : 8;
      if (v.length < minLen) return `Password must be at least ${minLen} characters.`;
      return undefined;
    },
  });
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const rawNext = searchParams.get("next") ?? "";
  // Only accept same-origin relative paths to avoid open redirects.
  const nextPath = rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "";
  const { toast } = useToast();
  const { session } = useAuth();
  const sessionUserId = session?.user?.id ?? null;
  const { resolvedTheme, toggleTheme } = useTheme();
  const dark = resolvedTheme === "dark";

  useEffect(() => {
    // A dropped session must free the form. Leaving redirecting set keeps Sign in disabled.
    // Keep the success beat up while we wait for the first session after password sign-in.
    if (!sessionUserId) {
      if (hadSessionRef.current) {
        hadSessionRef.current = false;
        redirectingRef.current = false;
        beatHoldRef.current = false;
        setRedirecting(false);
        setSignedInBeat(false);
      }
      return;
    }
    hadSessionRef.current = true;

    let alive = true;
    const watchdog = window.setTimeout(() => {
      if (!alive) return;
      redirectingRef.current = false;
      beatHoldRef.current = false;
      setRedirecting(false);
      setSignedInBeat(false);
      toast({
        title: "Couldn't finish signing in",
        description: SIGN_IN_REDIRECT_TIMEOUT_MESSAGE,
        variant: "destructive",
      });
    }, SIGN_IN_REDIRECT_TIMEOUT_MS);

    const redirectUser = async (userId: string) => {
      if (redirectingRef.current) return;
      redirectingRef.current = true;
      setRedirecting(true);

      try {
        if (nextPath) {
          window.location.replace(nextPath);
          return;
        }
        const { path, error } = await resolvePostLoginPath(userId);
        if (error && alive) {
          toast({ title: "Couldn't load your account", description: error, variant: "destructive" });
        }
        navigate(path);
      } catch (e: unknown) {
        if (!alive) return;
        redirectingRef.current = false;
        setRedirecting(false);
        const message = e instanceof Error && e.message ? e.message : SIGN_IN_REDIRECT_TIMEOUT_MESSAGE;
        toast({ title: "Couldn't finish signing in", description: message, variant: "destructive" });
      }
    };

    const beatMs = beatHoldRef.current ? signInSuccessBeatMs() : 0;
    let beatTimer = 0;
    if (beatMs <= 0) {
      beatHoldRef.current = false;
      void redirectUser(sessionUserId);
    } else {
      beatTimer = window.setTimeout(() => {
        if (!alive) return;
        beatHoldRef.current = false;
        void redirectUser(sessionUserId);
      }, beatMs);
    }

    return () => {
      alive = false;
      window.clearTimeout(watchdog);
      if (beatTimer) window.clearTimeout(beatTimer);
    };
    // toast is stable enough for this page; including it restarts the redirect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionUserId, navigate, nextPath]);

  useEffect(() => {
    if (!signedInBeat || sessionUserId) return;
    const t = window.setTimeout(() => {
      beatHoldRef.current = false;
      setSignedInBeat(false);
      toast({
        title: "Couldn't finish signing in",
        description: SIGN_IN_REDIRECT_TIMEOUT_MESSAGE,
        variant: "destructive",
      });
    }, SIGN_IN_REDIRECT_TIMEOUT_MS);
    return () => window.clearTimeout(t);
    // toast is stable enough for this page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedInBeat, sessionUserId]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setLoading(true);

    // Read straight from the DOM so password-manager autofill (which may not
    // fire React onChange) still submits the real values.
    const form = e.currentTarget;
    const emailEl = form.elements.namedItem("email") as HTMLInputElement | null;
    const passwordEl = form.elements.namedItem("password") as HTMLInputElement | null;
    const nameEl = form.elements.namedItem("fullName") as HTMLInputElement | null;
    const emailValue = (emailEl?.value ?? email).trim();
    const passwordValue = passwordEl?.value ?? password;
    const fullNameValue = (nameEl?.value ?? fullName).trim();
    if (emailValue !== email) setEmail(emailValue);
    if (passwordValue !== password) setPassword(passwordValue);

    try {
      if (isLogin) {
        beatHoldRef.current = true;
        const { error } = await withTimeout(
          supabase.auth.signInWithPassword({ email: emailValue, password: passwordValue }),
          AUTH_REQUEST_TIMEOUT_MS,
          "Sign-in is taking too long. Check your connection and try again.",
        );
        if (error) {
          beatHoldRef.current = false;
          throw error;
        }
        setSignedInBeat(true);
        toast({ title: "Welcome back!", description: "You've successfully logged in." });
      } else {
        if ((role === "company_tech" || role === "company_sales") && !companyName.trim()) {
          throw new Error("Enter the company you work for.");
        }
        const emailRedirectTo = nextPath
          ? `${window.location.origin}/login?next=${encodeURIComponent(nextPath)}`
          : `${window.location.origin}/`;
        const { error } = await withTimeout(
          supabase.auth.signUp({
            email: emailValue,
            password: passwordValue,
            options: {
              data: signupMetadata(role, {
                fullName: fullNameValue, companyName: companyName.trim(), phone: phone.trim(), independentKind: indKind,
              }),
              emailRedirectTo,
            },
          }),
          AUTH_REQUEST_TIMEOUT_MS,
          "Creating your account is taking too long. Check your connection and try again.",
        );
        if (error) throw error;
        toast({
          title: "Account created!",
          description: role === "independent"
            ? "Check your email to verify your address. Your application is pending approval."
            : "Check your email to verify your address. Massair CT will approve your account before you can start.",
        });
        setIsLogin(true);
      }
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  // Shared by "Forgot password?" and the invited-staff note: email a link to /set-password.
  const sendPasswordLink = async () => {
    const em = ((document.getElementById("email") as HTMLInputElement)?.value || email).trim();
    if (!em) return toast({ title: "Enter your email first", variant: "destructive" });
    try {
      const { error } = await withTimeout(
        supabase.auth.resetPasswordForEmail(em, { redirectTo: `${window.location.origin}/set-password` }),
        AUTH_REQUEST_TIMEOUT_MS,
        "Sending the reset link is taking too long. Check your connection and try again.",
      );
      toast(error ? { title: "Error", description: error.message, variant: "destructive" } : { title: "Check your email for a link to set a new password" });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : "Could not send the reset link.";
      toast({ title: "Error", description: message, variant: "destructive" });
    }
  };

  const needsCompany = role === "company_new" || role === "company_tech" || role === "company_sales";
  const busy = loading || redirecting;

  return (
    <div className={`fl-auth ${dark ? "dark" : "light"}`} data-testid="fl-auth">
      <button type="button" className="theme" onClick={toggleTheme} aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}>
        {dark ? <Sun size={18} /> : <Moon size={18} />}
      </button>
      <AuthOrb />

      <div className={`card ${isLogin ? "" : "wide"}`}>
        <h1 className="t">{AUTH_TITLE}</h1>
        {signedInBeat ? (
          <div className="ok" data-testid="signed-in-beat" role="status" aria-live="polite">
            <div className="ok-ring" aria-hidden="true"><Check size={32} strokeWidth={2.5} /></div>
            <strong>You're in</strong>
            <span>Signed in securely</span>
          </div>
        ) : (
          <>
            <p className="sub">
              {isLogin
                ? "Welcome back. Sign in to your jobs, leads and team."
                : "Create your account. Pick how you'll use Field Lynk, it takes about a minute."}
            </p>

            <div className="auth-tabs" role="tablist" aria-label="Account access">
              <button type="button" role="tab" id="auth-tab-signin" aria-selected={isLogin} aria-controls="auth-panel" onClick={() => setIsLogin(true)}>
                Sign in
              </button>
              <button type="button" role="tab" id="auth-tab-signup" aria-selected={!isLogin} aria-controls="auth-panel" onClick={() => setIsLogin(false)}>
                Sign up
              </button>
            </div>

            <form id="auth-panel" role="tabpanel" aria-labelledby={isLogin ? "auth-tab-signin" : "auth-tab-signup"} onSubmit={handleSubmit}>
              {!isLogin && (
                <>
                  <div className="lab" id="role-label">I'm joining as</div>
                  <div className="roles" role="radiogroup" aria-labelledby="role-label">
                    {SIGNUP_ROLES.map((r) => {
                      const Icon = ROLE_ICONS[r.id];
                      return (
                        <button
                          key={r.id}
                          type="button"
                          role="radio"
                          aria-checked={role === r.id}
                          data-role={r.id}
                          className={`r ${r.id === "independent" ? "w" : ""}`}
                          onClick={() => setRole(r.id)}
                        >
                          <span className="ri"><Icon size={16} /></span>
                          <div>
                            {r.title}
                            {r.badge && <span className="badge">{r.badge}</span>}
                            <small>{r.blurb}</small>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {role === "independent" && (
                    <div className="seg">
                      <button type="button" aria-pressed={indKind === "tech"} onClick={() => setIndKind("tech")}>Technician</button>
                      <button type="button" aria-pressed={indKind === "sales"} onClick={() => setIndKind("sales")}>Sales agent</button>
                    </div>
                  )}

                  <label className="lab" htmlFor="fullName">Full name</label>
                  <div className="f">
                    <User size={18} />
                    <input id="fullName" name="fullName" type="text" autoComplete="name" placeholder="Your name"
                      value={fullName} onChange={(e) => setFullName(e.target.value)} required />
                  </div>

                  {needsCompany && (
                    <>
                      <label className="lab" htmlFor="companyName">
                        {role === "company_new" ? "Company name" : "Company you work for"}
                      </label>
                      <div className="f">
                        <Building2 size={18} />
                        <input id="companyName" name="companyName" type="text" autoComplete="organization"
                          placeholder={role === "company_new" ? "Your AC business" : "Your employer"}
                          value={companyName} onChange={(e) => setCompanyName(e.target.value)} required={role !== "company_new"} />
                      </div>
                    </>
                  )}

                  <label className="lab" htmlFor="phone">Mobile number <span>optional</span></label>
                  <div className="f">
                    <Phone size={18} />
                    <input id="phone" name="phone" type="tel" autoComplete="tel" inputMode="tel" placeholder="082 000 0000"
                      value={phone} onChange={(e) => setPhone(e.target.value)} />
                  </div>
                </>
              )}

              <label className="lab" htmlFor="email">Email address</label>
              <div className="f">
                <Mail size={18} />
                <input id="email" name="email" type="email" autoComplete="username" inputMode="email"
                  placeholder="you@example.com" value={email} aria-invalid={!!authValidation.errors.email}
                  onBlur={(e) => authValidation.handleBlur("email", e.target.value)}
                  onChange={(e) => { setEmail(e.target.value); authValidation.handleChange("email", e.target.value); }} required />
              </div>
              {authValidation.errors.email && <p role="alert" data-testid="auth-email-error" className="mt-1 text-xs font-medium text-destructive">{authValidation.errors.email}</p>}

              <div className="lab">
                <label htmlFor="password">Password</label>
                {isLogin ? (
                  <button type="button" onClick={sendPasswordLink}>Forgot?</button>
                ) : (
                  <span>8+ characters</span>
                )}
              </div>
              <div className="f">
                <Lock size={18} />
                <input id="password" name="password" type={showPw ? "text" : "password"}
                  autoComplete={isLogin ? "current-password" : "new-password"}
                  placeholder={isLogin ? "Your password" : "Create a password"}
                  value={password} aria-invalid={!!authValidation.errors.password}
                  onBlur={(e) => authValidation.handleBlur("password", e.target.value)}
                  onChange={(e) => { setPassword(e.target.value); authValidation.handleChange("password", e.target.value); }} required minLength={isLogin ? 6 : 8} />
                <button type="button" className="eye" onClick={() => setShowPw((v) => !v)} aria-label={showPw ? "Hide password" : "Show password"}>
                  {showPw ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
              {authValidation.errors.password && <p role="alert" data-testid="auth-password-error" className="mt-1 text-xs font-medium text-destructive">{authValidation.errors.password}</p>}
              {!isLogin && <PwBars value={password} />}

              {!isLogin && role !== "independent" && (
                <p className="note">Sign-ups through Massair CT are approved before you can start. Already-approved companies can add their own techs and salespeople from Team.</p>
              )}

              <div className="trk">
                <button type="submit" className="pill" disabled={busy}>
                  {busy ? <Loader2 size={18} className="animate-spin" /> : null}
                  {redirecting ? "Signing you in..." : isLogin ? "Sign in" : "Create account"}
                </button>
              </div>
              {redirecting && <div className="st"><i />Signed in, taking you to your dashboard…</div>}
              {!isLogin && <div className="hint">We'll email you a link to confirm your address.</div>}
              {isLogin && (
                <div data-testid="invite-password-note" className="new">
                  <Info size={16} aria-hidden="true" />
                  <span><em>Welcome!</em> New to the team, add email address, and click forgot password.</span>
                </div>
              )}
            </form>

            <div className="dv" />
            <div className="ft">
              {isLogin ? "No account yet? " : "Already have an account? "}
              <button type="button" className="lnk" onClick={() => setIsLogin(!isLogin)}>
                {isLogin ? "Create one" : "Sign in"}
              </button>
            </div>
          </>
        )}
      </div>
      <AuthSamsungFooter />
    </div>
  );
};

export default Auth;
