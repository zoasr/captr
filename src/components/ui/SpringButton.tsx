import { Button as ButtonPrimitive } from "@base-ui/react/button";
import type { VariantProps } from "class-variance-authority";
import { motion, type MotionProps } from "motion/react";
import { cn } from "@/lib/utils";
import { buttonVariants } from "./button";

type SpringButtonProps = ButtonPrimitive.Props &
  VariantProps<typeof buttonVariants> &
  Pick<MotionProps, "whileTap" | "transition">;

/** Shadcn/Base UI Button with a springy press response (Motion via `render`). */
export function SpringButton({
  className,
  variant,
  size,
  whileTap = { scale: 0.93 },
  transition = { type: "spring", stiffness: 560, damping: 26 },
  ...props
}: SpringButtonProps) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size }), className)}
      render={<motion.button whileTap={whileTap} transition={transition} />}
      {...props}
    />
  );
}
