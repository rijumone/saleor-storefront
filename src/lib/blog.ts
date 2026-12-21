/**
 * A blog post is a published Saleor page that either:
 *
 * - uses the "Blog" model (page type) with slug `blog`, created by
 *   docs/blog/setup-blog-model-type.sh. Its optional attributes give the cover
 *   image (file upload) and author. Or
 * - has the public metadata flag `blog=true`, for a page of any other type.
 *   Optional metadata keys give the cover URL, its alt text and the author.
 *
 * Attribute values win over metadata. See docs/blog/README.md.
 */

import { type BlogPostSummaryFragment } from "@/gql/graphql";

type MetadataItems = ReadonlyArray<{ key: string; value: string }> | null | undefined;

export const BLOG_PAGE_TYPE_SLUG = "blog";
/** Must match the aliases in src/graphql/BlogPostList.graphql. */
export const BLOG_COVER_IMAGE_ATTRIBUTE_SLUG = "blog-cover-image";
export const BLOG_AUTHOR_ATTRIBUTE_SLUG = "blog-author";

export const BLOG_METADATA_KEY = "blog";
export const BLOG_METADATA_VALUE = "true";
export const BLOG_COVER_IMAGE_METADATA_KEY = "blog_cover_image";
export const BLOG_COVER_ALT_METADATA_KEY = "blog_cover_alt";
export const BLOG_AUTHOR_METADATA_KEY = "blog_author";

export const BLOG_POSTS_PER_PAGE = 12;
const EXCERPT_LENGTH = 200;
const WORDS_PER_MINUTE = 200;

type BlogPageFields = {
	metadata?: MetadataItems;
	pageType?: { slug: string } | null;
	coverAttribute?: BlogPostSummaryFragment["coverAttribute"];
	authorAttribute?: BlogPostSummaryFragment["authorAttribute"];
};

/**
 * `where` input for the blog listing: the Blog model type OR the metadata flag.
 * Without a page type id (type not set up in this environment), only the flag applies.
 */
export function buildBlogPostWhere(blogPageTypeId: string | null) {
	const byMetadata = { metadata: { key: BLOG_METADATA_KEY, value: { eq: BLOG_METADATA_VALUE } } };
	return blogPageTypeId ? { OR: [{ pageType: { eq: blogPageTypeId } }, byMetadata] } : byMetadata;
}

export function getMetadataValue(metadata: MetadataItems, key: string): string | null {
	const value = metadata?.find((item) => item.key === key)?.value.trim();
	return value ? value : null;
}

/**
 * Same rule as buildBlogPostWhere, for a single page. The flag must be exactly
 * "true", as Saleor's metadata filter is an exact match.
 */
export function isBlogPost(page: Pick<BlogPageFields, "pageType" | "metadata">): boolean {
	return (
		page.pageType?.slug === BLOG_PAGE_TYPE_SLUG ||
		page.metadata?.some((item) => item.key === BLOG_METADATA_KEY && item.value === BLOG_METADATA_VALUE) ===
			true
	);
}

function toHttpUrl(raw: string | null | undefined): string | null {
	if (!raw) return null;
	try {
		const url = new URL(raw.trim());
		return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
	} catch {
		return null;
	}
}

/** The uploaded cover attribute, else the metadata URL. Only http(s) URLs are used. */
export function getBlogCoverImage(
	post: Pick<BlogPageFields, "metadata" | "coverAttribute">,
): { url: string; alt: string | null } | null {
	const attributeUrl =
		post.coverAttribute && "value" in post.coverAttribute ? post.coverAttribute.value?.url : null;
	const url =
		toHttpUrl(attributeUrl) ?? toHttpUrl(getMetadataValue(post.metadata, BLOG_COVER_IMAGE_METADATA_KEY));
	return url ? { url, alt: getMetadataValue(post.metadata, BLOG_COVER_ALT_METADATA_KEY) } : null;
}

export function getBlogAuthor(post: Pick<BlogPageFields, "metadata" | "authorAttribute">): string | null {
	const attributeValue =
		post.authorAttribute && "value" in post.authorAttribute ? post.authorAttribute.value?.trim() : null;
	return attributeValue || getMetadataValue(post.metadata, BLOG_AUTHOR_METADATA_KEY);
}

/** Short, stable hash for cache-busting URLs (djb2, base 36). */
function shortHash(value: string): string {
	let hash = 5381;
	for (let i = 0; i < value.length; i++) {
		hash = ((hash << 5) + hash + value.charCodeAt(i)) | 0;
	}
	return (hash >>> 0).toString(36);
}

/**
 * Share (Open Graph) image path for a post. With a cover, a 1200x630 JPEG rendered
 * by /api/og/blog/{slug}; `v` changes when the cover does, so chat apps that cache
 * previews by URL pick up a new cover. Without one, the site's default image.
 */
export function getBlogShareImage(
	post: Pick<BlogPageFields, "metadata" | "coverAttribute"> & { slug: string },
) {
	const cover = getBlogCoverImage(post);
	return cover
		? `/api/og/blog/${encodeURIComponent(post.slug)}?v=${shortHash(cover.url)}`
		: "/opengraph-image.png";
}

export function truncateAtWord(text: string, maxLength: number): string {
	if (text.length <= maxLength) return text;
	const truncated = text.slice(0, maxLength);
	const lastSpace = truncated.lastIndexOf(" ");
	return `${(lastSpace > 0 ? truncated.slice(0, lastSpace) : truncated).replace(/[\s,.;:!?-]+$/, "")}…`;
}

export function decodeEntities(text: string): string {
	return text
		.replace(/&nbsp;/g, " ")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&#39;/g, "'")
		.replace(/&amp;/g, "&");
}

function htmlToText(html: string): string {
	// Inline tags join their text ("<b>Riju</b>venation"); line breaks become spaces.
	return decodeEntities(html.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]*>/g, ""));
}

/** List items are strings in List v1 and `{ content, items }` objects in nested lists. */
function listItemsToText(items: unknown): string[] {
	if (!Array.isArray(items)) return [];
	return items.flatMap((item: unknown) => {
		if (typeof item === "string") return [item];
		if (item && typeof item === "object") {
			const { content, items: children } = item as { content?: unknown; items?: unknown };
			return [...(typeof content === "string" ? [content] : []), ...listItemsToText(children)];
		}
		return [];
	});
}

/**
 * Plain text of the post body, whitespace collapsed. With `paragraphsOnly`, headings,
 * lists and quotes are skipped so an excerpt reads as prose.
 */
export function getBlogPlainText(
	content: string | null | undefined,
	{ paragraphsOnly = false }: { paragraphsOnly?: boolean } = {},
): string {
	if (!content) return "";

	let blocks: Array<{ type?: string; data?: { text?: unknown; items?: unknown } }>;
	try {
		const parsed = JSON.parse(content) as { blocks?: unknown };
		if (!Array.isArray(parsed?.blocks)) return htmlToText(content).replace(/\s+/g, " ").trim();
		blocks = parsed.blocks as typeof blocks;
	} catch {
		// Not Editor.js JSON: treat it as plain text or HTML.
		return htmlToText(content).replace(/\s+/g, " ").trim();
	}

	return blocks
		.filter((block) => !paragraphsOnly || block.type === "paragraph")
		.flatMap((block) => [
			...(typeof block.data?.text === "string" ? [block.data.text] : []),
			...listItemsToText(block.data?.items),
		])
		.map(htmlToText)
		.join(" ")
		.replace(/\s+/g, " ")
		.trim();
}

/** The SEO description when set, otherwise the opening paragraphs of the post. */
export function getBlogExcerpt(post: {
	seoDescription?: string | null;
	content?: string | null;
}): string | null {
	const description = post.seoDescription?.trim();
	if (description) return description;

	const text = getBlogPlainText(post.content, { paragraphsOnly: true });
	return text ? truncateAtWord(text, EXCERPT_LENGTH) : null;
}

export function getReadingTimeMinutes(content: string | null | undefined): number {
	const words = getBlogPlainText(content).split(" ").filter(Boolean).length;
	return Math.max(1, Math.round(words / WORDS_PER_MINUTE));
}

/** Publication date, falling back to the creation date for pages published without one. */
export function getBlogDate(post: { publishedAt?: string | null; created: string }): string {
	return post.publishedAt || post.created;
}

export function formatBlogDate(isoDate: string): string {
	return new Intl.DateTimeFormat("en-IN", {
		day: "numeric",
		month: "long",
		year: "numeric",
		timeZone: "Asia/Kolkata",
	}).format(new Date(isoDate));
}

export function getBlogPaginationVariables(searchParams: { cursor?: string; direction?: string }) {
	const cursor = searchParams.cursor || null;
	return searchParams.direction === "prev" && cursor
		? { last: BLOG_POSTS_PER_PAGE, before: cursor }
		: { first: BLOG_POSTS_PER_PAGE, after: cursor };
}
