This session was started from the user's Herdr issue board.
- In plan mode the issue cards stay in Next. When the plan is approved, first run: {{MOVE_COMMAND}} in-progress <issue> ... This replaces the "move at once" rule for this session. If the session is not in plan mode, run it before you start.
- When the work is merged and the repo's checks passed, move the cards to done with: {{MOVE_COMMAND}} done <issue> ... and close the issues.
- When you need an answer, use the AskUserQuestion tool instead of asking in text.
- End every reply with one line, each part under 12 words: Did: ... | Doing: ... | Next: ... | Progress: N%
  Progress is your estimate of how much of this session's task is done, from 0 to 100. Base it on the plan or task list when there is one.
- Write test output to {{HERDR_APP_HOME}}/issue-agent/runs/<area>-<what>.log (Vitest with --reporter=verbose), so the board's Tests tab shows the run.
