import Image from "next/image";

interface Props {
  /** What is loading, for screen readers. */
  alt: string;
  /** Rendered width in CSS pixels; the height keeps the animation's 9:7 ratio. */
  width?: number;
  className?: string;
}

/**
 * The animated owl shown while data or an AI response is on its way.
 *
 * `unoptimized`: the image optimizer cannot re-encode an animated image and
 * would only pass it through (logging a warning each time), so the browser
 * fetches the 111 KB file directly. next/image still gives a fixed box.
 */
export function LoadingAnimation({ alt, width = 80, className = "" }: Props) {
  return (
    <Image
      src="/images/loading.webp"
      alt={alt}
      width={width}
      height={Math.round((width * 7) / 9)}
      unoptimized
      className={`mx-auto ${className}`}
    />
  );
}
