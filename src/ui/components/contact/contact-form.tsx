"use client";

import { useActionState, useState } from "react";
import { CONTACT_LIMITS, type ContactFormState } from "@/lib/contact";
import { cn } from "@/lib/utils";
import { Button } from "@/ui/components/ui/button";
import { Input } from "@/ui/components/ui/input";
import { Label } from "@/ui/components/ui/label";
import { Textarea } from "@/ui/components/ui/textarea";
import { submitContactForm } from "./actions";

const initialState: ContactFormState = { status: "idle" };

function FieldError({ id, message }: { id: string; message?: string }) {
	if (!message) return null;
	return (
		<p id={id} className="text-sm text-destructive">
			{message}
		</p>
	);
}

export function ContactForm() {
	const [state, formAction, isPending] = useActionState(submitContactForm, initialState);
	const [name, setName] = useState("");
	const [email, setEmail] = useState("");
	const [subject, setSubject] = useState("");
	const [message, setMessage] = useState("");

	if (state.status === "success") {
		return (
			<div
				role="status"
				data-testid="contact-form-success"
				className="rounded-xl border border-border bg-card p-6"
			>
				<h3 className="text-lg font-semibold">Message received</h3>
				<p className="mt-2 text-sm text-muted-foreground">
					Thanks, {name.trim() || "there"}. Your message has been saved and we&apos;ll review it.
				</p>
				{state.reference && (
					<p className="mt-3 text-sm">
						Reference:{" "}
						<span className="font-mono font-medium" data-testid="contact-form-reference">
							{state.reference}
						</span>
					</p>
				)}
				<p className="mt-1 text-xs text-muted-foreground">Keep this reference if you need to follow up.</p>
				<Button
					type="button"
					variant="outline-solid"
					size="sm"
					className="mt-5"
					onClick={() => window.location.reload()}
				>
					Send another message
				</Button>
			</div>
		);
	}

	const fieldErrors = state.fieldErrors;
	const formError = state.status === "error" ? state.message : undefined;

	return (
		<form action={formAction} className="space-y-5" data-testid="contact-form">
			{formError && (
				<div role="alert" className="bg-destructive/10 rounded-md p-3 text-sm text-destructive">
					{formError}
				</div>
			)}

			<div className="grid gap-5 sm:grid-cols-2">
				<div className="space-y-1.5">
					<Label htmlFor="contact-name">Name</Label>
					<Input
						id="contact-name"
						name="name"
						autoComplete="name"
						required
						maxLength={CONTACT_LIMITS.name.max}
						value={name}
						onChange={(event) => setName(event.target.value)}
						aria-invalid={Boolean(fieldErrors?.name)}
						aria-describedby={fieldErrors?.name ? "contact-name-error" : undefined}
						className={cn(fieldErrors?.name && "border-destructive")}
					/>
					<FieldError id="contact-name-error" message={fieldErrors?.name} />
				</div>

				<div className="space-y-1.5">
					<Label htmlFor="contact-email">Email</Label>
					<Input
						id="contact-email"
						name="email"
						type="email"
						autoComplete="email"
						required
						maxLength={CONTACT_LIMITS.email.max}
						value={email}
						onChange={(event) => setEmail(event.target.value)}
						aria-invalid={Boolean(fieldErrors?.email)}
						aria-describedby={fieldErrors?.email ? "contact-email-error" : undefined}
						className={cn(fieldErrors?.email && "border-destructive")}
					/>
					<FieldError id="contact-email-error" message={fieldErrors?.email} />
				</div>
			</div>

			<div className="space-y-1.5">
				<Label htmlFor="contact-subject">Subject</Label>
				<Input
					id="contact-subject"
					name="subject"
					required
					maxLength={CONTACT_LIMITS.subject.max}
					value={subject}
					onChange={(event) => setSubject(event.target.value)}
					aria-invalid={Boolean(fieldErrors?.subject)}
					aria-describedby={fieldErrors?.subject ? "contact-subject-error" : undefined}
					className={cn(fieldErrors?.subject && "border-destructive")}
				/>
				<FieldError id="contact-subject-error" message={fieldErrors?.subject} />
			</div>

			<div className="space-y-1.5">
				<div className="flex items-baseline justify-between gap-4">
					<Label htmlFor="contact-message">Message</Label>
					<span className="text-xs text-muted-foreground" aria-hidden="true">
						{message.length}/{CONTACT_LIMITS.message.max}
					</span>
				</div>
				<Textarea
					id="contact-message"
					name="message"
					required
					minLength={CONTACT_LIMITS.message.min}
					maxLength={CONTACT_LIMITS.message.max}
					value={message}
					onChange={(event) => setMessage(event.target.value)}
					placeholder="Tell us what you need help with. Include your order number if it is about an order."
					aria-invalid={Boolean(fieldErrors?.message)}
					aria-describedby={fieldErrors?.message ? "contact-message-error" : "contact-message-hint"}
					className={cn(fieldErrors?.message && "border-destructive")}
				/>
				<FieldError id="contact-message-error" message={fieldErrors?.message} />
				{!fieldErrors?.message && (
					<p id="contact-message-hint" className="text-xs text-muted-foreground">
						{CONTACT_LIMITS.message.min}–{CONTACT_LIMITS.message.max} characters. Do not include card numbers
						or passwords.
					</p>
				)}
			</div>

			<Button type="submit" disabled={isPending} data-testid="contact-form-submit">
				{isPending ? "Sending…" : "Send message"}
			</Button>
		</form>
	);
}
