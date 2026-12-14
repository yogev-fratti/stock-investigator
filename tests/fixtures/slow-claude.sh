#!/bin/sh
# Stands in for a long `claude -p` run: prints its own PID so the test can verify
# the process is really gone after a cancel, then sleeps well past the test's
# own timeout. Never produces output on its own.
echo "PID:$$" > "$SLOW_CLAUDE_PIDFILE"
sleep 60
echo '{"verdict":"sector","story":["never reached"]}'
