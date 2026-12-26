// Schickt Nachrichten einzeln an die Uhr und wartet jedes Mal auf die Bestätigung.
var VERSUCHE = 3;
var PAUSE_MS = 300;

// sendAppMessage: function (nachricht, erfolg, fehler)
function Sender(sendAppMessage) {
  this.sendAppMessage = sendAppMessage;
  this.warteschlange = [];
  this.laeuft = false;
}

// Ersetzt alles, was noch nicht unterwegs ist: nur der neueste Stand zählt.
Sender.prototype.senden = function (nachrichten) {
  this.warteschlange = nachrichten.slice();
  if (!this.laeuft) this._weiter(1);
};

Sender.prototype._weiter = function (versuch) {
  var selbst = this;
  var schlange = this.warteschlange;
  if (!schlange.length) {
    this.laeuft = false;
    return;
  }
  this.laeuft = true;
  this.sendAppMessage(schlange[0], function () {
    // Wurde inzwischen ein neuer Stand eingereiht, beginnt der von vorn.
    if (schlange === selbst.warteschlange) schlange.shift();
    selbst._weiter(1);
  }, function () {
    if (schlange !== selbst.warteschlange) {
      selbst._weiter(1);
    } else if (versuch < VERSUCHE) {
      setTimeout(function () { selbst._weiter(versuch + 1); }, PAUSE_MS * versuch);
    } else {
      console.log('Uhr bestätigt nicht, Übertragung abgebrochen');
      selbst.warteschlange = [];
      selbst.laeuft = false;
    }
  });
};

module.exports = Sender;
