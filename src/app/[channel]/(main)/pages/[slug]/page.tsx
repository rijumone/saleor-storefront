import { notFound, redirect } from "next/navigation";
import { type Metadata } from "next";
import edjsHTML from "editorjs-html";
import xss from "xss";
import { PageGetBySlugDocument } from "@/gql/graphql";
import { isBlogPost } from "@/lib/blog";
import { CONTACT_SUBMISSION_PAGE_TYPE_SLUG, isContactFormEnabled } from "@/lib/contact";
import { BLOG_COMMENT_PAGE_TYPE_SLUG } from "@/lib/blog-comments";
import { executePublicGraphQL } from "@/lib/graphql";
import { seoTitle } from "@/lib/seo";
import { ContactForm } from "@/ui/components/contact/contact-form";

const parser = edjsHTML();

export const generateMetadata = async (props: { params: Promise<{ slug: string }> }): Promise<Metadata> => {
	const params = await props.params;
	const result = await executePublicGraphQL(PageGetBySlugDocument, {
		variables: { slug: params.slug },
		revalidate: 60,
	});

	const page = result.ok ? result.data.page : null;

	return {
		title: seoTitle(page?.seoTitle || page?.title || "Page"),
		description: page?.seoDescription || page?.seoTitle || page?.title,
	};
};

export default async function Page(props: { params: Promise<{ slug: string; channel: string }> }) {
	const params = await props.params;
	const result = await executePublicGraphQL(PageGetBySlugDocument, {
		variables: { slug: params.slug },
		revalidate: 60,
	});

	if (!result.ok || !result.data.page) {
		notFound();
	}

	const page = result.data.page;
	const submissionPageTypeSlug =
		process.env.SALEOR_CONTACT_PAGE_TYPE_SLUG?.trim() || CONTACT_SUBMISSION_PAGE_TYPE_SLUG;

	// Contact submissions are records for staff, never storefront pages. Guard
	// against an accidental publish in the Dashboard.
	if (page.pageType.slug === submissionPageTypeSlug) {
		notFound();
	}

	// Blog comments show only under their post, never as pages of their own.
	if (page.pageType.slug === BLOG_COMMENT_PAGE_TYPE_SLUG) {
		notFound();
	}

	// Blog posts have their own route. Temporary redirect: the flag can be removed later.
	if (isBlogPost(page)) {
		redirect(`/${encodeURIComponent(params.channel)}/blogs/${encodeURIComponent(page.slug)}`);
	}

	const showContactForm = isContactFormEnabled(page.metadata);

	const { title, content } = page;

	const contentHtml = content ? parser.parse(JSON.parse(content)) : null;

	return (
		<div className="mx-auto max-w-7xl p-8 pb-16">
			<h1 className="text-3xl font-semibold">{title}</h1>
			{contentHtml && (
				<div className="prose">
					{contentHtml.map((content) => (
						<div key={content} dangerouslySetInnerHTML={{ __html: xss(content) }} />
					))}
				</div>
			)}
			{showContactForm && (
				<section id="contact-form" className="mt-12 max-w-2xl scroll-mt-24 border-t border-border pt-10">
					<h2 className="text-2xl font-semibold">Send us a message</h2>
					<p className="mt-2 text-sm text-muted-foreground">
						All fields are required. We review messages during business hours.
					</p>
					<div className="mt-6">
						<ContactForm />
					</div>
				</section>
			)}
		</div>
	);
}
