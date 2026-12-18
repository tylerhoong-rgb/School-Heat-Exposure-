// Stick jar: jokes you collect by exploring. Saved only in this browser.
import { blip } from './sound.js';
const KEY = 'meltmap-sticks', $ = s => document.querySelector(s);
export const STICKS = [
  ['find', 'School spotter', 'Find a school by typing its name.', 'What did the sun say to the ice pop? “You crack me up.” The ice pop said, “You melt me down.”'],
  ['frozen', 'Cold snap', 'Open a school with zero hot days.', 'Why did the frozen pop get an A? It was the coolest in its class.'],
  ['puddle', 'Puddle jumper', 'Open a school with 90 or more hot days.', 'What do you call an ice pop in the desert? A drink.'],
  ['counties', 'County hopper', 'Open five different counties.', 'Why did the map go to the nurse? It had a high temperature in five places.'],
  ['compare', 'Two sticks', 'Compare two schools.', 'What is better than one ice pop? A pair-a-pops.'],
  ['hottest', 'Heat chaser', 'Jump to the hottest day of a year.', 'How hot was it? Even the shade was looking for shade.'],
  ['future', 'Time traveler', 'Visit the years 2035 to 2055.', 'What did the calendar say on a hot day? “My days are numbered, and so are my degrees.”'],
  ['streak', 'Five in a row', 'Get five guesses right in a row.', 'Why was the thermometer so smart? It had lots of degrees.'],
  ['yard', 'Shade maker', 'Cool down all 10 kids at one recess.', 'What is a tree’s favorite game? Shady tag. You can never be “it” for long.'],
  ['rule', 'Rule changer', 'Change how hot a hot day has to be.', 'Why did 90 look up to 100? It had ten more degrees.'],
];
let got; try { got = new Set(JSON.parse(localStorage.getItem(KEY)) || []); } catch { got = new Set(); }
let timer;
const count = () => { $('#jar-n').textContent = got.size; };
export function earn(id) {
  if (got.has(id)) return; got.add(id); try { localStorage.setItem(KEY, JSON.stringify([...got])); } catch { /* private mode: keep it for this visit */ }
  count(); blip('win'); const s = STICKS.find(v => v[0] === id), t = $('#toast'); t.innerHTML = `<b>New stick: ${s[1]}</b>${s[3]}`; t.classList.add('show'); clearTimeout(timer); timer = setTimeout(() => t.classList.remove('show'), 6500);
}
export function showJar() {
  $('#jar').innerHTML = `<h2>${got.size ? `You have ${got.size} of ${STICKS.length} sticks` : 'Your stick jar is empty'}</h2><p>Every ice pop stick has a joke on it. Explore the map to collect them all.</p><ul class="sticks">${STICKS.map(s => got.has(s[0]) ? `<li class="got stick"><b>${s[1]}</b><span>${s[3]}</span></li>` : `<li class="stick"><b>${s[1]}</b><span>${s[2]}</span></li>`).join('')}</ul>`;
}
count();
