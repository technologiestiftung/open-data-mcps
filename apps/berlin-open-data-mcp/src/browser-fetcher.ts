// ABOUTME: Downloads files from JavaScript-rendered pages using headless browser
// ABOUTME: Handles Single Page Applications that don't support direct file downloads

import { addAbortListener } from "node:events";
import puppeteer, { TimeoutError } from "puppeteer";

const BROWSER_QUEUE_TIMEOUT_MS = 30_000;
let browserInUse = false;
let admitWaitingDownload: (() => void) | undefined;

export class BrowserBusyError extends Error {
	constructor() {
		super("Browser downloads are busy. Retry shortly.");
	}
}

async function acquireBrowser(signal?: AbortSignal): Promise<boolean> {
	signal?.throwIfAborted();
	if (!browserInUse) {
		browserInUse = true;
		return true;
	}
	if (admitWaitingDownload) return false;

	return new Promise((resolve, reject) => {
		const clearWaitingDownload = () => {
			clearTimeout(timer);
			abortListener?.[Symbol.dispose]();
			admitWaitingDownload = undefined;
		};
		const timer = setTimeout(() => {
			clearWaitingDownload();
			resolve(false);
		}, BROWSER_QUEUE_TIMEOUT_MS);
		const abortListener =
			signal &&
			addAbortListener(signal, () => {
				clearWaitingDownload();
				reject(signal.reason);
			});
		admitWaitingDownload = () => {
			clearWaitingDownload();
			resolve(true);
		};
	});
}

function releaseBrowser(): void {
	if (admitWaitingDownload) {
		admitWaitingDownload();
	} else {
		browserInUse = false;
	}
}

export interface BrowserFetchResult {
	success: boolean;
	data?: string;
	error?: string;
}

export class BrowserFetcher {
	private readonly DOWNLOAD_TIMEOUT = 30_000; // 30 seconds for browser operations (reduced from 60)

	private async findDownloadUrl(
		url: string,
		signal?: AbortSignal,
	): Promise<string | null> {
		signal?.throwIfAborted();
		console.info("[Browser] Starting browser automation for:", url);
		console.info("[Browser] Launching headless browser...");
		// Wait for launch to hand over the browser so cancellation can await its close.
		const browser = await puppeteer.launch({
			headless: true,
			args: [
				"--no-sandbox",
				"--disable-setuid-sandbox",
				"--disable-features=DownloadBubble,DownloadBubbleV2",
			],
		});

		try {
			signal?.throwIfAborted();
			const { promise: aborted, reject } = Promise.withResolvers<never>();
			using abortListener =
				signal && addAbortListener(signal, () => reject(signal.reason));
			const page = await Promise.race([browser.newPage(), aborted]);
			signal?.throwIfAborted();

			// Strategy: The statistik-berlin-brandenburg.de site is a Scrivito SPA. Every URL
			// returns the same HTML shell; the SPA then fetches the actual file from the CDN
			// (download.statistik-berlin-brandenburg.de) via XHR. We intercept that XHR response
			// to capture the CDN URL, then fetch the file directly in memory.
			const download = page.waitForResponse(
				(response) => {
					const responseUrl = response.url();
					// Skip the initial SPA shell request itself
					if (responseUrl === url) return false;

					const contentType = response.headers()["content-type"] || "";
					const looksLikeFile =
						contentType.includes("text/csv") ||
						contentType.includes("application/csv") ||
						contentType.includes("application/octet-stream") ||
						contentType.includes("application/vnd") ||
						(/\.(csv|xlsx?|json|geojson|kml)(\?.*)?$/i.test(responseUrl) &&
							!contentType.includes("text/html"));

					if (!(looksLikeFile && response.status() === 200)) return false;
					console.info(
						"[Browser] Found file download URL:",
						responseUrl,
						"content-type:",
						contentType,
					);
					return true;
				},
				{ timeout: 20_000, signal },
			);

			// Navigate to the URL to trigger the SPA
			console.info("[Browser] Navigating to page...");
			const [capture, navigation] = await Promise.allSettled([
				download,
				page.goto(url, {
					waitUntil: "networkidle2",
					timeout: this.DOWNLOAD_TIMEOUT,
					signal,
				}),
			]);
			signal?.throwIfAborted();
			if (navigation.status === "rejected") {
				// Navigation might timeout, but we may have captured the download URL
				console.error("[Browser] Navigation timeout (expected for SPAs)");
			}
			if (capture.status === "fulfilled") return capture.value.url();
			if (!(capture.reason instanceof TimeoutError)) throw capture.reason;
			console.error("[Browser] Timeout waiting for download URL");
			return null;
		} finally {
			await browser.close();
			console.info("[Browser] Closed headless browser");
		}
	}

	async fetchWithBrowser(
		url: string,
		signal?: AbortSignal,
	): Promise<BrowserFetchResult> {
		if (!(await acquireBrowser(signal))) {
			signal?.throwIfAborted();
			throw new BrowserBusyError();
		}

		try {
			let downloadUrl: string | null;
			try {
				downloadUrl = await this.findDownloadUrl(url, signal);
			} finally {
				releaseBrowser();
			}

			signal?.throwIfAborted();
			// If we found the download URL, fetch it directly
			if (downloadUrl) {
				try {
					console.info("[Browser] Downloading CSV from captured URL...");
					const response = await fetch(downloadUrl, { signal });

					if (!response.ok) {
						throw new Error(`HTTP ${response.status}: ${response.statusText}`);
					}

					const text = await response.text();
					signal?.throwIfAborted();
					console.info(`[Browser] Downloaded ${text.length} characters`);

					const trimmed = text.trim();
					if (
						!trimmed.toLowerCase().startsWith("<!doctype") &&
						!trimmed.toLowerCase().startsWith("<html") &&
						trimmed.length > 0 &&
						(trimmed.includes(",") || trimmed.includes(";"))
					) {
						console.info("[Browser] CSV download successful");
						return {
							success: true,
							data: text,
						};
					}
				} catch (fetchError) {
					signal?.throwIfAborted();
					console.error("[Browser] Download failed:", fetchError);
					return {
						success: false,
						error: `Found download URL but could not fetch: ${fetchError instanceof Error ? fetchError.message : String(fetchError)}`,
					};
				}
			}

			console.error("[Browser] Failed to capture download URL");
			return {
				success: false,
				error: "Could not capture download URL from JavaScript-rendered page.",
			};
		} catch (error) {
			signal?.throwIfAborted();
			return {
				success: false,
				error: error instanceof Error ? error.message : String(error),
			};
		}
	}

	// Check if Puppeteer is available
	static isAvailable(): boolean {
		try {
			// In ES module context, try importing to check availability
			// We check if the module can be resolved without actually importing
			import.meta.resolve?.("puppeteer");
			return true;
		} catch {
			// Fallback: puppeteer is a dependency, so if we got here, it's available
			// The import at the top of this file would have failed if puppeteer wasn't installed
			return true;
		}
	}
}
