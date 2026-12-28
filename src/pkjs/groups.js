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

// Leaves out the tasks that don't belong to this id. A subtask goes where its root task goes. In the whole
// list, these are the tasks that only have hidden categories.
function filter(tasks, id, hidden) {
  var category = categoryOf(id);
  var belongs = false;
  return tasks.filter(function (task) {
    if (task.parentId === null) {
      var names = task.categories;
      if (category === null) belongs = !names.length || names.some(function (name) { return hidden.indexOf(name) < 0; });
      else belongs = category === '' ? !names.length : names.indexOf(category) >= 0;
    }
    return belongs;
  });
}

// What to choose from in this list, as items: all tasks, each category, and the tasks without one. The watch
// has the names of the first and the last. Empty if there is no category to show.
function rows(tasks, listId, hidden) {
  var names = [];
  var others = false;
  tasks.forEach(function (task) {
    if (task.parentId !== null) return;
    if (!task.categories.length) others = true;
    task.categories.forEach(function (name) {
      if (names.indexOf(name) < 0 && hidden.indexOf(name) < 0) names.push(name);
    });
  });
  if (!names.length) return [];
  names.sort(function (a, b) { return a.localeCompare(b); });
  function row(id, name) { return { id: id, name: name, parent: -1, done: false }; }
  return [row(listId, null)].concat(names.map(function (name) { return row(idOf(listId, name), name); }),
    others ? [row(idOf(listId, ''), null)] : []);
}

module.exports = { idOf: idOf, listOf: listOf, categoryOf: categoryOf, filter: filter, rows: rows };
