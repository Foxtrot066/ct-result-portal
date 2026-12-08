# CT Result Portal (RUET CSE)

A small website for the Department of CSE, RUET: teachers upload class test (CT) result PDFs and
students view them from any computer. Academic project, not an official RUET system.

**Live link:** <https://cse-ct-result-portal.netlify.app>
(Double-clicking `site/index.html` also works: it talks to the same online server, set as `SERVER` in `site/js/data.js`.)

## How it works

The first screen asks: **Student** or **Teacher**.

**Student:** roll + registration number → choose your series (only your own opens) → course → view CT 1–4 → log out.
Only CSE rolls work (`SS03NNN`, series 21–25, NNN 001–180). The registration number of `SS03001` is the series'
first number; each next roll is one more:

| Series | Rolls | Registration numbers |
|---|---|---|
| 21 | 2103001 – 2103180 | 343 – 522 |
| 22 | 2203001 – 2203180 | 543 – 722 |
| 23 | 2303001 – 2303180 | 743 – 922 |
| 24 | 2403001 – 2403180 | 943 – 1122 |
| 25 | 2503001 – 2503180 | 1143 – 1322 |

**Teacher:** name + teacher ID → choose any series → course → upload (or replace) the PDF of CT 1–4 → log out.
The 47 teachers come from the official faculty list (cse.ruet.ac.bd/teacher_list) with IDs 10000–10046 in its
seniority order. Titles (Dr., Prof.), dots and capital letters do not matter when typing the name.

Reloading or closing the page logs you out.

## How it is built

```
site/                      the website (index.html, css/style.css, js/data.js, js/app.js)
netlify/functions/api.mjs  the only server code: checks every login, stores and serves the PDFs
netlify.toml               Netlify settings
package.json               one dependency: @netlify/blobs (file storage)
```

- Hosted on **Netlify** (free plan). The PDFs are stored in **Netlify Blobs**, so an upload is seen on every computer.
- The server checks the roll/registration number or teacher name/ID on **every** request, so a student cannot open
  another series' PDFs, and only teachers can upload. Teacher names and IDs exist only on the server.
- PDFs only, up to 4 MB each. Uploading again replaces the old PDF.

## Updating the site

The series, courses, registration numbers and teacher list are in `netlify/functions/api.mjs`
(the course lists are also in `site/js/data.js` for the dropdowns). After a change, deploy again with the Netlify CLI:

```powershell
npm install
npx netlify-cli deploy --prod --dir site --functions netlify/functions
```
