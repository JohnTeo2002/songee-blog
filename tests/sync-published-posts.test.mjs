import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("sync creates a missing blog content directory before scanning", async (t) => {
  const project = await mkdtemp(path.join(tmpdir(), "published-post-sync-"));
  t.after(() => rm(project, { recursive: true, force: true }));

  const scriptDir = path.join(project, "scripts");
  const blobModuleDir = path.join(project, "node_modules", "@vercel", "blob");
  await Promise.all([
    mkdir(scriptDir, { recursive: true }),
    mkdir(blobModuleDir, { recursive: true }),
  ]);
  await Promise.all([
    writeFile(path.join(project, "package.json"), '{"type":"module"}'),
    writeFile(
      path.join(blobModuleDir, "package.json"),
      '{"name":"@vercel/blob","type":"module","exports":"./index.js"}'
    ),
    writeFile(
      path.join(blobModuleDir, "index.js"),
      'export async function list() { return { blobs: [], hasMore: false }; }\nexport async function get() { throw new Error("unexpected blob read"); }\n'
    ),
    writeFile(
      path.join(scriptDir, "sync-published-posts.mjs"),
      await readFile(path.join(ROOT, "scripts", "sync-published-posts.mjs"))
    ),
  ]);

  const blogDir = path.join(project, "src", "content", "blog");
  await assert.rejects(access(blogDir), { code: "ENOENT" });

  const result = spawnSync(
    process.execPath,
    [path.join(scriptDir, "sync-published-posts.mjs")],
    {
      cwd: project,
      encoding: "utf8",
      env: { PATH: process.env.PATH ?? "", BLOB_READ_WRITE_TOKEN: "test-token" },
    }
  );

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Synced 0 published post\(s\) from Vercel Blob\./);
  assert.equal((await stat(blogDir)).isDirectory(), true);
});
