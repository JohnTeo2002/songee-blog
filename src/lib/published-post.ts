export interface PublishedPostFields {
  title: string;
  description: string;
  pubDate: string;
  updatedDate?: string;
  tags: string[];
  draft: boolean;
  canonicalUrl?: string;
  heroAlt?: string;
  readingTimeMinutes?: number;
  body: string;
}

export interface PublishedPost extends PublishedPostFields {
  slug: string;
}

export function isPublishedPostSlug(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}-[a-z0-9-]+$/.test(value);
}

export function serializePublishedPost(post: PublishedPost): string {
  const frontmatter = [
    `slug: ${JSON.stringify(post.slug)}`,
    `title: ${JSON.stringify(post.title)}`,
    `description: ${JSON.stringify(post.description)}`,
    `pubDate: ${JSON.stringify(post.pubDate)}`,
    ...(post.updatedDate
      ? [`updatedDate: ${JSON.stringify(post.updatedDate)}`]
      : []),
    `tags: ${JSON.stringify(post.tags)}`,
    `draft: ${JSON.stringify(post.draft)}`,
    ...(post.canonicalUrl
      ? [`canonicalUrl: ${JSON.stringify(post.canonicalUrl)}`]
      : []),
    ...(post.heroAlt ? [`heroAlt: ${JSON.stringify(post.heroAlt)}`] : []),
    ...(post.readingTimeMinutes === undefined
      ? []
      : [`readingTimeMinutes: ${JSON.stringify(post.readingTimeMinutes)}`]),
  ];

  return ["---", ...frontmatter, "---", "", post.body, ""].join("\n");
}

export function parsePublishedPost(mdx: string, slug: string): PublishedPost {
  const lines = mdx.replace(/\r\n/g, "\n").split("\n");
  if (lines[0] !== "---") {
    throw new Error("Post frontmatter is missing.");
  }

  const end = lines.indexOf("---", 1);
  if (end < 0) {
    throw new Error("Post frontmatter is not closed.");
  }

  const values: Record<string, unknown> = {};
  for (const line of lines.slice(1, end)) {
    const separator = line.indexOf(": ");
    if (separator < 0) continue;

    const key = line.slice(0, separator);
    try {
      values[key] = JSON.parse(line.slice(separator + 2));
    } catch {
      throw new Error(`Post frontmatter field "${key}" is invalid.`);
    }
  }

  const bodyLines = lines.slice(end + 1);
  if (bodyLines[0] === "") bodyLines.shift();
  if (bodyLines.at(-1) === "") bodyLines.pop();

  const postSlug = values.slug;
  const title = values.title;
  const description = values.description;
  const pubDate = values.pubDate;
  const tags = values.tags;
  const draft = values.draft;
  const updatedDate = values.updatedDate;
  const canonicalUrl = values.canonicalUrl;
  const heroAlt = values.heroAlt;
  const readingTimeMinutes = values.readingTimeMinutes;

  if (
    (postSlug !== undefined && postSlug !== slug) ||
    typeof title !== "string" ||
    typeof description !== "string" ||
    typeof pubDate !== "string" ||
    !Array.isArray(tags) ||
    !tags.every((tag) => typeof tag === "string") ||
    typeof draft !== "boolean" ||
    (updatedDate !== undefined && typeof updatedDate !== "string") ||
    (canonicalUrl !== undefined && typeof canonicalUrl !== "string") ||
    (heroAlt !== undefined && typeof heroAlt !== "string") ||
    (readingTimeMinutes !== undefined &&
      (typeof readingTimeMinutes !== "number" ||
        !Number.isSafeInteger(readingTimeMinutes) ||
        readingTimeMinutes < 1))
  ) {
    throw new Error("Post frontmatter is missing required fields.");
  }

  return {
    slug,
    title,
    description,
    pubDate,
    ...(updatedDate === undefined ? {} : { updatedDate }),
    tags,
    draft,
    ...(canonicalUrl === undefined ? {} : { canonicalUrl }),
    ...(heroAlt === undefined ? {} : { heroAlt }),
    ...(readingTimeMinutes === undefined ? {} : { readingTimeMinutes }),
    body: bodyLines.join("\n"),
  };
}
