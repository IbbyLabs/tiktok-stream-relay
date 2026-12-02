import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AddonLinkStore } from "../src/addon/addon-link-store.js";
import { LinkTokenService } from "../src/addon/link-token-service.js";
import { createApp } from "../src/app.js";
import { DiskCache } from "../src/cache/disk-cache.js";
import { MemoryCache } from "../src/cache/memory-cache.js";
import { StreamCache } from "../src/cache/stream-cache.js";
import { CryptoBox } from "../src/security/crypto-box.js";
import { type SearchPage } from "../src/types.js";

async function withServer(
  run: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "configure-page-"));
  const manifestPath = path.join(tempDir, "manifest.json");
  fs.writeFileSync(manifestPath, JSON.stringify({ name: "test" }), "utf8");
  const app = createApp({
    manifestPath,
    config: {
      debridEnabled: true,
      streamCacheMaxBytes: 1024,
      liveSearchMaxResults: 10,
      searchMaxLimit: 20,
    },
    settingsStore: {
      get: () => ({ debridEnabled: false }),
      save: () => ({ debridEnabled: false }),
    },
    searchService: {
      search: async () => [],
      searchPage: async () => ({ tracks: [], hasMore: false }) as SearchPage,
    },
    streamService: {
      resolve: async () => ({
        type: "url",
        url: "https://cdn.example/a.mp3",
        provider: "torbox" as const,
      }),
    },
    memoryCache: new MemoryCache<SearchPage>(60_000, 10),
    diskCache: new DiskCache<SearchPage>(
      path.join(tempDir, "search-cache"),
      60_000,
    ),
    streamCache: new StreamCache(path.join(tempDir, "stream-cache")),
    addonLinkStore: new AddonLinkStore(tempDir, new CryptoBox("test-secret")),
    linkTokenService: new LinkTokenService("v1:test-signing-key"),
  });
  const server = app.listen(0);
  try {
    await new Promise<void>((resolve) =>
      server.once("listening", () => resolve()),
    );
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("server_address_unavailable");
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    server.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

test("the configure page loads the vendored kit and nothing from other hosts", async () => {
  await withServer(async (baseUrl) => {
    const html = await (await fetch(`${baseUrl}/configure`)).text();
    assert.match(html, /<html lang="en" data-project="relay">/);
    for (const href of [
      "/assets/kit/fonts.css",
      "/assets/kit/tokens.css",
      "/assets/kit/components.css",
      "/assets/relay.css",
    ]) {
      assert.ok(html.includes(`href="${href}"`), `missing ${href}`);
      const res = await fetch(`${baseUrl}${href}`);
      assert.equal(res.status, 200, href);
      assert.match(res.headers.get("content-type") ?? "", /text\/css/);
    }
    const font = await fetch(
      `${baseUrl}/assets/fonts/funnel-display-latin.woff2`,
    );
    assert.equal(font.status, 200);
    const mark = await fetch(`${baseUrl}/assets/images/ibbylabs-mark-60.png`);
    assert.equal(mark.status, 200);
    assert.doesNotMatch(
      html,
      /src="https?:\/\//,
      "no script or image from another host",
    );
    assert.doesNotMatch(
      html,
      /<link[^>]+href="https?:\/\//,
      "no stylesheet or font from another host",
    );
  });
});

test("the configure page keeps every control the script drives", async () => {
  await withServer(async (baseUrl) => {
    const html = await (await fetch(`${baseUrl}/configure`)).text();
    for (const id of [
      "config-form",
      "torboxToken",
      "revealToken",
      "iconShow",
      "iconHide",
      "clearSavedKey",
      "manifestUrl",
      "copyManifest",
      "openManifest",
      "statusText",
    ]) {
      assert.ok(html.includes(`id="${id}"`), `missing #${id}`);
    }
    assert.equal(
      html.match(/class="btn btn-ink"/g)?.length,
      1,
      "one ink button",
    );
    for (const link of [
      "https://discord.ibbylabs.dev",
      "https://dm.ibbylabs.dev",
      "https://kofi.ibbylabs.dev",
      "https://ibbylabs.dev",
    ]) {
      assert.ok(html.includes(`href="${link}"`), `missing ${link}`);
    }
  });
});

test("asset paths cannot escape the assets folder", async () => {
  await withServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/assets/..%2Fpackage.json`);
    assert.notEqual(res.status, 200);
  });
});
