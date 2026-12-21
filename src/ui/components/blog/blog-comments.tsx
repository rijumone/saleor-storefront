import { Suspense } from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import { brandConfig } from "@/config/brand";
import { CurrentUserDocument } from "@/gql/graphql";
import { formatBlogDate } from "@/lib/blog";
import {
	getCommentDisplayName,
	getCommentParagraphs,
	getPlainTextAttributeValue,
	getReplyParagraphs,
} from "@/lib/blog-comments";
import { getBlogCommentPageType, getBlogComments } from "@/lib/blog-data";
import { executeAuthenticatedGraphQL } from "@/lib/graphql";
import { BlogCommentForm } from "./blog-comment-form";

/**
 * Comments under a blog post: the cached list, then the form (or a log-in
 * prompt). Renders nothing when the comment model type is not set up.
 */
export async function BlogComments({ postSlug, channel }: { postSlug: string; channel: string }) {
	const pageType = await getBlogCommentPageType();
	if (!pageType) return null;

	return (
		<section
			id="comments"
			aria-labelledby="comments-heading"
			className="mt-16 scroll-mt-24 border-t border-border pt-10"
		>
			<Suspense fallback={<CommentListSkeleton />}>
				<CommentList postSlug={postSlug} />
			</Suspense>

			<div className="mt-10">
				<h3 className="text-base font-semibold text-foreground">Leave a comment</h3>
				<div className="mt-4">
					<Suspense fallback={<div className="h-40 animate-pulse rounded-md bg-muted" />}>
						<CommentFormGate postSlug={postSlug} channel={channel} />
					</Suspense>
				</div>
			</div>
		</section>
	);
}

async function CommentList({ postSlug }: { postSlug: string }) {
	const data = await getBlogComments(postSlug);
	const comments = data?.comments ?? [];
	const total = data?.totalCount ?? 0;

	return (
		<div>
			<h2 id="comments-heading" className="text-xl font-semibold tracking-tight text-foreground">
				Comments{total > 0 && <span className="text-muted-foreground"> ({total})</span>}
			</h2>

			{data === null && (
				<p className="mt-4 text-sm text-muted-foreground">Comments couldn&apos;t be loaded right now.</p>
			)}
			{data !== null && comments.length === 0 && (
				<p className="mt-4 text-sm text-muted-foreground">No comments yet. Start the conversation.</p>
			)}
			{total > comments.length && (
				<p className="mt-2 text-xs text-muted-foreground">
					Showing the latest {comments.length} of {total} comments.
				</p>
			)}

			{comments.length > 0 && (
				<ol className="mt-6 space-y-8" data-testid="blog-comment-list">
					{comments.map((comment) => {
						const name = getPlainTextAttributeValue(comment.nameAttribute) ?? "Reader";
						const paragraphs = getCommentParagraphs(comment.content);
						const reply = getReplyParagraphs(getPlainTextAttributeValue(comment.replyAttribute));

						return (
							<li key={comment.id} className="flex gap-3">
								<div
									aria-hidden="true"
									className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-secondary text-sm font-medium text-secondary-foreground"
								>
									{name.charAt(0).toUpperCase()}
								</div>
								<div className="min-w-0 flex-1">
									<p className="text-sm">
										<span className="font-medium text-foreground">{name}</span>
										<span aria-hidden="true" className="text-muted-foreground">
											{" "}
											·{" "}
										</span>
										<time dateTime={comment.created as string} className="text-muted-foreground">
											{formatBlogDate(comment.created as string)}
										</time>
									</p>
									<div className="mt-1.5 space-y-3 break-words text-sm leading-6 text-foreground">
										{paragraphs.map((paragraph, index) => (
											<p key={index} className="whitespace-pre-line">
												{paragraph}
											</p>
										))}
									</div>

									{reply.length > 0 && (
										<div className="mt-4 border-l-2 border-border pl-4">
											<p className="text-xs font-medium text-foreground">Reply from {brandConfig.siteName}</p>
											<div className="mt-1 space-y-3 break-words text-sm leading-6 text-muted-foreground">
												{reply.map((paragraph, index) => (
													<p key={index} className="whitespace-pre-line">
														{paragraph}
													</p>
												))}
											</div>
										</div>
									)}
								</div>
							</li>
						);
					})}
				</ol>
			)}
		</div>
	);
}

async function CommentFormGate({ postSlug, channel }: { postSlug: string; channel: string }) {
	let hasCookies = false;
	try {
		hasCookies = (await cookies()).getAll().length > 0;
	} catch {
		// Static generation: no request cookies.
	}

	let user = null;
	if (hasCookies) {
		const result = await executeAuthenticatedGraphQL(CurrentUserDocument, { cache: "no-cache" });
		user = result.ok ? result.data.me : null;
	}

	if (!user) {
		const next = `/${channel}/blogs/${postSlug}#comments`;
		return (
			<div className="rounded-xl border border-border bg-card p-6 text-sm" data-testid="blog-comment-login">
				<p className="text-muted-foreground">Log in to your account to join the conversation.</p>
				<Link
					href={`/${channel}/login?next=${encodeURIComponent(next)}`}
					prefetch={false}
					className="hover:bg-primary/90 mt-4 inline-flex h-10 items-center rounded-md bg-primary px-4 font-medium text-primary-foreground transition-colors"
				>
					Log in to comment
				</Link>
			</div>
		);
	}

	return <BlogCommentForm postSlug={postSlug} displayName={getCommentDisplayName(user)} />;
}

function CommentListSkeleton() {
	return (
		<div>
			<div className="h-6 w-32 animate-pulse rounded bg-muted" />
			<div className="mt-6 space-y-6">
				{Array.from({ length: 2 }).map((_, index) => (
					<div key={index} className="flex gap-3">
						<div className="h-9 w-9 animate-pulse rounded-full bg-muted" />
						<div className="flex-1 space-y-2">
							<div className="h-4 w-1/4 animate-pulse rounded bg-muted" />
							<div className="h-4 w-full animate-pulse rounded bg-muted" />
						</div>
					</div>
				))}
			</div>
		</div>
	);
}
