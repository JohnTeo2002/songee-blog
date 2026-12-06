import {
  BlobNotFoundError,
  BlobPreconditionFailedError,
  del,
  get,
  list,
  put,
} from "@vercel/blob";
import {
  ADMIN_SESSION_COOKIE,
  isAdminAuthConfigured,
  isPublishingConfigured,
  isValidAdminSession,
  readCookie,
  sameOrigin,
} from "../src/lib/admin-auth.js";
import {
  isPublishedPostSlug,
  parsePublishedPost,
  serializePublishedPost,
  type PublishedPost,
  type PublishedPostFields,
} from "../src/lib/published-post.js";
import { estimateReadingTimeMinutes } from "../src/lib/reading-time.js";

const POST_PREFIX = "blog-posts/";
const MAX_REQUEST_BYTES = 1_000_000;

const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

function isValidTags(value: unknown): value is string[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 8) {
    return false;
  }

  const seen = new Set<string>();
  for (const tag of value) {
    if (
      typeof tag !== "string" ||
      tag !== tag.trim() ||
      tag.length === 0 ||
      tag.length > 40 ||
      tag.includes(",") ||
      /[\u0000-\u001f\u007f]/.test(tag)
    ) {
      return false;
    }
    const normalized = tag.toLowerCase();
    if (seen.has(normalized)) return false;
    seen.add(normalized);
  }
  return true;
}

function slugFromTitle(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
}

function validatePostFields(
  input: Record<string, unknown>
): { fields: PublishedPostFields } | { error: string } {
  const title = typeof input.title === "string" ? input.title.trim() : "";
  const description =
    typeof input.description === "string" ? input.description.trim() : "";
  const body = typeof input.body === "string" ? input.body.trim() : "";
  const pubDate = input.pubDate;
  const updatedDate = input.updatedDate;
  const tags = input.tags;
  const readingTimeMinutes = input.readingTimeMinutes;
  const draft = input.draft === undefined ? false : input.draft;
  const canonicalUrl =
    typeof input.canonicalUrl === "string" ? input.canonicalUrl.trim() : "";
  const heroAlt = typeof input.heroAlt === "string" ? input.heroAlt.trim() : "";

  if (!title || title.length > 160) {
    return { error: "Title is required and must be 160 characters or fewer." };
  }
  if (!description || description.length > 320) {
    return {
      error: "Description is required and must be 320 characters or fewer.",
    };
  }
  if (!body || body.length > 800_000) {
    return {
      error: "Post body is required and must be 800,000 characters or fewer.",
    };
  }
  if (!validDate(pubDate)) {
    return { error: "Publish date must be a valid YYYY-MM-DD date." };
  }
  if (updatedDate !== undefined && updatedDate !== "" && !validDate(updatedDate)) {
    return { error: "Updated date must be a valid YYYY-MM-DD date." };
  }
  if (!isValidTags(tags)) {
    return {
      error: "Choose 1 to 8 unique tags, each 40 characters or fewer.",
    };
  }
  if (
    typeof readingTimeMinutes !== "number" ||
    !Number.isSafeInteger(readingTimeMinutes) ||
    readingTimeMinutes < 1
  ) {
    return { error: "Reading time must be a whole number of at least 1 minute." };
  }
  if (typeof draft !== "boolean") {
    return { error: "Draft status must be a boolean." };
  }
  if (
    input.canonicalUrl !== undefined &&
    typeof input.canonicalUrl !== "string"
  ) {
    return { error: "Canonical URL must be text." };
  }
  if (canonicalUrl.length > 2048) {
    return { error: "Canonical URL must be 2,048 characters or fewer." };
  }
  if (canonicalUrl) {
    try {
      const url = new URL(canonicalUrl);
      if (url.protocol !== "http:" && url.protocol !== "https:") {
        return { error: "Canonical URL must use HTTP or HTTPS." };
      }
    } catch {
      return { error: "Canonical URL must be a valid URL." };
    }
  }
  if (typeof input.heroAlt !== "undefined" && typeof input.heroAlt !== "string") {
    return { error: "Hero image description must be text." };
  }
  if (heroAlt.length > 320) {
    return {
      error: "Hero image description must be 320 characters or fewer.",
    };
  }

  return {
    fields: {
      title,
      description,
      body,
      pubDate,
      ...(updatedDate ? { updatedDate } : {}),
      tags,
      readingTimeMinutes,
      draft,
      ...(canonicalUrl ? { canonicalUrl } : {}),
      ...(heroAlt ? { heroAlt } : {}),
    },
  };
}

async function authorize(
  request: Request,
  write = false
): Promise<Response | undefined> {
  if (!isAdminAuthConfigured() || !isPublishingConfigured()) {
    return json({ error: "Post management is not configured on the server." }, 503);
  }
  if (
    !(await isValidAdminSession(readCookie(request, ADMIN_SESSION_COOKIE)))
  ) {
    return json({ error: "Sign in as the site owner first." }, 401);
  }
  if (write && !sameOrigin(request)) {
    return json({ error: "Invalid request origin." }, 403);
  }
}

async function readJson(
  request: Request
): Promise<{ value: unknown } | { response: Response }> {
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return { response: json({ error: "Expected a JSON request." }, 415) };
  }

  let body: string;
  try {
    body = await request.text();
  } catch {
    return { response: json({ error: "Could not read the request body." }, 400) };
  }
  if (Buffer.byteLength(body, "utf8") > MAX_REQUEST_BYTES) {
    return { response: json({ error: "Post content is too large." }, 413) };
  }

  try {
    return { value: JSON.parse(body) as unknown };
  } catch {
    return { response: json({ error: "Request body must be valid JSON." }, 400) };
  }
}

async function readStoredPost(
  pathname: string
): Promise<{ mdx: string; etag: string } | undefined> {
  const blob = await get(pathname, { access: "private", useCache: false });
  if (!blob) return undefined;
  if (blob.statusCode !== 200) {
    throw new Error("The stored post could not be read.");
  }
  return {
    mdx: await new Response(blob.stream).text(),
    etag: blob.blob.etag,
  };
}

async function listStoredPosts(): Promise<
  { slug: string; uploadedAt: string; etag: string }[]
> {
  const posts: { slug: string; uploadedAt: string; etag: string }[] = [];
  let cursor: string | undefined;
  let hasMore = true;

  while (hasMore) {
    const page = await list({ prefix: POST_PREFIX, limit: 1000, cursor });
    for (const blob of page.blobs) {
      const filename = blob.pathname.slice(POST_PREFIX.length);
      if (!filename.endsWith(".mdx")) {
        throw new Error(`Invalid published post path: ${blob.pathname}`);
      }
      const slug = filename.slice(0, -4);
      if (!isPublishedPostSlug(slug)) {
        throw new Error(`Invalid published post path: ${blob.pathname}`);
      }
      posts.push({
        slug,
        uploadedAt: blob.uploadedAt.toISOString(),
        etag: blob.etag,
      });
    }
    if (page.hasMore && !page.cursor) {
      throw new Error("Blob pagination returned no cursor.");
    }
    hasMore = page.hasMore;
    cursor = page.cursor;
  }

  return posts.sort((a, b) => b.slug.localeCompare(a.slug));
}

async function saveNewPost(
  pathname: string,
  mdx: string
): Promise<{ result: "saved" | "conflict"; etag?: string }> {
  const existing = await readStoredPost(pathname);
  if (existing) {
    return existing.mdx === mdx
      ? { result: "saved", etag: existing.etag }
      : { result: "conflict" };
  }

  try {
    const uploaded = await put(pathname, mdx, {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: false,
      contentType: "text/markdown",
    });
    return { result: "saved", etag: uploaded.etag };
  } catch (error) {
    const afterRace = await readStoredPost(pathname);
    if (afterRace?.mdx === mdx) {
      return { result: "saved", etag: afterRace.etag };
    }
    if (afterRace) return { result: "conflict" };
    throw error;
  }
}

async function triggerDeployment(): Promise<string | undefined> {
  const deployHook = process.env.VERCEL_DEPLOY_HOOK_URL;
  if (!deployHook) {
    return "Post changes were saved, but the deploy hook is not configured.";
  }

  try {
    const response = await fetch(deployHook, { method: "POST" });
    if (!response.ok) {
      console.error(
        `The Vercel deploy hook returned HTTP ${response.status}.`
      );
      return "Post changes were saved, but Vercel could not start a build.";
    }
  } catch (error) {
    console.error("Could not trigger the Vercel deployment.", error);
    return "Post changes were saved, but Vercel could not start a build.";
  }
}

export async function GET(request: Request): Promise<Response> {
  const authorizationError = await authorize(request);
  if (authorizationError) return authorizationError;

  const slug = new URL(request.url).searchParams.get("slug");
  if (slug === null) {
    try {
      return json({ posts: await listStoredPosts() });
    } catch (error) {
      console.error("Could not list posts from Vercel Blob.", error);
      return json({ error: "Could not load posts from storage." }, 502);
    }
  }
  if (!isPublishedPostSlug(slug)) {
    return json({ error: "Post slug is invalid." }, 400);
  }

  try {
    const stored = await readStoredPost(`${POST_PREFIX}${slug}.mdx`);
    if (!stored) return json({ error: "Post was not found." }, 404);
    const post = parsePublishedPost(stored.mdx, slug);
    post.readingTimeMinutes ??= estimateReadingTimeMinutes(post.body);
    return json({ post, etag: stored.etag });
  } catch (error) {
    console.error(`Could not read post "${slug}" from Vercel Blob.`, error);
    return json({ error: "Could not load this post from storage." }, 502);
  }
}

export async function POST(request: Request): Promise<Response> {
  const authorizationError = await authorize(request, true);
  if (authorizationError) return authorizationError;

  const body = await readJson(request);
  if ("response" in body) return body.response;
  if (!isRecord(body.value)) {
    return json({ error: "Post details are required." }, 400);
  }

  const validation = validatePostFields(body.value);
  if ("error" in validation) {
    return json({ error: validation.error }, 400);
  }

  const titleSlug = slugFromTitle(validation.fields.title);
  if (!titleSlug) {
    return json(
      { error: "Title needs at least one English letter or number." },
      400
    );
  }
  const slug = `${validation.fields.pubDate}-${titleSlug}`;
  const post: PublishedPost = { ...validation.fields, slug };
  const mdx = serializePublishedPost(post);
  if (Buffer.byteLength(mdx, "utf8") > 900_000) {
    return json({ error: "Post content is too large to publish." }, 413);
  }

  const pathname = `${POST_PREFIX}${slug}.mdx`;
  let saveResult: Awaited<ReturnType<typeof saveNewPost>>;
  try {
    saveResult = await saveNewPost(pathname, mdx);
  } catch (error) {
    console.error("Could not confirm the post in Vercel Blob.", error);
    return json(
      {
        error:
          "Could not confirm the post in storage. Retry with the same details to continue safely.",
      },
      502
    );
  }
  if (saveResult.result === "conflict") {
    return json(
      {
        error: `A post with slug "${slug}" already exists. Change its title or date.`,
      },
      409
    );
  }

  const deployError = await triggerDeployment();
  if (deployError) {
    return json(
      {
        slug,
        path: `/blog/${slug}`,
        saved: true,
        etag: saveResult.etag,
        error: deployError,
      },
      502
    );
  }
  return json({ slug, path: `/blog/${slug}`, etag: saveResult.etag }, 201);
}

export async function PUT(request: Request): Promise<Response> {
  const authorizationError = await authorize(request, true);
  if (authorizationError) return authorizationError;

  const body = await readJson(request);
  if ("response" in body) return body.response;
  if (!isRecord(body.value)) {
    return json({ error: "Post details are required." }, 400);
  }

  const slug = body.value.slug;
  const expectedEtag = body.value.etag;
  if (typeof slug !== "string" || !isPublishedPostSlug(slug)) {
    return json({ error: "Post slug is invalid." }, 400);
  }
  if (typeof expectedEtag !== "string" || !expectedEtag) {
    return json({ error: "Post version is required to save changes." }, 400);
  }

  const validation = validatePostFields(body.value);
  if ("error" in validation) {
    return json({ error: validation.error }, 400);
  }
  const post: PublishedPost = { ...validation.fields, slug };
  const mdx = serializePublishedPost(post);
  if (Buffer.byteLength(mdx, "utf8") > 900_000) {
    return json({ error: "Post content is too large to save." }, 413);
  }

  const pathname = `${POST_PREFIX}${slug}.mdx`;
  let updatedEtag: string;
  try {
    const existing = await readStoredPost(pathname);
    if (!existing) return json({ error: "Post was not found." }, 404);

    if (existing.mdx === mdx) {
      updatedEtag = existing.etag;
    } else {
      if (existing.etag !== expectedEtag) {
        return json(
          { error: "This post changed elsewhere. Reload it before saving." },
          409
        );
      }
      const updated = await put(pathname, mdx, {
        access: "private",
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType: "text/markdown",
        ifMatch: expectedEtag,
      });
      updatedEtag = updated.etag;
    }
  } catch (error) {
    if (error instanceof BlobPreconditionFailedError) {
      return json(
        { error: "This post changed elsewhere. Reload it before saving." },
        409
      );
    }
    console.error(`Could not update post "${slug}" in Vercel Blob.`, error);
    return json({ error: "Could not save this post to storage." }, 502);
  }

  const deployError = await triggerDeployment();
  if (deployError) {
    return json(
      { slug, updated: true, etag: updatedEtag, error: deployError },
      502
    );
  }
  return json({ slug, updated: true, etag: updatedEtag });
}

export async function DELETE(request: Request): Promise<Response> {
  const authorizationError = await authorize(request, true);
  if (authorizationError) return authorizationError;

  const body = await readJson(request);
  if ("response" in body) return body.response;
  if (!isRecord(body.value)) {
    return json({ error: "Post details are required." }, 400);
  }

  const slug = body.value.slug;
  const expectedEtag = body.value.etag;
  if (typeof slug !== "string" || !isPublishedPostSlug(slug)) {
    return json({ error: "Post slug is invalid." }, 400);
  }
  if (expectedEtag !== undefined && typeof expectedEtag !== "string") {
    return json({ error: "Post version is invalid." }, 400);
  }

  try {
    const pathname = `${POST_PREFIX}${slug}.mdx`;
    const existing = await readStoredPost(pathname);
    if (existing) {
      if (!expectedEtag) {
        return json({ error: "Post version is required to delete this post." }, 400);
      }
      if (existing.etag !== expectedEtag) {
        return json(
          { error: "This post changed elsewhere. Reload it before deleting." },
          409
        );
      }
      await del(pathname, { ifMatch: expectedEtag });
    }
  } catch (error) {
    if (
      !(error instanceof BlobNotFoundError) &&
      !(error instanceof BlobPreconditionFailedError)
    ) {
      console.error(`Could not delete post "${slug}" from Vercel Blob.`, error);
      return json({ error: "Could not delete this post from storage." }, 502);
    }
    if (error instanceof BlobPreconditionFailedError) {
      return json(
        { error: "This post changed elsewhere. Reload it before deleting." },
        409
      );
    }
  }

  const deployError = await triggerDeployment();
  if (deployError) {
    return json({ slug, deleted: true, error: deployError }, 502);
  }
  return json({ slug, deleted: true });
}
