import {
  Activity,
  ArrowDownRight,
  ArrowLeftRight,
  ArrowUpRight,
  Banknote,
  BarChart3,
  Bookmark,
  Bot,
  BrainCircuit,
  BriefcaseBusiness,
  Building2,
  Calculator,
  CalendarClock,
  CalendarDays,
  Coins,
  Compass,
  FileText,
  Fingerprint,
  Flag,
  FlaskConical,
  Gauge,
  Gem,
  GitCompare,
  Globe,
  GraduationCap,
  HeartPulse,
  KeyRound,
  Landmark,
  Layers,
  LayoutGrid,
  Link2,
  Microscope,
  Network,
  Newspaper,
  Palette,
  PieChart,
  Radar,
  Radio,
  ReceiptText,
  Rocket,
  Rss,
  ScrollText,
  Search,
  ShieldCheck,
  ShoppingBasket,
  SlidersHorizontal,
  Sparkles,
  Split,
  Star,
  Sunrise,
  Target,
  Telescope,
  TrendingUp,
  Trophy,
  Workflow,
} from 'lucide-react';
import type { ExploreBucket, ExploreItem } from '@/components/ExploreMenu';
import { BRIEFING_NAV_LABEL } from '@/lib/nav-labels';

/**
 * Every page of the app and the menu's five groups, in one list. The app's menu (AppShellClient) and
 * the landing page's tools section both read it, so a page added here shows in both and the count on
 * the landing page is worked out, never typed.
 */

// The full section map, grouped BY JOB (what you're trying to do), not by data type. A slim set of
// daily-drivers (`primary`) stays permanently on the rail / bottom bar; everything else lives one
// tap away in the grouped Explore drawer, so the ~30 research surfaces stop shouting at once. The
// cockpit-led Command page owns the first screen; Explore is the door to the depth behind it.
// `label` is the plain name the Explore menu shows; `was` is the name the page had before, kept so a
// search for it still finds the page. `menu: false` keeps a page off the Explore rows (it is reached
// from the menu's foot, from Settings, or by its address) while a bar that pinned it still works.
export type NavItem = ExploreItem & { primary?: boolean; menu?: false };

/** Where a goal is set. A goal is kept on an account, so Solo, which keeps none, lists no page for it. */
export const GOAL_PAGE = '/goal/set';

/** Fills the desk's eighth tile. Solo lists no goal page, so its desk is even without this one: there, Portfolio links to it. */
const LINKED_PAGE = '/portfolio/linked';

export const NAV_ITEMS: NavItem[] = [
  // YOUR DESK - what you own and act on
  { href: '/', label: 'Home', short: 'Home', icon: Gauge, bucket: 'desk', primary: true, gloss: 'Your book and what is setting up' },
  { href: '/portfolio', label: 'Portfolio', short: 'Portfolio', icon: BriefcaseBusiness, bucket: 'desk', primary: true, gloss: 'What you own and how it is doing', find: 'holdings shares positions dividends cash profit loss' },
  { href: '/watchlist', label: 'Watchlist', short: 'Watchlist', icon: Star, bucket: 'desk', primary: true, gloss: 'Names you follow, and the levels you set', find: 'watching follow price level target alerts' },
  { href: '/plan', label: 'Plan a trade', was: 'Trade Plan', short: 'Plan', icon: Target, bucket: 'desk', gloss: 'Size and cost for one name', find: 'position size stop entry risk' },
  { href: '/trades', label: 'Your trades', was: 'Trade Log', short: 'Trades', icon: ReceiptText, bucket: 'desk', gloss: 'Every trade you have logged', find: 'history bought sold journal' },
  { href: '/twin', label: 'How you trade', was: 'Your Twin', short: 'Twin', icon: Fingerprint, bucket: 'desk', gloss: 'What Lyra has learned about you', find: 'habits style profile' },
  { href: GOAL_PAGE, label: 'Set a goal', short: 'Goal', icon: Flag, bucket: 'desk', gloss: 'Your goal, as an amount and a date' },
  { href: LINKED_PAGE, label: 'Linked holdings', short: 'Linked', icon: Link2, bucket: 'desk', gloss: 'Which of your holdings are tied to the same companies', find: 'supplier customer shared overlap' },
  // DISCOVER - find the next opportunity
  { href: '/radar', label: "Today's scan", was: 'Signal Radar', short: 'Radar', icon: Radar, bucket: 'discover', find: 'signals scores setups oversold' },
  { href: '/small-caps', label: 'Small companies', was: 'Small Caps', short: 'SmCaps', icon: Microscope, bucket: 'discover' },
  { href: '/emerging-winners', label: 'Rising names', was: 'Emerging Winners', short: 'Winners', icon: TrendingUp, bucket: 'discover' },
  { href: '/themes', label: 'Themes', was: 'World Radar', short: 'Themes', icon: Globe, bucket: 'discover' },
  { href: '/smart-money', label: 'Smart Money', short: 'Smart $', icon: Banknote, bucket: 'discover', find: 'government big tech money' },
  { href: '/investors', label: 'Well-known investors', was: 'Investor Radar', short: 'Funds', icon: Landmark, bucket: 'discover', find: 'funds fund managers disclosed' },
  { href: '/ipos', label: 'New listings', was: 'IPO Radar', short: 'IPOs', icon: Rocket, bucket: 'discover', find: 'ipos floats' },
  { href: '/calendar', label: 'Calendar', short: 'Calendar', icon: CalendarDays, bucket: 'discover', find: 'earnings dates results rba events' },
  { href: '/wire', label: 'Latest news', was: 'Live Wire', short: 'Wire', icon: Rss, bucket: 'discover', find: 'headlines' },
  { href: '/findings', label: 'What Lyra found', was: 'Opportunity Findings', short: 'Find', icon: Telescope, bucket: 'discover', find: 'setups evidence' },
  // RESEARCH - dig into the evidence
  { href: '/briefing', label: BRIEFING_NAV_LABEL, short: 'Brief', icon: Radio, bucket: 'research' },
  { href: '/updates', label: 'Updates', short: 'Updates', icon: Sunrise, bucket: 'research' },
  { href: '/intelligence', label: 'News that matters', was: 'Intelligence', short: 'Intel', icon: Newspaper, bucket: 'research' },
  { href: '/filings', label: 'Company filings', was: 'Filings & Evidence', short: 'Filings', icon: FileText, bucket: 'research' },
  { href: '/fundamentals', label: 'Company figures', was: 'Fundamentals', short: 'Fundies', icon: BarChart3, bucket: 'research' },
  { href: '/supply-chain', label: 'Supply chains', was: 'Who supplies whom', short: 'Chain', icon: Workflow, bucket: 'research' },
  { href: '/comparison', label: 'Compare names', was: 'Comparison Lab', short: 'Compare', icon: GitCompare, bucket: 'research', find: 'versus vs side by side' },
  { href: '/world', label: 'The world today', short: 'World', icon: LayoutGrid, bucket: 'research', find: 'markets shares currencies bonds' },
  { href: '/world/mood', label: 'Market mood', short: 'Mood', icon: Activity, bucket: 'research', find: 'fear greed nervous confident sentiment' },
  { href: '/charts', label: 'Charts', short: 'Charts', icon: PieChart, bucket: 'research', find: 'graphs series inflation unemployment' },
  { href: '/graph', label: 'Connections map', was: 'Investigation Graph', short: 'Graph', icon: Network, bucket: 'research' },
  { href: '/awards', label: 'Government contracts', was: 'Gov Awards', short: 'Awards', icon: ScrollText, bucket: 'research' },
  { href: '/flows', label: 'Insiders and expansion', was: 'Capital Flows', short: 'Flows', icon: Building2, bucket: 'research' },
  { href: '/commodities', label: 'Commodities', short: 'Commod', icon: Gem, bucket: 'research' },
  { href: '/economy', label: 'Australian Economy', short: 'Economy', icon: HeartPulse, bucket: 'research', find: 'inflation cpi jobs unemployment wages gdp rba interest rates' },
  { href: '/data', label: 'Stored data', short: 'Data', icon: BarChart3, bucket: 'research', gloss: 'Market events, event risks, fundamentals and valuation figures, as stored', menu: false },
  // PRACTICE - test ideas with no real money
  { href: '/paper-bot', label: 'Practice account', was: 'Paper Bot', short: 'Practice', icon: Bot, bucket: 'practice', primary: true },
  { href: '/simulation', label: 'What-if tests', was: 'Simulation Lab', short: 'Simulate', icon: Calculator, bucket: 'practice' },
  { href: '/strategy-lab', label: 'Test a rule', was: 'Strategy Lab', short: 'Strategy', icon: FlaskConical, bucket: 'practice', find: 'backtest' },
  { href: '/track-record', label: 'Track Record', was: 'How past signals did', short: 'Record', icon: Trophy, bucket: 'practice', find: 'results accuracy performance' },
  { href: '/calculators', label: 'Calculators', short: 'Calc', icon: Coins, bucket: 'practice', find: 'compound interest dividends position size rule of 72 dollar cost averaging dca profit target growth rate' },
  // LEARN & SET UP
  // Live trading is the real-money desk, switched off, so it does not sit under "no real money" (audit V4-034, V4-046).
  { href: '/trading', label: 'Live trading (switched off)', short: 'Live (off)', icon: ShieldCheck, bucket: 'learn', menu: false },
  { href: '/education', label: 'Guides', was: 'Education', short: 'Learn', icon: GraduationCap, bucket: 'learn', find: 'learn lessons' },
  // The full guides, each one tap from Explore (Bryson, 1 Jan 2027). Their names and words are in ways-to-invest.ts.
  { href: '/education/ways/etfs', label: 'ETFs', short: 'ETFs', icon: ShoppingBasket, bucket: 'learn', gloss: 'A basket in one unit', find: 'funds exchange traded fund index dividend growth managed' },
  { href: '/education/ways/options', label: 'Options', short: 'Options', icon: Split, bucket: 'learn', gloss: 'A choice, with a deadline', find: 'premium strike expiry derivatives' },
  { href: '/education/ways/calls', label: 'Calls', short: 'Calls', icon: ArrowUpRight, bucket: 'learn', gloss: 'The right to buy', find: 'call option' },
  { href: '/education/ways/puts', label: 'Puts', short: 'Puts', icon: ArrowDownRight, bucket: 'learn', gloss: 'The right to sell', find: 'put option insurance' },
  { href: '/education/ways/shorts', label: 'Shorts', short: 'Shorts', icon: ArrowLeftRight, bucket: 'learn', gloss: 'Sell first, buy back later', find: 'short selling shorting squeeze borrow' },
  { href: '/education/ways/futures', label: 'Futures', short: 'Futures', icon: CalendarClock, bucket: 'learn', gloss: 'A deal for a set day', find: 'contracts derivatives' },
  { href: '/education/ways/margin-loans', label: 'Margin loans', short: 'Margin', icon: Layers, bucket: 'learn', gloss: 'Borrow to buy more', find: 'leverage gearing margin call lending' },
  { href: '/education/ways/borrow-on-shares', label: 'Borrow on shares', short: 'Borrow', icon: KeyRound, bucket: 'learn', gloss: 'Cash without selling', find: 'loan financing security collateral' },
  { href: '/settings', label: 'Scan list', was: 'Settings', short: 'Scan list', icon: SlidersHorizontal, bucket: 'learn', gloss: 'The names Lyra scans', menu: false },
  { href: '/account/appearance', label: 'Appearance', short: 'Appearance', icon: Palette, bucket: 'learn', gloss: 'Theme, Simple or Full view, and the short menu', menu: false, find: 'dark light mode' },
  { href: '/saved', label: 'Saved', short: 'Saved', icon: Bookmark, bucket: 'learn', find: 'bookmarks' },
  { href: '/whats-new', label: "What's New", short: 'New', icon: Sparkles, bucket: 'learn', menu: false, find: 'changelog releases versions' },
  { href: '/models', label: 'AI models', was: 'Model Lab', short: 'Models', icon: BrainCircuit, bucket: 'learn' },
];

/** The full guides, which Guides shows as tiles too. */
export const WAY_PAGES: NavItem[] = NAV_ITEMS.filter((item) => item.href.startsWith('/education/ways/'));

// The menu's groups. Each has its own tint (ExploreMenu) so the eye learns the group by colour.
export type NavBucket = ExploreBucket & { blurb: string; color: string };

export const NAV_BUCKETS: NavBucket[] = [
  { id: 'desk', label: 'Your desk', icon: Gauge, blurb: 'What you own and act on', color: 'var(--lyra-blue-info)' },
  { id: 'discover', label: 'Discover', icon: Compass, blurb: 'Find the next opportunity', color: 'var(--lyra-positive)' },
  { id: 'research', label: 'Research', icon: Search, blurb: 'Dig into the evidence', color: 'var(--lyra-pending)' },
  { id: 'practice', label: 'Practice', icon: FlaskConical, blurb: 'Test ideas with no real money', color: 'var(--lyra-accent)' },
  { id: 'learn', label: 'Learn', icon: GraduationCap, blurb: 'Get better, tune the rules', color: 'var(--lyra-ink-2)' },
];

/** The pages the menu lists: every page not kept off it, the briefing only while it is switched on, and no goal or linked holdings page on Solo. */
export function menuPages(briefingOn: boolean, solo = false): NavItem[] {
  return NAV_ITEMS.filter((item) => item.menu !== false && (briefingOn || item.href !== '/briefing') && !(solo && (item.href === GOAL_PAGE || item.href === LINKED_PAGE)));
}

/**
 * The pages a search can open: the menu's, and the ones kept off it that a reader still looks for by name (Scan list,
 * Appearance, What's New, Stored data). Live trading is switched off, so no search offers it.
 */
export function searchPages(briefingOn: boolean, solo = false): NavItem[] {
  return NAV_ITEMS.filter((item) => item.href !== '/trading' && (briefingOn || item.href !== '/briefing') && !(solo && item.href === GOAL_PAGE));
}

/** Does `query` start a word of `text`? "log" starts a word of "Trade Log"; "rade" starts none. Both in lower case. */
function startsAWord(text: string | undefined, query: string): boolean {
  if (!text) return false;
  const words = text.toLowerCase();
  for (let at = words.indexOf(query); at !== -1; at = words.indexOf(query, at + 1)) {
    if (at === 0 || !/[a-z0-9]/.test(words[at - 1])) return true;
  }
  return false;
}

/**
 * The pages the box at the top of every page offers for what was typed (v4-03), at most `limit`: a page whose name
 * opens with the words, then the one whose first search word is what was typed ("holdings" is Portfolio before it is
 * Linked holdings), then one with the words in its name, then one that had that name or has it on the bar
 * ("Funds", whole), then one found by the words people type for it. Three letters at least, and only from the start
 * of a word, so a ticker half typed is not answered with a list of pages. Within each, menu order.
 */
export function pagesFor<T extends ExploreItem>(pages: readonly T[], typed: string, limit = 3): T[] {
  const query = typed.trim().toLowerCase().replace(/\s+/g, ' ');
  if (query.length < 3) return [];
  const place = (page: T) =>
    page.label.toLowerCase().startsWith(query) ? 0 : page.find?.split(' ')[0] === query ? 1 : startsAWord(page.label, query) ? 2 : startsAWord(page.was, query) || page.short?.toLowerCase() === query ? 3 : startsAWord(page.find, query) ? 4 : -1;
  return pages
    .map((page, order) => ({ page, order, at: place(page) }))
    .filter(({ at }) => at >= 0)
    .sort((a, b) => a.at - b.at || a.order - b.order)
    .slice(0, limit)
    .map(({ page }) => page);
}

/** The listed page closest to the address, so Explore marks one page: on Market mood, not The world today above it. */
export function menuPageAt(pages: readonly ExploreItem[], pathname: string): string | undefined {
  return pages
    .map((page) => page.href)
    .filter((href) => pathname === href || (href !== '/' && pathname.startsWith(`${href}/`)))
    .sort((a, b) => b.length - a.length)[0];
}

/** The menu's groups, each with its pages in menu order. */
export function menuGroups(briefingOn: boolean): (NavBucket & { items: NavItem[] })[] {
  const pages = menuPages(briefingOn);
  return NAV_BUCKETS.map((bucket) => ({ ...bucket, items: pages.filter((item) => item.bucket === bucket.id) }));
}
