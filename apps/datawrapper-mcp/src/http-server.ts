#!/usr/bin/env node
// ABOUTME: Starts the Datawrapper MCP HTTP server.
// ABOUTME: Supplies the application tools to the shared HTTP listener.

import { startHttpServer } from "@technologiestiftung/mcp-http";
import { DatawrapperMCPServer } from "./index.ts";

try {
	startHttpServer({
		serviceName: "datawrapper-mcp",
		createMcpServer: () => new DatawrapperMCPServer().server,
	});
} catch (error) {
	console.error(error);
}
