import type { VariantProps } from "class-variance-authority";
import { motion, type HTMLMotionProps } from "motion/react";
import { cn } from "@/lib/utils";
import { buttonVariants } from "./button";

type SpringButtonProps = HTMLMotionProps<"button"> & VariantProps<typeof buttonVariants>;

/** Shadcn Button variants with a springy press response. */
export function SpringButton({
  className,
  variant,
  size,
  whileTap = { scale: 0.93 },
  transition = { type: "spring", stiffness: 560, damping: 26 },
  ...props
}: SpringButtonProps) {
  return (
    <motion.button
      className={cn(buttonVariants({ variant, size }), className)}
      whileTap={whileTap}
      transition={transition}
      {...props}
    />
  );
}
