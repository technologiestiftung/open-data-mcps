// ABOUTME: Verifies the application's tools through the shared HTTP server.
// ABOUTME: Exercises BärGPT's real client without calling upstream APIs.

import { once } from "node:events";
import { createMCPClient } from "@ai-sdk/mcp";
import { createHttpServer } from "@technologiestiftung/mcp-http";
import { expect, test, vi } from "vitest";
import { BerlinOpenDataApplication } from "../index.ts";

test("the shared HTTP server exposes Berlin tools and discovery prompts", async () => {
	const diagnostics = vi.spyOn(console, "error").mockImplementation(() => {});
	const server = createHttpServer({
		serviceName: "berlin-open-data-mcp",
		createMcpServer: () => {
			const application = new BerlinOpenDataApplication();
			return application.server;
		},
	});
	try {
		const listening = once(server, "listening");
		server.listen(0, "127.0.0.1");
		await listening;
		const address = server.address();
		if (!address || typeof address === "string")
			throw new Error("Expected a TCP listener");
		const url = `http://127.0.0.1:${address.port}`;
		const health = await fetch(`${url}/health`);
		expect(await health.json()).toEqual({
			status: "ok",
			service: "berlin-open-data-mcp",
		});
		const client = await createMCPClient({
			transport: { type: "http", url: `${url}/mcp` },
		});
		try {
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
	} finally {
		await new Promise<void>((resolve, reject) => {
			server.close((error) => (error ? reject(error) : resolve()));
		});
		const calls = diagnostics.mock.calls;
		diagnostics.mockRestore();
		for (const call of calls)
			expect(call).toEqual([
				expect.stringMatching(
					/^\[LOR Lookup\] Loaded \d+ bezirke and \d+ planungsräume$/,
				),
			]);
	}
});
