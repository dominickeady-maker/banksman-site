import type { APIRoute, GetStaticPaths } from 'astro';
import { getPosts } from '../../lib/posts';
import { renderShareImage } from '../../lib/share-image';
import { TRADES } from '../../data/trades';

const pages = [
  { slug: 'default', title: 'Built on West Yorkshire sites, *not in a tech office.*', eyebrow: 'Site management software' },
  { slug: 'blog', title: 'From the site, *not the sales team.*', eyebrow: 'The Banksman blog' },
  { slug: 'tools', title: 'Quick sums for the van.', eyebrow: 'Free tools' },
  { slug: 'tools-cis-calculator', title: 'CIS deduction calculator', eyebrow: 'Free tool' },
  { slug: 'tools-day-rate-calculator', title: 'Day rate calculator', eyebrow: 'Free tool' },
  { slug: 'compare', title: 'Banksman vs spreadsheets & WhatsApp', eyebrow: 'Compare' },
  { slug: 'case-studies', title: 'Proof from the site, *not the brochure.*', eyebrow: 'Case studies' },
  { slug: 'case-studies-cornerstone-developments', title: 'Money saved. Every site tracked.', eyebrow: 'Case study: Cornerstone Developments' },
  { slug: 'case-studies-sb-homes', title: 'A big team, lots of sites, money saved.', eyebrow: 'Case study: SB Homes' },
  { slug: 'meet-the-team', title: 'Small team. Real site experience.', eyebrow: 'Meet the team' },
  { slug: 'whats-new', title: 'Health & safety, built in.', eyebrow: 'What\'s new' },
  ...TRADES.map((trade) => ({ slug: `for-${trade.slug}`, title: trade.ogTitle, eyebrow: trade.eyebrow })),
];

export const getStaticPaths = (async () => {
  const posts = await getPosts();
  return [
    ...pages.map(({ slug, title, eyebrow }) => ({ params: { slug }, props: { title, eyebrow } })),
    ...posts.map((post) => ({ params: { slug: post.id }, props: { title: post.data.title, eyebrow: post.data.category } })),
  ];
}) satisfies GetStaticPaths;

export const GET: APIRoute = async ({ props }) => {
  const png = await renderShareImage(props as { title: string; eyebrow: string });
  return new Response(png as BodyInit, { headers: { 'Content-Type': 'image/png' } });
};
