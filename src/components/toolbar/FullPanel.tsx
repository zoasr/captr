import type { ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { spring } from "@/lib/motion";

/** The expanded island: primary controls, options card, status slip and messages. */
export function FullPanel({ children }: { children: ReactNode }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.9, filter: "blur(6px)" }}
      animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
      exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.94, filter: "blur(4px)" }}
      transition={reduce ? { duration: 0.08 } : spring}
      className="absolute top-0 inset-x-0 flex flex-col"
    >
      {children}
    </motion.div>
  );
}
