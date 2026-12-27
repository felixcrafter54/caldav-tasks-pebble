#pragma once

#include <pebble.h>

#define ITEM_NAME_BYTES 101 // matches MAX_NAME in src/pkjs/items.js, plus the terminator
#define MAX_ITEMS 200       // matches MAX_TASKS in src/pkjs/index.js

// A list or a task
typedef struct {
  uint32_t key;    // stands for the id the phone knows it by
  int16_t parent;  // index of the parent task, which always comes first; -1 for none
  bool done;
  bool shortened;  // the phone has a longer name
  bool favorite;
  bool my_day;     // marked for today
  bool due_today;  // so it is in My Day anyway
  char name[ITEM_NAME_BYTES];
} Item;

// What the user can change about a task. Matches FIELDS in src/pkjs/index.js.
typedef enum { FieldDone = 0, FieldFavorite = 1, FieldMyDay = 2 } TaskField;
bool *item_field(Item *item, TaskField field);

typedef struct {
  Item *items;
  uint16_t count;
  uint16_t capacity;
  bool more;       // the server has more than fit
} ItemList;

bool items_init(ItemList *list, uint16_t capacity);
void items_free(ItemList *list);
bool items_equal(const ItemList *a, const ItemList *b);
// Index of the item with this key, -1 if there is none
int16_t items_find(const ItemList *list, uint32_t key);
// Counts the direct subtasks of a task, and how many of them are done
void items_progress(const ItemList *list, uint16_t index, uint16_t *done, uint16_t *total);

// Removes completed root tasks with everything below them
void items_drop_completed(ItemList *list);

// Appends the packed items in data. False if they are malformed or don't fit.
bool items_unpack(ItemList *list, const uint8_t *data, size_t length);
// Packs one item into buffer, in the format of src/pkjs/items.js. Returns its size.
#define ITEM_PACKED_MAX (8 + ITEM_NAME_BYTES)
size_t item_pack(const Item *item, uint8_t *buffer);
