import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { withTimeout } from "@/lib/withTimeout";

export const ROLE_LOOKUP_TIMEOUT_MS = 8000;
export const ROLE_LOOKUP_TIMEOUT_MESSAGE = "Checking your access is taking too long.";

export type AppRole = "admin" | "field_agent" | "dispatcher" | "viewer";

interface UseRoleReturn {
  role: AppRole | null;
  roles: AppRole[];
  isAdmin: boolean;
  isFieldAgent: boolean;
  isDispatcher: boolean;
  isViewer: boolean;
  canAccessAdmin: boolean;
  canWrite: boolean;
  /** Only admins may delete company data or bulk-export it (Johan 29 Oct 2026; DB enforces too). */
  canDelete: boolean;
  userId: string | null;
  loading: boolean;
  /** True when the role lookup failed and no roles are cached. Callers must not treat this as a deny. */
  error: boolean;
  reload: () => void;
}

export const useRole = (): UseRoleReturn => {
  const { user, loading: authLoading } = useAuth();
  const userId = user?.id ?? null;

  const { data: roles = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["user-roles", userId],
    queryFn: async () => {
      if (!userId) return [];
      const { data, error } = await withTimeout(
        supabase
          .from("user_roles")
          .select("role")
          .eq("user_id", userId),
        ROLE_LOOKUP_TIMEOUT_MS,
        ROLE_LOOKUP_TIMEOUT_MESSAGE,
      );

      if (error) throw error;
      return (data?.map((r) => r.role) || []) as AppRole[];
    },
    enabled: !!userId,
    // A failed role lookup means "retry", never "deny"
    retry: 4,
    retryDelay: (n) => Math.min(1000 * 2 ** n, 8000),
    refetchInterval: (q) => (q.state.status === "error" ? 5000 : false),
  });

  const isAdmin = roles.includes("admin");
  const isFieldAgent = roles.includes("field_agent");
  const isDispatcher = roles.includes("dispatcher");
  const isViewer = roles.includes("viewer");

  return {
    role: roles[0] || null,
    roles,
    isAdmin,
    isFieldAgent,
    isDispatcher,
    isViewer,
    canAccessAdmin: isAdmin || isDispatcher,
    canWrite: isAdmin || isFieldAgent || isDispatcher,
    canDelete: isAdmin,
    userId,
    // Keep retrying in the background, but do not leave route guards blank forever.
    loading: authLoading || isLoading,
    error: !!userId && isError && roles.length === 0,
    reload: () => { void refetch(); },
  };
};
