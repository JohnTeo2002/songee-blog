import { defineCollection, z } from "astro:content";
import { glob } from "astro/loaders";

const blog = defineCollection({
  loader: glob({ pattern: "**/*.mdx", base: "./src/content/blog" }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    pubDate: z.coerce.date(),
    updatedDate: z.coerce.date().optional(),
    tags: z.array(z.string().trim().min(1).max(40)).min(1).max(8),
    readingTimeMinutes: z.number().int().positive().optional(),
    draft: z.boolean().default(false),
    /** Set this when an article is also syndicated to Dev.to / Hashnode. */
    canonicalUrl: z.string().url().optional(),
    heroAlt: z.string().optional(),
  }),
});

export const collections = { blog };
