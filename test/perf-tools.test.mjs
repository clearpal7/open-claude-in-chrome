// The tools added for parallel, long-running automation, run against the
// SHIPPED handler bodies with chrome.* and cdp() mocked:
//   - navigate milestones (commit / domcontentloaded) only count for the page
//     being navigated TO
//   - wait_for polls from the worker, treats a torn-down context as "not yet",
//     and reports a timeout instead of throwing
//   - tabs_create_mcp({ownWindow}) opens an unfocused window and does not group
//   - read_network_response only returns FINISHED responses
import { extractMethod, extractFunction } from "./_extract.mjs";
let fail = 0; const ok = (c, m) => { console.log((c ? "  PASS " : "  FAIL ") + m); if (!c) fail++; };

const api = [];
const state = { tabs: [{ id: 100, windowId: 7, groupId: 55 }], nextWin: 20 };
const chrome = {
  tabs: {
    get: async (id) => { const t = state.tabs.find((t) => t.id === id); if (!t) throw new Error("no tab"); return t; },
    query: async () => state.tabs.filter((t) => t.groupId === 55),
    create: async (o) => { api.push(["tabs.create", o]); return { id: 999, windowId: o.windowId }; },
    group: async (o) => { api.push(["tabs.group", o]); return 55; },
  },
  windows: { create: async (o) => { api.push(["windows.create", o]); const tab = { id: 500 + state.nextWin, windowId: state.nextWin++ }; state.tabs.push(tab); return { id: tab.windowId, tabs: [tab] }; } },
  storage: { session: { set: async (v) => api.push(["session.set", v]), get: async () => ({}) } },
};
const cdpCalls = []; let cdpScript = [];
const cdp = async (tabId, method, params) => { cdpCalls.push([method, params]); const next = cdpScript.shift(); if (next instanceof Error) throw next; return next ?? { result: { value: null } }; };
const sleeps = []; const sleep = async (ms) => { sleeps.push(ms); };
const networkRequests = new Map(); const navWaiters = new Map();

const src = [
  extractFunction("armNavWaiter"), extractFunction("onNavEvent"), extractFunction("persistOwnWindowTabs"),
  ...["wait_for", "tabs_create_mcp", "read_network_response"].map((m) => `const H_${m} = { ${extractMethod(m)} };`),
].join("\n\n");
const H = new Function("chrome", "cdp", "sleep", "networkRequests", "navWaiters", "isInGroup", "ensureAttached", "ensureDomain",
  "ensureTabGroup", "formatTabContext", "tabGroupId", "tabGroupTabs", "ownWindowTabs", "ownTabsHydrated", "OWN_TABS_KEY",
  src + "; return { armNavWaiter, onNavEvent, wait_for: H_wait_for.wait_for, tabs_create_mcp: H_tabs_create_mcp.tabs_create_mcp, read_network_response: H_read_network_response.read_network_response };")(
  chrome, cdp, sleep, networkRequests, navWaiters, async () => true, async () => {}, async () => {},
  async () => {}, (tabs) => ({ content: [{ type: "text", text: JSON.stringify(tabs.map((t) => t.id)) }] }), 55, new Set([100]), new Set(), Promise.resolve(), "k");
const settled = async (p) => Promise.race([p.then(() => true), new Promise((r) => setTimeout(() => r(false), 20))]);

console.log("== navigate milestones ==");
let w = H.armNavWaiter(1, "domcontentloaded");
H.onNavEvent(1, "Page.domContentEventFired", {});
ok(!(await settled(w.promise)), "DOMContentLoaded of the page being LEFT does not satisfy the wait");
H.onNavEvent(1, "Page.frameNavigated", { frame: { id: "sub", parentId: "top" } });
H.onNavEvent(1, "Page.domContentEventFired", {});
ok(!(await settled(w.promise)), "a subframe navigation is not the commit");
H.onNavEvent(1, "Page.frameNavigated", { frame: { id: "top" } });
ok(!(await settled(w.promise)), "commit alone does not satisfy domcontentloaded");
H.onNavEvent(1, "Page.domContentEventFired", {});
ok(await settled(w.promise), "resolves on DOMContentLoaded after the top-frame commit");
ok(!navWaiters.has(1), "waiter is removed once satisfied");
w = H.armNavWaiter(2, "commit");
H.onNavEvent(2, "Page.frameNavigated", { frame: { id: "top" } });
ok(await settled(w.promise), "commit resolves on the top-frame navigation");
w = H.armNavWaiter(3, "commit"); w.cancel();
ok(!navWaiters.has(3), "cancel removes an unsatisfied waiter");

console.log("== wait_for ==");
cdpScript = [{ result: { value: 0 } }, new Error("Cannot find context with specified id"), { exceptionDetails: { text: "Uncaught" } }, { result: { value: { n: 3 } } }];
let r = JSON.parse((await H.wait_for({ tabId: 100, expression: "x", pollMs: 100 })).content[0].text);
ok(r.ok === true && r.value.n === 3 && r.polls === 4, `returns the first truthy value after falsy, a lost context and a page exception (${JSON.stringify(r)})`);
ok(sleeps.length === 3 && sleeps.every((ms) => ms === 100), "sleeps pollMs between looks, in the worker");
cdpScript = []; sleeps.length = 0;
r = JSON.parse((await H.wait_for({ tabId: 100, expression: "x", timeoutMs: 100, pollMs: 60 })).content[0].text);
ok(r.ok === false && r.value === null, "a timeout is reported as ok:false, not thrown");
r = await H.wait_for({ tabId: 100, expression: "  " });
ok(/expression is required/.test(r.content[0].text), "an empty expression is rejected");

console.log("== tabs_create_mcp({ownWindow}) ==");
api.length = 0;
r = await H.tabs_create_mcp({ ownWindow: true });
const win = api.find(([n]) => n === "windows.create");
ok(win && win[1].focused === false, "opens a window that does not take focus");
ok(!api.some(([n]) => n === "tabs.group" || n === "tabs.create"), "does not create a group tab or move the tab into the group");
ok(/Created new tab\. Tab ID: (\d+) \(own window\)/.test(r.content[0].text), "reports the tab id in the usual form");
ok(api.some(([n]) => n === "session.set"), "persists the id so a worker restart does not orphan the tab");

console.log("== read_network_response ==");
networkRequests.set(100, [
  { url: "https://x.test/api/search?a=1", requestId: "1", finished: true, status: 200, mimeType: "application/json" },
  { url: "https://x.test/api/search?a=2", requestId: "2", finished: false },
]);
cdpCalls.length = 0; cdpScript = [{ body: '{"fares":[1]}', base64Encoded: false }];
r = JSON.parse((await H.read_network_response({ tabId: 100, urlPattern: "/api/search" })).content[0].text);
ok(r.ok && r.body === '{"fares":[1]}' && cdpCalls[0][1].requestId === "1", "returns the body of the most recent FINISHED match, skipping one still loading");
r = JSON.parse((await H.read_network_response({ tabId: 100, urlPattern: "/nope" })).content[0].text);
ok(r.ok === false && /BEFORE navigating/.test(r.error), "no match explains that capture must be on before the navigation");
cdpScript = [{ body: "x".repeat(5000), base64Encoded: false }];
r = JSON.parse((await H.read_network_response({ tabId: 100, urlPattern: "/api/search", maxBytes: 1000 })).content[0].text);
ok(r.truncated === true && r.body.length === 1000 && r.bytes === 5000, "truncates to maxBytes and says so");

console.log(fail === 0 ? "\nALL PERF TOOL TESTS PASSED" : `\n${fail} FAILED`);
process.exit(fail ? 1 : 0);
