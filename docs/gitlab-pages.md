# GitLab Pages Publishing

The repository now includes a GitLab Pages pipeline so the tracked Markdown docs can be published as a static site.

## Source of truth

- `README.md`
- `docs/*.md`

These Markdown files stay in the repository as the editable source material.

## Local build

Build the site locally with:

```bash
npm run docs:build
```

That command generates a `public/` folder containing:

- HTML pages derived from the tracked Markdown docs
- a `markdown/` folder with the original source files

## GitLab CI

The GitLab Pages job:

1. installs dependencies with `npm ci`
2. builds the docs site with `npm run docs:build`
3. publishes the generated `public/` directory

## Expected result

Once the repository is on GitLab and the pipeline passes, the docs site should expose:

- a landing page
- the repository README as HTML
- the supporting docs from `docs/`
- the original Markdown sources for download or review
