/**
 * The product film: a muted loop in a quiet frame, with no player around it. It is the running
 * app, recorded (scripts/film), in the language of the page where that has been filmed and in
 * English where it has not, and in a tall cut for phones.
 *
 * - A picture stands in the frame first, the film's own first one. The film is fetched only when
 *   the frame comes near the screen, plays only while half of it is on screen, and fades in over
 *   the picture.
 * - Whoever asks for less motion, or for less data, gets the picture and a Play button: nothing
 *   is fetched or played until they press it.
 * - Without the film the picture stays, with no button. Without either there is no section.
 */
import { useEffect, useRef, useState } from "react";
import { useInView, useReducedMotion } from "motion/react";
import { Pause, Play } from "lucide-react";
import { Container, OutsideLink, Section } from "@/components/site";
import { Button } from "@/components/ui/button";
import { useLanguage, useSite } from "@/i18n";
import { useIsDesktop } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";
import { KINDS, LONG_FILM, PICTURE, SHAPES, filmFile, filmLanguage } from "./film-files";

/** True when the browser was told to save data. Not every browser says. */
function savesData(): boolean {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
  return connection?.saveData === true;
}

export function Film() {
  const copy = useSite().landing.film;
  const language = filmLanguage(useLanguage());
  const shape = useIsDesktop() ? "wide" : "tall";
  const frame = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  // Not more than this: on a tall screen the frame starts just below the first one, and the film
  // must not compete with the page for the first seconds.
  const near = useInView(frame, { margin: "120px 0px", once: true });
  const onScreen = useInView(frame, { amount: 0.5 });
  const reduce = useReducedMotion();

  const [picture, setPicture] = useState(true);
  const [film, setFilm] = useState<"unknown" | "shown" | "missing">("unknown");
  const [playing, setPlaying] = useState(false);
  /** What the person pressed last, or null while they have not pressed anything. */
  const [pressed, setPressed] = useState<"play" | "pause" | null>(null);

  const wanted = pressed === null ? !reduce && !savesData() : pressed === "play";
  // Once fetched it stays, so a pause does not throw the film away.
  const [fetched, setFetched] = useState(false);
  if (near && wanted && !fetched) setFetched(true);

  useEffect(() => {
    const player = video.current;
    if (!player) return;
    // A browser may refuse to start it. The picture and the button are there either way.
    if (wanted && onScreen) player.play().catch(() => undefined);
    else player.pause();
  }, [wanted, onScreen, fetched, language, shape]);

  if (film === "missing" && !picture) return null;

  return (
    <Section aria-label={copy.label}>
      <Container>
        <figure className="flex flex-col gap-4">
          <div
            ref={frame}
            className="relative aspect-[4/5] overflow-hidden rounded-[18px] bg-muted/70 shadow-lift sm:aspect-[16/10] sm:rounded-[28px]"
          >
            {picture && (
              <picture>
                <source
                  media="(max-width: 639.98px)"
                  srcSet={filmFile(language, "tall", PICTURE)}
                />
                <img
                  src={filmFile(language, "wide", PICTURE)}
                  alt=""
                  width={SHAPES.wide.width}
                  height={SHAPES.wide.height}
                  loading="lazy"
                  decoding="async"
                  onError={() => setPicture(false)}
                  className="absolute inset-0 size-full object-cover dark:brightness-[0.92]"
                />
              </picture>
            )}
            {fetched && film !== "missing" && (
              <video
                // Another language or another shape is another film.
                key={`${language}-${shape}`}
                ref={video}
                aria-label={copy.label}
                width={SHAPES[shape].width}
                height={SHAPES[shape].height}
                muted
                loop
                playsInline
                disablePictureInPicture
                preload="auto"
                onPlaying={() => {
                  setFilm("shown");
                  setPlaying(true);
                }}
                onPause={() => setPlaying(false)}
                className={cn(
                  "absolute inset-0 size-full object-cover transition-opacity duration-300 motion-reduce:transition-none dark:brightness-[0.92]",
                  film === "shown" ? "opacity-100" : "opacity-0",
                )}
              >
                {KINDS.map((kind, i) => (
                  <source
                    key={kind}
                    src={filmFile(language, shape, kind)}
                    type={`video/${kind}`}
                    // The browser tries them in order: when the last one fails there is no film.
                    onError={i === KINDS.length - 1 ? () => setFilm("missing") : undefined}
                  />
                ))}
              </video>
            )}
            {film !== "missing" && (
              <Button
                type="button"
                variant="outline"
                onClick={() => setPressed(playing ? "pause" : "play")}
                aria-label={playing ? copy.pause : copy.play}
                className="absolute right-3 bottom-3 size-11 rounded-full border-transparent bg-card text-foreground shadow-card hover:bg-card sm:right-5 sm:bottom-5 dark:border-transparent dark:bg-card dark:hover:bg-card"
              >
                {playing ? (
                  <Pause aria-hidden className="size-4 fill-current" strokeWidth={0} />
                ) : (
                  <Play
                    aria-hidden
                    className="size-4 translate-x-px fill-current"
                    strokeWidth={0}
                  />
                )}
              </Button>
            )}
          </div>
          {/* It describes the film, so it goes with it: the picture needs no words. */}
          {film !== "missing" && (
            <figcaption className="flex flex-wrap items-baseline gap-x-5 gap-y-2 text-[13px] leading-[18px] text-muted-foreground">
              <span>{copy.caption}</span>
              <OutsideLink href={LONG_FILM}>{copy.longer}</OutsideLink>
            </figcaption>
          )}
        </figure>
      </Container>
    </Section>
  );
}
