// Builds the page into self-contained HTML files, with styles and scripts inlined:
//   dist/index.html     full document: open locally, print, or host anywhere
//   dist/artifact.html  page fragment for Claude Artifacts, which supply the document skeleton
// With SITE_DOMAIN, also emits localized pages and discovery files for GitHub Pages.
// Usage: node scripts/build.mjs [--watch] [--serve=PORT]

import { build, context } from 'esbuild';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildGeneratorWasm, generatorSource } from './build-wasm.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'src', 'web');
const dist = join(root, 'dist');
const pageFiles = ['head.html', 'body.html', 'styles.css', 'foldopia-mark.svg'].map(file => join(src, file));
const manifest = join(root, 'package.json');
const watch = process.argv.includes('--watch');
const serve = process.argv.find(arg => arg.startsWith('--serve='));
// Set on hosted builds to emit the public language routes and use the custom domain.
const siteDomain = process.env.SITE_DOMAIN ?? '';
const feedbackFormId = process.env.FEEDBACK_FORM_ID ?? '';
if (feedbackFormId && !/^[a-z0-9]+$/.test(feedbackFormId)) {
  throw new Error('Expected a Formspree form ID in FEEDBACK_FORM_ID');
}
const verificationFiles = ['google664f839197427069.html', 'yandex_3ea135f53793673b.html', 'BingSiteAuth.xml'];
const publishVerificationFiles = siteDomain === 'foldopia.projlet.com';
if (siteDomain && !/^(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z\d](?:[a-z\d-]*[a-z\d])?$/i.test(siteDomain)) {
  throw new Error('Expected a hostname in SITE_DOMAIN');
}

const locales = {
  en: {
    name: 'English', locale: 'en_US', imageAlt: 'Foldopia paper-folding puzzle',
    generator: {
      path: '/',
      title: 'Foldopia — Paper Puzzle Level Generator for Manifold Fans',
      description: 'An independent puzzle level generator for Manifold fans. Create paper-folding puzzles, download printable PDF worksheets and explore step-by-step solutions.',
    },
    rules: {
      path: '/rules/',
      title: 'How to Solve Foldopia Paper Puzzles — Rules and Example',
      description: 'Learn valley and mountain folds with a step-by-step example. Fold an 8×8 sheet into a 4×4 square and check both sides.',
    },
  },
  ru: {
    name: 'Русский', locale: 'ru_RU', imageAlt: 'Бумажная головоломка Foldopia',
    generator: {
      path: '/ru/',
      title: 'Foldopia — генератор уровней для любителей «Квадригами»',
      description: 'Независимый генератор уровней для любителей «Квадригами» (Manifold). Создавайте задания разной сложности, скачивайте PDF для печати и смотрите пошаговые решения.',
    },
    rules: {
      path: '/ru/rules/',
      title: 'Как складывать бумажные головоломки Foldopia — правила и пример',
      description: 'Научитесь складывать лист 8×8 в квадрат 4×4. Разберите сгибы «гора» и «долина» на примере задания с пошаговыми схемами.',
    },
  },
};
const languages = Object.keys(locales);
const pages = ['generator', 'rules'].flatMap(page => languages.map(language => ({
  page, language, file: join(dist, locales[language][page].path, 'index.html'),
})));
const publicUrl = (language, page) => 'https://' + siteDomain + locales[language][page].path;
const oldEnglishPage = join(dist, 'en', 'index.html');

const common = { bundle: true, format: 'iife', target: 'es2022', charset: 'utf8', minify: !watch, logLevel: 'warning' };

// `import workerSource from 'virtual:worker-source'` gives the app the bundled worker as a string,
// which it starts from a Blob URL: one HTML file, no separate worker file to serve.
let tutorialModule;
const workerSource = {
  name: 'worker-source',
  setup(b) {
    b.onResolve({ filter: /^virtual:worker-source$/ }, () => ({ path: 'worker-source', namespace: 'virtual' }));
    b.onLoad({ filter: /.*/, namespace: 'virtual' }, async () => {
      const wasm = buildGeneratorWasm();
      if (siteDomain) tutorialModule = new WebAssembly.Module(wasm);
      const out = await build({
        ...common, entryPoints: [join(src, 'worker.ts')], write: false, metafile: true,
        define: { FOLDOPIA_WASM_BASE64: JSON.stringify(wasm.toString('base64')) },
      });
      return {
        contents: `export default ${JSON.stringify(out.outputFiles[0].text)};`,
        loader: 'js',
        watchFiles: [
          manifest, generatorSource, join(root, 'src/core/wasm/catalogue.h'), join(root, 'src/core/wasm/shortcut.h'), ...pageFiles,
          ...(siteDomain ? [join(src, 'guide.ts'), join(src, 'share.png')] : []),
          ...(publishVerificationFiles ? verificationFiles.map(file => join(src, file)) : []),
          ...Object.keys(out.metafile.inputs).map(f => resolve(root, f)),
        ],
      };
    });
  },
};

// Inline scripts must not contain a closing script tag.
const safeScript = js => js.replace(/<\/script/gi, '<\\/script');
const escapeHtml = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');

async function loadPageTools() {
  // Bundle dependencies together so editing an imported dictionary changes the module URL.
  const { outputFiles: [bundle] } = await build({
    ...common, entryPoints: [join(src, 'guide.ts')], format: 'esm', platform: 'node', write: false,
  });
  return import('data:text/javascript;base64,' + Buffer.from(bundle.contents).toString('base64'));
}

function languageLink(language, page) {
  const alternate = languages.find(candidate => candidate !== language);
  return '<a id="language" href="' + locales[alternate][page].path + '" hreflang="' + alternate
    + '" lang="' + alternate + '">' + locales[alternate].name + '</a>';
}

function localizeBody(body, language, { messages, pageTranslations }) {
  const link = languageLink(language, 'generator');
  const localized = body.replace(/<!-- FOLDOPIA_LANGUAGE_START -->[\s\S]*?<!-- FOLDOPIA_LANGUAGE_END -->/, link);
  const dictionary = pageTranslations[language];
  if (!dictionary) return localized;

  // The translation markers in body.html label plain leaf text or a single attribute.
  const translate = key => escapeHtml(dictionary[key]);
  return localized
    .replace(/(data-i18n="([^"]+)"[^>]*>)[^<]*/g, (_, tag, key) => tag + translate(key))
    .replace(/(data-i18n-(aria-label|title)="([^"]+)"[^>]*?\s\2=")[^"]*/g, (_, tag, attr, key) => tag + translate(key))
    .replace(/(<option value="(\d+)"[^>]* data-cell-label="(single|batch)">)[^<]*/g,
      (_, tag, cell, type) => tag + escapeHtml(messages[language].cellSize(Number(cell), type === 'batch')));
}

function pageMetadata(language, page) {
  const { title, description } = locales[language][page];
  const og = {
    type: 'website', site_name: 'Foldopia', locale: locales[language].locale,
    title, description, url: publicUrl(language, page),
    image: 'https://' + siteDomain + '/share.png', 'image:alt': locales[language].imageAlt,
    'image:width': '1200', 'image:height': '630',
  };
  return [
    '<title>' + escapeHtml(title) + '</title>',
    '<meta name="description" content="' + escapeHtml(description) + '">',
    ...Object.entries(og).map(([key, value]) => `<meta property="og:${key}" content="${escapeHtml(value)}">`),
    '<link rel="canonical" href="' + publicUrl(language, page) + '">',
    ...languages.map(alternate => '<link rel="alternate" hreflang="' + alternate
      + '" href="' + publicUrl(alternate, page) + '">'),
    '<link rel="alternate" hreflang="x-default" href="' + publicUrl('en', page) + '">',
  ].join('\n');
}

function englishRedirect() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Foldopia</title>
<link rel="canonical" href="${publicUrl('en', 'generator')}">
<script>location.replace('/' + location.search + location.hash)</script>
<noscript><meta http-equiv="refresh" content="0; url=/"></noscript>
</head>
<body><a href="/">Continue to Foldopia</a></body>
</html>
`;
}

async function writePages(appJs) {
  const [headTemplate, template, css, mark, packageJson, pageTools] = await Promise.all([
    ...pageFiles.map(file => readFile(file, 'utf8')),
    readFile(manifest, 'utf8'),
    siteDomain ? loadPageTools() : undefined,
  ]);
  const { version } = JSON.parse(packageJson);
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/.test(version)) {
    throw new Error('Expected a release version in package.json');
  }
  const revision = process.env.GITHUB_SHA ?? '';
  const buildVersion = /^[a-f0-9]{40}$/i.test(revision) ? `${version} · ${revision.slice(0, 7)}` : version;
  const icon = 'data:image/svg+xml,' + encodeURIComponent(mark.trim());
  const head = metadata => headTemplate.replace('<!-- FOLDOPIA_METADATA -->', () => metadata)
    .replace('<!-- FOLDOPIA_FAVICON -->', icon);
  const body = template.replace('<!-- FOLDOPIA_VERSION -->', buildVersion);
  const feedbackMarkup = /<!-- FOLDOPIA_FEEDBACK_START -->([\s\S]*?)<!-- FOLDOPIA_FEEDBACK_END -->/;
  const withoutFeedback = body.replace(feedbackMarkup, '');
  const analytics = process.env.ANALYTICS_HTML || '';
  const style = `<style>\n${css}</style>`;
  const script = `<script>${safeScript(appJs)}</script>`;
  const example = pageTools?.buildExample(tutorialModule);
  const tutorials = example && Object.fromEntries(languages.map(language => {
    const { generator, rules } = locales[language];
    return [language, example.localized(language, generator.path, rules.path)];
  }));
  const render = (language, page) => {
    const hosted = Boolean(page);
    const tutorial = tutorials?.[language];
    const lang = hosted ? 'lang="' + language + '" data-page-language="' + language + '"' : 'lang="' + language + '"';
    const metadata = hosted ? pageMetadata(language, page) : '<title>Foldopia</title>';
    const pageBody = hosted && feedbackFormId
      ? body.replace(feedbackMarkup, (_, form) => form.replace('FOLDOPIA_FORM_ID', feedbackFormId))
      : withoutFeedback;
    let markup = hosted ? localizeBody(pageBody, language, pageTools) : pageBody;
    if (page === 'rules') {
      const [, footer] = markup.split('<!-- FOLDOPIA_FOOTER -->');
      if (!footer) throw new Error('Missing footer in body.html');
      markup = `<div class="wrap">
        <header><a class="brand" href="${locales[language].generator.path}">Fold<span>opia</span></a>
        ${languageLink(language, page)}</header>
        ${tutorial.guide}
        ${footer}`;
    } else {
      markup = markup.replace('<!-- FOLDOPIA_GUIDE -->', tutorial?.preview ?? '') + script;
    }
    return `<!doctype html>
<html ${lang}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
${head(metadata)}${style}
${analytics}
</head>
<body>
${markup}
</body>
</html>
`;
  };
  // The artifact host wraps the page itself; the extra meta promises that the side gutter clears system bars.
  const artifactMetadata = siteDomain ? '<title>Foldopia</title>\n<meta name="robots" content="noindex">' : '<title>Foldopia</title>';
  const fragment = `${head(artifactMetadata)}<meta name="claude:viewport-fit-sides" content="cover">\n${style}\n\n${withoutFeedback}${script}\n`;
  await mkdir(dist, { recursive: true });
  const outputs = [writeFile(join(dist, 'artifact.html'), fragment)];
  for (const file of verificationFiles) {
    const output = join(dist, file);
    outputs.push(publishVerificationFiles ? copyFile(join(src, file), output) : rm(output, { force: true }));
  }
  if (siteDomain) {
    await Promise.all([...pages.map(route => route.file), oldEnglishPage].map(file => mkdir(dirname(file), { recursive: true })));
    for (const { page, language, file } of pages) outputs.push(writeFile(file, render(language, page)));
    const sitemap = '<?xml version="1.0" encoding="UTF-8"?>\n'
      + '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
      + pages.map(({ language, page }) => '  <url><loc>' + publicUrl(language, page) + '</loc></url>\n').join('')
      + '</urlset>\n';
    outputs.push(
      copyFile(join(src, 'share.png'), join(dist, 'share.png')),
      writeFile(join(dist, 'example.svg'), example.sheet),
      writeFile(oldEnglishPage, englishRedirect()),
      writeFile(join(dist, 'CNAME'), siteDomain + '\n'),
      writeFile(join(dist, 'sitemap.xml'), sitemap),
      writeFile(join(dist, 'robots.txt'), 'User-agent: *\nAllow: /\n\nSitemap: https://' + siteDomain + '/sitemap.xml\n'),
    );
  } else {
    const index = join(dist, 'index.html');
    outputs.push(writeFile(index, render('ru')));
    const hostedFiles = ['CNAME', 'sitemap.xml', 'robots.txt', 'example.svg', 'share.png'];
    const localizedFiles = pages.map(route => route.file).filter(file => file !== index);
    for (const file of [...localizedFiles, oldEnglishPage, ...hostedFiles.map(name => join(dist, name))]) {
      outputs.push(rm(file, { force: true }));
    }
  }
  await Promise.all(outputs);
  const target = siteDomain ? ` for ${siteDomain}` : '';
  console.log(`built Foldopia in dist/${target}`);
}

const pageWriter = {
  name: 'pages',
  setup(b) {
    b.onEnd(async r => { if (!r.errors.length) await writePages(r.outputFiles[0].text); });
  },
};

const options = { ...common, entryPoints: [join(src, 'app.ts')], write: false, plugins: [workerSource, pageWriter] };

if (watch) {
  const ctx = await context(serve ? { ...options, outfile: join(dist, 'app.js') } : options);
  try {
    if (serve) {
      const port = Number(serve.slice('--serve='.length));
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error('Expected a port from 1 to 65535');
      }
      await ctx.rebuild();
      await ctx.serve({ host: '127.0.0.1', port, servedir: dist });
      console.log(`Serving dist/ at http://127.0.0.1:${port}/`);
    }
    await ctx.watch();
    console.log('watching src/ …');
  } catch (error) {
    await ctx.dispose();
    throw error;
  }
} else {
  await build(options);
}
