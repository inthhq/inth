import {
  copyFileSync,
  existsSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

import { pageCSS, pageHTML } from "@cookiebench/fixture-support/page";

const require = createRequire(import.meta.url);
const sdkPkg = require.resolve("@inth/sdk/package.json");
const browserDist = path.join(path.dirname(sdkPkg), "lib/browser/dist");
const outDir = path.resolve("dist");
const inthOut = path.join(outDir, "inth");

rmSync(outDir, { force: true, recursive: true });
mkdirSync(inthOut, { recursive: true });

for (const file of [
  "inth.js",
  "inth.card.js",
  "inth.strip.js",
  "inth.pill.js",
  "inth.drawer.js",
  "inth.engine.js",
  "inth.session.js",
]) {
  const src = path.join(browserDist, file);
  if (existsSync(src)) {
    copyFileSync(src, path.join(inthOut, file));
  }
}

const interactionScript = `(function () {
  window.__cookiebench = window.__cookiebench || {
    allowedCategories: [],
    consent: "unset",
    scripts: [],
  };
  var action = document.querySelector("#page-action");
  if (action && action.dataset.interactionInstalled !== "true") {
    action.dataset.interactionInstalled = "true";
    action.addEventListener("click", function () {
      window.__cookiebench.pageActionAt = performance.now();
      var output = document.querySelector("#page-result");
      if (output) output.textContent = "Reading list updated";
    });
  }
  var workload = document.createElement("script");
  workload.dataset.osano = "ESSENTIAL";
  workload.type = "module";
  workload.src = "/page-assets/reading-list.js";
  document.head.append(workload);
})();`;

const bridgeScript = `(function () {
  var workloadMap = { analytics: "measurement", marketing: "marketing" };
  function pick(record) {
    var out = {};
    if (!record) return out;
    for (var k in record) {
      if (workloadMap[k]) out[workloadMap[k]] = record[k];
    }
    return out;
  }
  function updateBridge(snapshot) {
    var bridge = (window.__cookiebench = window.__cookiebench || {
      allowedCategories: [],
      consent: "unset",
      scripts: [],
    });
    var perms = pick(snapshot.effectivePermissions);
    bridge.allowedCategories = Object.keys(perms).filter(function (c) {
      return c !== "necessary" && perms[c];
    });
    var explicit = snapshot.explicitChoice && pick(snapshot.explicitChoice.categories);
    var choices = explicit
      ? Object.keys(explicit)
          .filter(function (c) { return c !== "necessary"; })
          .map(function (c) { return explicit[c]; })
      : [];
    bridge.consent = "unset";
    if (snapshot.explicitChoice && choices.length) {
      if (choices.every(function (c) { return c.value; })) {
        bridge.consent = "accepted";
      } else if (choices.every(function (c) { return !c.value; })) {
        bridge.consent = "rejected";
      } else {
        bridge.consent = "custom";
      }
    }
    bridge.ready = snapshot.resolution && snapshot.resolution.status === "matched";
    if (bridge.ready && bridge.resolvedAt === undefined) {
      bridge.resolvedAt = performance.now();
    }
    document.documentElement.dataset.consentReady = String(Boolean(bridge.ready));
  }
  var current = new URL(window.location.href);
  var count = Number(current.searchParams.get("scripts") || 2);
  var token = current.searchParams.get("token") || current.searchParams.get("cbToken") || "fixture";
  var scripts = [];
  for (var i = 0; i < count; i += 1) {
    var purpose = i % 2 === 0 ? "analytics" : "marketing";
    var workloadCategory = i % 2 === 0 ? "measurement" : "marketing";
    var q = new URLSearchParams({ category: workloadCategory, id: "script-" + i, token: token });
    scripts.push({ category: purpose, id: "script-" + i, purpose: purpose, src: "/controlled/script?" + q.toString() });
  }
  window.inth = window.inth || [];
  window.inth.push([
    "config",
    {
      consentCategories: ["necessary", "analytics", "marketing"],
      scripts: scripts,
    },
  ]);
  window.inth.push(["subscribe", updateBridge]);
  document.addEventListener("DOMContentLoaded", function () {
    var reopen = document.getElementById("reopen-preferences");
    if (reopen) {
      reopen.addEventListener("click", function () {
        if (window.inth && typeof window.inth.openDialog === "function") {
          window.inth.openDialog();
        } else if (Array.isArray(window.inth)) {
          window.inth.push(["openDialog"]);
        }
      });
    }
    var withdraw = document.getElementById("withdraw-consent");
    if (withdraw) {
      withdraw.addEventListener("click", function () {
        if (window.inth && typeof window.inth.rejectAll === "function") {
          window.inth.rejectAll();
        } else if (Array.isArray(window.inth)) {
          window.inth.push(["rejectAll"]);
        }
      });
    }
  });
})();`;

const baselineHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Field notes</title>
    <style>${pageCSS}</style>
  </head>
  <body>
    <div>${pageHTML}</div>
    <script>${interactionScript}</script>
  </body>
</html>
`;

const consentHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Field notes</title>
    <style>${pageCSS}</style>
    <script>${bridgeScript}</script>
    <script src="/inth/inth.js" data-project-url="http://127.0.0.1:4514" defer></script>
  </head>
  <body>
    <div>${pageHTML}</div>
    <div>
      <button id="reopen-preferences" type="button">Privacy preferences</button>
      <button id="withdraw-consent" type="button">Withdraw optional consent</button>
    </div>
    <script>${interactionScript}</script>
  </body>
</html>
`;

writeFileSync(path.join(outDir, "baseline.html"), baselineHtml);
writeFileSync(path.join(outDir, "index.html"), consentHtml);
