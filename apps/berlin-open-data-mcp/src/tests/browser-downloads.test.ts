// ABOUTME: Exercises browser admission across independent dataset fetchers.
// ABOUTME: Uses real Chrome and a local HTTP server to control download overlap.

import { once } from "node:events";
import { createServer } from "node:http";
import { expect, test, vi } from "vitest";
import { DataFetcher, type FetchedData } from "../data-fetcher.ts";

test("bounds browser downloads and admits another request after a failure", async () => {
	const heldNavigation = Promise.withResolvers<void>();
	const releaseNavigation = Promise.withResolvers<void>();
	const diagnostics: string[] = [];
	const log = (message: string) => {
		diagnostics.push(message);
	};
	const info = vi.spyOn(console, "info").mockImplementation(log);
	const errors = vi.spyOn(console, "error").mockImplementation(log);
	const warnings = vi.spyOn(console, "warn").mockImplementation(log);
	const server = createServer(async (request, response) => {
		const path = request.url;
		if (path === "/data.csv") {
			response.writeHead(200, { "content-type": "text/csv" });
			response.end("id,value\n1,ok\n");
			return;
		}

		if (path?.endsWith("/held")) {
			if (request.headers["sec-fetch-mode"] !== "navigate") {
				response.writeHead(503).end();
				return;
			}
			heldNavigation.resolve();
			await releaseNavigation.promise;
			response.writeHead(200, { "content-type": "text/html" });
			response.end("<!doctype html><title>No file</title>");
			return;
		}

		response.writeHead(200, { "content-type": "text/html" });
		response.end(
			'<!doctype html><title>Dataset</title><script>fetch("/data.csv")</script>',
		);
	});
	const calls: Promise<FetchedData>[] = [];

	try {
		const listening = once(server, "listening");
		server.listen(0, "127.0.0.1");
		await listening;
		const address = server.address();
		if (!address || typeof address === "string") {
			throw new Error("Expected a TCP listener");
		}
		const origin = `http://127.0.0.1:${address.port}`;
		const browserPath = "/statistik-berlin-brandenburg.de";
		const fetchResource = (path: string) => {
			const call = new DataFetcher().fetchResource(origin + path, "csv");
			calls.push(call);
			return call;
		};
		const busyError = /Browser downloads are busy\. Retry shortly\./;
		const rows = [{ id: "1", value: "ok" }];

		const held = fetchResource(`${browserPath}/held`);
		const expiry = Promise.allSettled([
			fetchResource(`${browserPath}/expires`),
		]);
		await heldNavigation.promise;

		await expect(fetchResource("/data.csv")).resolves.toMatchObject({ rows });
		await expect(fetchResource("/fallback")).rejects.toThrow(busyError);
		expect(await expiry).toEqual([
			{
				status: "rejected",
				reason: expect.objectContaining({
					message: expect.stringMatching(busyError),
				}),
			},
		]);
		expect(
			diagnostics.filter((line) => line.startsWith("[Browser] Starting")),
		).toEqual(["[Browser] Starting browser automation for:"]);

		const admitted = fetchResource(`${browserPath}/admitted`);
		releaseNavigation.resolve();
		await expect(held).resolves.toMatchObject({
			error: "HTTP 503: Service Unavailable",
		});
		await expect(admitted).resolves.toMatchObject({ rows });
		await expect(fetchResource("/fallback")).resolves.toMatchObject({ rows });
		expect(diagnostics).toContain("[Browser] Timeout waiting for download URL");
		expect(
			diagnostics.filter((line) => /\[Browser\] (Launching|Closed)/.test(line)),
		).toEqual([
			"[Browser] Launching headless browser...",
			"[Browser] Closed headless browser",
			"[Browser] Launching headless browser...",
			"[Browser] Closed headless browser",
			"[Browser] Launching headless browser...",
			"[Browser] Closed headless browser",
		]);
	} finally {
		releaseNavigation.resolve();
		await Promise.allSettled(calls);
		await new Promise<void>((resolve) => server.close(() => resolve()));
		info.mockRestore();
		errors.mockRestore();
		warnings.mockRestore();
	}
}, 60_000);
