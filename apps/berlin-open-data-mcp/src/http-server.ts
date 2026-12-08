#!/usr/bin/env node
// ABOUTME: Starts the Berlin Open Data MCP HTTP server.
// ABOUTME: Opens the listener on the configured port and reports its endpoints.

import { createHttpServer } from "./create-http-server.ts";
import { BerlinOpenDataMCPServer } from "./index.ts";

const PORT = process.env.PORT || 3000;

try {
	const server = createHttpServer({
		createMcpServer: () => new BerlinOpenDataMCPServer().server,
		allowedHosts: process.env.MCP_ALLOWED_HOSTS?.split(",")
			.map((host) => host.trim())
			.filter(Boolean),
	});
	server.listen(PORT, () => {
		console.info(`Berlin Open Data MCP HTTP server running on port ${PORT}`);
		console.info(`MCP endpoint: http://localhost:${PORT}/mcp`);
		console.info(`Health check: http://localhost:${PORT}/health`);
	});
} catch (error) {
	console.error(error);
}
