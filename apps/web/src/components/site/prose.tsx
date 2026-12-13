import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface ProseProps {
  className?: string;
  children?: ReactNode;
}

/** Running text: body 16/26, at most 56 characters wide, quiet lists and links. */
export function Prose({ className, children }: ProseProps) {
  return (
    <div
      data-slot="prose"
      className={cn(
        "max-w-[56ch] text-base leading-[26px] text-pretty text-foreground",
        "[&>*+*]:mt-4 [&_h2]:mt-10 [&_h2]:text-[22px] [&_h2]:leading-7 [&_h2]:font-semibold [&_h2]:tracking-[-0.01em] [&_h3]:mt-8 [&_h3]:text-lg [&_h3]:leading-[26px] [&_h3]:font-semibold",
        "[&_ul]:flex [&_ul]:flex-col [&_ul]:gap-2 [&_ul]:pl-5 [&_ul>li]:list-disc [&_ul>li]:marker:text-muted-foreground [&_ol]:flex [&_ol]:flex-col [&_ol]:gap-2 [&_ol]:pl-5 [&_ol>li]:list-decimal",
        "[&_a]:underline [&_a]:decoration-1 [&_a]:underline-offset-4 [&_a:hover]:decoration-2 [&_strong]:font-semibold [&_.muted]:text-muted-foreground",
        className,
      )}
    >
      {children}
    </div>
  );
}
