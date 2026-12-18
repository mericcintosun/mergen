import type { ComponentProps, ReactNode } from "react";
import { Link, type To } from "react-router";
import { m } from "motion/react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/i18n";
import { localTo } from "@/i18n/local-link";
import { press } from "@/lib/motion";
import { cn } from "@/lib/utils";

const MotionLink = m.create(Link);

type ButtonProps = ComponentProps<typeof Button>;

export interface LinkButtonProps {
  to: To;
  variant?: ButtonProps["variant"];
  /** The site sizes: lg (44 px, the default) for calls to action, default (36 px) for the header. */
  size?: "default" | "lg";
  className?: string;
  children?: ReactNode;
  onClick?: ComponentProps<typeof Link>["onClick"];
  "aria-label"?: string;
}

/**
 * A router Link dressed as a shadcn Button. It presses to 0.97 on the press
 * spring (transforms are off under reduced motion). Remember: one default
 * (primary) variant per screen.
 */
export function LinkButton({
  to,
  variant = "default",
  size = "lg",
  className,
  children,
  ...rest
}: LinkButtonProps) {
  const language = useLanguage();
  return (
    <Button
      asChild
      variant={variant}
      className={cn(
        "rounded-xl font-medium active:not-aria-[haspopup]:translate-y-0",
        size === "lg" ? "h-11 gap-2 px-5 text-[15px]" : "h-9 gap-1.5 px-3.5 text-sm",
        className,
      )}
    >
      <MotionLink
        to={localTo(to, language)}
        whileTap={{ scale: 0.97 }}
        transition={press}
        {...rest}
      >
        {children}
      </MotionLink>
    </Button>
  );
}
