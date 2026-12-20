import { Suspense } from "react";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { type Metadata } from "next";
import { ChevronLeft } from "lucide-react";
import { BlogPostBySlugDocument } from "@/gql/graphql";
import { executePublicGraphQL } from "@/lib/graphql";
import { CACHE_PROFILES, applyCacheProfile } from "@/lib/cache-manifest";
import {
	formatBlogDate,
	getBlogAuthor,
	getBlogCoverImage,
	getBlogDate,
	getBlogExcerpt,
	getReadingTimeMinutes,
	isBlogPost,
} from "@/lib/blog";
import { parseEditorJSToHtml } from "@/lib/editorjs";
import { buildPageMetadata, getBaseUrl, jsonLdScriptProps, seoConfig, seoTitle } from "@/lib/seo";

type PageProps = {
	params: Promise<{ channel: string; slug: string }>;
};

/** Returns the page only when it is a published blog post; other pages 404 here. */
async function getBlogPost(slug: string) {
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

export const generateMetadata = async (props: PageProps): Promise<Metadata> => {
	const { channel, slug } = await props.params;
	const post = await getBlogPost(slug);

	if (!post) {
		return { title: seoTitle("Blog") };
	}

	const metadata = buildPageMetadata({
		title: post.seoTitle || post.title,
		description: getBlogExcerpt(post) ?? undefined,
		image: getBlogCoverImage(post)?.url,
		url: `/${channel}/blogs/${post.slug}`,
	});

	return {
		...metadata,
		openGraph: metadata.openGraph && {
			...metadata.openGraph,
			type: "article",
			publishedTime: getBlogDate(post),
		},
	};
};

export default function BlogPostPage(props: PageProps) {
	return (
		<Suspense fallback={<BlogPostSkeleton />}>
			<BlogPostContent params={props.params} />
		</Suspense>
	);
}

async function BlogPostContent({ params }: PageProps) {
	const { channel, slug } = await params;
	const post = await getBlogPost(slug);

	if (!post) {
		notFound();
	}

	const cover = getBlogCoverImage(post);
	const author = getBlogAuthor(post);
	const date = getBlogDate(post);
	const contentHtml = parseEditorJSToHtml(post.content);
	const blogHref = `/${channel}/blogs`;

	const jsonLd = {
		"@context": "https://schema.org",
		"@type": "BlogPosting",
		headline: post.title,
		description: getBlogExcerpt(post) ?? undefined,
		datePublished: date,
		image: cover ? [cover.url] : undefined,
		author: author ? { "@type": "Person", name: author } : undefined,
		publisher: { "@type": "Organization", name: seoConfig.organizationName },
		mainEntityOfPage: `${getBaseUrl()}${blogHref}/${post.slug}`,
	};

	return (
		<article className="mx-auto max-w-3xl px-4 pb-20 pt-10 sm:px-6 lg:px-8">
			<script {...jsonLdScriptProps(jsonLd)} />

			<Link
				href={blogHref}
				prefetch={false}
				className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
			>
				<ChevronLeft className="h-4 w-4" aria-hidden="true" />
				All posts
			</Link>

			<header className="mt-6">
				<h1 className="text-3xl font-semibold tracking-tight text-foreground md:text-4xl lg:text-5xl">
					{post.title}
				</h1>
				<p className="mt-4 text-sm text-muted-foreground">
					{author && (
						<>
							By <span className="text-foreground">{author}</span>
							<span aria-hidden="true"> · </span>
						</>
					)}
					<time dateTime={date}>{formatBlogDate(date)}</time>
					<span aria-hidden="true"> · </span>
					{getReadingTimeMinutes(post.content)} min read
				</p>
			</header>

			{cover && (
				<div className="relative mt-8 aspect-[16/9] w-full overflow-hidden rounded-xl bg-muted">
					<Image
						src={cover.url}
						alt={cover.alt ?? ""}
						fill
						priority
						sizes="(max-width: 768px) 100vw, 768px"
						className="object-cover"
					/>
				</div>
			)}

			{contentHtml && contentHtml.length > 0 && (
				<div className="prose prose-neutral mt-10 max-w-none">
					{contentHtml.map((html, index) => (
						<div key={index} dangerouslySetInnerHTML={{ __html: html }} />
					))}
				</div>
			)}

			<div className="mt-16 border-t border-border pt-8">
				<Link
					href={blogHref}
					prefetch={false}
					className="inline-flex items-center gap-1 text-sm font-medium text-foreground hover:underline"
				>
					<ChevronLeft className="h-4 w-4" aria-hidden="true" />
					Back to the blog
				</Link>
			</div>
		</article>
	);
}

function BlogPostSkeleton() {
	return (
		<div className="mx-auto max-w-3xl animate-skeleton-delayed px-4 pb-20 pt-10 opacity-0 sm:px-6 lg:px-8">
			<div className="h-4 w-20 animate-pulse rounded bg-muted" />
			<div className="mt-6 h-10 w-3/4 animate-pulse rounded bg-muted" />
			<div className="mt-4 h-4 w-1/3 animate-pulse rounded bg-muted" />
			<div className="mt-10 space-y-3">
				{Array.from({ length: 6 }).map((_, i) => (
					<div key={i} className="h-4 w-full animate-pulse rounded bg-muted" />
				))}
			</div>
		</div>
	);
}
