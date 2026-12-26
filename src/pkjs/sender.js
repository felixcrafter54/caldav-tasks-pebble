// Sends messages to the watch one at a time, waiting for each to be acknowledged.
var ATTEMPTS = 3;
var PAUSE_MS = 300;

// sendAppMessage: function (message, onSuccess, onFailure)
function Sender(sendAppMessage) {
  this.sendAppMessage = sendAppMessage;
  this.queue = [];
  this.busy = false;
}

// Replaces everything not yet on its way: only the latest state matters.
Sender.prototype.send = function (messages) {
  this.queue = messages.slice();
  if (!this.busy) this._next(1);
};

Sender.prototype._next = function (attempt) {
  var self = this;
  var queue = this.queue;
  if (!queue.length) {
    this.busy = false;
    return;
  }
  this.busy = true;
  this.sendAppMessage(queue[0], function () {
    // If a newer state was queued meanwhile, that one starts from its beginning.
    if (queue === self.queue) queue.shift();
    self._next(1);
  }, function () {
    if (queue !== self.queue) {
      self._next(1);
    } else if (attempt < ATTEMPTS) {
      setTimeout(function () { self._next(attempt + 1); }, PAUSE_MS * attempt);
    } else {
      console.log('Watch does not acknowledge, giving up on this transfer');
      self.queue = [];
      self.busy = false;
    }
  });
};

module.exports = Sender;
