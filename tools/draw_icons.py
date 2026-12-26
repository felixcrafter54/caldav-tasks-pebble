#!/usr/bin/env python3
"""Draws the app's icons: the menu icon for the watch and the two store icons. Needs Pillow."""
import os

from PIL import Image, ImageDraw

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
GREEN = (31, 111, 74, 255)  # as on the settings page
WHITE = (255, 255, 255, 255)
BLACK = (0, 0, 0, 255)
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


def save(image, *path):
    image.save(os.path.join(ROOT, *path), optimize=True)


save(menu_icon(), 'resources', 'images', 'menu_icon.png')
save(store_icon(80), 'store', 'icon_small_80.png')
save(store_icon(144), 'store', 'icon_large_144.png')
