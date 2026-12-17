import { useState } from "react";
import { cn } from "@/lib/utils";

interface RitaAvatarProps {
  variant?: "avatar" | "mascot";
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  className?: string;
  alt?: string;
}

const SIZE_CLASSES: Record<NonNullable<RitaAvatarProps["size"]>, string> = {
  xs: "size-6",
  sm: "size-7",
  md: "size-9",
  lg: "size-12",
  xl: "size-20",
};

export function RitaAvatar({
  variant = "avatar",
  size = "sm",
  className,
  alt = "Rita AI",
}: RitaAvatarProps) {
  const [failed, setFailed] = useState(false);
  const src =
    variant === "mascot" ? "/brand/rita-mascot.jpg" : "/brand/rita-avatar.jpg";

  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-border-strong bg-surface-elevated",
        SIZE_CLASSES[size],
        className,
      )}
    >
      {!failed ? (
        <img
          src={src}
          alt={alt}
          onError={() => setFailed(true)}
          className="size-full object-cover"
          loading="eager"
          decoding="async"
        />
      ) : (
        <img
          src="/brand/favicon.svg"
          alt={alt}
          className="size-full object-cover"
        />
      )}
    </span>
  );
}
