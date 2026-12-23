"""Independent position-group check. Optional dependency: sympy."""
from itertools import product, combinations
from math import factorial
from sympy.combinatorics import Permutation, PermutationGroup

points = [p for p in product(range(-1, 2), repeat=4) if any(p)]
turns = []
for axis, side in product(range(4), (-1, 1)):
    for a, b in combinations(sorted(set(range(4)) - {axis}), 2):
        image = []
        for p in points:
            q = list(p)
            if p[axis] == side:
                q[a], q[b] = -p[b], p[a]
            image.append(points.index(tuple(q)))
        turns.append(Permutation(image))
group = PermutationGroup(turns)
order = group.order()
print(len(turns), sorted(map(len, group.orbits())), order)
assert order == factorial(16)*factorial(32)*factorial(24)//4
