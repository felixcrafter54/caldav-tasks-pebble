#pragma once
#include <pebble.h>

typedef struct {
  uint64_t key;
  const char *lower;
  const char *cap;
  const char *caps;
  const char *num;
} Glyph;

typedef enum { CASE_LOWER, CASE_CAP, CASE_CAPS, CASE_NUM } CaseMode;

// Entries checked before the built-in ones: a matching key overrides, a new key adds.
// The array and its strings are not copied, so they must stay valid while in use.
// Pass NULL, 0 to go back to just the built-in dictionary.
void dict_set_custom(const Glyph *entries, size_t count);
const Glyph *dict_lookup(uint64_t key);
const char *glyph_word(const Glyph *g, CaseMode mode);