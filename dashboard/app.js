'use strict';

const $ = (id) => document.getElementById(id);
const map = $('map');
const context = map.getContext('2d');
const colors = ['#f7efd9', '#f7d38e', '#efa45d', '#dd6841', '#a83738', '#742340'];
const bins = ['0–<5', '5–<15', '15–<30', '30–<50', '50–<80', '80+'];
const format = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const dateFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' });
const initialYear = '2025-26';
const scenarioNames = { ssp245: 'SSP2-4.5', ssp370: 'SSP3-7.0' };
const view = { zoom: 1, dx: 0, dy: 0 };
const state = { mode: 'observed', layer: 'counties', selected: null, schoolYear: initialYear, scenario: 'ssp245' };
let data, geography, counties, statewide, displayed, points, countyStats;
let width = 0, height = 0, pixelRatio = 1, bounds, drag;

function element(tag, value) {
  const node = document.createElement(tag);
  node.textContent = value;
  return node;
}

function extent(rings) {
  const coordinates = rings.flat();
  return [
    Math.min(...coordinates.map(([x]) => x)), Math.min(...coordinates.map(([, y]) => y)),
    Math.max(...coordinates.map(([x]) => x)), Math.max(...coordinates.map(([, y]) => y))
  ];
}

function color(value) {
  const index = [5, 15, 30, 50, 80].findIndex((edge) => value < edge);
  return typeof value === 'number' ? colors[index < 0 ? colors.length - 1 : index] : '#d7e1dc';
}

function optionList(select, values, current) {
  select.replaceChildren(...values.map(([value, label]) => new Option(label, value)));
  if (values.some(([value]) => value === current)) select.value = current;
}

function schoolYearLabel(key) {
  return key.replace('-', '–');
}

function configurePeriods() {
  const projected = state.mode === 'projected';
  $('source-field').hidden = projected;
  document.querySelector('.filters').classList.toggle('future', projected);
  $('period-label').textContent = projected ? 'Emissions scenario' : 'School year';
  if (projected) {
    optionList($('period'), Object.entries(scenarioNames), state.scenario);
  } else {
    const source = $('source').value;
    const periods = [...new Set(Object.keys(data.datasets).filter((key) => key.startsWith(source + '/'))
      .map((key) => key.split('/')[1]))].sort().reverse();
    optionList($('period'), periods.map((period) => [
      period, schoolYearLabel(period) + (data.partial[period] ? ' (partial)' : '')
    ]), state.schoolYear);
  }
  $('observed').setAttribute('aria-pressed', String(!projected));
  $('projected').setAttribute('aria-pressed', String(projected));
}

function update() {
  const projected = state.mode === 'projected';
  const source = projected ? 'future' : $('source').value;
  const period = $('period').value;
  const county = $('county').value;
  const threshold = $('threshold').value;
  const records = data.datasets[[source, period, threshold].join('/')];
  displayed = [];
  countyStats = new Map();
  data.schools.forEach(([id, name, location, district, x, y], index) => {
    const values = records[index];
    if (values[0] === null || (county && location !== county)) return;
    const school = { id, name, county: location, district, x, y, values };
    displayed.push(school);
    const group = countyStats.get(location) || { count: 0, total: 0 };
    group.count += 1;
    group.total += values[0];
    countyStats.set(location, group);
  });
  if (!displayed.some(({ id }) => id === state.selected)) state.selected = null;
  const high = displayed.filter(({ values }) => values[0] >= 20).length;
  const count = displayed.length;
  $('school-count').textContent = format.format(count);
  $('county-count').textContent = county || `${countyStats.size} California counties`;
  $('average').textContent = count ? format.format(displayed.reduce((sum, s) => sum + s.values[0], 0) / count) : '—';
  $('average-caption').textContent = projected ? 'School mean of model medians' : 'Across schools in view';
  $('high-count').textContent = format.format(high);
  $('high-share').textContent = count ? `${format.format(high / count * 100)}% of schools in view` : 'No schools in view';
  const cutoff = data.partial[period];
  $('status').classList.toggle('notice', projected || Boolean(cutoff));
  $('status').textContent = projected
    ? `Planning projections · ${data.future_period} · median across three climate models`
    : cutoff
      ? `Partial school year · Observed through ${dateFormat.format(new Date(cutoff + 'T00:00:00Z'))}`
      : 'Full August–June school-year window · Outdoor daily maximum temperature';

  renderDetails();
  renderList();
  draw();
}

function renderDetails() {
  const target = $('details');
  target.replaceChildren();
  const school = displayed.find(({ id }) => id === state.selected);
  if (!school) return;
  const projected = state.mode === 'projected';
  const [hotDays, longest, minimum, maximum, baseline] = school.values;
  const pairs = [
    [projected ? 'Projected hot days' : 'Observed hot days', format.format(hotDays)],
    [projected ? 'Projected longest run' : 'Longest hot run', format.format(longest) + ' days']
  ];
  if (projected) {
    pairs.push(['Range across models', `${format.format(minimum)}–${format.format(maximum)} days`],
      ['Historical baseline', format.format(baseline) + ' days']);
  }
  const definitions = element('dl', '');
  pairs.forEach(([name, value]) => definitions.append(element('dt', name), element('dd', value)));
  target.append(element('h3', school.name), element('p', `${school.county} County · CDS ${school.id}`), definitions);
}

function renderList() {
  const search = $('search').value.toLocaleLowerCase().trim();
  const matches = displayed.filter((school) => (
    !search || `${school.name} ${school.id} ${school.district}`.toLocaleLowerCase().includes(search)
  ));
  const ordered = matches.sort((a, b) => b.values[0] - a.values[0] || a.name.localeCompare(b.name));
  $('list-title').textContent = search ? `Matching schools (${format.format(matches.length)})` : 'Highest exposure';
  const list = $('results');
  list.replaceChildren();
  if (!matches.length) {
    list.append(element('p', 'No schools match your search in this view.'));
    return;
  }
  ordered.slice(0, search ? 30 : 6).forEach((school) => {
    const button = element('button', '');
    button.type = 'button';
    button.setAttribute('aria-current', String(state.selected === school.id));
    const label = element('span', school.name);
    label.append(element('small', school.county + ' County'));
    button.append(label, element('strong', format.format(school.values[0])));
    button.addEventListener('click', () => selectSchool(school, true));
    list.append(button);
  });
}

function selectSchool(school, focusMap) {
  state.selected = school.id;
  if (focusMap) {
    setLayer('schools');
    view.zoom = Math.max(view.zoom, 3);
    const screen = screenPoint(school.x, school.y);
    view.dx += width / 2 - screen[0];
    view.dy += height / 2 - screen[1];
  }
  renderDetails();
  renderList();
  draw();
}

function setLayer(layer) {
  state.layer = layer;
  ['schools', 'counties'].forEach((id) => $(id).setAttribute('aria-pressed', String(id === layer)));
  $('map-description').textContent = layer === 'counties'
    ? 'County shading shows the average across school locations.'
    : 'Each point represents a school location. Select a school to see its heat profile.';
  $('legend-title').textContent = layer === 'counties' ? 'County average hot days' : 'Hot days per school';
  hideTooltip();
  draw();
}

function scale() {
  return view.zoom * Math.min((width - 42) / (bounds[2] - bounds[0]), (height - 32) / (bounds[3] - bounds[1]));
}

function screenPoint(x, y) {
  const factor = scale();
  return [(x - (bounds[0] + bounds[2]) / 2) * factor + width / 2 + view.dx,
    (y - (bounds[1] + bounds[3]) / 2) * factor + height / 2 + view.dy];
}

function draw() {
  if (!data || !displayed || !width) return;
  const factor = scale();
  const [zeroX, zeroY] = screenPoint(0, 0);
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  context.clearRect(0, 0, width, height);
  context.save();
  context.translate(zeroX, zeroY);
  context.scale(factor, factor);
  context.lineWidth = 1.1 / factor;
  for (const { name, path } of counties) {
    const item = countyStats.get(name);
    context.fillStyle = state.layer === 'counties' && item ? color(item.total / item.count) : '#f6f5e9';
    context.strokeStyle = '#819e91';
    context.fill(path, 'evenodd');
    context.stroke(path);
  }
  context.restore();

  points = [];
  if (state.layer === 'schools') {
    const selected = displayed.find(({ id }) => id === state.selected);
    const visible = displayed.map((school) => ({ school, at: screenPoint(school.x, school.y) }))
      .filter(({ at: [x, y] }) => x > -8 && x < width + 8 && y > -8 && y < height + 8);
    points = visible;
    const radius = view.zoom >= 2.5 ? 3.4 : 2.1;
    for (const { school, at: [x, y] } of visible) {
      context.beginPath();
      context.arc(x, y, radius, 0, Math.PI * 2);
      context.fillStyle = color(school.values[0]);
      context.fill();
      context.lineWidth = .65;
      context.strokeStyle = '#55423990';
      context.stroke();
    }
    if (selected) {
      const [x, y] = screenPoint(selected.x, selected.y);
      context.beginPath();
      context.arc(x, y, 7, 0, Math.PI * 2);
      context.lineWidth = 3;
      context.strokeStyle = '#fff';
      context.stroke();
      context.lineWidth = 1.4;
      context.strokeStyle = '#152e27';
      context.stroke();
    }
  }

  context.font = '600 11px system-ui';
  context.textBaseline = 'middle';
  for (const [name, x, y] of geography.cities) {
    const [sx, sy] = screenPoint(x, y);
    context.strokeStyle = '#f4f8f4';
    context.fillStyle = '#354e46';
    context.lineWidth = 3;
    context.strokeText(name, sx + 6, sy);
    context.fillText(name, sx + 6, sy);
  }
}

function resetMap() {
  const selected = counties.find(({ name }) => name === $('county').value);
  bounds = selected ? selected.bounds : statewide;
  Object.assign(view, { zoom: 1, dx: 0, dy: 0 });
  hideTooltip();
  draw();
}

function zoom(multiplier, x = width / 2, y = height / 2) {
  if (!data || !displayed) return;
  const next = Math.min(22, Math.max(0.85, view.zoom * multiplier));
  const ratio = next / view.zoom;
  view.dx = x - width / 2 - (x - width / 2 - view.dx) * ratio;
  view.dy = y - height / 2 - (y - height / 2 - view.dy) * ratio;
  view.zoom = next;
  hideTooltip();
  draw();
}

function hit(x, y) {
  if (!displayed) return null;
  if (state.layer === 'schools') {
    let distance = 10;
    let target = null;
    for (const { school, at } of points) {
      const near = Math.hypot(x - at[0], y - at[1]);
      if (near < distance) {
        target = school;
        distance = near;
      }
    }
    return target;
  }
  const [zeroX, zeroY] = screenPoint(0, 0);
  const worldX = (x - zeroX) / scale();
  const worldY = (y - zeroY) / scale();
  context.save();
  context.resetTransform();
  const target = counties.find(({ name, path }) => countyStats.has(name)
    && context.isPointInPath(path, worldX, worldY, 'evenodd'));
  context.restore();
  return target;
}

function hideTooltip() { $('tooltip').hidden = true; }

function showTooltip(x, y, target) {
  if (!target) return hideTooltip();
  const tooltip = $('tooltip');
  const county = !target.id;
  const group = county && countyStats.get(target.name);
  const value = county ? group.total / group.count : target.values[0];
  tooltip.replaceChildren(element('b', target.name + (county ? ' County' : '')),
    element('span', `${format.format(value)} ${county ? 'average hot days' : 'hot days'}`));
  tooltip.hidden = false;
  tooltip.style.left = Math.max(4, Math.min(width - tooltip.offsetWidth - 4, x + 12)) + 'px';
  tooltip.style.top = Math.max(4, Math.min(height - tooltip.offsetHeight - 4, y + 12)) + 'px';
}

function pointer(event) {
  const rect = map.getBoundingClientRect();
  return [event.clientX - rect.left, event.clientY - rect.top];
}

function bindEvents() {
  ['observed', 'projected'].forEach((id) => $(id).addEventListener('click', () => {
    state.mode = id;
    configurePeriods();
    hideTooltip();
    update();
  }));
  ['counties', 'schools'].forEach((id) => $(id).addEventListener('click', () => setLayer(id)));
  $('source').addEventListener('change', () => { configurePeriods(); hideTooltip(); update(); });
  $('period').addEventListener('change', () => {
    if (state.mode === 'projected') state.scenario = $('period').value;
    else state.schoolYear = $('period').value;
    hideTooltip();
    update();
  });
  $('threshold').addEventListener('change', () => { hideTooltip(); update(); });
  $('county').addEventListener('change', () => { resetMap(); update(); });
  $('search').addEventListener('input', renderList);
  $('zoom-in').addEventListener('click', () => zoom(1.45));
  $('zoom-out').addEventListener('click', () => zoom(1 / 1.45));
  $('reset').addEventListener('click', resetMap);
  document.querySelector('.method-link').addEventListener('click', () => { $('methods').open = true; });

  map.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || drag) return;
    const [x, y] = pointer(event);
    drag = { x, y, dx: view.dx, dy: view.dy, moved: false };
    map.setPointerCapture(event.pointerId);
  });
  map.addEventListener('pointermove', (event) => {
    const [x, y] = pointer(event);
    if (!drag) return showTooltip(x, y, hit(x, y));
    if (Math.hypot(x - drag.x, y - drag.y) > 4) drag.moved = true;
    if (!drag.moved) return;
    map.classList.add('dragging');
    hideTooltip();
    view.dx = drag.dx + x - drag.x;
    view.dy = drag.dy + y - drag.y;
    draw();
  });
  map.addEventListener('pointerup', (event) => {
    if (!drag) return;
    const moved = drag.moved;
    drag = null;
    map.classList.remove('dragging');
    if (moved) return;
    const target = hit(...pointer(event));
    if (target?.id) selectSchool(target, false);
    else if (target) {
      $('county').value = target.name;
      resetMap();
      update();
    }
  });
  map.addEventListener('pointercancel', () => { drag = null; map.classList.remove('dragging'); });
  map.addEventListener('pointerleave', hideTooltip);
  map.addEventListener('wheel', (event) => {
    if (document.activeElement !== map && !event.ctrlKey) return;
    event.preventDefault();
    zoom(event.deltaY < 0 ? 1.18 : 1 / 1.18, ...pointer(event));
  }, { passive: false });
  map.addEventListener('keydown', (event) => {
    const directions = { ArrowUp: [0, 40], ArrowDown: [0, -40], ArrowLeft: [40, 0], ArrowRight: [-40, 0] };
    if (directions[event.key]) {
      event.preventDefault();
      const [dx, dy] = directions[event.key];
      view.dx += dx;
      view.dy += dy;
      draw();
    } else if (['+', '=', '-'].includes(event.key)) {
      event.preventDefault();
      zoom(event.key === '-' ? 1 / 1.45 : 1.45);
    }
  });
}

async function initialize() {
  try {
    const files = await Promise.all(['schools', 'counties'].map(async (name) => {
      const response = await fetch(`assets/${name}.json`);
      if (!response.ok) throw new Error(`Could not load ${name} data`);
      return response.json();
    }));
    [data, geography] = files;
    const rings = Object.values(geography.counties).flat();
    statewide = bounds = extent(rings);
    counties = Object.entries(geography.counties).map(([name, parts]) => {
      const path = new Path2D();
      for (const part of parts) {
        path.moveTo(...part[0]);
        part.slice(1).forEach(([x, y]) => path.lineTo(x, y));
        path.closePath();
      }
      return { name, path, bounds: extent(parts) };
    });
    optionList($('county'), [['', 'All counties'], ...counties.map(({ name }) => [name, name]).sort()]);
    bins.forEach((label, index) => {
      const container = element('span', '');
      const swatch = element('i', '');
      swatch.style.background = colors[index];
      container.append(swatch, document.createTextNode(label));
      $('legend-bins').append(container);
    });
    configurePeriods();
    bindEvents();
    setLayer('counties');
    update();
    new ResizeObserver(([entry]) => {
      ({ width, height } = entry.contentRect);
      pixelRatio = window.devicePixelRatio || 1;
      map.width = Math.round(width * pixelRatio);
      map.height = Math.round(height * pixelRatio);
      draw();
    }).observe(map);
  } catch (error) {
    $('status').textContent = 'Dashboard data could not load. Open the dashboard through the local server in the README.';
    $('status').classList.add('notice');
    console.error(error);
  }
}

initialize();
