import type { Language } from '../core/language.ts';
import { formatNumber, messages, preferredLanguage, translatePage } from './i18n.ts';
import { codeLimit, worksheetLimit, defaultProfile, formatCode, maxSeed, parseCode, profileIds, profileLabel, profiles, puzzleCode } from './profiles.ts';
import type { Profile, PuzzleCode } from './profiles.ts';
// The generator page: reads the controls, generates in a worker, draws the sheet and the solution.

import { Worksheet } from '../core/print-key.ts';
import { applyFold, describe, initState, isDiagonal, N } from '../core/index.ts';
import type { FlapMove, FullMove, MoveKind, Puzzle, TuckMove } from '../core/index.ts';
import { canvasLabeler } from './labels.ts';
import { batchAnswersPdf, batchPdf, BATCH_CELLS, calibrationPdf, CELLS, DEFAULT_CELL, puzzlePdf } from './print.ts';
import type { Flip, PaperSize, PrintOptions } from './print.ts';
import { DEFAULT_INK, numberCell, sheetSvg, solutionHtml } from './render.ts';
import type { Appearance } from './render.ts';
import type { GenerateArgs, WorkerReply, WorkerRequest } from './worker.ts';
import workerSource from 'virtual:worker-source';

const COLORS = [
  ['yellow', '#d9d23a'], ['lilac', '#a98bd0'], ['red', '#e2474b'],
  ['orange', '#f0a23a'], ['turquoise', '#4fb5ad'], ['gray', '#b4b0bf'],
] as const;
const STORAGE_KEY = 'foldopia';
const PRINT_KEY = 'foldopia-print';
const INK_KEY = 'foldopia-ink';
const LANGUAGE_KEY = 'foldopia-language';
const LANGUAGE_TRANSITION_KEY = 'foldopia-language-transition';

const $ = <E extends HTMLElement = HTMLElement>(id: string): E => document.getElementById(id) as E;
const input = (id: string) => $<HTMLInputElement>(id);
const select = (id: string) => $<HTMLSelectElement>(id);

const ui: { color: string | null; showSol: boolean } = { color: null, showSol: false };
const sheetColor = (p: Puzzle, color = ui.color) => color ?? COLORS[(p.seed - 1) % COLORS.length]![1];

function store(k: string, v: string): void { try { localStorage.setItem(k, v); } catch { /* storage may be unavailable */ } }
function load(k: string): string | null { try { return localStorage.getItem(k); } catch { return null; } }

const languageSelect = document.querySelector<HTMLSelectElement>('select#language');
const languageLink = document.querySelector<HTMLAnchorElement>('a#language');
const pageLanguage = document.documentElement.dataset.pageLanguage;
let language = preferredLanguage(pageLanguage ?? load(LANGUAGE_KEY), navigator.languages ?? [navigator.language]);

type GenerationError = 'workerStart' | 'workerGenerate' | 'noPuzzle';
type GenerationState =
  | { kind: 'idle' | 'editing' | 'invalid' }
  | { kind: 'pending'; code: PuzzleCode }
  | { kind: 'ready'; puzzle: Puzzle }
  | { kind: 'failed'; code: PuzzleCode; error: GenerationError };
const gen: { worker: Worker | null; id: number; state: GenerationState } = {
  worker: null, id: 0, state: { kind: 'idle' },
};
const statusMessages = new Map<HTMLElement, () => string>();

function setStatus(id: string, message?: () => string): void {
  const element = $(id);
  if (message) statusMessages.set(element, message);
  else statusMessages.delete(element);
  element.textContent = message?.() ?? '';
}

type FeedbackState = 'idle' | 'feedbackSending' | 'feedbackSent' | 'feedbackFailed';

const feedbackForm = document.querySelector<HTMLFormElement>('#feedbackForm');
if (feedbackForm) {
  const fields = feedbackForm.querySelector('fieldset')!;
  let feedbackState: FeedbackState = 'idle';

  function setFeedbackState(state: FeedbackState): void {
    feedbackState = state;
    fields.disabled = state === 'feedbackSending';
    setStatus('feedbackStatus', state === 'idle' ? undefined : () => messages[language][state]);
  }

  feedbackForm.addEventListener('input', () => {
    if (feedbackState !== 'feedbackSending') setFeedbackState('idle');
  });
  feedbackForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (feedbackState === 'feedbackSending') return;

    const data = new FormData(feedbackForm);
    if (input('feedbackPuzzle').checked && gen.state.kind === 'ready') {
      const url = new URL(location.pathname, location.origin);
      url.hash = encodeURIComponent(puzzleCode(gen.state.puzzle));
      data.set('puzzle', url.href);
    }

    setFeedbackState('feedbackSending');
    try {
      const response = await fetch(feedbackForm.action, {
        method: 'POST',
        body: data,
        headers: { Accept: 'application/json' },
        credentials: 'omit',
        referrerPolicy: 'strict-origin',
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) {
        setFeedbackState('feedbackFailed');
        return;
      }
      feedbackForm.reset();
      setFeedbackState('feedbackSent');
    } catch {
      setFeedbackState('feedbackFailed');
    }
  });
  $('feedback').hidden = false;
}

function renderGenerationStatus(): void {
  const text = messages[language];
  const state = gen.state;
  if (state.kind === 'invalid' || state.kind === 'editing') {
    const message = state.kind === 'invalid' ? codeError(input('seed').value) : '';
    input('seed').setCustomValidity(message);
    $('meta').textContent = message;
    return;
  }
  $('meta').textContent = state.kind !== 'failed' ? text.generating
    : state.error === 'workerGenerate' ? text.workerGenerate(formatCode(state.code))
    : text[state.error];
}

function applyLanguage(): void {
  document.documentElement.lang = language;
  if (languageSelect) {
    languageSelect.value = language;
    translatePage(language);
  }
  const text = messages[language];
  for (const [i, profile] of profileIds.entries()) {
    select('profile').options[i]!.text = profileLabel(profile, language, !input('doubleSided').checked);
  }
  for (const [i, [name]] of COLORS.entries()) {
    const button = $('swatches').children[i] as HTMLButtonElement;
    button.setAttribute('aria-label', text[name]);
    button.title = text[name];
  }
  renderSolutionToggle();
  if (gen.state.kind === 'ready') show();
  else renderGenerationStatus();
  for (const [element, message] of statusMessages) element.textContent = message();
}

function renderSolutionToggle(): void {
  const text = messages[language];
  $('toggleSol').textContent = ui.showSol ? text.hideSolution : text.showSolution;
  $('toggleSol').setAttribute('aria-expanded', String(ui.showSol));
}

function textureSetting(value: unknown): Appearance['texture'] {
  return value === 'bands' || value === 'checker' || value === 'relief' ? value : DEFAULT_INK.texture;
}

function inkSettings(): Omit<Appearance, 'sheet'> {
  return {
    dark: input('darkInk').value,
    light: input('lightInk').value,
    texture: textureSetting(select('texture').value),
  };
}

function initInk(): void {
  try {
    const saved = JSON.parse(load(INK_KEY) ?? 'null') as Partial<Omit<Appearance, 'sheet'>> | null;
    const { dark = '', light = '' } = saved ?? {};
    input('darkInk').value = /^#[0-9a-f]{6}$/i.test(dark) ? dark : DEFAULT_INK.dark;
    input('lightInk').value = /^#[0-9a-f]{6}$/i.test(light) ? light : DEFAULT_INK.light;
    select('texture').value = textureSetting(saved?.texture);
  } catch { /* ignore broken saved settings */ }
  for (const id of ['darkInk', 'lightInk', 'texture']) {
    $(id).addEventListener('input', () => {
      store(INK_KEY, JSON.stringify(inkSettings()));
      show();
    });
  }
}


const defaultCode: PuzzleCode = { profile: defaultProfile, seed: 1, decoyPercent: 0 };
// Older saved settings and #n links predate profile A as the default.
const legacyDefaultProfile: Profile = 'D';

function looksLikeCode(hash: string): boolean {
  return /^%?[A-H]-/i.test(hash);
}

function settings(): PuzzleCode {
  return parseCode(input('seed').value) ?? defaultCode;
}

function codeError(value: string): string {
  const code = parseCode(value);
  if (!code) return messages[language].invalidCode;
  const limit = codeLimit(code);
  return code.seed <= limit ? '' : messages[language].catalogueLimit(code.profile, limit);
}

// An edit invalidates the displayed result immediately. A late worker reply
// must never make that result downloadable again.
function clearSelection(kind: 'editing' | 'invalid'): void {
  if (gen.state.kind === 'pending') {
    gen.worker?.terminate();
    gen.worker = null;
  }
  gen.id++;
  gen.state = { kind };
  $('board').classList.remove('busy');
  for (const id of ['front', 'back', 'steps', 'capNo']) $(id).replaceChildren();
  for (const id of ['copy', 'pdf', 'toggleSol']) $<HTMLButtonElement>(id).disabled = true;
  setStatus('printMsg');
  setStatus('toast');
  markBatchStale();
  updateLanguageLink();
  renderGenerationStatus();
}

function validatedCode(): PuzzleCode | null {
  const field = input('seed');
  if (codeError(field.value)) {
    clearSelection('invalid');
    field.reportValidity();
    return null;
  }
  field.setCustomValidity('');
  return parseCode(field.value);
}

function updateLanguageLink(): void {
  if (!languageLink || gen.state.kind === 'idle') return;
  languageLink.hash = encodeURIComponent(input('seed').value);
}

type LanguageTransition = {
  destination: string;
  color: string | null;
  showSolution: boolean;
  batchCount: string;
  batchCell: string;
  batch?: StoredBatch;
};

function saveLanguageTransition(event: MouseEvent): void {
  if (!languageLink || event.defaultPrevented || event.button !== 0 ||
      event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const transition: LanguageTransition = {
    destination: languageLink.pathname + languageLink.hash,
    color: ui.color,
    showSolution: ui.showSol,
    batchCount: input('batchCount').value,
    batchCell: select('batchCell').value,
  };
  try {
    const batch = batchState.kind === 'generating' ? storeBatch(batchState.snapshot, batchState.progress)
      : batchState.kind === 'ready' ? storeBatch(batchState.snapshot) : undefined;
    sessionStorage.setItem(LANGUAGE_TRANSITION_KEY, JSON.stringify({ ...transition, batch }));
  } catch {
    // The smaller preferences may still fit if the batch exceeds the storage quota.
    try { sessionStorage.setItem(LANGUAGE_TRANSITION_KEY, JSON.stringify(transition)); }
    catch { /* storage may be unavailable */ }
  }
}

function restoreLanguageTransition(): ReturnType<typeof restoreBatch> {
  try {
    const saved = sessionStorage.getItem(LANGUAGE_TRANSITION_KEY);
    if (!saved) return;
    sessionStorage.removeItem(LANGUAGE_TRANSITION_KEY);
    const transition = JSON.parse(saved) as LanguageTransition;
    if (transition.destination !== location.pathname + location.hash) return;
    if (transition.color === null || COLORS.some(([, color]) => color === transition.color)) ui.color = transition.color;
    ui.showSol = transition.showSolution === true;
    if (typeof transition.batchCount === 'string') input('batchCount').value = transition.batchCount;
    if (BATCH_CELLS.some(cell => String(cell) === transition.batchCell)) select('batchCell').value = transition.batchCell;
    if (transition.batch) return restoreBatch(transition.batch);
  } catch { /* ignore unavailable storage or a broken saved transition */ }
}

function setCode(code: PuzzleCode, keepNumber = false): void {
  const limit = codeLimit(code);
  if (!keepNumber && code.seed > limit) code = { ...code, seed: 1 };
  input('batchCount').max = String(worksheetLimit(code));
  $('easyOptions').hidden = worksheetLimit(code) === 50;
  const single = codeLimit({ ...code, doubleSided: false });
  const duplex = codeLimit({ ...code, doubleSided: true });
  const showNote = single < maxSeed && code.profile !== 'A';
  $('catalogueNote').hidden = !showNote;
  setStatus('catalogueNote', showNote ? () => messages[language].catalogueNote(code.profile, single, duplex) : undefined);
  $<HTMLButtonElement>('prev').disabled = code.seed === 1;
  $<HTMLButtonElement>('next').disabled = code.seed === limit;
  input('seed').value = formatCode(code);
  input('seed').setCustomValidity('');
  select('profile').value = code.profile;
  input('doubleSided').checked = !!code.doubleSided;
  for (const option of select('profile').options) {
    option.text = profileLabel(option.value as Profile, language, !code.doubleSided);
  }
  input('decoy').valueAsNumber = code.decoyPercent;
  $('decoyVal').textContent = code.decoyPercent + '%';
}

function generationArgs({ profile, seed, decoyPercent, doubleSided }: PuzzleCode): GenerateArgs {
  const { level, diag, tech } = profiles[profile];
  return [seed, level, decoyPercent / 100, diag, tech, !doubleSided];
}

function createWorker(): Worker {
  const url = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
  try {
    return new Worker(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function startWorker(): Worker {
  const w = createWorker();
  w.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
    if (gen.worker !== w || data.id !== gen.id) return;
    if ('error' in data) done(null, data.error);
    else done(data.puzzle);
  };
  w.onerror = () => {
    if (gen.worker !== w) return;
    w.terminate();
    gen.worker = null;
    done(null, 'workerStart');
  };
  return w;
}

function request(): void {
  if (codeError(input('seed').value)) {
    clearSelection('invalid');
    return;
  }
  markBatchStale();
  const st = settings();
  const wasPending = gen.state.kind === 'pending';
  gen.id++;
  gen.state = { kind: 'pending', code: st };
  updateLanguageLink();
  const args = generationArgs(st);
  $('board').classList.add('busy');
  $('board').classList.toggle('single-sided', !st.doubleSided);
  $<HTMLButtonElement>('pdf').disabled = true;
  $<HTMLButtonElement>('copy').disabled = true;
  setStatus('printMsg');
  setStatus('toast');
  $('steps').hidden = true;
  $('solBox').hidden = false;
  $('backPreview').hidden = !st.doubleSided;
  $('singlePrintHelp').hidden = !!st.doubleSided;
  for (const el of document.querySelectorAll<HTMLElement>('[data-duplex]')) el.hidden = !st.doubleSided;
  renderGenerationStatus();
  try {
    // A newer request makes the running one pointless: drop it rather than queue behind it.
    if (wasPending && gen.worker) { gen.worker.terminate(); gen.worker = null; }
    gen.worker ??= startWorker();
    const msg: WorkerRequest = { id: gen.id, args };
    gen.worker.postMessage(msg);
  } catch {
    gen.worker?.terminate();
    gen.worker = null;
    done(null, 'workerStart');
  }
}

function done(p: Puzzle | null, error: GenerationError = 'noPuzzle'): void {
  if (gen.state.kind !== 'pending') return;
  gen.state = p ? { kind: 'ready', puzzle: p } : { kind: 'failed', code: gen.state.code, error };
  updateLanguageLink();
  $('board').classList.remove('busy');
  if (!p) {
    $('front').replaceChildren();
    $('back').replaceChildren();
    $('capNo').textContent = '';
    renderGenerationStatus();
    return;
  }
  $<HTMLButtonElement>('toggleSol').disabled = false;
  $<HTMLButtonElement>('pdf').disabled = false;
  $<HTMLButtonElement>('copy').disabled = false;
  show();
}


function show(): void {
  if (gen.state.kind !== 'ready') return;
  const text = messages[language];
  const { puzzle: p } = gen.state;
  const code = puzzleCode(p);
  const color = sheetColor(p);
  const appearance = { ...inkSettings(), sheet: color };
  document.documentElement.style.setProperty('--sheet', color);
  for (const b of $('swatches').children) b.setAttribute('aria-pressed', String((b as HTMLElement).dataset['c'] === color));

  $('front').innerHTML = sheetSvg(p.faces, 0, appearance, numberCell(p), `${code}.`, language);
  $('back').innerHTML = p.singleSided ? '' : sheetSvg(p.faces, 1, appearance, -1, '', language);
  $('capNo').textContent = `${text.number} ${code}`;

  // Measured in cells; a triangle is half a cell, a lone quarter is a quarter.
  const cnt = (c: 'B' | 'W') => p.faces.reduce((a, f) => a + f.reduce((t, face) => t + Object.values(face).filter(v => v === c).length, 0), 0) / 4;
  const kinds = (k: MoveKind) => p.folds.filter(f => f.kind === k).length;
  $('meta').innerHTML =
    `<span>${text.folds} <b>${p.folds.length}</b></span><span>${text.diagonalFolds} <b>${p.folds.filter(f => isDiagonal(f.t)).length}</b></span>` +
    `<span>${text.partialFolds} <b>${kinds('flap')}</b></span><span>${text.tucks} <b>${kinds('tuck')}</b></span>` +
    `<span>${text.darkCells} <b>${formatNumber(cnt('B'), language)}</b></span><span>${text.lightCells} <b>${formatNumber(cnt('W'), language)}</b></span>` +
    `<span>${text.rating} <span class="stars" aria-label="${p.stars} ${text.outOfFive}">${'■'.repeat(p.stars)}${'□'.repeat(5 - p.stars)}</span></span>` +
    `<span>${text.check} <b>${text.solvable}</b></span>`;

  $('steps').innerHTML = solutionHtml(p, appearance, language);
  $('steps').hidden = !ui.showSol;
  $('solBox').hidden = ui.showSol;
  store(STORAGE_KEY, JSON.stringify({ code: puzzleCode(p), color: ui.color }));
}

/** The current puzzle as JSON: each cell is four letters for its quarters n, e, s, w (B black, W white, N sheet colour). */
function exportJson(p: Puzzle): string {
  const rows = (side: 0 | 1) => Array.from({ length: N }, (_, y) =>
    p.faces.slice(y * N, y * N + N).map(f => f[side].n + f[side].e + f[side].s + f[side].w).join(' '));
  return JSON.stringify({
    code: puzzleCode(p), number: p.seed, level: p.level, diagonals: p.diag, techniques: p.tech, top: p.topColor,
    ...(p.singleSided ? { singleSided: true } : {}),
    front: rows(0),
    back: rows(1),
    folds: p.folds.map(f => ({
      kind: f.kind, line: f.t, c: f.c, moves: f.side, dir: f.dir,
      ...(f.kind === 'tuck' ? { depth: f.depth } : {}),
      ...(f.kind !== 'full' ? { layers: [...f.flap].sort((a, b) => a - b) } : {}),
      text: describe(f, language),
    })),
  }, null, 2);
}

function printOptions(): PrintOptions {
  const mm = (id: string) => Math.max(-10, Math.min(10, Math.round((parseFloat(input(id).value.replace(',', '.')) || 0) * 10) / 10));
  return {
    paper: select('paper').value as PaperSize,
    flip: select('flip').value as Flip,
    dx: mm('dx'),
    dy: mm('dy'),
    solution: input('withSol').checked,
    cell: CELLS.includes(Number(select('cell').value)) ? Number(select('cell').value) : DEFAULT_CELL,
  };
}

// Inside a Claude artifact viewer, plain downloads are blocked and files go through the host's `downloads`
// capability, which asks the viewer to confirm. A standalone copy of the page has no `window.claude`.
interface HostSaver { save(r: { filename: string; data: Blob }): Promise<unknown> }
const host = (window as { claude?: { use(name: 'downloads'): Promise<HostSaver | null> } }).claude;
const hostSaver: Promise<HostSaver | null> = host ? host.use('downloads').catch(() => null) : Promise.resolve(null);

async function save(name: string, blob: Blob): Promise<void> {
  const saver = await hostSaver;
  if (saver) { await saver.save({ filename: name, data: blob }); return; }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function pdfBlob(doc: ReturnType<typeof puzzlePdf>): Promise<Blob> {
  return new Blob([await doc.bytes() as BlobPart], { type: 'application/pdf' });
}

async function openAnswersTab(name: string, locale: Language, makePdf: () => Promise<Blob>): Promise<void> {
  // Open the tab during the click, before asynchronous PDF generation.
  const tab = window.open('', '_blank');
  if (!tab) throw () => messages[language].popupBlocked;
  const text = messages[locale];
  try {
    tab.opener = null;
    tab.document.title = name;
    tab.document.documentElement.lang = locale;
    tab.document.body.textContent = text.makingPdf;
    const blob = await makePdf();
    if (tab.closed) return;
    const url = URL.createObjectURL(blob);
    const cleanup = window.setInterval(() => {
      if (!tab.closed) return;
      window.clearInterval(cleanup);
      URL.revokeObjectURL(url);
    }, 1000);
    if (navigator.pdfViewerEnabled === false) {
      const link = tab.document.createElement('a');
      link.href = url;
      link.download = name;
      link.textContent = text.downloadAnswers;
      tab.document.body.replaceChildren(link);
    } else {
      tab.location.replace(url);
    }
  } catch (e) {
    tab.close();
    throw e;
  }
}

async function savePdf(name: string, blob: Blob, statusId: string, singleSided: boolean): Promise<void> {
  await save(name, blob);
  setStatus(statusId, () => messages[language].pdfReady(name, singleSided));
}

function pdfError(e: unknown, action: string): string {
  const error = e as { code?: string; name?: string; message?: string } | null;
  if (error?.code === 'declined' || error?.name === 'AbortError') return messages[language].cancelled;
  return messages[language].pdfError(action, typeof e === 'function' ? e() : error?.message ?? String(e));
}

/** Builds a PDF and hands it to the viewer as a file to save. */
async function download(
  name: string, make: (o: PrintOptions) => ReturnType<typeof puzzlePdf>,
  singleSided = false,
): Promise<void> {
  const o = printOptions();
  const statusId = 'printMsg';
  store(PRINT_KEY, JSON.stringify(o));
  setStatus(statusId, () => messages[language].makingPdf);
  try {
    // Labels are drawn with the page font, which may still be loading.
    await document.fonts.ready;
    await savePdf(name, await pdfBlob(make(o)), statusId, singleSided);
  } catch (e) {
    setStatus(statusId, () => pdfError(e, messages[language].savePdf));
  }
}

async function generateBatch(
  snapshot: BatchSnapshot, progress: BatchProgress, statusId: string, signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted();
  const worker = createWorker();
  const { puzzles } = snapshot;
  const { code, count } = progress;
  const limit = codeLimit(code);
  const worksheet = new Worksheet();
  for (const puzzle of puzzles) worksheet.accept(puzzle);
  let cancel: (() => void) | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      cancel = () => reject(signal.reason);
      signal.addEventListener('abort', cancel, { once: true });
      const next = () => {
        const seed = progress.nextSeed;
        if ((limit === maxSeed && maxSeed - seed + 1 < count - puzzles.length) ||
            (limit < maxSeed && puzzles.length + snapshot.skipped >= limit) || snapshot.skipped >= 4 * count) {
          reject(() => messages[language].batchExhausted(puzzles.length, count, snapshot.skipped));
          return;
        }
        const candidate = { ...code, seed };
        setStatus(statusId, () => messages[language].batchProgress(formatCode(candidate), puzzles.length, count, snapshot.skipped));
        const msg: WorkerRequest = { id: seed, args: generationArgs(candidate) };
        try {
          worker.postMessage(msg);
        } catch (e) {
          reject(e);
        }
      };
      worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
        if (data.id !== progress.nextSeed) return;
        if ('error' in data) {
          reject(() => data.error === 'workerStart' ? messages[language].workerStart
            : messages[language].workerGenerate(formatCode({ ...code, seed: data.id })));
          return;
        }
        const p = data.puzzle;
        if (p && worksheet.accept(p)) puzzles.push(p);
        else snapshot.skipped++;
        progress.nextSeed = limit < maxSeed && data.id === limit ? 1 : data.id + 1;
        if (puzzles.length === count) resolve();
        else next();
      };
      worker.onerror = () => reject(() => messages[language].workerGenerate(formatCode({ ...code, seed: progress.nextSeed })));
      next();
    });
  } finally {
    if (cancel) signal.removeEventListener('abort', cancel);
    worker.terminate();
  }
}

interface BatchOptions {
  paper: PaperSize;
  cell: typeof BATCH_CELLS[number];
  color: string | null;
  ink: Omit<Appearance, 'sheet'>;
}

interface BatchSnapshot extends BatchOptions {
  puzzles: Puzzle[];
  skipped: number;
  inputKey?: string;
}

interface BatchProgress {
  code: PuzzleCode;
  count: number;
  nextSeed: number;
}

type StoredMove = FullMove | ((Omit<FlapMove, 'flap'> | Omit<TuckMove, 'flap'>) & { flap: number[] });
type StoredPuzzle = Omit<Puzzle, 'states' | 'folds'> & { folds: StoredMove[] };
type StoredBatch = Omit<BatchSnapshot, 'puzzles'> & { puzzles: StoredPuzzle[]; progress?: BatchProgress };

function storeBatch(snapshot: BatchSnapshot, progress?: BatchProgress): StoredBatch {
  return {
    ...snapshot,
    progress,
    // Store the accepted sheets and moves. Folded states can be replayed from those moves.
    puzzles: snapshot.puzzles.map(({ states: _states, folds, ...puzzle }) => ({
      ...puzzle, folds: folds.map(move => move.kind === 'full' ? move : { ...move, flap: [...move.flap] }),
    })),
  };
}

function restoreBatch(stored: StoredBatch): { snapshot: BatchSnapshot; progress?: BatchProgress } | undefined {
  const { progress, puzzles, ...settings } = stored;
  if ((!progress && !puzzles.length) || puzzles.some(puzzle => !puzzle.singleSided)) return;
  if (progress && (!Number.isInteger(progress.count) || progress.count <= puzzles.length ||
      progress.count > worksheetLimit(progress.code) || !Number.isInteger(progress.nextSeed) ||
      progress.nextSeed < 1 || progress.nextSeed > codeLimit(progress.code))) return;
  const snapshot: BatchSnapshot = {
    ...settings,
    inputKey: settings.inputKey ?? (progress && batchInputKey(progress.code, progress.count, settings)),
    puzzles: puzzles.map(({ folds, ...puzzle }) => {
      const moves = folds.map(move => move.kind === 'full' ? move : { ...move, flap: new Set(move.flap) });
      let state = initState();
      const states = [state];
      for (const move of moves) {
        state = applyFold(state, move);
        states.push(state);
      }
      return { ...puzzle, folds: moves, states };
    }),
  };
  const worksheet = new Worksheet();
  if (!snapshot.puzzles.every(p => worksheet.accept(p))) return;
  return { snapshot, progress };
}

type BatchState =
  | { kind: 'empty' | 'stale' }
  | { kind: 'generating'; controller: AbortController; snapshot: BatchSnapshot; progress: BatchProgress }
  | { kind: 'ready'; snapshot: BatchSnapshot; refresh: () => Promise<void> };
let batchState: BatchState = { kind: 'empty' };
let batchUrl: string | null = null;

function clearBatchPreview(): void {
  const frame = $<HTMLIFrameElement>('batchFrame');
  const open = $<HTMLAnchorElement>('batchOpen');
  $('batchDetails').hidden = open.hidden = true;
  $('batchPreview').hidden = true;
  $('batchPreviewButton').hidden = false;
  frame.removeAttribute('src');
  open.removeAttribute('href');
  if (batchUrl) URL.revokeObjectURL(batchUrl);
  batchUrl = null;
}

function batchOptions(): BatchOptions {
  const { paper } = printOptions();
  const cell = BATCH_CELLS.find(size => size === Number(select('batchCell').value)) ?? BATCH_CELLS[0];
  return { paper, cell, color: ui.color, ink: inkSettings() };
}

function batchInputKey(code: PuzzleCode, count: number, { paper, cell, color, ink }: BatchOptions): string {
  return JSON.stringify([formatCode({ ...code, doubleSided: false }), count, paper, cell, color, ink.dark, ink.light, ink.texture]);
}

function batchMatchesSettings(snapshot: BatchSnapshot): boolean {
  const code = parseCode(input('seed').value);
  return !!code && snapshot.inputKey === batchInputKey(code, input('batchCount').valueAsNumber, batchOptions());
}

function setBatchStale(): void {
  batchState = { kind: 'stale' };
  $('batchAnswers').onclick = null;
  $('batchPdf').onclick = null;
  clearBatchPreview();
  $('batchMsg').hidden = false;
  setStatus('batchMsg', () => messages[language].batchStale);
}

function markBatchStale(): void {
  if (batchState.kind !== 'ready' && batchState.kind !== 'generating') return;
  if (batchMatchesSettings(batchState.snapshot)) return;
  if (batchState.kind === 'generating') batchState.controller.abort();
  setBatchStale();
}

function previewBatch(): void {
  const selected = validatedCode();
  if (!selected) return;
  const code = { ...selected, doubleSided: false };
  const statusId = 'batchMsg';
  const count = input('batchCount').valueAsNumber;
  $(statusId).hidden = false;
  const limit = worksheetLimit(code);
  if (!Number.isInteger(count) || count < 1 || count > limit || code.seed + count - 1 > maxSeed) {
    setStatus(statusId, () => limit < 50 ? messages[language].easyLimit : messages[language].batchLimits);
    return;
  }
  const options = batchOptions();
  const snapshot = { ...options, puzzles: [], skipped: 0, inputKey: batchInputKey(code, count, options) };
  void runBatch(snapshot, { code, count, nextSeed: code.seed > codeLimit(code) ? 1 : code.seed });
}

async function runBatch(snapshot: BatchSnapshot, progress: BatchProgress): Promise<void> {
  if (!batchMatchesSettings(snapshot)) {
    setBatchStale();
    return;
  }
  const start = $<HTMLButtonElement>('batchPreviewButton');
  const cancel = $<HTMLButtonElement>('batchCancel');
  const statusId = 'batchMsg';
  const controller = new AbortController();
  batchState = { kind: 'generating', controller, snapshot, progress };
  $(statusId).hidden = false;
  start.disabled = true;
  $('batchAnswers').onclick = null;
  $('batchPdf').onclick = null;
  clearBatchPreview();
  cancel.hidden = false;
  try {
    await generateBatch(snapshot, progress, statusId, controller.signal);
    cancel.hidden = true;
    await showBatch(snapshot);
  } catch (e) {
    // A settings change has already transitioned to stale. Only the active
    // request can report a cancellation or a generation error.
    if (batchState.kind === 'generating' && batchState.controller === controller) {
      batchState = { kind: 'empty' };
      setStatus(statusId, () => pdfError(e, messages[language].makePreview));
    }
  } finally {
    cancel.hidden = true;
    start.disabled = false;
  }
}

async function showBatch(snapshot: BatchSnapshot): Promise<void> {
  if (!batchMatchesSettings(snapshot)) {
    setBatchStale();
    return;
  }
  const { puzzles, skipped, paper, cell, color, ink } = snapshot;
  const appearanceFor = (p: Puzzle) => ({ ...ink, sheet: sheetColor(p, color) });
  const span = (a: Puzzle, b: Puzzle) => a === b ? puzzleCode(a) : `${puzzleCode(a)}–${puzzleCode(b)}`;
  const wrap = puzzles.findIndex((p, i) => i > 0 && p.seed < puzzles[i - 1]!.seed);
  const range = wrap < 0 ? span(puzzles[0]!, puzzles.at(-1)!)
    : `${span(puzzles[0]!, puzzles[wrap - 1]!)}, ${span(puzzles[wrap]!, puzzles.at(-1)!)}`;
  const start = $<HTMLButtonElement>('batchPreviewButton');
  const answers = $<HTMLButtonElement>('batchAnswers');
  const puzzlesPdf = $<HTMLButtonElement>('batchPdf');
  const frame = $<HTMLIFrameElement>('batchFrame');
  const open = $<HTMLAnchorElement>('batchOpen');
  const statusId = 'batchMsg';
  const ready = () => messages[language].batchReady(puzzles.length, range, skipped);
  const batchBlobs = new Map<Language, Promise<Blob>>();
  const getBatchBlob = (locale: Language) => {
    const cached = batchBlobs.get(locale);
    if (cached) return cached;
    const blob = document.fonts.ready.then(() =>
      pdfBlob(batchPdf(puzzles, appearanceFor, { paper, cell }, canvasLabeler, locale)));
    batchBlobs.set(locale, blob);
    return blob;
  };
  let previewRevision = 0;
  const isCurrentBatch = () => batchState.kind === 'ready' && batchState.refresh === updatePreview;
  const updatePreview = async () => {
    const locale = language;
    const revision = ++previewRevision;
    const isCurrent = () => isCurrentBatch() && revision === previewRevision;
    setStatus(statusId, () => messages[language].makingPreview);
    clearBatchPreview();
    try {
      const blob = await getBatchBlob(locale);
      if (!isCurrent()) return;
      batchUrl = URL.createObjectURL(blob);
      const details = $('batchDetails');
      details.hidden = navigator.pdfViewerEnabled === false;
      if (!details.hidden) frame.src = batchUrl;
      open.href = batchUrl;
      open.hidden = false;
      const moveFocus = document.activeElement === start;
      $('batchPreview').hidden = false;
      start.hidden = true;
      if (moveFocus) puzzlesPdf.focus({ preventScroll: true });
      setStatus(statusId, ready);
    } catch (e) {
      batchBlobs.delete(locale);
      if (isCurrent()) setStatus(statusId, () => pdfError(e, messages[language].makePreview));
    }
  };
  const handlePdf = async (action: 'savePdf' | 'openAnswers', run: () => Promise<void>) => {
    markBatchStale();
    if (!isCurrentBatch()) return;
    start.disabled = puzzlesPdf.disabled = answers.disabled = true;
    setStatus(statusId, () => messages[language].makingPdf);
    try {
      await run();
    } catch (e) {
      if (isCurrentBatch()) setStatus(statusId, () => pdfError(e, messages[language][action]));
    } finally {
      start.disabled = puzzlesPdf.disabled = answers.disabled = false;
    }
  };
  batchState = { kind: 'ready', snapshot, refresh: updatePreview };
  start.disabled = true;
  $(statusId).hidden = false;
  puzzlesPdf.onclick = () => handlePdf('savePdf', async () => {
    const name = `foldopia-worksheet-${range}.pdf`;
    const blob = await getBatchBlob(language);
    if (!isCurrentBatch()) return;
    await save(name, blob);
    if (isCurrentBatch()) setStatus(statusId, () => messages[language].pdfReady(name, true));
  });
  answers.onclick = () => handlePdf('openAnswers', async () => {
    const locale = language;
    await openAnswersTab(`foldopia-solutions-${range}.pdf`, locale, async () => {
      await document.fonts.ready;
      return pdfBlob(batchAnswersPdf(puzzles, appearanceFor, paper, canvasLabeler, locale));
    });
    if (isCurrentBatch()) setStatus(statusId, ready);
  });
  await updatePreview();
  start.disabled = false;
}

function initPrint(): void {
  try {
    const saved = JSON.parse(load(PRINT_KEY) ?? 'null') as Partial<PrintOptions> | null;
    if (saved) {
      select('paper').value = saved.paper ?? 'a4';
      select('flip').value = saved.flip ?? 'long';
      input('dx').value = String(saved.dx ?? 0);
      input('dy').value = String(saved.dy ?? 0);
      input('withSol').checked = saved.solution ?? true;
      select('cell').value = String(saved.cell ?? DEFAULT_CELL);
    }
  } catch { /* ignore a broken saved state */ }
  for (const id of ['paper', 'cell', 'flip', 'dx', 'dy', 'withSol']) $(id).addEventListener('change', () => store(PRINT_KEY, JSON.stringify(printOptions())));
  $('pdf').onclick = () => {
    if (gen.state.kind !== 'ready') return;
    const { puzzle: p } = gen.state;
    const appearance = { ...inkSettings(), sheet: sheetColor(p) };
    void download(`foldopia-${puzzleCode(p)}.pdf`, o => puzzlePdf(p, appearance, o, canvasLabeler, language), p.singleSided);
  };
  $('calib').onclick = () => void download('foldopia-calibration.pdf', o => calibrationPdf(o, canvasLabeler, language));
  $('batchPreviewButton').onclick = previewBatch;
  $('addDecoys').onclick = () => {
    setCode({ ...settings(), decoyPercent: 5 });
    request();
    input('batchCount').focus();
  };
  $('batchCancel').onclick = () => {
    if (batchState.kind === 'generating') batchState.controller.abort();
  };
}

function init(): void {
  for (const [, c] of COLORS) {
    const b = document.createElement('button');
    b.className = 'sw'; b.type = 'button'; b.dataset['c'] = c; b.style.background = c;
    b.onclick = () => { ui.color = c; markBatchStale(); show(); };
    $('swatches').appendChild(b);
  }
  for (const profile of profileIds) select('profile').add(new Option(profileLabel(profile, language), profile));
  let savedCode: PuzzleCode | null = null;
  try {
    const saved = JSON.parse(load(STORAGE_KEY) ?? 'null') as { code?: string; seed?: number; decoy?: string; color?: string } | null;
    if (saved) {
      savedCode = parseCode(saved.code ?? '') ?? parseCode(`${legacyDefaultProfile}-${saved.seed}-${saved.decoy ?? 0}`);
      ui.color = saved.color ?? null;
    }
  } catch { /* ignore a broken saved state */ }
  const restoredBatch = languageLink ? restoreLanguageTransition() : undefined;
  const hash = location.hash.slice(1).replace(/^%25/i, '%');
  const linkedCode = parseCode(hash) ?? parseCode(hash.replace(/^n/, `${savedCode?.profile ?? legacyDefaultProfile}-`));
  setCode(linkedCode ?? savedCode ?? defaultCode, true);
  if (!linkedCode && looksLikeCode(hash)) input('seed').value = hash;

  const applyCode = () => {
    const code = validatedCode();
    if (!code) return;
    setCode(code);
    request();
  };
  input('seed').addEventListener('input', () => clearSelection('editing'));
  input('seed').addEventListener('blur', () => {
    if (gen.state.kind === 'editing') applyCode();
  });
  input('seed').addEventListener('change', applyCode);
  input('seed').addEventListener('keydown', event => {
    if (event.key === 'Enter') input('seed').blur();
  });
  select('profile').addEventListener('change', () => {
    setCode({ ...settings(), profile: select('profile').value as Profile });
    request();
  });
  input('doubleSided').addEventListener('change', () => {
    setCode({ ...settings(), doubleSided: input('doubleSided').checked });
    request();
  });
  window.addEventListener('hashchange', () => {
    const value = location.hash.slice(1).replace(/^%25/i, '%');
    const code = parseCode(value);
    if (code) setCode(code, true);
    else if (looksLikeCode(value)) input('seed').value = value;
    else return;
    request();
  });
  input('decoy').addEventListener('input', () => {
    setCode({ ...settings(), decoyPercent: input('decoy').valueAsNumber });
    request();
  });
  const step = (delta: number) => {
    const current = settings();
    setCode({ ...current, seed: Math.max(1, Math.min(codeLimit(current), current.seed + delta)) });
    request();
  };
  $('next').onclick = () => step(1);
  $('prev').onclick = () => step(-1);
  $('toggleSol').onclick = () => {
    ui.showSol = !ui.showSol;
    renderSolutionToggle();
    show();
  };
  $('copy').onclick = () => {
    if (gen.state.kind !== 'ready') return;
    navigator.clipboard.writeText(exportJson(gen.state.puzzle))
      .then(() => { setStatus('toast', () => messages[language].copied); })
      .catch(() => { setStatus('toast', () => messages[language].clipboardError); });
  };
  applyLanguage();
  languageSelect?.addEventListener('change', () => {
    language = preferredLanguage(languageSelect.value, []);
    store(LANGUAGE_KEY, language);
    applyLanguage();
    if (batchState.kind === 'ready') void batchState.refresh();
  });
  languageLink?.addEventListener('click', saveLanguageTransition);
  initInk();
  initPrint();
  for (const id of ['seed', 'batchCount', 'batchCell', 'paper', 'darkInk', 'lightInk', 'texture']) {
    $(id).addEventListener('input', markBatchStale);
    $(id).addEventListener('change', markBatchStale);
  }
  request();
  if (gen.state.kind === 'invalid') return;
  if (restoredBatch?.progress) void runBatch(restoredBatch.snapshot, restoredBatch.progress);
  else if (restoredBatch) void showBatch(restoredBatch.snapshot);
  else if (!linkedCode && !savedCode) previewBatch();
}

init();
