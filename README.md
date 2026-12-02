# Rubik's Cube Solver — make.fun entry

Pure TypeScript Kociemba two-phase solver, no dependencies, no network.
Entry for `rubiks-cube-solver-01-run-20261129` (make.fun, account @cheng-cheng).

## Run

```sh
node main.ts
```

Reads cubes from `$MAKEFUN_INPUT_DIR` (default `/input`), writes solutions to
`$MAKEFUN_OUTPUT_DIR` (default `/output`). Also accepts cube strings / files
as argv, and stdin when piped.

## Input (robust to several layouts)

- A file holding a 54-letter facelet string in Kociemba order
  (faces U,R,F,D,L,B), one per line, or several in one file.
- A JSON file (array / object) holding such strings, or scramble move strings.
- A scramble move string such as `R U R' U2 F ...` (also accepted per line).
- Colour-letter strings are accepted too: the six centre facelets define
  which colour belongs to which face, and the string is mapped to U/R/F/D/L/B.

## Output

- `solution.txt` and `answers.txt`: one solution per line, in input order.
- `solution_<basename>.txt` (and `<basename>.txt`) per input file.
- Solutions are also printed to stdout, one per line.
- A solution is a space-separated move string in half-turn metric
  (`U`, `U2`, `U'` each count as 1 move).

## Solver

Kociemba two-phase, implemented from scratch in `main.ts`:

- Cube as cubies (corner/edge permutation + orientation), moves derived
  from 3-D rotations of the 54 facelets — no copied move tables.
- Phase-1 coordinates twist (2187), flip (2048), slice (495) with BFS
  pruning tables; phase-2 coordinates corner permutation (40320),
  UD-edge permutation (40320), slice-edge permutation (24), also BFS-pruned.
- All tables are generated at runtime (a few seconds) from the move tables.
- Search is iterative-deepening DFS with a canonical move ordering
  (no same-face repeats, opposite faces in one canonical order).
- After the shortest phase-1 + phase-2 solution is found, the solver tries
  other phase-1 solutions at the same depth and 1–3 moves longer, and the
  inverse cube, and keeps the shortest.
- Pruning uses combined tables (slice+twist, slice+flip, corner-perm+slice,
  UD-edge-perm+slice), each the exact distance in two coordinates at once —
  this is what makes the search fast (tens of thousands of nodes, not
  millions). Edge orientation uses the first-face definition, which is the
  well-defined coordinate (a piece-primary definition cannot distinguish
  the two orientations of a slice edge in a UD slot).
- Deterministic: fixed move order and node-count budgets decide the search;
  wall-clock is only an emergency abort (55 s for the whole run).

## Test results (local, Node 24, 1 CPU shared)

Two independent 10-cube sets of random 16–18-move scrambles (no cancelling
neighbours), each solution verified by applying it to the cube — it must
return to solved. The facelet set was additionally verified with an
independent Python facelet implementation.

- Scramble set (seed 20261201): 10/10 solved, **mean 20.2 moves, max 22,
  min 14**, lengths `[20, 14, 21, 21, 21, 21, 20, 22, 22, 20]`,
  total run ≈ 5–10 s wall (tables ≈ 1.5–3.7 s + ≈ 0.1–1.4 s per cube),
  well under the 60 s limit.
- Facelet-string set (seed 777, 54-char Kociemba strings, independently
  generated and verified in Python): 10/10 solved, **mean 19.2, max 22,
  min 10**.
- Determinism: two full runs produce byte-identical stdout,
  `solution.txt` and `answers.txt`.
- Also tested: JSON input (`{"cubes": [...]}`), a single `cube.txt`,
  scramble-move input, and duplicate cubes in different files (identical
  solutions).

## Files

- `main.ts` — the whole solver (entry point, run with `node main.ts`)
- `LICENSE` — MIT
- `.makefun/owner.json` — wallet claim for the @cheng-cheng account
