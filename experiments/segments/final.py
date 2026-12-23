"""The final score on the kept-back resorts, spent once: the baseline and at most 3 methods in one go.

    python final.py WORK RUNS_GEOJSON --yes-spend-the-final-score

Not to be run before the second person has answered the E0 places.
"""
import sys

import score

FLAG = '--yes-spend-the-final-score'
KEPT_BACK = ('kaprun', 'nassfeld')


def main(argv):
    if len(argv) != 3 or argv[2] != FLAG:
        sys.exit(f'This spends the final score, which counts once. To do it: python final.py WORK RUNS_GEOJSON {FLAG}')
    import e1_passset
    import e2_layers
    import e9_next
    methods = {'streams (baseline)': score.stream_rules, 'E1': e1_passset.find, 'E2': e2_layers.find,
               'E9': e9_next.find}
    work, runs = argv[:2]
    for name, find in methods.items():
        for key in KEPT_BACK:
            pts, took = score.run(find, key, work, runs, final=True)
            print(score.row(name, key, score.score(pts, key, final=True), took))


if __name__ == '__main__':
    main(sys.argv[1:])
