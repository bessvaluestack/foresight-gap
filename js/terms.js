// The four terms this demo turns on: a "?" beside a term gives a short definition and links to the page that explains it.
import { hover, html, tip } from './draw.js';

const TERMS = {
  best: ['Best battery', 'The kW and kWh that leave the highest yearly saving after paying for the battery. You choose whom it is sized for: perfect foresight, the bill tracker or the simple controller. If no size saves, the cell stays empty.'],
  perfect: ['Perfect foresight', 'An optimizer gets all 8,760 hours of the year in advance and picks the cheapest way to run the battery. No real controller can do this, so its saving is a ceiling.'],
  tracker: ['Bill tracker', "It follows the month's peak as the utility bills it and never shaves below that. Each morning it aims for the lowest peak it could have held over the past week. The billed peak resets every month."],
  simple: ['Simple controller', 'A basic rule that sets one aim a month: the lowest peak it could have held on the hardest of the past 28 days. It raises that aim if a higher peak gets through, but never lowers it.'],
};

export const term = (id) => {
  const [name, meaning] = TERMS[id];
  return html('a', { class: 'what', href: `how.html#${id}-title`, 'aria-label': `${name}: ${meaning} Read more.`, ...hover((e) => tip.at(e.currentTarget, name, [meaning])) }, '?');
};

/** Fill the places that the page's own text marks with data-term. */
export const fillTerms = () => document.querySelectorAll('[data-term]').forEach((x) => x.replaceWith(term(x.dataset.term)));
