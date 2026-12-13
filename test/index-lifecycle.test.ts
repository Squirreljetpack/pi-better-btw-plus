import { describe, expect, test } from "bun:test";
import { getExtensionDir } from "../srcs/prompt-pack.ts";
import { SIDE_CHAT_SHORTCUT } from "../srcs/shortcuts.ts";

const { default: sideChatExtension } = await import("../srcs/index.ts");

const theme: any = { fg: (_n: string, t: string) => t };

interface FakeTui {
  terminal: { columns: number; rows: number; write: () => void };
  requestRender: () => void;
  addInputListener: (
    fn: (data: string) => { consume?: boolean } | undefined,
  ) => () => void;
  hasOverlay: () => boolean;
  sendInput: (data: string) => boolean;
}

function makeTui(): FakeTui {
  const inputListeners: ((data: string) => { consume?: boolean } | undefined)[] = [];
  return {
    terminal: { columns: 120, rows: 40, write: () => {} },
    requestRender: () => {},
    addInputListener: (fn: (data: string) => { consume?: boolean } | undefined) => {
      inputListeners.push(fn);
      return () => {
        const index = inputListeners.indexOf(fn);
        if (index !== -1) inputListeners.splice(index, 1);
      };
    },
    hasOverlay: () => false,
    sendInput: (data: string) => {
      for (const fn of inputListeners) {
        if (fn(data)?.consume) return true;
      }
      return false;
    },
  };
}

function makeHandle() {
  let hidden = false;
  let focused = false;
  return {
    isHidden: () => hidden,
    setHidden: (h: boolean) => {
      hidden = h;
    },
    focus: () => {
      focused = true;
    },
    unfocus: () => {
      focused = false;
    },
    isFocused: () => focused,
    hide: () => {
      hidden = true;
    },
    state: () => ({ hidden, focused }),
  };
}

function makePi(handlers: Record<string, (...args: any[]) => Promise<unknown>>): any {
  return {
    registerShortcut: (name: string, opts: any) => {
      handlers[`shortcut:${name}`] = opts.handler;
    },
    registerCommand: (name: string, opts: any) => {
      handlers[`cmd:${name}`] = opts.handler;
    },
    on: () => {},
    getThinkingLevel: () => "medium",
  };
}

function makeCtx(overrides: Record<string, any> = {}) {
  return {
    model: { id: "test-model" },
    mode: "tui",
    cwd: process.cwd(),
    getSystemPrompt: () => "",
    sessionManager: {
      getEntries: () => [],
      getLeafId: () => null,
      getSessionId: () => "test-session",
    },
    modelRegistry: { streamSimple: async () => {} },
    scopedModels: [],
    ...overrides,
  };
}

describe("DEBUG bug1: /btw restore after Alt+W hide", () => {
  test("btw → Alt+W hide → btw restores (same as Alt+W restore)", async () => {
    const handlers: Record<string, (...args: any[]) => Promise<unknown>> = {};
    let handle: ReturnType<typeof makeHandle> | null = null;
    let done: ((r: unknown) => void) | null = null;
    let notifyCount = 0;

    const pi = makePi(handlers);

    const ui: any = {
      custom: (factory: any, options: any) => {
        const tui = makeTui();
        let component: any;
        try {
          component = factory(tui, theme, {}, (r: unknown) => done?.(r));
        } catch (err) {
          return Promise.reject(err);
        }
        if (options?.onHandle) {
          handle = makeHandle();
          options.onHandle(handle);
        }
        return new Promise((resolve) => {
          done = resolve;
        });
      },
      notify: () => {
        notifyCount++;
      },
      confirm: async () => true,
    };

    const ctx: any = makeCtx({ ui });

    sideChatExtension(pi);
    const btw = handlers["cmd:btw"]!;
    const altW = handlers[`shortcut:${SIDE_CHAT_SHORTCUT}`]!;
    expect(btw).toBeDefined();
    expect(altW).toBeDefined();

    // 1. open — custom() hangs until done() (real pi behavior), so drive it
    // fire-and-forget; the mock custom() runs factory/onHandle synchronously.
    const openP = btw("", ctx);
    await new Promise((r) => setTimeout(r, 10));
    expect(handle).not.toBeNull();
    expect(handle!.state().hidden).toBe(false);
    expect(notifyCount).toBe(0);
    void openP;
    await altW(ctx);
    expect(handle!.state().hidden).toBe(true);

    await btw("", ctx);
    expect(handle!.state().hidden).toBe(false);
    expect(notifyCount).toBe(0);
  });
});

describe("non-TUI mode guard (openSideChat)", () => {
  test("/btw outside TUI mode notifies and never opens the overlay", async () => {
    const handlers: Record<string, (...args: any[]) => Promise<unknown>> = {};
    let customCalls = 0;
    const notify: string[] = [];

    const pi = makePi(handlers);

    const ui: any = {
      custom: () => {
        customCalls++;
        throw new Error("ctx.ui.custom must not run outside TUI mode");
      },
      notify: (message: string, type: string) => notify.push(`${type}:${message}`),
      confirm: async () => true,
    };

    const ctx: any = makeCtx({ mode: "print", ui });

    sideChatExtension(pi);
    const btw = handlers["cmd:btw"]!;
    const altW = handlers[`shortcut:${SIDE_CHAT_SHORTCUT}`]!;

    await btw("", ctx);
    await altW(ctx); // shortcut handlers take a single (ctx) argument

    expect(customCalls).toBe(0);
    expect(notify).toEqual([
      "warning:Cannot open side chat: interactive TUI mode required",
      "warning:Cannot open side chat: interactive TUI mode required",
    ]);
  });
});

describe("topmost focus, /btw <question>, and thread history", () => {
  function makeHarness() {
    const handlers: Record<string, (...args: any[]) => Promise<unknown>> = {};
    const eventHandlers: Record<string, ((...args: any[]) => unknown)[]> = {};
    let handle: ReturnType<typeof makeHandle> | null = null;
    let component: any = null;
    let done: ((r: unknown) => void) | null = null;
    let openCount = 0;
    let tui: ReturnType<typeof makeTui> | null = null;

    const pi: any = {
      registerShortcut: (name: string, opts: any) => {
        handlers[`shortcut:${name}`] = opts.handler;
      },
      registerCommand: (name: string, opts: any) => {
        handlers[`cmd:${name}`] = opts.handler;
      },
      on: (event: string, handler: (...args: any[]) => unknown) => {
        (eventHandlers[event] ??= []).push(handler);
      },
      getThinkingLevel: () => "medium",
    };

    const ui: any = {
      custom: (factory: any, options: any) => {
        openCount++;
        tui = makeTui();
        component = factory(tui, theme, {}, (r: unknown) => done?.(r));
        if (options?.onHandle) {
          handle = makeHandle();
          options.onHandle(handle);
        }
        return new Promise((resolve) => {
          done = resolve;
        });
      },
      notify: () => {},
      confirm: async () => true,
    };

    const ctx: any = makeCtx({ ui });
    sideChatExtension(pi);
    return {
      handlers,
      eventHandlers,
      ctx,
      getHandle: () => handle,
      getComponent: () => component,
      getOpenCount: () => openCount,
      sendInput: (data: string) => tui!.sendInput(data),
    };
  }

  test("terminal input routes to a visible unfocused overlay", async () => {
    const h = makeHarness();
    void h.handlers["cmd:btw"]!("", h.ctx);
    await new Promise((r) => setTimeout(r, 10));
    const handle = h.getHandle()!;
    expect(h.sendInput("x")).toBe(false);

    handle.unfocus();
    expect(handle.isFocused()).toBe(false);
    expect(h.sendInput("\x1b")).toBe(true);
    await new Promise((r) => setTimeout(r, 10));
    expect(handle.isHidden()).toBe(true);

    // Hidden overlay never captures keys.
    expect(h.sendInput("\x1b")).toBe(false);
  });

  test("/btw <question> opens and submits the question", async () => {
    const h = makeHarness();
    let submitted = "";
    void h.handlers["cmd:btw"]!("why is the sky blue?", h.ctx);
    const comp = h.getComponent();
    comp.runner = {
      isRunning: false,
      agent: { state: { model: { id: "test-model" }, thinkingLevel: "medium", messages: [] } },
      run: async (text: string) => {
        submitted = text;
      },
      cancel: () => {},
    };
    await new Promise((r) => setTimeout(r, 10));
    expect(submitted).toBe("why is the sky blue?");
  });

  test("Alt+N creates a second thread and Alt+[ / Alt+] cycles threads", async () => {
    const h = makeHarness();
    void h.handlers["cmd:btw"]!("", h.ctx);
    await new Promise((r) => setTimeout(r, 10));
    const c1 = h.getComponent();
    c1.runner.agent.state.messages.push({ role: "user", content: "thread-1", timestamp: 1 });

    // Alt+N starts a new empty thread.
    c1.handleInput("\x1bn");
    await new Promise((r) => setTimeout(r, 10));
    expect(h.getOpenCount()).toBe(2);
    const c2 = h.getComponent();
    c2.runner.agent.state.messages.push({ role: "user", content: "thread-2", timestamp: 2 });

    // Alt+[ switches back to thread 1.
    c2.handleInput("\x1b[");
    await new Promise((r) => setTimeout(r, 10));
    expect(h.getOpenCount()).toBe(3);
    const c3 = h.getComponent();
    const msgs3 = c3.runner.agent.state.messages.map((m: any) => m.content);
    expect(msgs3).toContain("thread-1");
    expect(msgs3).not.toContain("thread-2");

    // session_start resets thread history.
    c3.handleInput("\x17"); // Ctrl+W closes
    await new Promise((r) => setTimeout(r, 10));
    for (const fn of h.eventHandlers["session_start"] ?? []) fn({});
    void h.handlers["cmd:btw"]!("", h.ctx);
    await new Promise((r) => setTimeout(r, 10));
    const c4 = h.getComponent();
    expect(c4.runner.agent.state.messages.map((m: any) => m.content)).not.toContain("thread-1");
  });
});
