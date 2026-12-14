// ABOUTME: Verifies the application's tools through the shared HTTP server.
// ABOUTME: Exercises a real MCP client without calling upstream APIs.

import { withHttpApplication } from "@technologiestiftung/mcp-http/testing";
import { expect, test } from "vitest";
import { DatawrapperApplication } from "../index.ts";

test("the shared HTTP server exposes Datawrapper tools and per-call key validation", async () => {
	const diagnostics = await withHttpApplication(
		{
			serviceName: "datawrapper-mcp",
			createMcpServer: () => {
				const application = new DatawrapperApplication();
				return application.server;
			},
		},
		async (client) => {
			expect(client.serverInfo.name).toBe("datawrapper-mcp");
			const tools = await client.tools();
			expect(tools).toHaveProperty("get_visualization");

			const result = await client.callTool({
				name: "get_visualization",
				arguments: {},
			});
			expect(result.isError).toBe(true);
			expect(result.content).toEqual(
				expect.arrayContaining([
					expect.objectContaining({
						type: "text",
						text: expect.stringMatching(/api_key/),
					}),
				]),
			);
		},
	);
	expect(diagnostics.errors).toEqual([]);
	expect(diagnostics.info.length).toBeGreaterThan(0);
	for (const call of diagnostics.info)
		expect(call).toEqual([
			"BasemapMatcher: Loaded LOR data with 12 Bezirke, 541 Planungsräume",
		]);
});
