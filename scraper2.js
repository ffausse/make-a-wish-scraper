const puppeteer = require("puppeteer");
const fs = require("fs");
const path = require("path");

const EVENT_ID = 1628;
const BASE_URL = "https://makeawishca.donordrive.com";
const OUTPUT_DIR = path.join(__dirname, "output");

function arrayToCSV(data, headers) {
  const escapeCSV = (value) => {
    if (value === null || value === undefined) return "";

    const text = String(value);

    return `"${text.replace(/"/g, '""')}"`;
  };

  const rows = [headers.map(escapeCSV).join(",")];

  for (const row of data) {
    rows.push(
      headers.map((header) => escapeCSV(row[header])).join(",")
    );
  }

  return rows.join("\n") + "\n";
}

function escapeHTML(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function convertJSONToHtmlTable(data, headers) {
  const tableHeaders = headers
    .map((header) => `<th>${escapeHTML(header)}</th>`)
    .join("");

  const tableRows = data
    .map((row) => {
      const cells = headers
        .map((header) => `<td>${escapeHTML(row[header])}</td>`)
        .join("");

      return `<tr>${cells}</tr>`;
    })
    .join("\n");

  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Make-A-Wish - Événement ${EVENT_ID}</title>
  <style>
    body {
      font-family: Arial, sans-serif;
      margin: 20px;
    }

    table {
      border-collapse: collapse;
      width: 100%;
    }

    th, td {
      border: 1px solid #ddd;
      padding: 8px;
      text-align: left;
    }

    th {
      background-color: #f2f2f2;
    }

    tr:nth-child(even) {
      background-color: #fafafa;
    }
  </style>
</head>
<body>
  <h1>Make-A-Wish - Événement ${EVENT_ID}</h1>
  <table>
    <thead>
      <tr>${tableHeaders}</tr>
    </thead>
    <tbody>
      ${tableRows}
    </tbody>
  </table>
  ${data.length === 0 ? "<p>Aucune donnée disponible.</p>" : ""}
</body>
</html>`;
}

async function main() {
  let browser;

  try {
    console.log(`Starting scraper for event ${EVENT_ID}...`);

    browser = await puppeteer.launch({
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    });

    const page = await browser.newPage();

    page.on("console", (msg) => {
      if (["error", "warning"].includes(msg.type())) {
        console.log(`[Browser ${msg.type()}] ${msg.text()}`);
      }
    });

    page.on("pageerror", (error) => {
      console.error("[Browser Page Error]", error.message);
    });

    const pageUrl =
      `${BASE_URL}/index.cfm?` +
      `fuseaction=donorDrive.search&filter=team&eventID=${EVENT_ID}`;

    console.log("Opening event page...");

    const navigationResponse = await page.goto(pageUrl, {
      waitUntil: "domcontentloaded",
      timeout: 60000,
    });

    console.log(
      "Page HTTP status:",
      navigationResponse?.status() ?? "unknown"
    );

    if (!navigationResponse?.ok()) {
      throw new Error(
        `Event page returned HTTP ${navigationResponse?.status()}`
      );
    }

    console.log("Fetching teams and participants...");

    const results = await page.evaluate(async (eventId) => {
      const baseUrl = "https://makeawishca.donordrive.com";

      const currentUnixTime = () => Date.now();

      async function fetchJSON(url, description) {
        const response = await fetch(url, {
          credentials: "same-origin",
          headers: {
            Accept: "application/json",
          },
        });

        if (!response.ok) {
          const body = await response.text();

          throw new Error(
            `${description}: HTTP ${response.status} ${response.statusText}. ` +
            `Response: ${body.slice(0, 300)}`
          );
        }

        const contentType = response.headers.get("content-type") || "";

        if (!contentType.includes("json")) {
          throw new Error(
            `${description}: Unexpected content type ${contentType}`
          );
        }

        return response.json();
      }

      async function fetchTeamMembers(teams) {
        const members = [];

        for (const team of teams) {
          console.log(`Getting team members for ${team.name}`);

          const url =
            `${baseUrl}/api/1.3/teams/${encodeURIComponent(team.id)}/participants` +
            `?limit=10&offset=0` +
            `&orderBy=${encodeURIComponent("sumDonations DESC, displayName ASC")}` +
            `&_=${currentUnixTime()}`;

          try {
            const data = await fetchJSON(
              url,
              `Participants for ${team.name}`
            );

            if (!Array.isArray(data)) {
              console.error(
                `Invalid participants response for ${team.name}: ` +
                JSON.stringify(data).slice(0, 300)
              );
              continue;
            }

            for (const member of data) {
              members.push({
                teamName: member.teamName ?? team.name,
                memberName: member.displayName ?? "",
                donations: member.sumDonations ?? 0,
              });
            }

            console.log(
              `Found ${data.length} participants for ${team.name}`
            );
          } catch (error) {
            console.error(
              `Failed to fetch participants for ${team.name}: ${error.message}`
            );
          }
        }

        return members;
      }

      const where = "(name LIKE '%desjardins%')";

      const teamsUrl =
        `${baseUrl}/api/1.1/events/${eventId}/teams` +
        `?where=${encodeURIComponent(where)}` +
        `&orderBy=${encodeURIComponent("name ASC")}` +
        `&limit=100` +
        `&_=${currentUnixTime()}`;

      console.log("Fetching teams...");

      const teamsData = await fetchJSON(teamsUrl, "Teams API");

      if (!Array.isArray(teamsData)) {
        throw new Error(
          "Teams API returned an unexpected format: " +
          JSON.stringify(teamsData).slice(0, 500)
        );
      }

      const teams = teamsData.map((team) => ({
        name: team.name ?? "",
        donations: team.sumDonations ?? 0,
        id: team.teamID,
      }));

      console.log(`Found ${teams.length} teams.`);

      const members = await fetchTeamMembers(teams);

      console.log(`Found ${members.length} participants.`);

      return {
        teams: teams.map((team) => ({
          name: team.name,
          donations: team.donations,
        })),
        members,
      };
    }, EVENT_ID);

    const teamHeaders = ["name", "donations"];
    const memberHeaders = ["teamName", "memberName", "donations"];

    fs.mkdirSync(OUTPUT_DIR, { recursive: true });

    const teamsCSV = arrayToCSV(results.teams, teamHeaders);
    const membersCSV = arrayToCSV(results.members, memberHeaders);

    fs.writeFileSync(
      path.join(OUTPUT_DIR, "teams.csv"),
      teamsCSV,
      "utf8"
    );

    fs.writeFileSync(
      path.join(OUTPUT_DIR, "members.csv"),
      membersCSV,
      "utf8"
    );

    fs.writeFileSync(
      path.join(OUTPUT_DIR, "teams.txt"),
      teamsCSV,
      "utf8"
    );

    fs.writeFileSync(
      path.join(OUTPUT_DIR, "members.txt"),
      membersCSV,
      "utf8"
    );

    const teamsHTML = convertJSONToHtmlTable(
      results.teams,
      teamHeaders
    );

    const membersHTML = convertJSONToHtmlTable(
      results.members,
      memberHeaders
    );

    fs.writeFileSync(
      path.join(OUTPUT_DIR, "teams.html"),
      teamsHTML,
      "utf8"
    );

    fs.writeFileSync(
      path.join(OUTPUT_DIR, "members.html"),
      membersHTML,
      "utf8"
    );

    fs.writeFileSync(
      path.join(OUTPUT_DIR, "index.html"),
      teamsHTML,
      "utf8"
    );

    console.log("Scraping completed successfully.");
    console.log(`Teams: ${results.teams.length}`);
    console.log(`Participants: ${results.members.length}`);
    console.log(`Files saved to ${OUTPUT_DIR}`);
  } catch (error) {
    console.error("Scraper failed:", error.message);
    process.exitCode = 1;
  } finally {
    if (browser) {
      console.log("Closing browser...");
      await browser.close();
    }
  }
}

main();
