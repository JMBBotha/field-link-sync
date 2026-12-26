
import { lazyRetry } from "@/lib/chunkReload";
import { useSearchParams } from "react-router-dom";
import { useRole } from "@/hooks/useRole";
import FieldAgent from "./FieldAgent";

const FieldTodayPage = lazyRetry(() => import("./FieldTodayPage"));

/** /field: pure technicians land on Today; admins/office and deep links (?lead=, ?view=) keep the full field view. */
export default function FieldHome() {
  const { isFieldAgent, isAdmin, isDispatcher, loading, error, reload } = useRole() as any;
  const [sp] = useSearchParams();
  const deep = [...sp.keys()].length > 0;
  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }
  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4 text-center">
        <div className="space-y-3">
          <p className="font-semibold">Couldn't check your access</p>
          <button type="button" className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground" onClick={() => reload()}>Retry</button>
        </div>
      </div>
    );
  }
  if (isFieldAgent && !isAdmin && !isDispatcher && !deep) return <FieldTodayPage />;
  return <FieldAgent />;
}
