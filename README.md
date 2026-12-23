# Pinch Sweep

**Both ends clear a 10 K target. Inside the exchanger, the cold stream is 10 K hotter than the hot stream.** Find temperature crosses in two countercurrent T–Q profiles, even when the streams use different sampling points.

[Open the worksheet](https://4onv.github.io/pinch-sweep/) · [Download the offline HTML](https://github.com/4onv/pinch-sweep/releases/latest/download/index.html) · [Get the CLI and example tables](https://github.com/4onv/pinch-sweep/releases/latest)

![Synthetic heat exchanger with a temperature cross at 600 kW and a table tracing values to input rows](preview.png)

## Two checks, two different questions

1. **Do the duties agree?** Compare both cumulative heat totals with an independently supplied solved duty. A mismatch stops the profile comparison. The program reports side minus solved, without stretching either axis.
2. **Where is the smallest temperature difference?** Align every point on both curves. Select **Approach (K)** to inspect the gap. Select a table row to trace the temperatures to the original lines, or **Go to minimum** to return to the first worst point.

The [synthetic cross](synthetic.csv) starts with end gaps of 40 K and 25 K. The minimum is −10 K at 600 kW. The cold temperature exceeds the hot temperature between approximately 392.593 and 714.286 kW. In **Import profile**, try **Synthetic plateau** instead. It has a 12 K minimum. Set the target to 13 K to see a shortfall without a temperature cross.

## Compare sampling grids

Open **Compare sampling grids → Compare with endpoints only** on the synthetic example. The endpoints alone predict a minimum of 25 K at 1,000 kW. Adding the interior samples changes it by −35 K and moves it by −400 kW, revealing a cross. Reproduce with Node.js 22 or newer.

    node pinch.js --compare coarse.csv synthetic.csv 1000 10

For two exports, load the first, **Pin current profile**, then import the second. Reference points remain fixed until replaced or cleared. Both are checked against the same solved duty and target on every run. A mismatch on either side suppresses deltas. Use matching stream conditions. The tool cannot verify the runs represent the same unit or prove grid convergence.

CLI syntax is `--compare REFERENCE CURRENT DUTY_KW [MIN_K]`. Exit 1 if either audit flags a problem, 2 for invalid input, otherwise 0. JSON includes both audits and current minus reference changes in minimum gap and its first location. Browser JSON stores the reference under comparison alongside the current report. CSV remains current-only.

## Bring a profile

Paste unquoted CSV or tab-separated rows including this header. The example below is synthetic.

```csv
side,q_kw,t_c
hot,0,170
hot,400,95
hot,750,90
hot,1000,65
cold,0,25
cold,200,80
cold,600,105
cold,1000,145
```

- Start each side at **its own inlet** with zero cumulative duty. Use positive heat released on the hot side and positive heat absorbed on the cold side. Supply increasing cumulative kW within each side. The rows may be interleaved.
- If both exported curves already use a common axis starting at the cold inlet, reverse the hot rows and replace each hot coordinate with its own total minus that coordinate before importing.
- Use °C for both temperatures. Hot temperatures may stay level or decrease along the hot stream. Cold temperatures may stay level or increase along the cold stream. Keep the two endpoints of any phase plateau.
- Supply 2 or more rows per stream, at most 2,000 total, up to 150 kB. Use plain decimals with up to 9 integer and 6 fractional digits. Enter a positive solved duty and a nonnegative target. The 10 K default is illustrative.
- Endpoint equality is strict at the supplied precision. Check rounding, units and stream boundaries if totals disagree. Preserve full export precision when possible.

Calculations run locally. Save JSON for the input and decisions, CSV for the aligned rows, or print the worksheet. Input line 1 is the header. Two source lines mean linear interpolation between those measurements. In a source checkout keep `pinch.js` next to `index.html`. The release HTML works alone.

## Script a check

Node.js 22 or 24 with no dependencies. From a checkout or the downloaded release files, run

```sh
node pinch.js synthetic.csv 1000 10                  # cross, exit 1
node pinch.js plateau.csv 600 10 --csv > points.csv  # meets target, exit 0
node pinch.js --duties 4688.530 4372.829 7116.719   # mismatch, exit 1
node --test                                          # checkout only
```

Use `node pinch.js FILE DUTY_KW [MIN_K] [--csv]` or `node pinch.js --duties SOLVED_KW HOT_KW COLD_KW`. Exit **0** means the requested check passed. **1** means a cross, shortfall or mismatch. **2** means invalid input or a file error. JSON is the default. A mismatched profile has no CSV to export and writes a diagnostic on stderr.

The totals-only example uses the original precooler figures reported in [NeqSim #6223](https://github.com/equinor/neqsim/pull/6223). The hot and cold residuals are −315.701 and +2,428.189 kW respectively. This replays the published arithmetic. Neither synthetic profile represents that exchanger, and we did not rerun the simulator.

## Method and limits

The common coordinate Q runs from the cold inlet to its outlet. Map the hot side to solved duty minus heat released and merge both breakpoint sets. Between adjacent points the difference ΔT = hot minus cold is linear, so its minimum is at a breakpoint or throughout a flat segment. Locate threshold intersections within each segment by linear interpolation. A negative gap is a cross. Equality passes the chosen threshold. Reported ranges give the boundaries of the strictly violating regions. A threshold touch separates two such regions.

Classification uses integer fractions before conversion to display numbers. Numeric results and chart coordinates are approximate. Use the status and row flags for close comparisons. This method checks the supplied piecewise-linear curves only. It cannot find missing physical detail between samples, verify zone energy balances or exergy, assess hydraulics, or size equipment. Review mesh refinement, phase behavior and engineering assumptions independently.

[Research and sources](docs/research-2026-12-21.md) · [MIT license](LICENSE)
