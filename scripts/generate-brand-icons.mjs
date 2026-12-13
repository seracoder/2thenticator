// Generates src/core/brand-icons.generated.json - the bundled icon set:
//  1. A curated subset of Simple Icons (https://simple-icons.org, CC0).
//  2. Brands removed upstream (Microsoft, Amazon, LinkedIn, ...) fetched at build
//     time from the Iconify API ("logos" collection - gilbarbara/logos, and
//     Font Awesome brand glyphs for Amazon). Network is optional: on failure the
//     script skips that brand and the runtime falls back to favicon/letter icons.
// Missing simple-icons slugs are always skipped gracefully so this never breaks a build.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as si from 'simple-icons';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// ---- curated Simple Icons slugs ----
const SLUGS = [
  '1password', 'alibabacloud', 'andotp', 'apple', 'atlassian', 'auth0', 'authy', 'badoo',
  'battledotnet', 'binance', 'bitbucket', 'bitcoin', 'bitwarden', 'canva', 'cloudflare',
  'coinbase', 'coinmarketcap', 'confluence', 'dashlane', 'digitalocean', 'discord', 'docker',
  'dropbox', 'ebay', 'epicgames', 'ethereum', 'etsy', 'facebook', 'figma', 'flickr', 'github',
  'gitlab', 'gmail', 'godaddy', 'google', 'googlechrome', 'googlecloud', 'googledrive',
  'googleplay', 'hbo', 'hetzner', 'hubspot', 'icloud', 'instagram', 'intellijidea', 'jira',
  'jetbrains', 'kaspersky', 'keeper', 'klarna', 'kucoin', 'lastpass', 'mailchimp', 'mastodon',
  'matrix', 'mega', 'microsoftedge', 'mysql', 'netflix', 'netlify', 'nexon', 'npm', 'okx',
  'onlyfans', 'openai', 'ovh', 'paypal', 'pixiv', 'playstation', 'pinterest', 'postman',
  'proton', 'protondrive', 'protonmail', 'protonvpn', 'pythonanywhere', 'reddit', 'revolut',
  'riotgames', 'robinhood', 'roblox', 'rockstargames', 'salesforce', 'samsung', 'sentry',
  'shopify', 'signal', 'slack', 'snapchat', 'soundcloud', 'spotify', 'square', 'steam',
  'steamworks', 'stripe', 'taobao', 'teamspeak', 'telegram', 'thunderbird', 'tiktok', 'trello',
  'tumblr', 'tuta', 'twitch', 'ubiquiti', 'ubuntu', 'unity', 'unsplash', 'uphold', 'venmo',
  'vercel', 'vimeo', 'vultr', 'walmart', 'wellsfargo', 'whatsapp', 'wikipedia', 'wise',
  'woocommerce', 'wordpress', 'x', 'xero', 'yandexcloud', 'youtube', 'zendesk', 'zoom',
];

// ---- brands fetched from Iconify at build time (not in current simple-icons) ----
// fill: single-fill icons get `path`; multi-color icons get `paths` with explicit fills.
const FETCHED = [
  { slug: 'amazon', title: 'Amazon', hex: 'FF9900', url: 'https://api.iconify.design/fa-brands/amazon.svg' },
  { slug: 'aws', title: 'Amazon Web Services', hex: 'FF9900', url: 'https://api.iconify.design/fa-brands/aws.svg' },
  { slug: 'microsoft', title: 'Microsoft', hex: '5E5E5E', url: 'https://api.iconify.design/logos/microsoft-icon.svg' },
  { slug: 'linkedin', title: 'LinkedIn', hex: '0A66C2', url: 'https://api.iconify.design/logos/linkedin-icon.svg' },
  { slug: 'adobe', title: 'Adobe', hex: 'FA0F00', url: 'https://api.iconify.design/logos/adobe.svg' },
  { slug: 'kraken', title: 'Kraken', hex: '7132F5', url: 'https://api.iconify.design/logos/kraken.svg' },
  { slug: 'yahoo', title: 'Yahoo', hex: '6001D2', url: 'https://api.iconify.design/logos/yahoo.svg' },
  { slug: 'oracle', title: 'Oracle', hex: 'F80000', url: 'https://api.iconify.design/logos/oracle.svg' },
  { slug: 'skype', title: 'Skype', hex: '00AFF0', url: 'https://api.iconify.design/logos/skype.svg' },
];

// issuer/domain -> slug (normalized at runtime the same way as issuer names)
const ALIASES = {
  googlecloud: 'googlecloud',
  gcp: 'googlecloud',
  gmail: 'gmail',
  googlemail: 'gmail',
  youtube: 'youtube',
  x: 'x',
  twitter: 'x',
  facebook: 'facebook',
  meta: 'facebook',
  instagram: 'instagram',
  whatsapp: 'whatsapp',
  amazon: 'amazon',
  aws: 'aws',
  amazonwebservices: 'aws',
  azure: 'microsoft',
  microsoft: 'microsoft',
  msft: 'microsoft',
  office: 'microsoft',
  office365: 'microsoft',
  o365: 'microsoft',
  teams: 'microsoft',
  onedrive: 'microsoft',
  outlook: 'microsoft',
  live: 'microsoft',
  bing: 'microsoft',
  apple: 'apple',
  icloud: 'icloud',
  appleid: 'apple',
  github: 'github',
  gitlab: 'gitlab',
  bitbucket: 'bitbucket',
  steam: 'steam',
  steamcommunity: 'steam',
  valve: 'steam',
  netflix: 'netflix',
  hbo: 'hbo',
  discord: 'discord',
  slack: 'slack',
  telegram: 'telegram',
  signal: 'signal',
  reddit: 'reddit',
  twitch: 'twitch',
  spotify: 'spotify',
  paypal: 'paypal',
  stripe: 'stripe',
  klarna: 'klarna',
  revolut: 'revolut',
  wise: 'wise',
  transferwise: 'wise',
  binance: 'binance',
  coinbase: 'coinbase',
  kraken: 'kraken',
  kucoin: 'kucoin',
  okx: 'okx',
  coinmarketcap: 'coinmarketcap',
  metamask: 'metamask',
  cloudflare: 'cloudflare',
  mega: 'mega',
  meganz: 'mega',
  dropbox: 'dropbox',
  proton: 'proton',
  protonmail: 'protonmail',
  protonvpn: 'protonvpn',
  protondrive: 'protondrive',
  tutanota: 'tuta',
  tuta: 'tuta',
  bitwarden: 'bitwarden',
  '1password': '1password',
  lastpass: 'lastpass',
  dashlane: 'dashlane',
  keeper: 'keeper',
  authy: 'authy',
  digitalocean: 'digitalocean',
  linode: 'linode',
  akamai: 'linode',
  vultr: 'vultr',
  hetzner: 'hetzner',
  ovh: 'ovh',
  godaddy: 'godaddy',
  vercel: 'vercel',
  netlify: 'netlify',
  npm: 'npm',
  docker: 'docker',
  atlassian: 'atlassian',
  jira: 'jira',
  confluence: 'confluence',
  trello: 'trello',
  jetbrains: 'jetbrains',
  intellij: 'intellijidea',
  figma: 'figma',
  canva: 'canva',
  adobe: 'adobe',
  shopify: 'shopify',
  ebay: 'ebay',
  etsy: 'etsy',
  robinhood: 'robinhood',
  epicgames: 'epicgames',
  epic: 'epicgames',
  fortnite: 'epicgames',
  riotgames: 'riotgames',
  riot: 'riotgames',
  leagueoflegends: 'riotgames',
  valorant: 'riotgames',
  blizzard: 'battledotnet',
  battlenet: 'battledotnet',
  battle: 'battledotnet',
  wow: 'battledotnet',
  worldofwarcraft: 'battledotnet',
  roblox: 'roblox',
  playstation: 'playstation',
  sony: 'playstation',
  rockstar: 'rockstargames',
  ubisoft: 'uplay',
  uplay: 'uplay',
  linkedin: 'linkedin',
  zoom: 'zoom',
  salesforce: 'salesforce',
  hubspot: 'hubspot',
  mailchimp: 'mailchimp',
  sentry: 'sentry',
  openai: 'openai',
  chatgpt: 'openai',
  wordpress: 'wordpress',
  walmart: 'walmart',
  wellsfargo: 'wellsfargo',
  yandex: 'yandexcloud',
  postman: 'postman',
  tiktok: 'tiktok',
  snapchat: 'snapchat',
  pinterest: 'pinterest',
  yahoo: 'yahoo',
  oracle: 'oracle',
  skype: 'skype',
  samsung: 'samsung',
  venmo: 'venmo',
  coinbaseone: 'coinbase',
  githubactions: 'github',
  gist: 'github',
  thunderbird: 'thunderbird',
};

const icons = {};
const skipped = [];
for (const slug of SLUGS) {
  const icon = si[`si${slug.charAt(0).toUpperCase()}${slug.slice(1)}`];
  if (!icon) {
    skipped.push(slug);
    continue;
  }
  icons[icon.slug] = { title: icon.title, hex: icon.hex, viewBox: '0 0 24 24', path: icon.path };
}

for (const item of FETCHED) {
  try {
    const svg = await (await fetch(item.url)).text();
    const viewBox = svg.match(/viewBox="([^"]+)"/)?.[1] ?? '0 0 24 24';
    const pathMatches = [...svg.matchAll(/<path[^>]*\bd="([^"]+)"[^>]*?(?:fill="([^"]+)")?[^>]*\/?>/g)];
    const fills = [...svg.matchAll(/fill="(#[0-9a-fA-F]{3,8})"/g)].map((m) => m[1]);
    if (!pathMatches.length) throw new Error('no paths found');
    const usesSingleFill = fills.length <= 1;
    if (usesSingleFill) {
      // join all path data; renderer paints it white on a brand-colored tile
      icons[item.slug] = {
        title: item.title,
        hex: item.hex,
        viewBox,
        path: pathMatches.map((m) => m[1]).join(' '),
      };
    } else {
      // multi-color logo: paths keep their own fills on a neutral tile
      const paths = [...svg.matchAll(/<path[^>]*?\bd="([^"]+)"([^>]*)\/?>/g)].map((m) => ({
        path: m[1],
        fill: m[2].match(/fill="(#[0-9a-fA-F]{3,8})"/)?.[1] ?? '#' + item.hex,
      }));
      icons[item.slug] = { title: item.title, hex: item.hex, viewBox, paths };
    }
  } catch (err) {
    skipped.push(`${item.slug} (fetch: ${err.message})`);
  }
}

for (const [alias, slug] of Object.entries(ALIASES)) {
  if (!icons[slug]) delete ALIASES[alias];
}

const outFile = join(root, 'src', 'core', 'brand-icons.generated.json');
writeFileSync(outFile, JSON.stringify({ icons, aliases: ALIASES }));
console.log(
  `brand-icons.generated.json: ${Object.keys(icons).length} icons, ${Object.keys(ALIASES).length} aliases` +
    (skipped.length ? `; skipped: ${skipped.join(', ')}` : ''),
);
