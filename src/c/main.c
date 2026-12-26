#include <pebble.h>

// Größen passend zu MAX_LISTEN, MAX_NAME und MAX_MELDUNG in src/pkjs/index.js
#define MAX_LISTEN 50
#define NAME_BYTES 64
#define MELDUNG_BYTES 160
#define POSTEINGANG_BYTES 256
#define POSTAUSGANG_BYTES 64
#define RAND 24
#define ZEITLIMIT_MS 30000

typedef struct {
  char name[NAME_BYTES];
} Liste;

static Window *s_fenster;
static MenuLayer *s_menue;
static TextLayer *s_text;

static Liste *s_listen;       // was gerade angezeigt wird
static uint16_t s_anzahl;
static Liste *s_neu;          // wird gerade übertragen
static uint16_t s_neu_anzahl;
static uint16_t s_neu_da;     // so viele Einträge sind schon angekommen
static char s_meldung[MELDUNG_BYTES];
static AppTimer *s_wecker;    // läuft, solange auf das Handy gewartet wird

// --- Anzeige ---------------------------------------------------------------

static void zeige_meldung(const char *text) {
  strncpy(s_meldung, text, sizeof(s_meldung) - 1);
  s_meldung[sizeof(s_meldung) - 1] = '\0';
  text_layer_set_text(s_text, s_meldung);

  // Text senkrecht mittig setzen
  GRect flaeche = grect_inset(layer_get_bounds(window_get_root_layer(s_fenster)), GEdgeInsets(RAND));
  layer_set_frame(text_layer_get_layer(s_text), flaeche);
  int16_t hoehe = text_layer_get_content_size(s_text).h + 8;
  if (hoehe < flaeche.size.h) {
    flaeche.origin.y += (flaeche.size.h - hoehe) / 2;
    flaeche.size.h = hoehe;
    layer_set_frame(text_layer_get_layer(s_text), flaeche);
  }
  layer_set_hidden(text_layer_get_layer(s_text), false);
  layer_set_hidden(menu_layer_get_layer(s_menue), true);
}

static void wecker_aus(void) {
  if (s_wecker) {
    app_timer_cancel(s_wecker);
    s_wecker = NULL;
  }
}

static void zeit_abgelaufen(void *kontext) {
  s_wecker = NULL;
  zeige_meldung("Das Handy antwortet nicht. Select: erneut versuchen");
}

static void zeige_warten(void) {
  zeige_meldung("Lade Listen …");
  wecker_aus();
  s_wecker = app_timer_register(ZEITLIMIT_MS, zeit_abgelaufen, NULL);
}

static void zeige_listen(void) {
  if (s_anzahl == 0) {
    zeige_meldung("Keine Aufgabenlisten gefunden.");
    return;
  }
  layer_set_hidden(text_layer_get_layer(s_text), true);
  layer_set_hidden(menu_layer_get_layer(s_menue), false);
  menu_layer_reload_data(s_menue);
}

static uint16_t zeilen(MenuLayer *menue, uint16_t abschnitt, void *kontext) {
  return s_anzahl;
}

static void zeichne_zeile(GContext *ctx, const Layer *zelle, MenuIndex *index, void *kontext) {
  if (index->row < s_anzahl) {
    menu_cell_basic_draw(ctx, zelle, s_listen[index->row].name, NULL, NULL);
  }
}

// --- Verbindung zum Handy --------------------------------------------------

static void neu_laden(void) {
  DictionaryIterator *nachricht;
  if (app_message_outbox_begin(&nachricht) != APP_MSG_OK) {
    return;
  }
  dict_write_uint8(nachricht, MESSAGE_KEY_NEU_LADEN, 1);
  if (app_message_outbox_send() == APP_MSG_OK) {
    zeige_warten();
  }
}

static void verwirf_uebertragung(void) {
  free(s_neu);
  s_neu = NULL;
  s_neu_anzahl = 0;
  s_neu_da = 0;
}

static void empfangen(DictionaryIterator *nachricht, void *kontext) {
  Tuple *feld;

  if ((feld = dict_find(nachricht, MESSAGE_KEY_MELDUNG))) {
    wecker_aus();
    verwirf_uebertragung();
    zeige_meldung(feld->value->cstring);
    return;
  }

  if ((feld = dict_find(nachricht, MESSAGE_KEY_ANZAHL))) {
    verwirf_uebertragung();
    int32_t anzahl = feld->value->int32;
    if (anzahl < 0 || anzahl > MAX_LISTEN) {
      return;
    }
    // Ein Platz mehr, damit auch eine leere Übertragung gültig ist
    s_neu = calloc(anzahl + 1, sizeof(Liste));
    s_neu_anzahl = s_neu ? anzahl : 0;
    return;
  }

  Tuple *index = dict_find(nachricht, MESSAGE_KEY_INDEX);
  Tuple *name = dict_find(nachricht, MESSAGE_KEY_NAME);
  if (index && name && s_neu) {
    // Nur der Reihe nach annehmen; eine doppelt gesendete Nachricht überschreibt sich selbst
    int32_t i = index->value->int32;
    if (i >= 0 && i < s_neu_anzahl && i <= s_neu_da) {
      strncpy(s_neu[i].name, name->value->cstring, NAME_BYTES - 1);
      s_neu_da = i + 1;
    }
    return;
  }

  // Erst die vollständige Übertragung ersetzt die Anzeige
  if (dict_find(nachricht, MESSAGE_KEY_FERTIG) && s_neu && s_neu_da == s_neu_anzahl) {
    free(s_listen);
    s_listen = s_neu;
    s_anzahl = s_neu_anzahl;
    s_neu = NULL;
    wecker_aus();
    verwirf_uebertragung();
    zeige_listen();
  }
}

static void sendefehler(DictionaryIterator *nachricht, AppMessageResult grund, void *kontext) {
  wecker_aus();
  zeige_meldung("Keine Verbindung zum Handy. Select: erneut versuchen");
}

// --- Bedienung -------------------------------------------------------------

static void select_gedrueckt(ClickRecognizerRef taste, void *kontext) {
  // Steht eine Meldung da, lädt Select neu. Eine Liste öffnen folgt mit Meilenstein 2.
  if (!layer_get_hidden(text_layer_get_layer(s_text))) {
    neu_laden();
  }
}

static void hoch_gedrueckt(ClickRecognizerRef taste, void *kontext) {
  menu_layer_set_selected_next(s_menue, true, MenuRowAlignCenter, true);
}

static void runter_gedrueckt(ClickRecognizerRef taste, void *kontext) {
  menu_layer_set_selected_next(s_menue, false, MenuRowAlignCenter, true);
}

static void tasten(void *kontext) {
  window_single_click_subscribe(BUTTON_ID_SELECT, select_gedrueckt);
  window_single_repeating_click_subscribe(BUTTON_ID_UP, 150, hoch_gedrueckt);
  window_single_repeating_click_subscribe(BUTTON_ID_DOWN, 150, runter_gedrueckt);
}

// --- Aufbau ----------------------------------------------------------------

static void fenster_laden(Window *fenster) {
  Layer *wurzel = window_get_root_layer(fenster);

  s_menue = menu_layer_create(layer_get_bounds(wurzel));
  menu_layer_set_callbacks(s_menue, NULL, (MenuLayerCallbacks) {
    .get_num_rows = zeilen,
    .draw_row = zeichne_zeile,
  });
  menu_layer_set_highlight_colors(s_menue, GColorDarkGreen, GColorWhite);
  layer_add_child(wurzel, menu_layer_get_layer(s_menue));

  s_text = text_layer_create(layer_get_bounds(wurzel));
  text_layer_set_font(s_text, fonts_get_system_font(FONT_KEY_GOTHIC_24_BOLD));
  text_layer_set_text_alignment(s_text, GTextAlignmentCenter);
  text_layer_set_overflow_mode(s_text, GTextOverflowModeWordWrap);
  layer_add_child(wurzel, text_layer_get_layer(s_text));

  zeige_warten();
}

static void fenster_entladen(Window *fenster) {
  wecker_aus();
  text_layer_destroy(s_text);
  menu_layer_destroy(s_menue);
}

int main(void) {
  s_fenster = window_create();
  window_set_click_config_provider(s_fenster, tasten);
  window_set_window_handlers(s_fenster, (WindowHandlers) {
    .load = fenster_laden,
    .unload = fenster_entladen,
  });
  window_stack_push(s_fenster, true);

  app_message_register_inbox_received(empfangen);
  app_message_register_outbox_failed(sendefehler);
  app_message_open(POSTEINGANG_BYTES, POSTAUSGANG_BYTES);

  app_event_loop();

  app_message_deregister_callbacks();
  window_destroy(s_fenster);
  verwirf_uebertragung();
  free(s_listen);
}
