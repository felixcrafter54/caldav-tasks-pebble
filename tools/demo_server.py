#!/usr/bin/env python3
"""A CalDAV server with made-up tasks for the store images. Only for this machine.

Knows just enough CalDAV for the app and keeps everything in memory. Accepts any user and password.
Every user has tasks of their own; POST /<user>/ brings them back to the start. Listens on port 5232, or
on the one given as the first argument.
"""
import base64
import datetime
import re
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from xml.sax.saxutils import escape

PORT = int(sys.argv[1]) if sys.argv[1:] and sys.argv[1].isdigit() else 5232

# list -> [(title, completed, subtasks)]
LISTS = {
    'Home': [
        ('Plan the birthday party', False, [
            ('Send invitations', True), ('Order the cake', False), ('Choose the music', False)]),
        ('Water the plants', False, []),
        ('Call the dentist', False, []),
        ('Return the library books', False, []),
        ('Fix the bike light', True, []),
        ('Buy a new light bulb', True, []),
        ('Clean the windows', True, []),
        ('Book the train', True, []),
        ('Sort the photos', True, []),
    ],
    'Work': [('Prepare the slides', False, [])],
    'Shopping': [('Oat milk', False, []), ('Coffee', False, [])],
    'Mixed': [('Bread', False, []), ('Apples', False, [('Red ones', False)]), ('Tax return', False, []),
              ('Printer paper', False, []), ('Feed the cat', False, []), ('Milk', True, [])],
    'Holidays': [('Pack the tent', False, [])],
}

TODAY = datetime.date.today()


def due_in(days):
    return (TODAY + datetime.timedelta(days)).strftime('%Y%m%d')


# title -> more properties, for the timeline, My Day, favorites and categories
EXTRAS = {
    'Bread': ['CATEGORIES:Groceries'], 'Apples': ['CATEGORIES:Groceries'], 'Milk': ['CATEGORIES:Groceries'],
    'Tax return': ['CATEGORIES:Paperwork'], 'Printer paper': ['CATEGORIES:Groceries,Paperwork'],
    'Water the plants': ['CATEGORIES:MYDAY-%s' % TODAY, 'DUE;VALUE=DATE:' + due_in(0)],
    'Call the dentist': ['PRIORITY:1', 'DUE;TZID=Europe/Berlin:%sT093000' % due_in(1)],
    'Return the library books': ['CATEGORIES:FAVORITE,MYDAY-%s' % (TODAY - datetime.timedelta(1))],
    'Plan the birthday party': ['PRIORITY:2', 'DUE:%sT160000' % due_in(2)],
    'Prepare the slides': ['CATEGORIES:Office,MYDAY-%s' % TODAY, 'PRIORITY:1', 'DUE:%sT140000Z' % due_in(1)],
    'Coffee': ['CATEGORIES:MYDAY-%s' % TODAY],
}

tasks = {}  # path -> [etag, iCalendar text]


def ical(uid, title, number, done, parent=None):
    lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//demo//EN', 'BEGIN:VTODO', 'UID:' + uid,
             'SUMMARY:' + title, 'CREATED:20260101T0000%02dZ' % number,
             'X-APPLE-SORT-ORDER:%d' % number] + EXTRAS.get(title, [])
    if parent:
        lines.append('RELATED-TO:' + parent)
    if done:
        lines += ['STATUS:COMPLETED', 'COMPLETED:20260102T0000%02dZ' % (59 - number)]
    return '\r\n'.join(lines + ['END:VTODO', 'END:VCALENDAR', ''])


def reset(home):
    for path in [path for path in tasks if path.startswith(home)]:
        del tasks[path]
    for name, roots in LISTS.items():
        number = 0
        for title, done, subtasks in roots:
            root = '%s-%d' % (name.lower(), number)
            for uid, text, checked, parent in [(root, title, done, None)] + [
                    ('%s-%d' % (root, i), text, checked, root)
                    for i, (text, checked) in enumerate(subtasks)]:
                path = '%s%s/%s.ics' % (home, name.lower(), uid)
                tasks[path] = [1, ical(uid, text, number, checked, parent)]
                number += 1


def response(href, prop):
    return ('<d:response><d:href>%s</d:href><d:propstat><d:prop>%s</d:prop>'
            '<d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>' % (escape(href), prop))


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def home(self):
        """The folder of the user's lists, with tasks in it."""
        login = base64.b64decode(self.headers.get('Authorization', '').partition(' ')[2]).decode()
        home = '/%s/' % (login.partition(':')[0] or 'demo')
        if not any(path.startswith(home) for path in tasks):
            reset(home)
        return home

    def body(self):
        return self.rfile.read(int(self.headers.get('Content-Length') or 0)).decode()

    def answer(self, status, text='', etag=None):
        data = text.encode()
        self.send_response(status)
        self.send_header('Content-Length', str(len(data)))
        if etag:
            self.send_header('ETag', '"%d"' % etag)
        self.end_headers()
        self.wfile.write(data)

    def multistatus(self, responses):
        self.answer(207, '<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" '
                         'xmlns:c="urn:ietf:params:xml:ns:caldav">%s</d:multistatus>' % ''.join(responses))

    def do_GET(self):
        self.answer(200)

    def do_POST(self):
        self.body()
        reset(self.path)
        self.answer(204)

    def do_PROPFIND(self):
        self.body()
        home = self.home()
        if self.headers.get('Depth') != '1':
            return self.multistatus([response(self.path, '<c:calendar-home-set><d:href>%s</d:href>'
                                                         '</c:calendar-home-set>' % home)])
        self.multistatus(response(
            '%s%s/' % (home, name.lower()),
            '<d:resourcetype><d:collection/><c:calendar/></d:resourcetype><d:displayname>%s</d:displayname>'
            '<c:supported-calendar-component-set><c:comp name="VTODO"/>'
            '</c:supported-calendar-component-set>' % name) for name in LISTS)

    def do_REPORT(self):
        self.home()
        uid = re.search(r'<c:text-match[^>]*>([^<]*)<', self.body())
        self.multistatus(
            response(path, '<d:getetag>"%d"</d:getetag><c:calendar-data>%s</c:calendar-data>'
                     % (etag, escape(text)))
            for path, (etag, text) in tasks.items()
            if path.startswith(self.path) and (not uid or 'UID:%s\r\n' % uid[1] in text))

    def do_PUT(self):
        text = self.body()
        old = tasks.get(self.path)
        wanted = self.headers.get('If-Match')
        if (old and self.headers.get('If-None-Match')) or (wanted and (not old or wanted != '"%d"' % old[0])):
            return self.answer(412)
        tasks[self.path] = [old[0] + 1 if old else 1, text]
        self.answer(204 if old else 201, etag=tasks[self.path][0])

    def log_message(self, *args):
        if '-v' in sys.argv:
            super().log_message(*args)


if __name__ == '__main__':
    ThreadingHTTPServer(('127.0.0.1', PORT), Handler).serve_forever()
