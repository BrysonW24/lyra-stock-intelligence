/**
 * The welcome page at a larger text size (src/lib/text-size.ts). The shared rules in globals.css grow most of its
 * words; these are the sizes only this page has, and what its picture cards do when their words need more room. The
 * page renders this in a <style> tag of its own, so it ships only with /welcome. At the usual size none of it applies.
 */
export const WELCOME_TEXT_CSS = `
html[data-larger-text] #welcome-title { font-size: calc(clamp(1.875rem, 9.6vw, 36px) * min(var(--lyra-text), 1.2)); }
html[data-larger-text] .welcome-page .text-\\[18px\\] { font-size: calc(18px * min(var(--lyra-text), 1.75)); }
/* The bar at the top is as wide as the phone, so its words grow less. */
.welcome-page header { --lyra-text: min(var(--lyra-phone-text, 1), 1.5); }
html[data-larger-text] .welcome-page [data-card-head],
html[data-larger-text] .welcome-page [data-card-head] > span { flex-wrap: wrap; row-gap: 4px; }
/* As many parts, and promises, to a row as have room for their names. */
html[data-larger-text] .welcome-page [data-name-tiles] { grid-template-columns: repeat(auto-fill, minmax(min(100%, calc(92px * var(--lyra-text))), 1fr)); }
html[data-larger-text] .welcome-page [data-name-tiles] > li { grid-column: auto; }
/* The example score: its ring over its five bars, and each bar's name in a column that grows with it. */
html[data-larger-text] .welcome-page [data-example-score] { grid-template-columns: minmax(0, 1fr); justify-items: center; }
html[data-larger-text] .welcome-page [data-example-score] > :last-child { width: 100%; }
html[data-larger-text] .welcome-page [data-example-bar] { grid-template-columns: calc(62px * var(--lyra-text)) 1fr; }
/* The two bars of the test keep their height, and what each says goes under it. */
html[data-larger-text] .welcome-page [data-test-bars] { height: auto; gap: 16px; }
html[data-larger-text] .welcome-page [data-test-bars] > * { flex: 1 1 0%; height: auto; grid-template-rows: 86px auto auto; }
/* A group of tools: its name over them, and more room for each. */
html[data-larger-text] .welcome-page [data-tool-group] { grid-template-columns: minmax(0, 1fr); }
html[data-larger-text] .welcome-page [data-tools] { grid-template-columns: repeat(auto-fill, minmax(calc(84px * var(--lyra-text)), 1fr)); }
@media (max-width: 639px) {
  /* The first button's words need the arrow's room, and Built in the open's button goes under its words. */
  html[data-larger-text] .welcome-page [data-stack] > a > svg { display: none; }
  html[data-larger-text] .welcome-page [data-open-bar] { flex-wrap: wrap; }
  html[data-larger-text] .welcome-page [data-open-bar] > b { flex: 1 1 calc(100% - 48px); }
  html[data-larger-text] .welcome-page :is([data-sources], [data-outs], [data-doors], [data-tools]) { grid-template-columns: minmax(0, 1fr); }
  /* Each tool is a line of its own: its picture, then its name. */
  html[data-larger-text] .welcome-page [data-tools] > li:not(.hidden),
  html[data-larger-text] .welcome-page [data-tools] button { display: flex; align-items: center; gap: 12px; text-align: left; }
  html[data-larger-text] .welcome-page [data-tools] :is(li, button) > span { margin: 0; flex-shrink: 0; }
  html[data-larger-text] .welcome-page [data-tools] button > span { width: auto; min-width: 46px; padding-inline: 8px; }
}
@media (max-width: 1023px) {
  /* A level's picture goes over its name, and a step's hour over what happens then. */
  html[data-larger-text] .welcome-page [data-levels] button { grid-template-columns: minmax(0, 1fr); padding: 0 14px 12px; }
  html[data-larger-text] .welcome-page [data-levels] button > :first-child { grid-row: auto; width: auto; margin: 0 -14px 8px; }
  html[data-larger-text] .welcome-page [data-day-step] { grid-template-columns: 50px minmax(0, 1fr); row-gap: 0; }
  html[data-larger-text] .welcome-page [data-day-step] > [aria-hidden] { grid-row: 1 / 3; }
  html[data-larger-text] .welcome-page [data-day-step] > b { grid-area: 2 / 2; }
}
@media (min-width: 1024px) {
  html[data-larger-text] #welcome-title { font-size: calc(46px * min(var(--lyra-text), 1.3)); }
  html[data-larger-text] .welcome-page .lg\\:text-\\[13px\\] { font-size: calc(13px * var(--lyra-text)); }
  html[data-larger-text] .welcome-page .lg\\:text-\\[15px\\] { font-size: calc(15px * var(--lyra-text)); }
  html[data-larger-text] .welcome-page .lg\\:text-\\[17px\\] { font-size: calc(17px * min(var(--lyra-text), 1.75)); }
  html[data-larger-text] .welcome-page .lg\\:text-\\[18px\\] { font-size: calc(18px * min(var(--lyra-text), 1.75)); }
  html[data-larger-text] .welcome-page :is(.lg\\:text-\\[19px\\], .lg\\:text-\\[20px\\]) { font-size: calc(20px * min(var(--lyra-text), 1.5)); }
  html[data-larger-text] .welcome-page .lg\\:text-\\[24px\\] { font-size: calc(24px * min(var(--lyra-text), 1.3)); }
  html[data-larger-text] .welcome-page .lg\\:text-\\[32px\\] { font-size: calc(32px * min(var(--lyra-text), 1.3)); }
  /* On a laptop the sources are wired to what comes out, and the six levels share one road, so their names grow less. */
  .welcome-page :is([data-sources], [data-outs]) { --lyra-text: min(var(--lyra-phone-text, 1), 1.3); }
  .welcome-page [data-levels] { --lyra-text: min(var(--lyra-phone-text, 1), 1.5); }
  html[data-larger-text] .welcome-page [data-sources] button { height: auto; min-height: 144px; }
}
`;
