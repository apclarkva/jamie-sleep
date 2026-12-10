"""Copy sleep_log.csv into index.html, so the page also works when opened as a file.

Run after editing the CSV:  python3 embed_data.py
(Not needed for the GitHub Pages site, which reads sleep_log.csv directly.)
"""
import pathlib, re

here = pathlib.Path(__file__).resolve().parent
csv = (here / "sleep_log.csv").read_text().strip()
page = here / "index.html"
html = page.read_text()
html, n = re.subn(
    r'(<script type="text/csv" id="embedded-data">\n).*?(\n</script>)',
    lambda m: m.group(1) + csv + m.group(2),
    html, count=1, flags=re.S)
if n != 1:
    raise SystemExit("Couldn't find the embedded-data block in index.html")
page.write_text(html)
print(f"Embedded {len(csv.splitlines()) - 1} rows into index.html")
