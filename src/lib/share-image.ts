import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import satori from 'satori';
import { Resvg } from '@resvg/resvg-js';
import sharp from 'sharp';

// Share cards (the picture WhatsApp, Facebook, LinkedIn and X show when someone shares a link).
// Same look as the site: light canvas, honeycomb in the corner, Inter and Space Grotesk, and real
// screenshots from the live demo (a tilted desktop and phone), never a mock screen.

const require = createRequire(import.meta.url);
// satori reads woff/ttf, not woff2, so share images use the npm copies of the site fonts.
const font = (pkg: string, file: string) => readFile(require.resolve(`@fontsource/${pkg}/files/${file}`));
// satori can't read webp, so the screenshots are turned into PNG data URIs once per build.
const png = async (path: string, width: number) => `data:image/png;base64,${(await sharp(path).resize({ width }).png().toBuffer()).toString('base64')}`;

type Font = { name: string; data: Buffer; weight: 400 | 500 | 600 | 700; style: 'normal' };
let assets: Promise<{ fonts: Font[]; logo: string; desk: string; phone: string }> | undefined;
function loadAssets() {
  assets ??= (async () => ({
    fonts: [
      { name: 'Space Grotesk', data: await font('space-grotesk', 'space-grotesk-latin-700-normal.woff'), weight: 700, style: 'normal' },
      { name: 'Inter', data: await font('inter', 'inter-latin-400-normal.woff'), weight: 400, style: 'normal' },
      { name: 'Inter', data: await font('inter', 'inter-latin-600-normal.woff'), weight: 600, style: 'normal' },
    ],
    logo: `data:image/png;base64,${(await readFile('public/assets/banksman-logo-light.png')).toString('base64')}`,
    desk: await png('public/assets/app/demo-today-light.webp', 1120),
    phone: await png('public/assets/app/demo-m-today.webp', 360),
  }))();
  return assets;
}

const BRAND = { bg: '#EEF0F4', ink: '#121726', soft: '#3A4256', muted: '#5F6679', accent: '#FF7A2E', accentText: '#A8440A', line: '#DFE3EA' };
const HEX = `data:image/svg+xml;base64,${Buffer.from(
  // The honeycomb from the site: large outlined hexagons in brand orange, top right.
  `<svg xmlns="http://www.w3.org/2000/svg" width="760" height="630" viewBox="0 0 760 630"><defs><pattern id="h" width="120" height="208" patternUnits="userSpaceOnUse"><path d="M60 138L0 104L0 34L60 0L120 34L120 104L60 138L60 208" fill="none" stroke="rgba(255,122,46,0.30)" stroke-width="2"/></pattern></defs><rect width="760" height="630" fill="url(#h)"/></svg>`,
).toString('base64')}`;

type Node = { type: string; props: Record<string, unknown> };
const h = (type: string, props: Record<string, unknown>, children?: unknown): Node => ({ type, props: { ...props, children } });

/** Renders a 1200×630 PNG share card. `title` can mark one phrase in orange with *asterisks*. */
export async function renderShareImage({ title, eyebrow }: { title: string; eyebrow: string }): Promise<Uint8Array> {
  const { fonts, logo, desk, phone } = await loadAssets();
  const plain = title.replace(/\*/g, '');
  const size = plain.length > 70 ? 40 : plain.length > 48 ? 46 : plain.length > 30 ? 58 : 66;
  // Split "Lead *orange part*" into coloured runs.
  const runs = title.split(/(\*[^*]+\*)/).filter(Boolean).map((part) =>
    part.startsWith('*') ? h('span', { style: { color: BRAND.accentText } }, part.slice(1, -1)) : h('span', {}, part),
  );
  const tree = h(
    'div',
    {
      style: {
        width: '100%', height: '100%', display: 'flex', position: 'relative', overflow: 'hidden',
        backgroundColor: BRAND.bg, fontFamily: 'Inter', color: BRAND.ink,
        backgroundImage: 'radial-gradient(circle at 100% 0%, rgba(255,122,46,0.22), rgba(255,122,46,0) 45%)',
      },
    },
    [
      h('img', { src: HEX, width: 760, height: 630, style: { position: 'absolute', right: 0, top: 0 } }),
      h('div', { style: { position: 'absolute', right: 0, top: 0, width: 760, height: 630, backgroundImage: 'linear-gradient(90deg, rgba(238,240,244,1) 0%, rgba(238,240,244,0.5) 40%, rgba(238,240,244,0) 75%)' } }),
      // Left: logo, label, headline, address
      h('div', { style: { display: 'flex', flexDirection: 'column', justifyContent: 'space-between', width: 610, padding: '58px 40px 54px 70px' } }, [
        h('img', { src: logo, width: 260, height: 42 }),
        h('div', { style: { display: 'flex', flexDirection: 'column' } }, [
          h('div', { style: { display: 'flex', fontSize: 26, fontWeight: 600, color: '#086A9E', marginBottom: 16 } }, eyebrow),
          h('div', { style: { display: 'flex', flexWrap: 'wrap', fontFamily: 'Space Grotesk', fontWeight: 700, fontSize: size, lineHeight: 1.06, letterSpacing: '-0.02em' } }, runs),
        ]),
        h('div', { style: { display: 'flex', alignItems: 'center', fontSize: 24, color: BRAND.muted } }, [
          h('div', { style: { display: 'flex', backgroundColor: BRAND.accent, color: '#1A0D04', fontWeight: 600, padding: '12px 22px', borderRadius: 10, marginRight: 18 } }, 'banksman.app'),
          'Built by a builder',
        ]),
      ]),
      // Soft shadows: rotated translucent blocks behind the screenshots (the renderer can't blur a rotated element).
      h('div', { style: { position: 'absolute', left: 602, top: 172, width: 560, height: 359, borderRadius: 16, backgroundColor: 'rgba(18,23,38,0.07)', transform: 'rotate(-3deg)' } }),
      h('div', { style: { position: 'absolute', left: 596, top: 162, width: 560, height: 359, borderRadius: 15, backgroundColor: 'rgba(18,23,38,0.06)', transform: 'rotate(-3deg)' } }),
      // Right: tilted desktop and phone, real demo screenshots
      h('div', {
        style: { position: 'absolute', left: 590, top: 150, width: 560, display: 'flex', flexDirection: 'column', backgroundColor: '#fff', borderRadius: 14, border: `1px solid ${BRAND.line}`, transform: 'rotate(-3deg)', overflow: 'hidden' },
      }, [
        h('div', { style: { display: 'flex', alignItems: 'center', height: 30, padding: '0 14px', backgroundColor: '#F4F6F9', borderBottom: `1px solid ${BRAND.line}`, fontSize: 14, color: BRAND.muted } }, [
          h('div', { style: { width: 9, height: 9, borderRadius: 9, backgroundColor: '#CFD5DF', marginRight: 6 } }),
          h('div', { style: { width: 9, height: 9, borderRadius: 9, backgroundColor: '#CFD5DF', marginRight: 6 } }),
          h('div', { style: { width: 9, height: 9, borderRadius: 9, backgroundColor: '#CFD5DF', marginRight: 14 } }),
          'app.banksman.app',
        ]),
        h('img', { src: desk, width: 560, height: 329 }),
      ]),
      h('div', { style: { position: 'absolute', left: 962, top: 206, width: 176, height: 368, borderRadius: 36, backgroundColor: 'rgba(18,23,38,0.12)', transform: 'rotate(5deg)' } }),
      // Phone: frame proportions match the site (11em wide; padding 1.9em .56em .75em; corners 2.15em)
      h('div', {
        style: { position: 'absolute', left: 950, top: 190, width: 176, display: 'flex', flexDirection: 'column', alignItems: 'center', backgroundColor: '#0D1120', padding: '30px 9px 12px', borderRadius: 34, border: '1.5px solid #2C3452', transform: 'rotate(5deg)' },
      }, [
        h('div', { style: { position: 'absolute', top: 9, left: 57, width: 62, height: 16, borderRadius: 12, backgroundColor: '#1C2236' } }),
        h('img', { src: phone, width: 158, height: 323, style: { borderRadius: '6px 6px 22px 22px' } }),
      ]),
    ],
  );
  // satori accepts plain element objects in place of JSX.
  const svg = await satori(tree as unknown as Parameters<typeof satori>[0], { width: 1200, height: 630, fonts });
  return new Resvg(svg, { fitTo: { mode: 'width', value: 1200 } }).render().asPng();
}
