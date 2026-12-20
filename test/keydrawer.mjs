import puppeteer from "puppeteer-core";
const b = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const p = await b.newPage(); await p.setViewport({ width: 1500, height: 1100 });
await p.goto("http://localhost:4173/#keys"); await p.evaluate(() => { localStorage.setItem("fence.snow", "false"); localStorage.setItem("fence.keys.show", '"all"'); localStorage.setItem("robrun.inventory.v1", '{"vip_key_5":1}'); }); await p.reload();
await p.waitForSelector(".key-card");
for (const [i, name] of [[1, "a"], [6, "b"]]) {
  await p.evaluate((i) => document.querySelectorAll(".key-card .key-desc")[i].click(), i);
  await new Promise(r => setTimeout(r, 400));
  console.log(await p.$eval(".key-drawer", e => e.innerText.replace(/\n+/g, " | ").slice(0, 700)));
  if (name === "a") await (await p.$(".key-drawer")).screenshot({ path: "/tmp/stress/keydrawer.png" });
}
await b.close();
