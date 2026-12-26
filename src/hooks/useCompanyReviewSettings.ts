import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useUserCompanyId } from "@/hooks/useUserCompanyId";

export type CompanyReviewSettings = {
  companyId: string | null;
  companyName: string;
  googleReviewUrl: string | null;
  autoReviewRequestEnabled: boolean;
};

export function useCompanyReviewSettings() {
  const { companyId } = useUserCompanyId() as { companyId?: string | null };
  return useQuery({
    queryKey: ["company-review-settings", companyId],
    enabled: !!companyId,
    queryFn: async (): Promise<CompanyReviewSettings> => {
      const { data, error } = await (supabase.from("companies") as any)
        .select("id, name, google_review_url, auto_review_request_enabled")
        .eq("id", companyId)
        .maybeSingle();
      if (error) throw error;
      return {
        companyId: companyId ?? null,
        companyName: data?.name || "",
        googleReviewUrl: data?.google_review_url ?? null,
        autoReviewRequestEnabled: !!data?.auto_review_request_enabled,
      };
    },
    staleTime: 60_000,
  });
}
