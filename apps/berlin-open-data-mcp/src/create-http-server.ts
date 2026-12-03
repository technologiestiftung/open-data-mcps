// ABOUTME: Creates the Berlin Open Data MCP server for Streamable HTTP.
// ABOUTME: Registers the MCP and health routes without opening a listening socket.

import express from 'express';
import { createServer } from 'node:http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';

export function createHttpServer({
  createMcpServer,
}: {
  createMcpServer: () => {
    connect(transport: StreamableHTTPServerTransport): Promise<void>;
  };
}) {
  const app = express();
  app.use(express.json());

  // Health check endpoint
  app.get('/health', (req, res) => {
    res.json({ status: 'ok', service: 'berlin-open-data-mcp' });
  });

  // MCP endpoint
  app.all('/mcp', async (req, res) => {
    console.log(`Received ${req.method} request to /mcp`);

    if (req.method === 'GET') {
      res.setHeader('Allow', 'POST');
      res.status(405).json({
        jsonrpc: '2.0',
        error: {
          code: -32_000,
          message:
            'Method Not Allowed: SSE streams not supported. Use POST HTTP transport.',
        },
        id: null,
      });
      return;
    }

    try {
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST');

        res.status(405).json({
          jsonrpc: '2.0',
          error: {
            code: -32_000,
            message: 'Method Not Allowed: use POST HTTP transport.',
          },
          id: null,
        });
        return;
      }

      const newTransport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });

      let cleanupStarted = false;
      const cleanUpHandler = () => {
        if (cleanupStarted) return;
        cleanupStarted = true;
        void newTransport.close().catch((error: unknown) => {
          console.error('Error closing MCP transport:', error);
        });
      };
      res.once('finish', cleanUpHandler);
      res.once('close', cleanUpHandler);

      const mcpServer = createMcpServer();
      await mcpServer.connect(newTransport);
      await newTransport.handleRequest(req, res, req.body);
    } catch (error) {
      console.error('Error handling MCP request:', error);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: '2.0',
          error: { code: -32_603, message: 'Internal server error' },
          id: null,
        });
      } else if (!res.writableEnded && !res.destroyed) {
        res.destroy();
      }
    }
  });

  return createServer(app);
}
