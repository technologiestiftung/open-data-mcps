// ABOUTME: Verifies the application's tools through the shared HTTP server.
// ABOUTME: Exercises a real MCP client without calling upstream APIs.

import { withHttpApplication } from "@technologiestiftung/mcp-http/testing";
import { expect, test } from "vitest";
import { BerlinOpenDataApplication } from "../index.ts";

test("the shared HTTP server exposes Berlin tools and discovery prompts", async () => {
	const diagnostics = await withHttpApplication(
		{
			serviceName: "berlin-open-data-mcp",
			createMcpServer: () => {
				const application = new BerlinOpenDataApplication();
				return application.server;
			},
		},
		async (client) => {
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
		},
	);
	expect(diagnostics.errors).toEqual([]);
	expect(diagnostics.info.length).toBeGreaterThan(0);
	for (const call of diagnostics.info)
		expect(call).toEqual([
			expect.stringMatching(
				/^\[LOR Lookup\] Loaded \d+ bezirke and \d+ planungsräume$/,
			),
		]);
});
