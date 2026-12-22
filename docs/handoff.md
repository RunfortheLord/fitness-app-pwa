# Resume a task

Start with the linked PR or issue. Cloud setup tracks #44 from dev 41a4922. Machine progression and backup recovery landed in #41. Follow-up machine selection, graphs and recovery tests landed in #43. Preserve those regressions.

Use the PR header for branch, number and current commit, Files changed for scope and Checks for evidence. Before stopping, push safe unfinished work to the remote task branch, mark incomplete work draft and update one PR summary with objective, status, tested SHA, results, blockers, remaining work and next action. Never publish secrets or user fixtures. If push fails record the blocker.

Resume from that remote head. Check for base changes and conflicts before continuing. After deployment record live SHA, environment and rollback revision in the PR and update the issue.
