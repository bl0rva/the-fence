import puppeteer from "puppeteer-core";
const b = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const p = await b.newPage();
await p.goto("http://localhost:4173/#keys"); await new Promise(r=>setTimeout(r,800));
await p.evaluate(() => localStorage.setItem("robrun.inventory.v1", '{"vip_key_5":1}')); await p.reload(); await p.waitForSelector(".key-card");
console.log(await p.evaluate(() => localStorage.getItem("robrun.inventory.v1")), await p.$$eval(".key-card.have .key-place", es => es.map(e => e.textContent)));
await p.evaluate(() => document.querySelector(".key-card.have .key-desc").click()); await new Promise(r=>setTimeout(r,300));
console.log(await p.$eval(".key-drawer .stepper span", e => e.textContent), await p.$eval(".key-drawer .run-btn", e => e.disabled));
await b.close();
