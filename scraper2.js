const fs = require("fs");
const path = require("path");

const EVENT_ID = 1628;
const BASE_URL = "https://makeawishca.donordrive.com";
const OUTPUT_DIR = path.join(__dirname, "output");

const PAGE_SIZE = 100;
const REQUEST_DELAY_MS = 15000;
const MAX_PAGES = 100;

const TEAM_FILTER = "desjardins";

const sleep = (ms) =>
  new Promise((resolve) => setTimeout(resolve, ms));

async function fetchJSON(url) {
  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(30000),
  });

  if (!response.ok) {
    throw new Error(
      `API HTTP ${response.status} ${response.statusText}`
    );
  }

  const data = await response.json();

  return data;
}

async function fetchAllParticipants() {
  const participants = [];
  const seenIds = new Set();

  let offset = 0;
  let completed = false;

  for (let page = 0; page < MAX_PAGES; page++) {
    const url =
      `${BASE_URL}/api/1.3/events/${EVENT_ID}/participants` +
      `?limit=${PAGE_SIZE}&offset=${offset}`;

    console.log(
      `Fetching participants: offset=${offset}, limit=${PAGE_SIZE}`
    );

    if (page > 0) {
      await sleep(REQUEST_DELAY_MS);
    }

    const data = await fetchJSON(url);

    if (!Array.isArray(data)) {
      throw new Error(
        "Unexpected API response: participants is not an array"
      );
    }

    if (data.length === 0) {
      console.log("No additional participants.");
      completed = true;
      break;
    }

    let newParticipants = 0;

    for (const participant of data) {
      const id = participant.participantID;

      if (id == null) {
        throw new Error(
          "Participant without participantID received"
        );
      }

      if (!seenIds.has(id)) {
        seenIds.add(id);
        participants.push(participant);
        newParticipants++;
      }
    }

    console.log(
      `Received ${data.length} participants, ` +
      `${newParticipants} new.`
    );

    if (newParticipants === 0) {
      throw new Error(
        "Pagination returned only duplicate participants"
      );
    }

    if (data.length < PAGE_SIZE) {
      completed = true;
      break;
    }

    offset += data.length;
  }

  if (!completed) {
    throw new Error(
      `Maximum pagination limit reached (${MAX_PAGES} pages)`
    );
  }

  return participants;
}

function processParticipants(participants) {
  const teamsMap = new Map();
  const members = [];

  for (const participant of participants) {
    const teamName = participant.teamName ?? "";

    if (
      !teamName.toLowerCase().includes(TEAM_FILTER)
    ) {
      continue;
    }

    const teamId = participant.teamID;

    if (teamId == null) {
      console.warn(
        `Skipping participant without teamID: ` +
        `${participant.participantID}`
      );
      continue;
    }

    const donationAmount = Number(
      participant.sumDonations ?? 0
    );

    if (!Number.isFinite(donationAmount)) {
      throw new Error(
        `Invalid donation amount for participant ` +
        `${participant.participantID}`
      );
    }

    if (!teamsMap.has(teamId)) {
      teamsMap.set(teamId, {
        id: teamId,
        name: teamName,
        donations: 0,
        participants: 0,
      });
    }

    const team = teamsMap.get(teamId);

    team.donations += donationAmount;
    team.participants++;

    members.push({
      teamName,
      memberName: participant.displayName ?? "",
      donations: donationAmount,
    });
  }

  const teams = Array.from(teamsMap.values())
    .map((team) => ({
      name: team.name,
      donations: Number(team.donations.toFixed(2)),
    }))
    .sort((a, b) =>
      a.name.localeCompare(b.name, "fr-CA")
    );

  members.sort((a, b) => {
    const teamComparison = a.teamName.localeCompare(
      b.teamName,
      "fr-CA"
    );

    if (teamComparison !== 0) {
      return teamComparison;
    }

    return b.donations - a.donations;
  });

  return { teams, members };
}

function escapeCSV(value) {
  if (value === null || value === undefined) {
    return "";
  }

  const text = String(value);

  return `"${text.replace(/"/g, '""')}"`;
}

function arrayToCSV(data, headers) {
  const rows = [
    headers.map(escapeCSV).join(","),
  ];

  for (const row of data) {
    rows.push(
      headers
        .map((header) => escapeCSV(row[header]))
        .join(",")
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

function convertJSONToHtmlTable(data, headers, title) {
  const tableHeaders = headers
    .map((header) =>
      `<th>${escapeHTML(header)}</th>`
    )
    .join("");

  const tableRows = data
    .map((row) => {
      const cells = headers
        .map((header) =>
          `<td>${escapeHTML(row[header])}</td>`
        )
        .join("");

      return `<tr>${cells}</tr>`;
    })
    .join("\n");

  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport"
        content="width=device-width, initial-scale=1">

  <title>${escapeHTML(title)}</title>

  <style>
    body {
      font-family: Arial, sans-serif;
      margin: 20px;
      color: #222;
    }

    h1 {
      color: #007a53;
    }

    table {
      border-collapse: collapse;
      width: 100%;
    }

    th, td {
      border: 1px solid #ddd;
      padding: 10px;
      text-align: left;
    }

    th {
      background-color: #007a53;
      color: white;
    }

    tr:nth-child(even) {
      background-color: #f5f5f5;
    }
  </style>
</head>
<body>
  <h1>${escapeHTML(title)}</h1>

  <p>Événement ${EVENT_ID}</p>

  <table>
    <thead>
      <tr>${tableHeaders}</tr>
    </thead>
    <tbody>
      ${tableRows}
    </tbody>
  </table>

  ${
    data.length === 0
      ? "<p>Aucune donnée disponible.</p>"
      : ""
  }
</body>
</html>`;
}

function saveOutputs(results) {
  fs.mkdirSync(OUTPUT_DIR, {
    recursive: true,
  });

  const teamHeaders = ["name", "donations"];
  const memberHeaders = ["teamName", "memberName", "donations"];

  const teamsCSV = arrayToCSV(results.teams, teamHeaders);
  const membersCSV = arrayToCSV(results.members, memberHeaders);

  const teamsHTML = convertJSONToHtmlTable(
    results.teams,
    teamHeaders,
    "Équipes Desjardins"
  );

  const membersHTML = convertJSONToHtmlTable(
    results.members,
    memberHeaders,
    "Participants Desjardins"
  );

  const files = {
    "teams.csv": teamsCSV,
    "members.csv": membersCSV,
    "teams.txt": teamsCSV,
    "members.txt": membersCSV,
    "teams.html": teamsHTML,
    "members.html": membersHTML,
    "index.html": teamsHTML,
  };

  for (const [filename, content] of Object.entries(files)) {
    fs.writeFileSync(
      path.join(OUTPUT_DIR, filename),
      content,
      "utf8"
    );

    console.log(`Saved: output/${filename}`);
  }
}

async function main() {
  console.log("=================================");
  console.log("Make-A-Wish Desjardins Scraper");
  console.log(`Event ID: ${EVENT_ID}`);
  console.log("=================================");

  try {
    const participants = await fetchAllParticipants();

    console.log(
      `Total participants retrieved: ${participants.length}`
    );

    const results = processParticipants(participants);

    console.log(
      `Desjardins teams found: ${results.teams.length}`
    );

    console.log(
      `Desjardins participants found: ${results.members.length}`
    );

    const totalDonations = results.teams.reduce(
      (sum, team) => sum + team.donations,
      0
    );

    console.log(
      `Participant donations total: $${totalDonations.toFixed(2)}`
    );

    saveOutputs(results);

    console.log("Scraping completed successfully.");
  } catch (error) {
    console.error("Scraper failed:", error.message);
    process.exitCode = 1;
  }
}

main();
