# Freelance Client OS (static site)

Marketing site and blog for [Freelance Client OS](https://freelance.beeseenbyai.com/), published with **GitHub Pages** from the `master` branch (custom domain in `CNAME`).

## Contributing

**Do not push directly to `master`.** GitHub Pages deploys whatever lands on `master`, so every change must go through a pull request:

1. Branch from `master`.
2. Open a PR and wait for the **Build gate** workflow (HTML/JSON parse, internal link checks, `CNAME`, secret scan).
3. After review, merge the PR only when the gate is green.

Direct pushes bypass CI and can break the live site immediately.