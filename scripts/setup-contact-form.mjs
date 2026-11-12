/**
 * Idempotent local/environment setup for the contact form.
 *
 * Ensures:
 *   1. the `contact-submission` page type exists (the Dashboard tab), and
 *   2. the `contact` page has public metadata `contact_form=true`.
 *
 * Requires SALEOR_APP_TOKEN with MANAGE_PAGES and
 * MANAGE_PAGE_TYPES_AND_ATTRIBUTES. Reads NEXT_PUBLIC_SALEOR_API_URL (or
 * SALEOR_API_URL) from the environment, falling back to `.env`.
 */

import { readFileSync } from "node:fs";

const PAGE_TYPE_SLUG = process.env.CONTACT_PAGE_TYPE_SLUG ?? "contact-submission";
const PAGE_TYPE_NAME = process.env.CONTACT_PAGE_TYPE_NAME ?? "Contact submissions";
const CONTACT_PAGE_SLUG = process.env.CONTACT_PAGE_SLUG ?? "contact";

function readEnv(name) {
	if (process.env[name]) return process.env[name].trim();
	try {
		const line = readFileSync(".env", "utf8")
			.split("\n")
			.find((entry) => entry.startsWith(`${name}=`));
		return line
			?.slice(name.length + 1)
			.trim()
			.replace(/^["']|["']$/g, "");
	} catch {
		return undefined;
	}
}

const apiUrl =
	process.env.SALEOR_API_URL ?? readEnv("NEXT_PUBLIC_SALEOR_API_URL") ?? "http://localhost:8000/graphql/";
const token = readEnv("SALEOR_APP_TOKEN");

if (!token) {
	console.error("SALEOR_APP_TOKEN is not set (environment or .env).");
	process.exit(1);
}

async function gql(query, variables = {}) {
	const response = await fetch(apiUrl, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			Authorization: `Bearer ${token}`,
		},
		body: JSON.stringify({ query, variables }),
	});
	const payload = await response.json();
	if (payload.errors?.length) {
		throw new Error(payload.errors.map((error) => error.message).join("; "));
	}
	return payload.data;
}

const pageTypes = await gql(
	`query($slug: String!) { pageTypes(filter: { slugs: [$slug] }, first: 5) { edges { node { id slug name } } } }`,
	{ slug: PAGE_TYPE_SLUG },
);

let pageType = pageTypes.pageTypes?.edges?.[0]?.node;
if (pageType) {
	console.log(`page type ${PAGE_TYPE_SLUG} exists (${pageType.id})`);
} else {
	const created = await gql(
		`mutation($input: PageTypeCreateInput!) {
			pageTypeCreate(input: $input) {
				pageType { id slug name }
				errors { field message code }
			}
		}`,
		{ input: { name: PAGE_TYPE_NAME, slug: PAGE_TYPE_SLUG } },
	);
	const errors = created.pageTypeCreate?.errors ?? [];
	if (errors.length > 0) {
		throw new Error(errors.map((error) => `${error.field}: ${error.message}`).join("; "));
	}
	pageType = created.pageTypeCreate?.pageType;
	console.log(`page type ${PAGE_TYPE_SLUG} created (${pageType.id})`);
}

const pageResult = await gql(
	`query($slug: String!) { page(slug: $slug) { id slug title metadata { key value } } }`,
	{ slug: CONTACT_PAGE_SLUG },
);

const page = pageResult.page;
if (!page) {
	console.error(
		`No page with slug "${CONTACT_PAGE_SLUG}". Run docs/contact-page/sync-contact-page.sh first.`,
	);
	process.exit(1);
}

const alreadyEnabled = page.metadata?.some((item) => item.key === "contact_form" && item.value === "true");

if (alreadyEnabled) {
	console.log(`page ${page.slug} (${page.id}) already has contact_form=true`);
} else {
	const updated = await gql(
		`mutation($id: ID!) {
			updateMetadata(id: $id, input: [{ key: "contact_form", value: "true" }]) {
				errors { field message code }
			}
		}`,
		{ id: page.id },
	);
	const errors = updated.updateMetadata?.errors ?? [];
	if (errors.length > 0) {
		throw new Error(errors.map((error) => `${error.field}: ${error.message}`).join("; "));
	}
	console.log(`page ${page.slug} (${page.id}) set contact_form=true`);
}

console.log("Done. Open the storefront contact page; the form renders on the next request.");
