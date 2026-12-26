# gitree

**gitree draws the history of a git repository as a growing tree, in the browser.** Branches are limbs, commits are
leaves, merges bear apples, and the latest authors sit in the tree as birds.

**Try it: https://jiidu.github.io/gitree/**

Made by JP Hakoluoto

![A repository drawn as a tree, with its branches listed beside it](docs/tree.png)

Everything happens in the browser: a repository on your own computer is never sent anywhere.

## Reading the tree

| In the tree   | In the repository                                                              |
| ------------- | ------------------------------------------------------------------------------ |
| Trunk         | The main branch                                                                |
| Limb          | A branch, growing from the commit it was started from                          |
| Leaf          | A commit; its colour tells if the branch is in progress, merged or left quiet  |
| Knot          | A merge commit                                                                 |
| Ringed bud    | The tip of a branch that still exists                                          |
| Apple         | A merge: the branch bore fruit                                                 |
| Golden pear   | A tag                                                                          |
| Bird          | One of the five latest authors, sitting by their newest commit                 |
| Bough         | In a long history, one stretch of a branch's commits, the oldest at the bottom |
| Root          | A top-level directory, thicker the more files it has                           |
| Separate stem | A history that shares no commits with the main branch                          |

Click a leaf to see its commit, a branch to find it and see where it was merged, or an author to highlight their
leaves. **Grow** plays the history from the first commit to the last. Drag to move, scroll or pinch to
zoom. **Wind** turns the swaying on and off. It starts off if your system asks for reduced motion, and very large
trees stand still.

![A closer look at a merged branch, with a dashed line to where it was merged](docs/close-up.png)

## Running

Use it at https://jiidu.github.io/gitree/, or get your own copy:

```sh
git clone https://github.com/jiidu/gitree.git
```

Then open `index.html` in a browser; double-clicking the file is enough. The app is static files without runtime
dependencies, so any web server can host it too.

## Opening a repository

**From your computer.** Pick the folder that contains `.git`. The browser reads the git files directly and nothing
is sent anywhere. Chrome and Edge open the folder without listing all its files; other browsers go through a normal
folder upload field, which can be slow when the folder is large. The files still stay on your computer.

**From GitHub.** Write `owner/name`, or link straight to a tree with `?repo=owner/name`. GitHub allows 60 requests an
hour without an access token, and one request brings 100 commits, so a long history is shown only in part. An access
token raises the limit and opens private repositories. It is sent only to GitHub and is not stored.

**A whole forest.** Write only a GitHub name, or use a link such as https://jiidu.github.io/gitree/?user=jiidu, and
every public repository of that person or organisation grows as its own tree in the same view. They share one
timeline, so **Grow** shows in which order the projects were born. Click a tree to open it. Forks are left out, and
without an access token there is room for about 27 repositories with their newest commits.

![The repositories of one GitHub user as a forest in two rows](docs/forest.png)

## Limits

- Git does not record which branch a commit was made on. Names of deleted branches come from the merge messages.
- Squashed and rebased branches leave no trace of a merge, so they look unmerged, or like ordinary commits.
- Worktrees, submodules, SHA-256 repositories and reftables cannot be opened from disk yet.

## Contributing

Bug reports, ideas and code are welcome. Send pull requests against `dev`; it goes to `main` through another one.
Every pull request is tested, and every push to `main` is tested and published to GitHub Pages.

```sh
npm install
npm start              # builds and serves http://localhost:4173
npm run build          # updates dist/gitree.js, which index.html uses
npm test               # unit tests and browser tests
npm run format
```

After changing anything in `src`, run the build and commit `dist/gitree.js` with the change.

- `src/sources` reads repositories: git's own files from disk, or the GitHub API
- `src/model` divides the commits into limbs
- `src/view` places and draws the tree
- `src/ui` holds the panel, the timeline and the pointer controls

The browser tests need Chromium: `npx playwright install chromium`.

## License

gitree is free software: Copyright (C) 2026 JP Hakoluoto, released under the GNU General Public License version 3
(GPL-3.0-only), with additional terms under section 7 of the license. See [LICENSE](LICENSE) for the license text and
[ADDITIONAL-TERMS.txt](ADDITIONAL-TERMS.txt) for the additional terms.

In short, if you share a copy or a modified version:

- keep the notice **"Based on gitree by JP Hakoluoto."** with a link to the original project,
  https://github.com/jiidu/gitree, in the source, in the README or credits, and in the app where users can see it;
- mark a modified version clearly as different from the original, and do not name it gitree;
- share its source code under the same license.

LICENSE and ADDITIONAL-TERMS.txt are the binding text; this summary is not.
