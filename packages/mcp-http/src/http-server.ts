// ABOUTME: Serves modern-only MCP over stateless HTTP with public browser access.
// ABOUTME: Handles preflight, validates origins and hosts, and exposes health checks.

import express from "express";
import { createServer } from "node:http";
import { hostHeaderValidation } from "@modelcontextprotocol/express";
import { toNodeHandler } from "@modelcontextprotocol/node";
import {
	createMcpHandler,
	localhostAllowedHostnames,
	type McpServer,
} from "@modelcontextprotocol/server";

export function createHttpServer({
	serviceName,
	createMcpServer,
	allowedHosts = [],
}: {
	serviceName: string;
	createMcpServer: () => McpServer;
	allowedHosts?: string[];
}) {
	const handler = createMcpHandler(createMcpServer, {
		legacy: "reject",
	});
	const nodeHandler = toNodeHandler(handler);
	const app = express();

	app.use("/mcp", (req, res, next) => {
		const origin = req.headers.origin;
		if (origin !== undefined) {
			const parsed = URL.canParse(origin) ? new URL(origin) : undefined;
			if (
				!parsed ||
				!["http:", "https:"].includes(parsed.protocol) ||
				parsed.origin !== origin
			) {
				res.status(403).json({ error: "Invalid Origin" });
				return;
			}
		}

		// Public data and explicit per-call API keys do not use browser credentials.
		res.setHeader("Access-Control-Allow-Origin", "*");
		res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
		res.setHeader(
			"Access-Control-Allow-Headers",
			"Content-Type, MCP-Protocol-Version, Mcp-Method, Mcp-Name",
		);
		res.setHeader(
			"Access-Control-Expose-Headers",
			"MCP-Protocol-Version, Allow",
		);
		next();
	});
	app.use(
		"/mcp",
		hostHeaderValidation([...localhostAllowedHostnames(), ...allowedHosts]),
	);
	app.options("/mcp", (_req, res) => {
		res.status(204).end();
	});
	app.use(express.json());

	// Health check endpoint
	app.get("/health", (_req, res) => {
		res.json({ status: "ok", service: serviceName });
	});

	// MCP endpoint
	app.all("/mcp", async (req, res) => {
		try {
			await nodeHandler(req, res, req.body);
		} catch (error) {
			console.error("Error handling MCP request:", error);
			if (!res.headersSent) {
				res.status(500).json({
					jsonrpc: "2.0",
					error: { code: -32_603, message: "Internal server error" },
					id: null,
				});
			} else if (!res.writableEnded && !res.destroyed) {
				res.destroy();
			}
		}
	});

	const server = createServer(app);
	server.once("close", () => void handler.close());
	return server;
}

export function startHttpServer({
	serviceName,
	createMcpServer,
}: {
	serviceName: string;
	createMcpServer: () => McpServer;
}) {
	const port = process.env.PORT || 3000;
	const server = createHttpServer({
		serviceName,
		createMcpServer,
		allowedHosts: process.env.MCP_ALLOWED_HOSTS?.split(",")
			.map((host) => host.trim())
			.filter(Boolean),
	});
	server.listen(port, () => {
		console.info(`${serviceName} HTTP server running on port ${port}`);
		console.info(`MCP endpoint: http://localhost:${port}/mcp`);
		console.info(`Health check: http://localhost:${port}/health`);
	});
	return server;
}
