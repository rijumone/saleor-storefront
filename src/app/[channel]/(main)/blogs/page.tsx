import { Suspense } from "react";
import { type Metadata } from "next";
import { BlogPageTypeIdDocument, BlogPostListDocument } from "@/gql/graphql";
import { executePublicGraphQL } from "@/lib/graphql";
import { CACHE_PROFILES, applyCacheProfile } from "@/lib/cache-manifest";
import { BLOG_PAGE_TYPE_SLUG, buildBlogPostWhere, getBlogPaginationVariables } from "@/lib/blog";
import { buildPageMetadata } from "@/lib/seo";
import { brandConfig } from "@/config/brand";
import { CategoryHero } from "@/ui/components/plp";
import { BlogPostCard } from "@/ui/components/blog/blog-post-card";
import { Pagination } from "@/ui/components/pagination";

const BLOG_TITLE = "Blog";
const BLOG_DESCRIPTION = `Stories, notes and news from ${brandConfig.siteName}.`;

type PageProps = {
	params: Promise<{ channel: string }>;
	searchParams: Promise<{ cursor?: string; direction?: string }>;
};

/** The Blog model type's id, or null if this environment has not set it up. */
async function getBlogPageTypeId(): Promise<string | null> {
	const result = await executePublicGraphQL(BlogPageTypeIdDocument, {
		variables: { slug: BLOG_PAGE_TYPE_SLUG },
		// Rarely changes; kept short so running the setup script takes effect quickly.
		revalidate: 300,
	});

	if (!result.ok) {
		console.error("[getBlogPageTypeId] Failed to resolve the Blog model type:", result.error.message);
		return null;
	}

	return result.data.pageTypes?.edges[0]?.node.id ?? null;
}

async function getBlogPosts(pagination: ReturnType<typeof getBlogPaginationVariables>) {
	"use cache";
	applyCacheProfile(CACHE_PROFILES.blogs);

	const blogPageTypeId = await getBlogPageTypeId();
	const result = await executePublicGraphQL(BlogPostListDocument, {
		variables: { where: buildBlogPostWhere(blogPageTypeId), ...pagination },
		// Short, so the "use cache" refresh (cacheLife "minutes": every 60s) sees new posts.
		revalidate: 60,
	});

	if (!result.ok) {
		console.error("[getBlogPosts] Failed to fetch blog posts:", result.error.message);
		return null;
	}

	return result.data.pages;
}

export const generateMetadata = async (props: PageProps): Promise<Metadata> => {
	const { channel } = await props.params;
	return buildPageMetadata({
		title: BLOG_TITLE,
		description: BLOG_DESCRIPTION,
		url: `/${channel}/blogs`,
	});
};

export default function BlogIndexPage(props: PageProps) {
	return (
		<Suspense fallback={<BlogListSkeleton />}>
			<BlogIndexContent params={props.params} searchParams={props.searchParams} />
		</Suspense>
	);
}

async function BlogIndexContent({ params, searchParams }: PageProps) {
	const [{ channel }, search] = await Promise.all([params, searchParams]);
	const posts = await getBlogPosts(getBlogPaginationVariables(search));
	const edges = posts?.edges ?? [];

	return (
		<>
			<CategoryHero
				title={BLOG_TITLE}
				description={BLOG_DESCRIPTION}
				breadcrumbs={[
					{ label: "Home", href: `/${channel}` },
					{ label: BLOG_TITLE, href: `/${channel}/blogs` },
				]}
			/>
			<div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
				{!posts ? (
					<p className="py-16 text-center text-muted-foreground">
						We couldn&apos;t load the blog right now. Please try again in a moment.
					</p>
				) : edges.length === 0 ? (
					<p className="py-16 text-center text-muted-foreground">No posts yet. Check back soon.</p>
				) : (
					<>
						<div className="grid gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
							{edges.map(({ node }) => (
								<BlogPostCard key={node.id} post={node} channel={channel} />
							))}
						</div>
						{(posts.pageInfo.hasNextPage || posts.pageInfo.hasPreviousPage) && (
							<Pagination pageInfo={posts.pageInfo} />
						)}
					</>
				)}
			</div>
		</>
	);
}

function BlogListSkeleton() {
	return (
		<div className="animate-skeleton-delayed opacity-0">
			<div className="min-h-[340px] border-b border-border bg-muted" />
			<div className="mx-auto grid max-w-7xl gap-x-8 gap-y-12 px-4 py-12 sm:grid-cols-2 sm:px-6 lg:grid-cols-3 lg:px-8">
				{Array.from({ length: 6 }).map((_, i) => (
					<div key={i} className="animate-pulse">
						<div className="aspect-[16/10] rounded-xl bg-muted" />
						<div className="mt-4 h-3 w-1/3 rounded bg-muted" />
						<div className="mt-3 h-5 w-3/4 rounded bg-muted" />
						<div className="mt-3 h-4 w-full rounded bg-muted" />
					</div>
				))}
			</div>
		</div>
	);
}
