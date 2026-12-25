// All 80 non-core positions must be covered. The two checkerboard colors
// each have 40 units. The 16 corners and 8 cell centers need 24 visits.
const keys = ['O', 'T', 'L', 'S', 'B', 'D', 'I'];
export const invalidBag = (reason) => ({ status: 'invalid_bag', rule: 'input', reason });
const impossible = (rule, reason) => ({ status: 'provably_impossible', rule, reason });

const centerLimit = () =>
  impossible(
    'centers',
    'Each intrinsic I uses two cell centers. The eight centers allow at most four I pieces.',
  );
const lengthLimit = () =>
  impossible(
    'length',
    'An extrinsic I needs four positions in a row. Each axis has only three. Choose Intrinsic or Unfoldable to allow straight pieces across cells.',
  );

export function evaluateBag(counts, shapeRule = 'extrinsic') {
  if (
    !counts ||
    typeof counts !== 'object' ||
    Array.isArray(counts) ||
    Object.entries(counts).some(([key, n]) => !keys.includes(key) || !Number.isInteger(n) || n < 0)
  )
    return invalidBag('Use whole, nonnegative counts for O, T, L, S, B, D or I.');
  const bag = Object.fromEntries(keys.map((k) => [k, Object.hasOwn(counts, k) ? counts[k] : 0]));
  if (Object.values(bag).reduce((a, b) => a + b, 0) !== 20)
    return invalidBag('An exact bag must contain 20 pieces.');
  const { O, T, S, B, I } = bag;
  const surface = shapeRule === 'intrinsic' || shapeRule === 'unfoldable';
  if (I && !surface) return { ...lengthLimit(), bag };
  if (shapeRule === 'intrinsic' && I > 4) return { ...centerLimit(), bag };
  if ((T + B) % 2)
    return {
      ...impossible(
        'parity',
        `T + Branch is ${T + B}. It must be even to balance the two checkerboard colors.`,
      ),
      bag,
    };

  // O and S/Z cover one special position. The other shapes cover at
  // most two. Extrinsic T and Branch need opposite majorities for two.
  // Unfolding transfers the two-center Branches to T. In either surface rule T can
  // reach two with either majority, and each remaining Branch covers <= 1.
  const maxCoverage = 40 - (O + S) - (surface ? B : Math.abs(T - B) / 2);
  const result =
    maxCoverage < 24
      ? impossible(
          'coverage',
          O === 20
            ? 'Each O covers exactly one corner or cell center. The 20 squares can cover only 20 of the 24 required positions.'
            : surface
              ? `O + S/Z + Branch = ${O + S + B}. At most ${maxCoverage} of 24 corners and cell centers can be covered.`
              : `O + S/Z = ${O + S}, |T − Branch| = ${Math.abs(T - B)}. At most ${maxCoverage} of 24 corners and cell centers can be covered.`,
        )
      : {
          status: 'not_proven_impossible',
          rule: null,
          reason: 'Shape counts pass the necessary checks. A search is still needed.',
        };
  return { ...result, bag, maxCoverage, requiredCoverage: 24 };
}

// Called with validated ranges. For each possible even T+B, test just
// the completion maximizing coverage. These are independent intervals.
export function evaluateShapeRanges(ranges, shapeRule = 'extrinsic') {
  const intrinsic = shapeRule === 'intrinsic';
  const [[o, O], [t, T], [l, L], [s, S], [b, B], [d, D], [i, limit]] = keys.map((k) => ranges[k] ?? [0, 20]);
  const I = shapeRule === 'unfoldable' ? limit : intrinsic ? Math.min(4, limit) : 0;
  if (i > I || T + B + O + S + L + D + I < 20) return intrinsic ? centerLimit() : lengthLimit();
  const first = Math.max(t + b, 20 - O - S - L - D - I),
    last = Math.min(T + B, 20 - o - s - l - d - i);
  let best;
  for (let h = first + (first % 2); h <= last; h += 2) {
    const tee =
      intrinsic || shapeRule === 'unfoldable'
        ? Math.min(T, h - b)
        : Math.max(t, h - B, Math.min(h / 2, T, h - b));
    const zig = Math.max(o + s, 20 - h - L - D - I);
    const straight = Math.max(i, 20 - h - zig - L - D);
    const square = Math.max(o, zig - S),
      elbow = Math.max(l, 20 - h - zig - D - straight);
    const result = evaluateBag(
      {
        O: square,
        S: zig - square,
        T: tee,
        B: h - tee,
        L: elbow,
        D: 20 - h - zig - elbow - straight,
        I: straight,
      },
      shapeRule,
    );
    if (result.status === 'not_proven_impossible') return result;
    if (!best || result.maxCoverage > best.maxCoverage) best = result;
  }
  if (!best)
    return impossible(
      'parity',
      `The ranges force T + Branch to be ${first}. It must be even to balance the two checkerboard colors.`,
    );
  return first === last ? best : { ...best, reason: 'Even the best balanced completion fails. ' + best.reason };
}
