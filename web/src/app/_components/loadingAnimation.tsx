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
 * next/image serves an animated image as-is rather than re-encoding it, so
 * this only buys a fixed box (no layout shift) and lazy loading.
 */
export function LoadingAnimation({ alt, width = 80, className = "" }: Props) {
  return (
    <Image
      src="/images/loading.webp"
      alt={alt}
      width={width}
      height={Math.round((width * 7) / 9)}
      className={`mx-auto ${className}`}
    />
  );
}
