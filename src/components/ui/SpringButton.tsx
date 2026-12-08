import { Button as ButtonPrimitive } from "@base-ui/react/button";
import type { VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import { buttonVariants } from "./button";

type SpringButtonProps = ButtonPrimitive.Props & VariantProps<typeof buttonVariants>;

/** Shadcn/Base UI Button with a CSS press response (`active:scale-…` below). */
export function SpringButton({ className, variant, size, ...props }: SpringButtonProps) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(
        buttonVariants({ variant, size }),
        // `spring-button` is only the reduced-motion hook in island.css.
        "spring-button transition-[transform,background-color,filter] duration-[160ms] ease-[var(--ease-out)] active:scale-[0.93]",
        className,
      )}
      {...props}
    />
  );
}
