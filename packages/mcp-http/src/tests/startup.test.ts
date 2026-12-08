// ABOUTME: Exercises listener startup and environment-based deployment host settings.
// ABOUTME: Verifies the shared entrypoint using real HTTP requests and captured diagnostics.

import { once } from "node:events";
import { request } from "node:http";
import { McpServer } from "@modelcontextprotocol/server";
import { expect, test, vi } from "vitest";
import { startHttpServer } from "../http-server.ts";

test("startup applies the configured port and deployment hostnames", async () => {
	vi.stubEnv("PORT", "0");
	vi.stubEnv("MCP_ALLOWED_HOSTS", " first.example, , second.example ");
	const diagnostics = vi.spyOn(console, "info").mockImplementation(() => {});
	const server = startHttpServer({
		serviceName: "startup-test",
		createMcpServer: () =>
			new McpServer({ name: "startup-test", version: "1.0.0" }),
	});
	try {
		await once(server, "listening");
		const address = server.address();
		if (!address || typeof address === "string")
			throw new Error("Expected a TCP listener");
		const origin = `http://127.0.0.1:${address.port}`;
		const health = await fetch(`${origin}/health`);
		expect(await health.json()).toEqual({
			status: "ok",
			service: "startup-test",
		});
		for (const [host, expectedStatus] of [
			["first.example", 204],
			["second.example:8080", 204],
			["attacker.example", 403],
		] as const) {
			const status = await new Promise<number | undefined>(
				(resolve, reject) => {
					const req = request(
						`${origin}/mcp`,
						{
							method: "OPTIONS",
							headers: {
								host,
								origin: "https://independent.example",
								"access-control-request-method": "POST",
							},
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
			expect(status).toBe(expectedStatus);
		}
		expect(diagnostics.mock.calls).toEqual([
			["startup-test HTTP server running on port 0"],
			["MCP endpoint: http://localhost:0/mcp"],
			["Health check: http://localhost:0/health"],
		]);
	} finally {
		await new Promise<void>((resolve, reject) => {
			server.close((error) => (error ? reject(error) : resolve()));
		});
		diagnostics.mockRestore();
		vi.unstubAllEnvs();
	}
});
