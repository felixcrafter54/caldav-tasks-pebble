// Packs lists and tasks for the watch. The format is read by items_unpack() in src/c/items.c:
// key (4 bytes), index of the parent or -1 (2), flags (1), length of the name (1), name (UTF-8).
// Numbers are little endian.
var truncate = require('./text').truncate;

var MAX_NAME = 100; // bytes, matches ITEM_NAME_BYTES in src/c/items.h
var FLAG_DONE = 1;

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

// item: { id, name, parent, done }
function pack(item) {
  var key = keyOf(item.id);
  var name = utf8(truncate(item.name, MAX_NAME) || '-');
  return [key & 255, (key >> 8) & 255, (key >> 16) & 255, (key >> 24) & 255,
    item.parent & 255, (item.parent >> 8) & 255, item.done ? FLAG_DONE : 0, name.length].concat(name);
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

function fromTasks(instances) {
  var indexOf = {};
  instances.forEach(function (instance, i) { indexOf[instance.instanceId] = i; });
  return instances.map(function (instance) {
    var p = instance.properties;
    var parent = p.parentId ? indexOf[p.parentId.longText.text] : undefined;
    return {
      id: instance.instanceId,
      name: nameOf(instance),
      parent: parent === undefined ? -1 : parent,
      done: !!(p.done && p.done.boolean.value),
    };
  });
}

module.exports = { keyOf: keyOf, packAll: packAll, fromLists: fromLists, fromTasks: fromTasks };
