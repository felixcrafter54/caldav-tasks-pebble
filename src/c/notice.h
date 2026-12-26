#pragma once

// Shows a short message on top of everything, with a vibration. It goes away by itself or with any
// button. The text is copied.
void notice_show(const char *text);
// The same, but it stays until a button is pressed; Select calls retry.
void notice_show_retry(const char *text, void (*retry)(void));
