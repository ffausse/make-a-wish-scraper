const EVENT_ID = 1628;

async function main() {
  const baseUrl = "https://makeawishca.donordrive.com";

  const where = "(name LIKE '%desjardins%')";

  const url =
    `${baseUrl}/api/1.1/events/${EVENT_ID}/teams` +
    `?where=${encodeURIComponent(where)}` +
    `&orderBy=${encodeURIComponent("name ASC")}` +
    `&limit=100`;

  console.log("Testing DonorDrive API...");
  console.log("Event:", EVENT_ID);

  try {
    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
      },
    });

    console.log("HTTP status:", response.status);
    console.log(
      "Content-Type:",
      response.headers.get("content-type")
    );

    const body = await response.text();

    console.log("Response preview:");
    console.log(body.slice(0, 500));

    if (!response.ok) {
      process.exitCode = 1;
      return;
    }

    const data = JSON.parse(body);

    console.log("Is array:", Array.isArray(data));

    if (Array.isArray(data)) {
      console.log("Teams found:", data.length);
    }
  } catch (error) {
    console.error("Request failed:", error.message);
    process.exitCode = 1;
  }
}

main();
