// ABOUTME: Resolves and validates non-secret deployment settings.
// ABOUTME: Rejects incomplete targets and invalid limits before cloud commands run.
import type config from "../config.json";
export type Config = typeof config;

export function resolveConfig(
	settings: Config,
	environment: Record<string, string | undefined>,
): Config {
	return {
		...settings,
		organizationId:
			environment.SCW_DEFAULT_ORGANIZATION_ID ?? settings.organizationId,
		projectId: environment.SCW_DEFAULT_PROJECT_ID ?? settings.projectId,
		region: environment.SCW_DEFAULT_REGION ?? settings.region,
	};
}

export function validateConfig(settings: Config): void {
	for (const field of [
		"organizationId",
		"projectId",
		"region",
		"containerName",
		"image",
		"privacy",
		"healthPath",
	] as const) {
		if (typeof settings[field] !== "string" || !settings[field].trim()) {
			throw new Error(`Set ${field} in the deployment configuration`);
		}
	}
	for (const field of ["namespaceId", "namespaceName"] as const) {
		if (typeof settings[field] !== "string") {
			throw new Error(`${field} must be a string`);
		}
	}
	if (!settings.namespaceId && !settings.namespaceName.trim()) {
		throw new Error("Set namespaceId or namespaceName");
	}

	const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
	for (const field of ["organizationId", "projectId", "namespaceId"] as const) {
		if (field === "namespaceId" && !settings[field]) continue;
		if (!uuid.test(settings[field])) throw new Error(`${field} must be a UUID`);
	}
	if (!["fr-par", "nl-ams", "pl-waw", "it-mil"].includes(settings.region)) {
		throw new Error("region is not supported by this CLI");
	}
	if (!["public", "private"].includes(settings.privacy)) {
		throw new Error("privacy must be public or private");
	}
	if (!settings.healthPath.startsWith("/")) {
		throw new Error("healthPath must start with /");
	}

	for (const field of [
		"mvCpuLimit",
		"memoryLimitBytes",
		"port",
		"minScale",
		"maxScale",
		"concurrentRequests",
		"timeoutSeconds",
	] as const) {
		const value = settings[field];
		if (!Number.isSafeInteger(value) || value < 0) {
			throw new Error(`${field} must be a nonnegative safe integer`);
		}
		if (field !== "minScale" && value === 0) {
			throw new Error(`${field} must be positive`);
		}
	}
	if (settings.minScale > settings.maxScale) {
		throw new Error("minScale must not exceed maxScale");
	}
	if (settings.port > 65535) throw new Error("port must not exceed 65535");
}
