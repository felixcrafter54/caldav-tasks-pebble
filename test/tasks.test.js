const test = require('node:test');
const assert = require('node:assert');
const Tasks = require('../src/pkjs/tasks');

const t = (id, parentId = null, done = false) => ({ id, name: id, parentId, done });
const show = (tasks) => tasks && tasks.map((x) => x.id + (x.done ? '+' : '')).join(' ');
const LIST = () => [t('a'), t('a1', 'a'), t('b'), t('b1', 'b', true), t('c')];

test('a task completed on the watch stays in its place until the list is opened again', () => {
  const tasks = new Tasks(false);
  assert.strictEqual(show(tasks.update(LIST(), 0)), 'a a1 b b1+ c');
  tasks.change('b', 'done', true);
  assert.strictEqual(tasks.update(LIST(), 1), null); // still the old state, the watch knows better
  tasks.settle('b', 'done', true, true, 2);
  assert.strictEqual(tasks.update([t('a'), t('a1', 'a'), t('c')], 3), null);
  assert.strictEqual(show(tasks.update([t('new'), t('a'), t('c')], 99999)), 'new a b+ b1+ c');
  tasks.open();
  assert.strictEqual(show(tasks.update([t('a'), t('c')], 99999)), 'a c');
});

test('a task completed just before opening the list does not show up again', () => {
  const tasks = new Tasks(false);
  tasks.update(LIST(), 0);
  tasks.change('b', 'done', true);
  tasks.open();
  assert.strictEqual(show(tasks.update(LIST(), 1)), 'a a1 c');
});

test('a failed change is taken back', () => {
  const tasks = new Tasks(false);
  tasks.update(LIST(), 0);
  tasks.change('a1', 'done', true);
  tasks.settle('a1', 'done', true, false, 1);
  assert.strictEqual(tasks.update(LIST(), 2), null);
});

test('the latest of several changes counts', () => {
  const tasks = new Tasks(false);
  tasks.update(LIST(), 0);
  tasks.change('c', 'done', true);
  tasks.change('c', 'done', false);
  tasks.settle('c', 'done', true, true, 1);
  assert.strictEqual(tasks.update([t('a'), t('a1', 'a'), t('b'), t('b1', 'b', true)], 2), null);
  tasks.settle('c', 'done', false, true, 3);
  assert.strictEqual(tasks.update(LIST(), 4), null);
});

test('a change made elsewhere later wins', () => {
  const tasks = new Tasks(false);
  tasks.update(LIST(), 0);
  tasks.change('a1', 'done', true);
  tasks.settle('a1', 'done', true, true, 1);
  assert.strictEqual(tasks.update(LIST(), 2), null);
  assert.strictEqual(show(tasks.update(LIST(), 20000)), 'a a1 b b1+ c');
});

test('a task reopened among the completed ones stays there until they are opened again', () => {
  const tasks = new Tasks(true);
  const completed = () => [t('x', null, true), t('y', null, true), t('y1', 'y')];
  assert.strictEqual(show(tasks.update(completed(), 0)), 'x+ y+ y1');
  tasks.change('x', 'done', false);
  tasks.settle('x', 'done', false, true, 1);
  assert.strictEqual(tasks.update(completed().slice(1), 99999), null);
  tasks.open();
  assert.strictEqual(show(tasks.update(completed().slice(1), 99999)), 'y+ y1');
});

test('a favorite that no longer is one stays in the favorites until they are left', () => {
  const tasks = new Tasks(false);
  const favorite = (id) => ({ ...t(id), favorite: true });
  tasks.update([favorite('a'), favorite('b')], 0);
  tasks.change('a', 'favorite', false);
  tasks.settle('a', 'favorite', false, true, 1);
  assert.strictEqual(tasks.update([favorite('b')], 99999), null);
  assert.deepStrictEqual(tasks.shown.map((x) => [x.id, x.favorite, x.done]), [['a', false, false], ['b', true, false]]);
  tasks.open();
  assert.strictEqual(show(tasks.update([favorite('b')], 99999)), 'b');
});

test('changes to different fields of a task do not get in each other\'s way', () => {
  const tasks = new Tasks(false);
  tasks.update(LIST(), 0);
  tasks.change('c', 'done', true);
  tasks.change('c', 'myDay', true);
  tasks.settle('c', 'myDay', true, false, 1);
  assert.strictEqual(tasks.shown[4].done, true);
  assert.strictEqual(tasks.shown[4].myDay, false);
});
