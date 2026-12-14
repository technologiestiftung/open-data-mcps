// ABOUTME: Validates Scaleway resource responses and selects exact-name matches.
// ABOUTME: Rejects malformed, ambiguous, or out-of-scope lists before creation.
export type Resource = Record<string, unknown> & {
	id: string;
	name: string;
};

export function readResource(value: unknown): Resource {
	if (
		typeof value !== "object" ||
		value === null ||
		Array.isArray(value) ||
		!("id" in value) ||
		typeof value.id !== "string" ||
		!value.id ||
		!("name" in value) ||
		typeof value.name !== "string" ||
		!value.name
	) {
		throw new Error("Invalid resource: expected a nonempty ID and name");
	}
	return value as Resource;
}

export function selectResource(
	value: unknown,
	scopeField: "project_id" | "namespace_id",
	scopeId: string,
	name: string,
): Resource | undefined {
	if (!Array.isArray(value)) throw new Error("Expected a resource list");
	const resources = value.map(readResource);
	if (resources.some((resource) => resource[scopeField] !== scopeId)) {
		throw new Error("Resource list contains out-of-scope entries");
	}
	const matches = resources.filter((resource) => resource.name === name);
	if (matches.length > 1)
		throw new Error(`Ambiguous exact-name matches for ${name}`);
	return matches[0];
}
