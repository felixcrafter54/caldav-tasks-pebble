// Pins in the watch's timeline for open tasks with a due date. The phone neither lists an app's pins
// nor says whether adding one worked, so what was added is noted in localStorage.
const { dueOf } = require('./due');
const { isRepeating } = require('./vtodo');
const { textOf } = require('./texts');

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

function pinOf(task, due, list, remind) {
  const title = task.title.replace(/\s+/g, ' ').trim() || '-';
  const characters = Array.from(title);
  const shortened = characters.length > MAX_TITLE ? characters.slice(0, MAX_TITLE - 1).join('') + '…' : title;
  const time = new Date(due.time).toISOString();
  const tinyIcon = 'system://images/SCHEDULED_EVENT';
  const pin = {
    time,
    // The watch takes a pin from midnight to midnight as one for the whole day. Only the calendar's
    // layout says so in the details, the generic one shows 0:00 there.
    duration: due.allDay ? 24 * 60 : 0,
    layout: due.allDay ? { type: 'calendarPin', title: shortened, locationName: list.name, tinyIcon }
      : { type: 'genericPin', title: shortened, subtitle: list.name, tinyIcon },
  };
  // Not for repeating tasks: it would complete the whole series
  if (!isRepeating(task.ical)) {
    pin.actions = [{ title: textOf('complete'), type: 'pluginAction', action: 'set_done',
      args: { uid: task.uid, done: true, listId: list.id } }];
  }
  if (remind && !due.allDay) {
    pin.reminders = [{ time, layout: { type: 'genericReminder', title: shortened, subtitle: list.name,
      tinyIcon: 'system://images/NOTIFICATION_REMINDER' } }];
  }
  return pin;
}

// What to give the phone. A reminder whose time is over would go off at once.
function sendable(id, pin, now) {
  const result = Object.assign({ id }, pin);
  if (result.reminders && Date.parse(pin.time) <= now.getTime()) delete result.reminders;
  return result;
}

// [{ uid, pin }] for what should be in the timeline
function wanted(tasks, list, remind, now) {
  const since = new Date(now.getFullYear(), now.getMonth(), now.getDate() - PAST_DAYS).getTime();
  return tasks.filter((task) => !task.done && !task.cancelled)
    .map((task) => ({ task, due: dueOf(task.ical) }))
    .filter(({ due }) => due && due.time >= since)
    .sort((a, b) => a.due.time - b.due.time)
    .slice(0, MAX_PINS)
    .map(({ task, due }) => ({ uid: task.uid, pin: pinOf(task, due, list, remind) }));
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

// Has every pin sent again at the next update of its list. The phone deletes an app's pins when the user
// removes the app, but can keep the localStorage if it is soon installed again.
function resend() {
  const state = read();
  for (const pins of Object.values(state.pins)) for (const uid of Object.keys(pins)) pins[uid].hash = '';
  write(state);
}

// Makes the pins of a list match its open tasks, with reminders if remind is set. Without await, so
// nothing gets in between. Returns false if there are pins to add and the phone doesn't let us.
function update(listId, tasks, permitted, remind, now) {
  const state = read();
  if (!state.lists[listId]) return true; // hidden, or not known yet
  const pins = state.pins[listId] = state.pins[listId] || {};
  const list = wanted(tasks, { id: listId, name: state.lists[listId].name }, remind, now);
  let missing = false;
  for (const uid of Object.keys(pins)) if (!list.some((entry) => entry.uid === uid)) drop(state, listId, uid);
  for (const { uid, pin } of list) {
    // With the reminder even if its time is over, so that this alone doesn't send the pin again
    const hash = hashOf(JSON.stringify(pin));
    if (pins[uid] && pins[uid].hash === hash) continue;
    const id = pins[uid] ? pins[uid].id : newId(state, listId, uid);
    if (permitted === 'granted') pins[uid] = { id, hash };
    // Trying to add one is what makes the phone ask the user. It gets lost, so it isn't noted.
    if (permitted === 'granted' || (permitted === 'prompt' && !missing)) Pebble.insertTimelinePin(sendable(id, pin, now));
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

module.exports = { permission, setLists, nextList, resend, update, remove, clear };
