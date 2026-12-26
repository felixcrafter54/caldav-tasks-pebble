// Sends messages to the watch one at a time, waiting for each to be acknowledged.
var ATTEMPTS = 3;
var PAUSE_MS = 300;

// sendAppMessage: function (message, onSuccess, onFailure)
function Sender(sendAppMessage) {
  this.sendAppMessage = sendAppMessage;
  this.queue = []; // [{ channel, messages }]; the first one is being sent
  this.busy = false;
}

// Replaces what is still waiting on the same channel: only its latest state matters. The messages
// of one call are sent without any from other channels in between.
Sender.prototype.send = function (channel, messages) {
  this.queue = this.queue.filter(function (entry) { return entry.channel !== channel; });
  this.queue.push({ channel: channel, messages: messages.slice() });
  if (!this.busy) this._next(1);
};

Sender.prototype._next = function (attempt) {
  var self = this;
  var entry = this.queue[0];
  this.busy = !!entry;
  if (!entry) return;
  // Whether the entry was replaced while its message was on the way
  function current() { return self.queue[0] === entry; }

  this.sendAppMessage(entry.messages[0], function () {
    if (current()) {
      entry.messages.shift();
      if (!entry.messages.length) self.queue.shift();
    }
    self._next(1);
  }, function () {
    if (!current()) {
      self._next(1);
    } else if (attempt < ATTEMPTS) {
      setTimeout(function () { self._next(attempt + 1); }, PAUSE_MS * attempt);
    } else {
      console.log('Watch does not acknowledge, giving up');
      self.queue = [];
      self.busy = false;
    }
  });
};

module.exports = Sender;
