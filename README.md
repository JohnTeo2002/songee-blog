# songee.dev

Teo So Ngee's personal engineering blog — Astro + TypeScript + Tailwind CSS + MDX.

## Stack

- **Astro 5** (static pages) + Vercel serverless publisher API, strict TypeScript
- **Tailwind CSS v4** + `@tailwindcss/typography` for the reading column
- **MDX** for posts, with `astro-expressive-code` (dual light/dark themes, copy buttons, filenames) for code blocks
- **remark-math** + **rehype-katex** for LaTeX
- **Mermaid** (client-side, loaded only on posts that actually contain a ```mermaid block) for diagrams, re-rendered on theme toggle
- `@astrojs/rss` and `@astrojs/sitemap`

## Getting started

```bash
npm install
npm run dev       # http://localhost:4321
npm run build     # type-checks (astro check) then builds to dist/
npm run preview   # preview the built static site locally
```

## Editing your identity and socials

Everything author/site-identifying lives in **`src/consts.ts`** — name, site title, tagline, domain, and social links (LinkedIn, email, GitHub). Edit that one file to re-point the whole site.

## Writing a new post

### From the website

Open `/admin`, sign in with the site owner password, fill in the post details
and MDX body, then click **Publish post**. The editor stores the post in private
Vercel Blob and asks Vercel to rebuild the site. The post appears after the
deployment finishes and is assigned to the production domain. The dashboard
lists posts created through this publisher so you can edit their content and
metadata, including reading time, or delete them. Edits keep the existing post
URL. A save uses the latest stored version even if the editor was opened
earlier; avoid editing the same post in multiple tabs. Repository-authored MDX
posts remain source-managed. The admin session expires after seven days.

The publisher does not call GitHub or use GitHub credentials. Vercel still
needs the project’s connected source repository to rebuild the static site.
The publisher fails closed until you finish the Vercel setup below. Deleting a
post removes its Blob copy; keep your own backup if you need recovery.

### From the command line

```bash
npm run new-post -- "My Post Title" --tags "Applied AI,Algorithms"
```

This creates a timestamped `.mdx` file in `src/content/blog/` with valid frontmatter (`title`, `description`, `pubDate`, `tags`, `draft: true`). Flip `draft` to `false` when it's ready to publish — draft posts are excluded from the blog archive, home page, and RSS feed, but you can still preview a draft locally via its direct `/blog/<slug>` URL.

Frontmatter fields:

| Field | Required | Notes |
|---|---|---|
| `title` | yes | |
| `description` | yes | Used for the post summary and meta description |
| `pubDate` | yes | `YYYY-MM-DD` |
| `updatedDate` | no | Shown next to the publish date if present |
| `tags` | yes | Use 1 to 8 tags. Each tag must be 40 characters or fewer. |
| `readingTimeMinutes` | no | Overrides the estimated reading time shown on cards and article pages. |
| `draft` | no (default `false`) | |
| `canonicalUrl` | no | Set this if the post is also syndicated to Dev.to / Hashnode, so search engines credit the canonical source |
| `heroAlt` | no | Alternative text for the post's hero image |

## Diagrams and math

- Fenced ` ```mermaid ` code blocks are detected automatically and rendered client-side as responsive SVG, in both flowchart and state-diagram form. No special component import needed — just write the fence.
- Inline math: `$O(N^3)$`. Display math: a `$$...$$` block.

## Deployment

Public pages are prerendered. The web publisher uses serverless functions in
`api/` and is available on Vercel. Local Astro preview only serves static
pages.

**Vercel**
- Framework preset: Astro (auto-detected)
- Build command: `npm run build`
- Output directory: `dist`
- Connect the Vercel project to this GitHub repository and deploy from `main`.
  Vercel deploys the `api/` functions alongside the static site.
- The build downloads published MDX files from private Vercel Blob before Astro
  generates the static pages.
- Publishing calls a Vercel Deploy Hook for `main`. The hook requires the
  project to stay connected to its source repository, but the publisher does
  not use GitHub OAuth, a GitHub token, or the GitHub API.

#### Configure the web publisher

1. Create a private Blob store from the Vercel project’s **Storage** tab.
   Connect it to the **Production** and **Preview** environments.
   Select **Add a read-write token env var to this connection** so Vercel
   provides `BLOB_READ_WRITE_TOKEN`.
2. Create a Vercel Deploy Hook for the `main` branch.
   Add its URL as `VERCEL_DEPLOY_HOOK_URL`.
3. Open **Settings** → **Environments** → **Production** → **Branch Tracking**.
   Enable **Auto-assign Custom Production Domains** so hook builds update the
   production domains. If you leave it disabled, Vercel stages each build
   without assigning domains. Promote staged builds from **Deployments** by
   selecting **Promote to Production** from the deployment menu.
4. Add these environment variables to the Vercel project:

| Variable | Value | Environment |
|---|---|---|
| `ADMIN_PASSWORD` | Random password of at least 32 characters | Production |
| `ADMIN_SESSION_SECRET` | Random secret of at least 32 characters | Production |
| `VERCEL_DEPLOY_HOOK_URL` | Deploy Hook URL for the `main` branch | Production |
| `BLOB_READ_WRITE_TOKEN` | Added by the private Blob connection | Production and Preview |

Keep the password, session secret, and Deploy Hook URL in Vercel’s environment
settings. Do not put them in browser code or commit them. Vercel provides the
Blob token through the project connection. Add the owner password, session
secret, and Deploy Hook only to Production so preview deployments cannot
publish posts.
Generate separate values for the password and session secret with
`openssl rand -base64 32`.
Redeploy after changing environment variables. Then open
`https://songee.dev/admin` to write and publish.

Before deploying, update `SITE_URL` in `src/consts.ts` to your real domain — it feeds the sitemap, RSS feed, canonical URLs, and OpenGraph tags.
