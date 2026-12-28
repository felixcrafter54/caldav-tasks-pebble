// Reads, changes and creates VTODOs in iCalendar text. Uses no Pebble APIs, so it can be tested with Node.

// Joins folded lines (RFC 5545, 3.1).
function unfold(ical) {
  return ical.replace(/\r?\n[ \t]/g, '').split(/\r\n|\n|\r/);
}

// "NAME;PARAM=a;PARAM2="b;c":value" -> { name, params, value }; null if it isn't a property.
function parseLine(line) {
  const match = /^([A-Za-z0-9-]+)((?:;[A-Za-z0-9-]+=(?:"[^"]*"|[^";:,]*)(?:,(?:"[^"]*"|[^";:,]*))*)*):([\s\S]*)$/.exec(line);
  if (!match) return null;
  const params = {};
  for (const [, name, value] of match[2].matchAll(/;([A-Za-z0-9-]+)=((?:"[^"]*"|[^";])*)/g)) {
    params[name.toUpperCase()] = value.replace(/"/g, '');
  }
  return { name: match[1].toUpperCase(), params, value: match[3] };
}

function unescapeText(text) {
  return text.replace(/\\([nN\\;,])/g, (_, c) => (c === 'n' || c === 'N' ? '\n' : c));
}

// The properties of the first VTODO, without those of components inside it (such as a VALARM).
function propertiesOf(ical) {
  let properties = null;
  let depth = 0; // of components inside the VTODO
  for (const line of unfold(ical)) {
    const property = parseLine(line);
    if (!property) continue;
    const component = property.value.trim().toUpperCase();
    if (!properties) {
      if (property.name === 'BEGIN' && component === 'VTODO') properties = [];
    } else if (property.name === 'BEGIN') {
      depth++;
    } else if (property.name === 'END') {
      if (depth === 0) return properties;
      depth--;
    } else if (depth === 0) {
      properties.push(property);
    }
  }
  return null; // no VTODO, or an incomplete one
}

// The values of all CATEGORIES, which may be several properties with several values each.
function categoriesOf(properties) {
  return properties.filter((p) => p.name === 'CATEGORIES')
    .flatMap((p) => p.value.match(/(?:\\[\s\S]|[^,\\])+/g) || [])
    .map((category) => unescapeText(category).trim());
}

// iCalendar text -> { uid, title, done, cancelled, parentUid, order, created, completed, categories,
// priority }; null if there is no VTODO in it.
function parseTask(ical) {
  const properties = propertiesOf(ical);
  if (!properties) return null;
  const value = (name) => {
    const property = properties.find((p) => p.name === name);
    return property ? property.value.trim() : '';
  };
  const uid = value('UID');
  if (!uid) return null;
  // Some clients write several RELATED-TO; only a PARENT, or one without RELTYPE, names the parent.
  const parent = properties.find((p) => p.name === 'RELATED-TO' && p.value.trim() &&
    (p.params.RELTYPE || 'PARENT').toUpperCase() === 'PARENT');
  const order = parseFloat(value('X-APPLE-SORT-ORDER'));
  return {
    uid,
    title: unescapeText(value('SUMMARY')),
    done: value('STATUS').toUpperCase() === 'COMPLETED', // no STATUS means open
    cancelled: value('STATUS').toUpperCase() === 'CANCELLED',
    parentUid: parent ? unescapeText(parent.value.trim()) : null,
    order: Number.isFinite(order) ? order : null,
    created: value('CREATED'),
    completed: value('COMPLETED') || value('LAST-MODIFIED'), // not every app writes COMPLETED
    categories: categoriesOf(properties),
    priority: parseInt(value('PRIORITY'), 10) || 0, // 1 is the highest, 0 means none
  };
}

// The categories the user gave the task, without those that stand for a favorite or My Day. As PebbleKit JS
// gets them separated by line breaks, they have none themselves.
function userCategories(task) {
  const names = task.categories.map((category) => category.replace(/\s+/g, ' '))
    .filter((category) => category && category !== 'FAVORITE' && !MY_DAY_MARKER.test(category));
  return [...new Set(names)];
}

// Whether the task repeats. Completing one completes the whole series.
function isRepeating(ical) {
  return (propertiesOf(ical) || []).some((p) => p.name === 'RRULE' || p.name === 'RDATE');
}

// Starred: TickDone saves that as a high priority, as other apps do, and did as a category before.
function isFavorite(task) {
  return (task.priority >= 1 && task.priority <= 4) || task.categories.includes('FAVORITE');
}

// Any day's category for My Day, also as it was written before
const MY_DAY_MARKER = /^(FELIX-)?MYDAY-/;

// The category for the day that now is on the phone. It carries its date, so it expires by itself.
function myDayMarker(now) {
  const two = (number) => String(number).padStart(2, '0');
  return 'MYDAY-' + now.getFullYear() + '-' + two(now.getMonth() + 1) + '-' + two(now.getDate());
}

function isMyDay(task, now) {
  const marker = myDayMarker(now);
  return task.categories.includes(marker) || task.categories.includes('FELIX-' + marker);
}

function compareTasks(a, b) {
  const [orderA, orderB] = [a, b].map((task) => (task.order === null ? Infinity : task.order));
  if (orderA !== orderB) return orderA < orderB ? -1 : 1;
  if (a.created !== b.created) return a.created < b.created ? -1 : 1;
  return a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0;
}

// The latest one first
function compareCompletion(a, b) {
  if (a.completed !== b.completed) return a.completed > b.completed ? -1 : 1;
  return compareTasks(a, b);
}

// The root tasks that select(roots) returns, each followed by all of its subtasks, completed or not.
function trees(tasks, select) {
  const byUid = new Map();
  for (const task of tasks) if (!byUid.has(task.uid)) byUid.set(task.uid, task);
  const childrenOf = new Map();
  const roots = [];
  for (const task of byUid.values()) {
    // A task whose parent isn't in this list would never be shown, so it counts as a root task.
    if (task.parentUid && task.parentUid !== task.uid && byUid.has(task.parentUid)) {
      if (!childrenOf.has(task.parentUid)) childrenOf.set(task.parentUid, []);
      childrenOf.get(task.parentUid).push(task);
    } else {
      roots.push(Object.assign({}, task, { parentUid: null }));
    }
  }
  const result = [];
  const add = (task) => {
    result.push(task);
    (childrenOf.get(task.uid) || []).sort(compareTasks).forEach(add);
  };
  select(roots).forEach(add);
  return result;
}

// Open root tasks in their order, with their subtasks. matches(task): which root tasks, all by default.
function openTasks(tasks, matches = () => true) {
  return trees(tasks, (roots) => roots.filter((task) => !task.done && matches(task)).sort(compareTasks));
}

// The root tasks completed last, at most limit of them, with their subtasks.
function completedTasks(tasks, limit, matches = () => true) {
  return trees(tasks, (roots) => roots.filter((task) => task.done && matches(task)).sort(compareCompletion).slice(0, limit));
}

// 20260705T143000Z
function utcStamp(date) {
  return date.toISOString().replace(/[-:]|\.\d+/g, '');
}

// Returns the text with the first VTODO's own properties changed: changes maps a name to its new
// value, or to null to remove it. Every other line stays exactly as it is, folding included.
function patchTask(ical, changes) {
  const result = [];
  const missing = Object.keys(changes).filter((name) => changes[name] !== null);
  let depth = -1; // -1 before the VTODO, 0 in it, more in components inside it, null after it
  let written = false;
  for (const raw of ical.split(/\r?\n(?![ \t])/)) {
    const line = raw.replace(/\r?\n/g, '\r\n');
    const property = parseLine(unfold(raw)[0]);
    const component = property ? property.value.trim().toUpperCase() : '';
    if (property && depth === -1) {
      if (property.name === 'BEGIN' && component === 'VTODO') depth = 0;
    } else if (property && depth !== null) {
      const boundary = property.name === 'BEGIN' || property.name === 'END';
      if (boundary && depth === 0 && !written) {
        // New properties go before the components inside the VTODO
        written = true;
        for (const name of missing) result.push(fold(name + ':' + changes[name]));
      }
      if (property.name === 'BEGIN') depth++;
      else if (property.name === 'END') depth = depth === 0 ? null : depth - 1;
      else if (depth === 0 && property.name in changes) {
        const at = missing.indexOf(property.name);
        if (at < 0) continue; // to be removed, or there twice
        missing.splice(at, 1);
        result.push(fold(property.name + ':' + changes[property.name]));
        continue;
      }
    }
    result.push(line);
  }
  return result.join('\r\n');
}

// Completes or reopens a task. Returns the text itself if there is nothing to change, null if there
// is no task in it.
function setDone(ical, done, now) {
  const properties = propertiesOf(ical);
  if (!properties) return null;
  if (parseTask(ical) && parseTask(ical).done === done) return ical;
  return patchTask(ical, Object.assign({
    STATUS: done ? 'COMPLETED' : 'NEEDS-ACTION',
    'PERCENT-COMPLETE': done ? '100' : null,
    COMPLETED: done ? utcStamp(now) : null,
  }, revision(properties, now)));
}

// What every change to a task comes with
function revision(properties, now) {
  const sequence = properties.find((p) => p.name === 'SEQUENCE');
  return {
    SEQUENCE: String(((sequence && parseInt(sequence.value, 10)) || 0) + 1),
    'LAST-MODIFIED': utcStamp(now),
    DTSTAMP: utcStamp(now),
  };
}

// Marks a task as a favorite or for today, or takes that back, in the way TickDone does it. mark: a key of
// MARKS. Returns the same as setDone().
const MARKS = {
  favorite: {
    isOn: isFavorite,
    change: (task, on) => (on ? { PRIORITY: '1' } : Object.assign(
      { categories: task.categories.filter((category) => category !== 'FAVORITE') },
      task.priority >= 1 && task.priority <= 4 ? { PRIORITY: null } : {})),
  },
  myDay: {
    isOn: isMyDay,
    // Those of past days are of no use any more
    change: (task, on, now) => ({
      categories: task.categories.filter((category) => !MY_DAY_MARKER.test(category)).concat(on ? myDayMarker(now) : []),
    }),
  },
};

function setMark(ical, mark, on, now) {
  const task = parseTask(ical);
  if (!task) return null;
  if (MARKS[mark].isOn(task, now) === on) return ical;
  const { categories, ...changes } = MARKS[mark].change(task, on, now);
  if (categories) changes.CATEGORIES = categories.map(escapeText).join(',') || null;
  return patchTask(ical, Object.assign(changes, revision(propertiesOf(ical), now)));
}

function escapeText(text) {
  return text.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');
}

function utf8Length(character) {
  const point = character.codePointAt(0);
  return point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4;
}

// Folds a line to at most 75 bytes per physical line, without cutting a character in half.
function fold(line) {
  let result = '';
  let length = 0;
  for (const character of line) {
    const bytes = utf8Length(character);
    if (length + bytes > 75) {
      result += '\r\n ';
      length = 1;
    }
    result += character;
    length += bytes;
  }
  return result;
}

const ORDER_STEP = 1024; // as TickDone does it, so that others fit in between

// A new task. order, parentUid and category may be null.
function newTask({ uid, title, parentUid, order, category = null }, now) {
  const stamp = utcStamp(now);
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//CalDAV Tasks for Pebble//EN', 'BEGIN:VTODO',
    'UID:' + escapeText(uid), 'DTSTAMP:' + stamp, 'CREATED:' + stamp, 'LAST-MODIFIED:' + stamp,
    'SUMMARY:' + escapeText(title), 'STATUS:NEEDS-ACTION', 'SEQUENCE:0',
    order === null ? null : 'X-APPLE-SORT-ORDER:' + order,
    parentUid === null ? null : 'RELATED-TO;RELTYPE=PARENT:' + escapeText(parentUid),
    category === null ? null : 'CATEGORIES:' + escapeText(category),
    'END:VTODO', 'END:VCALENDAR', ''].filter((line) => line !== null).map(fold).join('\r\n');
}

// The order that puts a new root task above all others.
function orderOnTop(tasks) {
  const orders = tasks.filter((task) => !task.parentUid && task.order !== null).map((task) => task.order);
  return (orders.length ? Math.round(Math.min(...orders)) : ORDER_STEP) - ORDER_STEP;
}

module.exports = {
  propertiesOf, unfold, parseLine, parseTask, userCategories, isRepeating, isFavorite, isMyDay, openTasks, completedTasks, setDone, MARKS, setMark, newTask, orderOnTop,
};
