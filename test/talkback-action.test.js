// The in-repository workflow helper must use the real checker, bound payloads and keep issue text out of logs.
"use strict";
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.join(__dirname, "..");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "talkback-action-"));
const eventPath = path.join(dir, "event.json"), outputPath = path.join(dir, "output"), summaryPath = path.join(dir, "summary");
function run(issue, repository) {
  fs.writeFileSync(eventPath, JSON.stringify({ issue: { labels:[{name:"accessibility"}], ...issue }, repository }));
  fs.rmSync(outputPath, { force: true }); fs.rmSync(summaryPath, { force: true });
  return spawnSync(process.execPath, [path.join(root, "scripts/talkback-action.js")], {
    encoding: "utf8", env: Object.assign({}, process.env, { GITHUB_EVENT_PATH: eventPath, GITHUB_OUTPUT: outputPath, GITHUB_STEP_SUMMARY: summaryPath, CUEREPORT_POST_COMMENT:"false" }),
  });
}
try {
  const hostile = "$(touch " + path.join(dir, "executed") + ")\n<script>alert(1)</script>";
  const result = run({ number: 12, title: "TalkBack label issue", body: "TalkBack used.\n" + hostile });
  assert.strictEqual(result.status, 0, result.stderr);
  assert.ok(!fs.existsSync(path.join(dir, "executed")), "issue text never reaches a shell");
  assert.ok(!result.stdout.includes(hostile) && !fs.readFileSync(summaryPath, "utf8").includes(hostile), "issue text is absent from logs and summaries");
  const output = fs.readFileSync(outputPath, "utf8");
  assert.match(output, /^number=12$/m);
  assert.match(output, /^checked=true$/m);
  assert.match(output, /^missing=.*$/m);
  assert.match(output, /^composer=$/m);
  assert(!output.includes(hostile) && !output.includes('text='), 'private workflow output never contains issue text or an encoded report URL');
  const publicRun = run({number:12,title:'Public issue',body:'TalkBack',html_url:'https://github.com/acme/app/issues/12'}, {private:false});
  assert.strictEqual(publicRun.status,0,publicRun.stderr);
  assert.match(fs.readFileSync(outputPath,'utf8'), /^composer=https:.*\?source=https%3A%2F%2Fgithub.com%2Facme%2Fapp%2Fissues%2F12$/m);
  run({number:12,title:'Private issue',body:'PRIVATE',html_url:'https://github.com/acme/app/issues/12'}, {private:true});
  assert.match(fs.readFileSync(outputPath,'utf8'), /^composer=$/m);
  const large = run({ number: 13, title: "Oversized", body: "x".repeat(64001) });
  assert.strictEqual(large.status, 0, large.stderr);
  assert.match(fs.readFileSync(outputPath, "utf8"), /^checked=false\nmissing=\ncomposer=$/m);
  console.log("TalkBack action tests passed (hostile issue text, bounded body)");
} finally { fs.rmSync(dir, { recursive: true, force: true }); }

const {buildCheck, syncComment} = require("../scripts/talkback-action.js");
const {loadReports} = require("../scripts/lib.js");
const {variant} = require("../src/core.js");
const reports = loadReports();
const completeReport = reports.find(report => report.id === "WP-20770");
const noVersionReport = reports.find(report => report.id === "WP-11161");
const issue = report => ({number: report.number, title:report.title, body:report.body, labels:[{name:"accessibility"}]});
const complete = buildCheck(issue(completeReport));
const noSteps = buildCheck({...issue(completeReport), body:variant(completeReport,"no_steps")});
const noVersion = buildCheck({...issue(noVersionReport), number:complete.number});
assert.deepStrictEqual(complete.missing, []);
assert.strictEqual(complete.comment, "");
assert.deepStrictEqual(noSteps.missing, ["steps","srSteps"]);
assert.deepStrictEqual(noVersion.missing, ["appVersion"]);
assert.match(noSteps.comment, /steps, srSteps/);
assert.match(noVersion.comment, /appVersion/);
assert.ok(!noSteps.comment.includes(completeReport.title));
assert.strictEqual(buildCheck({...issue(completeReport),labels:[]}).checked, false);
assert.strictEqual(buildCheck({...issue(completeReport),labels:[{name:"a11y"}]}, null, "a11y").checked, true);

(async () => {
  let existing;
  const events = [];
  const api = async (path, method = "GET", payload) => {
    if (method === "GET") {
      // Ignore an issue participant who copied the marker.
      return [{id:87, user:{type:"User",login:"participant"}, body:noSteps.comment}, ...(existing ? [existing] : [])];
    }
    events.push({path, method});
    if (method === "DELETE") { existing = null; return null; }
    existing = {id:21, user:{type:"Bot",login:"github-actions[bot]"}, body:payload.body};
    return existing;
  };
  assert.strictEqual(await syncComment(api, complete), "complete");
  assert.strictEqual(await syncComment(api, noSteps), "created");
  assert.strictEqual(await syncComment(api, noSteps), "unchanged");
  assert.strictEqual(await syncComment(api, noVersion), "updated");
  assert.strictEqual(await syncComment(api, complete), "removed");
  assert.deepStrictEqual(events, [
    {path:"/issues/20770/comments",method:"POST"},
    {path:"/issues/comments/21",method:"PATCH"},
    {path:"/issues/comments/21",method:"DELETE"}
  ]);
  console.log("Three public comment-builder fixtures and five feedback transitions passed.");
})().catch(error => { console.error(error); process.exitCode = 1; });
