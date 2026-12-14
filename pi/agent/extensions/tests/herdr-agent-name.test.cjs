const assert = require("node:assert/strict");
const { registerHooks } = require("node:module");
const { test } = require("node:test");

// Run the real extension with only the naming model stubbed.
test("Herdr App agent naming lifecycle", { timeout: 5000 }, async (t) => {
  const originalEnv = { ...process.env };
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "@earendil-works/pi-ai" || specifier === "@earendil-works/pi-ai/compat") {
        const source = `
          export const retryAssistantCall = (call) => call();
          export const uuidv7 = () => "naming-request";
          export const complete = async () => ({
            stopReason: "stop", content: [{ type: "text", text: "fix-agent-name" }],
          });
        `;
        return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
  });
  t.after(() => {
    hooks.deregister();
    process.env = originalEnv;
  });
  const initialize = (await import("../herdr-agent-name.ts")).default;
  const success = { code: 0, stdout: "", stderr: "" };
  const clearName = ["hc", ["label", "t3", "herdr.pi.agent_name="]];
  const setName = ["hc", ["label", "t3", "herdr.pi.agent_name=fix-agent-name"]];
  const getTerminal = ["hc", ["get", "t3", "--json"]];
  const renameTab = (name) => ["herdr-app", ["do", "tab.rename", JSON.stringify({ id: "tb1", name })]];

  function setup({ env = {}, branch = [], mode = "tui", storedName, tabId = "tb1", exec } = {}) {
    process.env = {
      ...originalEnv,
      HC_TERMINAL_ID: "t3",
      PI_SUBAGENT_CHILD: "0",
      ...env,
    };
    const events = new Map();
    const calls = [];
    const titles = [];
    const notifications = [];
    const named = Promise.withResolvers();
    const ctx = {
      cwd: "C:\\src\\dotfiles",
      mode,
      sessionManager: { getBranch: () => branch },
      modelRegistry: {
        find: () => ({}),
        getProviderAuth: async () => ({ auth: { apiKey: "test-key" } }),
      },
      ui: {
        setStatus() {},
        setTitle: (title) => titles.push(title),
        notify: (message) => {
          notifications.push(message);
          named.resolve(message);
        },
      },
    };
    initialize({
      on: (event, handler) => events.set(event, handler),
      exec: async (command, args, options) => {
        assert.ok(command === "hc" || command === "herdr-app", `unexpected command: ${command}`);
        calls.push([command, args]);
        const result = await exec?.(command, args, options);
        if (result) return result;
        if (command === "hc" && args[0] === "get") {
          const labels = {};
          if (storedName) labels["herdr.pi.agent_name"] = storedName;
          if (tabId) labels["herdr.tab"] = tabId;
          return { ...success, stdout: JSON.stringify({ labels }) };
        }
        return success;
      },
    });
    return {
      calls,
      titles,
      notifications,
      named: named.promise,
      emit: (event, reason, eventOverrides = {}) => events.get(event)?.({
        reason,
        messageType: "user",
        prompt: "Fix agent naming",
        ...eventOverrides,
      }, ctx),
    };
  }

  await t.test("new clears the Core name and tab name, restores Pi's title, and names only the first user prompt", async () => {
    const h = setup();
    await h.emit("session_start", "new");
    assert.deepEqual(h.calls, [getTerminal, clearName, renameTab("")]);
    assert.deepEqual(h.titles, ["π - dotfiles"]);

    await h.emit("before_agent_start");
    assert.match(await h.named, /renamed to fix-agent-name/);
    assert.deepEqual(h.calls.slice(-2), [setName, renameTab("fix-agent-name")]);
    assert.deepEqual(h.titles, ["π - dotfiles", "fix-agent-name"]);

    const count = h.calls.length;
    await h.emit("before_agent_start");
    assert.equal(h.calls.length, count);
  });

  await t.test("resume restores the stored Core name and tab name", async () => {
    const h = setup({
      branch: [{ type: "message", message: { role: "user" } }],
      storedName: "existing-task",
    });
    await h.emit("session_start", "resume");
    assert.deepEqual(h.calls, [getTerminal, renameTab("existing-task")]);
    assert.deepEqual(h.titles, ["existing-task"]);
    await h.emit("before_agent_start");
    assert.deepEqual(h.calls, [getTerminal, renameTab("existing-task")]);
  });

  await t.test("a fresh startup clears a stale Core name and tab name", async () => {
    const h = setup({ storedName: "old-task" });
    await h.emit("session_start", "startup");
    assert.deepEqual(h.calls, [getTerminal, clearName, renameTab("")]);
    assert.deepEqual(h.titles, ["π - dotfiles"]);
  });

  await t.test("skips tab rename when terminal has no herdr.tab label", async () => {
    const h = setup({ tabId: "" });
    await h.emit("session_start", "startup");
    assert.deepEqual(h.calls, [getTerminal, clearName]);
    await h.emit("before_agent_start");
    assert.match(await h.named, /renamed to fix-agent-name/);
    assert.deepEqual(h.calls.at(-1), setName);
  });

  await t.test("custom turns do not consume the first user prompt", async () => {
    const h = setup();
    await h.emit("session_start", "startup");
    await h.emit("before_agent_start", undefined, { messageType: "custom", prompt: undefined });
    assert.deepEqual(h.calls, [getTerminal, clearName, renameTab("")]);
    await h.emit("before_agent_start");
    assert.match(await h.named, /renamed to fix-agent-name/);
    assert.deepEqual(h.calls.slice(-2), [setName, renameTab("fix-agent-name")]);
  });

  await t.test("quit clears the stored Core name and tab name", async () => {
    const h = setup();
    await h.emit("session_start", "startup");
    await h.emit("session_shutdown", "quit");
    assert.deepEqual(h.calls, [getTerminal, clearName, renameTab(""), clearName, renameTab("")]);
  });

  await t.test("reload, resume, and fork do not clear the stored name", async () => {
    for (const reason of ["reload", "resume", "fork"]) {
      const h = setup({
        branch: [{ type: "message", message: { role: "user" } }],
        storedName: "existing-task",
      });
      await h.emit("session_start", reason);
      await h.emit("session_shutdown", reason);
      assert.deepEqual(h.calls, [getTerminal, renameTab("existing-task")], reason);
    }
  });

  await t.test("outside Core, headless, and child sessions never change the terminal", async () => {
    for (const options of [
      { env: { HC_TERMINAL_ID: "" } },
      { env: { PI_SUBAGENT_CHILD: "1" } },
      { mode: "text" },
    ]) {
      const h = setup(options);
      await h.emit("session_start", "startup");
      await h.emit("before_agent_start");
      await h.emit("session_shutdown", "quit");
      assert.deepEqual(h.calls, []);
      assert.deepEqual(h.titles, []);
    }
  });

  await t.test("Core lookup, label, and tab rename errors are surfaced", async () => {
    const lookup = setup({
      branch: [{ type: "message", message: { role: "user" } }],
      exec: (command, args) => command === "hc" && args[0] === "get"
        ? { ...success, code: 1, stderr: "terminal unavailable" }
        : undefined,
    });
    await assert.rejects(lookup.emit("session_start", "resume"), /terminal unavailable/);

    const label = setup({
      exec: (command, args) => command === "hc" && args[0] === "label" && args[2].endsWith("fix-agent-name")
        ? { ...success, code: 1, stderr: "label unavailable" }
        : undefined,
    });
    await label.emit("session_start", "startup");
    await label.emit("before_agent_start");
    assert.match(await label.named, /label unavailable/);
    assert.deepEqual(label.titles, ["π - dotfiles"]);

    const tab = setup({
      exec: (command, args) => command === "herdr-app" && args[2]?.includes("fix-agent-name")
        ? { ...success, code: 1, stderr: "app unavailable" }
        : undefined,
    });
    await tab.emit("session_start", "startup");
    await tab.emit("before_agent_start");
    assert.match(await tab.named, /app unavailable/);
    assert.deepEqual(tab.titles, ["π - dotfiles"]);
  });

  await t.test("invalid Core JSON is surfaced", async () => {
    const h = setup({
      branch: [{ type: "message", message: { role: "user" } }],
      exec: (command, args) => command === "hc" && args[0] === "get" ? { ...success, stdout: "not JSON" } : undefined,
    });
    await assert.rejects(h.emit("session_start", "resume"), /invalid JSON/);
  });

  await t.test("quit waits for an in-flight label update before clearing the name", async () => {
    const started = Promise.withResolvers();
    const release = Promise.withResolvers();
    const h = setup({
      exec: async (command, args, options) => {
        if (command === "hc" && args[0] === "label" && args[2].endsWith("fix-agent-name")) {
          started.resolve(options.signal);
          await release.promise; // Simulate a command completing despite cancellation.
        }
      },
    });
    await h.emit("session_start", "startup");
    await h.emit("before_agent_start");
    const signal = await started.promise;
    const stopping = h.emit("session_shutdown", "quit");
    assert.equal(signal.aborted, true);
    assert.equal(h.calls.filter(([cmd, args]) => cmd === "hc" && args[0] === "label").length, 2);
    release.resolve();
    await stopping;
    assert.deepEqual(h.calls.slice(-2), [clearName, renameTab("")]);
    assert.equal(h.titles.includes("fix-agent-name"), false);
  });
});
