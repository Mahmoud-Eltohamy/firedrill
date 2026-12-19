import { spawn, execSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import net from "node:net";
import path from "node:path";

// Drives a *real* Firefox (not Playwright's patched build) over WebDriver BiDi.
// Playwright cannot sideload a Firefox MV3 add-on, so the genuine add-on e2e
// tests launch Firefox with a throwaway profile, install the unpacked extension
// through `webExtension.install`, and evaluate scripts in the page's MAIN world.
//
// The tests skip cleanly when no Firefox binary is available.

export interface FirefoxBidiSession {
  installExtension(dir: string): Promise<string>;
  open(url: string): Promise<void>;
  evaluate<T = unknown>(expression: string, awaitPromise?: boolean): Promise<T>;
  close(): Promise<void>;
}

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
      const socket = await connectOnce(url);
      return socket;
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

class Session implements FirefoxBidiSession {
  private nextId = 1;
  private contextId: string | null = null;
  private closed = false;

  constructor(
    private readonly socket: WebSocket,
    private readonly child: ChildProcess,
    private readonly profileDir: string,
  ) {}

  private send(method: string, params: Record<string, unknown>): Promise<any> {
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
        resolve(data.result);
      };
      this.socket.addEventListener("message", onMessage);
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async installExtension(dir: string): Promise<string> {
    const result = await this.send("webExtension.install", {
      extensionData: { type: "path", path: path.resolve(dir) },
    });
    return String(result?.extension ?? "");
  }

  async open(url: string): Promise<void> {
    if (!this.contextId) {
      const created = await this.send("browsingContext.create", { type: "tab" });
      this.contextId = created.context;
    }
    await this.send("browsingContext.navigate", { context: this.contextId, url, wait: "complete" });
  }

  async evaluate<T = unknown>(expression: string, awaitPromise = false): Promise<T> {
    const result = await this.send("script.evaluate", {
      expression,
      target: { context: this.contextId },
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
    try {
      this.socket.close();
    } catch {
      /* ignore */
    }
    try {
      this.child.kill("SIGKILL");
    } catch {
      /* ignore */
    }
    rmSync(this.profileDir, { recursive: true, force: true });
  }
}

export async function launchFirefoxBidi(): Promise<FirefoxBidiSession> {
  const binary = findFirefoxBinary();
  if (!binary) {
    throw new Error("No Firefox binary found. Set FIREFOX_BIN to run the add-on e2e tests.");
  }

  const port = await freePort();
  const profileDir = mkdtempSync(path.join(tmpdir(), "fire-drill-ff-"));

  const child = spawn(
    binary,
    [
      "--headless",
      "--no-remote",
      "--profile",
      profileDir,
      `--remote-debugging-port=${port}`,
      "about:blank",
    ],
    { stdio: "ignore" },
  );

  const socket = await connectWithRetry(port);
  const session = new Session(socket, child, profileDir);

  // Establish the BiDi session before issuing any other command.
  await new Promise<void>((resolve, reject) => {
    const id = 1;
    const timer = setTimeout(() => reject(new Error("session.new timed out")), 15000);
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
      socket.removeEventListener("message", onMessage);
      if (data.type === "error") {
        reject(new Error(`session.new failed: ${data.message ?? data.error}`));
        return;
      }
      resolve();
    };
    socket.addEventListener("message", onMessage);
    socket.send(JSON.stringify({ id, method: "session.new", params: { capabilities: {} } }));
  });

  return session;
}
