# Contributing

Thanks for your interest! I make my projects in the hope that others will enjoy them and find them useful too, so contributions of all kinds are welcome and encouraged:

- **Ideas and feedback:** open an issue to suggest a feature, report a bug or tell me how you use the project.
- **Development:** fixes, new features, tests, translations and documentation. For larger changes, open an issue first so we can agree on the direction.
- **Media:** graphics, photos, music, sounds and videos. Only share work you made yourself or have the right to share, and mention its source and license.

Small contributions matter too, and you don't need to be an expert. If you're unsure about something, just ask.

## Getting started

Every pull request is tested, and every push to `main` is tested and published to GitHub Pages.

```sh
npm install
npm start              # builds and serves http://localhost:4173
npm run build          # updates dist/gitree.js, which index.html uses
npm test               # unit tests and browser tests
npm run format
npm run lint           # mistakes such as unused code and misspelt names
```

After changing anything in `src`, run the build and commit `dist/gitree.js` with the change.

- `src/sources` reads repositories: git's own files from disk, or the GitHub API
- `src/model` divides the commits into limbs
- `src/view` places and draws the tree
- `src/ui` holds the panel, the timeline and the pointer controls

The browser tests need Chromium: `npx playwright install chromium`.

Fork the repo, make your change in a branch created from `dev`, and open a pull request to `dev`. Describe what you changed and how you tested it.

## License of contributions

gitree is licensed under the GNU GPL version 3 with the additional terms in [ADDITIONAL-TERMS.txt](ADDITIONAL-TERMS.txt). By sending a contribution you agree that it is released under the same terms.
