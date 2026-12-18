import { LogoMark } from "@/components/brand/logo-mark";
import { Button } from "@/components/ui/button";
import { useSite } from "@/i18n";
import { LocalLink } from "@/i18n/local-link";
import { Container } from "./container";
import { PageMeta } from "./page-meta";
import { textLinkClass } from "./text-link";

export interface RouteErrorProps {
  /** root: nothing else rendered, so it brings its own logo. site and app: inside their layout. */
  scope: "root" | "site" | "app";
}

/**
 * The error boundary for a layout. Plain words, one primary action (reload,
 * which also fetches a page part that failed to download), and a way home.
 * The error itself is not shown or logged here: it may hold user input.
 */
export function RouteError({ scope }: RouteErrorProps) {
  const copy = useSite().shell.error;
  const body = (
    <div className="flex max-w-[56ch] flex-col items-start gap-4">
      <h1 className="text-[30px] leading-9 font-semibold tracking-[-0.015em] text-balance md:text-[40px] md:leading-[46px]">
        {copy.title}
      </h1>
      <p className="text-lg leading-7 text-pretty text-muted-foreground">{copy.body}</p>
      <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-3">
        <Button
          size="lg"
          className="h-11 rounded-xl px-5 text-[15px]"
          onClick={() => window.location.reload()}
        >
          {copy.reload}
        </Button>
        <LocalLink to="/" className={`${textLinkClass} text-[15px]`}>
          {copy.home}
        </LocalLink>
      </div>
    </div>
  );

  return (
    <>
      <PageMeta title={copy.title} />
      {scope === "root" ? (
        <div className="flex min-h-dvh flex-col">
          <Container className="flex h-[72px] items-center">
            <LogoMark size={32} withWordmark />
          </Container>
          <main className="flex flex-1 items-center">
            <Container className="py-20">{body}</Container>
          </main>
        </div>
      ) : (
        <div role="alert" className="py-20 md:py-32">
          <Container size={scope === "app" ? "narrow" : "default"}>{body}</Container>
        </div>
      )}
    </>
  );
}
