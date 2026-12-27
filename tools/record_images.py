#!/usr/bin/env python3
"""Records the GIFs and the screenshots of the lists and of marking a task for the store.

Needs the Python of pebble-tool, for example ~/.local/share/uv/tools/pebble-tool/bin/python. Start
tools/demo_server.py and set it as the server in the app on each emulator: http://localhost:5232, the
platform (such as emery) as the user, any password. Turn on My Day and Favorites there, too. Run
`pebble build`, then this. The emulators are recorded at the same time.
"""
import json
import os
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

from libpebble2.communication.transports.qemu.protocol import QemuButton, QemuPacket
from libpebble2.communication.transports.websocket import MessageTargetPhone, WebsocketTransport
from libpebble2.communication.transports.websocket.protocol import WebSocketRelayQemu
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SCREENSHOTS = os.path.join(ROOT, 'store', 'screenshots')
PLATFORMS = ('emery', 'flint', 'gabbro')
FRAME_TIME = .05
BUTTONS = QemuButton.Button

installing = threading.Lock()  # pebble-tool can't do it for two emulators at once

# What the emulator draws -> how it looks on the watch, as `pebble screenshot` corrects it
COLORS = {
    (0, 0, 0): (0, 0, 0), (85, 85, 85): (84, 84, 84), (170, 170, 170): (171, 171, 171),
    (255, 255, 255): (255, 255, 255), (0, 170, 255): (76, 180, 219), (0, 85, 170): (22, 99, 141),
    (0, 85, 85): (39, 81, 79), (0, 0, 85): (0, 30, 65),
}
OUTSIDE = len(COLORS)  # palette index of the transparent corners of a round display

# Button, how long to hold it in ms, how long to look at the result in s
PRESS, HOLD = 80, 700
COMPLETE = [
    (None, 0, 1.2), (BUTTONS.Down, PRESS, .9), (BUTTONS.Select, HOLD, 1.8),
    (BUTTONS.Down, PRESS, .9), (BUTTONS.Select, HOLD, 1.8),
]
SUBTASKS = [
    (None, 0, 1.2), (BUTTONS.Select, PRESS, 1.2), (BUTTONS.Down, PRESS, .5),
    (BUTTONS.Down, PRESS, .5), (BUTTONS.Down, PRESS, .9), (BUTTONS.Select, HOLD, 1.5),
    (BUTTONS.Down, PRESS, .8), (BUTTONS.Select, HOLD, 1.5), (BUTTONS.Back, PRESS, 2),
]


class Emulator:
    def __init__(self, platform):
        with open(os.path.join(tempfile.gettempdir(), 'pb-emulator.json')) as f:
            (info,) = json.load(f)[platform].values()
        self.socket = socket.create_connection(('127.0.0.1', info['qemu']['monitor']), 5)
        self.file = os.path.join(tempfile.gettempdir(), 'frame_%s.ppm' % platform)
        self.wait_for_prompt()
        self.phone = WebsocketTransport('ws://localhost:%d/' % info['pypkjs']['port'])
        self.phone.connect()

    def wait_for_prompt(self):
        answer = b''
        while not answer.endswith(b'(qemu) '):
            answer += self.socket.recv(4096)

    def command(self, text):
        self.socket.sendall(text.encode() + b'\n')
        self.wait_for_prompt()

    def hold(self, button):
        """Holds this button down, or none if it is 0."""
        data = QemuButton(state=button)
        packet = QemuPacket(data=data)
        packet.serialise()  # sets the protocol
        self.phone.send_packet(WebSocketRelayQemu(protocol=packet.protocol, data=data.serialise()),
                               target=MessageTargetPhone())

    def press(self, button):
        self.hold(button)
        time.sleep(PRESS / 1000)
        self.hold(0)

    def screen(self):
        self.command('screendump ' + self.file)
        with Image.open(self.file) as image:
            return image.convert('RGB')

    def record(self, steps):
        """Presses the buttons and returns [(seconds since the start, screen)]."""
        frames = []
        start = time.monotonic()
        end = 0
        for button, duration, pause in steps:
            if button:
                self.hold(button)
            release = end + duration / 1000
            end = release + pause
            while (now := time.monotonic() - start) < end:
                if button and now >= release:
                    self.hold(0)
                    button = None
                frames.append((now, self.screen()))
                time.sleep(max(0, FRAME_TIME - (time.monotonic() - start - now)))
        return frames + [(end, None)]


def as_on_watch(image):
    """Undoes the dimming of the backlight and corrects the colors."""
    brightest = max(high for _, high in image.getextrema())
    level = image.point([min(3, round(v * 3 / brightest)) * 85 for v in range(256)] * 3)
    colors = {color for _, color in level.getcolors()}
    if not colors <= COLORS.keys():
        raise ValueError('Unknown colors: %s' % (colors - COLORS.keys()))
    palette = list(COLORS)
    result = Image.new('P', image.size)
    result.putpalette([v for color in COLORS.values() for v in color] + [0, 0, 0])
    pixels = level.load()
    center = (image.width - 1) / 2
    is_round = image.width == image.height
    for y in range(image.height):
        for x in range(image.width):
            outside = is_round and (x - center) ** 2 + (y - center) ** 2 > (image.width / 2) ** 2
            result.putpixel((x, y), OUTSIDE if outside else palette.index(pixels[x, y]))
    return result


def save_gif(frames, path):
    images, starts = [], []
    last = None
    for when, image in frames[:-1]:
        if last and image.tobytes() == last.tobytes():
            continue
        last = image
        image = as_on_watch(image)
        if not images or image.tobytes() != images[-1].tobytes():
            images.append(image)
            starts.append(when)
    starts.append(frames[-1][0])
    durations = [max(20, round((b - a) * 100) * 10) for a, b in zip(starts, starts[1:])]
    images[0].save(path, save_all=True, append_images=images[1:], duration=durations, loop=0,
                   transparency=OUTSIDE, disposal=1)
    print(os.path.basename(path), len(images), 'frames,', os.path.getsize(path) // 1024, 'KB')


def open_app(platform):
    """Starts the app anew, so that it shows nothing from the last recording."""
    urllib.request.urlopen(urllib.request.Request('http://localhost:5232/%s/' % platform, b'')).close()
    with installing:
        subprocess.run(['pebble', 'install', '--emulator', platform], cwd=ROOT, check=True,
                       stdout=subprocess.DEVNULL)
    time.sleep(3)
    return Emulator(platform)


def open_home(emulator):
    """Opens the list the app starts on, the first one of the server."""
    emulator.press(BUTTONS.Select)
    time.sleep(4)
    return emulator


def move(emulator, button, rows):
    for _ in range(rows):
        emulator.press(button)
        time.sleep(1)


def save_picture(emulator, path):
    as_on_watch(emulator.screen()).save(path, optimize=True, transparency=OUTSIDE)
    print(os.path.basename(path))


def record_gifs(platform):
    path = os.path.join(SCREENSHOTS, platform)
    complete = open_home(open_app(platform)).record(COMPLETE)
    subtasks = open_home(open_app(platform)).record(SUBTASKS)
    save_gif(complete, path + '_1_complete.gif')
    save_gif(subtasks, path + '_2_subtasks.gif')


def take_pictures(platform):
    path = os.path.join(SCREENSHOTS, platform)
    # My Day is the first row, Favorites the second. The selected row is in the middle of a round display, so
    # there the second one leaves less of it empty.
    row = 1 if platform == 'gabbro' else 0
    emulator = open_app(platform)
    time.sleep(3)
    move(emulator, BUTTONS.Up, 2 - row)
    save_picture(emulator, path + '_3_lists.png')
    move(emulator, BUTTONS.Down, 2 - row)
    open_home(emulator)
    emulator.press(BUTTONS.Select)  # a favorite already
    time.sleep(2)
    move(emulator, BUTTONS.Up, 2)
    emulator.press(BUTTONS.Select)  # marks it for My Day
    time.sleep(3)
    move(emulator, BUTTONS.Down, row)
    save_picture(emulator, path + '_4_mark.png')


def record(platform):
    record_gifs(platform)
    take_pictures(platform)


if __name__ == '__main__':
    with ThreadPoolExecutor() as pool:
        list(pool.map(record, sys.argv[1:] or PLATFORMS))
