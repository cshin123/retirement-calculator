# How the pipeline works

One workflow, [`pipeline.yml`](../.github/workflows/pipeline.yml), checks every change and deploys `main`.

```mermaid
flowchart LR
  subgraph every["Every pull request and push"]
    test[Lint and unit tests]
    reference[Second model agrees]
    scan[Secrets and workflow scan]
    codeql[CodeQL]
    deps[Dependencies]
    build[Build once] --> browser[Browser tests]
  end
  every --> gate{Gate}
  gate -->|main only| sign[Sign] --> deploy[Verify and deploy] --> live[Check the live site]
```

A static site has no server to break into. What's left to attack is the path from an edit to a visitor's browser, so that is what this protects. A changed file could quietly give people wrong numbers about their retirement, or send away what they type.

## What it protects against

| What could go wrong                                 | What stops it                                                                                                                                                                                |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A change makes the math wrong                       | Unit tests cover every line of `src/engine/`, and a second model written separately in Python has to agree on 180 plans                                                                      |
| A page starts sending data somewhere                | Browser tests fail on any request that isn't to the site itself or Google Fonts                                                                                                              |
| Insecure code                                       | CodeQL, with its extended security rules, on the JavaScript, the Python and the workflows                                                                                                    |
| A secret is committed                               | Gitleaks reads the whole history. The pipeline has no stored secrets to leak: it deploys and signs with short-lived identity tokens                                                          |
| A hijacked action or scanner                        | Actions are pinned to a commit and scanner images to a digest. Scanners run with no network and a read-only copy of the code                                                                 |
| A hijacked npm package                              | Install scripts are off, npm's signatures are checked, known holes block the change, and new releases wait a week. The build job installs no packages, and jobs that do can't sign or deploy |
| The copy of three.js in `vendor/` is altered        | A test compares it with the published package, byte for byte                                                                                                                                 |
| A pull request abuses the workflow                  | Jobs start with no permissions and add only what they need. Zizmor and actionlint check the workflow itself, and pull requests never reach the jobs that can sign or deploy                  |
| The files are swapped between test and deploy       | They're built once and passed along. The deploy job refuses them unless this workflow signed them, on `main`, for this commit                                                                |
| The live site is changed some other way             | After each deploy, and weekly, every live file is downloaded and compared with the signed manifest                                                                                           |
| A job is skipped or removed without anyone noticing | `Gate` fails if any check is skipped that shouldn't be, and it's the one check that `main` requires                                                                                          |

## What gets signed

The build writes `manifest.sha256`, a checksum for every file on the site. Signing that one file covers all of them. It gets two [attestations](https://docs.github.com/en/actions/concepts/security/artifact-attestations), recorded in Sigstore's public log: where the build came from (SLSA provenance) and what third-party code is in it (a CycloneDX SBOM). All three files are on the live site, so anyone can [check it](../README.md#how-changes-reach-the-site) without trusting this repository's word.

## Going back to an earlier release

Revert the change and let the pipeline run. That keeps `main` and the site the same.

If that's too slow, open the last good run under Actions and re-run its **Deploy** job. It deploys the files that run signed, which are kept for 30 days. Revert the change afterwards, because the next push to `main` deploys `main`.

## Settings it depends on

These live in GitHub, not in the code:

- **Pages** deploys from GitHub Actions. If it's set to deploy from a branch, the pipeline runs its checks and skips the deploy.
- **The rules for `main`** match [`rulesets/main.json`](../.github/rulesets/main.json): changes come by pull request, `Gate` and CodeQL have to pass, and nobody can force-push. Import the file under Settings > Rules > Rulesets.
- **Dependabot alerts** and **private vulnerability reporting** are on, under Settings > Advanced Security. Dependabot's security fixes need the first, and the link in [SECURITY.md](../SECURITY.md) needs the second.

## What it doesn't do

- **No second reviewer.** One person maintains this, so the rules don't ask for an approval. Someone who took over that account could still merge a bad change that passes the checks.
- **No Content-Security-Policy.** GitHub Pages can't send security headers. A policy in the page itself would be the next thing to add.
- **No graphics tests.** The browser tests check that the island opens and gives the right age, not how it looks.
- **iPhones get the calculator tests only.** The island is tested in Chromium.
