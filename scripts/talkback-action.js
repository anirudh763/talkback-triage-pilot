#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const checker = require("../src/checker.js");

const MAX_EVENT_BYTES = 1024 * 1024;
const MARKER = "<!-- cuereport:talkback-check -->";
const BOT = "github-actions[bot]";

function buildCheck(issue, repository, label = "accessibility") {
  if (!issue || !Number.isSafeInteger(issue.number) || issue.number < 1 || typeof issue.title !== "string") {
    throw new Error("This workflow requires a GitHub issue event");
  }
  const body = typeof issue.body === "string" ? issue.body : "";
  const matches = issue.labels?.some(entry => entry.name === label);
  const analysis = matches && issue.title.length <= 1000 && body.length <= checker.MAX_INPUT
    ? checker.analyze({title: issue.title, body}) : null;
  const missing = analysis ? analysis.items
    .filter(item => item.required && (item.status === "partial" || item.status === "notfound"))
    .map(item => item.key) : [];
  const publicSource = repository?.private === false && typeof issue.html_url === "string" &&
    /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/issues\/[1-9][0-9]*$/.test(issue.html_url)
    ? issue.html_url : "";
  const composer = publicSource && analysis
    ? "https://talkback-triage-pilot.vercel.app/workbench?source=" + encodeURIComponent(publicSource) : "";
  const comment = missing.length ? [
    MARKER,
    "CueReport found required details to review: " + missing.join(", ") + ".",
    composer ? "[Review this issue in CueReport](" + composer + ")" : "",
    "This checklist records missing evidence. Reproduction and impact still need human review."
  ].filter(Boolean).join("\n\n") : "";
  return {number:issue.number, checked:!!analysis, matches:!!matches, missing, composer, comment};
}

async function syncComment(api, result) {
  if (!result.checked) return "skipped";
  const issue = "/issues/" + result.number + "/comments";
  for (let page = 1; page <= 100; page++) {
    const comments = await api(issue + "?per_page=100&page=" + page);
    const existing = comments.find(comment => comment.user?.type === "Bot" &&
      comment.user.login === BOT && comment.body?.startsWith(MARKER + "\n"));
    if (existing) {
      const path = "/issues/comments/" + existing.id;
      if (!result.comment) { await api(path, "DELETE"); return "removed"; }
      if (existing.body === result.comment) return "unchanged";
      await api(path, "PATCH", {body:result.comment});
      return "updated";
    }
    if (comments.length < 100) {
      if (!result.comment) return "complete";
      await api(issue, "POST", {body:result.comment});
      return "created";
    }
  }
  throw new Error("Comment history exceeded the search limit. No comment posted.");
}

function githubApi(repository, token) {
  if (!token || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository || "")) {
    throw new Error("Posting requires the default GitHub token and repository");
  }
  return async (path, method = "GET", body) => {
    const response = await fetch("https://api.github.com/repos/" + repository + path, {
      method, redirect:"error", signal:AbortSignal.timeout(15000),
      headers:{accept:"application/vnd.github+json", authorization:"Bearer " + token, "content-type":"application/json"},
      body:body === undefined ? undefined : JSON.stringify(body)
    });
    if (!response.ok) throw new Error("GitHub issue request failed with HTTP " + response.status);
    return response.status === 204 ? null : response.json();
  };
}

async function main() {
  const path = process.env.GITHUB_EVENT_PATH;
  if (!path) throw new Error("GITHUB_EVENT_PATH is required");
  if (fs.statSync(path).size > MAX_EVENT_BYTES) throw new Error("GitHub event payload exceeds 1 MiB");
  const event = JSON.parse(fs.readFileSync(path, "utf8"));
  const label = process.env.CUEREPORT_LABEL || "accessibility";
  let result = buildCheck(event.issue, event.repository, label);
  let feedback = "off";
  if (process.env.CUEREPORT_POST_COMMENT === "true") {
    const api = githubApi(process.env.GITHUB_REPOSITORY, process.env.CUEREPORT_GITHUB_TOKEN);
    const issue = await api("/issues/" + result.number);
    result = buildCheck(issue, event.repository, label);
    feedback = await syncComment(api, result);
  }
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT,
    "number=" + result.number + "\nchecked=" + result.checked + "\nmissing=" + result.missing.join(",") + "\ncomposer=" + result.composer + "\n");
  if (process.env.GITHUB_STEP_SUMMARY) {
    const summary = !result.matches ? "Skipped: issue lacks the configured label."
      : !result.checked ? "Skipped: issue title or body exceeds the checker's input limit."
      : result.missing.length ? "Required details to review: " + result.missing.join(", ") + "."
      : "No required report details were marked missing by the deterministic checker.";
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, "### TalkBack report check\n\nIssue #" + result.number + " — " + summary + "\n\nComment: " + feedback + ".\n");
  }
  // Issue titles and report text stay out of workflow logs.
  console.log(JSON.stringify({issue:result.number, checked:result.checked, missing:result.missing, feedback}));
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = {buildCheck, syncComment};
