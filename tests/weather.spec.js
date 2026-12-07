// Weather screen: schedule, tap-to-switch, the strip of numbers (tide, rain, sunrise, now), the wind maps, and layout.
const { test, expect } = require("@playwright/test");
const { openBoard, woofFixture, ESTUARY_MAP, noaaFixture } = require("./helpers");

// Monday 2 Nov 2026, Bay Area time (PST = UTC-8).
const AT = {
  "4:59 AM": "2026-11-02T12:59:00Z",
  "5:30 AM": "2026-11-02T13:30:00Z",
  "7:05 AM": "2026-11-02T15:05:00Z",
  "noon": "2026-11-02T20:00:00Z"
};
// A tile's text as "label | value | detail", with plain spaces.
// Only what's showing: the tide tile hides its headline value when the chart (with the numbers) is drawn.
const tile = (page, id) => page.evaluate(id => [...document.querySelectorAll(`#tile-${id} > div`)]
  .filter(d => getComputedStyle(d).display !== "none").map(d => d.innerText.replace(/\s+/g, " ").trim()).filter(t => t).join(" | "), id);
const screen = page => page.evaluate(() => document.body.classList.contains("show-weather") ? "weather" : "trains");

test("schedule: weather from 5:00 to 7:00 AM, trains otherwise", async ({ page }) => {
  await openBoard(page, { time: AT["5:30 AM"] });
  expect(await screen(page)).toBe("weather");
  expect(await page.isVisible("#weather")).toBe(true);
  expect(await page.isHidden("main")).toBe(true);
  expect(await page.textContent("h1")).toBe("Fruitvale Weather");
  for (const t of ["4:59 AM", "7:05 AM", "noon"]) {
    await openBoard(page, { time: AT[t] });
    expect(await screen(page), t).toBe("trains");
  }
});

test("tap the icon at noon: weather for 5 minutes, then back to trains", async ({ page }) => {
  await page.clock.install({ time: new Date(AT.noon) });
  await openBoard(page, { time: null, query: "?still" });   // still: fast-forwarding minutes of animation is slow
  expect(await screen(page)).toBe("trains");
  await page.click("#screen-toggle");
  expect(await screen(page)).toBe("weather");
  await page.clock.runFor(4 * 60 * 1000);
  expect(await screen(page)).toBe("weather");
  await page.clock.runFor(61 * 1000);
  expect(await screen(page)).toBe("trains");
});

test("tap during weather time: trains for 5 minutes, then weather again; a second tap switches straight back", async ({ page }) => {
  await page.clock.install({ time: new Date(AT["5:30 AM"]) });
  await openBoard(page, { time: null });
  expect(await screen(page)).toBe("weather");
  await page.click("#screen-toggle");
  expect(await screen(page)).toBe("trains");
  await page.clock.runFor(5 * 60 * 1000 + 2000);
  expect(await screen(page)).toBe("weather");
  await page.click("#screen-toggle");
  await page.click("#screen-toggle");
  expect(await screen(page)).toBe("weather");
});

test("one screen: the numbers and the wind maps show together", async ({ page }) => {
  await openBoard(page, { time: AT["5:30 AM"] });
  expect(await page.locator(".wx-tile").count()).toBe(4);
  for (const t of await page.locator(".wx-tile").all()) expect(await t.isVisible()).toBe(true);
  expect(await page.locator(".wind-row").count()).toBe(3);
  expect(await page.locator(".wind-map canvas").first().isVisible()).toBe(true);
  // It stays put: no second page to switch to, by waiting or by tapping.
  await page.click("#wx-strip");
  await page.click("#wind");
  expect(await page.isVisible("#wx-strip")).toBe(true);
  expect(await page.isVisible("#wind")).toBe(true);
  expect(await page.textContent("h1")).toBe("Fruitvale Weather");
});

test("tide: heights at the start and end of practice, and the turn in between", async ({ page }) => {
  await openBoard(page, { time: AT["5:30 AM"], tides: noaaFixture(Date.parse("2026-11-02T15:44:00Z")) });   // low 7:44 AM
  expect(await tile(page, "tide")).toBe("TIDE · 6:30–8:30 | 0.2 −0.2 ft | Low −0.4 ft at 7:44 AM");
  await openBoard(page, { time: AT["5:30 AM"], tides: noaaFixture(Date.parse("2026-11-02T08:47:00Z")) });   // high 6:59 AM
  expect(await tile(page, "tide")).toBe("TIDE · 6:30–8:30 | 5.5 4.8 ft | High 5.6 ft at 6:59 AM");
});

// The tide chart's geometry: where the start/end dots and the turn sit (0 = bottom of the box, 1 = top),
// and whether each number is beside its end of the curve and level with it.
const tideChart = page => page.evaluate(() => {
  const host = document.getElementById("tide-arc"), box = host.getBoundingClientRect();
  const [a, b] = [...host.querySelectorAll(".tide-dot")].map(c => c.getBoundingClientRect());
  const turn = host.querySelector(".tide-turn"), t = turn && turn.getBoundingClientRect();
  const s = host.querySelector(".tide-start").getBoundingClientRect(), e = host.querySelector(".tide-end").getBoundingClientRect();
  const level = r => 1 - ((r.top + r.bottom) / 2 - box.top) / box.height, mid = r => (r.top + r.bottom) / 2;
  const inside = r => r.left >= box.left - 1 && r.right <= box.right + 1 && r.top >= box.top - 1 && r.bottom <= box.bottom + 1;
  return {
    start: level(a), end: level(b), turn: t ? level(t) : null,
    numbers: [host.querySelector(".tide-start").textContent, host.querySelector(".tide-end").textContent],
    startBesideLeft: s.right <= a.left + 1 && Math.abs(mid(s) - mid(a)) < 3,
    endBesideRight: e.left >= b.right - 1 && Math.abs(mid(e) - mid(b)) < 3,
    inside: [s, e, a, b].every(inside),
    curveShare: (b.left - a.left) / box.width
  };
});

test("tide chart: the curve fills its box, with each height beside its end", async ({ page }) => {
  // High tide at 6:59, mid-practice: a peak at the top, ending lower on the right.
  await openBoard(page, { time: AT["5:30 AM"], tides: noaaFixture(Date.parse("2026-11-02T08:47:00Z")) });
  let c = await tideChart(page);
  expect(c.numbers).toEqual(["5.5", "4.8 ft"]);
  expect(c.startBesideLeft && c.endBesideRight && c.inside).toBe(true);
  expect(c.turn).toBeGreaterThan(0.75);        // the high is near the top of the box...
  expect(c.end).toBeLessThan(0.25);            // ...and the end near the bottom: it fills the box
  expect(c.curveShare).toBeGreaterThan(0.35);  // the numbers don't squeeze the curve
  // Low at 7:44: a dip to the bottom of the box.
  await openBoard(page, { time: AT["5:30 AM"], tides: noaaFixture(Date.parse("2026-11-02T15:44:00Z")) });
  c = await tideChart(page);
  expect(c.numbers).toEqual(["0.2", "−0.2 ft"]);
  expect(c.turn).toBeLessThan(0.25);
  expect(c.start).toBeGreaterThan(0.75);
  expect(c.startBesideLeft && c.endBesideRight && c.inside).toBe(true);
  // Rising mid-tide: bottom left to top right, no turn.
  await openBoard(page, { time: AT["5:30 AM"], tides: noaaFixture(Date.parse("2026-11-02T12:00:00Z")) });
  c = await tideChart(page);
  expect(c.start).toBeLessThan(0.25);
  expect(c.end).toBeGreaterThan(0.75);
  expect(c.turn).toBeNull();
  // A tiny change (under 0.4 ft) isn't stretched into a cliff.
  await openBoard(page, { time: AT["5:30 AM"], tides: noaaFixture(Date.parse("2026-11-02T12:00:00Z"), { lowFt: 2.0, highFt: 2.2 }) });
  c = await tideChart(page);
  expect(c.end - c.start).toBeLessThan(0.5);
  // No tides: no chart, and the tile says so.
  await openBoard(page, { time: AT["5:30 AM"], tides: 500 });
  expect(await page.locator("#tide-arc svg").count()).toBe(0);
  expect(await tile(page, "tide")).toBe("TIDE · 6:30–8:30 | – | Unavailable — retrying");
});

test("tide: rising all practice; after practice it shows tomorrow", async ({ page }) => {
  await openBoard(page, { time: AT["5:30 AM"], tides: noaaFixture(Date.parse("2026-11-02T12:00:00Z")) });   // low 4 AM, high ~10:12 AM
  expect(await tile(page, "tide")).toBe("TIDE · 6:30–8:30 | 1.7 4.5 ft | Rising · high 10:12 AM");
  await openBoard(page, { time: "2026-11-02T17:00:00Z", query: "?screen=weather", tides: noaaFixture(Date.parse("2026-11-02T12:00:00Z")) });   // 9 AM
  expect(await tile(page, "tide")).toMatch(/^TIDE TOMORROW · 6:30–8:30 \| /);
  expect(await tile(page, "sun")).toMatch(/^SUNRISE TOMORROW \| /);
});

test("sunrise, first light and sunset for the practice day; temperature and wind now", async ({ page }) => {
  await openBoard(page, { time: AT["5:30 AM"] });
  // References: sunrise 6:35:46, civil dawn 6:07:59, sunset 5:08:42.
  expect(await tile(page, "sun")).toBe("SUNRISE | 6:35 AM | First light 6:08 · sunset 5:09");
  expect(await tile(page, "now")).toBe("NOW | 54°F | Wind 8 mph W");
});

test("rain: none, and an afternoon of rain by amount", async ({ page }) => {
  await openBoard(page, { time: AT["5:30 AM"] });
  expect(await tile(page, "rain")).toBe("RAIN · NEXT 24 HR | 0 in | Dry all day and night");

  const fiveAm = Date.parse("2026-11-02T13:00:00Z");
  const rainy = woofFixture(fiveAm, i => (i >= 9 && i <= 12 ? 0.05 : i === 13 ? 0.004 : 0));   // 2-6 PM, then a trace
  await openBoard(page, { time: AT["5:30 AM"], weather: rainy });
  expect(await tile(page, "rain")).toBe("RAIN · NEXT 24 HR | 0.20 in | 2 PM – 6 PM");
  expect(await page.locator("#tile-rain .wx-value.heavy").count()).toBe(0);
});

test("rain: heavy rain, a second spell, and a forecast that ends before 24 hours", async ({ page }) => {
  const fiveAm = Date.parse("2026-11-02T13:00:00Z");
  await openBoard(page, { time: AT["5:30 AM"], weather: woofFixture(fiveAm, i => (i === 3 ? 0.15 : i === 4 ? 0.02 : 0)) });
  expect(await tile(page, "rain")).toBe("RAIN · NEXT 24 HR | 0.17 in | Heavy 8 AM – 10 AM");
  expect(await page.locator("#tile-rain .wx-value.heavy").count()).toBe(1);

  await openBoard(page, { time: AT["5:30 AM"], weather: woofFixture(fiveAm, i => (i === 0 || i === 15 ? 0.03 : 0)) });   // now, and 8 PM
  expect(await tile(page, "rain")).toBe("RAIN · NEXT 24 HR | 0.06 in | now – 6 AM & later");

  const short = woofFixture(fiveAm);
  for (const key of Object.keys(short.boathouse)) short.boathouse[key] = short.boathouse[key].slice(0, 13);   // forecast ends 5 PM
  await openBoard(page, { time: AT["5:30 AM"], weather: short });
  expect(await tile(page, "rain")).toBe("RAIN · NEXT 24 HR | 0 in | Dry until 5 PM");
});

test("forecast file out of date: treated as unavailable", async ({ page }) => {
  await openBoard(page, { time: AT["5:30 AM"], weather: woofFixture(Date.parse("2026-10-30T13:00:00Z")) });
  expect(await tile(page, "rain")).toBe("RAIN · NEXT 24 HR | – | Unavailable — retrying");
  expect(await page.textContent("#status")).toContain("Weather update failed");
});

test("weather service down: says so, keeps sunrise and tides", async ({ page }) => {
  await openBoard(page, { time: AT["5:30 AM"], weather: 500 });
  expect(await tile(page, "rain")).toContain("Unavailable");
  expect(await tile(page, "now")).toContain("Unavailable");
  expect(await page.textContent("#wind")).toContain("Wind forecast unavailable");
  expect(await tile(page, "sun")).toContain("6:35 AM");
  expect(await tile(page, "tide")).toContain("Low −0.4 ft");
  expect(await page.textContent("#status")).toContain("Weather update failed");
});

test("tide service down: says so, keeps the rest", async ({ page }) => {
  await openBoard(page, { time: AT["5:30 AM"], tides: 500 });
  expect(await tile(page, "tide")).toBe("TIDE · 6:30–8:30 | – | Unavailable — retrying");
  expect(await tile(page, "rain")).toContain("Dry all day");
  expect(await page.locator(".wind-map canvas").count()).toBe(3);
});

test("forecast stops updating: keeps the last one and says when it's from", async ({ page }) => {
  await page.clock.install({ time: new Date(AT["5:30 AM"]) });
  let wx = woofFixture(Date.parse("2026-11-02T13:00:00Z"));
  await openBoard(page, { time: null, weather: wx, query: "?still" });
  await page.unroute("https://raw.githubusercontent.com/**");
  await page.route("https://raw.githubusercontent.com/**", route => route.fulfill({ status: 500, body: "down" }));
  await page.clock.runFor(15 * 60 * 1000 + 1000);
  expect((await page.textContent("#status")).replace(/\s/g, " ")).toBe("Weather from 5:30 AM — retrying");
  expect(await tile(page, "now")).toBe("NOW | 54°F | Wind 8 mph W");
  expect(await page.locator(".wind-map canvas").count()).toBe(3);
});

// ---- Wind maps ----
const windRows = page => page.evaluate(() => [...document.querySelectorAll(".wind-row")].map(r => r.querySelector(".wind-info").innerText.replace(/\s+/g, " ").trim()));
// 4-8 mph from the east at 7 AM (windiest at the Jack London end), calm northerly by 9.
const morningWind = (i, hour) => {
  const along = ESTUARY_MAP.points[i].x / 1100;
  return hour <= 7 ? { mph: 8 - 4 * Math.min(Math.max(along, 0), 1), from: 90 } : hour === 8 ? { mph: 3, from: 45 } : { mph: 1.4, from: 0 };
};

test("wind: rows for 7 and 8 AM, and a replay row that starts at 6:30", async ({ page }) => {
  const fiveAm = Date.parse("2026-11-02T13:00:00Z");
  await openBoard(page, { time: AT["5:30 AM"], query: "?screen=wind&still", weather: woofFixture(fiveAm, () => 0, morningWind) });
  expect(await page.isVisible("#wind")).toBe(true);
  expect(await windRows(page)).toEqual(["7 AM 4–8 mph from E · gusts 11", "8 AM 3 mph from NE · gusts 6", "6:30 AM ▶ 6:30–9:00 4–8 mph from E · gusts 11"]);
  expect(await page.locator(".wind-row.replay .replay-bar").count()).toBe(1);
  // Each row has a map with the water, moving arrows along the waterway, and both ends marked.
  for (const row of await page.locator(".wind-row").all()) {
    expect(await row.locator(".wind-map > svg > path[fill-rule]").count()).toBe(1);
    expect(await row.locator(".wind-map canvas").count()).toBe(1);
    expect(await row.locator(".wind-map").evaluate(m => m._windArrows.arrows.length)).toBeGreaterThan(40);
    expect(await row.locator("svg circle").count()).toBeGreaterThanOrEqual(3);
  }
  const labels = await page.locator(".wind-row").first().locator("svg text").allTextContents();
  expect(labels).toEqual(expect.arrayContaining(["Jack London", "Boathouse", "The Pitt"]));
  expect(await page.textContent("#footer-note")).toContain("Forecast by WOOF, Recast");
});

test("wind: arrows drift the way the wind blows on the turned map, then respawn", async ({ page }) => {
  const fiveAm = Date.parse("2026-11-02T13:00:00Z");
  // Wind from the north-west blows towards the south-east: left to right on the turned map.
  await openBoard(page, { time: AT["5:30 AM"], query: "?screen=wind", weather: woofFixture(fiveAm, () => 0, () => ({ mph: 6, from: 270 - ESTUARY_MAP.northDeg })) });
  const motion = await page.locator(".wind-map").first().evaluate(async map => {
    const arrows = map._windArrows.arrows;
    const before = arrows.map(a => ({ x: a.x, y: a.y, spawns: a.spawns }));
    await new Promise(r => setTimeout(r, 600));
    const kept = arrows.map((a, i) => ({ dx: a.x - before[i].x, dy: a.y - before[i].y, respawned: a.spawns !== before[i].spawns }));
    await new Promise(r => setTimeout(r, 3600));   // longer than any arrow lives (3.4 s)
    return { kept: kept.filter(k => !k.respawned), respawned: arrows.filter((a, i) => a.spawns > before[i].spawns).length, total: arrows.length };
  });
  expect(motion.kept.length).toBeGreaterThan(10);
  for (const k of motion.kept) {
    expect(k.dx).toBeGreaterThan(2);                       // moving right...
    expect(Math.abs(k.dy)).toBeLessThan(Math.abs(k.dx) / 10);   // ...and level
  }
  expect(motion.respawned).toBe(motion.total);   // every arrow has faded out and started again
});

test("wind: the arrows only move while the weather screen shows", async ({ page }) => {
  await openBoard(page, { time: AT["5:30 AM"] });   // weather by the schedule
  const moving = () => page.evaluate(() => windFrame !== 0);
  expect(await moving()).toBe(true);
  await page.click("#screen-toggle");   // trains
  await page.waitForTimeout(200);
  expect(await moving()).toBe(false);
  await page.click("#screen-toggle");   // back to weather
  await page.waitForTimeout(200);
  expect(await moving()).toBe(true);
});

test("wind: tomorrow's rows after practice; hours the forecast lacks say so", async ({ page }) => {
  const fiveAm = Date.parse("2026-11-02T13:00:00Z");
  const wx = woofFixture(fiveAm, () => 0, morningWind);
  await openBoard(page, { time: "2026-11-02T17:00:00Z", query: "?screen=wind", weather: wx });   // 9 AM
  expect((await windRows(page))[0]).toBe("7 AM tomorrow 4–8 mph from E · gusts 11");
  expect((await windRows(page))[2]).toMatch(/^6:30 AM ▶ 6:30–9:00 tomorrow /);
  expect(await page.locator(".wind-hour small").first().evaluate(e => getComputedStyle(e).display)).toBe("block");   // own line
  const partial = { ...wx, wind: wx.wind.filter(w => new Date(w.time * 1000).getUTCHours() !== 16) };   // no 8 AM
  await openBoard(page, { time: AT["5:30 AM"], query: "?screen=wind&still", weather: partial });
  expect(await windRows(page)).toEqual(["7 AM 4–8 mph from E · gusts 11", "8 AM No forecast yet", "6:30 AM ▶ 6:30–9:00 4–8 mph from E · gusts 11"]);
  expect(await page.locator(".wind-map canvas").count()).toBe(2);
});

test("wind: forecast unavailable", async ({ page }) => {
  await openBoard(page, { time: AT["5:30 AM"], query: "?screen=wind", weather: 500 });
  expect(await page.textContent("#wind")).toContain("Wind forecast unavailable");
});

// The whole weather screen fits: no number or label cut off, the maps keep a useful size.
for (const vp of [
  { name: "fire-hd8", width: 960, height: 600, deviceScaleFactor: 4 / 3 },
  { name: "1280x800", width: 1280, height: 800 },
  { name: "1024x768", width: 1024, height: 768 },
  { name: "1920x1080", width: 1920, height: 1080 },
  { name: "phone-landscape", width: 844, height: 390 },
  { name: "ipad-portrait", width: 768, height: 1024 },
  { name: "phone-portrait", width: 390, height: 844 }
]) {
  test(`weather layout fits: ${vp.name}`, async ({ browser }, testInfo) => {
    const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: vp.deviceScaleFactor || 1 });
    const fiveAm = Date.parse("2026-11-02T13:00:00Z");
    // The widest text each tile shows: a negative tide, heavy rain with a second spell, tomorrow's practice.
    await openBoard(page, { time: "2026-11-02T17:00:00Z", query: "?screen=weather", tides: noaaFixture(Date.parse("2026-11-03T15:44:00Z"), { fromMs: Date.parse("2026-11-02T08:00:00Z") }),
      weather: woofFixture(fiveAm, i => (i >= 9 && i <= 12 ? 0.12 : i === 20 ? 0.02 : 0), (i, hour) => ({ mph: hour === 7 ? 12.4 + (i % 7) : 6, from: 120 })) });
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    if (vp.name === "fire-hd8") await testInfo.attach("weather-fire-hd8", { body: await page.screenshot(), contentType: "image/png" });
    const problems = await page.evaluate(() => {
      const out = [];
      const tiles = [...document.querySelectorAll(".wx-tile")];
      if (tiles.length !== 4) out.push(`expected 4 tiles, got ${tiles.length}`);
      for (const line of document.querySelectorAll(".wx-tile > div")) {
        if (line.scrollWidth > line.clientWidth + 1 || line.scrollHeight > line.clientHeight + 1) out.push(`"${line.innerText}": text cut off`);
      }
      const rows = [...document.querySelectorAll(".wind-row")];
      if (rows.length !== 3) out.push(`expected 3 rows, got ${rows.length}`);
      for (const row of rows) {
        const info = row.querySelector(".wind-info"), map = row.querySelector(".wind-map");
        if (info.scrollWidth > info.clientWidth + 1 || info.scrollHeight > info.clientHeight + 1) out.push(`"${info.innerText}": text cut off`);
        if (map.clientWidth < 150 || map.clientHeight < 40) out.push(`map too small (${map.clientWidth}x${map.clientHeight})`);
        const box = map.getBoundingClientRect();
        // Both ends of the course are inside the map.
        for (const c of map.querySelectorAll("circle")) {
          const r = c.getBoundingClientRect();
          if (r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1) out.push("a course marker is outside the map");
        }
        for (const t of map.querySelectorAll("text")) {
          const r = t.getBoundingClientRect();
          if (r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1) out.push(`label "${t.textContent}" outside the map`);
        }
        // Place names don't overlap each other or sit on a buoy (the compass "N" sits by its own circle).
        const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        const names = [...map.querySelectorAll("text")].filter(t => t.textContent !== "N").map(t => ({ s: t.textContent, r: t.getBoundingClientRect() }));
        const buoys = [...map.querySelectorAll("circle.buoy")].map(c => c.getBoundingClientRect());
        names.forEach((a, i) => {
          for (const b of names.slice(i + 1)) if (hit(a.r, b.r)) out.push(`labels overlap: "${a.s}" / "${b.s}"`);
          if (buoys.some(b => hit(a.r, b))) out.push(`label "${a.s}" covers a buoy`);
        });
        if (buoys.length !== 2) out.push(`expected 2 buoys on each map, got ${buoys.length}`);
      }
      const doc = document.documentElement;
      if (doc.scrollWidth > innerWidth || doc.scrollHeight > innerHeight) out.push("page scrolls");
      return out;
    });
    expect(problems).toEqual([]);
    await page.close();
  });
}

test("?still draws the arrows without moving them", async ({ page }) => {
  await openBoard(page, { time: AT["5:30 AM"], query: "?still" });
  const positions = () => page.locator(".wind-map").first().evaluate(m => m._windArrows.arrows.map(a => a.x + "," + a.y).join(" "));
  const before = await positions();
  await page.waitForTimeout(400);
  expect(await positions()).toBe(before);
  expect(await page.evaluate(() => windFrame)).toBe(0);
});

test("buoys: the big turn and small turn are marked on all three maps, named on the first", async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 600 });
  await openBoard(page, { time: AT["5:30 AM"], query: "?still" });
  const maps = page.locator(".wind-map");
  expect(await maps.count()).toBe(3);
  for (const map of await maps.all()) expect(await map.locator("circle.buoy").count()).toBe(2);
  expect(await maps.first().locator("text.buoy-label").allTextContents()).toEqual(["Big turn", "Small turn"]);
  // Along the course: the big turn before the small turn, both between San Leandro Bay and the Pitt.
  const xs = await maps.first().locator("circle.buoy").evaluateAll(cs => cs.map(c => Number(c.getAttribute("cx"))));
  const marks = Object.fromEntries(ESTUARY_MAP.landmarks.map(l => [l.name, l.x]));
  expect(xs[0]).toBeGreaterThan(marks["San Leandro Bay"]);
  expect(xs[0]).toBeLessThan(xs[1]);
  expect(xs[1]).toBeLessThan(marks["The Pitt"]);
});

test("wind: windy arrows move much faster than calm ones, and start upwind of their spot", async ({ page }) => {
  const fiveAm = Date.parse("2026-11-02T13:00:00Z");
  await openBoard(page, { time: AT["5:30 AM"], query: "?screen=wind", weather: woofFixture(fiveAm, () => 0, morningWind) });   // 6:30: 4-8 mph
  const r = await page.locator(".wind-map").first().evaluate(async map => {
    const arrows = map._windArrows.arrows, before = arrows.map(a => ({ x: a.x, y: a.y, spawns: a.spawns }));
    await new Promise(res => setTimeout(res, 500));
    const speeds = arrows.map((a, i) => a.spawns === before[i].spawns ? { mph: a.mph, perSec: Math.hypot(a.x - before[i].x, a.y - before[i].y) / 0.5 } : null).filter(Boolean);
    // Freshly spawned arrows start upwind of their course spot by half the distance they'll travel.
    const fresh = arrows.map(a => map._windArrows.spawn({ slot: a.slot }));
    const upwind = fresh.map(a => {
      const back = [a.spot[0] - a.x, a.spot[1] - a.y], trip = arrowSpeed(a.mph) * a.life;
      const along = (back[0] * a.v[0] + back[1] * a.v[1]) / (a.mph || 1);   // how far upwind, along the wind
      return { ratio: along / (trip / 2), sideways: Math.abs(back[0] * a.v[1] - back[1] * a.v[0]) / (a.mph || 1) };
    });
    return { speeds, upwind };
  });
  for (const u of r.upwind) {
    expect(u.ratio).toBeGreaterThan(0.99);
    expect(u.ratio).toBeLessThan(1.01);
    expect(u.sideways).toBeLessThan(0.01);
  }
  const calm = r.speeds.filter(s => s.mph < 5), windy = r.speeds.filter(s => s.mph > 7);
  expect(calm.length).toBeGreaterThan(3);
  expect(windy.length).toBeGreaterThan(3);
  const avg = list => list.reduce((t, s) => t + s.perSec / s.mph, 0) / list.length;   // map units per second, per mph
  expect(avg(windy) / avg(calm)).toBeGreaterThan(1.4);   // more than proportional: windy stretches race
  expect(await page.evaluate(() => [arrowSpeed(2), arrowSpeed(9)])).toEqual([2, 24.75]);
});

test("wind: each arrow's length follows the wind at its own spot (short when calm, long when windy)", async ({ page }) => {
  const fiveAm = Date.parse("2026-11-02T13:00:00Z");
  await openBoard(page, { time: AT["5:30 AM"], query: "?still", weather: woofFixture(fiveAm, () => 0, morningWind) });   // 6:30: 4-8 mph along the course
  const r = await page.evaluate(() => ({
    one: arrowHalfLength(1), nine: arrowHalfLength(9),
    map: (() => { const a = document.querySelector(".wind-map")._windArrows.arrows; const s = [...a].sort((p, q) => p.mph - q.mph); return [s[0], s[s.length - 1]].map(x => ({ mph: x.mph, half: arrowHalfLength(x.mph) })); })()
  }));
  expect(r.nine / r.one).toBeGreaterThan(6);   // close to proportional: a 1 mph arrow is a short stub
  const [calm, windy] = r.map;
  expect(windy.mph / calm.mph).toBeGreaterThan(1.8);   // the same time block has both...
  expect(windy.half / calm.half).toBeGreaterThan(1.7);  // ...and their lengths differ to match
});

test("wind replay: plays 6:30 to 9:00 in 10 s with blended wind, holds on 9:00, then starts over", async ({ page }) => {
  const fiveAm = Date.parse("2026-11-02T13:00:00Z");
  await page.clock.install({ time: new Date(AT["5:30 AM"]) });
  await openBoard(page, { time: null, query: "?screen=wind", weather: woofFixture(fiveAm, () => 0, morningWind) });
  const replay = () => page.evaluate(() => {
    const row = document.querySelector(".wind-row.replay"), anim = row.querySelector(".wind-map")._windArrows;
    return { text: row.querySelector(".wind-info").innerText.replace(/\s+/g, " ").trim(), t: anim.replay.t, bar: parseFloat(row.querySelector(".replay-bar i").style.width) };
  });
  // Set the replay to an exact moment (6:30 + seconds / 15 x 150 minutes) and let it update once.
  const goTo = seconds => page.evaluate(s => {
    const anim = document.querySelector(".wind-row.replay .wind-map")._windArrows;
    anim.replay.t = s; anim.replay.sinceUpdate = 1; stepReplay(anim, 0);
  }, seconds).then(replay);
  // It advances on its own: about 10 forecast minutes a second.
  let r0;
  const t0 = (await replay()).t;
  await page.clock.runFor(3000);
  r0 = await replay();
  expect(r0.t - t0).toBeCloseTo(3, 0);
  expect(r0.text).toMatch(/^7:[0-2]\d AM/);   // 3 s in: about 7:15 (15 forecast minutes a second)
  // 7:30 is half 7 AM (4-8 mph from E) and half 8 AM (3 mph from NE), blended as vectors:
  // 3.2-5.2 mph from about 78 degrees (E); gusts (11 + 6) / 2 = 8.5 -> 9.
  let r = await goTo(4);
  expect(r.text).toBe("7:30 AM ▶ 6:30–9:00 3–5 mph from E · gusts 9");
  expect(r.bar).toBeCloseTo(40, 0);
  // 8:30: half 8 AM and half 9 AM (1.4 mph from N): 2.1 mph from about 31 degrees (NE); gusts 5.
  r = await goTo(8);
  expect(r.text).toBe("8:30 AM ▶ 6:30–9:00 2 mph from NE · gusts 5");
  r = await goTo(10.2);
  expect(r.text).toMatch(/^9:00 AM .* 1 mph from N /);
  expect(r.bar).toBe(100);
  await page.clock.runFor(1000);   // still holding on 9:00 (until 11.5 s)
  expect((await replay()).text).toMatch(/^9:00 AM/);
  await page.clock.runFor(800);    // and starting over
  r = await replay();
  expect(r.text).toMatch(/^6:3\d AM/);
  expect(r.bar).toBeLessThan(10);
});

test("wind: arrows are 80% opaque, and calm, light and moderate winds get different colours", async ({ page }) => {
  await openBoard(page, { time: AT["5:30 AM"], query: "?still" });
  const r = await page.evaluate(() => ({ opacity: ARROW_OPACITY, colors: [1, 2.5, 4.5, 7].map(windColor) }));
  expect(r.opacity).toBe(0.8);
  expect(new Set(r.colors).size).toBe(4);
  const rgb = c => c.match(/\d+/g).map(Number), far = (a, b) => Math.hypot(...rgb(a).map((v, i) => v - rgb(b)[i]));
  expect(far(r.colors[0], r.colors[1])).toBeGreaterThan(60);   // 1 vs 2.5 mph: clearly different
  expect(far(r.colors[1], r.colors[2])).toBeGreaterThan(60);   // 2.5 vs 4.5 mph
});

test("wind replay: its arrows are rarely faded out, so the changing wind stays visible", async ({ page }) => {
  await openBoard(page, { time: AT["5:30 AM"] });
  await page.waitForTimeout(1000);
  const faint = await page.evaluate(async () => {
    const maps = [...document.querySelectorAll(".wind-map")].map(m => m._windArrows), share = maps.map(() => 0);
    for (let k = 0; k < 30; k++) {
      maps.forEach((a, i) => {
        share[i] += a.arrows.filter(x => { const t = x.age / x.life; return Math.min(1, t / a.life.fadeIn, (1 - t) / a.life.fadeOut) < 0.5; }).length / a.arrows.length / 30;
      });
      await new Promise(r => setTimeout(r, 100));
    }
    return share;
  });
  expect(faint[2]).toBeLessThan(0.12);   // replay: under 12% of its arrows less than half visible...
  expect(faint[0]).toBeGreaterThan(0.15);   // ...against over 15% on the fixed rows
});
