import { useEffect, useState, type ComponentProps } from "react";
import { useTheme } from "next-themes";
import { Toaster as Sonner, toast as sonnerToast } from "sonner";
import { TOAST_MS, TOAST_VISIBLE, toastDuration, toastPosition, type ToastPlace } from "@/lib/smartToast";

type ToasterProps = ComponentProps<typeof Sonner>;

function useToastPlace(): ToastPlace {
  const [place, setPlace] = useState<ToastPlace>(() => toastPosition());
  useEffect(() => {
    const sync = () => setPlace(toastPosition(window.innerWidth));
    sync();
    window.addEventListener("resize", sync);
    return () => window.removeEventListener("resize", sync);
  }, []);
  return place;
}

type ToastFn = typeof sonnerToast;

function withDuration(kind: keyof typeof TOAST_MS, fn: (...args: any[]) => string | number): (...args: any[]) => string | number {
  return (message: unknown, data?: Record<string, unknown>) =>
    fn(message, { duration: toastDuration(kind), ...data });
}

/** Sonner toast with Field Lynk durations. Call-site `duration` still wins. */
const toast = Object.assign(
  ((message: unknown, data?: Record<string, unknown>) =>
    sonnerToast(message as any, { duration: TOAST_MS.default, ...data })) as ToastFn,
  sonnerToast,
  {
    success: withDuration("success", sonnerToast.success.bind(sonnerToast)),
    info: withDuration("info", sonnerToast.info.bind(sonnerToast)),
    warning: withDuration("warning", sonnerToast.warning.bind(sonnerToast)),
    error: withDuration("error", sonnerToast.error.bind(sonnerToast)),
    message: withDuration("default", sonnerToast.message.bind(sonnerToast)),
  },
) as ToastFn;

/** Destructive / reversible action: longer warning toast with a clean Undo button. */
export function undoToast(
  message: string,
  onUndo: () => void,
  opts?: { description?: string; duration?: number },
) {
  return toast(message, {
    description: opts?.description,
    duration: opts?.duration ?? TOAST_MS.warning,
    action: { label: "Undo", onClick: onUndo },
  });
}

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme();
  const position = useToastPlace();

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      className="toaster group"
      position={position}
      visibleToasts={TOAST_VISIBLE}
      closeButton
      duration={TOAST_MS.default}
      expand
      gap={10}
      offset={position === "top-center" ? "max(28px, env(safe-area-inset-top, 0px))" : 56}
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:border group-[.toaster]:border-border group-[.toaster]:rounded-[var(--radius-card)] group-[.toaster]:shadow-[var(--shadow-dropdown)] group-[.toaster]:backdrop-blur-md",
          title: "group-[.toast]:font-semibold group-[.toast]:tracking-tight",
          description: "group-[.toast]:text-sm group-[.toast]:text-muted-foreground",
          actionButton: "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground group-[.toast]:rounded-md",
          cancelButton: "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground group-[.toast]:rounded-md",
          success: "group-[.toaster]:border-l-4 group-[.toaster]:border-l-green-500",
          error: "group-[.toaster]:border-l-4 group-[.toaster]:border-l-destructive",
          warning: "group-[.toaster]:border-l-4 group-[.toaster]:border-l-amber-500",
          info: "group-[.toaster]:border-l-4 group-[.toaster]:border-l-primary",
        },
      }}
      {...props}
    />
  );
};

export { Toaster, toast };
export type { ToasterProps };
