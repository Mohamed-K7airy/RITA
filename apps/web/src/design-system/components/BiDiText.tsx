import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

interface BiDiTextProps extends HTMLAttributes<HTMLSpanElement> {
  children: ReactNode;
  isolate?: boolean;
  as?: "span" | "p" | "div";
}

/**
 * Ensures mixed-language prose and embedded LTR codes/metrics inside RTL sentences
 * maintain natural reading order (Rita Tech Doc §5.2).
 */
export function BiDiText({
  children,
  isolate = false,
  as = "span",
  className,
  ...props
}: BiDiTextProps) {
  const Tag = as;
  return (
    <Tag
      dir={isolate ? "ltr" : "auto"}
      className={cn(isolate && "bidi-isolate inline-block", className)}
      {...props}
    >
      {children}
    </Tag>
  );
}
