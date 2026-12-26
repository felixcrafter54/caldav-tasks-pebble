// Shortens a text to at most maxBytes of UTF-8 without cutting a character in half, on one line.
function truncate(text, maxBytes) {
  return shorten(String(text).replace(/\s+/g, ' '), maxBytes);
}

// The same, but keeps line breaks.
function shorten(text, maxBytes) {
  var clean = String(text).trim();
  if (byteLength(clean) <= maxBytes) return clean;
  var result = '';
  var length = 3; // for the ellipsis
  for (var character of clean) {
    length += byteLength(character);
    if (length > maxBytes) break;
    result += character;
  }
  return result.trim() + '…';
}

function byteLength(text) {
  var sum = 0;
  for (var character of text) {
    var point = character.codePointAt(0);
    sum += point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4;
  }
  return sum;
}

module.exports = { truncate: truncate, shorten: shorten, byteLength: byteLength };
