import { BlogPostBySlugDocument } from "@/gql/graphql";
import { executePublicGraphQL } from "@/lib/graphql";
import { CACHE_PROFILES, applyCacheProfile } from "@/lib/cache-manifest";
import { isBlogPost } from "@/lib/blog";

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
