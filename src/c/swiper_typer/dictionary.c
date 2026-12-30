#include <pebble.h>
#include "dictionary.h"

// Keys are hex paths with a sentinel 1 nibble up front: key = 1; key = (key << 4) | cell.
// Cells are 0..15 (row * 4 + col) on the 4x4 grid.
//
// The original 3x3 layout lives in the top-left 3x3 block of that grid, so the
// entries below are still written with the original 1..9 cell numbers and the
// macros convert them at compile time:
//
//   3x3 cell:  1 2 3 4 5 6 7 8 9
//   hex cell:  0 1 2 4 5 6 8 9 A
//
// So 1 -> 4 -> 5 is written K3(1,4,5) and expands to 0x1045.
//
// Entries are still sorted by key: the mapping preserves digit order, and
// longer paths always have a higher sentinel position.
//
// Each glyph has three words: lower (as typed), cap (Capitalized, one-shot shift)
// and caps (ALL CAPS, caps lock). Special keys repeat the same word in all three.
// A word starting with \x1B is a special key: strip the tag, then compare
// what remains to decide which action to run.
// Hex Path Key Mapping (4x4 Grid, Cells 0..F)
// Keys are packed nibbles with a sentinel high bit set.

static const Glyph DICT[] = {
{ 0x10ULL, "i", "I", "I", "1" }, // 0
{ 0x11ULL, "s", "S", "S", "2" }, // 1
{ 0x12ULL, "r", "R", "R", "3" }, // 2
{ 0x14ULL, "t", "T", "T", "4" }, // 4
{ 0x15ULL, "e", "E", "E", "5" }, // 5
{ 0x16ULL, "h", "H", "H", "6" }, // 6
{ 0x17ULL, "\x1B""#", "\x1B""#", "\x1B""#", "\x1B""#" }, // 7
{ 0x18ULL, "o", "O", "O", "7" }, // 8
{ 0x19ULL, "a", "A", "A", "8" }, // 9
{ 0x1AULL, "n", "N", "N", "9" }, // A
{ 0x1BULL, "\x1B""BS", "\x1B""BS", "\x1B""BS", "\x1B""BS" }, // B
{ 0x1CULL, "\x1B""_", "\x1B""_", "\x1B""_", "\x1B""_" }, // C
{ 0x1DULL, "\x1B""_", "\x1B""_", "\x1B""_", "0" }, // D
{ 0x1EULL, "\x1B""_", "\x1B""_", "\x1B""_", "\x1B""_" }, // E
{ 0x1FULL, "\x1B""->", "\x1B""->", "\x1B""->", "\x1B""->" }, // F
{ 0x101ULL, "{", "{", "{", "{" }, // 01
{ 0x104ULL, "ing", "Ing", "ING", "" }, // 04
{ 0x105ULL, "g", "G", "G", "" }, // 05
{ 0x110ULL, "(", "(", "(", "(" }, // 10
{ 0x112ULL, ")", ")", ")", ")" }, // 12
{ 0x114ULL, "[", "[", "[", "[" }, // 14
{ 0x115ULL, "p", "P", "P", "" }, // 15
{ 0x116ULL, "]", "]", "]", "]" }, // 16
{ 0x121ULL, "}", "}", "}", "}" }, // 21
{ 0x125ULL, "q", "Q", "Q", "" }, // 25
{ 0x126ULL, "\x1B""?", "\x1B""?", "\x1B""?", "\x1B""?" }, // 26
{ 0x140ULL, "tion", "Tion", "TION", "" }, // 40
{ 0x141ULL, "th", "Th", "TH", "" }, // 41
{ 0x145ULL, "w", "W", "W", "" }, // 45
{ 0x148ULL, "and ", "And ", "AND ", "" }, // 48
{ 0x149ULL, "the ", "The ", "THE ", "" }, // 49
{ 0x150ULL, "c", "C", "C", "" }, // 50
{ 0x151ULL, "m", "M", "M", "*" }, // 51
{ 0x152ULL, "b", "B", "B", "" }, // 52
{ 0x154ULL, "d", "D", "D", "+" }, // 54
{ 0x156ULL, "v", "V", "V", "-" }, // 56
{ 0x158ULL, "y", "Y", "Y", "" }, // 58
{ 0x159ULL, "l", "L", "L", "%" }, // 59
{ 0x15AULL, "k", "K", "K", "" }, // 5A
{ 0x161ULL, "sh", "Sh", "SH", "" }, // 61
{ 0x162ULL, "gh", "Gh", "GH", "" }, // 62
{ 0x165ULL, "wh", "Wh", "WH", "" }, // 65
{ 0x169ULL, "ch", "Ch", "CH", "" }, // 69
{ 0x16AULL, "ck", "Ck", "CK", "" }, // 6A
{ 0x184ULL, "\x1B"".", "\x1B"".", "\x1B"".", "." }, // 84
{ 0x185ULL, "u", "U", "U", "" }, // 85
{ 0x189ULL, ", ", ", ", ", ", "" }, // 89
{ 0x194ULL, "'", "'", "'", "" }, // 94
{ 0x195ULL, "f", "F", "F", "" }, // 95
{ 0x196ULL, "x", "X", "X", "" }, // 96
{ 0x198ULL, "\x1B""!", "\x1B""!", "\x1B""!", "\x1B""!" }, // 98
{ 0x19AULL, "z", "Z", "Z", "" }, // 9A
{ 0x1A5ULL, "j", "J", "J", "" }, // A5
{ 0x1A6ULL, "kn", "Kn", "KN", "" }, // A6
{ 0x1A9ULL, "ng", "Ng", "NG", "" }, // A9
{ 0x1B7ULL, "\x1B""^", "\x1B""^", "\x1B""^", "\x1B""^" }, // B7
{ 0x1501ULL, "ch", "Ch", "CH", "" }, // 501
{ 0x1504ULL, "ck", "Ck", "CK", "" }, // 504
{ 0x1505ULL, "cc", "Cc", "CC", "" }, // 505
{ 0x1595ULL, "ll", "Ll", "LL", "" }, // 595
{ 0x1848ULL, "\x1B""...", "\x1B""...", "\x1B""...", "\x1B""..." }, // 848
{ 0x1895ULL, "/", "/", "/", "" }, // 895
{ 0x1896ULL, ":", ":", ":", "" }, // 896
{ 0x189AULL, "; ", "; ", "; ", "" }, // 89A




};

static const Glyph *s_custom = NULL;
static size_t s_custom_count = 0;

void dict_set_custom(const Glyph *entries, size_t count) {
  s_custom = entries;
  s_custom_count = entries ? count : 0;
}

const Glyph *dict_lookup(uint64_t key) {
  for (size_t i = 0; i < s_custom_count; i++) {
    if (s_custom[i].key == key) return &s_custom[i];
  }
  for (size_t i = 0; i < sizeof(DICT)/sizeof(DICT[0]); i++) {
    if (DICT[i].key == key) return &DICT[i];
  }
  return NULL;
}

const char *glyph_word(const Glyph *g, CaseMode mode) {
  if (!g) return NULL;
  switch (mode) {
    case CASE_CAP:  return g->cap;
    case CASE_CAPS: return g->caps;
    case CASE_NUM:  return (g->num && g->num[0]) ? g->num : NULL;
    default:        return g->lower;
  }
}
