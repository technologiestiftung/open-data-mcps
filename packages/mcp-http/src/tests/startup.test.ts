// ABOUTME: Exercises listener startup and public access through deployment hostnames.
// ABOUTME: Verifies the shared entrypoint using real HTTP requests and captured diagnostics.

import { once } from "node:events";
import { request, type IncomingHttpHeaders } from "node:http";
import { McpServer } from "@modelcontextprotocol/server";
import { expect, test, vi } from "vitest";
import { startHttpServer } from "../http-server.ts";

test("startup applies the configured port without requiring hostname configuration", async () => {
	vi.stubEnv("PORT", "0");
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
		const protocolVersion = "2026-07-28";
		const body = JSON.stringify({
			jsonrpc: "2.0",
			id: 1,
			method: "server/discover",
			params: {
				_meta: {
					"io.modelcontextprotocol/protocolVersion": protocolVersion,
					"io.modelcontextprotocol/clientCapabilities": {},
					"io.modelcontextprotocol/clientInfo": {
						name: "startup-test",
						version: "1.0.0",
					},
				},
			},
		});
		for (const host of [
			"generated.onrender.com",
			"generated.vercel.app",
			"generated.scw.cloud",
			"custom.example:8443",
		]) {
			for (const method of ["OPTIONS", "POST"]) {
				const response = await new Promise<{
					status: number | undefined;
					headers: IncomingHttpHeaders;
					body: string;
				}>((resolve, reject) => {
					const req = request(
						`${origin}/mcp`,
						{
							method,
							headers: {
								host,
								origin: "https://independent.example",
								accept: "application/json, text/event-stream",
								"content-type": "application/json",
								"mcp-protocol-version": protocolVersion,
								"mcp-method": "server/discover",
								"access-control-request-method": "POST",
							},
						},
						(res) => {
							let result = "";
							res.setEncoding("utf8");
							res.on("data", (chunk: string) => {
								result += chunk;
							});
							res.on("error", reject);
							res.on("end", () =>
								resolve({
									status: res.statusCode,
									headers: res.headers,
									body: result,
								}),
							);
						},
					);
					req.on("error", reject);
					req.end(method === "POST" ? body : undefined);
				});
				expect(response.status, `${method} ${host}`).toBe(
					method === "POST" ? 200 : 204,
				);
				expect(response.headers["access-control-allow-origin"]).toBe("*");
				expect(
					response.headers["access-control-allow-credentials"],
				).toBeUndefined();
				if (method === "POST") {
					expect(JSON.parse(response.body)).toMatchObject({
						result: {
							_meta: {
								"io.modelcontextprotocol/serverInfo": { name: "startup-test" },
							},
						},
					});
				} else {
					expect(response.body).toBe("");
				}
			}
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
