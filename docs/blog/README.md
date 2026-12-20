# Blog

The storefront lists blog posts at `/{channel}/blogs` (for example `/in/blogs`) and
shows each post at `/{channel}/blogs/{slug}`. A bare `/blogs` or `/blogs/{slug}`
redirects to the default channel (`NEXT_PUBLIC_DEFAULT_CHANNEL`). The footer's
bottom bar links to the blog.

## How a page becomes a blog post

A blog post is a published Saleor page (Dashboard: **Content → Models**) that either:

1. **Uses the "Blog" model type** (recommended), or
2. has the **public** metadata entry `blog` = `true`, on a page of any other type.
   This flag follows the same convention as `contact_form=true` on the contact page,
   and lets an existing page become a post without recreating it. A page's type
   cannot be changed after it is created.

### Writing a post with the Blog model type

1. **Content → Models → Create model**, and pick **Blog** as the model type.
2. Set the title, slug and content.
3. Optional attributes:
   - **Cover image**: upload an image. It is used on the card, at the top of the
     post, and as the social share image.
   - **Author**: shown on the card, on the post and in the structured data.
4. Optional: fill **SEO description**. When it is set, it is used as the excerpt on
   the listing and as the meta description. Otherwise the opening paragraphs are used.
5. Set it to **Published**. The publication date becomes the post date, and the
   listing shows the newest posts first.

Unpublished pages never appear. The anonymous storefront token cannot see them.

### Setting up the Blog model type in an environment

The model type and its two attributes are created by an idempotent script. Run it
once per environment (local, staging, prod). Re-running it changes nothing.

```bash
export SALEOR_BLOG_API=http://localhost:8000/graphql/
export SALEOR_BLOG_TOKEN=...   # staff/app token with MANAGE_PAGE_TYPES_AND_ATTRIBUTES
./docs/blog/setup-blog-model-type.sh
```

It creates (or reuses):

| What       | Slug               | Kind                                        |
| ---------- | ------------------ | ------------------------------------------- |
| Model type | `blog`             | Page type "Blog"                            |
| Attribute  | `blog-cover-image` | File, optional, visible in storefront       |
| Attribute  | `blog-author`      | Plain text, optional, visible in storefront |

The storefront looks these up by slug, so ids can differ between environments. If
the Blog type does not exist, the listing falls back to the metadata flag only.

### Metadata alternative

For a page of another type, add `blog` = `true` under **Metadata** (public, not
private). The value must be exactly `true`, because Saleor's metadata filter is
an exact match. Optional keys:

| Key                | Purpose                                                      |
| ------------------ | ------------------------------------------------------------ |
| `blog_cover_image` | Absolute `http(s)` URL of the cover image                    |
| `blog_cover_alt`   | Alt text for the cover image (also used for uploaded covers) |
| `blog_author`      | Author name                                                  |

Attribute values win over metadata when both are set. Invalid cover URLs are
ignored, so a typo does not break the page.

### Copying a post from local to prod

Write and review a post on the local stack, then copy it with
`docs/blog/copy-blog-post.sh`. It copies the title, content, SEO fields, publish
state and date, public metadata, author and cover. The cover is downloaded and
re-uploaded, because local file URLs do not exist on prod. It creates the page,
or updates it when the slug already exists. Without `--apply` it only prints what
it would write.

Keep the prod API and token in `.env.prod` (gitignored):

```
TARGET_API=https://api.rijuvenation.store/graphql/
TARGET_TOKEN=...   # app token with MANAGE_PAGES
```

Then, from the repo root:

```bash
( set -a; . ./.env.prod; set +a
  export SOURCE_API=http://localhost:8000/graphql/
  export SOURCE_TOKEN="$(grep '^SALEOR_APP_TOKEN=' .env | cut -d= -f2)"
  ./docs/blog/copy-blog-post.sh <slug>            # dry run
  ./docs/blog/copy-blog-post.sh <slug> --apply )  # write
```

The target needs the Blog model type (run `setup-blog-model-type.sh` once). Set
`TARGET_SLUG` to write under a different slug.

## Behaviour

- `/{channel}/blogs/{slug}` returns not-found for a page that is neither a Blog
  type nor flagged, so legal or contact pages cannot be opened as blog posts.
- `/{channel}/pages/{slug}` redirects (307) to the blog URL when the page is a blog
  post, so each post has a single URL.
- The listing shows 12 posts a page, with cursor pagination.
- Each post includes `BlogPosting` JSON-LD, a canonical URL and `og:type=article`.
- The share image (`og:image`) is `/api/og/blog/{slug}`: the cover cropped to
  1200x630 and re-encoded as a JPEG of about 100-200 KB, because WhatsApp and
  similar apps drop large previews. Posts without a cover use the site default.

## Caching

Blog data uses the `blogs` cache profile (`src/lib/cache-manifest.ts`, `minutes`
life). The listing and every post share the tag `blogs`.

- **Webhook:** point Saleor `PAGE_CREATED`, `PAGE_UPDATED` and `PAGE_DELETED` events
  at `/api/revalidate`, using a subscription payload that includes `page { slug }`:

  ```graphql
  subscription {
  	event {
  		... on PageUpdated {
  			page {
  				slug
  			}
  		}
  	}
  }
  ```

  The handler revalidates the `blogs` tag, `/{channel}/blogs` and the post path.
  If a change does not appear (for example after editing only the metadata),
  revalidate manually as shown below.

- **Manual:**

  ```bash
  curl -H "Authorization: Bearer $REVALIDATE_SECRET" \
    "https://<storefront>/api/revalidate?tag=blogs"
  ```

  For local Docker commands that read the secret from `.env`, see
  [Clearing the Cache Manually](../../README.md#clearing-the-cache-manually-local-docker)
  in the main README.

Without either, changes show up after the cache expires, within about 1–2 minutes.

## Code

| File                                             | Purpose                                    |
| ------------------------------------------------ | ------------------------------------------ |
| `src/graphql/BlogPostList.graphql`               | Blog-type or flagged pages, newest first   |
| `src/graphql/BlogPageTypeId.graphql`             | Resolves the `blog` type slug to its id    |
| `src/graphql/BlogPostBySlug.graphql`             | A single page by slug                      |
| `docs/blog/setup-blog-model-type.sh`             | Creates the Blog model type and attributes |
| `docs/blog/copy-blog-post.sh`                    | Copies a post between Saleor instances     |
| `src/app/api/og/blog/[slug]/route.ts`            | 1200x630 JPEG share image from the cover   |
| `src/lib/blog-data.ts`                           | Cached post lookup (page + share image)    |
| `src/lib/blog.ts` (+ `blog.test.ts`)             | Blog rule, excerpt, cover, author, dates   |
| `src/app/[channel]/(main)/blogs/page.tsx`        | Listing                                    |
| `src/app/[channel]/(main)/blogs/[slug]/page.tsx` | Post                                       |
| `src/ui/components/blog/blog-post-card.tsx`      | Listing card                               |
