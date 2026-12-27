# Coverage over longer ranges

Searching a week or more of raw events is slow and uses a lot of compute. Save each
day's hosts with a scheduled search, and have Coverage read the saved results.

1. In Cribl Search, save this query as `coverage_hosts_daily`, with your own dataset and
   a time range of `-1d` to `now`:

   ```kusto
   dataset="your_dataset" | summarize by host
   ```

2. [Schedule it](https://docs.cribl.io/search/scheduled-searches/) once a day. Set
   **Results Access** to **All Members** and **Keep last executions** to `30`.
3. In Coverage, use this validation query. It reads the last 7 runs; use `> -29` for 30:

   ```kusto
   dataset="$vt_results" jobName="coverage_hosts_daily" execution > -6 | summarize by host
   ```

- History starts with the first run.
- With 50,000 or more hosts, a Search Admin must raise the
  [results limit](https://docs.cribl.io/search/usage-groups/).
- Online counts only nodes the Leader still lists. Set each fleet's
  [**Time to keep disconnected Nodes**](https://docs.cribl.io/edge/fleet-settings/)
  longer than the range you check.
