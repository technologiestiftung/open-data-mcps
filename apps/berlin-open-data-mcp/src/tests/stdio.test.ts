// ABOUTME: Exercises Berlin's executable stdio entrypoint with real client processes.
// ABOUTME: Verifies modern discovery, prompt results, legacy rejection, and clean output.

import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { expect, test } from "vitest";

const entrypoint = fileURLToPath(new URL("../index.ts", import.meta.url));
const readiness = "Berlin Open Data MCP Server running on stdio";
const expectedDiagnostics = [
	expect.stringMatching(
		/^\[LOR Lookup\] Loaded \d+ bezirke and \d+ planungsräume$/,
	),
	readiness,
];

test("a real modern client discovers tools and reads prompts over stdio", async () => {
	const transport = new StdioClientTransport({
		command: process.execPath,
		args: [entrypoint],
		stderr: "pipe",
	});
	const client = new Client(
		{ name: "berlin-stdio-test", version: "1.0.0" },
		{ versionNegotiation: { mode: "auto" } },
	);
	const errors: Error[] = [];
	client.onerror = (error) => errors.push(error);
	let diagnostics = "";
	transport.stderr?.on("data", (chunk: Buffer) => {
		diagnostics += chunk.toString();
	});
	try {
		await client.connect(transport);
		expect(client.getServerVersion()).toMatchObject({
			name: "berlin-opendata-mcp-server",
		});
		const { tools } = await client.listTools();
		expect(tools).toHaveLength(12);
		const result = await client.getPrompt({
			name: "berlin_data_discovery",
			arguments: { topic: "schools" },
		});
		expect(result.messages).toEqual([
			expect.objectContaining({
				role: "user",
				content: expect.objectContaining({
					type: "text",
					text: expect.stringContaining("schools"),
				}),
			}),
		]);
	} finally {
		await client.close();
	}
	expect(diagnostics.trim().split("\n")).toEqual(expectedDiagnostics);
	expect(errors).toEqual([]);
});

test("stdio rejects legacy initialization and exits cleanly on EOF", async () => {
	const child = spawn(process.execPath, [entrypoint], { stdio: "pipe" });
	const exited = once(child, "exit");
	const lines = createInterface({ input: child.stdout });
	let diagnostics = "";
	child.stderr.on("data", (chunk: Buffer) => {
		diagnostics += chunk.toString();
	});
	try {
		const response = once(lines, "line", { signal: AbortSignal.timeout(5000) });
		child.stdin.write(
			JSON.stringify({
				jsonrpc: "2.0",
				id: 1,
				method: "initialize",
				params: {
					protocolVersion: "2025-11-25",
					capabilities: {},
					clientInfo: { name: "legacy-test", version: "1.0.0" },
				},
			}) + "\n",
		);
		const [line] = await response;
		expect(JSON.parse(line)).toMatchObject({
			error: { code: -32_022, data: { supported: ["2026-07-28"] } },
		});
		child.stdin.end();
		expect(await exited).toEqual([0, null]);
		expect(diagnostics.trim().split("\n")).toEqual(expectedDiagnostics);
	} finally {
		lines.close();
		if (child.exitCode === null) child.kill();
		await exited;
	}
});
