// ABOUTME: Exercises Datawrapper's stateless MCP transport over loopback HTTP.
// ABOUTME: Verifies SDK discovery and the public HTTP responses without upstream calls.

import { once } from 'node:events';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createHttpServer } from '../create-http-server.ts';
import { DatawrapperMCPServer } from '../index.ts';

const server = createHttpServer({
  createMcpServer: () => new DatawrapperMCPServer(),
});
let origin: URL;

beforeAll(async () => {
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await listening;
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Expected a TCP listener');
  }
  origin = new URL(`http://127.0.0.1:${address.port}`);
});

afterAll(async () => {
  if (!server.listening) return;
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

test('an SDK client initializes without a session ID and can discover tools', async () => {
  const client = new Client({
    name: 'datawrapper-http-test',
    version: '1.0.0',
  });
  const transport = new StreamableHTTPClientTransport(new URL('/mcp', origin));

  try {
    await client.connect(transport);
    expect(transport.sessionId).toBeUndefined();
    expect(client.getServerVersion()).toMatchObject({
      name: 'datawrapper-mcp',
      version: expect.any(String),
    });
    const { tools } = await client.listTools();
    expect(tools.length).toBeGreaterThan(0);
    await expect(client.ping()).resolves.toEqual({});
  } finally {
    await client.close();
  }
});

test('initialization returns JSON without an MCP session header', async () => {
  const response = await fetch(new URL('/mcp', origin), {
    method: 'POST',
    headers: {
      accept: 'application/json, text/event-stream',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'datawrapper-http-test', version: '1.0.0' },
      },
    }),
  });

  const body: unknown = await response.json();
  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toMatch(/^application\/json/);
  expect(response.headers.has('mcp-session-id')).toBe(false);
  expect(body).toMatchObject({ jsonrpc: '2.0', id: 1, result: {} });
});

test('health succeeds and MCP rejects GET, DELETE, and PUT', async () => {
  const health = await fetch(new URL('/health', origin));
  expect(health.status).toBe(200);
  expect(await health.json()).toEqual({
    status: 'ok',
    service: 'datawrapper-mcp',
  });

  for (const method of ['GET', 'DELETE', 'PUT']) {
    const response = await fetch(new URL('/mcp', origin), { method });
    await response.json();
    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('POST');
  }
});
