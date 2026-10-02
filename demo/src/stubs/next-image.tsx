/** Stands in for `next/image`: a plain <img>, since there is no image server. */
import React from "react";

type Props = {
  src: string | { src: string };
  alt?: string;
  width?: number | string;
  height?: number | string;
  fill?: boolean;
  priority?: boolean;
  quality?: number;
  sizes?: string;
  unoptimized?: boolean;
  className?: string;
  style?: React.CSSProperties;
  onClick?: () => void;
};

export default function Image({
  src,
  alt = "",
  fill,
  priority,
  quality,
  sizes,
  unoptimized,
  style,
  ...rest
}: Props) {
  const resolved = typeof src === "string" ? src : src.src;
  return (
    <img
      src={resolved}
      alt={alt}
      style={fill ? { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", ...style } : style}
      {...rest}
    />
  );
}
