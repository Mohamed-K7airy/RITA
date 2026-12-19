import { useState } from "react";
import { cn } from "@/lib/utils";

interface RitaAvatarProps {
  variant?: "avatar" | "mascot";
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  className?: string;
  alt?: string;
}

const SIZE_CLASSES: Record<NonNullable<RitaAvatarProps["size"]>, string> = {
  xs: "size-6 p-0.5",
  sm: "size-7 p-1",
  md: "size-9 p-1.5",
  lg: "size-12 p-2",
  xl: "size-20 p-2.5",
};

export function RitaAvatar({
  variant = "avatar",
  size = "sm",
  className,
  alt = "Rita AI",
}: RitaAvatarProps) {
  const [failed, setFailed] = useState(false);

  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-white/15 bg-[#0E1014] dark:border-border-strong",
        variant === "mascot" &&
          "bg-[radial-gradient(circle_at_48%_36%,#1E2129_0%,#0B0C10_100%)] shadow-[inset_0_1px_0_rgba(255,255,255,0.09)]",
        SIZE_CLASSES[size],
        className,
      )}
    >
      {!failed ? (
        <img
          src="/brand/rita-logo.svg"
          alt={alt}
          onError={() => setFailed(true)}
          className="size-full object-contain select-none"
          loading="eager"
          decoding="async"
          draggable={false}
        />
      ) : (
        <img
          src="/brand/favicon.svg"
          alt={alt}
          className="size-full object-contain select-none"
          draggable={false}
        />
      )}
    </span>
  );
}
