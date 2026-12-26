#include "list_cache.h"

#define KEY_COUNT 1
#define KEY_FIRST_NAME 100
// 24 * 64 bytes leave room in the 4 KB that every watch has
#define MAX_CACHED 24

uint16_t list_cache_load(TaskList **lists) {
  *lists = NULL;
  const int32_t count = persist_read_int(KEY_COUNT);
  if (count <= 0 || count > MAX_CACHED) {
    return 0;
  }
  TaskList *loaded = calloc(count, sizeof(TaskList));
  if (!loaded) {
    return 0;
  }
  for (int32_t i = 0; i < count; i++) {
    if (persist_read_string(KEY_FIRST_NAME + i, loaded[i].name, NAME_BYTES) < 0) {
      free(loaded);
      return 0;
    }
  }
  *lists = loaded;
  return count;
}

void list_cache_save(const TaskList *lists, uint16_t count) {
  // The count goes last: an interrupted write leaves an empty cache, not a mixed one
  list_cache_clear();
  if (count > MAX_CACHED) {
    count = MAX_CACHED;
  }
  for (uint16_t i = 0; i < count; i++) {
    if (persist_write_string(KEY_FIRST_NAME + i, lists[i].name) < 0) {
      return;
    }
  }
  persist_write_int(KEY_COUNT, count);
}

void list_cache_clear(void) {
  persist_delete(KEY_COUNT);
  for (uint16_t i = 0; i < MAX_CACHED && persist_exists(KEY_FIRST_NAME + i); i++) {
    persist_delete(KEY_FIRST_NAME + i);
  }
}
