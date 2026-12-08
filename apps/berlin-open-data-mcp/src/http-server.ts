#!/usr/bin/env node
// ABOUTME: Starts the Berlin Open Data MCP HTTP server.
// ABOUTME: Supplies the application tools to the shared HTTP listener.

import { startHttpServer } from "@technologiestiftung/mcp-http";
import { BerlinOpenDataMCPServer } from "./index.ts";

try {
	startHttpServer({
		serviceName: "berlin-open-data-mcp",
		createMcpServer: () => {
			const application = new BerlinOpenDataMCPServer();
			return application.server;
		},
	});
} catch (error) {
	console.error(error);
}
