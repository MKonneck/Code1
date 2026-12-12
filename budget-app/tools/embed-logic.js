const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const logic = fs.readFileSync(path.join(root, "WebAppLogic.gs"), "utf8").trim();
const clientPath = path.join(root, "WebAppClient.html");
const html = fs.readFileSync(clientPath, "utf8");
const start = "/* BEGIN SHARED LOGIC */";
const end = "/* END SHARED LOGIC */";
const i = html.indexOf(start);
const j = html.indexOf(end);
if (i < 0 || j < 0 || j < i) {
  console.error("Shared-logic markers are missing from WebAppClient.html");
  process.exit(1);
}
const next = html.slice(0, i + start.length) + "\n" + logic + "\n" + html.slice(j);
fs.writeFileSync(clientPath, next);
console.log("Embedded WebAppLogic.gs into WebAppClient.html");
