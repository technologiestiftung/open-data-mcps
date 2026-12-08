#!/usr/bin/env node
// ABOUTME: Starts the Datawrapper MCP HTTP server.
// ABOUTME: Supplies the application tools to the shared HTTP listener.

import { startHttpServer } from "@technologiestiftung/mcp-http";
import { DatawrapperApplication } from "./index.ts";

try {
	startHttpServer({
		serviceName: "datawrapper-mcp",
		createMcpServer: () => {
			const application = new DatawrapperApplication();
			return application.server;
		},
	});
} catch (error) {
	console.error(error);
}
