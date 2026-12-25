# Retirement calculator

How soon can you retire, and will the money last? This one-page calculator for U.S. households answers with an age, then shows what would move it.

**Try it:** https://cshin123.github.io/retirement-calculator/

> **Not financial advice.** This is an educational estimate. Please read the [financial disclosure](#financial-disclosure).

<img src="docs/screenshot.png" width="360" alt="The calculator on a phone, showing an example answer of retiring at 62">

## What it does

- Finds the earliest age at which savings last to the end of the plan, plus a safer age that still works if returns come in lower.
- Asks one question at a time, or lets you drag sliders and watch the answer change.
- Labels its assumptions next to the answer, such as how fast savings grow, and lets you change each one.
- Compares keeping the house, buying smaller, and selling to rent, including the tax on the sale.
- Shows four quick tips on a first visit, and again from "How to use this".
- Works out what would get you there sooner: spending less, saving more, part-time work, or selling.
- Works for any adult age, single or married, with or without a house, a 401(k) or a Roth.

The numbers that show at first are made up. What you type is saved only in your own browser. The page has no analytics, and the only outside request it makes is for fonts from Google Fonts.

## What the math covers

- 2027 federal tax brackets, taxes on Social Security, and a flat state rate
- The 10% penalty before 59½, the age 55 exception for 401(k)s, and Roth contributions coming out first
- Lower Social Security for people who stop work before 35 years of earnings
- Health costs before Medicare, adjusted by age
- Required withdrawals, mortgage payoff, and the home sale exclusion

It assumes steady returns, treats couples as the same age, and counts no health insurance subsidies. The page lists every assumption and links to its sources.

## Run it

The page is plain HTML, CSS and JavaScript modules, with no build step and no runtime dependencies. Browsers only load modules from a web server, so start a small one:

```sh
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Tests

You need Node 22 or later, and Python 3 for the reference check.

```sh
npm install
npm run check            # lint, formatting and unit tests
npm run test:reference   # compare with a second model, about 20 seconds
```

- **Unit tests** check the tax, Social Security, mortgage, health and withdrawal rules against figures worked out by hand. They also check the suggestions, the wording, and saving and undo.
- **The reference check** compares the results with a second version of the model, written separately in Python, on made-up households.

Both run on every push.

## How the code is laid out

| Path                                              | What's there                                                     |
| ------------------------------------------------- | ---------------------------------------------------------------- |
| `src/engine/`                                     | The math. No page code, so it can be tested or reused on its own |
| `src/engine/constants.js`                         | Every tax and benefit figure for the year, with its source       |
| `src/analysis.js`, `suggestions.js`, `notices.js` | Turn results into answers and next steps                         |
| `src/wording.js`                                  | The sentences on the page                                        |
| `src/store.js`                                    | What someone has typed, with undo and saving                     |
| `src/ui/`                                         | Drawing the page, the hill and the question-by-question guide    |
| `tests/`                                          | Unit tests, and the Python reference model in `support/`         |

To move to a new tax year, update `constants.js`, the figures in the text and sources in `index.html`, and the tables in the reference model.

## Financial disclosure

This calculator is for general education only. It isn't financial, investment, tax, legal or insurance advice, and it doesn't recommend any product, account or strategy. Using it doesn't create an adviser, fiduciary or client relationship with anyone.

The results are hypothetical. They depend on the numbers you enter, on guesses for anything you leave out, and on steady returns that real markets never deliver. They don't predict or guarantee what will happen. All investing carries risk, including losing money, and past performance doesn't guarantee future results.

Tax, Social Security and Medicare figures are for 2027. They were checked against public sources on December 24, 2026, and may be out of date or contain errors. State rules are simplified. The calculator isn't affiliated with or endorsed by the IRS, the Social Security Administration, Medicare or any company named in it.

It comes as is, with no warranty. Before you retire, move money, claim benefits or sell a home, talk to a qualified professional who knows your situation, such as a fee-only fiduciary financial planner or a tax professional.

## How it was made

Designed and directed by [cshin123](https://github.com/cshin123). The code and tests were written with Claude, Anthropic's AI model.
