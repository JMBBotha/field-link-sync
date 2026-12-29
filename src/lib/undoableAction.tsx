import { toast } from "@/components/ui/sonner";

/**
 * One Undo pattern app-wide for reversible actions (mark paid, mark done, archive…):
 * the action applies straight away and a toast offers an outlined "Undo" for 5 seconds.
 * Undo must truly revert the change; if it fails the user is told.
 */
export const UNDO_MS = 5000;

export function showUndo(message: string, undo: () => Promise<unknown> | unknown, opts?: { description?: string; undoneMessage?: string }) {
  return toast(message, {
    description: opts?.description,
    duration: UNDO_MS,
    className: "fl-undo-toast",
    action: {
      label: "Undo",
      onClick: () => {
        void Promise.resolve()
          .then(() => undo())
          .then(() => toast.success(opts?.undoneMessage || "Undone"))
          .catch((e: any) => toast.error("Could not undo", { description: e?.message }));
      },
    },
  });
}
