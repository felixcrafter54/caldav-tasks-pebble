// The watch starts the app now and then to bring the timeline up to date, without showing it. It can't say so,
// since it handles no messages then: that, and the time, is how such a start is told from others.
var SECOND = 37 * 60; // matches SECOND in src/c/sync.c
var EARLY_S = 60; // the clocks may differ
var LATE_S = 7 * 60; // MAX_SHIFT_MIN in src/c/sync.c, and some time to start
// When to go back to the previous app, after PebbleKit JS has started: within the last three seconds of WAIT_MS
// in src/c/sync.c, which began up to two seconds earlier
var RETURN_MS = 5200;
var RETURN_LATEST_MS = 6000;
var SHORTEST = 15; // the other times to choose are multiples of it

// Whether the watch may have started the app by itself at this time (ms), if it does so every so many
// minutes. With 0 the watch may not know yet that it is to stop, nor the phone how often it still does.
function isTime(now, minutes) {
  var since = (now / 1000 - SECOND + EARLY_S) % ((minutes || SHORTEST) * 60);
  return since <= EARLY_S + LATE_S;
}

module.exports = { isTime: isTime, RETURN_MS: RETURN_MS, RETURN_LATEST_MS: RETURN_LATEST_MS };
