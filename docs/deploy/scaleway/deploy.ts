// ABOUTME: Creates or updates a Scaleway container using the installed scw CLI.
// ABOUTME: Resolves namespaces safely without building images or deleting resources.
import { spawnSync } from "node:child_process";
import settings from "./config.json" with { type: "json" };
import { resolveConfig, validateConfig } from "./deployment/config.ts";
import {
	type Resource,
	readResource,
	selectResource,
} from "./deployment/resources.ts";

const config = resolveConfig(settings, process.env);

function scw(
	kind: "namespace" | "container",
	command: string,
	...args: string[]
): unknown {
	const result = spawnSync(
		"scw",
		[
			"container",
			kind,
			command,
			...args,
			`region=${config.region}`,
			"-o",
			"json",
		],
		{
			encoding: "utf8",
			stdio: ["ignore", "pipe", "pipe"],
			env: {
				...process.env,
				SCW_DEFAULT_ORGANIZATION_ID: config.organizationId,
				SCW_DEFAULT_PROJECT_ID: config.projectId,
			},
		},
	);
	if (result.error) throw result.error;
	if (result.status !== 0) {
		throw new Error(result.stderr.trim() || `scw ${kind} ${command} failed`);
	}
	return JSON.parse(result.stdout) as unknown;
}

function resolveNamespace(): Resource {
	let namespace: Resource | undefined;
	namespace = config.namespaceId
		? readResource(scw("namespace", "get", config.namespaceId))
		: selectResource(
				scw(
					"namespace",
					"list",
					`project-id=${config.projectId}`,
					`name=${config.namespaceName}`,
				),
				"project_id",
				config.projectId,
				config.namespaceName,
			);
	if (!namespace) {
		namespace = readResource(
			scw(
				"namespace",
				"create",
				`project-id=${config.projectId}`,
				`name=${config.namespaceName}`,
				"--wait",
			),
		);
	}
	if (
		namespace.project_id !== config.projectId ||
		(config.namespaceId && namespace.id !== config.namespaceId)
	) {
		throw new Error("Namespace does not match the configured project and ID");
	}
	return namespace;
}

function deploy(command: "create" | "deploy"): void {
	const namespace = resolveNamespace();
	const existing = selectResource(
		scw(
			"container",
			"list",
			`namespace-id=${namespace.id}`,
			`name=${config.containerName}`,
		),
		"namespace_id",
		namespace.id,
		config.containerName,
	);
	const settings = [
		`image=${config.image}`,
		`privacy=${config.privacy}`,
		`mvcpu-limit=${config.mvCpuLimit}`,
		`memory-limit-bytes=${config.memoryLimitBytes / 1_000_000_000}GB`,
		`port=${config.port}`,
		`min-scale=${config.minScale}`,
		`max-scale=${config.maxScale}`,
		`scaling-option.concurrent-requests-threshold=${config.concurrentRequests}`,
		`timeout=${config.timeoutSeconds}s`,
		`liveness-probe.http.path=${config.healthPath}`,
		"liveness-probe.failure-threshold=3",
		"liveness-probe.interval=30s",
		"liveness-probe.timeout=5s",
	];

	let container = existing;
	if (!container) {
		container = readResource(
			scw(
				"container",
				"create",
				`namespace-id=${namespace.id}`,
				`name=${config.containerName}`,
				...settings,
				"--wait",
			),
		);
	} else if (command === "deploy") {
		scw("container", "update", container.id, ...settings, "--wait");
	} else {
		console.log("Container already exists; create leaves it unchanged.");
	}
	console.log(`Namespace: ${namespace.id}\nContainer: ${container.id}`);
}

function main(): void {
	const command = process.argv[2] ?? "check";
	if (
		process.argv.length > 3 ||
		!["check", "create", "deploy"].includes(command)
	) {
		throw new Error("Usage: node deploy.ts [check|create|deploy]");
	}
	validateConfig(config);
	if (command === "check") {
		console.log("Configuration valid.");
	} else if (command === "create" || command === "deploy") {
		deploy(command);
	}
}

try {
	main();
} catch (error: unknown) {
	console.error(
		`Error: ${error instanceof Error ? error.message : String(error)}`,
	);
	process.exitCode = 1;
}
