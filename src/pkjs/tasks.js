// The open or the completed tasks of a list as the watch shows them: what the plugin delivers, plus what the user
// just changed on the watch and the plugin may not know yet.
// Tasks are { id, name, listId, parentId, done }, each after its parent; root tasks have parentId null.

// How long a saved change still outweighs what the plugin delivers. It may be from a request that
// was already running.
var SETTLE_MS = 15000;

// completed: whether these are the completed root tasks, or the open ones
function Tasks(completed) {
  this.completed = completed;
  this.changes = {}; // id -> { done, until }; until is null while the change is being saved
  this.open();
}

// The list was opened (again): root tasks that no longer belong here don't stay.
Tasks.prototype.open = function () {
  this.shown = null;
  this.kept = {}; // root tasks changed here, to go on showing although the plugin leaves them out
};

function find(tasks, id) {
  return (tasks || []).filter(function (task) { return task.id === id; })[0];
}

// Number of tasks from index on that belong together: a root task with everything below it
function treeSize(tasks, index) {
  var size = 1;
  while (index + size < tasks.length && tasks[index + size].parentId !== null) size++;
  return size;
}

// The user completed or reopened a task on the watch, which already shows it.
Tasks.prototype.change = function (id, done) {
  this.changes[id] = { done: done, until: null };
  var task = find(this.shown, id);
  if (!task) return;
  task.done = done;
  if (task.parentId === null) this.kept[id] = true;
};

// The change was saved, or failed and the watch takes it back.
Tasks.prototype.settle = function (id, done, ok, now) {
  var change = this.changes[id];
  if (!change || change.done !== done || change.until !== null) return; // there is a newer one
  if (ok) {
    change.until = now + SETTLE_MS;
    return;
  }
  delete this.changes[id];
  var task = find(this.shown, id);
  if (task) task.done = !done;
};

// Takes new tasks from the plugin. Returns what the watch should show, null if it already does.
Tasks.prototype.update = function (delivered, now) {
  var self = this;
  Object.keys(this.changes).forEach(function (id) {
    var until = self.changes[id].until;
    if (until !== null && until < now) delete self.changes[id];
  });

  var tasks = [];
  for (var i = 0; i < delivered.length; i += treeSize(delivered, i)) {
    var tree = delivered.slice(i, i + treeSize(delivered, i)).map(this._changed, this);
    // One that doesn't belong here and isn't kept was changed before the list was opened
    if (tree[0].done === this.completed || this.kept[tree[0].id]) tasks = tasks.concat(tree);
  }
  this._insertKept(tasks);

  if (this.shown && JSON.stringify(tasks) === JSON.stringify(this.shown)) return null;
  this.shown = tasks;
  return tasks;
};

Tasks.prototype._changed = function (task) {
  var change = this.changes[task.id];
  return {
    id: task.id, name: task.name, listId: task.listId, parentId: task.parentId, done: change ? change.done : task.done,
  };
};

// Puts kept root tasks the plugin left out back in, after the one they used to follow.
Tasks.prototype._insertKept = function (tasks) {
  var shown = this.shown || [];
  var at = 0;
  for (var i = 0; i < shown.length; i += treeSize(shown, i)) {
    var index = tasks.indexOf(find(tasks, shown[i].id));
    if (index >= 0) {
      at = index + treeSize(tasks, index);
    } else if (this.kept[shown[i].id]) {
      var tree = shown.slice(i, i + treeSize(shown, i)).map(this._changed, this);
      if (!this.changes[tree[0].id]) tree[0].done = !this.completed; // the reason it was left out
      Array.prototype.splice.apply(tasks, [at, 0].concat(tree));
      at += tree.length;
    }
  }
};

module.exports = Tasks;
