import { forwardRef, type TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {}

/**
 * shadcn/ui Textarea component.
 * Matches the Input styling and is used by the contact form.
 */
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(({ className, ...props }, ref) => {
	return (
		<textarea
			className={cn(
				"flex min-h-[140px] w-full rounded-md border border-input bg-white px-3 py-2",
				"text-base ring-offset-background",
				"placeholder:text-muted-foreground",
				"focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
				"disabled:cursor-not-allowed disabled:opacity-50",
				// Prevent iOS zoom on focus (needs 16px minimum)
				"md:text-sm",
				className,
			)}
			ref={ref}
			{...props}
		/>
	);
});

Textarea.displayName = "Textarea";
