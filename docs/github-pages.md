# GitHub Pages Publishing

The repository includes a GitHub Pages workflow so the fellowship and project documentation can be published as a static site.

## Source of truth

- `README.md`
- `docs/*.md`

These Markdown files stay in the repository as the editable source material for the public-facing documentation.

## Local build

Build the site locally with:

```bash
npm run docs:build
```

That command generates a `public/` folder containing:

- HTML pages derived from the tracked Markdown docs
- a `markdown/` folder with the original source files

## GitHub Actions

The GitHub Pages workflow:

1. installs dependencies with `npm ci`
2. builds the docs site with `npm run docs:build`
3. uploads the generated `public/` directory as the Pages artifact
4. deploys the site through GitHub Pages

## Expected result

Once the repository is on GitHub and the workflow passes, the docs site should expose:

- a landing page
- the repository README as HTML
- the supporting docs from `docs/`
- the original Markdown sources for download or review

## Why publish the docs

Publishing the docs matters because this project is both a codebase and a demonstration artifact. A clean Pages site makes it easier to explain:

- what the verifier checks
- why the safe and unsafe demos exist
- how the Firefox extension fits into the workflow
- how WebMCP readiness fits into the roadmap
- why the framework split and agent-callable tools are important
