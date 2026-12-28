#pragma once

#include "items.h"

// Keeps the lists, and the tasks and the categories of the list opened last, on the watch, so that they are on screen
// at once. Holds as many as storage allows and marks the rest as "more".
typedef enum { CacheLists, CacheTasks, CacheGroups } CacheSlot;

// list_key says which list the items belong to; 0 for the lists themselves
void cache_save(CacheSlot slot, uint32_t list_key, const ItemList *list);
bool cache_load(CacheSlot slot, uint32_t list_key, ItemList *list);
void cache_clear_slot(CacheSlot slot);
void cache_clear(void);
