# Training insights

History search offers a statistics panel. It covers matching lifts and machine labels, or whole sessions when only the workout metadata matches. The period selector changes statistics only. The rolling comparison uses the immediately preceding window of equal length. Runs and future dates are excluded. Working sets exclude warm-ups and technique sets. Weighted volume uses the existing strength graph rules, including the deload exclusion.

Progress → Training compares the last seven local dates including today against the prior seven. Plan counts refer to the current dated plan since activation. Flexible and paused schedules have no count. Set completion is completed working sets divided by recorded working sets. Calories average only days with a positive log. Program comparisons group by cycle or numbered week. Changes in estimated max compare daily bests on the first and last eligible dates per exercise and machine.

Progress → Records → Estimated 1RM stores one optional goal per exercise and machine in user settings, in pounds with a local target date if supplied. The optional strengthGoals array is included in manual and cloud snapshots. No database upgrade is needed. An older app may omit this field during restore. A projection extrapolates the first-to-last change over the most recent six eligible training dates at most. It requires four dates over at least two weeks, recent activity, no dip on the latest date and a future estimate within one year of the last entry.

The deload review is informational. It checks three daily estimated maxes within 42 days, most recent within seven, with two consecutive declines totaling at least 5%. Both later workouts must include low RIR or a missed rep minimum on that lift. A logged deload resets the comparison. No target or program changes are applied.

Program day estimates use prescribed rest except after the last set and a 45-second set allowance. With history they blend 75% typical seconds per set from up to five previous sessions of that day and 25% of the plan estimate. Pauses do not count toward elapsed training time. Estimates are approximate and omitted for quick workouts.
