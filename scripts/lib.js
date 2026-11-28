// Shared helpers for the command-line scripts. No dependencies beyond Node.js 18+.
"use strict";
const { createHash } = require("node:crypto");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const T = require(path.join(ROOT, "src", "core.js"));
const CONDITIONS = ["full", "no_steps", "no_version", "neither"];
const APPS = {
  WP: { name: "WordPress for Android", repo: "wordpress-mobile/WordPress-Android", file: "data/raw_wp.txt" },
  AP: { name: "AntennaPod", repo: "AntennaPod/AntennaPod", file: "data/raw_ap.txt" },
};

const rel = (...p) => path.join(ROOT, ...p);
const read = (p) => fs.readFileSync(rel(p), "utf8");

// Hash rendered templates with fixed synthetic inputs, including the optional app name
// and body-length boundary. Never hash a user's report as prompt provenance.
function promptDigest() {
  const examples = [
    T.prompt("Example title", "", ""),
    T.prompt("Example title", "x".repeat(T.MAX_BODY + 1), "Example app"),
  ];
  return createHash("sha256").update(JSON.stringify(examples)).digest("hex");
}

// Parse both raw dumps (the source of truth) into report objects.
function loadReports() {
  const out = [];
  for (const key of Object.keys(APPS)) out.push(...T.parseRaw(read(APPS[key].file), APPS[key].repo));
  return out;
}

// Read one saved run: results/runs/<id>/meta.json and items/<report>.json
function loadRun(id) {
  const dir = rel("results", "runs", id);
  if (!fs.existsSync(dir)) throw new Error("No run named " + id + " in results/runs/");
  const meta = { model: null, prompt_sha256: null, ...JSON.parse(fs.readFileSync(path.join(dir, "meta.json"), "utf8")) };
  const items = {};
  const itemsDir = path.join(dir, "items");
  if (fs.existsSync(itemsDir)) {
    for (const f of fs.readdirSync(itemsDir).filter((x) => x.endsWith(".json")).sort()) {
      const d = JSON.parse(fs.readFileSync(path.join(itemsDir, f), "utf8"));
      items[f.replace(/\.json$/, "")] = (d.data || d).answers || {};
    }
  }
  return { id, meta, items };
}

function listRuns() {
  const dir = rel("results", "runs");
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((x) => fs.existsSync(path.join(dir, x, "meta.json"))).sort() : [];
}

// The newest run made with the fixed removal rules (method 2), or undefined. Run names do not sort by date.
function latestRun() {
  const runs = listRuns().map(loadRun).filter((r) => r.meta.method === 2);
  runs.sort((a, b) => (b.meta.created || "").localeCompare(a.meta.created || ""));
  return runs.length ? runs[0].id : undefined;
}

// JSON for a <script type="application/json"> block. Every "<" is escaped, so text in the data
// (for example "</script>" or "<!--" in an issue body) can't end or change the element it sits in.
const safeJson = (o) => JSON.stringify(o).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

module.exports = { ROOT, safeJson, T, CONDITIONS, APPS, rel, read, loadReports, loadRun, listRuns, latestRun, promptDigest };
