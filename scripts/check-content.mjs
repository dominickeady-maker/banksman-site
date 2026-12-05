// Source checks for blog posts and the repo. Runs before the build: `npm run check:content`.
import { readFileSync, existsSync } from 'node:fs';
import { join, basename, relative } from 'node:path';
import { BANNED, walk, report, isText } from './lib.mjs';

const root = process.cwd();
const blogDir = join(root, 'src/content/blog');
const errors = [];
const warnings = [];

// Slugs used by other routes under /og/ (site pages, tools, compare, and the for-<trade> landing pages).
const RESERVED = new Set(['default', 'blog', 'tools', 'tools-cis-calculator', 'tools-day-rate-calculator', 'compare', 'meet-the-team', 'whats-new']);
const isReserved = (slug) => RESERVED.has(slug) || slug.startsWith('for-');

// Banksman labels drawings by version; it has no revision history or superseding, so pages
// and posts must not claim it does. The keyword field may still target the search phrase.
const DRAWING_CLAIM = /revision control|version control|(?:latest|current) (?:drawing )?revision (?:is )?on every phone|(?:latest|current) drawing on every phone|latest revision on every phone|because there is only one|only one anyone can find/i;

// A price is £ + digits, optionally a range and a unit. Banksman isn't VAT registered, so no price on the site carries VAT
// wording ("inc. VAT", "+ VAT", "ex VAT"): just the price. The only VAT line is "No VAT is charged" on the pricing section.
// Pages that explain VAT for builders' own jobs (pricing a job, the CIS calculator) are allowed to talk about it.
const VAT_AFTER_PRICE = /^\s?(?:inc\.?|incl\.?|including|\+|plus|ex\.?|excl\.?|excluding)\s?VAT\b/i;
const VAT_ADVICE = new Set(['how-to-price-a-building-job']);
const PRICE = /£\d[\d,.]*k?(?:(?:\s?[–-]\s?| to )£\d[\d,.]*k?)?(?:\/\w+|\s(?:a|per)\s(?:month|year|user|seat|week|day))?/g;

const posts = walk(blogDir).filter((p) => p.endsWith('.md'));
const slugs = new Set(posts.map((p) => basename(p, '.md')));

for (const file of posts) {
  const rel = relative(root, file);
  const slug = basename(file, '.md');
  const text = readFileSync(file, 'utf8');
  const m = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!m) { errors.push(`${rel}: missing front matter`); continue; }
  const [, fm, body] = m;
  const field = (name) => fm.match(new RegExp(`^${name}:\\s*(.*)$`, 'm'))?.[1]?.replace(/^"(.*)"$/, '$1').trim();

  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) errors.push(`${rel}: file name must be a lowercase-hyphen slug`);
  if (isReserved(slug)) errors.push(`${rel}: "${slug}" is reserved`);
  for (const name of ['title', 'description', 'keyword', 'author', 'pubDate']) {
    if (!field(name)) errors.push(`${rel}: front matter "${name}" is missing`);
  }
  if (!/^draft:\s*(true|false)\s*$/m.test(fm)) errors.push(`${rel}: front matter "draft" must be true or false`);

  const desc = field('description') ?? '';
  if (desc.length > 160) warnings.push(`${rel}: description is ${desc.length} characters; Google shows about 155`);

  const keyword = (field('keyword') ?? '').toLowerCase();
  const firstPara = body.trim().split(/\n\s*\n/)[0].toLowerCase();
  const title = (field('title') ?? '').toLowerCase();
  const words = keyword.split(/\s+/).filter((w) => w.length > 3);
  const covered = words.filter((w) => title.includes(w) || firstPara.includes(w)).length;
  if (words.length && covered / words.length < 0.5) warnings.push(`${rel}: keyword "${keyword}" barely appears in the title or first paragraph`);

  // Body rules.
  const prose = body.replace(/```[\s\S]*?```/g, '');
  if (/^#\s/m.test(prose)) errors.push(`${rel}: body has a "# " heading; the title is already the page H1`);
  if (/^##\s+FAQ\s*$/im.test(prose)) errors.push(`${rel}: FAQ belongs in the "faq" front matter, not the body`);
  // A bare #demo only works on the home page; posts must link /#demo (the demo form).
  if (/\]\(#demo\)|href="#demo"/.test(prose) || text.includes('DEMO_URL_PENDING')) errors.push(`${rel}: demo link must be /#demo, not #demo or a placeholder`);
  if (/\(fictional\)/i.test(text)) errors.push(`${rel}: say "realistic sample data", not "(fictional)"`);
  const claim = prose.match(DRAWING_CLAIM) ?? fm.match(/^(?:title|description):.*?(revision control|version control)/im);
  if (claim) errors.push(`${rel}: "${claim[0].trim()}" claims revision control; say "drawings on every phone, labelled by version"`);

  // House style: no em or en dashes. Use a comma, full stop or colon (the build also tidies post bodies).
  if (/[\u2013\u2014]/.test(text)) errors.push(`${rel}: contains a dash (— or –); use a comma, full stop or colon instead`);

  if (!VAT_ADVICE.has(slug)) {
    for (const line of text.split('\n')) {
      for (const match of line.matchAll(PRICE)) {
        if (VAT_AFTER_PRICE.test(line.slice(match.index + match[0].length))) errors.push(`${rel}: "${match[0]}" is followed by VAT wording; Banksman isn't VAT registered, so just give the price`);
      }
    }
  }

  // Internal blog links must point at a post that exists.
  for (const [, target] of text.matchAll(/\]\((\/blog\/[^)#\s]*)\)/g)) {
    const linked = target.replace(/^\/blog\/|\/$/g, '');
    if (linked && !slugs.has(linked)) errors.push(`${rel}: links to ${target}, which is not a post`);
    if (!target.endsWith('/')) errors.push(`${rel}: internal link ${target} needs a trailing slash`);
  }
}

// Repo-wide: banned names must not appear in any tracked source.
const skip = new Set(['node_modules', '.git', 'dist', '.astro', 'package-lock.json']);
for (const file of walk(root, skip).filter(isText)) {
  const text = readFileSync(file, 'utf8');
  for (const word of BANNED) {
    if (text.toLowerCase().includes(word.toLowerCase())) errors.push(`${relative(root, file)}: contains "${word}"`);
  }
}

// No VAT wording after a price anywhere in the site's pages, data or llms.txt (the CIS calculator explains VAT rules, not prices).
for (const file of [...walk(join(root, 'src/pages')), ...walk(join(root, 'src/data')), ...walk(join(root, 'src/components')), join(root, 'public/llms.txt')].filter(isText)) {
  if (/cis-calculator|tools[\\/]index/.test(file)) continue;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    for (const match of line.matchAll(PRICE)) {
      if (VAT_AFTER_PRICE.test(line.slice(match.index + match[0].length))) errors.push(`${relative(root, file)}: "${match[0]}" is followed by VAT wording; Banksman isn't VAT registered, so just give the price`);
    }
    if (/(?:all )?prices (?:include|exclude) VAT|VAT included|includes VAT/i.test(line)) errors.push(`${relative(root, file)}: says prices include or exclude VAT; Banksman isn't VAT registered ("No VAT is charged" on the pricing section is the only VAT line)`);
  }
}

// No eyebrow labels: the small capitals, letter spaced line above a heading reads as AI made. Use the heading on its own.
for (const file of [...walk(join(root, 'src/pages')), ...walk(join(root, 'src/components')), ...walk(join(root, 'src/layouts'))].filter((p) => p.endsWith('.astro'))) {
  if (/class="[^"]*\beyebrow\b/.test(readFileSync(file, 'utf8'))) errors.push(`${relative(root, file)}: has an "eyebrow" label above a heading; remove it, it reads as AI made`);
}

// The same drawing rule for site pages.
for (const file of walk(join(root, 'src/pages')).filter((p) => p.endsWith('.astro'))) {
  const claim = readFileSync(file, 'utf8').match(DRAWING_CLAIM);
  if (claim) errors.push(`${relative(root, file)}: "${claim[0]}" claims revision control; say "drawings on every phone, labelled by version"`);
}

// The sales chat's plans (src/data/plans.ts) must match the home page pricing: same prices and checkout links.
{
  const plans = readFileSync(join(root, 'src/data/plans.ts'), 'utf8');
  // Plans live on the home page; the £999 white label add-on has its own page (/white-label/).
  const home = readFileSync(join(root, 'src/pages/index.astro'), 'utf8') + readFileSync(join(root, 'src/pages/white-label.astro'), 'utf8');
  for (const [, name, price, link] of plans.matchAll(/name: '([^']+)', price: (\d+),[^]*?checkout: '([^']+)'/g)) {
    if (!home.includes(`£${price}`)) errors.push(`src/data/plans.ts: ${name} is £${price}, but the home page doesn't show that price`);
    if (!home.includes(link)) errors.push(`src/data/plans.ts: ${name}'s checkout link isn't on the home page`);
  }
}

if (!existsSync(join(root, 'public/admin/config.yml'))) errors.push('public/admin/config.yml is missing');

report(`Content (${posts.length} posts)`, errors, warnings);
