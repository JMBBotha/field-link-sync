import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Eye, EyeOff, Lock } from "lucide-react";
import FlAuthFrame, { PwBars } from "@/components/auth/FlAuthFrame";
import { useToast } from "@/hooks/use-toast";
import { resolvePostLoginPath } from "@/lib/postLoginRedirect";
import { withTimeout } from "@/lib/withTimeout";

/** Landing page for invite magic links and "Forgot password?" emails. */
export default function SetPassword() {
  const { session, loading } = useAuth();
  const [pw, setPw] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const { toast } = useToast();
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { error } = await withTimeout(
        supabase.auth.updateUser({ password: pw }),
        12000,
        "Saving your password is taking too long. Check your connection and try again.",
      );
      if (error) {
        setBusy(false);
        return toast({ title: "Couldn't set password", description: error.message, variant: "destructive" });
      }
    } catch (e: unknown) {
      setBusy(false);
      const message = e instanceof Error ? e.message : "Could not save your password.";
      return toast({ title: "Couldn't set password", description: message, variant: "destructive" });
    }
    setBusy(false);
    toast({ title: "Password set" });
    navigate((await resolvePostLoginPath(session!.user.id)).path, { replace: true });
  };
  return (
    <FlAuthFrame>
      <form onSubmit={save}>
        <h2>Set your password</h2>
        {loading ? <p className="sub">Loading…</p> : !session ? (
          <>
            <p className="sub">This link expired or was already used. Ask for a new invite, or use "Forgot password?" on the sign-in page.</p>
            <div className="trk"><button type="button" className="pill" onClick={() => navigate("/login")}>Back to Sign In</button></div>
          </>
        ) : (
          <>
            <p className="sub">{session.user.email}</p>
            <label className="lab" htmlFor="new-password">New password <span>8+ characters</span></label>
            <div className="f">
              <Lock size={18} />
              <input id="new-password" type={showPw ? "text" : "password"} autoComplete="new-password" placeholder="Create a password" minLength={8} required value={pw} onChange={(e) => setPw(e.target.value)} />
              <button type="button" className="eye" onClick={() => setShowPw((v) => !v)} aria-label={showPw ? "Hide password" : "Show password"}>
                {showPw ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            <PwBars value={pw} />
            <div className="trk"><button type="submit" disabled={busy} className="pill">{busy ? "Saving…" : "Save password"}</button></div>
          </>
        )}
      </form>
    </FlAuthFrame>
  );
}
