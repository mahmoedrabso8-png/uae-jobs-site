# uae-jobs-site

Source for the standalone UAE jobs site served at https://uaejobs.maelumatii.com (Cloudflare Pages project `uaejobs`).

## What builds the site

- `build.mjs` - the whole generator: pages, bilingual copy, policy pages, JobPosting JSON-LD, sitemap. No dependencies, plain Node 20.
- `curated.json` - the hand-checked roles that appear above the pipeline listings.
- `shot.mjs` - screenshot helper used while checking the design locally. Not part of the build.
- `docs/` - the built output that gets uploaded to Pages.

## Input data (read-only)

The build reads two files from the Gulf jobs pipeline:

- `data/jobs.json`
- `data/ar-titles.json`

Locally that folder is the `gulf-jobs` checkout; the build takes its path from `GULF_DATA` and falls back to `/home/sandbox/gulf-jobs/data`.
Nothing in this repository writes to `mahmoedrabso8-png/gulf-jobs`. The workflow clones it read-only into the runner's temp folder.

## Build

```
GULF_DATA=/path/to/gulf-jobs/data BUILD_STAMP=<stamp> node build.mjs
```

`BUILD_STAMP` is written to `docs/build.txt` and to `<meta name="build">` on every page, so a deploy can be checked against the public host.

## Deploy

`.github/workflows/deploy.yml` builds from the current pipeline data and uploads `docs/` to the Pages project `uaejobs` with wrangler. A failed build or a failed upload leaves the previous deployment serving.
