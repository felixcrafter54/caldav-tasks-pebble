// Pins in the watch's timeline for open tasks with a due date. The phone neither lists an app's pins
// nor says whether adding one worked, so what was added is noted in localStorage.
const { dueOf } = require('./due');

// localStorage: { generation, lists: { listId: { name, checked } }, pins: { listId: { uid: { id, hash } } } }
const PINS = 'pins';
const MAX_PINS = 50; // per list, the ones due next
const PAST_DAYS = 2; // how far back the watch shows its timeline
const MAX_TITLE = 100; // characters

function read() {
  try {
    const state = JSON.parse(localStorage.getItem(PINS) || 'null');
    if (state && state.lists && state.pins) return state;
  } catch (e) { /* written by another version */ }
  return { generation: Date.now(), lists: {}, pins: {} };
}

function write(state) {
  localStorage.setItem(PINS, JSON.stringify(state));
}

// FNV-1a
function hashOf(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(36);
}

// By Pebble's guide, the id of a deleted pin can't be used again: a later one gets another generation.
function newId(state, listId, uid) {
  const key = listId + '\n' + uid;
  return ['task', hashOf(key), hashOf('2' + key), state.generation.toString(36)].join('-');
}

function drop(state, listId, uid) {
  Pebble.deleteTimelinePin(state.pins[listId][uid].id);
  delete state.pins[listId][uid];
  state.generation++;
}

function dropList(state, listId) {
  for (const uid of Object.keys(state.pins[listId] || {})) drop(state, listId, uid);
  delete state.pins[listId];
}

function pinOf(task, due, listName) {
  const title = task.title.replace(/\s+/g, ' ').trim() || '-';
  const characters = Array.from(title);
  return {
    time: new Date(due.time).toISOString(),
    // The watch takes a pin from midnight to midnight as one for the whole day
    duration: due.allDay ? 24 * 60 : 0,
    layout: {
      type: 'genericPin',
      title: characters.length > MAX_TITLE ? characters.slice(0, MAX_TITLE - 1).join('') + '…' : title,
      subtitle: listName,
      tinyIcon: 'system://images/SCHEDULED_EVENT',
    },
  };
}

// [{ uid, pin }] for what should be in the timeline
function wanted(tasks, listName, now) {
  const since = new Date(now.getFullYear(), now.getMonth(), now.getDate() - PAST_DAYS).getTime();
  return tasks.filter((task) => !task.done && !task.cancelled)
    .map((task) => ({ task, due: dueOf(task.ical) }))
    .filter(({ due }) => due && due.time >= since)
    .sort((a, b) => a.due.time - b.due.time)
    .slice(0, MAX_PINS)
    .map(({ task, due }) => ({ uid: task.uid, pin: pinOf(task, due, listName) }));
}

// Whether the user lets us add pins: 'granted', 'prompt' (not asked yet) or 'denied'
async function permission() {
  if (typeof Pebble.insertTimelinePin !== 'function') return 'denied'; // the emulator can't do it
  try {
    return await Pebble.permissions.query('Timeline');
  } catch (e) {
    return 'denied';
  }
}

// The lists whose tasks get pins. Removes the pins of all others.
function setLists(lists) {
  const state = read();
  const known = state.lists;
  state.lists = {};
  for (const { id, name } of lists) state.lists[id] = { name, checked: known[id] ? known[id].checked : 0 };
  for (const listId of Object.keys(state.pins)) if (!state.lists[listId]) dropList(state, listId);
  write(state);
}

// The list whose pins haven't been looked at for longest, null if there are no lists. It counts as
// looked at from now on, so that one that can't be loaded doesn't keep the others waiting.
function nextList() {
  const state = read();
  const [listId] = Object.keys(state.lists).sort((a, b) => state.lists[a].checked - state.lists[b].checked);
  if (listId === undefined) return null;
  state.lists[listId].checked = Date.now();
  write(state);
  return listId;
}

// Makes the pins of a list match its open tasks. Without await, so nothing gets in between. Returns
// false if there are pins to add and the phone doesn't let us.
function update(listId, tasks, permitted, now) {
  const state = read();
  if (!state.lists[listId]) return true; // hidden, or not known yet
  const pins = state.pins[listId] = state.pins[listId] || {};
  const list = wanted(tasks, state.lists[listId].name, now);
  let missing = false;
  for (const uid of Object.keys(pins)) if (!list.some((entry) => entry.uid === uid)) drop(state, listId, uid);
  for (const { uid, pin } of list) {
    const hash = hashOf(JSON.stringify(pin));
    if (pins[uid] && pins[uid].hash === hash) continue;
    const id = pins[uid] ? pins[uid].id : newId(state, listId, uid);
    if (permitted === 'granted') pins[uid] = { id, hash };
    // Trying to add one is what makes the phone ask the user. It gets lost, so it isn't noted.
    if (permitted === 'granted' || (permitted === 'prompt' && !missing)) Pebble.insertTimelinePin(Object.assign({ id }, pin));
    if (permitted !== 'granted') missing = true;
  }
  state.lists[listId].checked = now.getTime();
  write(state);
  return !missing;
}

function remove(listId, uid) {
  const state = read();
  if (!state.pins[listId] || !state.pins[listId][uid]) return;
  drop(state, listId, uid);
  write(state);
}

function clear() {
  if (localStorage.getItem(PINS) === null) return;
  const state = read();
  for (const listId of Object.keys(state.pins)) dropList(state, listId);
  state.lists = {};
  write(state);
}

module.exports = { permission, setLists, nextList, update, remove, clear };
