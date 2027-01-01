# Lyra UI Patterns - the component vocabulary

Companion to [`TOKENS.md`](./TOKENS.md) (same versioning contract). The reference implementation
is the Model Lab three-panel surface; every pattern below is named there. Restyle agents: build
THESE shapes with TOKEN names - no ad-hoc hex, no new pattern without adding it here first.

## Page anatomy

- **Ground**: `bg-ground` page, content in a max-width column, generous vertical rhythm.
- **Tab row** (view switcher): underlined active tab with icon, muted inactive tabs.
- **Three-panel desktop grid** where a surface has configure/execute/results roles; stacks
  vertically below `lg` in that order. Panels never scroll the page horizontally.

## New sentences, new lines

In every notice, status box, banner, card body, helper text and message, each sentence starts its
own line. The first is the headline. Dates, references and counts go small and muted below. Words do
not change, only the breaks. No sentence-shaped buttons.

- Use `Sentences` (`src/components/Sentences.tsx`): pass `headline`, `lines` and `facts`, not one
  joined string. `SentencesText` takes a string that arrives whole, from the server.
- A line wraps with `text-pretty`, so no word strands alone at 320. Nothing joins words with a no-break
  space.
- A notice that grows past two or three lines has too much in it: keep the headline and the trouble,
  and move standing detail under the box.
- Guard: `scripts/check-sentence-lines.mjs`, run by `scripts/lib/__tests__/sentence-lines.test.mjs`.
  `tests/sentence-lines.json` lists what was there when the rule arrived; it may only shrink. After
  converting a file, lower it with `node scripts/check-sentence-lines.mjs --write`.
- Legal pages (privacy, terms, disclaimer, support) are documents and are not held to this rule.
  A sent message (Telegram, email) takes the line breaks in its text.
- Not scanned: tests, model prompts and eval cases, generated content, `version.ts`, comments, step
  numbers. The Python workers' messages and the static pages in `public/` are a later batch.

## Screen kit

Fewer words first; then these pieces (`src/components/ScreenKit.tsx`), from an approved mockup.

- `Action`: the one button style. One primary per screen at most, in the Lyra gradient
  (`--lyra-brand-gradient`, the landing page's own); everything else is `quiet`. No outlined-colour
  or text-link actions beside them. `pressed` makes a quiet toggle ("Save for research"): off it is the
  quiet button, on it is the pressed chip's look (blue tint, blue words, semibold), and aria-pressed
  says which. A toggle keeps its words, since aria-pressed says it is on; where a render draws a
  changing word ("Save" to "Saved"), that caller follows the render and leaves `pressed` out. A toggle
  is never the gradient.
- `HeadlineFigure`: label, big number, `sub` (what it means, 16px at 600 in ink-2, as `.hero .sub`), change, one muted line.
- `PlainRow` (in a `ul`): name left, value or state right, at most one muted line. Movers, what changed.
  `valueNote` is a small quiet line under the value ("12:30am" over "Sydney"); `mark` is a small picture
  before it (`Spark`, `CheckDots`). A note needs a value; a picture with none stands alone at the right, as
  economy-chart-pack-v3.html draws a figure's line with the figure under its name.
  `tall` is the renders' plain row with no tile (.rows li): 52px with a 16px name, as /trading,
  /transparency and More about draw it. Without it, a row with no tile is the denser 44px row.
  `external` is a row on another site: a new tab, with the arrow out where the chevron would be. An address that is not
  a web address is never linked, so the row then has no arrow. `below` puts something under the row across its whole
  width, as in `TickerRow`.
- A list that is its own bar chart (27 Dec, explore-data-v3.html): `RowBar` (`ScreenKitPlan.tsx`) as `below` on every row,
  `TickerRow` and `PlainRow` alike, so all its bars are one width. The longest bar is the largest figure in its own card.
  Green is a rise, red a fall, `quiet` no change, and `own` a size with no side. The row says the figure and the card's
  `sub` says what the bars show. A figure that was not read has no bar.
- `TickerRow` (in a `ul`): any list of companies: logo, symbol, company name, one value or a score chip.
  `strongAt` and `watchAt` colour the chip on a list's own bands (Small caps: 72 and 58).
  A row that opens something (`href` or `onOpen`) and has neither ends in a 16px arrow in ink-3, drawn by
  the kit, as explore-graph.html and explore-supply-chain.html draw it. No arrow beside a value, a score
  or the bell. Do not draw one on the screen.
  `onOpen` makes the whole row one button that opens the name's own view (a sheet or a panel), as
  Discover draws an opened name on /radar and /emerging-winners: no link, nothing opened in place,
  nothing fetched ahead of the tap. Not with `href` or `opened`. With `bell`, the bell keeps its own tap
  and the rest of the row opens. A holding opens as
  portfolio-holding.html draws it: on a phone it takes the list's place, with `BackRow` ("Portfolio")
  to go back; on a laptop it opens in place under its row (`opened`). The types forbid `onOpen` and
  `opened` on one row, so a screen that does either by width chooses in code which one to pass (a
  width hook), not with a CSS breakpoint.
- `Notice`: `Sentences` in a tinted box: information, caution or trouble. A `link` to another site takes
  `external`, which opens a new tab and shows the arrow out.
- `ScoreChip` and `Tag`: green from 75, amber from 60, grey below. A tag is a short label. Its kinds are the
  renders' tags: `info` blue, `good` (.tag.ok), `caution` (.tag.amb, .warn, .gold) and `muted` (.tag.mut, the
  well in ink-2: Not met, Inactive, Sample). `plain` is the render kit's .tag.plain (kit v1.3): the same
  grey with a hairline round it, for words that are read and never tapped.
- `ReasonTags` and `TickerRow reasons`: why a name is one to watch (home-v3.html, ticker-v3.html), as
  plain tags, three at most, each a fact the caller holds with its number where there is one; a reason
  with no true fact is left out, never filled. Give a reason as `{ short, long }` and the chip shows the
  short words while a screen reader hears the long ones, which name the span and the number
  (`watchReasons` in `src/lib/watch-reasons.ts` writes both). Blue stays for what can be tapped, so evidence is never
  blue. One status may lead the reasons in its own colour (`kind: 'info'` for New, `'caution'` for Risk,
  explore-findings-v3.html): it counts as one of the three, and the kit draws every later one grey. `pin`, on a reason
  or a `Tag`, puts a chart's own mark before the words, so "Bought US$1.2M" in a row is tied to its ring in the picture
  above the list (explore-flows-v3.html). Under a row use `TickerRow reasons`: the tags sit inside the row's own link or button, so the
  whole row is one tap. On a card use `ReasonTags`.
- `IconTile`: an icon in a soft tile, coloured by group.
- `AppHeader`: the Lyra mark, search ticker, profile. Nothing else; settings live in Account.
- `HeadlineRow` (in a `ul`): a news headline, to two lines, source and age below. `value` is a figure
  before the arrow, with `valueNote` small under it. `under` adds a quiet
  action below the words, outside the row's link (feedback.html's "Remove from this list").
  An item about a company (explore-briefing-v3.html) leads with its price: `valueNoteTone` makes the
  note that day's move, green or red, and the row then has no arrow, as `TickerRow` has none.
  `symbolHref` makes the logo a link of its own to the stock's page, 44px to tap, while the rest of the
  row opens the item. `opensView` is for an `onOpen` that opens a view of its own, not a sheet.
  `GroupLabel`: a day or section name above a card.
- `AskRow` (ask-next-steps-v3.html): the last row of a card, "Ask about this" with the question written
  out under it, the whole row one button. `onAsk` gets the question as shown and opens Ask with it
  (`openLauncher('chat', question)`). One a card; no question, no row. The question comes from the one
  function that writes them, never typed on a card.
- `NextStepRow` (`ScreenKitCards.tsx`, same render): a row of "Next for you" in a `ul`: a dot, one line of
  fact, one small line with its date, one quiet button, "Not now". The dot is blue for set-up, amber for a
  fact about a name, red for something that failed, and the words say it too. At most three. The fact is
  what Lyra holds; the button names a place or a set-up task, never what to do with a holding.
- `SampleTag` and `PageHeader sample` (ask-next-steps-v3.html, look-around-v3.html): amber "Sample" beside a
  page's title, on every page that shows the sample and not the reader's own. One a page. A single figure
  or card that is a sample keeps `DataMark`. `PageHeader tag` puts one other caution word there: "Example" on
  a form that opens on example figures, until one is changed (practice-simulation-b-v3.html).
- `ActionCard` (`ScreenKitCards.tsx`, same render): a card in Ask that offers one thing: what it is, one line
  saying what will happen, the main button, "Not now" under it. `name`, `children` and `foot` hold a ticker
  row, typed figures and "You confirm", so a trade, a holding and a price alert are one card, not three.
- `AnswerSources` (same file): what an answer was read from, each source with its date. A line breaks
  between two sources, never inside a date. `href` opens the filing itself.
- `CompareTable`: up to six names side by side, a name to a column, a measure to a row.
- `SourceLine`: the one muted line at the bottom: source, "Research, not advice", one link.
  With `lines` it is a few short lines, each one line at 320 (about 40 letters), then the research line: for a screen
  with several things to say that must stay one height in every state, as Home's foot does.
  With `onOpen` and its own `linkLabel` the link is a button that opens a sheet on the same page ("How it is counted").
  The link is How it works unless the screen points at its own explainer: `linkLabel` and `href`
  ("How alerts work", "How the score works", "AI system card" to /transparency).
- `ScoreHead` (`ScreenKitCards.tsx`): an opened name's score at 34px bold, one 14px ink-3 line beside it
  on its baseline (.scorehead: "88 Strong · up 6 since yesterday", "82 Research score · June 2026").
- `FactorMeters` and `FactorCard`: why a name or a theme scored (.fac). Each reading's name left (14px,
  semibold), what it reads right (ink-2, regular), an 8px bar under them (the well, a blue fill), 12px
  between. A long reading wraps at 60% of the row; a short one stays on one line. Every bar is blue, with
  no score colour, so a reading that runs the other way (Crowding: low is good) is just a short bar.
  A reading not measured has an empty bar and the words "Not measured". A screen reader hears the bar as
  "78 of 100". `FactorCard` puts them in one card under a title ("How it scores") or a `ScoreHead`.

Controls and page furniture (`src/components/ScreenKitForms.tsx`):

- `PageHeader`: back, the page's name as its `h1`, one muted line.
  `backPrefetch={false}` keeps a Back to a ticker page from loading ahead of a tap (More about's Back:
  the ticker may be the reader's own, ticker-link-prefetch.test.ts).
- `BackRow`: back with its word, on its own row above a view's title (portfolio-holding.html's
  "‹ Portfolio"): the chevron in ink-2, the word at 14px in ink-3, one 44px control heard as "Back to
  Portfolio". `onBack` for a view inside one page, `href` for another page.
- `SheetHead`: the head of one item opened over its list, in a drawer: Back, the item's name at 20px as
  an `h2`, and what it is under it at 14px. `DetailDrawer back` draws it in place of the small title and
  Close, on the page's ground with 12px between blocks (an event on the calendar, a backing event). A
  sheet of choices (Sort, Show) and an explainer keep a title and Close.
- `SwitchRow` (in a `ul`): a setting that is on or off.
- `TextField`, `SelectField`: label above, one control, at most one hint. `TextField money` groups an
  amount's thousands as it is typed. `DayField`: a day from the phone's or laptop's own calendar.
- `SpanSwitch`: the time a chart covers (1W, 1M, 1Y), a quiet row over the chart with the chosen
  one on a well. Only spans the data can fill.
- `Segmented`: two or three choices, one always chosen. `Chips`: filters and days, one row.
  `oneRow` keeps a long set on one line that scrolls sideways (the 13 themes on /small-caps), with no
  scrollbar and the last chip cut at the edge; the chosen chip is drawn first, and Tab reaches every chip.
  `LinkChips`: chips that each open a page, in the unpressed chip look, none pressed (More about's
  "Names Lyra scores now"). A chip, a link chip and a pressed toggle share `kitChipClass` and
  `kitChipOnClass`; the muted `Tag` stays a small status at 12px that offers no tap.
- `OpeningRow` (in a `ul`): a row that opens to show one or two lines. `score` puts a score chip before
  the chevron; `secondStays` keeps the second line while open. `value` stands in for the chevron,
  muted at 14px (a holding's Dividends, "$0.80 a year").
- `Sheet`: a panel from the bottom on a phone, centred on a wide screen. `wide="columns"` lets it reach
  760px from a 768px screen up, for a body in two columns (feedback.html); lay the columns out with `md:`.
  `onBack` is for a sheet one step inside another (Alerts in a phone's menu): a 44px back arrow before the
  title, heard as "Back", which takes the focus on the way in. Close still closes the whole sheet.
- `Action` and `TextAction` never load a ticker page ahead of a tap: the name may be the reader's own.
  `prefetch` sets it by hand for any address.
- `ConfirmSheet`: asking before something is removed for good.

**Removing something.** The row that starts it and both buttons are in ink, never red: red is kept
for falling figures. The confirm sheet carries a red notice that says what is lost, and its button
names the act ("Delete my account", not "OK"). A sheet that removes something has no gradient button.

**Pictures.** A chart, chain or map leads its card at full width, with one plain line above saying
what it is; the rows under it explain it.

Every piece is shown live at `/visual-library`, in light and dark.

**Colour.** The gradient: the primary button, the Lyra mark (the app icon: a white arrow on the
gradient, never a letter), the 34px square behind Ask's icon in the bars, the reader's own chat
bubble and the send button in Ask. Ask's square is a mark, like the app icon, so a page keeps its own
gradient button beside it; no other bar item has one. Not page
backgrounds, email strips, avatars, chart placeholders, "Undo" or anything that removes. A sheet may
carry one gradient button; the page behind it is left as it is. Tints:
score chips, tags, the selected chip, icon tiles (by group), notices. Green and red only ever mean
up and down. Content cards stay white.

**Icons.** Lucide only, stroke 1.75, sizes 16, 20 and 24. In a list an icon sits in a soft tinted
tile coloured by its Explore group, as on the Explore menu: Desk blue, Discover green, Research
violet, Practice amber, Learn teal. A tile's colour is its group, never a status.

**Rulings (render review, 14 Dec 2026).**

- Type sizes: 12, 14, 16, 20 and 34 only. 11, 17 and 24 are out; tab labels are 12. A mockup's phone
  screen is a true 375 wide.
- Company logos: the app shows the real logo (`TickerLogo`). Where there is none, and in every
  mockup, the two letters sit on one neutral fill. Nobody picks a colour for a company. Names are
  written as the exchange lists them ("NVIDIA Corporation").
- The logo box is `LogoTile` (`@/components/LogoTile`): `symbol` for a company, `broker` for
  CommSec, Stake or Interactive Brokers. Four sizes only: `small` 20 where several sit in a line,
  `tile` 28 in a holding tile or a mover, `row` 36 in a list row, `head` 48 on a page about one
  company. The letters are always in the box and the mark is laid over them, so the box is the same
  with a mark, without one, while it loads and after it fails. Every mark is one of Lyra's own files:
  the browser never asks another site for a logo. A broker shows its letters until that broker has
  said yes in writing to its mark being shown. Company logos come from Logo.dev, fetched once by
  `scripts/fetch-ticker-logos.mjs` (founder, 24 Dec: "yes to logos and logo.dev"). `OpeningRow
  broker` puts a broker's box before the row's name.
- Bottom bar: six tabs in this order: Home, Watchlist, Portfolio, Updates, Ask, Explore. The current
  one is blue text, with no ring or fill. On a phone every page keeps the bar, inner pages too, with
  the tab it belongs to lit; Account lights none. It is hidden only during first setup and behind an
  open sheet. From 1024 wide the six move into the header.
- Switch: blue when on, the border grey when off. Never green. A darker grey (`quiet`) is on with nothing
  sent just now, and the line under its name says why. A switch that saves at once and fails says so in a
  red notice right under its card, and stays where it was.
- Sheet: card corners, a grab handle on a phone, a dim backdrop, full-width buttons (`Action wide`).
- Two or three choices are `Segmented`. The time a chart covers is `SpanSwitch`, over the chart.
  `Chips` are for filters and days.
- Score: green from 75, amber from 60, grey below; blue is never a score. `ScoreChip word` adds
  "Strong" from 75 and "Watch" from 60, and no word below 60.
- Source line: parts joined by a middle dot, no full stops, the link last. The words are "Research,
  not advice" and "How it works", except where the screen's render names its own explainer
  (`linkLabel`: "How alerts work", "AI system card") or puts its own words before the link (`words`,
  which may end with a full stop). Every page with figures has one.
- Sample data: one mark, the amber "Sample" tag beside the page title.
- `EmptyState`: icon tile, one line, one button. No headline above it. With an icon it is the renders'
  .empty with a tile: a 36px tile, the line at 16px semibold, an optional `second` at 12px ink-3 and at
  most 26ch wide (raised to 14px on a phone by the reading floor, as the source line is: ruled to stay,
  20 Dec), the button, an optional link.
- A right or wrong answer in a lesson is a notice: blue with "Right" first, amber with "Not quite"
  first, then the reason on its own line. Not green or red.
- A bell, or add and remove, on a row is a quiet icon button at the row's right edge.
- Bars are the meter. Node kinds take the group tints (blue, violet, teal), never green, red or amber.
- Lock-screen cards, email and Telegram carry the mark and at most one gradient button; their
  frames are not kit pieces.
- Lanes draw light only: every piece is dark from the tokens.
- Added from the screen builds (14 Dec): `TickerRow facts` is the row's second line (price, move,
  level, score, joined by a middle dot) and `below` holds a level bar or More outside the row's link;
  `ListCard` is the white card a list of rows sits in; `PlainRow icon` and `chevron` make a menu row,
  with no value (`onClick` in place of `href` makes it a row that runs something, a button with the
  same look, as explore-economy.html's "Ask Lyra about inflation" opens Ask); `Notice kind="good"` is for something that worked; labels are `kitLabelClass`,
  12px (`statLabelClass` is 11px and stays only for screens not yet moved). Already in from the
  builds: `TextField` error, input, suffix, password and a ReactNode label, `PageHeader mark`,
  `TickerRow word`, `note` and `prefetch`.
- The Simple and Full note opens in the page's flow under the header, never over the page.
- For sign in, create account and setup (15 Dec, from the auth renders): `Action` is the kit's .btn
  at 16px on the control radius, the quiet one a panel with a strong border and ink text; `wide` is
  full width at 44px and `block` is full width at 52px (the renders' .btn.block, for the main action
  at the foot of a form or a step). `PageHeader large` puts the title on its own line at 34px under
  the back arrow and the mark; `onBack` is a back button for a step inside one page. `TextField` is a
  48px box: a 1.5px blue border in a 4px blue-tint ring on focus, a 1.5px red border with an error.
  `Notice` sets its first line at 16px, the rest at 14px in ink-2 and dates at 12px, on card corners.
  `Notice link` ends it with one place to go on its own 12px line (desk-plan.html's "Your money, in
  setup"), blue and underlined like the source line's link, 44px to tap without moving the line.
  These use the kit's pixel sizes (`text-body`, `rounded-control`...), because the 15px root puts
  rem sizes a pixel or two under the renders.
- Where the code differs from those renders on purpose: the error line under a box stays
  `negative-soft`, because the renders' `#dc2626` at 12px is under 4.5 to 1 on the light ground. The
  box's example text is 16px as drawn, while the app's other placeholders stay at 12px.
- Field heights: the sign-in, setup and subscribe renders draw a 48px box, which is what `TextField`
  and `SelectField` draw. Watchlist, the alerts sheet, Ask, the desk plan and the practice pages draw
  44px: a lane matching one of those asks the kit for a compact size rather than overriding it.
- For Watchlist and Portfolio (15 Dec, from their renders, after Lyra-comms' ruling that a render
  wins over an older kit ruling): `HeadlineFigure` draws the figure at 34px bold as every render
  does, takes no label for a count, a `unit` word and `tags` beside the figure ("4 watching"), and
  `lines` under it, each a toned figure and muted words, the first at 16px and the rest at 14px.
  `change` now sits on its own line at 16px. It is all spans, so it can sit inside the count's link
  or button. `EmptyState` without an icon is the renders' form: a 20px bold line, a muted line, an
  optional button and a link. `SourceLine words` is the screen's own words then "How it works", with
  no disclaimer; the link follows a full stop with a space, otherwise a middle dot. The small-capitals
  label is tracked at 0.08em, as all 100 renders draw it.
- Rows for Watchlist and Portfolio (K3, K4, K7, K8): `TickerRow subTone` keeps a holding's value in
  ink at 16px and tones the line under it at 14px ("+0.6% today"). `factsJoin="space"` joins the second
  line by spaces as the Watchlist render does, and `factsTag` ends it with a tag; Saved keeps the
  middle dot, the default. A figure that moved is semibold, as the renders draw .up and .down.
  `OpeningRow icon` puts a tile before the name and `chevron="right"` draws Portfolio's right mark,
  turned down while open; Updates keeps the down mark. Rows given the same `openGroup` open one at a
  time (the details element's own `name`, so no script runs), as a list of questions does. The closed
  second line is cut at two lines; `secondWraps` shows all of it, only for Lyra's read on Updates,
  where the line is the read itself. `TextField compact` is the 44px add-row box
  with what is typed in semibold, `hideLabel` keeps the label for screen readers only, `below`
  anchors a suggestion list under the box, and `input` passes the list's keys and ARIA through.
- The token pass (15 Dec, against all 100 renders): `rounded-panel` and `rounded-cell` are the
  renders' 14px and 10px, the same as `rounded-card` and `rounded-control` (either name works; new
  kit code uses card and control). `TickerLogo drawn` rounds a logo at 0.28 of its size (10px at
  36px, 8px at Home's 28px movers): the kit's rows pass it, and a screen matched to its render passes
  it too; without it a logo keeps its old corner, which keeps the landing page as it is. The score
  chip is 8px and a segment 7px inside a 4px-padded control. The Research tile is `pending-tint`
  and the trouble notice `negative-tint`; light `blue-tint` is the renders' `#e3ecff`. `ink-3`
  stays darker than drawn, for 4.5:1 on the tints, and light `blue` stays `#2563eb`: the landing
  page's version dot reads it. Home's mover move is 14px, not the drawn 16: at 16 a symbol beside "+12.3%" is cut
  at 375px wide.
- Rows that open (15 Dec, from the Watchlist and Portfolio renders): a `TickerRow` given `opened` or
  `bell` is the renders' row. A tap anywhere on it opens `opened` underneath, in the ground-coloured
  box, from a button laid over the row ("MSFT details" to a screen reader, no word on the row); only
  the ticker stays a link to the name page, and the bell (`AlertBell`) sits at the head's right edge
  outside it. Anything else that acts inside the row sits above the row's button (`relative z-10`).
  A score chip is drawn top right but read after the second line and the level. The `below` slot
  brings its own space: `LevelBar short` has the render's 10px, a tag line under a holding `mt-[6px]`.
  Fill the opened box with `KeyValueLine` (label muted, value bold), a line of words and `RowActions`
  (`TextAction`s 20px apart, drawn 28px high with 44px targets; lines that wrap stand 16px apart, so
  no two targets overlap). Remove is `danger`, in
  `negative-soft`: the drawn `#dc2626` is 4.4:1 on the ground colour at 14px.
- `TickRow`: a box to tick beside a name (portfolio-import.html, each name a file found). A 24px box
  on a 4px corner, blue with a white tick when on; the whole row is the target. A real checkbox.
  A setting that is on or off is `SwitchRow`, not this.
- `FileDrop`: the dashed box that takes a file, by a tap or a drop. It checks nothing itself: what
  was wrong with a file goes in a `Notice` under it.
  `accept` only narrows the picker: a dropped file is not held to it, so the caller checks the kind
  of every file it is handed. The hint is read aloud after the box's name.
- `DoneLine`: the green line that says something was done, with Undo at its end while it can still
  be undone; `quiet` once it has been. One line, not a card.
- `EndsLine`: the two ends of a scale in words, as learn-topic.html draws RSI ("Below 30 oversold" left,
  "Above 70 overbought" right), both bold ink at 14px, no bar. It brings no padding: under an idea in a
  card it takes `px-[16px] pb-[12px] pt-[4px]`. A label and its value is `KeyValueLine`, not this.
- The alert bell opens the screen's alert sheet, so it is a button with `aria-haspopup="dialog"` and a
  label that carries the state ("Alerts on for NVDA"): filled blue when on, a grey outline when off,
  drawn with the renders' own bell. `AlertsLine` is the line under a list's headline ("Alerts on for
  3 of 4" ... "Alert me on all"); without an action it is the one line Solo shows.
- `ScoreChip word="inside"` puts "Watch" or "Strong" inside the chip, as the Watchlist render draws
  it; `word` alone keeps it beside the chip, as Home draws it. The chip is 28px high, as drawn.
- The words inside an `AnswerCard` go through `RichText` (`src/components/chat/RichText.tsx`), laid out
  by `answerShape` (`src/lib/ai/answer-shape.ts`): the main point in bold, then up to three short parts,
  each under a label with one emoji, and when the figures were read small at the foot. The emoji are the
  Telegram messages' own, for the same things; a new subject takes its emoji from there first. Only a
  label carries one, hidden from screen readers. A short answer and a refusal carry none. It only
  arranges: apart from the label, no word or figure is added or changed.
- `SwitchRow` is the renders' .srow: the name 16px semibold, the muted line wrapping where it must. `icon`
  puts a 36px tile first, as the alerts sheet's "Send to" rows; `action` puts a word ("Connect")
  where the switch goes.
- `WhoCard` is the top card of the Account pages (account-hub.html): the reader's icon in a 56px
  circle, the name 20px bold, one muted line under it. On Profile, `action` ("Change icon") takes the
  name's place and the form follows as `children`. The icon is 14px because that is what the
  approved render paints: its `.av` asks for 28px, but its `.who span` rule wins.
- Ask's answers (15 Dec, from ask.html, ai-next-step-chips.html, ai-confirm-card.html): `AnswerCard`
  holds the words, then the names as `TickerRow`s (from the scan, never typed by the model), then the
  chart: a `GroupLabel` caption over a `LineChart`, and under it a 12px line on how it was worked out
  ("Each day's close to Fri 18 Dec, scored by today's rules."): it is not a record of what Lyra said then.
  `note` is code's quiet line under the rows on the names that got none, with their scores ("Then NVDA
  41 and MU 35."). A name is said once: a list in the words that only repeats the rows is left out,
  and goes back whole with the next question. `sample` puts the Sample data tag first. Row lines run
  to the card's edges, as drawn. The question stands alone above it: a tap on it opens Save question
  and New chat. `NextSteps` tints by kind: Ask blue with a spark, Do amber with the icon of where it
  goes (it opens the confirm card), Go green with that page's icon (a link). The caller picks at most
  three, in the order Ask, Ask or Do, Go. `TickerHead` heads the confirm card: logo, symbol, company ·
  industry, the score with its word inside, no link.
- `LineChart` is the renders' bare line, no axes: 96px, blue and 2.5px for Ask; `height={120}
  tone="range"` for the ticker page's price card, green when the range ends up and red when down,
  2px, with a dashed line-strong line at `level`. Its `label` is the words a screen reader hears,
  built by the caller from the same numbers. The line keeps its width however wide the card is.
- Pictures for visual standard v3 live in `ScreenKitCharts.tsx` (portfolio-v3.html, home-v3.html). A
  holding takes one of the eight series colours (`series-1` to `series-8`) and keeps it on every
  picture: build one map with `seriesSlots(names)` from every holding, in an order that does not
  change between screens, and hand its slots to each piece. Six names take a colour by default and
  the rest are "Other" in grey. A series colour is an identity, never a status, and never carries a
  name alone: the name is always printed beside it.
- `LinesChart`: several named lines against a dashed index on ONE scale, each a change from the
  period's start. 176px, gridlines with their figures down the right, days along the foot, a dot
  where each line ends. Never a second axis. Put `ChartKeys` under it: a dot, the name in bold ink,
  its figure. Every list ends on the same last day: a shorter one started later and is drawn up
  against the right edge. `LineChart` stays the bare single line. `pins` are marks on the lines: a `kind` for a buy or a
  sale, or a `number` that leads its row in a list under the chart. `inColumns` puts each day at the middle of its column,
  for a line under a `ColumnsChart` of the same days.
- `MoveBars`: up and down bars from one line ("What moved your portfolio today", "Biggest moves"),
  green right and red left, the figure at the row's end. The name has 84px: pass the symbol. The caller orders the rows and formats
  each figure. `whole` wraps a name and never cuts it, for one that holds a figure ("Bear -12.5%").
- `ColumnsChart` (`src/components/ScreenKitColumns.tsx`, goal-teach-b-v3.html, the founder's yes, 25 Dec 2026): upright
  columns on one scale, for something that builds year by year, a spread of years, or a few names against a limit. A
  gain stands on nought and a fall hangs from it; `over` stands a second part on the first. A figure over a column for
  five or fewer, up to 20 columns without. `level` is a dashed limit across, and what is over it turns amber. `tip` is
  dark words on one column: an average along the foot is a column, never a line across. `ColumnKeys` under it says
  what each colour means. `label` carries the figures. A figure that is not known leaves its place empty.
  For days beside their usual (holding-bad-press-v4-pictures.html, 27 Dec 2026): `soft` is the first blue at half
  strength, for the ordinary days; `unread` on a day with no value is a grey band the plot's height, never a short bar; a
  `level` with `inKey` has its name in `ColumnKeys` (tone `level`), where 30 columns leave no room for it on the chart.
  `shade` in `ColumnKeys` is a soft square, for days shaded behind a line.
- `SplitBar`: one 8px bar in named parts. A book by holding takes each holding's colour; health
  checks take `positive` for a pass and `off`, a hollow part, for one that did not pass. A part
  that did not pass differs by shape, never by red (the founder, 24 Dec 2026). A list cut by a plain fact with no side
  to it takes `ink` for the part it is about and `rest` for the others ("Ranked", "Not ranked"), and `ChartKeys` takes
  the same two words as its slots (explore-emerging-winners-v3.html).
  `size` is for a card whose picture is the bar itself: `tall` is 32px high, `upright` is 72px wide with its first
  part at the top and fills its parent, so the screen gives it a height (portfolio-move-together-v3.html).
- Home's pictures (home-v3.html), same file. `AgainstIndexChart`: your line in ink against the
  dashed index, the space between washed green where you are ahead and red where you are behind;
  the wash breaks at a day with no figure, as the lines do.
  `MarketTiles`: markets two across, each its region, under it what the figure is with the move
  beside that, then a small line across the tile only where there is a real series; a tile opens a
  page (`href`) or the rest of its region in place (`onOpen`). A tile takes a `day` ("Fri") only
  where its figure is from another day than the card's second line says; the move's colour is that
  day's, the line's colour is the span's, so the two can differ. `ChartOutline` and `TilesOutline`:
  the grey shapes those two leave while they load, the same height, silent. `Spark`: the small line
  itself, 44 by 24 in a row (`TickerRow spark`, dropped under 360px wide) or across a tile; green
  when it ends up, red when it ends down, with a faint dashed line at the level it started; it says
  nothing aloud, the figure does. Rule 16 (the founder, 24 Dec 2026): every chart shows its time. A
  full chart sits under a span switch and passes its dates as `days`; a card of small lines names
  their two days once in its second line (`lineSpanWords`: "24 Nov to Wed 23 Dec"), never only a length
  ("30 days"), and gives every line the same span. Where they start on different days, as holdings do,
  each has its own two days under it: `LineDays`, or `days` on a `HoldingTiles` tile. Pass the days of the
  first and last figure drawn, not the days asked for. `ChartKeys` with `slot="index"` says once what the
  dashed line is ("Price you paid"); give no dot for the price itself where each line has its own colour.
  Small lines in one card share one scale (the founder's yes, 25 Dec 2026), so +20% is drawn ten times as
  tall as +2%. `HoldingTiles` does it itself and names the scale under the tiles. In rows, turn the closes into percent
  with `percentFromStart`, pass `oneScale(lines)` to each `Spark` as `range`, and print the ends once with
  `lineRangeWords`, in a row that is there before the lines are read. A line on its own keeps its own height. `MarketTiles` still draws each line to its own height.
  Lines the server is still reading reach a list as a promise: `useScanLines` (`src/components/radar/useScanLines.ts`) gives none
  until they arrive, so the list opens at once. `ListCard sub` takes a node for words that leave a narrow screen with
  their lines, as Settings and Plan a trade do under 360px.
  Where a tile's figures come before its line, `reading` on a `HoldingTiles` tile keeps the line's room in grey.
  `ThemeMap`: one block a theme, its area by how many names Lyra scans in it, pale under 1% and
  solid from 1%. `tall` is 288px high, for blocks that open a page: at 120 the smallest cannot be
  pressed on a 320 phone. A tall map of up to twelve themes keeps every block wide enough for its name and
  high enough to press, and a bigger one always holds more: where the true sizes do not allow both, they
  are brought closer together just far enough. From seven themes the blocks are in rows. A name of two words takes
  two lines where its block is high enough, and a long word that is wider than its block breaks with a hyphen
  ("Semicon-ductors"): add a new theme's long word to `LONG_WORD`. `href` opens a page;
  `onPress` makes the block a button, for a map that chooses what the same page shows. Here green and red do mean a rise and a fall, and every piece prints the figure.
- The parts of the chart sheet (kit-charts-lyra-draw-1-v3.html, the founder's yes, 25 Dec 2026). The seven charts
  on it are not kit pieces yet: each comes with the screen that uses it.
  `PixelChart` (`src/components/ScreenKitPixels.tsx`): the frame for a chart with words or dots among its marks. It
  hands the drawing its width in pixels, so nothing is stretched and 12px words stay 12px.
  `PriceChart` (`src/components/ScreenKitPrice.tsx`): a price line with its prices at the right and any number of the
  reader's levels dashed across it. Work the gridlines out from the closes and the levels together
  (`priceMarks`). Draw only the levels that are switched on. A level given a `name` ("+5%", "Added", 8 letters at
  most) has it in the margin at its line; without one, the rows under the chart name it. `alerts` shades the prices
  an alert covers, so the reader sees the line enter it: say "You hear when the line enters a shaded part" above the
  chart. `event` marks the one day a page is about, a dot on the first close on or after it with the true day beside it
  (explore-findings-v3.html): leave it out for a day outside the span shown, and say the day in `label`. With a `kind` it is
  that shape in place of the dot (explore-flows-v3.html rings the day an insider bought): leave that day out of `pins`.
  `buys` marks each purchase on the line with the kit's buy shape (practice-calculators-b-v3.html,
  dollar-cost averaging): name the shape in a key under the chart. `LineChart` stays the small line with one level.
  For one holding (portfolio-holding-v3.html, 27 Dec 2026) `PriceChart` also takes: `slot`, the colour that name has
  elsewhere on the page, or `own` for ink where the line is one company's own and no other is drawn; `against`, the one
  price it is measured from, dashed as a level is, with the space between washed green above and red below, never with
  `alerts`; `pins`, a mark on a day, each kind named in the key under the chart. Say how many have no room, as a pin
  too close to another is left out. `tall` is 112 or 176, and with none it is the 200px it was. The line is green or
  red only when it has no `slot`.
  `CompareTable tight`: columns no wider than their figures, so four time spans show at once at 320.
  `CompareTable tinted`: a green or red cell with the figure in ink, for New or lasting. Only for a price that rose
  or fell, and every figure keeps its sign: the tint says which way, never how far, and never buy or sell.
  `TickerRow picked` and `PlainRow picked`: the row whose view is open, tinted blue to the card's edges. One a
  list, at every width: on a phone the sheet opens at half height with the list still in view.
  `PlainRow secondStrong`: the second line in ink and semibold, for the one row whose second line is the reader's
  only warning ("Stop US$140: not checked"). Never red, which is a fall.
  `PayoffChart` (`src/components/ScreenKitShaded.tsx`, kit-charts-payoff-and-band-lyra-draw-7-v3.html, 25 Dec 2026):
  what a trade makes or loses at each price a share could end on. Give it the line's corners; it works out the
  break-even itself. Use it when the result depends on where a price ends, never for a price over time.
  `BandChart` (same file): a price inside a shaded band, for how far it usually strays. Never call the band a limit: a
  price can leave it and stay out. `ChartKeys` under it names the price (`own`) and the band (slot 0).
  `MoneyPairChart`, `PairFigures`, `PairBars`, `PairRows` and `PairKeys` (`src/components/ScreenKitPair.tsx`,
  index-fund-or-stocks-b-v3.html, 26 Dec 2026): one amount of money put two ways, yours in solid ink and the other
  hollow or dashed. Tell `PairFigures` which is `drawn` under it, so its marks match. Use them where the page takes neither side: no green or red, both figures one size, rows by the
  amount put in. `AgainstIndexChart` with its wash stays for a card that is about being ahead or behind.
  `Trail` (`ScreenKitForms.tsx`): the names a reader came through, each a way back, the last where they are.
  From three names it starts with a back arrow, one step back.
  In a `Sheet`, rows go in a plain `ul`, and a chart goes in as it is: neither has sides of its own, so they
  line up with the sheet's title. Never a `ListCard` in a `Sheet`: its sides would be added to the sheet's.
- Portfolio's pictures (portfolio-v3.html), same file. Marks on your line: `AgainstIndexChart pins`,
  each on the day it happened, told apart by shape and never by colour (a triangle up for a buy,
  down for a sale, a dot for a dividend, a diamond for results day, a ring for insider buying);
  `PinKeys` under the chart names the shapes it shows, and with `words` counts them ("87 bought", "18 sold"), in the
  order they are given. An insider's sale takes the sold triangle, never on a chart that also marks the reader's own
  buys and sales. With `onPin` a mark is a 44px button named
  by its words and the open one shows them above it; the caller keeps which is open and thins marks
  that would sit closer than 44px. The open words are held to the room the plot has on that side,
  so a long line wraps inside the card at 320 wide. `withRoom` (`src/lib/line-marks.ts`) does the thinning, first in
  the list wins, and the card says how many have no mark. The Trade log marks its trades the same way
  (`trades/trade-lines.ts`). In its rows a line runs from the trade's day to the latest close, for a share bought and
  still in the log: a sold or undone trade has none, and no room is kept for one. `HoldingTiles`: a small chart a holding, two
  across, its line in the colour that holding keeps everywhere (`Spark slot`; without one, green or red by its own direction), with its return,
  price and today's move; a symbol given twice gets two tiles. `SeriesTiles` (`ScreenKitSeriesTiles.tsx`)
  is the same tile for a thing with no logo, in two shapes. A price, as explore-commodities-v3.html draws
  gold and crude oil: the name with the change over the line beside it, the line, then the price with the
  newest move; the price lines share one scale, named once. A figure that is not a price, as
  explore-economy-v3.html draws the cash rate: the name, the `figure`, a grey line (`plain`, also on
  `Spark`) on its own scale, then a few quiet words; one that was not read has no line, and is a link only
  where its page still has something to say. `note` takes a list where a tile has more than one thing to add
  ("Year to Oct", then "Read 25 Dec"): each goes on a line of its own, none has a full stop, and what every
  tile in the card would repeat is said once by a notice over them. `prefetch={false}` waits for the tap.
  `reading` is for a figure still being asked for: grey shapes hold the figure's room and the line's, so the tile
  keeps its height. Its name, its note and its link are there from the start, and the link must be the same element when
  the figure arrives, so keep the list outside any Suspense and change only the figures.
  `picked` marks the tile whose chart shows beside the list, as a link or as a button: blue from 1280, and
  `aria-current` for a screen reader, so the page passes it only where the chart really is beside the list.
  `onOpen` makes the tile a button that opens its chart in place. A theme, as explore-themes-v3.html draws one, is a
  figure tile with an `icon`, a `figureTone` where the figure is itself a move, and a `noteSlot`: a dot before the
  last words in a colour a `ChartKeys` over the tiles names. `reading` holds the room of a figure and a line that are
  still being read. Build no second tile.
  `DatesLine`: dates along one line, a
  dot each in its holding's colour, months under it; it shows WHEN only, so `ChartKeys` under it
  says which, what day and how much; two dates on one spot stack, the later one a dot up. A dot can be
  `positive`, `negative` or `rest` instead, for what rose or fell since its date or has no price. With `none` the
  empty line stays, where none is the answer. A row ties itself to its dot with `slot` on a reason or a `Tag`,
  or with `slot` on `TickerRow` or `PlainRow`, which starts the second line with it ("Earnings · Adobe"). A reason or a
  `Tag` takes an `icon` there instead, for a thing known by one elsewhere: a theme's, from `themes/theme-icons.ts`.
  For days that stand for themselves (explore-briefing-v3.html, a week of editions) the slot is a `DayMark`: `now` blue,
  `ink` dark, `off` hollow and never red, the same three in `ChartKeys`. `own` is full ink, for a date that
  belongs to no holding. Two kinds of thing that are not holdings take `slot="own"`, a filled ink dot, and `slot="ring"`,
  an ink ring, on the line and in its keys (the week on Messages: alerts and scheduled reads). A dot with `onOpen` is a button named by
  its `openLabel`, 44px or halfway to the next one that opens, and the line is then a group, not a picture. Only for
  days that each stand alone, never dates that pile up, and each day keeps a full-width row as well. A hollow dot says
  nothing aloud, so `label` names those days. Leave the line out where a day may not have been read.
  A date with a `pin` is
  that shape in place of a dot, and `PinKeys` names it (explore-flows-v3.html, the days insiders bought and sold): one
  mark a day, never a pile, with "One mark for each day" beside the count. A date has a `slot` or a `pin`, never both.
  `CheckDots`: a dot a check, filled for a pass and hollow for one that did not, never red, and
  nothing at all for a count that is not a number. The money map is `ThemeMap` with a
  block a holding and `weight` the money held. A mark can carry a `number` in place of a kind
  (ticker-v3.html, What is new): a numbered ink dot on the line, and `NumberDot` puts the same dot
  at the start of its row so a reader can match the two.
- For figures side by side use `StatTiles`, not the older `phone/StatTile`, which only the gallery draws.
  It (21 Dec, practice-paper-bot.html, practice-simulation.html, economy-chart-pack.html) puts
  two or three figures side by side, each in its own card: a 12px label, the figure at 20px, at most
  one 12px line under it. Green and red only for a gain or a loss. Widths are equal while the figures
  fit; a figure never splits or shrinks, so past that the last tile takes a row of its own.
- The practice account (27 Dec, practice-paper-bot-b-v3.html) draws its worth with `AgainstIndexChart`: the
  money it started with is the dashed line, so the space over it is green and under it red. The line is
  worked out from the saved trades and daily closes (`src/lib/trading/account-line.ts`) and ends on the worth
  printed over it. One price, split or rate that was not read draws no line, and the card names the share.
  The figures beside the line have 54px: `scaleMoney` prints the worth where that is short ("US$101k") and
  the change where it is not ("+US$500").
- A pretend short (27 Dec, practice-account-orders-v3-b.html) says "No limit" to the loss before the button and on
  its own screen. Its gains and losses by price are a `ColumnsChart`, a loss past the money it was set against is two
  `RangeBar`s on one scale, and the line from the sale to the price it closes itself at is `ShortTrack`, whose
  right end is dashed because it has no end. A share's row says "owed", never "held".
- Feedback (21 Dec, feedback.html): `FlowSteps` shows how something works as pictures. Each step is a
  44px round icon, a few words, and the reader's words in a bubble (`says`) or a `picture`. It runs down
  the card, or across it once the card itself is 35rem wide (525px), so a sheet on a laptop keeps it down.
  `short` is a row of three or four icons with 12px words, for a small card. A step that is not true
  yet is left out.
- `IssueCard` is the exact post before it goes to GitHub: pass the text the server will post. Words show
  as typed, stop at 240px and scroll inside. It makes no claim about how GitHub styles them.
- `GitHubMark` goes wherever the kit takes an icon. It is never tinted: `IconTile` gives it a tile in
  the text colour, whatever the group. It takes the colour of the words around it, so keep it out of a
  coloured link or chip.
- `TextArea` is `TextField` for more than one line: at least 96px, growing with the words to 240px.
- A plain `TickerRow` (no second line) carries the line between rows on its `li`. Until 15 Dec it sat
  on the row's only child, where `last:` always matched, so Updates and Home lists drew no lines.
- `ChoiceList` is one choice from a short list, on the browser's own radio buttons (checkboxes with
  `multiple`), so arrow keys move between them; each is named by its name and described by its muted
  line. `mark="tag"` tags the chosen one "On" on 52px rows (the Voice sheet); `mark="check"` puts a
  blue check on 44px lines with no rules (the radar's Sort by, the Calendar's Show); `mark="pick"` is
  setup's answer list: 56px rows, optional tile, a round mark (square with `multiple`) and the chosen
  row in blue tint. `tag` and `pick` rows carry their own 16px sides. `StaticChips` draws settings as
  on chips that are plain text (Notifications' move sizes): the drawn look, with nothing to tap.
- The beginner walkthrough (15 Dec, learn-lesson.html): `LessonDots` under the header (8px dots, the
  current card a 22px blue bar); `LessonCard` with a small label, the one big line at 20px, an optional
  picture and up to three 16px lines; `LessonAnswers` sit on the page under the question, not
  in a card (learn-lesson-v3.html, 25 Dec): real radio buttons, each its own 60px box, 8px apart; a tap
  turns that box blue, shows its why (12px, ink-2: ink-3 is too faint on the blue tint) and tags the
  right one "Yes", even after a wrong tap; no red and no score. `WinCard` ends a lesson: an 84px green medal that pops in once (still under reduced
  motion), "Lesson done", one line, then the track ("Managing emotions · 3 of 5") over its bar.
- A picture-first lesson (25 Dec, learn-lesson-visuals-1-9-c-v3.html): one card holds the picture, one headline, under 60
  words the picture cannot say, and a "Try it" row to a screen that exists; the line that says it is made up sits under
  the card. `MarkedChart` (`src/components/ScreenKitMarked.tsx`) draws a made-up shape with its parts named on it: at most
  three labels, one shaded part, no scale down the side. Words about a point take its real value, with `side` to go over
  or under it. Real figures need a scale, so they never use it. `RangeBar`
  takes `positive` and `negative` fills, and `bare` when several bars share one key. Its `ink` fill is a plain reading
  with no side to it, with the reading in words over its right end through `head` (explore-emerging-winners-v3.html). An idea no chart can show is a
  `sketch` in the lesson's entry, drawn by `LessonSketch`: lessons only. A short list under the reading is the entry's
  `rows`: one under another when each has a small picture (`art`), two across when it is words alone.
- Check yourself answered with pictures (25 Dec, learn-lessons-new-instruments-b-v3.html): `LessonPictureAnswers`
  (`src/components/education/LessonPictureAnswers.tsx`), lessons only. Two ways, from the question's own data. Pick a
  picture: three tiles side by side, 88px or more tall, each a small shape with no words and a letter or a few words
  under it. Tap on the picture: a see-through dashed ring, 44px, with a dot at the exact point, and a row under the
  picture for an answer with no point. Ring centres sit at least 48px apart at 320. A tap leaves a tick or a cross and
  the ring stays see-through; the reply card says "Right" or "Not this one" and why. The right tap ticks the lesson.
- Learn home and a track (20 Dec, learn-home.html): `PlainRow progress` draws the share done (0 to 1)
  as an 8px round bar in the well under the second line, which says it in words ("2 of 5 lessons"),
  so the bar is not read out. `PlainRow tag` ends a row in a `Tag` in place of the arrow ("Done"
  `good`, "Next" `info`). `PlainRow number` puts a lesson's number in a 36px round tile, bold 14px,
  in place of the icon tile (the row is then 52px with a 16px name). `LessonJourney` is the Today
  card's picture: one node per lesson along a drawn line, a green tick for done, the next lesson blue
  with its number and a gentle pulse and named beside it, the rest white with their number. It moves
  only under `motion-safe`, so reduced motion shows the still frame, and it reads as words ("two
  lessons done, lesson three is next, two to come").
- One track open (21 Dec, learn-home.html): `LessonCard progress` (0 to 1) draws the track's bar 10px
  under the line, 8px and round, the well with the blue fill, inside the card's 16px; the label says
  the count in words ("Track · 2 of 5 done"), so the bar is not read. `ChipLinks` is the "Topics in
  this track" card: the title in the label look, then `LinkChips` 8px under it, 16px in from the
  sides and 12px off the foot, each chip a link that does not prefetch.
- Pages outside the app shell (legal-page.html, support.html, transparency, onboarding): `BrandBar`
  is the 32px mark and a plain "Lyra" at 16px bold in ink, 10px by 16px inside, a line under it.
  Not `BrandLogo showWordmark`: its gradient word is a second gradient on the screen. Pass
  `href={null}` where leaving would lose the reader's place. `PageHeader backFallback="/welcome"`
  goes back when the page before is a Lyra page and to the given page when it is not (opened from a
  message, another site or a new tab); `useBackOr` is the same for a Back outside the header.
- The parts from the design reviews (25 Dec 2026). `RiskCard` (`ScreenKitCards.tsx`): "What could go wrong", on the
  first view of a screen that shows a price, a holding or an idea. Up to three stored facts, each with its source or
  the reader's own limit under it. Never how far a price could move, which nothing stored says, and never "no risks":
  with no facts it is not drawn, and where they could not be read, pass one that says so.
  `RsiReading` (`ScreenKitLevel.tsx`): one RSI reading on its line from 0 to 100, 30 and 70 marked.
  `StepStrip` (`ScreenKitForms.tsx`): how far a run has got, a part a step. `stopped` turns the next step red and says
  "Stopped at 3 of 6". `NewsTag` (`ScreenKit.tsx`): "News 3x usual" with the usual week and this one as two bars, from
  3 times and 5 stories. The red step and the news tag come from drawings the founder has not said yes to yet
  (learn-model-lab-failed-run-v3, news-against-usual-v3): no screen uses either until that yes.
  The empty part of a bar is `bg-track`, never `bg-well`: in dark the well is all but the card's own colour.
- Setup's `StepHeader` (onboarding.html): back, a 6px bar with "1 of 8" under it, a quiet Skip. The
  page gives it its 10px 16px space. Setup's answers are `ChoiceList mark="pick"` in a card.
- `ListCard title="Your book"` draws a card's own title inside it, 16px at weight 650, 12px above and
  4px below, 16px in, with no line before the first row (ticker.html). `titleLook="label"` draws a
  settings section's name the same way in the small capitals (account-notifications.html "Send to").
  Where a render draws the name inside the card, use this, not `GroupLabel` above it.
- `HeadlineRow` is ticker.html's news row: a 16px title to two lines at line height 1.3, the source
  and age in 12px ink-3, a 16px ink-3 chevron when it opens the story, 8px above and below, the line
  on the row.
- `ScoreMeter` sits under the big score (ticker.html): an 8px `bg-track` filled to the score in its band's
  colour (amber Watch as drawn, green Strong, grey below the watch line) and a 2px ink-2 tick at the
  strong line, with the render's 12px above and 6px below. Keep "Strong setups start at 75" in words
  under it.
- `TradeBar` (`src/components/ScreenKitTracks.tsx`, practice-track-record-did-it-pay-v3.html, the founder's yes, 25 Dec
  2026): one finished or running trade on an 8px track, red from the stop to the price paid, green on to the target, an
  ink line at the price now or the sale. It stands with only a stop or only a target. Before the buy, use `PlanLine`.
- A rule as a band (27 Dec, practice-strategy-lab-b-v3.html): `BandBar` (`src/components/ScreenKitPlan.tsx`) draws
  what a rule allows as a band on its scale, with an ink mark where each name sits and what sits in it over the
  right end ("ADBE 41", "6 names", "No names"). One `RangeKey` under several says what a mark is. The scale is
  wide enough for every name, so no mark is moved to fit (`src/components/strategy/rule-bands.ts`). A rule that
  is only a direction keeps its words and gains a small line; a count for each of several things is a bar as
  long as its share of the largest, and the row it sits in opens that thing.
- `StepScale` (`src/components/ScreenKitTracks.tsx`, desk-twin-b-v3.html): a scale of named steps with two marks,
  what was said in grey and what is done in ink, and the gap between them filled: amber when it runs past what
  was said, blue when it stops short, nothing on one step. `fill={false}` keeps the marks for a read too early to
  call. Under it, a `TrackKey` for each mark: `quiet` is the grey one, and `figure` is the step it stands at.
- `ProgressTrack` (same file): how far along something is, blue on an 8px track with a 2px tick at each day that
  matters. It has no words, so print "Day 2 of 60" beside it, and one `TrackKey` ("Days 5, 20") under the last bar.
  `tone="accent"` in a Practice card. A score takes `ScoreMeter`.
- `LevelGap` (same file, portfolio-holding-v3.html, 27 Dec 2026): how far a price is from the reader's own level, with
  both prices under their own ends. Never green or red: above a level is not good and below it is not bad. The bar
  says where the price stands, so the row over it does not say it again. A range has two ends, so it stays in words.
- `useRowOpen()` (`src/components/ScreenKitOpen.tsx`): whether the row a piece sits in is open, true outside a row. A
  chart under a row in a long list asks for its prices when its own row is opened, and keeps them when it is closed.
- `ClockBar` (`src/components/ScreenKitDay.tsx`, account-schedule-v3.html): one day from midnight to midnight on an 8px
  track, the quiet hours in grey and a 2px ink mark at each time something is sent. `ClockHours` is the line of hours under
  it and `QuietDot` starts the words that name the grey part. The bar is silent, so the page says the times. Account
  and Message times.
- `TapLine` (`src/components/TapLine.tsx`): the line between pages. 3px, `blue-info`, whole width along the top. It waits
  a tenth of a second, pulses twice as the grey outlines do, and is still under reduced motion. Never a bar that fills: a
  blue bar that fills is `ProgressTrack`, and nothing is measured here.
- `OfferCard` draws home.html's offer in pixels (the 15px root makes rem sizes miss): 16px inside,
  12px between, a 16px title at 650 and a 14px line beside the icon at the top. `large` is
  telegram-connect.html's head (20px bold, icon centred, line 2px lower, X in ink-3). `preview` sits
  between the words and the button; for the drawn sample pass `MessagePreview` (the well, a white
  bubble, 14px words that keep the line breaks given, with "Example" printed over it). An `action` that runs something
  takes `disabled` while it runs. Leave out `action` for a card that only says something ("Telegram is unavailable here"), and `icon` where the preview is the picture.
- `StatusCard` says what is on, as telegram-connect-v3.html draws it (frames 3, 20 and 26): the icon, a 16px title at
  650 and a 14px line, a `tag` at the right ("On"; leave it out while muted), a row for each thing with its value as a
  word, and a quiet Manage at the foot. `note` is a `Notice` under the head for what went wrong lately. The screen's
  own controls go in as `children`, under the rows.
- A settings list (account-notifications-b-v3.html): one line a setting, 52px, the name at the left at 16px semibold, a thin
  line between rows, no tile, no pill and no button in a row. On or off is `SwitchRow`; anything else is `SettingRow`
  (`src/components/notifications/SettingRow.tsx`), with what it is set to in quiet words and an arrow. A company's row has
  its own logo (`ChannelLogo`), never an emoji. `SwitchRow quiet` is on with nothing sent just now, and its second line
  says why; `SwitchRow needs` cannot be turned on here yet, says why, and stays in reach of the keyboard.
- `MoveScale` (`src/components/ScreenKitMoves.tsx`, account-notifications-b-v3.html): the price moves that send an alert, on
  one line from the price they start at. Hand it the signed list the alerts use: red dots for falls, green for rises,
  each in its true place, and `start` names the tick in the middle. Only the two ends are named, so the row over it says
  the sizes with `moveSizes`. Days in order take `DatesLine`.
- The source link is blue, as drawn, and keeps its underline: the blue and the grey line around it
  are the same lightness, so colour alone would not mark it as a link (WCAG 1.4.1).
- A class passed to `Action` that fights the kit's own (`px-3` against its `px-[16px]`) has no
  dependable winner in the stylesheet. Leave padding and size to the kit.
- A name on the connections map (`findings/NameMap.tsx`) is a tag drawn in the map: the tag's round shape at 12px
  semibold, in its kind's colour (`nodeTag` in `findings/graph.ts`): company blue, theme violet, bottleneck teal, and
  plain with a ring for the rest. Amber stays a caution and green stays good, so no kind takes either. The chosen name has
  a 2px blue ring, and a tag never lets a line show through. `KindDot` is the same colour as a dot, for the key under the
  map and the start of a link's row. The tap area is the name's whole cell, 44px or more.
- Not built yet: the bottom bar, option card, step progress and Lyra's answer bubble are drawn in
  the mockup `kit.html` and have no component.

**Builder talk stays off the screen.** Where data is stored, how it is computed and what this build
does not do never sit in the body of a screen: they go behind the how-it-works link. The same script
counts them, with its own shrinking list (`tests/builder-talk.json`).

## Panels and cells

- **PanelCard**: `.terminal-panel rounded-panel` + `border-line-strong` when emphasis is needed;
  `.terminal-panel-soft` for secondary cards. Title row: `text-ink-title` + optional status pill
  right-aligned. Never nest PanelCards more than one level.
- **StatCell**: `rounded-cell bg-well` label (`text-ink-3`, 11px uppercase tracking) over value
  (`text-ink`, tabular-nums). Grids of 2-4; queued/absent value renders "-", never a fake 0.
- **StatsStrip**: darker inset card of 4 StatCells summarising a run/list.

## Chips and pills

- **ChoiceChip** (single-select rows like Archetype/Vertical): active = filled `bg-accent-tint
  text-accent border-accent-border`; inactive = `border-line text-ink-2`.
- **StatusPill**: semantic only - `positive` (available/verified/live), `accent` (limited/
  caution), `pending` (queued/count), `negative` (blocked/risk). Icon + label, never colour alone.
- **TagPill**: muted metadata (theme, cap tier, country) - `border-line text-ink-3`, tiny.

## Actions

- **GradientCTA**: `--lyra-cta-gradient`, white bold label, arrow icon; ONE per view; muted
  caption underneath stating what the action uses ("This run will use the latest data...").
- **Primary/ghost buttons**: primary = `bg-blue` (or pending-violet in candidate contexts);
  ghost = `border-line text-ink-2 hover:bg-panel`. Disabled = dim + tooltip, never hidden.

## Progress and results

- **Stepper** (live execution): completed = `positive` ring + check + elapsed; running = pulsing
  `blue-focus` ring; queued = `line-hair` circle + "Queued". Per-stage metric right-aligned.
- **CandidateCard**: rank chip + monogram + ticker/name; expanded rank-1 gets a `pending`-tinted
  border glow; stat trio (probability large, percentile, confidence); domain chips; risk row
  (warning icon + severity in `accent`); action rows per Actions above.
- **Empty/insufficient states**: say "not enough evidence" / "no data yet" in `text-ink-3` -
  never a fake number, never a bare blank. Loading = skeleton blocks, not spinners.
- **A card that waits on a read holds still.** It is one height from the first drawing, in every state,
  and says in words what it is reading. Put its body in `KeptRoom` (`ScreenKitCards.tsx`): `shape` is the
  card at its fullest, laid out but never seen, and `reading` is the line shown while it waits. Never type
  a height in by hand: words wrap differently at 320 and in a larger text size. Decide whether the card is
  there at all before the first drawing, and with nothing to say, say so rather than take the card away.
  A shape of one line is too short to wait in: the words and the grey block need 26px.
  `tests/e2e/holds-still.ts` fails a card on Home that moves what is under it.

## Moving tapes (`src/components/Tape.tsx`)

- `Tape` is the only moving strip: Home's Markets, News and Australia (`HomeTape`) and Insight's strip.
- One speed for all of them, `TAPE_SPEED` in `src/lib/tape.ts`: 45 pixels a second. A loop's time comes from
  its measured width, so more content takes longer and never goes faster. Never give a tape its own time.
- A tape whose entries fit its row stands still, with no hold button. A wider one draws two copies, which
  always fill the row, so there is no gap and no jump.
- It waits under a finger or a mouse, off the screen and in a hidden tab. The 44px button holds it as one
  still line, scrolled by hand. Under reduced motion nothing moves.
- News carries the newest 12 headlines of 110 characters or fewer. A longer one is left out, never cut.
- Figures in a tile do not roll or flip: show them all, standing still.

## The sign-in wait (`src/components/auth/SignInWaiting.tsx`)

- The one screen that moves by design, as `sign-in-waiting-v3.html` draws it. The founder asked for it on
  27 Dec 2026, for this one wait. No other screen copies it: the rest of the app holds still.
- Whole boxes move, with `transform` alone, so a phone keeps them going while the next page loads. Only the
  mark's arrow and the first run of the line use anything else, and both are over in 1.3 seconds.
- Under reduced motion the mark and its line are drawn in full and hold still. The words still change.
- It covers the form and never takes it away: the form is under it, `inert`, with everything typed, so a
  refused PIN goes back to the same boxes. It stays up for 0.7 seconds at least, so a quick no does not
  flash. A right PIN never waits for it.
- Its line is a drawing and not a price: no figure, no scale, no company, and it ends as high as it began.
  Screen readers skip it and read the words, which are a status.

## Honesty rules (design-level, non-negotiable)

- Provenance banners (shadow-live, demo labelling, "Research only - never advice") are part of
  every surface's composition. A restyle that loses one is a failed restyle.
- Numbers bind to real data flows; display formatting only. `tabular-nums` wherever digits align.
- Status colours never decorate. Charts use ink/blue scales, not status greens/reds, unless the
  value IS a gain/loss.

## Mobile

- Panels stack in role order; chip rows wrap (no horizontal page scroll); stat grids collapse to
  2 columns; tap targets >= 44px; sticky CTA only where the view's pattern already supports it.
- Kit links wait for the tap on a ticker page (24 Dec): every kit piece that takes an address hands it to
  next/link through `loadsAhead` (`src/components/kitLink.ts`), which turns prefetch off for `/tickers/...`
  and leaves any other page alone. A screen cannot send a name ahead by forgetting a prop. `HoldingTiles`
  `onOpen` makes a tile a button that opens in place.
- Third round of row pieces (24 Dec): `KeyValueRow` (in a `ul`) is a setting and its value as a card's row
  (48px, 16px, label in the second ink, value semibold), read and never tapped; the quiet pair inside an
  opened row stays `KeyValueLine`. `ListCard actions` holds the card's own buttons, stacked under the last
  row: pass `Action wide`. `Spark card` is the larger line beside a headline figure (96 by 48, 72 wide
  under 360px); `Spark start` sets the dashed line's level (nought for gain since bought).
  `NextStepRow` without `onNotNow` is Portfolio's "Needs a look" row: no "Not now", the one quiet button at
  the right of the words, dropping under them where it does not fit. `kind="down"` is the red dot for a
  holding that fell.
