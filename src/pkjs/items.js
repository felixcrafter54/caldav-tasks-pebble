// Packs lists and tasks for the watch. The format is read by items_unpack() in src/c/items.c:
// key (4 bytes), index of the parent or -1 (2), flags (1: done, 2: the name is
// shortened, 4: favorite, 8: marked for today, 16: due today) (1), length of the name (1), name (UTF-8).
// Numbers are little endian.
var truncate = require('./text').truncate;

var MAX_NAME = 100; // bytes, matches ITEM_NAME_BYTES in src/c/items.h
var FLAG_DONE = 1;
var FLAG_SHORTENED = 2;
var FLAG_FAVORITE = 4;
var FLAG_MY_DAY = 8;
var FLAG_DUE_TODAY = 16;

// A short key for an id, stable across restarts (FNV-1a), as a signed 32-bit number.
function keyOf(id) {
  var hash = 0x811c9dc5;
  for (var i = 0; i < id.length; i++) {
    hash = Math.imul(hash ^ id.charCodeAt(i), 0x01000193);
  }
  return hash | 0;
}

function utf8(text) {
  return encodeURIComponent(text).match(/%..|./g).map(function (part) {
    return part.length === 3 ? parseInt(part.slice(1), 16) : part.charCodeAt(0);
  });
}

// item: { id, name, parent, done }, name null if the watch has the text; for a task also { favorite, myDay, dueToday }
function pack(item) {
  var key = keyOf(item.id);
  var full = item.name === null ? '' : item.name.trim() || '-';
  var short = truncate(full, MAX_NAME);
  var name = short ? utf8(short) : [];
  var flags = (item.done ? FLAG_DONE : 0) | (short !== full ? FLAG_SHORTENED : 0) |
    (item.favorite ? FLAG_FAVORITE : 0) | (item.myDay ? FLAG_MY_DAY : 0) | (item.dueToday ? FLAG_DUE_TODAY : 0);
  return [key & 255, (key >> 8) & 255, (key >> 16) & 255, (key >> 24) & 255,
    item.parent & 255, (item.parent >> 8) & 255, flags, name.length].concat(name);
}

// Items -> [{ index, data }], each with at most maxBytes of data and whole items only.
function packAll(items, maxBytes) {
  var chunks = [];
  items.forEach(function (item, index) {
    var bytes = pack(item);
    var last = chunks[chunks.length - 1];
    if (last && last.data.length + bytes.length <= maxBytes) last.data = last.data.concat(bytes);
    else chunks.push({ index: index, data: bytes });
  });
  return chunks;
}

function nameOf(instance) {
  var name = instance.properties.name || {};
  return (name.longText || name.shortText || {}).text || '';
}

function fromLists(instances) {
  return instances.map(function (instance) {
    return { id: instance.instanceId, name: nameOf(instance), parent: -1, done: false };
  });
}

function isTrue(property) {
  return !!(property && property.boolean.value);
}

function fromTasks(instances) {
  return instances.map(function (instance) {
    var p = instance.properties;
    return {
      id: instance.instanceId,
      name: nameOf(instance),
      listId: p.listId ? p.listId.longText.text : null,
      parentId: (p.parentId && p.parentId.longText.text) || null,
      done: isTrue(p.done),
      favorite: isTrue(p.favorite),
      myDay: isTrue(p.myDay),
      dueToday: isTrue(p.dueToday),
      categories: p.categories ? p.categories.longText.text.split('\n') : [],
    };
  });
}

// The ids of the smart lists that are on, as rows above the lists. The watch has their names.
function fromSmartLists(ids) {
  return ids.map(function (id) { return { id: id, name: '', parent: -1, done: false }; });
}

// Which list or smart list was selected when the plugin delivered this task
function selectionOf(instance) {
  return (instance.properties.smartList || instance.properties.listId).longText.text;
}

// Replaces parentId by the index of the parent, as pack() needs it.
function withIndexes(tasks) {
  var indexOf = {};
  return tasks.map(function (task, i) {
    indexOf[task.id] = i;
    var parent = task.parentId === null ? undefined : indexOf[task.parentId];
    return { id: task.id, name: task.name, parent: parent === undefined ? -1 : parent, done: task.done,
      favorite: task.favorite, myDay: task.myDay, dueToday: task.dueToday };
  });
}

module.exports = {
  keyOf: keyOf, packAll: packAll, fromLists: fromLists, fromTasks: fromTasks, withIndexes: withIndexes,
  fromSmartLists: fromSmartLists, selectionOf: selectionOf,
};
