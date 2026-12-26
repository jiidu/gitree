/*!
 * gitree - Copyright (C) 2026 JP Hakoluoto
 * Original project: https://github.com/jiidu/gitree
 *
 * Free software under the GNU General Public License version 3, with additional terms under its section 7:
 * the attribution above must be kept. See LICENSE and ADDITIONAL-TERMS.txt. There is no warranty.
 */

/** Connects the sources, the model, the drawing and the controls. */
import { createExampleSource } from './model/example-history.js';

import { folderFromFileList, folderFromHandle } from './sources/folder.js';
import { parseRepositoryAddress, readGithubRepository } from './sources/github-repository.js';
import { parseUserName, readGithubUser } from './sources/github-user.js';
import { readLocalRepository } from './sources/local-repository.js';
import { fillCommitCard } from './ui/commit-card.js';
import { countOf, formatDate, formatNumber } from './ui/format.js';
import { countCommitsByAuthor, fillAuthorList, fillBranchList, fillRepositoryList } from './ui/lists.js';
import { attachPointerControls, ZOOM_STEP } from './ui/pointer-controls.js';
import { Timeline } from './ui/timeline.js';
import { BIRD_CENTER_HEIGHT, birdScale } from './view/bird-painter.js';
import { Camera } from './view/camera.js';
import { Flock } from './view/flock.js';
import { createScene, findTreeAt, plantForest, setForestMoment } from './view/forest.js';
import { limbTitle } from './view/labels.js';
import { paintForest, paintTree } from './view/painter.js';
import { readTheme } from './view/theme.js';

const HOVER_DISTANCE_PIXELS = 14;
const FIT_MARGIN_PIXELS = 50;
const TOOLTIP_OFFSET_PIXELS = 14;
// On narrower screens the panel covers the tree instead of standing beside it. Same limit as in the CSS.
const NARROW_SCREEN = window.matchMedia('(max-width: 760px)');
const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)');
const REPOSITORY_PARAMETER = 'repo';
const USER_PARAMETER = 'user';
const BIRD_HOVER_PIXELS = 12;
const BIRD_OUTING_INTERVAL_MS = 8000;
// Swaying is slow, so fewer frames than for the birds are enough and the computer stays cool.
const WIND_FRAME_MS = 33;
// Redrawing more leaves than this all the time would make the page slow.
const WIND_MAX_COMMITS = 4000;

const element = id => document.getElementById(id);
const canvas = element('tree');
const context = canvas.getContext('2d');
const panel = element('panel');
const tooltip = element('tooltip');

const camera = new Camera();
const marks = { hoveredCommit: null, selectedCommit: null, selectedLimb: null, author: null };
let theme = readTheme();
// The tree that is open. While the forest is shown these are null.
let scene = null;
let flock = null;
// Kept also while one of its trees is open, so that the user can come back.
let forest = null;
let isPaintScheduled = false;
let isWindWanted = !REDUCED_MOTION.matches;
let windTimer = null;
// Replaced whenever a new repository fills the lists.
let markChosenBranch = () => {};
let markChosenAuthor = () => {};

const timeline = new Timeline({
  slider: element('moment'),
  playButton: element('play'),
  onChange: showMoment,
});

// ---- Drawing ----

function requestPaint() {
  if (isPaintScheduled) {
    return;
  }
  isPaintScheduled = true;
  requestAnimationFrame(now => {
    isPaintScheduled = false;
    if (shownTrees().length > 0) {
      const size = {
        width: canvas.clientWidth,
        height: canvas.clientHeight,
        pixelRatio: window.devicePixelRatio,
      };
      moveBirds(now);
      blowWind(now);
      if (scene) {
        paintTree(context, { size, camera, scene, flock, theme, marks, now });
      } else {
        paintForest(context, { size, camera, forest, theme, now });
      }
    }
  });
}

/** The trees on the screen: the open one, or all of the forest. */
function shownTrees() {
  if (scene) {
    return [{ scene, flock }];
  }
  return forest ? forest.trees : [];
}

/** Birds in the air keep the drawing going; when all have landed, nothing is drawn until something changes. */
function moveBirds(now) {
  const flocks = shownTrees().map(tree => tree.flock);
  if (REDUCED_MOTION.matches) {
    flocks.forEach(each => each.land());
    return;
  }
  flocks.forEach(each => each.step(now));
  if (flocks.some(each => each.isMoving)) {
    requestPaint();
  }
}

function blowWind(now) {
  const winds = shownTrees().map(tree => tree.scene.wind);
  winds.forEach(wind => wind.step(now));
  if (winds.some(wind => wind.isMoving) && windTimer === null) {
    windTimer = setTimeout(() => {
      windTimer = null;
      requestPaint();
    }, WIND_FRAME_MS);
  }
}

function updateWind() {
  const button = element('wind');
  const scenes = shownTrees().map(tree => tree.scene);
  const commitCount = scenes.reduce((sum, each) => sum + each.history.commits.length, 0);
  const isTooLarge = commitCount > WIND_MAX_COMMITS;
  const isOn = isWindWanted && !isTooLarge;
  for (const { wind } of scenes) {
    wind.isOn = isOn;
  }
  button.disabled = isTooLarge;
  button.title = isTooLarge ? 'There are too many leaves to move smoothly' : '';
  button.setAttribute('aria-pressed', String(isOn));
  requestPaint();
}

function sendBirdOut() {
  if (!REDUCED_MOTION.matches && !document.hidden) {
    const trees = shownTrees();
    trees[Math.floor(Math.random() * trees.length)].flock.startOuting();
    requestPaint();
  }
}

function resizeCanvas() {
  canvas.width = Math.round(canvas.clientWidth * window.devicePixelRatio);
  canvas.height = Math.round(canvas.clientHeight * window.devicePixelRatio);
  requestPaint();
}

/** The part of the screen that is not covered by the panel or the timeline. */
function freeScreenArea() {
  const isPanelBeside = !NARROW_SCREEN.matches && !panel.classList.contains('collapsed');
  const left = (isPanelBeside ? panel.getBoundingClientRect().right : 0) + FIT_MARGIN_PIXELS;
  const headerBottom = panel.getBoundingClientRect().top + panel.querySelector('header').offsetHeight;
  const top = (NARROW_SCREEN.matches ? headerBottom : 0) + FIT_MARGIN_PIXELS;
  const right = canvas.clientWidth - FIT_MARGIN_PIXELS;
  const bottom = document.querySelector('.timeline').getBoundingClientRect().top - FIT_MARGIN_PIXELS / 2;
  return { x: left, y: top, width: Math.max(right - left, 1), height: Math.max(bottom - top, 1) };
}

function fitTree() {
  camera.fit(scene ? scene.layout.bounds : forest.bounds, freeScreenArea());
  requestPaint();
}

function showMoment(visibleCount) {
  if (!scene) {
    const time = setForestMoment(forest, visibleCount);
    element('moment-label').textContent = `${formatDate(time)}, commit ${formatNumber(visibleCount)}`;
    requestPaint();
    return;
  }
  scene.setVisibleCount(visibleCount);
  flock.chooseTargets();
  const { commits } = scene.history;
  const date = formatDate(commits[visibleCount - 1].time);
  element('moment-label').textContent = `${date}, commit ${formatNumber(visibleCount)}`;
  requestPaint();
}

// ---- Choosing things ----

function chooseCommit(commitIndex) {
  marks.selectedCommit = commitIndex;
  element('commit-card').hidden = commitIndex === null;
  if (commitIndex !== null) {
    const { limb } = scene.commitPlaces[commitIndex];
    const elements = { subjectElement: element('commit-subject'), factsElement: element('commit-facts') };
    fillCommitCard(elements, scene.history, limb, commitIndex);
  }
  requestPaint();
}

function chooseLimb(limb) {
  marks.selectedLimb = limb;
  markChosenBranch(limb);
  requestPaint();
}

function chooseBranchFromList(limb) {
  if (marks.selectedLimb === limb) {
    chooseLimb(null);
    return;
  }
  chooseLimb(limb);
  chooseCommit(null);
  if (limb.id === 0) {
    fitTree();
    return;
  }
  const { points } = scene.layout.shapes[limb.id];
  const xs = points.map(point => point.x);
  const ys = points.map(point => point.y);
  const bounds = {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  };
  camera.fit(bounds, freeScreenArea());
  requestPaint();
}

function chooseAuthor(author) {
  marks.author = marks.author === author ? null : author;
  markChosenAuthor(marks.author);
  requestPaint();
}

function findCommitAt(position) {
  const worldPoint = camera.toWorld(position.x, position.y);
  return scene.findCommitNear(worldPoint, HOVER_DISTANCE_PIXELS / Math.min(camera.scale, 1));
}

function findBirdAt(position) {
  const scale = birdScale(camera);
  const worldPoint = camera.toWorld(position.x, position.y);
  const feetPoint = { x: worldPoint.x, y: worldPoint.y + BIRD_CENTER_HEIGHT * scale };
  return flock.findBirdNear(feetPoint, BIRD_HOVER_PIXELS * scale);
}

function hover(position) {
  if (!scene) {
    hoverForest(position);
    return;
  }
  const bird = position && findBirdAt(position);
  const commitIndex = bird ? bird.commitIndex : position && findCommitAt(position);
  canvas.classList.toggle('pointing', commitIndex !== null);
  if (marks.hoveredCommit !== commitIndex) {
    marks.hoveredCommit = commitIndex;
    requestPaint();
  }
  tooltip.hidden = commitIndex === null;
  if (commitIndex !== null) {
    fillTooltip(commitIndex);
    placeTooltip(position);
  }
}

function hoverForest(position) {
  const tree = position && findTreeAt(forest, camera.toWorld(position.x, position.y));
  canvas.classList.toggle('pointing', tree !== null);
  tooltip.hidden = tree === null;
  if (tree !== null) {
    const { commits } = tree.scene.history;
    const name = document.createElement('strong');
    name.textContent = tree.name;
    tooltip.replaceChildren(
      name,
      `${countOf(commits.length, 'commit')}, latest ${formatDate(commits.at(-1).time)}`
    );
    placeTooltip(position);
  }
}

function fillTooltip(commitIndex) {
  const commit = scene.history.commits[commitIndex];
  const subject = document.createElement('strong');
  subject.textContent = commit.subject;
  const branch = limbTitle(scene.commitPlaces[commitIndex].limb);
  tooltip.replaceChildren(subject, `${commit.author}, ${formatDate(commit.time)}, ${branch}`);
}

function placeTooltip({ x, y }) {
  const { width, height } = tooltip.getBoundingClientRect();
  const fitsRight = x + TOOLTIP_OFFSET_PIXELS + width < window.innerWidth;
  const fitsBelow = y + TOOLTIP_OFFSET_PIXELS + height < window.innerHeight;
  tooltip.style.left = `${fitsRight ? x + TOOLTIP_OFFSET_PIXELS : Math.max(x - TOOLTIP_OFFSET_PIXELS - width, 0)}px`;
  tooltip.style.top = `${fitsBelow ? y + TOOLTIP_OFFSET_PIXELS : y - TOOLTIP_OFFSET_PIXELS - height}px`;
}

function click(position) {
  if (!scene) {
    const tree = findTreeAt(forest, camera.toWorld(position.x, position.y));
    if (tree) {
      showTreeOfForest(tree);
    }
    return;
  }
  const commitIndex = findBirdAt(position)?.commitIndex ?? findCommitAt(position);
  chooseCommit(commitIndex);
  chooseLimb(commitIndex === null ? null : scene.commitPlaces[commitIndex].limb);
}

// ---- Opening repositories ----

function showSource(source) {
  scene = createScene(source);
  flock = new Flock(scene);
  const { history, limbs } = scene;
  prepareView();

  markChosenBranch = fillBranchList(element('branches'), limbs, chooseBranchFromList);
  markChosenAuthor = fillAuthorList(element('authors'), history.commits, chooseAuthor);
  describeRepository(history, limbs);

  timeline.reset(history.commits.length);
  fitTree();
}

/** What has to be done whenever something else comes to the screen. */
function prepareView() {
  Object.assign(marks, { hoveredCommit: null, selectedCommit: null, selectedLimb: null, author: null });
  element('commit-card').hidden = true;
  tooltip.hidden = true;
  document.body.dataset.view = scene ? 'tree' : 'forest';
  element('back-to-forest').hidden = !scene || !forest;
  element('load-whole').hidden = true;
  updateWind();
}

function showForest() {
  scene = null;
  flock = null;
  prepareView();

  const { trees, times } = forest;
  fillRepositoryList(element('repositories'), trees, showTreeOfForest);
  element('repository-name').textContent = forest.name;
  element('summary').textContent = [
    countOf(trees.length, 'repository', 'repositories'),
    countOf(times.length, 'commit'),
    `${formatDate(times[0])} – ${formatDate(times.at(-1))}`,
  ].join(', ');
  element('notice').textContent = forest.notices.join(' ');
  canvas.setAttribute(
    'aria-label',
    `The repositories of ${forest.name} drawn as a forest. The repository list tells the same as text.`
  );

  timeline.reset(times.length);
  fitTree();
}

/** Opens a tree with what the forest already knows of it, without new requests to GitHub. */
function showTreeOfForest(tree) {
  showSource(tree.source);
  element('load-whole').hidden = false;
}

function describeRepository(history, limbs) {
  const { commits } = history;
  const existing = limbs.filter(limb => limb.branchNames.length > 0).length;
  const authors = countCommitsByAuthor(commits).length;
  element('repository-name').textContent = history.name;
  element('summary').textContent = [
    countOf(commits.length, 'commit'),
    countOf(authors, 'author'),
    `${countOf(existing, 'branch', 'branches')} now, ${formatNumber(limbs.length - existing)} from the past`,
    `${formatDate(commits[0].time)} – ${formatDate(commits.at(-1).time)}`,
  ].join(', ');
  element('notice').textContent = history.notices.join(' ');
  canvas.setAttribute(
    'aria-label',
    `${history.name} drawn as a tree. The branch and author lists tell the same as text.`
  );
}

function setBusy(isBusy) {
  element('open-folder').disabled = isBusy;
  element('github-form').querySelector('button').disabled = isBusy;
}

/** Runs one loading at a time and shows its progress and its errors. Returns whether it succeeded. */
async function open(load, show) {
  setBusy(true);
  element('error').textContent = '';
  try {
    show(await load(message => (element('status').textContent = message)));
    startGrowing();
    return true;
  } catch (error) {
    console.error(error);
    element('error').textContent = error.message;
    return false;
  } finally {
    element('status').textContent = '';
    setBusy(false);
  }
}

function startGrowing() {
  if (!REDUCED_MOTION.matches) {
    timeline.play();
  }
}

async function openLocalFolder() {
  if (!window.showDirectoryPicker) {
    element('folder-input').click();
    return;
  }
  let handle;
  try {
    handle = await window.showDirectoryPicker({ id: 'repository' });
  } catch (error) {
    // Closing the dialog is not an error.
    if (error.name !== 'AbortError') {
      element('error').textContent = error.message;
    }
    return;
  }
  await openFolder(folderFromHandle(handle));
}

/** Shows a repository that is not a part of the forest, which is then forgotten. */
function showOnlyTree(source) {
  forest = null;
  showSource(source);
}

async function openFolder(folder) {
  const load = onProgress => readLocalRepository(folder, onProgress);
  if (await open(load, showOnlyTree)) {
    setAddressParameter(null);
  }
}

function readToken() {
  return element('github-token').value.trim();
}

/** Opens one repository for "owner/name" and a forest of all of them for just "owner". */
async function openGithub(input) {
  const address = parseRepositoryAddress(input);
  const userName = parseUserName(input);
  if (address) {
    await openGithubRepository(address, showOnlyTree);
  } else if (userName) {
    await openGithubUser(userName);
  } else {
    element('error').textContent = 'Write a name for all its repositories, or owner/name for one of them.';
  }
}

async function openGithubRepository(address, show) {
  const load = onProgress => readGithubRepository(address, readToken(), onProgress);
  if (await open(load, show)) {
    setAddressParameter(REPOSITORY_PARAMETER, `${address.owner}/${address.name}`);
  }
}

async function openGithubUser(userName) {
  const load = onProgress => readGithubUser(userName, readToken(), onProgress);
  const show = ({ name, repositories, notices }) => {
    forest = { name, notices, ...plantForest(repositories, freeScreenArea()) };
    showForest();
  };
  if (await open(load, show)) {
    setAddressParameter(USER_PARAMETER, userName);
  }
}

function returnToForest() {
  showForest();
  setAddressParameter(USER_PARAMETER, forest.name);
}

/** Keeps the address of the page such that it can be shared or bookmarked. */
function setAddressParameter(parameter, value) {
  const url = new URL(window.location.href);
  url.search = parameter ? `?${parameter}=${value}` : '';
  window.history.replaceState(null, '', url);
}

// ---- Controls ----

function zoomMiddle(factor) {
  camera.zoomAt(canvas.clientWidth / 2, canvas.clientHeight / 2, factor);
  requestPaint();
}

function togglePanel() {
  const isCollapsed = panel.classList.toggle('collapsed');
  element('panel-body').hidden = isCollapsed;
  element('toggle-panel').textContent = isCollapsed ? 'Menu' : 'Hide';
  element('toggle-panel').setAttribute('aria-expanded', String(!isCollapsed));
}

function attachControls() {
  attachPointerControls(canvas, camera, {
    onCameraChange: requestPaint,
    onHover: hover,
    onClick: click,
    onFit: fitTree,
  });
  element('zoom-in').addEventListener('click', () => zoomMiddle(ZOOM_STEP));
  element('zoom-out').addEventListener('click', () => zoomMiddle(1 / ZOOM_STEP));
  element('zoom-fit').addEventListener('click', fitTree);
  element('wind').addEventListener('click', () => {
    isWindWanted = !isWindWanted;
    updateWind();
  });
  element('toggle-panel').addEventListener('click', togglePanel);
  element('close-card').addEventListener('click', () => {
    chooseCommit(null);
    chooseLimb(null);
  });

  element('open-folder').addEventListener('click', openLocalFolder);
  element('folder-input').addEventListener('change', event => {
    const { files } = event.target;
    if (files.length > 0) {
      openFolder(folderFromFileList(files));
    }
  });
  element('github-form').addEventListener('submit', event => {
    event.preventDefault();
    openGithub(element('github-address').value);
  });

  element('back-to-forest').addEventListener('click', returnToForest);
  element('load-whole').addEventListener('click', () => {
    openGithubRepository(parseRepositoryAddress(scene.history.name), showSource);
  });

  setInterval(sendBirdOut, BIRD_OUTING_INTERVAL_MS);
  new ResizeObserver(resizeCanvas).observe(canvas);
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    theme = readTheme();
    requestPaint();
  });
}

function start() {
  attachControls();
  if (NARROW_SCREEN.matches) {
    togglePanel();
  }
  showSource(createExampleSource());
  const parameters = new URLSearchParams(window.location.search);
  const requested = parameters.get(REPOSITORY_PARAMETER) ?? parameters.get(USER_PARAMETER);
  if (requested) {
    element('github-address').value = requested;
    openGithub(requested);
  }
}

start();
