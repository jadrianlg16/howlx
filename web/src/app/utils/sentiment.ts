/** The API's closed vocabulary (see CallReport), as this interface shows it. */
const SENTIMENTS: Record<string, { label: string; badge: string }> = {
  Positive: { label: "Positivo", badge: "bg-green-100 text-green-800" },
  Negative: { label: "Negativo", badge: "bg-red-100 text-red-800" },
  Neutral: { label: "Neutral", badge: "bg-gray-100 text-gray-800" },
  Mixed: { label: "Mixto", badge: "bg-amber-100 text-amber-800" },
};

/** Anything outside the vocabulary is shown as it came, without a colour. */
export function describeSentiment(value: string | null | undefined) {
  return (
    SENTIMENTS[value ?? ""] ?? {
      label: value?.trim() ? value : "—",
      badge: "bg-gray-100 text-gray-800",
    }
  );
}
