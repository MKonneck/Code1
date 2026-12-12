/**
 * Local preview of the web app against the Weekly Budgets xlsx.
 * Uses the same .gs files as Apps Script, with a fake spreadsheet.
 * Nothing here is deployed and nothing is written back to the xlsx.
 */
const fs = require("fs");
const http = require("http");
const path = require("path");
const { findXlsx, loadFixture, loadContext } = require("../test/harness");

const root = path.join(__dirname, "..");
const port = Number(process.env.PORT) || 8765;
const xlsx = findXlsx();
if (!xlsx) {
  console.error("Set BUDGET_XLSX to the Weekly Budgets export.");
  process.exit(1);
}

const ctx = loadContext(loadFixture(xlsx));
ctx.WEBAPP_TODAY_OVERRIDE = detroitToday();

function detroitToday() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Detroit",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());
  const grab = (type) => parts.find((part) => part.type === type).value;
  return grab("year") + "-" + grab("month") + "-" + grab("day");
}

function page() {
  let html = fs.readFileSync(path.join(root, "WebApp.html"), "utf8");
  html = html.replace("<?!= webappInclude_('WebAppStyles'); ?>", fs.readFileSync(path.join(root, "WebAppStyles.html"), "utf8"));
  html = html.replace(
    "<?!= webappInclude_('WebAppClient'); ?>",
    "<script>window.WEBAPP_PREVIEW = true;</script>\n" + fs.readFileSync(path.join(root, "WebAppClient.html"), "utf8")
  );
  return html;
}

const allowed = {
  webappGetHome: true,
  webappGetHistory: true,
  webappSaveMove: true,
  webappSaveIncome: true,
  webappAssign: true,
  webappSaveSettings: true
};

const server = http.createServer((req, res) => {
  if (req.method === "GET" && (req.url === "/" || req.url.startsWith("/#"))) {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(page());
    return;
  }
  if (req.method === "POST" && req.url === "/api") {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      try {
        const payload = JSON.parse(body || "{}");
        if (!allowed[payload.name]) throw new Error("Unknown call.");
        const result = ctx[payload.name](payload.arg);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ result: result }));
      } catch (err) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: err.message || String(err) }));
      }
    });
    return;
  }
  res.writeHead(404);
  res.end("Not found");
});

server.listen(port, "127.0.0.1", () => {
  console.log("Budget preview at http://127.0.0.1:" + port + "/");
  console.log("Today " + ctx.WEBAPP_TODAY_OVERRIDE);
});
