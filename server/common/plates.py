"""
Indian number plates: which formats there are, and which plate was meant when a camera could not see every sign clearly.

Two formats are known: GJ 01 AB 1234 (state, office, letters, number)
and 22 BH 1234 AA (year, BH, number, letters).
"""
import math
import re

import numpy as np

STATES = ('AN AP AR AS BR CG CH DD DL DN GA GJ HP HR JH JK KA KL LA LD MH ML MN MP MZ '
          'NL OD OR PB PY RJ SK TN TR TS UA UK UP WB').split()
USUAL = re.compile(r'^([A-Z]{2})(\d{1,2})([A-Z]{1,3})(\d{4})$')
BHARAT = re.compile(r'^(\d{2})(BH)(\d{4})([A-Z]{1,2})$')


def clean(plate):
    return re.sub(r'[^A-Z0-9]', '', str(plate or '').upper())


def is_valid(plate):
    plate = clean(plate)
    usual = USUAL.match(plate)
    return bool(usual and usual[1] in STATES or BHARAT.match(plate))


def pretty(plate):
    plate = clean(plate)
    parts = USUAL.match(plate) or BHARAT.match(plate)
    return ' '.join(parts.groups()) if parts else plate


# ---------- From what was read to the plate that was meant ----------

SIGNS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'

# A is a letter, 9 a digit. A less usual shape starts with a small handicap, so it only wins if it fits better.
SHAPES = {'AA99AA9999': 0, 'AA99A9999': 0.02, '99AA9999AA': 0.05, 'AA9AA9999': 0.05, 'AA9A9999': 0.05,
          '99AA9999A': 0.1, 'AA9AAA9999': 0.3, 'AA99AAA9999': 0.3}
IN_DELHI = {'AA9AAA9999': 0, 'AA99AAA9999': 0.05}  # DL 3S AB 1234: the first letter is the kind of vehicle
LEFT_OUT = 0.2  # handicap for each sign that belongs to no plate, such as a screw or the edge of the plate

# Signs that are taken for one another, and how much of the certainty remains: read, meant, share
FOR_A_DIGIT = [('O', '0', 0.9), ('I', '1', 0.9)] + [
    (read, meant, 0.5) for read, meant in ('D0', 'Q0', 'L1', 'Z2', 'A4', 'S5', 'G6', 'T7', 'B8')]
FOR_A_LETTER = [('0', 'O', 0.9), ('1', 'I', 0.9)] + [
    (read, meant, 0.5) for read, meant in ('0D', '0Q', 'OD', 'OQ', '2Z', '4A', '5S', '6G', '7T', '7Z', '8B')] + [
    (read, meant, 0.3) for read, meant in ('1T', '1J', '1L', 'IT', 'IJ', 'IL')]


def _table(mistakes, allowed):
    table = np.eye(36) * [sign in allowed for sign in SIGNS]
    for read, meant, share in mistakes:
        table[SIGNS.index(read), SIGNS.index(meant)] = share
    return table


AS_DIGIT = _table(FOR_A_DIGIT, SIGNS[:10])
AS_LETTER = _table(FOR_A_LETTER, SIGNS[10:])
# The letters before the number are hardly ever I or O, because these look like 1 and 0
IN_SERIES = AS_LETTER * [0.15 if sign in 'IO' else 1 for sign in SIGNS]


def signs(text):
    """The rows for best_fit() when the text is certain."""
    return np.array([[float(sign == known) for known in SIGNS] for sign in clean(text)]).reshape(-1, 36)


def best_fit(seen):
    """
    The plate that was most likely meant, and how sure that is: ('GJ01AB1234', 0.93), or ('', 0.0) if none fits.

    seen has a row for each sign that was read, with the probabilities of 0 to 9 and A to Z. The place decides what a
    sign can be: where the format wants a digit, an O was a 0. Signs at both ends may be left out.
    """
    seen = np.asarray(seen, float).reshape(-1, 36)
    digit, letter, series = (np.log(seen @ table + 1e-4) for table in (AS_DIGIT, AS_LETTER, IN_SERIES))
    best, plate = -math.inf, ''
    for shape, handicap in SHAPES.items():
        spare = len(seen) - len(shape)
        for start in range(spare + 1):
            rows = [(digit if want == '9' else series)[start + n] for n, want in enumerate(shape)]
            guess = [SIGNS[int(row.argmax())] for row in rows]
            fixed = 2 if shape.startswith('99') else 0  # BH stands after the year, a state at the beginning
            pairs = ['BH'] if fixed else STATES
            at = start + fixed
            guess[fixed:fixed + 2] = max(pairs, key=lambda pair: _pair(letter, at, pair))
            score = (sum(float(row.max()) for n, row in enumerate(rows) if n not in (fixed, fixed + 1))
                     + _pair(letter, at, guess[fixed:fixed + 2])) / len(shape)
            unusual = IN_DELHI.get(shape, handicap) if guess[:2] == ['D', 'L'] else handicap
            score -= unusual + LEFT_OUT * spare
            if score > best:
                best, plate = score, ''.join(guess)
    return (plate, round(math.exp(best), 3)) if plate else ('', 0.0)


def _pair(letter, at, pair):
    return float(letter[at, SIGNS.index(pair[0])] + letter[at + 1, SIGNS.index(pair[1])])
