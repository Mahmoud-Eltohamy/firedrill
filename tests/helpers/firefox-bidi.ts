import { spawn, execSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import net from "node:net";
import path from "node:path";

// Drives a *real* Firefox (not Playwright's patched build) over WebDriver BiDi.
// Playwright cannot sideload a Firefox MV3 add-on, so the genuine add-on e2e
// tests launch Firefox with a throwaway profile, install the unpacked extension
// through `webExtension.install`, and evaluate scripts in real browsing
// contexts — including the add-on's own popup page.
//
// Two Firefox details make this work and are encoded below:
//   - `MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1` lets BiDi navigate to a privileged
//     `moz-extension://` URL (Firefox 153+ blocks it otherwise).
//   - The extension's internal UUID is pinned via the
//     `extensions.webextensions.uuids` preference so the popup URL is stable.
//
// Every session owns exactly one Firefox process launched with its own profile
// and its own process group, and is torn down deterministically so repeated
// runs never pile up stray browsers.

export interface FirefoxBidiSession {
  // Installs the unpacked extension and returns its manifest id.
  installExtension(dir: string): Promise<string>;
  // Builds a `moz-extension://<uuid>/…` URL for an installed extension.
  extensionUrl(extensionId: string, pagePath: string): string;
  // Navigates the session's default tab, creating one on first use.
  open(url: string): Promise<void>;
  // Opens a new tab, optionally navigating it, and makes it the default tab.
  newTab(url?: string): Promise<string>;
  // Brings a tab to the foreground (the background script audits this tab).
  activate(contextId: string): Promise<void>;
  goTo(contextId: string, url: string): Promise<void>;
  evaluate<T = unknown>(expression: string, awaitPromise?: boolean): Promise<T>;
  evaluateIn<T = unknown>(contextId: string, expression: string, awaitPromise?: boolean): Promise<T>;
  close(): Promise<void>;
}

export interface LaunchFirefoxOptions {
  // Unpacked extension directory. When provided, the id in its manifest is
  // pinned to a fixed internal UUID so extension pages stay reachable.
  extensionPath?: string;
  // Override Firefox UI mode for harnesses that do not use Playwright's own
  // browser launcher.
  headless?: boolean;
}

const PROFILE_PREFIX = "fire-drill-ff-";
// Sessions that still own a live Firefox process. The process-exit hook below
// drains this set so an interrupted run does not leak a browser.
const activeSessions = new Set<Session>();

function candidateBinaries(): string[] {
  const candidates: string[] = [];
  if (process.env.FIREFOX_BIN) {
    candidates.push(process.env.FIREFOX_BIN);
  }
  if (process.platform === "darwin") {
    candidates.push("/Applications/Firefox.app/Contents/MacOS/firefox");
    candidates.push(path.join(process.env.HOME ?? "", "Applications/Firefox.app/Contents/MacOS/firefox"));
  }
  candidates.push("/usr/bin/firefox", "/usr/local/bin/firefox", "/snap/bin/firefox");
  return candidates;
}

function defaultHeadlessMode(): boolean {
  if (process.env.FIRE_DRILL_EXTENSION_E2E_HEADLESS === "0") {
    return false;
  }
  if (process.env.FIRE_DRILL_EXTENSION_E2E_HEADLESS === "1") {
    return true;
  }
  return !process.argv.includes("--headed");
}

export function findFirefoxBinary(): string | null {
  for (const candidate of candidateBinaries()) {
    if (candidate && existsSync(candidate)) {
      return candidate;
    }
  }
  try {
    const resolved = execSync("command -v firefox", { encoding: "utf8" }).trim();
    return resolved || null;
  } catch {
    return null;
  }
}

export function isFirefoxAvailable(): boolean {
  return findFirefoxBinary() !== null;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("Could not allocate a port for Firefox."));
        return;
      }
      const { port } = address;
      server.close(() => resolve(port));
    });
  });
}

async function connectWithRetry(port: number, timeoutMs = 20000): Promise<WebSocket> {
  const url = `ws://127.0.0.1:${port}/session`;
  const started = Date.now();
  for (;;) {
    try {
      return await connectOnce(url);
    } catch (error) {
      if (Date.now() - started > timeoutMs) {
        throw new Error(`Firefox BiDi endpoint did not become ready: ${String(error)}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }
}

function connectOnce(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const onError = () => {
      socket.removeEventListener("open", onOpen);
      reject(new Error("WebSocket connection failed."));
    };
    const onOpen = () => {
      socket.removeEventListener("error", onError);
      resolve(socket);
    };
    socket.addEventListener("open", onOpen, { once: true });
    socket.addEventListener("error", onError, { once: true });
  });
}

// Kills the browser *and* everything it spawned. Firefox runs its content
// processes in the same process group as the parent, so signalling the group
// avoids the stray helpers that otherwise keep holding the profile directory.
function killTree(child: ChildProcess): void {
  if (typeof child.pid !== "number") {
    return;
  }
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    try {
      child.kill("SIGKILL");
    } catch {
      /* the process is already gone */
    }
  }
}

function waitForExit(child: ChildProcess, timeoutMs: number): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const onExit = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      child.removeListener("exit", onExit);
      resolve();
    }, timeoutMs);
    child.once("exit", onExit);
  });
}

// Any Firefox still holding a *stale* profile directory is killed by matching
// the profile path in its command line, then the directory is removed.
function discardProfile(profileDir: string): void {
  try {
    execSync(`pkill -f ${JSON.stringify(profileDir)}`, { stdio: "ignore" });
  } catch {
    /* no process matched the profile path */
  }
  try {
    rmSync(profileDir, { recursive: true, force: true });
  } catch {
    /* best effort: the OS will reclaim the temporary directory */
  }
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM means the process exists but belongs to another user.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

// Removes profiles left behind by runs whose worker process is gone. Profiles
// are named `fire-drill-ff-<pid>-…`, so a dead pid is unambiguous.
function sweepStaleProfiles(): void {
  let entries: string[];
  try {
    entries = readdirSync(tmpdir());
  } catch {
    return;
  }
  const pattern = new RegExp(`^${PROFILE_PREFIX}(\\d+)-`);
  for (const entry of entries) {
    const match = pattern.exec(entry);
    if (!match || isProcessAlive(Number(match[1]))) {
      continue;
    }
    discardProfile(path.join(tmpdir(), entry));
  }
}

let exitHookInstalled = false;
function installExitHook(): void {
  if (exitHookInstalled) {
    return;
  }
  exitHookInstalled = true;
  process.on("exit", () => {
    for (const session of activeSessions) {
      session.forceCloseSync();
    }
    activeSessions.clear();
  });
}

function readExtensionId(extensionPath: string): string | null {
  try {
    const manifest = JSON.parse(readFileSync(path.join(extensionPath, "manifest.json"), "utf8")) as {
      browser_specific_settings?: { gecko?: { id?: string } };
    };
    return manifest.browser_specific_settings?.gecko?.id ?? null;
  } catch {
    return null;
  }
}

class Session implements FirefoxBidiSession {
  private nextId = 1;
  private defaultContextId: string | null = null;
  private closed = false;

  constructor(
    private readonly socket: WebSocket,
    private readonly child: ChildProcess,
    private readonly profileDir: string,
    private readonly pinnedUuids: Map<string, string>,
  ) {}

  // `session.new` must be the first command on the connection.
  async handshake(): Promise<void> {
    await this.send("session.new", { capabilities: {} });
  }

  private send<T = any>(method: string, params: Record<string, unknown>): Promise<T> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.socket.removeEventListener("message", onMessage);
        reject(new Error(`BiDi command timed out: ${method}`));
      }, 20000);
      const onMessage = (event: MessageEvent) => {
        let data: any;
        try {
          data = JSON.parse(String(event.data));
        } catch {
          return;
        }
        if (data.id !== id) {
          return;
        }
        clearTimeout(timer);
        this.socket.removeEventListener("message", onMessage);
        if (data.type === "error") {
          reject(new Error(`${method} failed: ${data.message ?? data.error}`));
          return;
        }
        resolve(data.result as T);
      };
      this.socket.addEventListener("message", onMessage);
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async installExtension(dir: string): Promise<string> {
    const result = await this.send<{ extension?: string }>("webExtension.install", {
      extensionData: { type: "path", path: path.resolve(dir) },
    });
    const id = String(result?.extension ?? "");
    if (id && !this.pinnedUuids.has(id)) {
      // Without a pinned UUID the internal moz-extension URL is unpredictable.
      this.pinnedUuids.set(id, "");
    }
    return id;
  }

  extensionUrl(extensionId: string, pagePath: string): string {
    const uuid = this.pinnedUuids.get(extensionId);
    if (!uuid) {
      throw new Error(
        `No internal UUID was pinned for ${extensionId}. Launch with launchFirefoxBidi({ extensionPath }) to reach extension pages.`,
      );
    }
    return `moz-extension://${uuid}/${pagePath.replace(/^\/+/, "")}`;
  }

  async newTab(url?: string): Promise<string> {
    const created = await this.send<{ context: string }>("browsingContext.create", { type: "tab" });
    this.defaultContextId = created.context;
    if (url) {
      await this.goTo(created.context, url);
    }
    return created.context;
  }

  async goTo(contextId: string, url: string): Promise<void> {
    await this.send("browsingContext.navigate", { context: contextId, url, wait: "complete" });
  }

  async activate(contextId: string): Promise<void> {
    await this.send("browsingContext.activate", { context: contextId });
  }

  async open(url: string): Promise<void> {
    if (!this.defaultContextId) {
      this.defaultContextId = await this.newTab();
    }
    await this.goTo(this.defaultContextId, url);
  }

  async evaluate<T = unknown>(expression: string, awaitPromise = false): Promise<T> {
    if (!this.defaultContextId) {
      throw new Error("No browsing context is open. Call open() or newTab() first.");
    }
    return this.evaluateIn<T>(this.defaultContextId, expression, awaitPromise);
  }

  async evaluateIn<T = unknown>(contextId: string, expression: string, awaitPromise = false): Promise<T> {
    const result = await this.send<any>("script.evaluate", {
      expression,
      target: { context: contextId },
      awaitPromise,
      resultOwnership: "none",
    });
    if (result.type === "exception") {
      throw new Error(`Evaluation threw: ${result.exceptionDetails?.text ?? "unknown error"}`);
    }
    return result.result?.value as T;
  }

  async close(): Promise<void> {
    if (this.closed) {
      return;
    }
    this.closed = true;
    activeSessions.delete(this);
    try {
      this.socket.close();
    } catch {
      /* the socket may already be gone */
    }
    killTree(this.child);
    await waitForExit(this.child, 2000);
    discardProfile(this.profileDir);
  }

  // Synchronous teardown for the process-exit hook, which cannot await.
  forceCloseSync(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    try {
      this.socket.close();
    } catch {
      /* the socket may already be gone */
    }
    killTree(this.child);
    discardProfile(this.profileDir);
  }
}

export async function launchFirefoxBidi(options: LaunchFirefoxOptions = {}): Promise<FirefoxBidiSession> {
  const binary = findFirefoxBinary();
  if (!binary) {
    throw new Error("No Firefox binary found. Set FIREFOX_BIN to run the add-on e2e tests.");
  }
  const headless = options.headless ?? defaultHeadlessMode();

  sweepStaleProfiles();
  installExitHook();

  const pinnedUuids = new Map<string, string>();
  if (options.extensionPath) {
    const id = readExtensionId(options.extensionPath);
    if (id) {
      pinnedUuids.set(id, randomUUID());
    }
  }

  const port = await freePort();
  const profileDir = mkdtempSync(path.join(tmpdir(), `${PROFILE_PREFIX}${process.pid}-`));
  if (pinnedUuids.size > 0) {
    const mapping: Record<string, string> = {};
    for (const [id, uuid] of pinnedUuids) {
      mapping[id] = uuid;
    }
    writeFileSync(
      path.join(profileDir, "user.js"),
      `user_pref("extensions.webextensions.uuids", ${JSON.stringify(JSON.stringify(mapping))});\n`,
    );
  }

  const firefoxArgs = [
    "--no-remote",
    "--profile",
    profileDir,
    `--remote-debugging-port=${port}`,
    "about:blank",
  ];
  if (headless) {
    firefoxArgs.unshift("--headless");
  }

  const child = spawn(binary, firefoxArgs, {
    stdio: "ignore",
    detached: true,
    env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1" },
  });

  let session: Session;
  try {
    const socket = await connectWithRetry(port);
    session = new Session(socket, child, profileDir, pinnedUuids);
    await session.handshake();
  } catch (error) {
    killTree(child);
    discardProfile(profileDir);
    throw error;
  }

  activeSessions.add(session);
  return session;
}
