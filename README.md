# diff-speed-01-run-20261126-v1

[![make.fun](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/yiw8551/diff-speed-01-run-20261126-v1/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/yiw8551/diff-speed-01-run-20261126-v1/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

A fast drop-in for makefun-diff 1.0.0: for each case's `{ old, new }` texts,
`solve.js` returns exactly the patch makefun-diff returns, as one JSON string.
`main.ts` reads every case from `/input/cases.json` and writes
`/output/answers.json`.

How it is faster: lines are interned to integer ids once, then Myers's greedy
search — same rule as the reference (common prefix, then common suffix, then
the greedy search, furthest into the old text on each diagonal, deletion
winning a tie, no move past either text's end, no edge-diagonal pruning,
every run of equal lines followed as far as it goes) — runs over typed arrays
instead of allocating a path object per (depth, diagonal). The V history is
kept as one small slice per depth so the winning path is recovered by walking
the same choices backwards. The patch is then built exactly as the reference
builds it (hunks, 3 lines of context, `%` after a line with no trailing
newline).

Run locally with the kit's practice set:

```sh
MAKEFUN_INPUT_DIR=<kit>/practice/input MAKEFUN_OUTPUT_DIR=<out> node main.ts
```
