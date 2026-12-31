/**
 * The text size the reader asked their phone or browser for. The kit's sizes are in pixels, so without this they never
 * grew: an iPhone's Larger Text and a browser's own font size changed nothing in Lyra.
 *
 * Runs in <head> before the first paint, with the theme's script, and again when the reader comes back to the app, since
 * the setting is changed outside it. It compares the size the device gives body text now with the size it gives by default:
 * 17px for Apple's own body style, 16px for a browser's medium. Above that it puts `data-larger-text` and `--lyra-phone-text`
 * on <html>, up to twice the size, and the rules beside `data-follows-text` in globals.css do the rest. At the usual size,
 * or a smaller one, it leaves the page as it was: nothing goes under the 12px floor.
 *
 * Android's font size is not read here. Chrome there grows the whole page instead, and its answer has not been checked on a phone.
 */
export const TEXT_SIZE_SCRIPT =
  '(function(){try{var d=document,r=d.documentElement,' +
  'size=function(css){var s=d.createElement("span"),n;s.style.cssText="position:absolute;visibility:hidden;"+css;' +
  'r.appendChild(s);n=parseFloat(getComputedStyle(s).fontSize);r.removeChild(s);return n||0},' +
  'read=function(){var t=size("font-size:medium")/16;' +
  'if(window.CSS&&CSS.supports&&CSS.supports("font","-apple-system-body"))t=Math.max(t,size("font:-apple-system-body")/17);' +
  't=Math.min(2,Math.round(t*100)/100);' +
  'if(t>1){r.setAttribute("data-larger-text","");r.style.setProperty("--lyra-phone-text",String(t))}' +
  'else{r.removeAttribute("data-larger-text");r.style.removeProperty("--lyra-phone-text")}};' +
  'read();d.addEventListener("visibilitychange",function(){if(!d.hidden)try{read()}catch(e){}})}catch(e){}})();';
