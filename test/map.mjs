import puppeteer from "puppeteer-core";
const b = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const p = await b.newPage(); await p.setViewport({ width: 1500, height: 1100 });
p.on("pageerror", e => console.log("ERR", e.message));
await p.goto("http://localhost:4173/#map"); await new Promise(r=>setTimeout(r,500));
await p.evaluate(() => { localStorage.clear(); localStorage.setItem("fence.snow", "false"); localStorage.setItem("robrun.inventory.v1", '{"vip_key_5":1,"room_key_6":1}'); }); await p.reload();
await p.waitForSelector(".map-pin");
console.log("pins", await p.$$eval(".map-pin", e => e.length), "lime", await p.$$eval(".map-pin.have", e => e.length));
await p.screenshot({ path: "/tmp/stress/map1.png" });
// click Bank pin
await p.evaluate(() => [...document.querySelectorAll(".map-pin")].find(x => x.title.startsWith("Looty Bay Bank")).click());
await new Promise(r=>setTimeout(r,300));
console.log("drawer:", await p.$eval(".key-drawer h2", e => e.textContent));
// add a pin
await p.type(".map-input", "Car here");
await p.evaluate(() => [...document.querySelectorAll("button")].find(x => x.textContent === "Add a pin").click());
const box = await (await p.$(".map-box")).boundingBox();
await p.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.5);
await new Promise(r=>setTimeout(r,300));
console.log("my pins", await p.evaluate(() => localStorage.getItem("fence.mapPins")));
// zoom
await p.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.4); await p.mouse.wheel({ deltaY: -400 }); await new Promise(r=>setTimeout(r,300));
console.log("transform", await p.$eval(".map-inner", e => e.style.transform));
await p.screenshot({ path: "/tmp/stress/map2.png" });
// show on map from keys
await p.evaluate(() => { location.hash = "keys"; }); await p.waitForSelector(".key-card");
await p.evaluate(() => [...document.querySelectorAll(".key-card")].find(c => c.innerText.includes("GALLERY")).querySelector(".key-desc").click());
await new Promise(r=>setTimeout(r,300));
await p.evaluate(() => [...document.querySelectorAll(".key-drawer button")].find(x => x.textContent.includes("Show on map")).click());
await new Promise(r=>setTimeout(r,800));
console.log("after show on map:", await p.evaluate(() => location.hash), await p.$eval(".key-drawer h2", e => e.textContent), await p.$eval(".map-inner", e => e.style.transform));
await b.close();
