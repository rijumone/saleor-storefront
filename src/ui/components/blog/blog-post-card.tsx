import Image from "next/image";
import Link from "next/link";
import { type BlogPostSummaryFragment } from "@/gql/graphql";
import {
	formatBlogDate,
	getBlogAuthor,
	getBlogCoverImage,
	getBlogDate,
	getBlogExcerpt,
	getReadingTimeMinutes,
} from "@/lib/blog";

export function BlogPostCard({ post, channel }: { post: BlogPostSummaryFragment; channel: string }) {
	const href = `/${encodeURIComponent(channel)}/blogs/${encodeURIComponent(post.slug)}`;
	const cover = getBlogCoverImage(post);
	const excerpt = getBlogExcerpt(post);
	const author = getBlogAuthor(post);
	const date = getBlogDate(post);

	return (
		<article className="group flex flex-col">
			<Link
				href={href}
				prefetch={false}
				className="block overflow-hidden rounded-xl bg-muted"
				tabIndex={-1}
				aria-hidden="true"
			>
				{cover ? (
					// next/image so the project's Saleor image loader can rewrite media URLs
					// (uploaded covers) to the browser-facing host in local Docker.
					<div className="relative aspect-[16/10] w-full">
						<Image
							src={cover.url}
							alt={cover.alt ?? ""}
							fill
							sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
							className="object-cover transition-transform duration-500 group-hover:scale-[1.03]"
						/>
					</div>
				) : (
					<div aria-hidden="true" className="flex aspect-[16/10] w-full items-end bg-secondary p-6">
						<span className="line-clamp-3 text-2xl font-semibold tracking-tight text-muted-foreground">
							{post.title}
						</span>
					</div>
				)}
			</Link>
			<div className="mt-4 flex flex-1 flex-col">
				<p className="text-xs uppercase tracking-wide text-muted-foreground">
					<time dateTime={date}>{formatBlogDate(date)}</time>
					<span aria-hidden="true"> · </span>
					{getReadingTimeMinutes(post.content)} min read
				</p>
				<h2 className="mt-2 text-xl font-semibold tracking-tight text-foreground">
					<Link href={href} prefetch={false} className="hover:underline">
						{post.title}
					</Link>
				</h2>
				{excerpt && (
					<p className="mt-2 line-clamp-3 text-sm leading-relaxed text-muted-foreground">{excerpt}</p>
				)}
				{author && <p className="mt-3 text-sm text-foreground">By {author}</p>}
			</div>
		</article>
	);
}
