// Reads VTODOs from iCalendar text. Uses no Pebble APIs, so it can be tested with Node.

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

// iCalendar text -> { uid, title, done, parentUid, order, created }; null if there is no VTODO in it.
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
    parentUid: parent ? unescapeText(parent.value.trim()) : null,
    order: Number.isFinite(order) ? order : null,
    created: value('CREATED'),
  };
}

function compareTasks(a, b) {
  const [orderA, orderB] = [a, b].map((task) => (task.order === null ? Infinity : task.order));
  if (orderA !== orderB) return orderA < orderB ? -1 : 1;
  if (a.created !== b.created) return a.created < b.created ? -1 : 1;
  return a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0;
}

// Open root tasks in their order, each followed by all of its subtasks, completed ones included.
// Completed root tasks are left out, with their subtasks.
function openTasks(tasks) {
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
  roots.filter((task) => !task.done).sort(compareTasks).forEach(add);
  return result;
}

module.exports = { parseTask, openTasks };
