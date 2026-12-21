import { cacheLife, cacheTag } from "next/cache";
import { BlogCommentListDocument, BlogCommentPageTypeDocument, BlogPostBySlugDocument } from "@/gql/graphql";
import { executePublicGraphQL } from "@/lib/graphql";
import { CACHE_PROFILES, applyCacheProfile, buildTag } from "@/lib/cache-manifest";
import { isBlogPost } from "@/lib/blog";
import { BLOG_COMMENTS_SHOWN, BLOG_COMMENT_PAGE_TYPE_SLUG } from "@/lib/blog-comments";

/**
 * A published blog post by slug, or null. Pages that are not blog posts return
 * null, so they 404 under /blogs. Shared by the post page and its share image.
 */
export async function getBlogPost(slug: string) {
	"use cache";
	applyCacheProfile(CACHE_PROFILES.blogs);

	const result = await executePublicGraphQL(BlogPostBySlugDocument, {
		variables: { slug },
		// Short, so the "use cache" refresh (cacheLife "minutes": every 60s) sees new posts.
		revalidate: 60,
	});

	if (!result.ok) {
		console.error(`[getBlogPost] Failed to fetch blog post ${slug}:`, result.error.message);
		return null;
	}

	const page = result.data.page;
	return page && isBlogPost(page) ? page : null;
}

export interface BlogCommentPageType {
	id: string;
	/** Attribute id by attribute slug. */
	attributeIds: Record<string, string>;
}

/**
 * The "blog-comment" page type and its attribute ids, or null when it is not
 * set up (comments are then hidden). Run docs/blog/setup-blog-model-type.sh.
 */
export async function getBlogCommentPageType(): Promise<BlogCommentPageType | null> {
	"use cache";
	cacheLife("minutes");
	cacheTag(buildTag(CACHE_PROFILES.blogs));

	const result = await executePublicGraphQL(BlogCommentPageTypeDocument, {
		variables: { slug: BLOG_COMMENT_PAGE_TYPE_SLUG },
		revalidate: 300,
	});

	if (!result.ok) {
		console.error("[getBlogCommentPageType] Failed:", result.error.message);
		return null;
	}

	const node = result.data.pageTypes?.edges.at(0)?.node;
	if (!node) return null;

	return {
		id: node.id,
		attributeIds: Object.fromEntries(
			(node.attributes ?? []).map((attribute) => [attribute.slug, attribute.id]),
		),
	};
}

/** Tag for one post's comments: posting a comment refreshes only that list. */
export function blogCommentsTag(postSlug: string): string {
	return `blog-comments:${postSlug}`;
}

/**
 * Published comments on a post, oldest first (the newest BLOG_COMMENTS_SHOWN).
 * Null when comments are not set up or Saleor failed.
 */
export async function getBlogComments(postSlug: string) {
	"use cache";
	cacheLife("minutes");
	// The shared blog tag lets a page webhook (staff deleting a comment) clear it.
	cacheTag(buildTag(CACHE_PROFILES.blogs), blogCommentsTag(postSlug));

	const pageType = await getBlogCommentPageType();
	if (!pageType) return null;

	const result = await executePublicGraphQL(BlogCommentListDocument, {
		variables: { pageTypeId: pageType.id, postSlug, first: BLOG_COMMENTS_SHOWN },
		// Not fetch-cached: "use cache" above is the only cache, so a new comment
		// shows as soon as its tag is cleared.
		cache: "no-cache",
	});

	if (!result.ok) {
		console.error(`[getBlogComments] Failed for ${postSlug}:`, result.error.message);
		return null;
	}

	const pages = result.data.pages;
	return {
		totalCount: pages?.totalCount ?? 0,
		comments: (pages?.edges ?? []).map((edge) => edge.node).reverse(),
	};
}
