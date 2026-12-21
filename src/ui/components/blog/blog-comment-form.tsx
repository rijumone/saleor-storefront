"use client";

import { useActionState, useState } from "react";
import { BLOG_COMMENT_LIMITS, type BlogCommentFormState } from "@/lib/blog-comments";
import { cn } from "@/lib/utils";
import { Button } from "@/ui/components/ui/button";
import { Input } from "@/ui/components/ui/input";
import { Label } from "@/ui/components/ui/label";
import { Textarea } from "@/ui/components/ui/textarea";
import { submitBlogComment } from "./comment-actions";

const initialState: BlogCommentFormState = { status: "idle" };

function FieldError({ id, message }: { id: string; message?: string }) {
	if (!message) return null;
	return (
		<p id={id} className="text-sm text-destructive">
			{message}
		</p>
	);
}

/**
 * Comment form for a logged-in customer. `displayName` comes from the account;
 * when it is null the form asks for the name to show.
 */
export function BlogCommentForm({ postSlug, displayName }: { postSlug: string; displayName: string | null }) {
	const [comment, setComment] = useState("");
	const [name, setName] = useState("");

	const [state, formAction, isPending] = useActionState(
		async (previousState: BlogCommentFormState, formData: FormData) => {
			const result = await submitBlogComment(previousState, formData);
			if (result.status === "success") {
				setComment("");
			}
			return result;
		},
		initialState,
	);

	const fieldErrors = state.status === "error" ? state.fieldErrors : undefined;

	return (
		<form action={formAction} className="space-y-4" data-testid="blog-comment-form">
			<input type="hidden" name="postSlug" value={postSlug} />

			{state.status === "error" && (
				<div role="alert" className="bg-destructive/10 rounded-md p-3 text-sm text-destructive">
					{state.message}
				</div>
			)}
			{state.status === "success" && (
				<div role="status" className="rounded-md bg-secondary p-3 text-sm" data-testid="blog-comment-success">
					{state.message}
				</div>
			)}

			{displayName === null && (
				<div className="space-y-1.5">
					<Label htmlFor="blog-comment-name">Name to show</Label>
					<Input
						id="blog-comment-name"
						name="name"
						autoComplete="given-name"
						required
						maxLength={BLOG_COMMENT_LIMITS.name.max}
						value={name}
						onChange={(event) => setName(event.target.value)}
						aria-invalid={Boolean(fieldErrors?.name)}
						aria-describedby={fieldErrors?.name ? "blog-comment-name-error" : undefined}
						className={cn("max-w-sm", fieldErrors?.name && "border-destructive")}
					/>
					<FieldError id="blog-comment-name-error" message={fieldErrors?.name} />
				</div>
			)}

			<div className="space-y-1.5">
				<div className="flex items-baseline justify-between gap-4">
					<Label htmlFor="blog-comment-text">Your comment</Label>
					<span className="text-xs text-muted-foreground" aria-hidden="true">
						{comment.length}/{BLOG_COMMENT_LIMITS.comment.max}
					</span>
				</div>
				<Textarea
					id="blog-comment-text"
					name="comment"
					required
					rows={4}
					minLength={BLOG_COMMENT_LIMITS.comment.min}
					maxLength={BLOG_COMMENT_LIMITS.comment.max}
					value={comment}
					onChange={(event) => setComment(event.target.value)}
					aria-invalid={Boolean(fieldErrors?.comment)}
					aria-describedby={fieldErrors?.comment ? "blog-comment-text-error" : "blog-comment-text-hint"}
					className={cn(fieldErrors?.comment && "border-destructive")}
				/>
				<FieldError id="blog-comment-text-error" message={fieldErrors?.comment} />
				{!fieldErrors?.comment && (
					<p id="blog-comment-text-hint" className="text-xs text-muted-foreground">
						{displayName ? (
							<>
								Posting as <span className="font-medium text-foreground">{displayName}</span>.{" "}
							</>
						) : null}
						Comments are public. We remove spam and abuse.
					</p>
				)}
			</div>

			<Button type="submit" disabled={isPending} data-testid="blog-comment-submit">
				{isPending ? "Posting…" : "Post comment"}
			</Button>
		</form>
	);
}
