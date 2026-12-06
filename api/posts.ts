import { get, list, put } from "@vercel/blob";
import {
  ADMIN_SESSION_COOKIE,
  isPublishingConfigured,
  isValidAdminSession,
  readCookie,
  sameOrigin,
} from "../src/lib/admin-auth.js";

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

async function readStoredPost(pathname: string): Promise<string | undefined> {
  let cursor: string | undefined;
  do {
    const page = await list({
      prefix: pathname,
      limit: 1000,
      cursor,
    });
    if (page.blobs.some((blob) => blob.pathname === pathname)) {
      const blob = await get(pathname, { access: "private" });
      if (!blob || blob.statusCode !== 200) {
        throw new Error("The stored post could not be read.");
      }
      return await new Response(blob.stream).text();
    }
    if (page.hasMore && !page.cursor) {
      throw new Error("Blob pagination returned no cursor.");
    }
    cursor = page.cursor;
  } while (cursor);
  return undefined;
}

async function savePost(
  pathname: string,
  mdx: string
): Promise<"saved" | "conflict"> {
  const existing = await readStoredPost(pathname);
  if (existing !== undefined) {
    return existing === mdx ? "saved" : "conflict";
  }

  try {
    await put(pathname, mdx, {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: false,
      contentType: "text/markdown",
    });
    return "saved";
  } catch (error) {
    const afterRace = await readStoredPost(pathname);
    if (afterRace === mdx) return "saved";
    if (afterRace !== undefined) return "conflict";
    throw error;
  }
}

export async function POST(request: Request): Promise<Response> {
  if (
    !(await isValidAdminSession(readCookie(request, ADMIN_SESSION_COOKIE)))
  ) {
    return json({ error: "Sign in as the site owner first." }, 401);
  }
  if (!sameOrigin(request)) {
    return json({ error: "Invalid request origin." }, 403);
  }
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return json({ error: "Expected a JSON request." }, 415);
  }

  let input: unknown;
  try {
    const body = await request.text();
    if (Buffer.byteLength(body, "utf8") > 1_000_000) {
      return json({ error: "Post content is too large." }, 413);
    }
    input = JSON.parse(body);
  } catch {
    return json({ error: "Request body must be valid JSON." }, 400);
  }
  if (!isRecord(input)) {
    return json({ error: "Post details are required." }, 400);
  }

  const title = typeof input.title === "string" ? input.title.trim() : "";
  const description =
    typeof input.description === "string" ? input.description.trim() : "";
  const body = typeof input.body === "string" ? input.body.trim() : "";
  const pubDate = input.pubDate;
  const tags = input.tags;

  if (!title || title.length > 160) {
    return json(
      { error: "Title is required and must be 160 characters or fewer." },
      400
    );
  }
  if (!description || description.length > 320) {
    return json(
      { error: "Description is required and must be 320 characters or fewer." },
      400
    );
  }
  if (!body || body.length > 800_000) {
    return json(
      { error: "Post body is required and must be 800,000 characters or fewer." },
      400
    );
  }
  if (!validDate(pubDate)) {
    return json({ error: "Publish date must be a valid YYYY-MM-DD date." }, 400);
  }
  if (!isValidTags(tags)) {
    return json(
      { error: "Choose 1 to 8 unique tags, each 40 characters or fewer." },
      400
    );
  }

  const titleSlug = slugFromTitle(title);
  if (!titleSlug) {
    return json(
      { error: "Title needs at least one English letter or number." },
      400
    );
  }
  const slug = `${pubDate}-${titleSlug}`;
  const deployHook = process.env.VERCEL_DEPLOY_HOOK_URL;
  if (!isPublishingConfigured() || !deployHook) {
    return json({ error: "Publishing is not configured on the server." }, 503);
  }

  const mdx = [
    "---",
    `slug: ${JSON.stringify(slug)}`,
    `title: ${JSON.stringify(title)}`,
    `description: ${JSON.stringify(description)}`,
    `pubDate: ${JSON.stringify(pubDate)}`,
    `tags: ${JSON.stringify(tags)}`,
    "draft: false",
    "---",
    "",
    body,
    "",
  ].join("\n");
  if (Buffer.byteLength(mdx, "utf8") > 900_000) {
    return json({ error: "Post content is too large to publish." }, 413);
  }

  const pathname = `blog-posts/${slug}.mdx`;
  let saveResult: "saved" | "conflict";
  try {
    saveResult = await savePost(pathname, mdx);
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

  if (saveResult === "conflict") {
    return json(
      {
        error: `A post with slug "${slug}" already exists. Change its title or date.`,
      },
      409
    );
  }

  let deployResponse: Response;
  try {
    deployResponse = await fetch(deployHook, {
      method: "POST",
    });
  } catch (error) {
    console.error("Could not trigger the Vercel deployment.", error);
    return json(
      {
        slug,
        saved: true,
        error:
          "The post was saved, but Vercel could not start a build. Submit the same post again to retry.",
      },
      502
    );
  }

  if (!deployResponse.ok) {
    console.error(
      `The Vercel deploy hook returned HTTP ${deployResponse.status}.`
    );
    return json(
      {
        slug,
        saved: true,
        error:
          "The post was saved, but Vercel could not start a build. Submit the same post again to retry.",
      },
      502
    );
  }

  return json({ slug, path: `/blog/${slug}` }, 201);
}
