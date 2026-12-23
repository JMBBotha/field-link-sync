import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { authCorsHeaders, requireUser } from "../_shared/auth.ts";

const PLATFORM_OWNER_EMAIL = "johan@0800becool.co.za";
const BAN_DURATION = "876000h";

type Action = "password_reset" | "ban_user" | "unban_user";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...authCorsHeaders, "Content-Type": "application/json" },
  });

function adminClient() {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );
}

function userClient(req: Request) {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
    {
      auth: { persistSession: false },
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    },
  );
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: authCorsHeaders });

  try {
    const auth = await requireUser(req);
    if (!auth.ok) return auth.response;
    if (!auth.userId) return json({ error: "Not authenticated" }, 401);

    const userDb = userClient(req);
    const { data: owner, error: ownerErr } = await userDb.rpc("is_platform_owner");
    if (ownerErr || owner !== true) return json({ error: "Not authorized" }, 403);

    const body = await req.json().catch(() => ({}));
    const action = body?.action as Action;
    const userId = typeof body?.user_id === "string" ? body.user_id : "";
    if (!["password_reset", "ban_user", "unban_user"].includes(action)) {
      return json({ error: "Unknown action" }, 400);
    }
    if (!userId) return json({ error: "user_id is required" }, 400);

    const admin = adminClient();
    const { data: target, error: targetErr } = await admin.auth.admin.getUserById(userId);
    const email = target?.user?.email ?? "";
    if (targetErr || !target?.user) return json({ error: "User not found" }, 404);

    if ((action === "ban_user" || action === "unban_user") && userId === auth.userId) {
      return json({ error: "You cannot block or unblock your own account" }, 400);
    }
    if (action === "ban_user" && email.toLowerCase() === PLATFORM_OWNER_EMAIL) {
      return json({ error: "The platform owner account cannot be blocked" }, 400);
    }

    const before = {
      email,
      banned_until: target.user.banned_until ?? null,
    };

    if (action === "password_reset") {
      if (!email) return json({ error: "This user has no email address" }, 400);
      const origin = req.headers.get("origin") || Deno.env.get("SITE_URL") || "";
      const redirectTo = origin ? `${origin.replace(/\/$/, "")}/set-password` : undefined;
      const { error } = await admin.auth.resetPasswordForEmail(email, redirectTo ? { redirectTo } : undefined);
      if (error) return json({ error: error.message }, 400);
    } else if (action === "ban_user") {
      const { error } = await admin.auth.admin.updateUserById(userId, { ban_duration: BAN_DURATION });
      if (error) return json({ error: error.message }, 400);
    } else {
      const { error } = await admin.auth.admin.updateUserById(userId, { ban_duration: "none" });
      if (error) return json({ error: error.message }, 400);
    }

    const after = action === "password_reset"
      ? { email, reset_email_sent: true }
      : action === "ban_user"
        ? { email, banned: true, ban_duration: BAN_DURATION }
        : { email, banned: false };

    const logAction = action === "password_reset"
      ? "password_reset"
      : action === "ban_user"
        ? "user_block"
        : "user_unblock";

    const { error: logErr } = await userDb.rpc("super_admin_log_action", {
      p_action: logAction,
      p_target_type: "user",
      p_target_id: userId,
      p_target_label: email || userId,
      p_before: before,
      p_after: after,
    });
    if (logErr) {
      await admin.from("super_admin_audit_log").insert({
        actor_id: auth.userId,
        actor_email: PLATFORM_OWNER_EMAIL,
        action: logAction,
        target_type: "user",
        target_id: userId,
        target_label: email || userId,
        before_json: before,
        after_json: after,
      });
    }

    return json({ ok: true, action: logAction, user_id: userId });
  } catch (err) {
    console.error("super-admin-actions", err instanceof Error ? err.message : err);
    return json({ error: err instanceof Error ? err.message : "Action failed" }, 500);
  }
});
