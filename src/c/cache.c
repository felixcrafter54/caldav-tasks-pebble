#include "cache.h"
#include "settings.h"

#define VERSION 1
#define BLOCK_BYTES PERSIST_DATA_MAX_LENGTH
#define MAX_BLOCKS 30
#define LIST_BLOCKS 4
#define GROUP_BLOCKS 2 // only taken from the tasks if the user wants categories

// Each slot has its header under base, followed by blocks of whole packed items
static const uint32_t BASE[] = { [CacheLists] = 1000, [CacheTasks] = 2000, [CacheGroups] = 3000 };

typedef struct {
  uint8_t version;
  uint8_t blocks;
  uint8_t more;
  uint8_t count;
  uint32_t list_key;
} Header;

static int prv_max_blocks(CacheSlot slot) {
  if (slot == CacheLists) {
    return LIST_BLOCKS;
  }
  if (slot == CacheGroups) {
    return GROUP_BLOCKS;
  }
  // Leaves room for the lists, the theme and the bookkeeping of the system
  const int blocks = (int)(persist_get_max_size() / BLOCK_BYTES) - LIST_BLOCKS - 3 -
                     (settings_groups() ? GROUP_BLOCKS : 0);
  return blocks > MAX_BLOCKS ? MAX_BLOCKS : blocks;
}

void cache_clear_slot(CacheSlot slot) {
  persist_delete(BASE[slot]);
  for (int i = 1; i <= MAX_BLOCKS && persist_exists(BASE[slot] + i); i++) {
    persist_delete(BASE[slot] + i);
  }
}

void cache_clear(void) {
  cache_clear_slot(CacheLists);
  cache_clear_slot(CacheTasks);
  cache_clear_slot(CacheGroups);
}

void cache_save(CacheSlot slot, uint32_t list_key, const ItemList *list) {
  // The header goes last: an interrupted write leaves an empty cache, not a mixed one
  cache_clear_slot(slot);
  uint8_t block[BLOCK_BYTES];
  uint8_t packed[ITEM_PACKED_MAX];
  size_t used = 0;
  uint16_t in_block = 0;
  Header header = { .version = VERSION, .list_key = list_key };
  const int max_blocks = prv_max_blocks(slot);

  for (uint16_t i = 0; i <= list->count; i++) {
    const size_t size = i < list->count ? item_pack(&list->items[i], packed) : 0;
    if (used > 0 && (i == list->count || used + size > BLOCK_BYTES)) {
      if (header.blocks >= max_blocks ||
          persist_write_data(BASE[slot] + header.blocks + 1, block, used) != (int)used) {
        break;
      }
      header.blocks++;
      header.count += in_block;
      used = 0;
      in_block = 0;
    }
    if (i < list->count) {
      memcpy(block + used, packed, size);
      used += size;
      in_block++;
    }
  }
  header.more = list->more || header.count < list->count;
  persist_write_data(BASE[slot], &header, sizeof(header));
}

bool cache_load(CacheSlot slot, uint32_t list_key, ItemList *list) {
  *list = (ItemList) { 0 };
  Header header;
  if (persist_read_data(BASE[slot], &header, sizeof(header)) != sizeof(header) ||
      header.version != VERSION || header.list_key != list_key ||
      !items_init(list, header.count)) {
    return false;
  }
  uint8_t block[BLOCK_BYTES];
  for (int i = 1; i <= header.blocks; i++) {
    const int size = persist_read_data(BASE[slot] + i, block, sizeof(block));
    if (size <= 0 || !items_unpack(list, block, size)) {
      items_free(list);
      return false;
    }
  }
  list->more = header.more;
  return true;
}
