// ABOUTME: Exercises modern-only MCP and public browser access over loopback HTTP.
// ABOUTME: Verifies the application with BärGPT's client without upstream API calls.

import { once } from "node:events";
import { request } from "node:http";
import { createMCPClient } from "@ai-sdk/mcp";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { createHttpServer } from "../create-http-server.ts";
import { BerlinOpenDataMCPServer } from "../index.ts";

const server = createHttpServer({
	createMcpServer: () => new BerlinOpenDataMCPServer().server,
	allowedHosts: ["mcp.example"],
});
const protocolVersion = "2026-07-28";
let origin: URL;

beforeAll(async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const listening = once(server, "listening");
	server.listen(0, "127.0.0.1");
	await listening;
	const address = server.address();
	if (!address || typeof address === "string") {
		throw new Error("Expected a TCP listener");
	}
	origin = new URL(`http://127.0.0.1:${address.port}`);
});

afterAll(async () => {
	if (server.listening) {
		await new Promise<void>((resolve, reject) => {
			server.close((error) => (error ? reject(error) : resolve()));
		});
	}
	const diagnostics = vi.mocked(console.error).mock.calls;
	vi.restoreAllMocks();
	for (const call of diagnostics) {
		expect(call).toEqual([
			expect.stringMatching(
				/^\[LOR Lookup\] Loaded \d+ bezirke and \d+ planungsräume$/,
			),
		]);
	}
});

function post(
	method: string,
	params: Record<string, unknown> = {},
	version = protocolVersion,
	headers: Record<string, string> = {},
) {
	return fetch(new URL("/mcp", origin), {
		method: "POST",
		headers: {
			accept: "application/json, text/event-stream",
			"content-type": "application/json",
			"mcp-protocol-version": version,
			"mcp-method": method,
			...(typeof params.name === "string" ? { "mcp-name": params.name } : {}),
			...headers,
		},
		body: JSON.stringify({
			jsonrpc: "2.0",
			id: 1,
			method,
			params: {
				...params,
				_meta: {
					"io.modelcontextprotocol/protocolVersion": version,
					"io.modelcontextprotocol/clientCapabilities": {},
					"io.modelcontextprotocol/clientInfo": {
						name: "http-test",
						version: "1.0.0",
					},
				},
			},
		}),
	});
}

test("discovery advertises only the modern protocol without a session", async () => {
	const response = await post("server/discover");
	expect(response.status).toBe(200);
	expect(response.headers.get("content-type")).toMatch(/^application\/json/);
	expect(response.headers.has("mcp-session-id")).toBe(false);
	expect(await response.json()).toMatchObject({
		jsonrpc: "2.0",
		id: 1,
		result: {
			supportedVersions: [protocolVersion],
			_meta: {
				"io.modelcontextprotocol/serverInfo": {
					name: "berlin-opendata-mcp-server",
				},
			},
		},
	});
});

test("tools/list works on a fresh request without initialization", async () => {
	const response = await post("tools/list");
	expect(response.status).toBe(200);
	expect(response.headers.has("mcp-session-id")).toBe(false);
	expect(await response.json()).toMatchObject({
		result: {
			tools: expect.arrayContaining([
				expect.objectContaining({ name: "search_berlin_datasets" }),
			]),
		},
	});
});

test("BärGPT's client discovers tools and receives application validation results", async () => {
	const client = await createMCPClient({
		transport: { type: "http", url: new URL("/mcp", origin).href },
	});
	try {
		expect(client.initializeResult.protocolVersion).toBe(protocolVersion);
		expect(client.serverInfo.name).toBe("berlin-opendata-mcp-server");
		const tools = await client.tools();
		expect(tools).toHaveProperty("search_berlin_datasets");
		const prompt = await client.getPrompt({
			name: "berlin_data_discovery",
			arguments: { topic: "schools" },
		});
		expect(prompt.messages).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					content: expect.objectContaining({
						type: "text",
						text: expect.stringContaining("schools"),
					}),
				}),
			]),
		);
		const result = await client.callTool({
			name: "search_berlin_datasets",
			arguments: {},
		});
		expect(result.isError).toBe(true);
		expect(result.content).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					type: "text",
					text: expect.stringMatching(/query/),
				}),
			]),
		);
	} finally {
		await client.close();
	}
});

test("unsupported versions return the supported list and modern error code", async () => {
	const response = await post("tools/list", {}, "2099-01-01");
	expect(response.status).toBe(400);
	expect(await response.json()).toMatchObject({
		error: {
			code: -32_022,
			data: { supported: [protocolVersion], requested: "2099-01-01" },
		},
	});
});

test("legacy initialization is rejected rather than negotiated", async () => {
	const response = await fetch(new URL("/mcp", origin), {
		method: "POST",
		headers: {
			accept: "application/json, text/event-stream",
			"content-type": "application/json",
		},
		body: JSON.stringify({
			jsonrpc: "2.0",
			id: 1,
			method: "initialize",
			params: {
				protocolVersion: "2025-11-25",
				capabilities: {},
				clientInfo: { name: "legacy-test", version: "1.0.0" },
			},
		}),
	});
	expect(response.status).toBe(400);
	expect(await response.json()).toMatchObject({
		error: { code: -32_022, data: { supported: [protocolVersion] } },
	});
});

test("malformed and mismatched MCP headers are rejected with CORS headers", async () => {
	const invalidHeaders: Record<string, string>[] = [
		{ "mcp-method": "" },
		{ "mcp-method": "tools/call" },
		{ "mcp-protocol-version": "2025-11-25" },
	];
	for (const headers of invalidHeaders) {
		const response = await post("tools/list", {}, protocolVersion, {
			origin: "https://independent.example",
			...headers,
		});
		expect(response.status).toBe(400);
		expect(response.headers.get("access-control-allow-origin")).toBe("*");
		expect(await response.json()).toMatchObject({ error: { code: -32_020 } });
	}
	const response = await post(
		"tools/call",
		{ name: "search_berlin_datasets", arguments: {} },
		protocolVersion,
		{ "mcp-name": "another-tool" },
	);
	expect(response.status).toBe(400);
	expect(await response.json()).toMatchObject({ error: { code: -32_020 } });
});

test("OPTIONS allows browser MCP POSTs from arbitrary websites without credentials", async () => {
	const headers = [
		"content-type",
		"mcp-protocol-version",
		"mcp-method",
		"mcp-name",
	];
	const response = await fetch(new URL("/mcp", origin), {
		method: "OPTIONS",
		headers: {
			origin: "https://independent.example",
			"access-control-request-method": "POST",
			"access-control-request-headers": headers.join(", "),
		},
	});
	expect(response.status).toBe(204);
	expect(await response.text()).toBe("");
	expect(response.headers.get("access-control-allow-origin")).toBe("*");
	expect(response.headers.get("access-control-allow-methods")).toBe(
		"POST, OPTIONS",
	);
	expect(response.headers.has("access-control-allow-credentials")).toBe(false);
	const allowed = response.headers
		.get("access-control-allow-headers")
		?.toLowerCase()
		.split(/,\s*/);
	expect(allowed).toEqual(expect.arrayContaining(headers));
});

test("browser POST responses permit cross-origin reads", async () => {
	for (const caller of [
		"https://independent.example",
		"https://another.example",
	]) {
		const response = await post("tools/list", {}, protocolVersion, {
			origin: caller,
		});
		expect(response.status).toBe(200);
		expect(response.headers.get("access-control-allow-origin")).toBe("*");
		expect(response.headers.has("access-control-allow-credentials")).toBe(
			false,
		);
		await response.json();
	}
});

test("malformed and opaque browser origins are rejected", async () => {
	for (const caller of ["not-an-origin", "null", "https://example.com/path"]) {
		const response = await post("tools/list", {}, protocolVersion, {
			origin: caller,
		});
		expect(response.status).toBe(403);
		await response.text();
	}
});

test.each([
	{ host: "mcp.example", status: 204 },
	{ host: "attacker.example", status: 403 },
])(
	"preflight validates the destination Host: $host",
	async ({ host, status }) => {
		const statusCode = await new Promise<number | undefined>(
			(resolve, reject) => {
				const req = request(
					new URL("/mcp", origin),
					{
						method: "OPTIONS",
						headers: { host, origin: "https://independent.example" },
					},
					(res) => {
						res.resume();
						res.on("end", () => resolve(res.statusCode));
					},
				);
				req.on("error", reject);
				req.end();
			},
		);
		expect(statusCode).toBe(status);
	},
);

test("health succeeds and MCP rejects GET, DELETE, and PUT", async () => {
	const health = await fetch(new URL("/health", origin));
	expect(health.status).toBe(200);
	expect(await health.json()).toEqual({
		status: "ok",
		service: "berlin-open-data-mcp",
	});
	for (const method of ["GET", "DELETE", "PUT"]) {
		const response = await fetch(new URL("/mcp", origin), { method });
		await response.text();
		expect(response.status).toBe(405);
		expect(response.headers.get("allow")).toBe("POST");
	}
});
