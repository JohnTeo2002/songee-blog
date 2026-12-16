#!/usr/bin/env node
import { get, list } from "@vercel/blob";
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BLOG_DIR = path.join(ROOT, "src", "content", "blog");
const PUBLISHED_DIR = path.join(BLOG_DIR, "remote-posts");
const POST_PREFIX = "blog-posts/";

function hasBlobCredentials() {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN);
}

async function listPublishedPosts() {
  const blobs = [];
  let cursor;
  let hasMore = true;

  while (hasMore) {
    const page = await list({
      prefix: POST_PREFIX,
      limit: 1000,
      cursor,
    });
    blobs.push(...page.blobs);
    hasMore = page.hasMore;
    if (hasMore && !page.cursor) {
      throw new Error("Blob pagination returned no cursor.");
    }
    cursor = page.cursor;
  }

  return blobs.sort((a, b) => a.pathname.localeCompare(b.pathname));
}

async function collectMdxFiles(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectMdxFiles(entryPath)));
    } else if (entry.isFile() && entry.name.endsWith(".mdx")) {
      files.push(entryPath);
    }
  }
  return files;
}

async function main() {
  if (!hasBlobCredentials()) {
    if (process.env.VERCEL) {
      throw new Error("Connect a Vercel Blob store before building the site.");
    }
    await rm(PUBLISHED_DIR, { recursive: true, force: true });
    console.log("Skipping Blob post sync. No Blob credentials are configured.");
    return;
  }

  const blobs = await listPublishedPosts();
  await mkdir(BLOG_DIR, { recursive: true });
  const localSlugs = new Set(
    (await collectMdxFiles(BLOG_DIR))
      .filter((file) => !file.startsWith(`${PUBLISHED_DIR}${path.sep}`))
      .map((file) => path.basename(file, ".mdx"))
  );
  const published = blobs.map((blob) => {
    if (!blob.pathname.startsWith(POST_PREFIX)) {
      throw new Error(`Unexpected Blob path: ${blob.pathname}`);
    }
    const filename = path.basename(blob.pathname);
    if (!/^\d{4}-\d{2}-\d{2}-[a-z0-9-]+\.mdx$/.test(filename)) {
      throw new Error(`Invalid published post path: ${blob.pathname}`);
    }
    const slug = path.basename(filename, ".mdx");
    if (localSlugs.has(slug)) {
      throw new Error(`Published post slug "${slug}" already exists locally.`);
    }
    return { blob, filename };
  });

  await rm(PUBLISHED_DIR, { recursive: true, force: true });
  await mkdir(PUBLISHED_DIR, { recursive: true });

  for (const { blob, filename } of published) {
    const result = await get(blob.pathname, { access: "private" });
    if (!result || result.statusCode !== 200) {
      throw new Error(`Could not read published post: ${blob.pathname}`);
    }
    const mdx = await new Response(result.stream).text();
    await writeFile(path.join(PUBLISHED_DIR, filename), mdx, "utf8");
  }

  console.log(`Synced ${published.length} published post(s) from Vercel Blob.`);
}

main().catch((error) => {
  console.error("Could not sync published posts from Vercel Blob.", error);
  process.exitCode = 1;
});
