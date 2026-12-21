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

It also creates the **Blog comments** model type for reader comments (see
[Comments](#comments)):

| What       | Slug                 | Kind                                                   |
| ---------- | -------------------- | ------------------------------------------------------ |
| Model type | `blog-comment`       | Page type "Blog comments"                              |
| Attribute  | `blog-comment-post`  | Reference to a Blog page, required ("Comment on post") |
| Attribute  | `blog-comment-name`  | Plain text, required ("Commenter name")                |
| Attribute  | `blog-comment-reply` | Plain text, optional ("Store reply")                   |

The storefront looks these up by slug, so ids can differ between environments. If
the Blog type does not exist, the listing falls back to the metadata flag only. If
the Blog comments type does not exist, posts show no comments section.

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

## Comments

Logged-in customers can comment under each post. Guests see a "Log in to comment"
button that brings them back to the comments after logging in.

Each comment is a Saleor page of the **Blog comments** model type:

| Part                                             | Holds                                                   |
| ------------------------------------------------ | ------------------------------------------------------- |
| Title                                            | `2026-12-21 14:05 · Riju C. on <post title>`            |
| Content                                          | The comment, one paragraph block per paragraph          |
| `blog-comment-post`                              | The post (a link you can click in the Dashboard)        |
| `blog-comment-name`                              | Public name: first name + last initial from the account |
| `blog-comment-reply`                             | Optional reply from the store, shown under the comment  |
| Metadata `blog_commenter`                        | Keyed hash of the customer id, for the rate limit       |
| Private metadata `customer_id`, `customer_email` | Who wrote it (staff only)                               |

**Moderation is after the fact.** A comment is live as soon as it is posted.

- Review: Dashboard → **Models**, filter by the **Blog comments** type. Titles
  start with the time, so the list reads as a queue.
- Remove a comment: delete it, or switch it to unpublished to hide it.
- Reply: open the comment, fill in **Store reply**, save. It shows under the
  comment as "Reply from Rijuvenation".
- Edit: you can fix the content; the storefront shows it as plain text.

Removals and replies appear within about 1–2 minutes. After the page webhook or
a manual `?tag=blogs` revalidation (see [Caching](#caching)), the first visit may
still get the old copy while it refreshes; the next one shows the change.

**Limits.** 2–2,000 characters per comment, plain text only (HTML is shown as
typed, never rendered). A customer can post once every 30 seconds and at most 5
times an hour. Accounts with no first name are asked for a name to show.

**How posting works.** The Server Action (`src/ui/components/blog/comment-actions.ts`)
checks the login with the customer's own token, then uses `SALEOR_APP_TOKEN`
(`MANAGE_PAGES`, the same token as the contact form) to create the comment
unpublished, save its metadata and publish it in one request. If publishing
fails, the comment stays unpublished and the customer sees an error. The
commenter's list is refreshed straight away with `updateTag`.

Comment pages never open on their own: `/{channel}/pages/{comment-slug}` returns
not-found. They are not listed on the blog because they are not Blog pages.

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

| File                                             | Purpose                                       |
| ------------------------------------------------ | --------------------------------------------- |
| `src/graphql/BlogPostList.graphql`               | Blog-type or flagged pages, newest first      |
| `src/graphql/BlogPageTypeId.graphql`             | Resolves the `blog` type slug to its id       |
| `src/graphql/BlogPostBySlug.graphql`             | A single page by slug                         |
| `docs/blog/setup-blog-model-type.sh`             | Creates the Blog model type and attributes    |
| `docs/blog/copy-blog-post.sh`                    | Copies a post between Saleor instances        |
| `src/app/api/og/blog/[slug]/route.ts`            | 1200x630 JPEG share image from the cover      |
| `src/lib/blog-data.ts`                           | Cached post, comment type and comments        |
| `src/lib/blog.ts` (+ `blog.test.ts`)             | Blog rule, excerpt, cover, author, dates      |
| `src/app/[channel]/(main)/blogs/page.tsx`        | Listing                                       |
| `src/app/[channel]/(main)/blogs/[slug]/page.tsx` | Post                                          |
| `src/ui/components/blog/blog-post-card.tsx`      | Listing card                                  |
| `src/graphql/BlogComment*.graphql`               | Comment list, type lookup, create, rate limit |
| `src/lib/blog-comments.ts` (+ test)              | Comment rules, form parsing, text helpers     |
| `src/lib/blog-comment-submission.ts`             | Comment page, commenter key, rate limit       |
| `src/ui/components/blog/blog-comments.tsx`       | Comment list and login gate                   |
| `src/ui/components/blog/blog-comment-form.tsx`   | Comment form                                  |
| `src/ui/components/blog/comment-actions.ts`      | Server Action that posts a comment            |
