import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isPublishedPostSlug,
  parsePublishedPost,
  serializePublishedPost,
  type PublishedPost,
} from "../src/lib/published-post.ts";
import {
  estimateReadingTimeMinutes,
  readingTimeFor,
} from "../src/lib/reading-time.ts";

test("published post metadata and MDX survive a storage round trip", () => {
  const post: PublishedPost = {
    slug: "2026-12-07-editable-post",
    title: 'A "quoted" title',
    description: "Description with a colon: and punctuation.",
    pubDate: "2026-12-07",
    updatedDate: "2026-12-08",
    tags: ["Applied AI", "Custom topic"],
    draft: false,
    canonicalUrl: "https://example.com/original",
    heroAlt: "A diagram of the system",
    readingTimeMinutes: 7,
    body: "## Content\n\nKeep this horizontal rule:\n\n---\n\nAnd this code:\n\n```md\n---\n```",
  };

  assert.deepEqual(
    parsePublishedPost(serializePublishedPost(post), post.slug),
    post
  );
});

test("legacy posts without saved reading time remain readable", () => {
  const mdx = [
    "---",
    'slug: "2026-12-07-legacy-post"',
    'title: "Legacy post"',
    'description: "Old post"',
    'pubDate: "2026-12-07"',
    'tags: ["Backend & Systems"]',
    "draft: false",
    "---",
    "",
    "Short body.",
    "",
  ].join("\n");

  assert.equal(
    parsePublishedPost(mdx, "2026-12-07-legacy-post").readingTimeMinutes,
    undefined
  );
  assert.equal(estimateReadingTimeMinutes(""), 1);
  assert.equal(readingTimeFor("short body", 5), "5 min read");
  assert.equal(
    estimateReadingTimeMinutes(Array.from({ length: 440 }, () => "word").join(" ")),
    2
  );
});

test("post slugs are constrained to the published route format", () => {
  assert.equal(isPublishedPostSlug("2026-12-07-a-post"), true);
  assert.equal(isPublishedPostSlug("../private-post"), false);
});

test("post parser rejects content whose stored slug does not match its path", () => {
  const mdx = serializePublishedPost({
    slug: "2026-12-07-first-post",
    title: "First post",
    description: "Post description",
    pubDate: "2026-12-07",
    tags: ["Applied AI"],
    draft: false,
    readingTimeMinutes: 1,
    body: "Content",
  });

  assert.throws(() => parsePublishedPost(mdx, "2026-12-07-other-post"));
});
