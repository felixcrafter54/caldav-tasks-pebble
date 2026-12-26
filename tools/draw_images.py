#!/usr/bin/env python3
"""Draws the menu icon for the watch, and the icons and banners for the store.

Needs Pillow, the Lato font (Debian and Ubuntu: fonts-lato) and the GIFs in store/screenshots.
"""
import os

from PIL import Image, ImageDraw, ImageFont, ImageSequence

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
GREEN = (31, 111, 74, 255)  # as on the settings page
WHITE = (255, 255, 255, 255)
BLACK = (0, 0, 0, 255)
LIGHT_GREEN = (205, 232, 217, 255)
BEZEL = (22, 26, 24, 255)
FONT = '/usr/share/fonts/truetype/lato/Lato-%s.ttf'
SCALE = 8  # drawn larger and scaled down, for smooth edges


def line(draw, points, width, color):
    """A line with round ends and corners."""
    draw.line(points, fill=color, width=round(width), joint='curve')
    r = width / 2
    for x, y in points:
        draw.ellipse((x - r, y - r, x + r, y + r), fill=color)


def store_icon(size):
    """A completed task with two subtasks below it."""
    s = size * SCALE
    image = Image.new('RGBA', (s, s), GREEN)
    draw = ImageDraw.Draw(image)

    def at(*points):
        return [(x * s / 100, y * s / 100) for x, y in points]

    def circle(x, y, r, **style):
        draw.ellipse([v * s / 100 for v in (x - r, y - r, x + r, y + r)], **style)

    circle(30, 30, 15, fill=WHITE)
    line(draw, at((23, 30.5), (28, 35.5), (37, 25)), s * .05, GREEN)
    line(draw, at((55, 30), (83, 30)), s * .07, WHITE)
    for y in (58, 80):
        circle(43, y, 7.5, outline=WHITE, width=round(s * .04))
        line(draw, at((60, y), (83, y)), s * .06, WHITE)
    return image.resize((size, size), Image.LANCZOS).convert('RGB')


def menu_icon():
    """A checked circle. The white area keeps it visible on dark backgrounds."""
    s = 25 * SCALE
    image = Image.new('RGBA', (s, s), (255, 255, 255, 0))
    draw = ImageDraw.Draw(image)
    draw.ellipse((SCALE, SCALE, s - SCALE - 1, s - SCALE - 1), fill=WHITE, outline=BLACK, width=round(2.5 * SCALE))
    line(draw, [(x * SCALE, y * SCALE) for x, y in ((7.5, 13), (11, 16.5), (17.5, 9))], 2.5 * SCALE, BLACK)
    return image.resize((25, 25), Image.LANCZOS)


def watch_screen(platform, height):
    """The screen after the first task was completed in the GIF."""
    with Image.open(os.path.join(ROOT, 'store', 'screenshots', platform + '_1_complete.gif')) as gif:
        when = 0
        for frame in ImageSequence.Iterator(gif):
            when += frame.info['duration']
            if when > 3700:
                break
        screen = frame.convert('RGBA')
    # Enlarged without blur first, to keep the pixels of the text sharp
    screen = screen.resize((screen.width * 8, screen.height * 8), Image.NEAREST)
    return screen.resize((round(height * screen.width / screen.height), height), Image.LANCZOS)


def banner(platform):
    """The name on the left, the app on this watch on the right."""
    s = 4
    image = Image.new('RGBA', (720 * s, 320 * s), GREEN)
    draw = ImageDraw.Draw(image)
    draw.text((40 * s, 158 * s), 'CalDAV Tasks', WHITE, ImageFont.truetype(FONT % 'Black', 58 * s), 'ls')
    draw.text((42 * s, 202 * s), 'Your task lists on your wrist', LIGHT_GREEN,
              ImageFont.truetype(FONT % 'Medium', 26 * s), 'ls')
    screen = watch_screen(platform, 256 * s)
    x, y = 562 * s - screen.width // 2, 32 * s
    edge = 12 * s
    around = (x - edge, y - edge, x + screen.width + edge, y + screen.height + edge)
    if screen.width == screen.height:
        draw.ellipse(around, fill=BEZEL)
    else:
        draw.rounded_rectangle(around, 22 * s, fill=BEZEL)
    image.paste(screen, (x, y), screen)
    return image.resize((720, 320), Image.LANCZOS).convert('RGB')


def save(image, *path):
    image.save(os.path.join(ROOT, *path), optimize=True)


save(menu_icon(), 'resources', 'images', 'menu_icon.png')
save(store_icon(80), 'store', 'icon_small_80.png')
save(store_icon(144), 'store', 'icon_large_144.png')
for name in ('emery', 'flint', 'gabbro'):
    save(banner(name), 'store', 'banner_%s.png' % name)
