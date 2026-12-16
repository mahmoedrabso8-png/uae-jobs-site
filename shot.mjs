import { findChrome, launchChrome, claimWorkDir } from '/skills/platform/files/render/common.mjs';
import fs from 'node:fs';
const [,, ...pairs] = process.argv;
const { workDir } = claimWorkDir('/tmp/uae-shot-');
const session = launchChrome(findChrome(), workDir);
const { cdp } = session;
const { sessionId, page } = await cdp.openPage();
await page('Page.enable');
await page('Runtime.enable');
await page('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
for (const pair of pairs) {
  const [pathUrl, out] = pair.split('::');
  await Promise.all([cdp.waitFor('Page.loadEventFired', sessionId), page('Page.navigate', { url: pathUrl })]);
  await new Promise((r) => setTimeout(r, 600));
  const { data } = await page('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  fs.writeFileSync(out, Buffer.from(data, 'base64'));
  console.log(out);
}
await session.kill();
