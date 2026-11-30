// The press-and-hold finder runs in the page, so this drives the shipped
// function against a tiny fake DOM rather than a copy of the matcher.
import { extractFunction, compile } from "./_extract.mjs";

let fail = 0;
const ok = (c, m) => { console.log((c ? "  PASS " : "  FAIL ") + m); if (!c) fail++; };

function makeDom(root) {
  const elements = [];
  function adopt(node, parent) {
    node.nodeType = 1;
    node.parentElement = parent;
    node.children = node.children || [];
    node.childNodes = node.childNodes || [];
    node.attrs = node.attrs || {};
    node.style = node.style || {};
    node.rect = node.rect || { left: 0, top: 0, width: 40, height: 20 };
    node.innerText = node.innerText || "";
    if (node.text && !node.childNodes.length) {
      node.childNodes.push({ nodeType: 3, textContent: node.text });
      if (!node.innerText) node.innerText = node.text;
    }
    node.getAttribute = (n) => node.attrs[n] ?? null;
    node.getBoundingClientRect = () => ({ ...node.rect });
    node.scrollIntoView = () => {};
    node.closest = (sel) => {
      const wants = sel.split(",").map((s) => s.trim());
      let cur = node;
      while (cur) {
        const tag = (cur.tagName || "").toLowerCase();
        const role = cur.attrs && cur.attrs.role;
        if (wants.some((w) => w === tag || (w === "[role='button']" && role === "button") || w.startsWith("input") && tag === "input")) {
          return cur;
        }
        cur = cur.parentElement;
      }
      return null;
    };
    elements.push(node);
    for (const child of node.children) adopt(child, node);
    if (node.shadowRoot) {
      node.shadowRoot.children = node.shadowRoot.children || [];
      for (const child of node.shadowRoot.children) adopt(child, node);
    }
    return node;
  }
  const body = adopt(root, null);
  globalThis.innerWidth = 1200;
  globalThis.innerHeight = 800;
  globalThis.getComputedStyle = (el) => ({
    display: el.style.display || "block",
    visibility: el.style.visibility || "visible",
    opacity: el.style.opacity ?? "1",
  });
  globalThis.document = { body };
  return body;
}

const findPressHoldInFrame = compile(
  extractFunction("findPressHoldInFrame"),
  {},
  "findPressHoldInFrame"
);

console.log("== finder: PRESS & HOLD button, not the page around it ==");
{
  makeDom({
    tagName: "BODY",
    rect: { left: 0, top: 0, width: 1200, height: 800 },
    innerText: "Are you a person or a robot? PRESS & HOLD Please try again",
    children: [
      {
        tagName: "P",
        text: "Are you a person or a robot?",
        rect: { left: 400, top: 200, width: 400, height: 40 },
      },
      {
        tagName: "BUTTON",
        innerText: "PRESS & HOLD",
        rect: { left: 460, top: 320, width: 280, height: 64 },
        children: [
          {
            tagName: "SPAN",
            text: "PRESS & HOLD",
            rect: { left: 520, top: 336, width: 180, height: 32 },
          },
        ],
      },
    ],
  });
  const hit = findPressHoldInFrame();
  ok(hit && hit.x === 600 && hit.y === 352, `holds the button centre (got ${hit && hit.x},${hit && hit.y})`);
  ok(hit && /press\s*&\s*hold/i.test(hit.text), `reports the button text (got ${hit && JSON.stringify(hit.text)})`);
}

console.log("== finder: hidden and page-sized matches are ignored ==");
{
  makeDom({
    tagName: "BODY",
    rect: { left: 0, top: 0, width: 1200, height: 800 },
    children: [
      {
        tagName: "DIV",
        text: "PRESS & HOLD",
        style: { display: "none" },
        rect: { left: 10, top: 10, width: 200, height: 40 },
      },
      {
        tagName: "DIV",
        text: "press and hold somewhere in a long article that keeps going past the limit of a button label so this cannot be the control",
        rect: { left: 10, top: 80, width: 300, height: 80 },
      },
    ],
  });
  ok(findPressHoldInFrame() === null, "no visible button-sized match");
}

console.log("== finder: open shadow root and a role=button ==");
{
  makeDom({
    tagName: "BODY",
    rect: { left: 0, top: 0, width: 1200, height: 800 },
    children: [
      {
        tagName: "DIV",
        rect: { left: 0, top: 0, width: 40, height: 40 },
        shadowRoot: {
          children: [
            {
              tagName: "DIV",
              attrs: { role: "button", "aria-label": "길게 누르기" },
              rect: { left: 100, top: 200, width: 160, height: 48 },
            },
          ],
        },
      },
    ],
  });
  const hit = findPressHoldInFrame();
  ok(hit && hit.x === 180 && hit.y === 224, `shadow button centre (got ${hit && hit.x},${hit && hit.y})`);
}

if (fail) {
  console.error(`\n${fail} FAILED`);
  process.exit(1);
}
console.log("\nALL PRESS-HOLD FINDER TESTS PASSED");
