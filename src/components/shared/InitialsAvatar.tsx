import { cn } from "@/lib/utils";
import {
  avatarSwatch,
  initialsFromName,
  STATUS_DOT,
  statusDotSize,
  type AvatarKind,
  type AvatarStatus,
} from "@/lib/initialsAvatar";

export type InitialsAvatarProps = {
  name?: string | null;
  kind?: AvatarKind;
  size?: number;
  status?: AvatarStatus;
  className?: string;
  title?: string;
  /** Kept so QuoteCard tests can still find the rep chip. */
  "data-rep-initials"?: boolean | "";
};

/** Circles for people, rounded squares for companies/teams. Hash colour from the name. */
export default function InitialsAvatar({
  name,
  kind = "person",
  size = 32,
  status,
  className,
  title,
  ...rest
}: InitialsAvatarProps) {
  const swatch = avatarSwatch(name);
  const initials = initialsFromName(name);
  const dot = status ? statusDotSize(size) : 0;
  const font = Math.max(10, Math.round(size * 0.36));
  return (
    <span
      className={cn("fl-avatar relative inline-flex shrink-0 items-center justify-center font-bold leading-none", className)}
      data-kind={kind}
      data-status={status}
      title={title ?? name ?? undefined}
      style={{
        width: size,
        height: size,
        fontSize: font,
        background: swatch.bg,
        color: swatch.fg,
        borderRadius: kind === "company" ? "0.5rem" : "999px",
      }}
      {...rest}
    >
      {initials}
      {status && (
        <span
          className="fl-avatar-dot absolute rounded-full"
          aria-hidden="true"
          style={{
            width: dot,
            height: dot,
            right: -1,
            bottom: -1,
            background: STATUS_DOT[status],
            boxShadow: "0 0 0 2px var(--avatar-ring, hsl(var(--card)))",
          }}
        />
      )}
    </span>
  );
}
