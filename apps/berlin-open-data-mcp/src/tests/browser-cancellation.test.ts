// ABOUTME: Exercises Berlin tool cancellation over real MCP HTTP and Chrome.
// ABOUTME: Controls browser navigation and file transfers with a loopback dataset server.

import { once } from "node:events";
import { createServer, type Server, type ServerResponse } from "node:http";
import { createHttpServer } from "@technologiestiftung/mcp-http";
import puppeteer from "puppeteer";
import { expect, test, vi } from "vitest";
import { BerlinOpenDataAPI } from "../berlin-api.ts";
import { BrowserFetcher } from "../browser-fetcher.ts";
import { DataFetcher } from "../data-fetcher.ts";
import { BerlinOpenDataApplication } from "../index.ts";

async function listen(server: Server) {
	const listening = once(server, "listening");
	server.listen(0, "127.0.0.1");
	await listening;
	const address = server.address();
	if (!address || typeof address === "string") throw new Error("Expected TCP");
	return `http://127.0.0.1:${address.port}`;
}

const browserPath = "/statistik-berlin-brandenburg.de";
const csv = "id,value\n1,ok\n";
const protocol = "2026-07-28";
const busyMessage = "Browser downloads are busy. Retry shortly.";

async function fixture() {
	const launches = vi.spyOn(puppeteer, "launch");
	const fetches = vi.spyOn(DataFetcher.prototype, "fetchResource");
	const info = vi.spyOn(console, "info").mockImplementation(() => {});
	const errors = vi.spyOn(console, "error").mockImplementation(() => {});
	const warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
	let navigation: ServerResponse | undefined;
	let transfer: ServerResponse | undefined;
	let closing = false;
	const visits: string[] = [];
	const calls: { controller: AbortController; result: Promise<unknown> }[] = [];
	const page = (response: ServerResponse, id: string) => {
		response.writeHead(200, { "content-type": "text/html" });
		response.end(`<script>fetch("/files/${id}.csv")</script>`);
	};
	const upstream = createServer((request, response) => {
		const url = new URL(request.url ?? "/", origin);
		if (url.pathname === "/api/3/action/package_show") {
			const id = url.searchParams.get("id");
			response.writeHead(200, { "content-type": "application/json" });
			response.end(
				JSON.stringify({
					success: true,
					result: {
						title: id,
						resources: [
							{
								id,
								name: id,
								url: `${origin}${browserPath}/${id}`,
								format: "CSV",
							},
						],
					},
				}),
			);
			return;
		}
		if (url.pathname.startsWith("/files/")) {
			response.writeHead(200, { "content-type": "text/csv" });
			if (
				!closing &&
				url.pathname === "/files/transfer.csv" &&
				!request.headers["user-agent"]?.includes("Chrome/")
			) {
				transfer = response;
				response.write("id,value\n");
				return;
			}
			response.end(csv);
			return;
		}
		if (url.pathname.startsWith(`${browserPath}/`)) {
			const id = url.pathname.slice(browserPath.length + 1);
			visits.push(id);
			if (
				!closing &&
				id === "held" &&
				request.headers["sec-fetch-mode"] === "navigate"
			) {
				navigation = response;
				return;
			}
			page(response, id);
			return;
		}
		response.writeHead(404).end();
	});
	const origin = await listen(upstream);
	const api = new BerlinOpenDataAPI((input, init) => {
		const url = new URL(String(input));
		return fetch(new URL(url.pathname + url.search, origin), init);
	});
	const mcp = createHttpServer({
		serviceName: "berlin-browser-cancellation-test",
		createMcpServer: () => new BerlinOpenDataApplication({ api }).server,
	});
	const endpoint = `${await listen(mcp)}/mcp`;

	return {
		origin,
		launches,
		visits,
		waitForNavigation: () =>
			vi.waitFor(() => expect(navigation).toBeDefined(), 5000),
		waitForTransfer: () =>
			vi.waitFor(() => expect(transfer).toBeDefined(), 5000),
		waitForNavigationClose: () =>
			vi.waitFor(() => expect(navigation?.destroyed).toBe(true)),
		waitForTransferClose: () =>
			vi.waitFor(() => expect(transfer?.destroyed).toBe(true)),
		releaseNavigation() {
			if (!navigation) throw new Error("Expected a held navigation");
			page(navigation, "held");
		},
		call(id: string, name = "fetch_dataset_data") {
			const controller = new AbortController();
			const result = (async () => {
				const response = await fetch(endpoint, {
					method: "POST",
					signal: controller.signal,
					headers: {
						accept: "application/json, text/event-stream",
						"content-type": "application/json",
						"mcp-protocol-version": protocol,
						"mcp-method": "tools/call",
						"mcp-name": name,
					},
					body: JSON.stringify({
						jsonrpc: "2.0",
						id,
						method: "tools/call",
						params: {
							name,
							arguments: { dataset_id: id, metrics: [{ op: "count" }] },
							_meta: {
								"io.modelcontextprotocol/protocolVersion": protocol,
								"io.modelcontextprotocol/clientCapabilities": {},
								"io.modelcontextprotocol/clientInfo": {
									name: "berlin-test",
									version: "1",
								},
							},
						},
					}),
				});
				return response.json();
			})();
			void result.catch(() => {});
			calls.push({ controller, result });
			return { disconnect: () => controller.abort(), result };
		},
		async resourceCall(id: string) {
			const url = `${origin}${browserPath}/${id}`;
			const index = await vi.waitFor(() => {
				const index = fetches.mock.calls.findIndex(
					([requested]) => requested === url,
				);
				expect(index, `resource call for ${id}`).toBeGreaterThanOrEqual(0);
				return index;
			});
			return {
				signal: fetches.mock.calls[index]?.[2]?.signal,
				result: fetches.mock.results[index]?.value,
			};
		},
		async close() {
			closing = true;
			for (const { controller } of calls) controller.abort();
			if (navigation && !navigation.writableEnded && !navigation.destroyed)
				page(navigation, "held");
			if (transfer && !transfer.writableEnded && !transfer.destroyed)
				transfer.end("1,ok\n");
			await Promise.allSettled([
				...calls.map(({ result }) => result),
				...fetches.mock.results.map(({ value }) => value),
			]);
			await Promise.all(
				[mcp, upstream].map(async (server) => {
					const closed = once(server, "close");
					server.close();
					server.closeAllConnections();
					await closed;
				}),
			);
			const diagnostics = [...errors.mock.calls, ...warnings.mock.calls];
			launches.mockRestore();
			fetches.mockRestore();
			info.mockRestore();
			errors.mockRestore();
			warnings.mockRestore();
			expect(diagnostics).toEqual([]);
		},
	};
}

function toolText(
	text: string | ReturnType<typeof expect.stringContaining>,
	isError = false,
) {
	return {
		result: {
			content: [{ type: "text", text }],
			...(isError ? { isError } : {}),
		},
	};
}

async function expectCancelled(call: {
	signal?: AbortSignal;
	result?: Promise<unknown>;
}) {
	expect(call.signal).toBeInstanceOf(AbortSignal);
	await vi.waitFor(() => expect(call.signal?.aborted).toBe(true));
	await expect(call.result).rejects.toBe(call.signal?.reason);
}

test("an already cancelled download never launches Chrome", async () => {
	const app = await fixture();
	try {
		const reason = new Error("Cancelled before admission");
		await expect(
			new BrowserFetcher().fetchWithBrowser(
				`${app.origin}${browserPath}/abandoned`,
				AbortSignal.abort(reason),
			),
		).rejects.toBe(reason);
		expect(app.launches).not.toHaveBeenCalled();
		await expect(app.call("successor").result).resolves.toMatchObject(
			toolText(expect.stringContaining('"value": "ok"')),
		);
		expect(app.visits).toEqual(["successor"]);
	} finally {
		await app.close();
	}
}, 15_000);

test("disconnecting a queued tool call frees only the waiting slot", async () => {
	const app = await fixture();
	try {
		const active = app.call("held");
		await app.waitForNavigation();
		const waiting = app.call("abandoned", "aggregate_dataset");
		const waitingResource = await app.resourceCall("abandoned");
		await expect(app.call("busy").result).resolves.toMatchObject(
			toolText(expect.stringContaining(busyMessage), true),
		);

		waiting.disconnect();
		await expect(waiting.result).rejects.toHaveProperty("name", "AbortError");
		await expectCancelled(waitingResource);
		const successor = app.call("successor", "aggregate_dataset");
		await app.resourceCall("successor");
		expect(app.launches).toHaveBeenCalledTimes(1);
		app.releaseNavigation();
		await expect(active.result).resolves.toMatchObject(
			toolText(expect.stringContaining('"value": "ok"')),
		);
		await expect(successor.result).resolves.toMatchObject(
			toolText(expect.stringContaining('"count_rows": 1')),
		);
		expect(app.visits).toEqual(["held", "successor"]);
	} finally {
		await app.close();
	}
}, 15_000);

test("disconnecting an active tool call closes Chrome before admitting its successor", async ({
	annotate,
}) => {
	const app = await fixture();
	try {
		const active = app.call("held");
		await app.waitForNavigation();
		const activeResource = await app.resourceCall("held");
		const browser = await app.launches.mock.results[0]?.value;
		const chrome = browser?.process();
		if (!chrome) throw new Error("Expected a real Chrome process");
		let launchesAtExit: number | undefined;
		chrome.once("exit", () => {
			launchesAtExit = app.launches.mock.calls.length;
		});
		const successor = app.call("successor", "aggregate_dataset");
		await app.resourceCall("successor");

		active.disconnect();
		await expect(active.result).rejects.toHaveProperty("name", "AbortError");
		await expectCancelled(activeResource);
		await app.waitForNavigationClose();
		expect(launchesAtExit).toBe(1);
		await expect(successor.result).resolves.toMatchObject(
			toolText(expect.stringContaining('"count_rows": 1')),
		);
		await expect(app.call("fresh").result).resolves.toMatchObject(
			toolText(expect.stringContaining('"value": "ok"')),
		);
		expect(app.visits).toEqual(["held", "successor", "fresh"]);
		await annotate(
			`Node PID ${process.pid}: MCP signal aborted and Chrome PID ${chrome.pid} exited before the successor launched`,
		);
	} finally {
		await app.close();
	}
}, 15_000);

test("disconnecting during the captured file transfer cancels the HTTP body without fallback", async () => {
	const app = await fixture();
	try {
		const active = app.call("transfer", "aggregate_dataset");
		await app.waitForTransfer();
		const activeResource = await app.resourceCall("transfer");
		active.disconnect();
		await expect(active.result).rejects.toHaveProperty("name", "AbortError");
		await expectCancelled(activeResource);
		await app.waitForTransferClose();
		await expect(app.call("successor").result).resolves.toMatchObject(
			toolText(expect.stringContaining('"value": "ok"')),
		);
		expect(app.visits).toEqual(["transfer", "successor"]);
	} finally {
		await app.close();
	}
}, 15_000);
