// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

// Last-modified dates for blog posts (updatedDate, or pubDate), so search engines know what's fresh.
const postDates = Object.fromEntries(
  readdirSync('./src/content/blog')
    .filter((f) => f.endsWith('.md'))
    .map((f) => {
      const fm = readFileSync(`./src/content/blog/${f}`, 'utf8').split('---')[1] ?? '';
      const date = fm.match(/^updatedDate:\s*['"]?([\d-]+)/m)?.[1] ?? fm.match(/^pubDate:\s*['"]?([\d-]+)/m)?.[1];
      return [`/blog/${f.replace(/\.md$/, '')}/`, date];
    })
    .filter(([, d]) => d),
);

// House style: no dashes in blog copy. Posts written in the CMS are tidied after the build,
// so an em or en dash becomes a comma (or "to" between numbers) without anyone having to remember.
/** @param {string} t */
const tidyDashes = (t) =>
  t
    .replace(/(\d)\s?[\u2013\u2014]\s?(£?\d)/g, '$1 to $2')
    .replace(/\s[\u2013\u2014]\s([^\u2013\u2014.!?<>]{1,70}?)\s[\u2013\u2014]\s/g, ', $1, ')
    .replace(/\s?[\u2013\u2014]\s?/g, ', ');
/** @type {import('astro').AstroIntegration} */
const noDashesInPosts = {
  name: 'no-dashes-in-posts',
  hooks: {
    'astro:build:done': ({ dir }) => {
      const blog = new URL('blog/', dir);
      for (const slug of readdirSync(blog, { withFileTypes: true })) {
        if (!slug.isDirectory()) continue;
        const file = new URL(`${slug.name}/index.html`, blog);
        try {
          const html = readFileSync(file, 'utf8');
          const out = tidyDashes(html);
          if (out !== html) writeFileSync(file, out);
        } catch {}
      }
    },
  },
};

// Speed: the shared stylesheet in public/assets is copied as written, so shrink it after the build.
// lightningcss already ships with Astro; if it's ever missing the file is simply left as it is.
/** @type {import('astro').AstroIntegration} */
const minifySiteCss = {
  name: 'minify-site-css',
  hooks: {
    'astro:build:done': async ({ dir }) => {
      const url = new URL('assets/site.css', dir);
      try {
        const { transform } = await import('lightningcss');
        const { code } = transform({ filename: 'site.css', code: readFileSync(url), minify: true });
        writeFileSync(url, code);
      } catch (e) {
        console.warn('minify-site-css: left site.css as it is', e);
      }
    },
  },
};


// Pictures dropped into posts (often through the CMS) get their width and height filled in from the file
// after the build, so the page doesn't jump as they load (a Core Web Vitals check). Sharp ships with Astro.
/** @type {import('astro').AstroIntegration} */
const sizePostImages = {
  name: 'size-post-images',
  hooks: {
    'astro:build:done': async ({ dir }) => {
      let sharp;
      try { sharp = (await import('sharp')).default; } catch { return; }
      const blog = new URL('blog/', dir);
      for (const slug of readdirSync(blog, { withFileTypes: true })) {
        if (!slug.isDirectory()) continue;
        const file = new URL(`${slug.name}/index.html`, blog);
        let html;
        try { html = readFileSync(file, 'utf8'); } catch { continue; }
        const tags = [...html.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]).filter((t) => !/\swidth=/.test(t) && /\ssrc="\//.test(t));
        let out = html;
        for (const tag of tags) {
          const src = (tag.match(/\ssrc="([^"]+)"/)?.[1] ?? "").split('?')[0];
          try {
            const { width, height } = await sharp(new URL(`.${decodeURI(src)}`, dir).pathname).metadata();
            const lazy = /\sloading=/.test(tag) ? '' : ' loading="lazy" decoding="async"';
            out = out.replace(tag, tag.replace(/^<img/, `<img width="${width}" height="${height}"${lazy}`));
          } catch {}
        }
        if (out !== html) writeFileSync(file, out);
      }
    },
  },
};


// Light mode blog images: every blog cover and picture in a post has a light version in a "light" folder
// next to it (public/assets/blog/light/, public/images/blog/light/). After the build, each one becomes a pair:
// the original (class "dk", shown in dark mode) and the light version (class "lt", shown in light mode).
// site.css hides whichever doesn't match the theme. Both are lazy, so the hidden one is never downloaded.
/** @type {import('astro').AstroIntegration} */
const themeImages = {
  name: 'theme-images',
  hooks: {
    'astro:build:done': ({ dir }) => {
      const root = new URL('.', dir).pathname;
      /** @param {string} d @returns {string[]} */
      const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : e.name.endsWith('.html') ? [`${d}/${e.name}`] : []));
      /** @param {string} src */
      const hasLight = (src) => { try { readFileSync(`${root}${src.replace(/\/([^/]+)$/, '/light/$1').slice(1)}`); return true; } catch { return false; } };
      for (const file of walk(root.replace(/\/$/, ''))) {
        const html = readFileSync(file, 'utf8');
        const out = html.replace(/<img\b[^>]*\ssrc="(\/(?:assets|images)\/blog\/[^"/]+\.(?:webp|svg|png|jpg))"[^>]*>/g, (tag, src) => {
          if (!hasLight(src) || /\sclass="[^"]*\b(?:lt|dk)\b/.test(tag)) return tag;
          /** @param {string} t */
          const lazy = (t) => t.replace(/\sloading="[^"]*"/, '').replace(/^<img/, '<img loading="lazy"');
          /** @param {string} t @param {string} c */
          const cls = (t, c) => (/\sclass="/.test(t) ? t.replace(/\sclass="/, ` class="${c} `) : t.replace(/^<img/, `<img class="${c}"`));
          const dark = cls(lazy(tag), 'dk');
          const light = cls(lazy(tag), 'lt').replace(`src="${src}"`, `src="${src.replace(/\/([^/]+)$/, '/light/$1')}"`);
          return dark + light;
        });
        if (out !== html) writeFileSync(file, out);
      }
    },
  },
};

export default defineConfig({
  site: 'https://banksman.app',
  trailingSlash: 'always',
  build: { format: 'directory' },
  integrations: [
    noDashesInPosts,
    sizePostImages,
    themeImages,
    minifySiteCss,
    sitemap({
      // The CMS and share images are not pages; the purchase page is noindex.
      filter: (page) => !page.includes('/admin/') && !page.includes('/og/') && !page.includes('/purchase-complete/') && !page.includes('/support/sent/') && !page.includes('/contact/sent/') && !page.includes('/getting-started/'),
      serialize(item) {
        const path = new URL(item.url).pathname;
        if (postDates[path]) item.lastmod = new Date(postDates[path]).toISOString();
        return item;
      },
    }),
  ],
});
