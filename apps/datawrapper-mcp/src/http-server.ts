#!/usr/bin/env node
// ABOUTME: Starts the Datawrapper MCP HTTP server.
// ABOUTME: Opens the listener on the configured port and reports its endpoints.

import { createHttpServer } from "./create-http-server.ts";
import { DatawrapperMCPServer } from "./index.ts";

const PORT = process.env.PORT || 3000;

try {
	const server = createHttpServer({
		createMcpServer: () => new DatawrapperMCPServer().server,
		allowedHosts: process.env.MCP_ALLOWED_HOSTS?.split(",")
			.map((host) => host.trim())
			.filter(Boolean),
	});
	server.listen(PORT, () => {
		console.info(`Datawrapper MCP HTTP server running on port ${PORT}`);
		console.info(`MCP endpoint: http://localhost:${PORT}/mcp`);
		console.info(`Health check: http://localhost:${PORT}/health`);
	});
} catch (error) {
	console.error(error);
}
