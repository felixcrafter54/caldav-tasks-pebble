#include "items.h"

#define HEADER_BYTES 8
#define FLAG_DONE 1
#define FLAG_SHORTENED 2
#define FLAG_FAVORITE 4
#define FLAG_MY_DAY 8
#define FLAG_DUE_TODAY 16

bool *item_field(Item *item, TaskField field) {
  return field == FieldFavorite ? &item->favorite : field == FieldMyDay ? &item->my_day : &item->done;
}

bool items_init(ItemList *list, uint16_t capacity) {
  *list = (ItemList) { .capacity = capacity };
  if (capacity > MAX_ITEMS) {
    return false;
  }
  // One extra item, so that an empty list is not a failed allocation
  list->items = calloc(capacity + 1, sizeof(Item));
  return list->items != NULL;
}

void items_free(ItemList *list) {
  free(list->items);
  *list = (ItemList) { 0 };
}

bool items_equal(const ItemList *a, const ItemList *b) {
  if (a->count != b->count || a->more != b->more) {
    return false;
  }
  for (uint16_t i = 0; i < a->count; i++) {
    const Item *x = &a->items[i];
    const Item *y = &b->items[i];
    if (x->key != y->key || x->parent != y->parent || x->done != y->done ||
        x->shortened != y->shortened || x->favorite != y->favorite || x->my_day != y->my_day ||
        x->due_today != y->due_today ||
        strcmp(x->name, y->name) != 0) {
      return false;
    }
  }
  return true;
}

int16_t items_find(const ItemList *list, uint32_t key) {
  for (uint16_t i = 0; i < list->count; i++) {
    if (list->items[i].key == key) {
      return i;
    }
  }
  return -1;
}

void items_progress(const ItemList *list, uint16_t index, uint16_t *done, uint16_t *total) {
  *done = 0;
  *total = 0;
  for (uint16_t i = index + 1; i < list->count; i++) {
    if (list->items[i].parent == index) {
      (*total)++;
      *done += list->items[i].done;
    }
  }
}

void items_drop_completed(ItemList *list) {
  int16_t moved_to[MAX_ITEMS]; // new index of each item, -1 if it is dropped
  uint16_t count = 0;
  for (uint16_t i = 0; i < list->count; i++) {
    Item *item = &list->items[i];
    const bool keep = item->parent < 0 ? !item->done : moved_to[item->parent] >= 0;
    moved_to[i] = keep ? count : -1;
    if (keep) {
      if (item->parent >= 0) {
        item->parent = moved_to[item->parent];
      }
      list->items[count++] = *item;
    }
  }
  list->count = count;
}

bool items_unpack(ItemList *list, const uint8_t *data, size_t length) {
  while (length > 0) {
    if (length < HEADER_BYTES || list->count >= list->capacity) {
      return false;
    }
    const size_t name_length = data[7];
    if (name_length >= ITEM_NAME_BYTES || length < HEADER_BYTES + name_length) {
      return false;
    }
    const int16_t parent = (int16_t)(data[4] | (data[5] << 8));
    if (parent < -1 || parent >= list->count) {
      return false;
    }
    Item *item = &list->items[list->count++];
    item->key = data[0] | (data[1] << 8) | (data[2] << 16) | ((uint32_t)data[3] << 24);
    item->parent = parent;
    item->done = data[6] & FLAG_DONE;
    item->shortened = data[6] & FLAG_SHORTENED;
    item->favorite = data[6] & FLAG_FAVORITE;
    item->my_day = data[6] & FLAG_MY_DAY;
    item->due_today = data[6] & FLAG_DUE_TODAY;
    memcpy(item->name, data + HEADER_BYTES, name_length);
    item->name[name_length] = '\0';
    data += HEADER_BYTES + name_length;
    length -= HEADER_BYTES + name_length;
  }
  return true;
}

size_t item_pack(const Item *item, uint8_t *buffer) {
  const size_t name_length = strlen(item->name);
  for (int i = 0; i < 4; i++) {
    buffer[i] = item->key >> (8 * i);
  }
  buffer[4] = item->parent & 0xff;
  buffer[5] = (item->parent >> 8) & 0xff;
  buffer[6] = (item->done ? FLAG_DONE : 0) | (item->shortened ? FLAG_SHORTENED : 0) |
              (item->favorite ? FLAG_FAVORITE : 0) | (item->my_day ? FLAG_MY_DAY : 0) |
              (item->due_today ? FLAG_DUE_TODAY : 0);
  buffer[7] = name_length;
  memcpy(buffer + HEADER_BYTES, item->name, name_length);
  return HEADER_BYTES + name_length;
}
