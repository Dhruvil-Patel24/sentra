"""
Which helmet model is in use, and how good it is.

A model is two files in weights/: helmet-v1.pt, and helmet-v1.json with its scores on the test photos.
training.py writes both, on this computer or in Colab. Copying the two files here is enough to install a model.
"""
import json
import re

import numpy as np
from django.conf import settings

from common import db

LOWEST = 0.6    # a head below this is 'not sure' and never counts
GOAL = 0.9      # of 100 cases, at least 90 have to be right
ENOUGH = 0.05   # a level that catches fewer bare heads than this says nothing: nobody reported, nobody wrong
START_AT = 0.7  # the level for a model that does not reach the goal at any level


def all_versions():
    """The card of every installed model, the newest first."""
    cards = [{**json.loads(file.read_text('utf-8')), 'name': file.stem}
             for file in settings.WEIGHTS_DIR.glob('helmet-v*.json') if file.with_suffix('.pt').is_file()]
    return sorted(cards, key=lambda card: int(re.sub(r'\D', '', card['name']) or 0), reverse=True)


def in_use():
    cards, chosen = all_versions(), db.option('model')
    return next((card for card in cards if card['name'] == chosen), cards[0] if cards else None)


def start_at(card):
    """The lowest level from which this model reaches the goal, there and at every level above it."""
    level = None
    for sure in reversed(card['curve']['sure']) if card else ():
        right, caught = at(card, sure)
        if caught < ENOUGH:
            continue
        if right < GOAL:
            break
        level = sure
    return max(LOWEST, level) if level else START_AT


def threshold(card):
    """How sure the model must be about a case: what an officer chose, or else what its scores ask for."""
    return db.option('threshold') or start_at(card)


def at(card, sure):
    """(right, caught): the share of cases that are right and of bare heads that are found, measured on test photos."""
    curve = card['curve']
    return tuple(round(float(np.interp(sure, curve['sure'], curve[name])), 4) for name in ('right', 'caught'))


def good_enough(card, sure):
    """The gate: below the goal the live view works, but no case is opened by itself."""
    if not card:
        return False
    right, caught = at(card, sure)
    return right >= GOAL and caught >= ENOUGH
