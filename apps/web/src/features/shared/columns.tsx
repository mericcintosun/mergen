/**
 * One column on a phone, two on a large screen. On a phone the parts of both columns follow
 * each other in the order their own `order-*` class gives, so the next thing to do can come
 * between the card and its buttons.
 */
import type { ReactNode } from "react";

export function TwoColumns({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col gap-5 lg:grid lg:grid-cols-2 lg:items-start lg:gap-8">
      {children}
    </div>
  );
}

export function Column({ children }: { children: ReactNode }) {
  return <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-5">{children}</div>;
}
