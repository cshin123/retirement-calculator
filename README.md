# Retirement calculator

[![Pipeline](https://github.com/cshin123/retirement-calculator/actions/workflows/pipeline.yml/badge.svg?branch=main)](https://github.com/cshin123/retirement-calculator/actions/workflows/pipeline.yml)

How soon can you retire, and will the money last? This calculator for U.S. households answers with an age, then shows what would move it.

**Try it:** https://cshin123.github.io/retirement-calculator/, or [see it in 3D](https://cshin123.github.io/retirement-calculator/3d/)

> **Not financial advice.** This is an educational estimate. Please read the [financial disclosure](#financial-disclosure).

<img src="docs/screenshot.png" width="360" alt="The calculator on a phone, showing an example answer of retiring at 62"> <img src="docs/screenshot-3d.png" width="360" alt="The same plan in 3D, as a mountain island with a flag at the peak and a lighthouse at the far end">

## What it does

- Finds the earliest age at which savings last to the end of the plan, plus a safer age that still works if returns come in lower.
- Asks one question at a time, or lets you drag sliders and watch the answer change.
- Labels its assumptions next to the answer, such as how fast savings grow, and lets you change each one.
- Compares keeping the house, buying smaller, and selling to rent, including the tax on the sale.
- Shows four quick tips on a first visit, and again from "How to use this".
- Works out what would get you there sooner: spending less, saving more, part-time work, or selling.
- Draws the same plan as a 3D island you can turn, zoom and walk along. Its mountain is your savings at each age, and storms show what could go wrong. Three taps open the treasure chest on the main page. The last one bends the whole page and drags it into the chest, and you follow it through the light to a gate in the sea, where the doors swing open on a sunrise. A fanfare plays while the island rises, the camera goes once around it with a close look at the sights, and a narrator welcomes you and says what each one means. The sound follows the music setting, and Skip goes straight to the controls. A full screen button puts everything away but the island.
- Works for any adult age, single or married, with or without a house, a 401(k) or a Roth.

The numbers that show at first are made up. What you type is saved only in your own browser. The pages have no analytics, and the only outside request they make is for fonts from Google Fonts.

## What the math covers

- 2027 federal tax brackets, taxes on Social Security, and a flat state rate
- The 10% penalty before 59½, the age 55 exception for 401(k)s, and Roth contributions coming out first
- Lower Social Security for people who stop work before 35 years of earnings
- Health costs before Medicare, adjusted by age
- Required withdrawals, mortgage payoff, and the home sale exclusion

It assumes steady returns, treats couples as the same age, and counts no health insurance subsidies. The page lists every assumption and links to its sources.

## Run it

The pages are plain HTML, CSS and JavaScript modules, with no build step and nothing to install. The 3D page uses [three.js](https://threejs.org), which is kept in `vendor/` under its MIT license. The main page doesn't load it until you tap the chest. The narrator's lines in `assets/` were made with [Kokoro](https://github.com/hexgrad/kokoro), an open text-to-speech model under the Apache 2.0 license. Browsers only load modules from a web server, so start a small one:

```sh
python3 -m http.server 8000
```

Then open http://localhost:8000, or http://localhost:8000/3d/ for the island.

The 3D page lowers its detail a step at a time on phones that can't keep up: first the sharpness, then the reflections, then the grass.

The rock and ground photos in `assets/island/` are from [Poly Haven](https://polyhaven.com) (Rock 05, Aerial Grass Rock, Sandstone Cracks and Brown Planks 04), which are free for any use under CC0. They were resized and evened out. The light comes from The Sky Is On Fire, also theirs.

Everything else there is made by the scripts in `art/island/`: the clouds, the far mountains, the cliff rock and sea foam, and, with Blender, the trees and houses. The top of each script says how to run it. The mountain itself has no file. The graphics chip carves it from your numbers whenever they change.

The sea gate, its cliffs, pines and night sky are made by the scripts in `art/gate/`. [Blender](https://www.blender.org) works out the moonlight, lantern light and dawn light once, and the page only mixes the three, so phones can keep up. You only need these to change the gate:

```sh
pip install bpy numpy pillow
python art/gate/light.py bake /tmp/gate 1 20   # about 15 minutes
python art/gate/export.py /tmp/gate assets/gate
```

Visitors see the gate as a film, up to the light behind the doors, where the island takes over. It's the same for everyone and looks better than a phone could draw it. Film it again after changing the gate, which takes about an hour and needs Playwright and ffmpeg: `node art/gate/film.cjs`. Where a film can't play, the page draws the gate itself.

The fanfare is played by recorded instruments. The trumpets, horns, trombones and tuba are real players from [TinySOL](https://doi.org/10.5281/zenodo.3685367) by Carmine-Emanuele Cella, Daniele Ghisi, Vincent Lostanlen, Fabien Lévy, Joshua Fineberg and Yan Maresz, recorded at Ircam and shared under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Their notes were trimmed, shaped and mixed here. The rest are from the free [MuseScore General](https://musescore.org/en/handbook/3/soundfonts-and-sfz-files) sound library, by S. Christian Collins, Frank Wen and others, under the MIT license. The score is written out in `art/fanfare/fanfare.py`, which seats the players in a concert hall and makes one recording for each key the tunes are in. Download and unpack `TinySOL.tar.gz` first. The script takes half a minute:

```bash
apt install fluidsynth musescore-general-soundfont-lossless ffmpeg
pip install numpy scipy
python art/fanfare/fanfare.py assets/fanfare /path/to/TinySOL
```

The treasure chest on the main page is modeled and filmed in Blender by the scripts in `art/chest/`. The film keeps how solid the chest is beside its color, so the page can be bent around it as it plays. That part is drawn in `src/ui/warp.js`. To change the chest, with ffmpeg installed:

```sh
pip install bpy pillow scipy OpenEXR
python art/chest/film.py open /tmp/chest 0 180  # the last tap, about two hours
python art/chest/film.py taps /tmp/chest        # the first two
python art/chest/film.py portal /tmp/chest      # the light it ends in
python art/chest/film.py track /tmp/chest       # where the chest's mouth is in each frame
python art/chest/film.py finish /tmp/chest      # makes assets/chest
```

## Tests

You need Node 22 or later, and Python 3 for the reference check.

```sh
npm install
npm run check            # lint, formatting and unit tests
npm run test:reference   # compare with a second model, about 20 seconds
npx playwright install chromium webkit   # once, for the next line
npm run test:browser     # use the built site in real browsers
```

- **Unit tests** check the tax, Social Security, mortgage, health and withdrawal rules against figures worked out by hand. They also check the suggestions, the wording, saving and undo, and that the 3D page gives the same answers and disclosure.
- **The reference check** compares the results with a second version of the model, written separately in Python, on made-up households.
- **The browser tests** use the calculator as a computer, an Android phone and an iPhone would, and open the island. They fail if a page logs an error, has a serious accessibility problem, or contacts anyone but Google Fonts.

## How changes reach the site

Every pull request goes through the tests above, plus scans for leaked secrets, insecure code, risky dependencies and unsafe workflows. On `main`, the exact files that were tested are signed, deployed, then downloaded again from the live site and compared. [How the pipeline works](docs/pipeline.md) covers the design, what it protects against and what it doesn't.

You can check the live site yourself with the [GitHub CLI](https://cli.github.com). This downloads the list of files, checks that this repository's pipeline signed it, then compares every live file with it:

```sh
curl -O https://cshin123.github.io/retirement-calculator/manifest.sha256
gh attestation verify manifest.sha256 --repo cshin123/retirement-calculator
node scripts/verify-live.js https://cshin123.github.io/retirement-calculator/ manifest.sha256
```

## How the code is laid out

| Path                                              | What's there                                                                                |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `src/engine/`                                     | The math. No page code, so it can be tested or reused on its own                            |
| `src/engine/constants.js`                         | Every tax and benefit figure for the year, with its source                                  |
| `src/analysis.js`, `suggestions.js`, `notices.js` | Turn results into answers and next steps                                                    |
| `src/wording.js`                                  | The sentences on the page                                                                   |
| `src/store.js`                                    | What someone has typed, with undo and saving                                                |
| `src/ui/`                                         | Drawing the page, the hill, the opening and the question-by-question guide                  |
| `src/island/`                                     | The 3D page. `world.js` draws it, `plans.js` and `cards.js` turn results into what it shows |
| `3d/index.html`                                   | The 3D page's markup                                                                        |
| `art/island/`                                     | Scripts that make the clouds, far mountains, rock, foam, trees and houses                   |
| `art/gate/`                                       | Python and Blender scripts that make the pictures and shapes in `assets/gate/`              |
| `art/chest/`                                      | Blender scripts that make the treasure chest and the film of it opening                     |
| `art/fanfare/`                                    | The fanfare's score, and a script that plays it with an orchestra                           |
| `vendor/`                                         | three.js, unchanged                                                                         |
| `scripts/`                                        | Building the site, and checking the live copy                                               |
| `e2e/`                                            | Browser tests                                                                               |
| `tests/`                                          | Unit tests, and the Python reference model in `support/`                                    |

To move to a new tax year, update `constants.js`, the figures in the text and sources in `index.html`, the disclosure in `3d/index.html`, and the tables in the reference model.

## Financial disclosure

This calculator is for general education only. It isn't financial, investment, tax, legal or insurance advice, and it doesn't recommend any product, account or strategy. Using it doesn't create an adviser, fiduciary or client relationship with anyone.

The results are hypothetical. They depend on the numbers you enter, on guesses for anything you leave out, and on steady returns that real markets never deliver. They don't predict or guarantee what will happen. All investing carries risk, including losing money, and past performance doesn't guarantee future results.

Tax, Social Security and Medicare figures are for 2027. They were checked against public sources on December 24, 2026, and may be out of date or contain errors. State rules are simplified. The calculator isn't affiliated with or endorsed by the IRS, the Social Security Administration, Medicare or any company named in it.

It comes as is, with no warranty. Before you retire, move money, claim benefits or sell a home, talk to a qualified professional who knows your situation, such as a fee-only fiduciary financial planner or a tax professional.

## How it was made

Designed and directed by [cshin123](https://github.com/cshin123). The code and tests were written with Claude, Anthropic's AI model.
