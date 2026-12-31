import { writeFile } from "node:fs/promises";
import { load } from "cheerio";
import { addDays, dedupeAndSort, torontoDateKey } from "./lib/regional-schedule.mjs";

const centres = [
  { id: "ymca-north-york", name: "North York YMCA", shortName: "North York YMCA", district: "North York", lat: 43.769, lng: -79.387, color: "#bd343b", slug: "north-york-ymca", club: 21785, activity: 1 },
  { id: "ymca-scarborough", name: "Scarborough YMCA", shortName: "Scarborough YMCA", district: "Scarborough", lat: 43.773, lng: -79.257, color: "#bd343b", slug: "scarborough-ymca", club: 20596, activity: 16 },
  { id: "ymca-mcdonald-family", name: "McDonald Family YMCA", shortName: "McDonald Family YMCA", district: "Toronto and East York", lat: 43.6472, lng: -79.3996, color: "#bd343b", slug: "McDonald-Family-YMCA-Centre", club: 90765, activity: 2 },
  { id: "ymca-west-end", name: "West End YMCA", shortName: "West End YMCA", district: "Toronto and East York", lat: 43.6534225, lng: -79.42593, color: "#bd343b", slug: "west-end-ymca", club: 15851, activity: 13 },
];
const today = torontoDateKey();
const end = addDays(today, 15);
const monday = addDays(today, -((new Date(today + "T12:00:00Z").getUTCDay() + 6) % 7));
const events = [];
const venues = centres.map(({ slug, club, activity, ...venue }) => ({
  ...venue, source: `https://www.ymcagta.org/find-a-y/${slug}`,
}));

function clock(value) {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})\s*(am|pm)$/i);
  if (!match) return null;
  const hours = (Number(match[1]) % 12) + (match[3].toLowerCase() === "pm" ? 12 : 0);
  return `${String(hours).padStart(2, "0")}:${match[2]}`;
}

for (const centre of centres) {
  const before = events.length;
  for (let week = monday; week <= end; week = addDays(week, 7)) {
    const url = `https://ymcanorthyork.virtuagym.com/classes/week/${week}?event_type=${centre.activity}&embedded=1&pref_club=${centre.club}`;
    const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`YMCA ${centre.name}: HTTP ${response.status}`);
    const $ = load(await response.text());
    for (const element of $(".class").toArray()) {
      const row = $(element);
      const classes = row.attr("class") || "";
      const dateMatch = classes.match(/internal-event-day-(\d{2})-(\d{2})-(\d{4})/);
      if (!dateMatch || /cancel/i.test(classes)) continue;
      const date = `${dateMatch[3]}-${dateMatch[2]}-${dateMatch[1]}`;
      if (date < today || date > end) continue;
      const name = row.find(".classname").text().trim();
      if (/cancel|closed|reserved|lesson/i.test(name)) continue;
      const type = /aqua\s*fit/i.test(name) ? "Aquafit"
        : /lane swim/i.test(name) ? "Lane Swim"
        : /recreational swim|family swim|leisure swim|open swim/i.test(name) ? "Leisure Swim" : null;
      if (!type) continue;
      const [from, to] = row.find(".time").text().split(/\s*[-–—]\s*/);
      const start = clock(from || ""), finish = clock(to || "");
      if (!start || !finish || start >= finish) continue;
      events.push({ date, venue: centre.id, start, end: finish, type,
        womenOnly: /women|ladies/i.test(name), free: false,
        fee: "YMCA membership or day pass", source: url });
    }
  }
  console.log(`${centre.name}: ${events.length - before} published swim sessions`);
  if (events.length === before) throw new Error(`No published sessions for ${centre.name}`);
}
const output = `import type { RegionalEvent } from "./regional-schedule-data";\n\nexport const ymcaUpdatedDate = ${JSON.stringify(today)};\nexport const ymcaVenues = ${JSON.stringify(venues, null, 2)};\nexport const ymcaSchedule: RegionalEvent[] = ${JSON.stringify(dedupeAndSort(events), null, 2)};\n`;
await writeFile(new URL("../app/ymca-schedule-data.ts", import.meta.url), output, "utf8");
