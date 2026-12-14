// ABOUTME: Downloads files from JavaScript-rendered pages using headless browser
// ABOUTME: Handles Single Page Applications that don't support direct file downloads

import puppeteer from "puppeteer";

const BROWSER_QUEUE_TIMEOUT_MS = 30_000;
let browserInUse = false;
let admitWaitingDownload: (() => void) | undefined;

export class BrowserBusyError extends Error {
	constructor() {
		super("Browser downloads are busy. Retry shortly.");
	}
}

async function acquireBrowser(): Promise<boolean> {
	if (!browserInUse) {
		browserInUse = true;
		return true;
	}
	if (admitWaitingDownload) return false;

	return new Promise((resolve) => {
		const timer = setTimeout(() => {
			admitWaitingDownload = undefined;
			resolve(false);
		}, BROWSER_QUEUE_TIMEOUT_MS);
		admitWaitingDownload = () => {
			clearTimeout(timer);
			admitWaitingDownload = undefined;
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

	private async findDownloadUrl(url: string): Promise<string | null> {
		console.error("[Browser] Starting browser automation for:", url);
		console.error("[Browser] Launching headless browser...");
		const browser = await puppeteer.launch({
			headless: true,
			args: [
				"--no-sandbox",
				"--disable-setuid-sandbox",
				"--disable-features=DownloadBubble,DownloadBubbleV2",
			],
		});

		let captureTimer: ReturnType<typeof setTimeout> | undefined;
		try {
			const page = await browser.newPage();

			// Strategy: The statistik-berlin-brandenburg.de site is a Scrivito SPA. Every URL
			// returns the same HTML shell; the SPA then fetches the actual file from the CDN
			// (download.statistik-berlin-brandenburg.de) via XHR. We intercept that XHR response
			// to capture the CDN URL, then fetch the file directly in memory.
			const downloadUrlPromise = new Promise<string | null>((resolve) => {
				let resolved = false;

				page.on("response", (response) => {
					if (resolved) return;

					const responseUrl = response.url();
					// Skip the initial SPA shell request itself
					if (responseUrl === url) return;

					const contentType = response.headers()["content-type"] || "";
					const looksLikeFile =
						contentType.includes("text/csv") ||
						contentType.includes("application/csv") ||
						contentType.includes("application/octet-stream") ||
						contentType.includes("application/vnd") ||
						(responseUrl.match(/\.(csv|xlsx?|json|geojson|kml)(\?.*)?$/i) &&
							!contentType.includes("text/html"));

					if (!(looksLikeFile && response.status() === 200)) {
						return;
					}

					console.error(
						"[Browser] Found file download URL:",
						responseUrl,
						"content-type:",
						contentType,
					);
					resolved = true;
					resolve(responseUrl);
				});

				captureTimer = setTimeout(() => {
					if (resolved) {
						return;
					}

					console.error("[Browser] Timeout waiting for download URL");
					resolved = true;
					resolve(null);
				}, 20_000);
			});

			// Navigate to the URL to trigger the SPA
			console.error("[Browser] Navigating to page...");
			try {
				await page.goto(url, {
					waitUntil: "networkidle2",
					timeout: this.DOWNLOAD_TIMEOUT,
				});
			} catch {
				// Navigation might timeout, but we may have captured the download URL
				console.error("[Browser] Navigation timeout (expected for SPAs)");
			}

			// Wait for download URL to be captured
			return await downloadUrlPromise;
		} finally {
			clearTimeout(captureTimer);
			await browser.close();
			console.error("[Browser] Closed headless browser");
		}
	}

	async fetchWithBrowser(url: string): Promise<BrowserFetchResult> {
		if (!(await acquireBrowser())) throw new BrowserBusyError();

		try {
			let downloadUrl: string | null;
			try {
				downloadUrl = await this.findDownloadUrl(url);
			} finally {
				releaseBrowser();
			}

			// If we found the download URL, fetch it directly
			if (downloadUrl) {
				try {
					console.error("[Browser] Downloading CSV from captured URL...");
					const response = await fetch(downloadUrl);

					if (!response.ok) {
						throw new Error(`HTTP ${response.status}: ${response.statusText}`);
					}

					const text = await response.text();
					console.error(`[Browser] Downloaded ${text.length} characters`);

					const trimmed = text.trim();
					if (
						!trimmed.toLowerCase().startsWith("<!doctype") &&
						!trimmed.toLowerCase().startsWith("<html") &&
						trimmed.length > 0 &&
						(trimmed.includes(",") || trimmed.includes(";"))
					) {
						console.error("[Browser] CSV download successful");
						return {
							success: true,
							data: text,
						};
					}
				} catch (fetchError) {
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
