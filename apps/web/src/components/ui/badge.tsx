import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground",
        secondary: "border-border bg-secondary text-secondary-foreground",
        accent: "border-accent-blue/30 bg-accent text-accent-blue",
        outline: "border-border-strong bg-transparent text-foreground",
        success: "border-emerald-500/30 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400",
        warning: "border-amber-500/30 bg-amber-500/12 text-amber-700 dark:text-amber-300",
        danger: "border-rose-500/30 bg-rose-500/12 text-rose-600 dark:text-rose-400",
      },
    },
    defaultVariants: {
      variant: "secondary",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
