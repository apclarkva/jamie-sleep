# Jamie's sleep tracker

A one-page site that reads `sleep_log.csv` and draws summary tiles, a noon-to-noon sleep timeline, bedtime and wake-time trends, total sleep per day, and the full log.

## Adding a day

Add one row to `sleep_log.csv`. Each row is one day: that morning's wake time, that day's nap, that night's bedtime, and any wakings during that night.

| column | example | notes |
|---|---|---|
| `date` | `2026-12-11` or `12/11` | |
| `wake` | `07:15` or `7:15am` | |
| `nap_start` | `12:45`, `1245pm` or `rest` | `rest` = quiet time, no sleep |
| `nap_end` | `15:10` or `3:10pm` | leave blank on rest days |
| `extra_nap` | `09:35-10:10` | optional; several separated by `;` |
| `bedtime` | `22:15`, `10:15pm`, `00:45` | after midnight is fine: it counts as that same evening |
| `night_wakings` | `01:00-03:00` · `04:00 brief` · `22:45; 04:45` · `none` | a waking with no end time counts as 10 minutes |
| `notes` | anything | wrap in "quotes" if it contains a comma |

24-hour times (`22:15`) are clearest. The page also understands `10:15pm`, `1245pm` and `1ish`.

Night sleep needs the **next** day's wake time, so a night's totals show up once the next morning is logged.

**On GitHub:** open `sleep_log.csv` in the repo, click the pencil icon, add the line, then click **Commit changes**. The site updates in about a minute. Once the site is live, the "Add a day on GitHub" link at the bottom of the page opens the edit screen directly.

## Previewing on your computer

The page loads the CSV, so it needs a small web server; double-clicking `index.html` won't work.

```bash
cd ~/Documents/research/jamie-sleep && python3 -m http.server 8517
```

Then open http://localhost:8517.

## Publishing with GitHub Pages (one time)

1. On github.com, create a new **public** repository named `jamie-sleep`. Leave it empty: no README or license.
2. In this folder, run the following (replace `YOUR-USERNAME`):

```bash
git remote add origin https://github.com/YOUR-USERNAME/jamie-sleep.git
```

```bash
git push -u origin main
```

3. In the repo on GitHub, go to **Settings → Pages**. Under "Build and deployment", choose **Deploy from a branch**, branch **main**, folder **/ (root)**, then **Save**.
4. After a minute or two the site is at `https://YOUR-USERNAME.github.io/jamie-sleep/`.

The page is public to anyone with the link, but it isn't listed anywhere.

## Files

- `index.html`: the page layout
- `assets/app.js`: reads the CSV, works out the sleep totals, draws the charts (plain SVG, no libraries)
- `assets/style.css`: styling, with automatic dark mode
- `sleep_log.csv`: the data
