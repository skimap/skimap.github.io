# Waiting for a lift, a hut visit or another stop?

`stays.py` tells the stops of a recorded ski day apart in two ways: plain rules, and a hidden semi-Markov model
that learns from the rules' answers on other days. **Verdict: the rules.**

One person marked 52 stops of 16 recordings on a phone page, without seeing either guess; 47 answers were sure.
The model was trained on 140 archive days that are not among the 16.

| | Rules | Model |
|---|---|---|
| Same answer as the person | 40 of 47 | 27 of 47 |
| Lift waits, of 16 | 15 found, 3 false | 4 found, 4 false |
| Hut visits, of 15 | 12 found, 0 false | 15 found, 6 false |

- Hard cases were picked on purpose: these are not everyday rates.
- The person judged by place and duration, as the rules do, so the comparison leans towards the rules.
- The rules had 37 right before a fault was mended with the answers in sight: a joined stay was judged by its last part.
- More rounds of learning from its own answers made the model worse: short stops became huts.

The app uses `day/stops.py`: these rules with three changes made after the answers were in, so its 43 of 47 (all 15 huts,
15 of 16 lift waits, 3 false ones) flatters it:

- from 15 minutes on, a hut counts up to 150 m away, unless the stop was at a lift station nearer than the hut, with the ride right after it.
  None of the marked stops was such a queue; 4 stops in the 140 archive days change;
- 4 minutes within 50 m of a hut, bar or toilet that is nearer than any lift station are a visit too. The person asked
  for it (the toilet), but only one of the marked stops was such a one;
- a stop of up to 10 minutes on a slope or at a lift is "waiting for others". A rest alone looks the same.

`stays.py` keeps the rules as they were compared here.

The recordings and the marked places are not in this repository. Needs numpy.
