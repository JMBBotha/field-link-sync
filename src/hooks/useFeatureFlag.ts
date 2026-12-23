import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useUserCompanyId } from "@/hooks/useUserCompanyId";

/** Reads public.is_feature_enabled(key, company). Missing flags fail open (true). */
export function useFeatureFlag(key: string, companyId?: string | null) {
  const { companyId: mine } = useUserCompanyId();
  const cid = companyId ?? mine ?? null;
  const { data, isLoading } = useQuery({
    queryKey: ["feature-flag", key, cid],
    enabled: !!key,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await (supabase as unknown as { rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: boolean | null; error: { message: string } | null }> }).rpc(
        "is_feature_enabled",
        { p_key: key, p_company: cid },
      );
      if (error) return true;
      return data !== false;
    },
  });
  return { enabled: data !== false, loading: isLoading };
}
