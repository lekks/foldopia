// Build-time entry for the hosted pages. The guide works without a worker or browser JavaScript.
import type { Language } from '../core/language.ts';
import { exampleSeed } from '../core/easy.ts';
import { createGenerator } from '../core/wasm.ts';
import { profiles, puzzleCode } from './profiles.ts';
import { DEFAULT_INK, sheetScene, solutionHtml, toSvg } from './render.ts';
export { messages, pageTranslations } from './i18n.ts';

const copy = {
  ru: {
    link: 'Правила и пример',
    alt: 'Лист головоломки 8×8',
    home: 'К генератору',
    title: 'Как складывать бумажные головоломки Foldopia',
    goal: 'Превратите лист 8×8 в квадрат 4×4. На одной стороне должны остаться только тёмные клетки, на другой — только светлые. Все цветные клетки спрячьте внутри.',
    prepare: 'Распечатайте задание на белой бумаге в масштабе 100 % и вырежьте квадрат по меткам. Положите его рисунком вверх, как на схеме. После этого бумагу можно только сгибать.',
    example: 'Пример решения',
    open: 'Открыть задание',
    read: 'Смотрите на лист сверху. Бледным показана часть, которую нужно переместить. По красной пунктирной линии перегните её поверх листа («долина»), по штрихпунктирной — под лист («гора»). Остальную часть придерживайте на месте.',
    check: 'Сверьте обе стороны квадрата со схемой. Если видна цветная клетка, разверните последний сгиб и проверьте его направление.',
    next: 'Что попробовать дальше',
    advanced: 'В примере все сгибы идут по линиям сетки. Начиная с уровня сложности C встречаются диагонали. В более сложных заданиях можно сгибать только часть слоёв или задвигать клапан между ними.',
  },
  en: {
    link: 'Rules and example',
    alt: '8×8 puzzle sheet',
    home: 'Back to generator',
    title: 'How to solve Foldopia paper puzzles',
    goal: 'Fold an 8×8 sheet into a 4×4 square. One side must be entirely dark and the other entirely light. Hide all the coloured cells inside.',
    prepare: 'Print the puzzle at 100% scale on white paper and cut out the square along the marks. Start with the printed side up, as shown. From here on, only fold the paper.',
    example: 'Worked example',
    open: 'Open puzzle',
    read: 'Each diagram shows the sheet from above. Move the faded part and hold the rest still. Fold over the sheet along a dashed red line (valley fold) or under it along a dash-dot line (mountain fold).',
    check: 'Check both sides against the diagrams. If a coloured cell is still visible, undo the last fold and check its direction.',
    next: 'What to try next',
    advanced: 'This example only uses grid lines. Try difficulty C for diagonal folds. Harder puzzles may ask you to move just a few layers or tuck a flap between them.',
  },
};

export function buildExample(module: WebAssembly.Module) {
  const { level, diag, tech } = profiles.A;
  const puzzle = createGenerator(module)(exampleSeed, level, 0, diag, tech, true);
  if (!puzzle) throw new Error('Cannot generate the tutorial puzzle');
  const code = puzzleCode(puzzle);
  const appearance = { ...DEFAULT_INK, sheet: '#d9d23a' };
  const sheet = toSvg(sheetScene(puzzle.faces, 0, appearance, 100, 8, 0));
  const localized = (language: Language, home: string, rules: string) => {
    const t = copy[language];
    return {
      preview: `<a class="example" href="${rules}"><img width="128" height="128" src="/example.svg" alt="${t.alt}"><span>${t.link} · ${code} →</span></a>`,
      guide: `<main class="guide">
        <h1>${t.title}</h1>
        <p>${t.goal}</p>
        <p>${t.prepare}</p>
        <div class="steps-head"><h2>${t.example} · ${code}</h2><a href="${home}#${code}">${t.open} ${code} →</a></div>
        <p>${t.read}</p>
        <ol class="steps">${solutionHtml(puzzle, appearance, language)}</ol>
        <p>${t.check}</p>
        <h2>${t.next}</h2>
        <p>${t.advanced}</p>
        <a href="${home}">← ${t.home}</a>
      </main>`,
    };
  };
  return { sheet, localized };
}
