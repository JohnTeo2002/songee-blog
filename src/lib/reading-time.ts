const WORDS_PER_MINUTE = 220;

/** Strips MDX/Markdown syntax well enough to get a reasonable word count. */
export function estimateReadingTimeMinutes(rawBody: string): number {
  const stripped = rawBody
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]*`/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/[#>*_~-]/g, " ");

  const words = stripped.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / WORDS_PER_MINUTE));
}

export function formatReadingTime(minutes: number): string {
  return `${minutes} min read`;
}

export function readingTimeFor(
  rawBody: string,
  minutes?: number
): string {
  return formatReadingTime(minutes ?? estimateReadingTimeMinutes(rawBody));
}

export function estimateReadingTime(rawBody: string): string {
  return readingTimeFor(rawBody);
}
