'use strict';
const $ = id => document.getElementById(id);
const STORAGE_KEY = 'clear-sudoku';
const MAX_MISTAKES = 3;
const MAX_HISTORY = 150;
const VICTORY = ['A well-earned victory.', 'You found a place for every number. Take a breath — you did it.'];

let candidateExclusions = [];
let highlightedNumber = 0;
let completing = false, autoCompleteDeclined = false, completionRun = 0;
let solution = [], puzzle = [], values = [], notes = [], selected = -1, history = [];
let mistakes = 0, seconds = 0, paused = false, finished = false, noteMode = false;
// The difficulty of the game in progress; the selector reverts to it if a change is cancelled.
let currentDifficulty = $('difficulty').value;

const rowOf = i => Math.floor(i / 9);
const colOf = i => i % 9;
const peers = (a, b) =>
  rowOf(a) === rowOf(b) || colOf(a) === colOf(b) ||
  (Math.floor(a / 27) === Math.floor(b / 27) && Math.floor(colOf(a) / 3) === Math.floor(colOf(b) / 3));
const blocked = () => paused || finished || completing;
const isExcluded = (index, number) => candidateExclusions.some(r => r.index === index && r.number === number);
const isSolved = () => values.every((v, i) => v === solution[i]);

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Game setup -----------------------------------------------------------------

function generate() {
  const level = $('difficulty').value, source = SudokuPuzzles[level];
  const seed = source[Math.floor(Math.random() * source.length)].split('').map(Number);
  const rows = shuffle([0, 1, 2]).flatMap(b => shuffle([0, 1, 2]).map(r => b * 3 + r));
  const cols = shuffle([0, 1, 2]).flatMap(b => shuffle([0, 1, 2]).map(c => b * 3 + c));
  const digits = shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9]), transpose = Math.random() < .5;
  puzzle = rows.flatMap(r => cols.map(c => {
    const v = seed[transpose ? c * 9 + r : r * 9 + c];
    return v ? digits[v - 1] : 0;
  }));
  let rating = SudokuLogic.grade(puzzle);
  // The solver is order-dependent, so a transformed board can grade differently; fall back to the verified seed.
  if (!SudokuLogic.matchesLevel(level, rating)) {
    puzzle = [...seed];
    rating = SudokuLogic.grade(puzzle);
  }
  if (!SudokuLogic.matchesLevel(level, rating)) throw Error('Puzzle does not match its technique rating');
  solution = rating.solution;
}

function newGame() {
  completionRun++;
  completing = false;
  autoCompleteDeclined = false;
  $('auto-complete-dialog').close();
  setCompletionLock(false);
  generate();
  currentDifficulty = $('difficulty').value;
  highlightedNumber = 0;
  candidateExclusions = [];
  values = [...puzzle];
  notes = Array.from({ length: 81 }, () => new Set());
  selected = -1;
  history = [];
  mistakes = 0;
  seconds = 0;
  paused = false;
  finished = false;
  noteMode = false;
  $('resume').hidden = true;
  $('board').inert = false;
  $('pause').textContent = 'Ⅱ';
  $('pause').setAttribute('aria-label', t('Pause game'));
  updateTime();
  render();
}

// Asks before replacing a game in progress, whether from New game or a difficulty change.
function requestNewGame() {
  if (completing) return;
  if (seconds > 0 && !finished) {
    showDialog('Start a fresh puzzle?', 'Your current progress will be replaced.', 'Start new game', 'Keep playing');
  } else newGame();
}

// Persistence ----------------------------------------------------------------

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      solution, puzzle, values, notes: notes.map(n => [...n]), mistakes, seconds,
      difficulty: currentDifficulty, candidateExclusions, autoCompleteDeclined, finished
    }));
  } catch {}
}

function restore() {
  const s = JSON.parse(localStorage.getItem(STORAGE_KEY));
  const isDigit = v => Number.isInteger(v) && v >= 1 && v <= 9;
  const isBoard = a => Array.isArray(a) && a.length === 81 && a.every(v => v === 0 || isDigit(v));
  const count = v => Number.isInteger(v) && v >= 0 ? v : 0;
  if (!s || !isBoard(s.solution) || !isBoard(s.puzzle) || !isBoard(s.values) || !Array.isArray(s.notes) || s.notes.length !== 81) {
    throw Error('No usable saved game');
  }
  ({ solution, puzzle, values } = s);
  notes = s.notes.map(n => new Set(Array.isArray(n) ? n.filter(isDigit) : []));
  candidateExclusions = (Array.isArray(s.candidateExclusions) ? s.candidateExclusions : [])
    .filter(r => r && Number.isInteger(r.index) && r.index >= 0 && r.index < 81 && isDigit(r.number))
    .map(({ index, number }) => ({ index, number }));
  mistakes = count(s.mistakes);
  seconds = count(s.seconds);
  finished = !!s.finished;
  autoCompleteDeclined = !!s.autoCompleteDeclined;
  if (s.difficulty in SudokuLogic.clueLimits) $('difficulty').value = s.difficulty;
  currentDifficulty = $('difficulty').value;
}

// Rendering ------------------------------------------------------------------

function focusCell(index) {
  $('board').children[index]?.focus({ preventScroll: true });
}

function createPencil(i) {
  const pencil = document.createElement('span');
  pencil.className = 'pencil';
  for (let n = 1; n <= 9; n++) {
    const s = document.createElement('span');
    const present = notes[i].has(n);
    s.textContent = present ? n : '';
    // Outside Notes mode a tap on a pencil digit just selects the square.
    if (present && noteMode) s.onclick = e => { e.stopPropagation(); removeCandidate(i, n); };
    if (present && n === highlightedNumber) s.classList.add('same-note');
    pencil.append(s);
  }
  return pencil;
}

function createCell(v, i) {
  const cell = document.createElement('button');
  cell.className = 'cell';
  cell.setAttribute('aria-label', t('Row {row}, column {column}, {value}{given}', {
    row: rowOf(i) + 1, column: colOf(i) + 1, value: v || t('empty'), given: puzzle[i] ? t(', given') : ''
  }));
  cell.tabIndex = i === (selected < 0 ? 0 : selected) ? 0 : -1;
  if (puzzle[i]) cell.classList.add('fixed');
  if (selected >= 0 && peers(i, selected)) cell.classList.add('peer');
  if (v && v === highlightedNumber) cell.classList.add('same');
  if (i === selected) cell.classList.add('selected');
  if (v && v !== solution[i]) cell.classList.add('error');
  if (v) cell.textContent = v;
  else if (notes[i].size) cell.append(createPencil(i));
  cell.onclick = () => {
    if (blocked()) return;
    selected = i;
    render();
    focusCell(i);
  };
  return cell;
}

function render() {
  clearHint();
  if (selected >= 0 && values[selected]) highlightedNumber = values[selected];
  const board = $('board');
  // The cells are rebuilt on every change, so hand keyboard focus to the replacement cell.
  const hadFocus = board.contains(document.activeElement);
  board.replaceChildren();
  values.forEach((v, i) => board.append(createCell(v, i)));
  if (hadFocus) focusCell(selected < 0 ? 0 : selected);
  $('mistakes').textContent = mistakes;
  $('notes').classList.toggle('active', noteMode);
  $('notes').setAttribute('aria-pressed', noteMode);
  $('notes-badge').textContent = t(noteMode ? 'ON' : 'OFF');
  for (const btn of $('numpad').children) {
    const n = +btn.dataset.number;
    btn.classList.toggle('complete', values.filter(v => v === n).length === 9);
  }
  save();
}

function updateTime() {
  const pad = v => String(v).padStart(2, '0');
  $('timer').textContent = `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`;
}

function notify(message) {
  $('toast').dataset.message = message;
  $('toast').textContent = t(message);
  $('toast').classList.add('visible');
  clearTimeout(notify.timeout);
  notify.timeout = setTimeout(() => $('toast').classList.remove('visible'), 2800);
}

const dialogParts = ['dialog-title', 'dialog-text', 'dialog-action', 'dialog-close'];
function showDialog(title, text, action = 'Play again', cancel = 'Keep viewing board') {
  [title, text, action, cancel].forEach((message, k) => {
    const node = $(dialogParts[k]);
    node.dataset.message = message;
    node.textContent = t(message);
  });
  $('dialog').showModal();
}

// Moves ----------------------------------------------------------------------

function snapshot() {
  history.push({
    candidateExclusions: candidateExclusions.map(r => ({ ...r })),
    values: [...values],
    notes: notes.map(n => new Set(n))
  });
  if (history.length > MAX_HISTORY) history.shift();
}

function removeCandidate(index, number) {
  if (blocked() || puzzle[index] || values[index] || !notes[index].has(number)) return;
  snapshot();
  selected = index;
  highlightedNumber = number;
  notes[index].delete(number);
  if (!isExcluded(index, number)) candidateExclusions.push({ index, number });
  render();
}

function toggleNote(index, n) {
  if (notes[index].has(n)) {
    notes[index].delete(n);
    if (!isExcluded(index, n)) candidateExclusions.push({ index, number: n });
  } else {
    notes[index].add(n);
    candidateExclusions = candidateExclusions.filter(r => r.index !== index || r.number !== n);
  }
}

function enter(n, hint = false) {
  if (blocked()) return;
  if (selected < 0) { notify('Choose a square first.'); return; }
  if (puzzle[selected]) { notify('This number is part of the puzzle.'); return; }
  highlightedNumber = n;
  const asNote = noteMode && !hint;
  if (asNote) {
    // A filled square takes no notes: highlight the digit without recording an undo step.
    if (values[selected]) { render(); return; }
    snapshot();
    toggleNote(selected, n);
  } else {
    if (values[selected] === n) return;
    snapshot();
    // Editing a value resets deductions so hints cannot rely on stale eliminations.
    candidateExclusions = [];
    values[selected] = n;
    notes[selected].clear();
    if (n !== solution[selected]) {
      mistakes++;
      notify('Not quite. Take another look.');
    } else {
      for (let i = 0; i < 81; i++) if (peers(i, selected)) notes[i].delete(n);
    }
  }
  render();
  if (isSolved()) {
    finished = true;
    showDialog(...VICTORY);
    save();
  } else if (mistakes >= MAX_MISTAKES) {
    finished = true;
    showDialog('A fresh start awaits.', 'Three mistakes, plenty learned. Try a new puzzle and find your rhythm again.');
    save();
  } else if (!asNote) offerAutoComplete();
}

function erase() {
  if (selected < 0 || puzzle[selected] || blocked()) return;
  snapshot();
  candidateExclusions = [];
  values[selected] = 0;
  notes[selected].clear();
  render();
}

function undo() {
  if (blocked()) return;
  const old = history.pop();
  if (!old) { notify('No moves to undo yet.'); return; }
  values = old.values;
  notes = old.notes;
  candidateExclusions = old.candidateExclusions || [];
  render();
}

function quickNotes() {
  if (blocked()) return;
  const candidates = SudokuLogic.candidates(values);
  for (const r of candidateExclusions) candidates[r.index].delete(r.number);
  const changed = candidates.some((set, i) => set.size !== notes[i].size || [...set].some(n => !notes[i].has(n)));
  if (changed) {
    snapshot();
    notes = candidates;
    render();
  }
  notify('All candidates filled.');
}

function pause() {
  if (finished || completing) return;
  clearHint();
  paused = !paused;
  $('resume').hidden = !paused;
  $('pause').textContent = paused ? '▷' : 'Ⅱ';
  $('pause').setAttribute('aria-label', t(paused ? 'Resume game' : 'Pause game'));
  $('board').inert = paused;
}

// Controls -------------------------------------------------------------------

for (let n = 1; n <= 9; n++) {
  const b = document.createElement('button');
  b.className = 'number';
  b.textContent = n;
  b.dataset.number = n;
  b.setAttribute('aria-label', t('Enter {number}', { number: n }));
  b.onclick = () => enter(n);
  $('numpad').append(b);
}

$('new-game').onclick = requestNewGame;
$('difficulty').onchange = requestNewGame;
$('dialog-action').onclick = () => {
  // Read the chosen level first: closing the dialog reverts an unconfirmed difficulty change.
  const level = $('difficulty').value;
  $('dialog').close();
  $('difficulty').value = level;
  newGame();
};
$('dialog-close').onclick = () => $('dialog').close();
$('dialog').addEventListener('close', () => { $('difficulty').value = currentDifficulty; });
$('pause').onclick = pause;
$('resume').onclick = pause;
$('notes').onclick = () => {
  if (completing) return;
  noteMode = !noteMode;
  render();
};
$('erase').onclick = erase;
$('undo').onclick = undo;
$('quick-notes').onclick = quickNotes;
$('hint').onclick = showHint;

function syncTheme() {
  const dark = document.documentElement.classList.contains('dark');
  $('theme').textContent = dark ? '☀' : '☾';
  $('theme').setAttribute('aria-pressed', String(dark));
  document.querySelector('meta[name="theme-color"]').content = dark ? '#111923' : '#3478de';
}
$('theme').onclick = () => {
  document.documentElement.classList.toggle('dark');
  syncTheme();
  try { localStorage.setItem('sudoku-dark', document.documentElement.classList.contains('dark')); } catch {}
};
const systemTheme = matchMedia('(prefers-color-scheme: dark)');
systemTheme.addEventListener('change', event => {
  let preference = null;
  try { preference = localStorage.getItem('sudoku-dark'); } catch {}
  if (preference === null) {
    document.documentElement.classList.toggle('dark', event.matches);
    syncTheme();
  }
});
syncTheme();

function moveSelection(key) {
  if (selected < 0) selected = 0;
  else {
    const r = rowOf(selected), c = colOf(selected);
    selected = key === 'ArrowRight' ? r * 9 + (c + 1) % 9
      : key === 'ArrowLeft' ? r * 9 + (c + 8) % 9
      : key === 'ArrowDown' ? ((r + 1) % 9) * 9 + c
      : ((r + 8) % 9) * 9 + c;
  }
  render();
  focusCell(selected);
}

document.addEventListener('keydown', e => {
  if (completing || $('auto-complete-dialog').open || $('dialog').open) return;
  if (['SELECT', 'INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
  const key = e.key.toLowerCase();
  if (e.ctrlKey || e.metaKey || e.altKey) {
    // Leave browser shortcuts such as Ctrl+N or Alt+1 alone; undo is the only chord.
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && key === 'z') {
      e.preventDefault();
      undo();
    }
    return;
  }
  if (/^[1-9]$/.test(e.key)) {
    e.preventDefault();
    enter(+e.key);
  } else if (e.key === 'Backspace' || e.key === 'Delete') {
    e.preventDefault();
    erase();
  } else if (key === 'n') {
    $('notes').onclick();
  } else if (e.key.startsWith('Arrow') && !blocked()) {
    e.preventDefault();
    moveSelection(e.key);
  }
});

document.addEventListener('languagechange', () => {
  // render() dismisses the hint panel, so put an open hint back in the new language.
  const hintOpen = !$('hint-panel').hidden && currentHint;
  render();
  if (hintOpen) displayHint(currentHint);
  $('pause').setAttribute('aria-label', t(paused ? 'Resume game' : 'Pause game'));
  for (const btn of $('numpad').children) btn.setAttribute('aria-label', t('Enter {number}', { number: btn.dataset.number }));
  for (const id of dialogParts) {
    const node = $(id);
    if (node.dataset.message) node.textContent = t(node.dataset.message);
  }
  $('toast').classList.remove('visible');
});

// Hints ----------------------------------------------------------------------
// Deductions come from the visible board and notes, not the answer key. The key is
// only consulted to catch a wrong entry or notes that rule out the correct number.

const HINT_TITLES = {
  'x-wing': 'X-Wing', swordfish: 'Swordfish', 'xy-wing': 'XY-Wing', 'xyz-wing': 'XYZ-Wing',
  aic: 'Alternating inference chain', 'forcing-chain': 'Forcing chain',
  pointing: 'Pointing pair / triple', claiming: 'Claiming pair / triple',
  'naked-pair': 'Naked pair', 'naked-triple': 'Naked triple', 'hidden-pair': 'Hidden pair', 'hidden-triple': 'Hidden triple',
  single: 'Only one candidate', row: 'Only place in a row', column: 'Only place in a column', box: 'Only place in a box',
  error: 'Check this square', notes: 'Check your notes', reveal: 'A harder next step'
};
const HINT_MESSAGES = {
  'x-wing': 'Two rows or columns confine this digit to the same two crossing lines. Remove it from the rest of those crossing lines.',
  swordfish: 'Three rows or columns confine this digit to three crossing lines. Remove it from the rest of those crossing lines.',
  'xy-wing': 'The two-candidate pivot forces one of its wings to contain the shared digit. Remove that digit from squares that see both wings.',
  'xyz-wing': 'Every pivot option forces the shared digit into the pivot or a wing. Remove it only from squares that see all three.',
  aic: 'Assuming this candidate is true leads through alternating strong and weak links to it being false. The candidate can be removed.',
  'forcing-chain': 'Both choices in a two-candidate square lead to the same elimination. The candidate can be removed.',
  'pointing-row': 'In this box, {number} can only go in the squares outlined in blue, and they are all in row {line}. So {number} cannot go anywhere else in row {line}.',
  'pointing-column': 'In this box, {number} can only go in the squares outlined in blue, and they are all in column {line}. So {number} cannot go anywhere else in column {line}.',
  'claiming-row': 'In row {line}, {number} can only go in the squares outlined in blue, and they are all in the same box. So {number} cannot go anywhere else in that box.',
  'claiming-column': 'In column {line}, {number} can only go in the squares outlined in blue, and they are all in the same box. So {number} cannot go anywhere else in that box.',
  'naked-pair': 'Two squares share only two digits. Remove those digits from the other squares in the unit.',
  'naked-triple': 'Three squares contain only three digits between them. Remove those digits from the other squares in the unit.',
  'hidden-pair': 'Two digits can only go in these two squares. Remove the other candidates from those squares.',
  'hidden-triple': 'Three digits can only go in these three squares. Remove the other candidates from those squares.',
  single: 'Row {row}, column {column}: {number} is the only remaining candidate after checking the row, column, box, and earlier deductions.',
  row: 'In this row, {number} can only go in column {column}. All other positions have been ruled out by Sudoku constraints and earlier deductions.',
  column: 'In this column, {number} can only go in row {row}. All other positions have been ruled out by Sudoku constraints and earlier deductions.',
  box: 'In this 3 × 3 box, {number} can only go in row {row}, column {column}. All other positions have been ruled out by Sudoku constraints and earlier deductions.',
  error: 'Row {row}, column {column} has an incorrect number. Clear it and reconsider the numbers in its row, column, and box.',
  notes: 'Row {row}, column {column}: your notes rule out the correct number. Reset the notes in this square and take another look.',
  reveal: 'No supported logical step was found. You can keep working or choose to reveal this square.'
};
const HINT_ACTIONS = { error: 'Clear this square', notes: 'Reset these notes', reveal: 'Reveal this square' };

let currentHint = null;

function findHint(board, preferred = -1) {
  return SudokuLogic.next(board, hintCandidates(board), preferred);
}

function hintCandidates(board) {
  const candidates = SudokuLogic.candidates(board);
  for (const r of candidateExclusions) candidates[r.index].delete(r.number);
  // A square with pencil notes uses those candidates; untouched squares use legal candidates.
  for (let i = 0; i < 81; i++) {
    if (notes[i]?.size) for (const n of candidates[i]) if (!notes[i].has(n)) candidates[i].delete(n);
  }
  return candidates;
}

function clearHint() {
  // render() also runs during startup, before hint state is initialized.
  $('hint-panel').hidden = true;
  document.querySelectorAll('.hint-target,.hint-context,.hint-elimination')
    .forEach(cell => cell.classList.remove('hint-target', 'hint-context', 'hint-elimination'));
}

// A pointing or claiming pattern lies in one row or column, so its message names that line and the digit.
function hintMessage(h) {
  if (h.kind !== 'pointing' && h.kind !== 'claiming') return t(HINT_MESSAGES[h.kind]);
  const inRow = h.pattern.every(i => rowOf(i) === rowOf(h.pattern[0]));
  return t(HINT_MESSAGES[h.kind + (inRow ? '-row' : '-column')], {
    number: h.removals[0].number, line: (inRow ? rowOf : colOf)(h.pattern[0]) + 1
  });
}

// One sentence per digit: "Remove 9 from the red squares: R7 C6, R8 C6."
function removalText(removals) {
  const squares = new Map();
  for (const r of removals) {
    if (!squares.has(r.number)) squares.set(r.number, []);
    squares.get(r.number).push(t('R{row} C{column}', { row: rowOf(r.index) + 1, column: colOf(r.index) + 1 }));
  }
  return [...squares].sort((a, b) => a[0] - b[0])
    .map(([number, cells]) => t('Remove {number} from the red squares: {cells}.', { number, cells: cells.join(', ') }))
    .join(' ');
}

function updateHintText() {
  if (!currentHint || $('hint-panel').hidden) return;
  const h = currentHint;
  $('hint-title').textContent = t(HINT_TITLES[h.kind]);
  if (h.removals) {
    $('hint-text').textContent = hintMessage(h) + ' ' + removalText(h.removals);
    if (h.proof) {
      const proof = document.createElement('span');
      proof.className = 'hint-proof';
      const literal = v => 'R' + (rowOf(v.index) + 1) + ' C' + (colOf(v.index) + 1) + (v.truth ? ' = ' : ' ≠ ') + v.number;
      proof.textContent = h.proof.map(chain => chain.map(literal).join(' → ')).join('\n');
      $('hint-text').append(proof);
    }
    $('hint-apply').textContent = t('Update candidates');
    return;
  }
  const params = { row: rowOf(h.index) + 1, column: colOf(h.index) + 1, number: h.number };
  $('hint-text').textContent = t(HINT_MESSAGES[h.kind], params);
  $('hint-apply').textContent = t(HINT_ACTIONS[h.kind] || 'Place {number}', params);
}

function nextHint() {
  const wrong = values.findIndex((v, i) => v && v !== solution[i]);
  if (wrong >= 0) return { index: wrong, kind: 'error', unit: [] };
  // Hints reason from the player's notes, so notes that rule out the answer must be fixed first.
  const badNotes = values.findIndex((v, i) =>
    !v && ((notes[i].size && !notes[i].has(solution[i])) || isExcluded(i, solution[i])));
  if (badNotes >= 0) return { index: badNotes, kind: 'notes', unit: [] };
  const hint = findHint(values, selected);
  if (hint) return hint;
  const index = selected >= 0 && !values[selected] ? selected : values.findIndex(v => !v);
  return index < 0 ? null : { index, number: solution[index], kind: 'reveal', unit: [] };
}

function displayHint(hint) {
  if (hint.removals?.length) highlightedNumber = hint.removals[0].number;
  selected = hint.index;
  render();
  currentHint = hint;
  const cells = $('board').children;
  hint.unit.forEach(i => { if (i !== hint.index) cells[i].classList.add('hint-context'); });
  cells[hint.index].classList.add('hint-target');
  if (hint.removals) {
    hint.pattern.forEach(i => cells[i].classList.add('hint-target'));
    hint.removals.forEach(r => cells[r.index].classList.add('hint-elimination'));
  }
  $('hint-panel').hidden = false;
  updateHintText();
}

function showHint() {
  if (blocked()) return;
  const hint = nextHint();
  if (hint) displayHint(hint);
}

function applyHint() {
  if (blocked() || $('hint-panel').hidden || !currentHint) return;
  const hint = currentHint;
  selected = hint.index;
  if (hint.removals) {
    snapshot();
    candidateExclusions.push(...hint.removals);
    notes = hintCandidates(values);
    render();
  } else if (hint.kind === 'notes') {
    snapshot();
    candidateExclusions = candidateExclusions.filter(r => r.index !== hint.index);
    notes[hint.index] = SudokuLogic.candidates(values)[hint.index];
    render();
  } else if (hint.kind === 'error') erase();
  else enter(hint.number, true);
}

$('hint-close').onclick = clearHint;
$('hint-apply').onclick = applyHint;

// Auto-complete --------------------------------------------------------------
// Unique puzzles have one solution from the start. Offer help only in the final
// nine squares, when each remaining square is already a direct naked single.

function completionPlan() {
  const empty = values.flatMap((v, i) => v ? [] : [i]);
  if (!empty.length || empty.length > 9 || values.some((v, i) => v && v !== solution[i])) return null;
  const candidates = SudokuLogic.candidates(values);
  if (empty.some(i => candidates[i].size !== 1 || !candidates[i].has(solution[i]))) return null;
  return empty.map(index => ({ index, number: [...candidates[index]][0] }));
}

function offerAutoComplete() {
  if (blocked() || autoCompleteDeclined || $('dialog').open || $('auto-complete-dialog').open) return;
  if (completionPlan()) $('auto-complete-dialog').showModal();
}

function declineAutoComplete() {
  autoCompleteDeclined = true;
  $('auto-complete-dialog').close();
  save();
}

function setCompletionLock(locked) {
  $('board').inert = locked || paused;
  document.querySelector('.controls').inert = locked;
  $('difficulty').disabled = locked;
  $('pause').disabled = locked;
  $('board').setAttribute('aria-busy', String(locked));
  if (!locked) $('board').classList.remove('completion-glow');
}

async function autoComplete() {
  if (blocked()) return;
  const plan = completionPlan();
  $('auto-complete-dialog').close();
  if (!plan) return;
  snapshot();
  completing = true;
  const run = ++completionRun;
  clearHint();
  setCompletionLock(true);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  try {
    for (const { index, number } of plan) {
      // A new game started mid-animation cancels this run.
      if (run !== completionRun) return;
      values[index] = number;
      notes[index].clear();
      selected = index;
      for (let i = 0; i < 81; i++) if (peers(i, index)) notes[i].delete(number);
      if (isSolved()) finished = true;
      render();
      $('board').children[index].classList.add('auto-filled');
      await wait(reduced ? 0 : 200);
    }
    if (run !== completionRun) return;
    candidateExclusions = [];
    finished = true;
    save();
    $('board').classList.add('completion-glow');
    await wait(reduced ? 0 : 500);
    if (run === completionRun) showDialog(...VICTORY);
  } finally {
    if (run === completionRun) {
      completing = false;
      setCompletionLock(false);
    }
  }
}

$('auto-complete-yes').onclick = autoComplete;
$('auto-complete-no').onclick = declineAutoComplete;
$('auto-complete-dialog').addEventListener('cancel', () => {
  autoCompleteDeclined = true;
  save();
});

// Startup --------------------------------------------------------------------

try {
  restore();
  render();
  updateTime();
} catch {
  newGame();
}

setInterval(() => {
  if (blocked() || $('auto-complete-dialog').open || document.hidden) return;
  seconds++;
  updateTime();
  if (seconds % 5 === 0) save();
}, 1000);
// pagehide fires where beforeunload does not (mobile, app switch) and keeps the page cacheable.
window.addEventListener('pagehide', save);
document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });

// Recheck a restored near-finished board after all handlers are initialized.
setTimeout(offerAutoComplete, 0);
