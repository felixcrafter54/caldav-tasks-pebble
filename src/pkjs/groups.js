// The tasks of a list by category. A category of a list is opened like a list. Its id is that of the list, a
// line break and the name of the category, or nothing after it for the tasks without one.

function idOf(listId, category) {
  return listId + '\n' + category;
}

// The list that this id stands for or belongs to
function listOf(id) {
  return id.split('\n')[0];
}

// The name of the category, '' for the tasks without one, null for the whole list
function categoryOf(id) {
  var at = id.indexOf('\n');
  return at < 0 ? null : id.slice(at + 1);
}

// The names of the categories these tasks have, hidden ones too
function names(tasks) {
  var found = [];
  tasks.forEach(function (task) {
    if (task.parentId !== null) return;
    task.categories.forEach(function (name) { if (found.indexOf(name) < 0) found.push(name); });
  });
  return found;
}

// The category that all tasks shown of a list with these categories have, null if there is none. New tasks need
// it to be shown.
function only(names, hidden) {
  var shown = names.filter(function (name) { return hidden.indexOf(name) < 0; });
  return hidden.indexOf('') >= 0 && shown.length === 1 ? shown[0] : null;
}

// hidden, here and below: names of categories, '' for the tasks without one.
// Leaves out the tasks that don't belong to this id. A subtask goes where its root task goes. In the whole
// list, these are the tasks that have nothing but hidden categories.
function filter(tasks, id, hidden) {
  var category = categoryOf(id);
  var belongs = false;
  return tasks.filter(function (task) {
    if (task.parentId === null) {
      var own = task.categories.length ? task.categories : [''];
      if (category === null) belongs = own.some(function (name) { return hidden.indexOf(name) < 0; });
      else belongs = own.indexOf(category) >= 0;
    }
    return belongs;
  });
}

// What to choose from in this list, as items: all tasks, each category, and the tasks without one. The watch
// has the names of the first and the last. Empty if that leaves no choice.
function rows(tasks, listId, hidden) {
  var shown = names(tasks).filter(function (name) { return hidden.indexOf(name) < 0; });
  var others = hidden.indexOf('') < 0 && tasks.some(function (task) { return task.parentId === null && !task.categories.length; });
  if (shown.length + (others ? 1 : 0) < 2) return [];
  shown.sort(function (a, b) { return a.localeCompare(b); });
  function row(id, name) { return { id: id, name: name, parent: -1, done: false }; }
  return [row(listId, null)].concat(shown.map(function (name) { return row(idOf(listId, name), name); }),
    others ? [row(idOf(listId, ''), null)] : []);
}

module.exports = { idOf: idOf, listOf: listOf, categoryOf: categoryOf, names: names, only: only, filter: filter, rows: rows };
