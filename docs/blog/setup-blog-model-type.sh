#!/usr/bin/env bash
#
# Create the "Blog" model type (Saleor page type) and its optional attributes,
# plus the "Blog comments" model type that stores reader comments.
#
#   ./setup-blog-model-type.sh
#
# Idempotent: existing attributes and page types are reused, and only missing
# attribute assignments are added. Nothing is deleted or renamed.
#
# Requires:
#   SALEOR_BLOG_API    Saleor GraphQL URL (dev, staging, prod, ...)
#   SALEOR_BLOG_TOKEN  staff/app token with MANAGE_PAGE_TYPES_AND_ATTRIBUTES
#
# The slugs below must match src/lib/blog.ts and src/lib/blog-comments.ts (the
# *_PAGE_TYPE_SLUG and *_ATTRIBUTE_SLUG constants).

set -euo pipefail

: "${SALEOR_BLOG_API:?Set SALEOR_BLOG_API to the Saleor GraphQL URL}"
: "${SALEOR_BLOG_TOKEN:?Set SALEOR_BLOG_TOKEN to a token with MANAGE_PAGE_TYPES_AND_ATTRIBUTES}"

case "$SALEOR_BLOG_API" in
	http://* | https://*) ;;
	*)
		echo "SALEOR_BLOG_API must start with http:// or https:// (got: $SALEOR_BLOG_API)" >&2
		exit 1
		;;
esac

PAGE_TYPE_SLUG="blog"
PAGE_TYPE_NAME="Blog"
COMMENT_TYPE_SLUG="blog-comment"
COMMENT_TYPE_NAME="Blog comments"

gql() {
	curl -sS "$SALEOR_BLOG_API" \
		-H "Authorization: Bearer $SALEOR_BLOG_TOKEN" \
		-H "Content-Type: application/json" \
		-d @-
}

# Run a request; stop on GraphQL errors or on any mutation `errors` entry.
run() {
	local response
	response=$(printf '%s' "$1" | gql)
	if ! jq -e '
		((.errors // []) | length) == 0
		and .data != null
		and ([.data | .. | objects | .errors? // empty | .[]] | length) == 0
	' >/dev/null 2>&1 <<<"$response"; then
		echo "Request failed:" >&2
		jq . <<<"$response" >&2 2>/dev/null || printf '%s\n' "$response" >&2
		return 1
	fi
	printf '%s' "$response"
}

# Print the id of the attribute with this slug, creating it if needed.
# Optional 4th argument: JSON merged into the create input (for example
# '{"valueRequired": true}').
ensure_attribute() {
	local slug="$1" name="$2" input_type="$3" extra="${4:-"{}"}" response id

	response=$(run "$(jq -n --arg slug "$slug" '{
		query: "query BlogAttribute($slug: String!) { attribute(slug: $slug) { id inputType type } }",
		variables: { slug: $slug }
	}')")

	id=$(jq -r '.data.attribute.id // empty' <<<"$response")
	if [[ -n "$id" ]]; then
		if [[ "$(jq -r '.data.attribute.type' <<<"$response")" != "PAGE_TYPE" ]]; then
			echo "Attribute \"$slug\" exists but is not a page attribute. Rename it and re-run." >&2
			return 1
		fi
		if [[ "$(jq -r '.data.attribute.inputType' <<<"$response")" != "$input_type" ]]; then
			echo "Attribute \"$slug\" exists with input type $(jq -r '.data.attribute.inputType' <<<"$response"), expected $input_type." >&2
			return 1
		fi
		echo "  attribute $slug exists ($id)" >&2
		printf '%s\n' "$id"
		return 0
	fi

	response=$(run "$(jq -n --arg slug "$slug" --arg name "$name" --arg inputType "$input_type" --argjson extra "$extra" '{
		query: "mutation CreateBlogAttribute($input: AttributeCreateInput!) { attributeCreate(input: $input) { attribute { id slug } errors { field message code } } }",
		variables: { input: ({
			slug: $slug,
			name: $name,
			type: "PAGE_TYPE",
			inputType: $inputType,
			valueRequired: false,
			visibleInStorefront: true
		} + $extra) }
	}')")

	id=$(jq -r '.data.attributeCreate.attribute.id // empty' <<<"$response")
	[[ -n "$id" ]] || { echo "attributeCreate returned no id for $slug" >&2; return 1; }
	echo "  attribute $slug created ($id)" >&2
	printf '%s\n' "$id"
}

# Print the id of the page type with this slug, creating it with the given
# attributes if needed; on an existing type, assign any missing attributes.
ensure_page_type() {
	local slug="$1" name="$2" response id missing
	shift 2
	local wanted
	wanted=$(printf '%s\n' "$@" | jq -R . | jq -s .)

	response=$(run "$(jq -n --arg slug "$slug" '{
		query: "query BlogPageType($slug: String!) { pageTypes(first: 1, filter: { slugs: [$slug] }) { edges { node { id attributes { id } } } } }",
		variables: { slug: $slug }
	}')")

	id=$(jq -r '.data.pageTypes.edges[0].node.id // empty' <<<"$response")

	if [[ -z "$id" ]]; then
		response=$(run "$(jq -n --arg slug "$slug" --arg name "$name" --argjson attrs "$wanted" '{
			query: "mutation CreateBlogPageType($input: PageTypeCreateInput!) { pageTypeCreate(input: $input) { pageType { id slug } errors { field message code } } }",
			variables: { input: { name: $name, slug: $slug, addAttributes: $attrs } }
		}')")
		id=$(jq -r '.data.pageTypeCreate.pageType.id' <<<"$response")
		echo "pageTypeCreate $slug ($id)" >&2
	else
		echo "page type $slug exists ($id)" >&2
		missing=$(jq -c --argjson wanted "$wanted" \
			'[.data.pageTypes.edges[0].node.attributes[].id] as $have | $wanted - $have' <<<"$response")
		if [[ "$missing" != "[]" ]]; then
			run "$(jq -n --arg id "$id" --argjson attrs "$missing" '{
				query: "mutation AssignBlogAttributes($id: ID!, $attrs: [ID!]!) { pageAttributeAssign(pageTypeId: $id, attributeIds: $attrs) { pageType { id } errors { field message code } } }",
				variables: { id: $id, attrs: $attrs }
			}')" >/dev/null
			echo "  assigned missing attributes: $missing" >&2
		fi
	fi
	printf '%s\n' "$id"
}

echo "Setting up the Blog model types"
echo "  API: $SALEOR_BLOG_API"

COVER_ID=$(ensure_attribute "blog-cover-image" "Cover image" "FILE")
AUTHOR_ID=$(ensure_attribute "blog-author" "Author" "PLAIN_TEXT")
PAGE_TYPE_ID=$(ensure_page_type "$PAGE_TYPE_SLUG" "$PAGE_TYPE_NAME" "$COVER_ID" "$AUTHOR_ID")

# Comments: a required link to the post (Blog pages only), the public name,
# and an optional reply that staff write in the Dashboard.
COMMENT_POST_ID=$(ensure_attribute "blog-comment-post" "Comment on post" "REFERENCE" \
	"$(jq -n --arg blog "$PAGE_TYPE_ID" '{entityType: "PAGE", referenceTypes: [$blog], valueRequired: true}')")
COMMENT_NAME_ID=$(ensure_attribute "blog-comment-name" "Commenter name" "PLAIN_TEXT" '{"valueRequired": true}')
COMMENT_REPLY_ID=$(ensure_attribute "blog-comment-reply" "Store reply" "PLAIN_TEXT")
ensure_page_type "$COMMENT_TYPE_SLUG" "$COMMENT_TYPE_NAME" \
	"$COMMENT_POST_ID" "$COMMENT_NAME_ID" "$COMMENT_REPLY_ID" >/dev/null

echo "Done. In the Dashboard, create a model and pick the \"$PAGE_TYPE_NAME\" type."
echo "Reader comments appear under Models, \"$COMMENT_TYPE_NAME\" type."
