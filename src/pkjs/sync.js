// The watch starts the app every hour to bring the timeline up to date, without showing it. It can't say so,
// since it handles no messages then: that, and the time, is how such a start is told from others.
var SECOND = 37 * 60; // matches SECOND in src/c/sync.c
var EARLY_S = 60; // the clocks may differ
var LATE_S = 7 * 60; // MAX_SHIFT_MIN in src/c/sync.c, and some time to start

// Whether the watch may have started the app by itself at this time (ms)
function isTime(now) {
  var since = (now / 1000 - SECOND + EARLY_S) % 3600;
  return since <= EARLY_S + LATE_S;
}

module.exports = { isTime: isTime };
