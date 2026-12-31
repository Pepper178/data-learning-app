// Every visual and diagram a lesson can name, by id, with its text alternative.
// Plain data on purpose: scripts/content-check imports this file in Node to check
// `visual:` and `diagram:` ids. The components are mapped in loaders.ts.

export interface VisualEntry {
  title: string
  /** Text alternative: what the visual shows, for screen readers and as a fallback. */
  description: string
}

export const registry = {
  'spark-shuffle': {
    title: 'A shuffle, step by step',
    description:
      'Four map tasks hold 24 orders from four countries. Each map task counts its own orders per country, the partial counts are shuffled by hash(country) to three reduce tasks, and each reduce task adds up the countries it owns.',
  },
  'spark-skew-sim': {
    title: 'Skew and the AQE skew join',
    description:
      '100 GB of orders join customers over 200 shuffle partitions on 50 cores. A slider sets how many orders belong to customer c7, and a choice sets the fix: none, the AQE skew join, or a salt with 8 values. Without a fix all rows of c7 land in partition 107, and 49 cores wait for its task. AQE splits that partition into many tasks. The salt spreads c7 over 8 partitions and copies customers 8 times. The learner predicts what sets the stage time, and can let a big task run out of memory: it starts again from zero, and the fourth failure ends the job.',
  },
  'spark-partitions-tasks': {
    title: 'Partitions, tasks and waves',
    description:
      'A slider sets 1 to 12 partitions on 3 cores. Each partition is one task, tasks run in waves of 3, and cores without a task in the last wave are marked idle.',
  },
  'spark-stage-shuffle': {
    title: 'A shuffle starts a new stage',
    description:
      'Two map tasks read orders by country on two executors and write shuffle files, grouped by partition, to the local disks. Only when both are done does the driver plan three reduce tasks, which fetch their partition from both files.',
  },
  'spark-skew-task-bars': {
    title: 'One slow task holds the stage',
    description:
      'A slider moves time from 0 to 6 minutes. Tasks 1 to 3 read about 40 MB each and end after 6 seconds; task 0 reads 6.2 GB and runs for 6 minutes. Three cores are idle, and the next stage waits until task 0 is done.',
  },
  'spark-hot-key': {
    title: 'One key, one partition',
    description:
      'Sixteen rows in 2, 4 or 8 shuffle partitions, placed by Spark’s real hash. The other customers spread out, but the 6 rows of customer c12 always share one partition, and so do the 3 rows with a null key.',
  },
  'spark-task-summary': {
    title: 'Read a task summary',
    description:
      'The task summary of three example stages: duration, shuffle read and spill as median and maximum. In stage 4 the maximum is far above the median, which is skew. Stage 7 is healthy. In stage 9 all tasks are slow, so its partitions are too big.',
  },
  'spark-skew-fixes': {
    title: 'Which fix comes first?',
    description:
      'Four skewed steps: a join with 200 MB, a join with 40 GB, a left join with many null keys, and collect_list per key. For each one, the four fixes are rated and the first one to try is marked: broadcast, AQE, split off the null keys, or a salt.',
  },
  'spark-salting': {
    title: 'Salting a hot key',
    description:
      'A slider sets 1, 2 or 4 salt values. Eight orders of customer c12 spread from one partition over more, by the hash of customer and salt, and the customer row is copied once per salt value so every order finds its match.',
  },
  'parquet-explorer': {
    title: 'How a Parquet reader skips most of a file',
    description:
      'A 1,000,000-row orders file with 10 row groups of 4 column chunks and a footer. Step through how a reader finds the footer, uses each row group’s min and max to skip row groups, and reads only the column chunks a query needs. Sorted and random row order can be compared.',
  },
  'pg-page-layout': {
    title: 'Line pointers, free space and HOT updates',
    description:
      'Page 0 of the inventory table with its line pointers, row versions and free bytes, and the index on product_id. At fillfactor 70 the page keeps free space: an update writes the new version on the same page and the index entry stays as it is, a HOT update. At fillfactor 100 there is no room, so the new version goes to page 1 and the index gets a second entry. A delete only sets xmax. When a page runs short of space, the next statement prunes it: dead versions go, and line pointer 1 becomes a redirect to the newest version. Vacuum also removes index entries and frees line pointers, and an insert uses them again. An index on qty stops HOT updates, even with free space.',
  },
  'pg-heap-read': {
    title: 'A query reads whole pages',
    description:
      'The file of a small customers table with four pages, and shared buffers in memory. Selecting one customer loads the whole page that holds it, 8 kB. Counting all rows loads all four pages.',
  },
  'pg-tuple-width': {
    title: 'What a row costs besides its data',
    description:
      'A slider sets the number of int columns. Every row pays 4 bytes for its line pointer and 24 for its header, plus padding. With 2 int columns, 226 rows fit on a page and 78 percent of the space is not data; with 64 columns that share falls to 10 percent.',
  },
  'pg-update-hot': {
    title: 'The index still finds the row',
    description:
      'Four products on one page and the index on product_id. An update writes the new version at line pointer 5 and adds no index entry. A lookup follows the index to line pointer 1 and from there to the newest version. After more updates the page is pruned and line pointer 1 is a redirect.',
  },
  'pg-toast': {
    title: 'Where a large value goes',
    description:
      'A slider sets the size of an article body. Under about 2 kB the row stays as it is. Above that the value is compressed, and if the row is still too large it moves to the TOAST table in chunks, leaving an 18-byte pointer. A query without that column never reads the chunks; SELECT * does.',
  },
  'pg-fillfactor': {
    title: 'Free space against table size',
    description:
      'Every product on a page is updated once per click. At fillfactor 100 the page starts full, so some updates go to another page and need an index entry. At 70 every update stays on its page and is HOT, but the table needs half as many pages again. At 50 it needs twice as many and gains nothing more.',
  },
  'pg-wal-checkpoint': {
    title: 'WAL, checkpoints and a crash',
    description:
      'Shared buffers and WAL buffers in memory, data files and WAL files on disk. Session A updates and commits: the page changes in memory, and COMMIT waits only for the WAL flush. Session B leaves a transaction open. A checkpoint writes the dirty pages, WAL first, and moves the redo point. You can crash the server at any moment: memory is lost, and recovery replays the WAL from the last completed checkpoint’s redo point. Flushed commits come back, the open transaction does not, and with synchronous_commit off a commit whose WAL was not flushed is lost.',
  },
  'pg-wal-buffers': {
    title: 'A change lives in memory first',
    description:
      'Page 7 of inventory in shared buffers and in its data file. An update changes only the copy in memory, which becomes dirty. A commit leaves the data file as it was. The file catches up only when the dirty pages are written out.',
  },
  'pg-wal-commit': {
    title: 'What COMMIT waits for',
    description:
      'Each update adds a record to the WAL buffers in memory. COMMIT adds a commit record, flushes the WAL to disk and only then returns, while the data file keeps the old page. Three updates in one transaction wait for one flush; three transactions wait for three.',
  },
  'pg-wal-redo': {
    title: 'A checkpoint, phase by phase',
    description:
      'A checkpoint marks a redo point in the WAL, writes the pages that are dirty at that moment, then writes its checkpoint record. Only then does the redo point in pg_control move and older WAL stop being needed. The next change to a page logs the full page again.',
  },
  'pg-wal-tuning': {
    title: 'max_wal_size and who starts a checkpoint',
    description:
      'A slider sets max_wal_size under a steady example load of 40 MB of WAL per second. At 1 GB, WAL volume starts a checkpoint every 13 seconds and the log warns. At 32 GB the 5 minute timer starts them all, and a crash has more WAL to replay.',
  },
  'pg-wal-async': {
    title: 'A commit that returns before the flush',
    description:
      'With synchronous_commit off, COMMIT returns while its record is still in the WAL buffers. A crash before the WAL writer flushes it loses a commit the client saw succeed; a crash after the flush loses nothing.',
  },
  'pg-mvcc-snapshots': {
    title: 'Two sessions, their snapshots and the row versions',
    description:
      'Two sessions work on the same data. Each has a snapshot, printed as xmin, xmax and the list of transactions still running, and every row version is judged against it: seen or skipped, with the reason. At Read Committed each statement takes a new snapshot, so session A reads qty 9 after B commits. At Repeatable Read it keeps its first snapshot, still reads 10, and its update fails with error 40001. If the app writes a number it read earlier, Read Committed loses one of two sales. With a rule of at most 2 featured products, both Read Committed and Repeatable Read let two sessions insert at once and end with 3; Serializable stops the second one.',
  },
  'pg-row-versions': {
    title: 'What a write leaves on the page',
    description:
      'One row of inventory with its xmin and xmax, and what another session reads at the same time. An update sets xmax on the old version and adds a new one. A delete only sets xmax. The other session keeps reading the old version, without waiting, until the writer commits. After a rollback it reads the old version for good.',
  },
  'pg-snapshot-judge': {
    title: 'Judge one version yourself',
    description:
      'A fixed snapshot 801:805:801,803 and one row version. You choose the xmin and xmax of the version. It is visible when xmin had finished at the time of the snapshot and xmax had not. Transactions in the running list, or from 805 up, count as not finished, even if they have committed since.',
  },
  'pg-isolation-levels': {
    title: 'The same SELECT at two levels',
    description:
      'Session A runs at Read Committed and session B at Repeatable Read. Both have read qty 10. Another session sells a unit and commits. When both run SELECT again, A takes a new snapshot and reads 9, while B keeps its first snapshot and reads 10.',
  },
  'pg-write-skew': {
    title: 'Two inserts that break a rule together',
    description:
      'Two transactions have each counted 1 featured product and inserted one more. At Repeatable Read both commit and the merchant ends with 3, over the limit of 2. At Serializable the second commit fails with error 40001.',
  },
  'pg-lost-update': {
    title: 'Find an order that loses a sale',
    description:
      'Two sessions each sell one unit, and you choose whose statement runs next. When the app writes a number it read before, both can write 9 and one sale is lost. With SET qty = qty - 1, or with SELECT FOR UPDATE, the second session waits and then works on the newest version, so qty ends at 8 in every order.',
  },
  'pg-long-transactions': {
    title: 'One old snapshot holds back cleanup',
    description:
      'Two sessions in pg_stat_activity with their backend_xmin. The older one has been running an export since 03:00, and the other has been idle in transaction since 08:00. Every hour adds 400,000 transactions whose dead versions vacuum must keep. Ending that session moves the horizon to the next oldest snapshot.',
  },
  'pg-vacuum-horizon': {
    title: 'Dead versions, the xmin horizon and vacuum',
    description:
      'The pages of a small inventory table, with the xmin and xmax of every row version. Session A updates rows and leaves dead versions. Session B opens a Repeatable Read transaction and goes idle, which stops the xmin horizon. Vacuum computes a cutoff and removes only dead versions with an older xmax; the rest stay and the file grows by a page. When session B ends, the next vacuum frees them for reuse. Autovacuum starts above a threshold of dead rows, or when the oldest unfrozen xid is over 200 million old, and then freezes old rows. If the old transaction stays open, freezing cannot advance and the server at last refuses new xids.',
  },
  'pg-vacuum-reuse': {
    title: 'Freed space stays in the file',
    description:
      'Two pages of inventory with six dead versions. VACUUM removes them and leaves free space, but the file keeps its two pages. The next updates use that space. VACUUM FULL copies the live rows into a new file of one page and locks the table meanwhile.',
  },
  'pg-vacuum-blockers': {
    title: 'Find who holds the horizon',
    description:
      'Four things can hold the xmin horizon at an old xid: an idle session, a replication slot, a standby with feedback, and a prepared transaction. For each, the view shows the query that finds it, an example row with the old xid, and how to release it.',
  },
  'pg-autovacuum-trigger': {
    title: 'How many dead tuples autovacuum waits for',
    description:
      'A slider sets the table size and a choice sets the scale factor. With the default 0.2, a table of 200 million rows waits for 40 million dead tuples, about 13 days at 3 million updates a day. With 0.01 it waits for 2 million. PostgreSQL 18 can cap the number at 100 million.',
  },
  'pg-vacuum-cost': {
    title: 'A worker spends points, then sleeps',
    description:
      'An autovacuum worker pays 2 points for each page it reads from disk and 20 for each page it changes. At 200 points, after 10 pages, it must sleep for 2 ms. Raising the cost limit to 1000 allows 46 pages per round, so vacuum can go much faster.',
  },
  'pg-xid-wraparound': {
    title: 'When an old row would look like the future',
    description:
      'A slider sets how many transactions ran since a row was inserted. Up to about 2.1 billion the row counts as past and is visible. Beyond that the 32-bit comparison puts its xmin in the future and no query sees it. A frozen row stays visible at any age.',
  },
  'pg-btree-lookup': {
    title: 'Walk a B-tree, page by page',
    description:
      'A small B-tree on 24 orders with a root, two internal pages and six leaves, and the heap pages behind it. You choose the query, the order of the two index columns, and whether the index includes total. The planner compares page costs and picks an index scan, a bitmap heap scan or a sequential scan; you can force another one. The walk then shows each page read: root, internal page, the leaves with their matches, and one heap page per row. If the query has no condition on the first index column, the scan must start at the first leaf and read them all. With INCLUDE, an index only scan reads no heap page until an update clears the all-visible bit of a page.',
  },
  'pg-btree-height': {
    title: 'How tall the tree gets',
    description:
      'A slider sets the number of rows from 100 to 1 billion, and the view lists the pages on each level of the index. 1 million rows need 3 levels, 30 million need 4, and 1 billion still 4. A lookup reads one page per level.',
  },
  'pg-scan-choice': {
    title: 'Which scan for how many rows',
    description:
      'A slider sets the share of 20 million orders that match, and the view shows the cost of the three scans. A couple of rows favour the index scan, up to a few percent the bitmap heap scan, and half the table the sequential scan. When the table is stored in key order, the index scan stays cheapest for much longer. A random_page_cost of 1.1 makes both index paths cheaper.',
  },
  'pg-index-order': {
    title: 'The same entries, sorted two ways',
    description:
      'Twelve index entries of customer and date, sorted by customer first or by date first. With the customer first, one customer’s entries sit together, but one day is spread over all leaves. With the date first it is the other way round. The view counts how many entries each query must read.',
  },
  'pg-index-variants': {
    title: 'What each index stores, and what it can answer',
    description:
      'For a partial, an expression and a covering index the view shows the leaf entries, one query that gets the full benefit, and a similar query that does not. A partial index needs its condition repeated, an expression index needs the same expression, and a covering index needs every selected column.',
  },
  'pg-index-writes': {
    title: 'Count the index entries per write',
    description:
      'The inventory table with two indexes. An insert writes one row version and one entry in each index. An update of qty writes no index entry, because it is a HOT update. Once qty has an index, the same update writes an entry in all three indexes.',
  },
  'pg-brin-gin': {
    title: 'BRIN skips ranges, GIN looks up elements',
    description:
      'BRIN keeps the smallest and largest day of payments for every 128 pages. When rows arrive in time order, a query for one day skips most ranges; in random order it reads nearly all of them. GIN keeps a list of rows for each key and value in jsonb. A query looks up its keys and values and keeps the rows that are in every list.',
  },
  'pg-plan-estimates': {
    title: 'From statistics to a plan, and to the real rows',
    description:
      'The planner reads how common refunded orders are from pg_stats, turns it into a row estimate, costs a nested loop and a hash join for that number, and picks the cheaper one. The executor then meets the real rows. With 2,000 refunded orders the nested loop takes 2 seconds. A bulk fix refunds 2 million orders but leaves the statistics as they were: the estimate stays at 2,000, the planner picks the nested loop again, and it runs for 140 seconds. Autovacuum does not react, because the change is just under its threshold. After ANALYZE the estimate is 1,950,000 rows, the hash join is cheaper, and it takes 11 seconds. Undoing the fix without ANALYZE breaks the plan the other way.',
  },
  'pg-explain-loops': {
    title: 'Time and rows are per loop',
    description:
      'A plan with a nested loop over a bitmap heap scan and an index scan. For each node the view multiplies time by loops. The index scan prints 0.011 ms but ran 2 million times, so it took 22 seconds. The nested loop prints 31 seconds, which includes its children; only 3 seconds are its own.',
  },
  'pg-stats-target': {
    title: 'What a larger statistics target remembers',
    description:
      'A choice of statistics target for merchant_id: 10, 100 or 1000. Merchants in the most common values list get their own frequency and a right estimate. All others share one average, so merchant number 300, with about 7,000 orders, is estimated at under 3,000 until the target is 1000.',
  },
  'pg-estimate-errors': {
    title: 'Follow a wrong estimate down the plan',
    description:
      'A plan of two joins above a scan of payments, each off by a factor of 1,000. Checking one node lower at a time ends at the scan, where the wrong estimate comes from pg_stats. ANALYZE on payments corrects the scan and both joins above it.',
  },
  'pg-join-costs': {
    title: 'Three joins, one input size',
    description:
      'A slider sets how many orders are joined to 10 million customers, and the view shows the cost of each join. With an index on customers.id the nested loop is cheapest up to about 30,000 orders, then the hash join. With orders already sorted, the merge join is cheapest at 10 million. Without the index the nested loop scans customers for every order.',
  },
  'pg-extended-stats': {
    title: 'Two filters that belong together',
    description:
      'The planner multiplies 3 percent for city Lyon by 10 percent for country FR and estimates 30,000 rows, but 300,000 match. CREATE STATISTICS alone changes nothing. After the next ANALYZE the pair is known and the estimate is right.',
  },
  'pg-work-mem': {
    title: 'One setting, two nodes that spill',
    description:
      'A slider sets work_mem. At 4 MB a sort writes an external merge to disk and a hash table splits into 64 batches. At 256 MB the hash table fits in one batch, and at 2 GB the sort fits as well. A readout shows what 100 connections could then use together.',
  },
  'spark-job-dag': {
    title: 'Transformations wait for an action',
    description:
      'A PySpark program runs line by line. Reading, filtering and grouping only grow the plan on the driver, and the executors stay idle. collect starts a job with two stages: four map tasks take the four cores of two executors and write shuffle files, then two reduce tasks add up the counts. The learner predicts how many tasks the second action, write, will run: all six again, or only two when totals is persisted. Executor 2 can be lost: its map tasks run again on the other executor.',
  },
  'spark-roles': {
    title: 'Who holds the rows?',
    description:
      'A driver with 2 GB of memory, two executors with two partitions of 900 MB each, and the cluster manager, which only started the executors. With count, each task sends one number to the driver. With toPandas, all rows go to the driver and it runs out of memory.',
  },
  'spark-lazy-plan': {
    title: 'An error waits for the action',
    description:
      'Calling filter or a cast only adds a step to the plan, and the executors stay idle. show runs the plan. If the cast is in it, the task fails now, because one row has the amount n/a.',
  },
  'spark-job-stages': {
    title: 'Count the shuffles, get the stages',
    description:
      'Three queries on 2 TB of orders. Filter and write is one stage with 16,384 tasks. A distinct adds a second stage with 200 tasks. A join and a groupBy make four stages.',
  },
  'spark-task-retry': {
    title: 'A failed task is tried again',
    description:
      'Task 37 of a stage with 48 tasks. The learner lets its attempts fail or succeed. After a success the Stages tab shows 48/48 with the number of failed attempts; the fourth failure aborts the job.',
  },
  'spark-code-place': {
    title: 'Whose variable is it?',
    description:
      'A function counts rows on two executors. With a plain Python variable each executor changes its own copy, and the driver still prints 0. With an accumulator the counts come back and the driver prints 6.',
  },
  'spark-catalyst-pushdown': {
    title: 'From your code to the row groups that are read',
    description:
      'A filter between two selects on orders goes through Catalyst. Analysis resolves the columns, optimization moves the filter down to the table, and physical planning decides what the Parquet scan is asked for. Then the scan opens three daily files with three row groups each. A filter on the partition column opens one folder of three. A filter on country is pushed down, and skips row groups only when the file is sorted by country, 3 of 9 read; in mixed files every row group spans DE to VN and all 9 are read. upper(country) and a Python UDF push nothing useful, so all 9 are read.',
  },
  'spark-plan-phases': {
    title: 'One plan, three rewrites',
    description:
      'The plan of a small query as a tree. Analysis replaces unknown names with real columns, optimization moves the filter below the select and removes a select, and physical planning turns the table into a Parquet file scan.',
  },
  'spark-read-explain': {
    title: 'Three questions for explain()',
    description:
      'The final plan that explain prints for a filtered count per country. Depending on the question it marks the scan details, the single Exchange that splits the query into two stages, or the operators with a star that are compiled together.',
  },
  'spark-row-groups': {
    title: 'Min and max decide what is skipped',
    description:
      'Two files with the same rows, each with three row groups. In the mixed file every row group runs from DE to VN, so no country can be skipped. In the sorted file the ranges are DE to DE, JP to US and US to VN, so one or two row groups are skipped.',
  },
  'spark-pushdown-blockers': {
    title: 'How you write the filter decides what is pushed',
    description:
      'Five ways to write a filter and the PushedFilters each leaves in the plan. Only the raw column compared with a value is pushed. A cast or a function leaves IsNotNull, a Python UDF and a filter after cache leave nothing.',
  },
  'spark-python-udf': {
    title: 'Rows travel to Python and back',
    description:
      'An executor sends a batch of email addresses to a separate Python worker, waits while the function runs once per row, and gets the answers back. A built-in function would do the same without the trip.',
  },
  'spark-partition-sizing': {
    title: 'Sizing shuffle partitions',
    description:
      'A driver, two executors with two cores each, and their local disks run one shuffle. Four map tasks hash the customer of each row and write one shuffle file each, grouped by partition. The driver then plans the reduce tasks, which fetch their partitions from every file, four at a time. On a daily run of 320 MB, AQE merges 16 partitions of 20 MB into 6 tasks. In a backfill of 16 GB, too few partitions give each task more than its memory and it spills; AQE cannot split them, only a higher spark.sql.shuffle.partitions can. Losing an executor also loses the shuffle files on its disk, so those map tasks run again.',
  },
  'spark-input-splits': {
    title: 'How files become scan tasks',
    description:
      'A 600 MB Parquet file is cut every 128 MB and gives 5 scan tasks. A gzip file of the same size cannot be cut and gives one task. 150 files of 1 MB each count as 5 MB because of the open cost, and are packed into 6 tasks.',
  },
  'spark-hash-partitions': {
    title: 'The same rows in 2, 4 or 8 partitions',
    description:
      'Sixteen rows, 8 GB in all, are placed by hash(customer_id) mod the number of shuffle partitions. With 2 partitions each task gets 4 GB and spills, with 8 partitions each gets 1 GB and fits in memory.',
  },
  'spark-coalesce': {
    title: 'repartition moves rows, coalesce glues partitions',
    description:
      'An aggregation left four uneven partitions. repartition(2) shuffles the rows into two even partitions and the aggregation still runs as 4 tasks. coalesce(2) glues neighbours together without a shuffle, but the aggregation then runs as 2 tasks. repartition(6) shuffles the rows into six partitions.',
  },
  'spark-aqe-replan': {
    title: 'What AQE does with measured sizes',
    description:
      'Shuffle partitions as measured, and the tasks that run. Small neighbours are merged. Partitions that are all too big stay as they are. One huge join partition is split between the outputs of the map tasks. When the other join side turns out to be 6 MB, the join becomes a broadcast join.',
  },
  'spark-filter-first': {
    title: 'Filter before the shuffle',
    description:
      'Six payments are joined with their customers and only failed payments are kept. With the filter after the join all six payments cross the network; with the filter before it only one does. The result is the same.',
  },
  'spark-join-strategy': {
    title: 'How Spark picks a join strategy',
    description:
      'The 2 TB orders table joins a table of 8 MB, 6 GB or 40 GB, on two of 50 executors. A table under the 10 MB threshold is collected by the driver and copied to every executor as a hash table; no order moves. Bigger tables get a sort-merge join: both sides are shuffled by hash of the key, sorted, and walked side by side. A SHUFFLE_HASH hint shuffles both sides but builds a hash table per task instead of sorting. A BROADCAST hint on 6 GB runs executors out of memory, and on 40 GB the driver refuses because of the 8 GB limit. When customer 12 is in the table twice, each of its orders comes out twice, whatever the strategy.',
  },
  'spark-broadcast-join': {
    title: 'The small table travels',
    description:
      'Two executors hold rows of orders. The driver collects the 8 MB table, sends a full copy to each executor as a hash table, and every order looks up its customer locally. No order changes place.',
  },
  'spark-sort-merge-walk': {
    title: 'Two sorted lists, two pointers',
    description:
      'Orders and customers of one task are sorted by customer. Two pointers walk down: equal keys give a joined row, otherwise the pointer at the smaller key moves on. Each list is read once.',
  },
  'spark-loop-join': {
    title: 'Without an equality, every pair is tested',
    description:
      'Four clicks joined with three campaigns. With the condition ts BETWEEN start AND end each click is tested against every campaign, 12 tests. With an equality on campaign_id each click needs one lookup, 4 in all.',
  },
  'spark-join-hints': {
    title: 'A broadcast hint while the table grows',
    description:
      'The same nightly join from 2023 to 2026 while the hinted table grows from 80 MB to 9 GB. With the hint the job runs in the first two years, runs out of memory at 5 GB and is refused above 8 GB. Without the hint Spark uses a sort-merge join, which spills to disk and finishes.',
  },
  'spark-duplicate-keys': {
    title: 'Matches multiply',
    description:
      'Orders and payments of one customer joined on customer_id. The result has one row for every pair, so 3 orders and 3 payments give 9 rows.',
  },
  'spark-memory-spill': {
    title: 'Executor memory and spill',
    description:
      'One executor heap: 300 MB reserved, user memory, and a shared region with what tasks hold, cached blocks and free space. Choices set the heap to 8 or 16 GB and the cores to 2, 4 or 8. Every task sorts 2 GB and may hold at most its share. When it needs more, it writes a sorted run to local disk, and merges all runs at the end. The learner can cache 3 GB of customers or unpersist it at any moment: the share of a task shrinks, and tasks push cached blocks to disk, but only down to the protected half. The learner predicts whether the sort fits, spills or fails.',
  },
  'spark-heap-parts': {
    title: 'From the setting to the container limit',
    description:
      'A slider sets spark.executor.memory from 4 to 28 GB. The heap splits into 300 MB reserved, the shared region with 60% of the rest, and user memory. Memory overhead comes on top: 10%, or 40% for PySpark on Kubernetes.',
  },
  'spark-spill-runs': {
    title: 'A sort that spills',
    description:
      'A task sorts eight rows but can hold only three. It reads rows, writes them to local disk as a sorted run, and repeats. At the end it merges two runs and the rows in memory into one sorted output.',
  },
  'spark-oom-kinds': {
    title: 'Which memory was full?',
    description:
      'Four symptoms and the memory they point to: an error in the driver log, Java heap space in one task, a container killed over its limit, and long garbage collection. Each one shows its cause and the fix.',
  },
  'spark-cache-pays': {
    title: 'When a cache pays off',
    description:
      'A slider sets how many actions use a result, from 1 to 5. Two bars compare the total minutes with and without a cache. With one action the cache costs 3 minutes more; from the second action on it saves time.',
  },
  'spark-executor-layout': {
    title: 'One machine, three layouts',
    description:
      'A machine with 32 cores and 128 GB is cut into 1 executor with 32 cores, 6 with 5 cores, or 32 with 1 core. Readouts show the heap per core, the tasks lost when an executor dies, and the copies of a broadcast table.',
  },
  'spark-small-files': {
    title: 'A partitioned overwrite, file by file',
    description:
      'The clickstream table has four days and a job overwrites it with new data for three days. Tasks hold rows of every day, so each writes one file per day: 12 files here and 12,000 in the whole job. Repartitioning by date first gives one task and one file per day, and a row limit splits those. Files wait in a temporary folder until the job commits. In static mode every old partition is deleted before the first file is written: a failure in between leaves an empty table, and success leaves only the new days. In dynamic mode only the folders with new data are replaced, at the commit.',
  },
  'spark-file-grid': {
    title: 'Tasks times days',
    description:
      'Four write tasks that each hold rows of three days. Without partitionBy each writes one file, 4 in all. With partitionBy on event_date each writes one file per day, 12 in all.',
  },
  'spark-small-file-cost': {
    title: 'The work that comes with every file',
    description:
      'One day of 3 GB read in files of 1 MB, 16 MB, 128 MB or 1 GB. With 1 MB files the driver lists 3,072 files and the executors make 6,144 footer requests; with 1 GB files there are 3 files and 6 requests. The rows are the same.',
  },
  'spark-shape-write': {
    title: 'The last shuffle shapes the files',
    description:
      'Three days are written, one of them four times as big. Without a repartition 4 tasks write 12 files. Repartition by date gives one file per day and one slow task. maxRecordsPerFile splits the big file but not the task. A salt splits each day over two tasks.',
  },
  'spark-overwrite-mode': {
    title: 'One country rewritten, two outcomes',
    description:
      'A job rewrites TH in a customers table with a folder for each of four countries. In static mode the other three countries are deleted. In dynamic mode only TH is replaced.',
  },
  'spark-partition-columns': {
    title: 'The folders a column makes',
    description:
      'Partitioning 3 TB of clickstream by event_date gives 365 even folders of about 8 GB. user_id gives 40 million folders of about 80 KB. event_type gives 6 folders from 2 GB to 2.2 TB.',
  },
  'spark-watermark': {
    title: 'A watermark closes windows',
    description:
      'Clicks wait in Kafka, and micro-batches count them per 10-minute window of event time. The learner can send a click on time, 8 minutes late or 35 minutes late, and run a batch at any moment. A batch uses the latest event time seen before it, minus the delay, as its watermark: windows that ended by then are written to the sink and leave the state. Rows are dropped as late by the watermark of the batch before. The delay can be 10 or 20 minutes, or there is no watermark: then no click is dropped, and every window stays in state.',
  },
  'spark-micro-batches': {
    title: 'When does the next batch start?',
    description:
      'Three triggers for the same three micro-batches of 20 seconds. Without a trigger they run back to back and the query waits for more. With processingTime they start once a minute. With availableNow they run back to back and the query ends.',
  },
  'spark-checkpoint': {
    title: 'Crash and restart a batch',
    description:
      'Batch 41 writes its offsets to the checkpoint, writes rows to the sink, then commits. The learner can crash the query at any moment. After a restart without a commit, the same offsets run again, so the sink may get the rows a second time.',
  },
  'spark-state-growth': {
    title: 'State with and without a limit',
    description:
      'A slider runs a deduplication for 1 to 14 days. Without a limit the state grows by 20 GB of ids a day. With a limit of one day it stays at 20 GB.',
  },
  'spark-watermark-line': {
    title: 'The watermark follows the latest event',
    description:
      'A slider moves the latest event time from 08:55 to 09:25. The watermark is 10 minutes behind it. Of four windows, those that ended by the watermark are closed and written, the others are open. A click from 08:44 counts while its window is open and is dropped after that.',
  },
  'spark-output-modes': {
    title: 'One batch, three output modes',
    description:
      'After one batch three windows have counts: one is closed now, one changed and one is new. Append writes only the closed one, update writes the changed and the new one, and complete writes all three.',
  },
  'airflow-task-lifecycle': {
    title: 'Who moves a task from none to success',
    description:
      'One run of the nightly orders DAG on CeleryExecutor. The scheduler reads the task rows in the metadata database, sets load to scheduled and then queued, and puts a message in the executor queue. A worker takes the message, runs load and reports running and success through the API server. You can kill either process. With the scheduler dead, a running task still finishes and is marked success, but nothing new is scheduled. With the worker dead, the row keeps saying running until heartbeats have been missing for 300 seconds; then the scheduler sets it to up_for_retry, or to failed when no retry is left, and report becomes upstream_failed.',
  },
  'airflow-dag-runs': {
    title: 'One DAG file, many runs',
    description:
      'The DAG file names three tasks once. Each night the scheduler creates a DAG run with three new task instances in the database, first with no state and then success, while the file stays the same.',
  },
  'airflow-components': {
    title: 'One task handed from part to part',
    description:
      'The row of load starts as scheduled. The scheduler sets it to queued and puts a message in the executor queue; the worker takes the message and starts load; the API server records running and later success in the metadata database.',
  },
  'airflow-parse-loop': {
    title: 'What a parse runs',
    description:
      'A DAG file with a query at the top level. Every parse, by default at most every 30 seconds per file, sends the query to Postgres although no task ran. After the query is moved into the task, a parse sends nothing and only a task run does.',
  },
  'airflow-task-states': {
    title: 'How a running task instance ends',
    description:
      'load is running with one retry left. It can end as success. If it raises an error it becomes up_for_retry, then scheduled, queued and running again as try 2; a second error makes it failed.',
  },
  'airflow-db-memory': {
    title: 'A new scheduler reads the old rows',
    description:
      'The scheduler is killed while load runs. load still ends as success in the metadata database, but report is not scheduled. A new scheduler reads the rows, sees that load is success, and schedules report.',
  },
  'airflow-data-intervals': {
    title: 'When runs start and which days they cover',
    description:
      'The daily DAG orders_daily has a start date of 1 December 02:00 and is switched on at 09:00 on 4 December. A time axis shows every run as a bar for its data interval and a pointer for the moment it started. Without catchup, only the latest planned run is created; with catchup, every missed run is. A plain cron string gives runs with an interval of zero length, which succeed and load nothing. With interval of one day, or with the data-interval timetable, each run covers the 24 hours before it. You can pause the DAG so that days are missed, let days pass, and backfill 1 to 4 December, which creates runs only for dates that have none.',
  },
  'airflow-run-interval': {
    title: 'The interval belongs to the run',
    description:
      'An hourly run of clickstream covers 10:00 to 11:00 on 5 December. Its task starts on time, 40 minutes late, or again next month. The database keeps the same data interval, so the worker sends the same query each time.',
  },
  'airflow-trigger-interval': {
    title: 'How far back a run looks',
    description:
      'A run starts at 06:00 on 5 December. With an interval of 1 hour, 6 hours or 1 day, its window ends at 06:00 and opens that much earlier. The logical date equals the start of the window.',
  },
  'airflow-clock-change': {
    title: '02:30 on nights when clocks change',
    description:
      'The schedule 30 2 * * * in Europe/Paris on three nights. On a normal night the run starts at 02:30. In spring 02:30 does not exist and the run starts at 03:30. In autumn 02:30 comes twice and one run starts, the second time. In UTC the run always starts at 02:30 UTC.',
  },
  'airflow-backfill-behavior': {
    title: 'Which dates a backfill runs again',
    description:
      'Five dates of inventory_daily: two succeeded, one failed, one has no run and one is still running. With none, only the date without a run gets one. With failed, the failed run is also cleared and runs again. With completed, the successful runs are too. The running one is left alone.',
  },
  'airflow-schedule-guess': {
    title: 'A clock guesses, an asset knows',
    description:
      'A slider sets when the inventory export is ready. A load on cron at 02:00 reads an unfinished file whenever the export is later than that. A load scheduled on the asset starts when the export task has succeeded.',
  },
  'airflow-idempotent-rerun': {
    title: 'A crash in the middle of a load, and its retry',
    description:
      'load_payments writes 1,200 payments of one day in three batches of 400 rows, and the worker is killed after two batches. When every batch is committed on its own, 800 rows stay in the table; the retry starts from the beginning and adds all 1,200, so the day ends with 2,000 rows and the task is green. With a delete before the inserts, the retry first removes the 800 rows and the day ends right, but readers see too few rows for a while. With delete and inserts in one transaction, the crash rolls everything back, and readers see either the old day or the new one. You can kill the worker at any statement and clear the task to run it again; clearing keeps counting the tries and leaves the table as it is.',
  },
  'airflow-run-twice': {
    title: 'Run it, then run it again',
    description:
      'A task writes the stock of two products. With a plain INSERT every run adds two more rows. With INSERT ON CONFLICT on the key, a second run writes into the same two rows and the table stays the same.',
  },
  'airflow-file-swap': {
    title: 'Replace a file in one step',
    description:
      'A task replaces stock.csv, which has 500 lines. If it writes over the old file and crashes halfway, readers get 250 lines. If it writes to a temporary file first, a crash leaves the old file complete, and a swap of the name puts the new one in place at once.',
  },
  'airflow-retry-waits': {
    title: 'Do the retries outlast the outage?',
    description:
      'A database is down for 25 minutes. With a fixed delay of 5 minutes, even four retries all start during the outage. With an exponential backoff of 2, the tries start at minute 0, 5, 15 and 35 at the earliest, and the third retry succeeds.',
  },
  'airflow-timeout-choice': {
    title: 'A timeout for slow days and hanging runs',
    description:
      'Five nights of a task that usually takes 20 minutes: three normal ones, a healthy slow one of 45 minutes, and one that hangs. An execution timeout of 30 minutes stops the slow night too. With 60 minutes only the hanging run is stopped. With 180 minutes it holds its slot three times as long.',
  },
  'airflow-trigger-rules': {
    title: 'How a failure or a skip spreads',
    description:
      'A DAG drawn from top to bottom: extract, then load_eu and load_us, then report, then publish and cleanup. You choose how the two loads end and the trigger rule of report. With all_success, a failed load makes report upstream_failed at once, even while the other load still runs, and publish follows; cleanup uses all_done and still runs. A skipped load makes report skipped. With one_failed, report starts at the first failure. With always it does not wait at all. The state of the DAG run comes only from the last tasks, publish and cleanup, so a rule like all_done on report can hide a failed load behind a successful run.',
  },
  'airflow-rule-table': {
    title: 'When is each rule decided?',
    description:
      'Two checks run, and a table shows for six trigger rules what the next task does now. While both run, only always starts. When one check fails, all_success, none_failed and none_failed_min_one_success give upstream_failed and one_failed starts, all at once; all_done waits for the second check.',
  },
  'airflow-branch-skip': {
    title: 'A branch and its skipped tasks',
    description:
      'The branch task pick_format returns load_csv, load_json, both or None. The loads it does not name are skipped, and the task after a skipped load is skipped too.',
  },
  'airflow-mapped-tasks': {
    title: 'One instance for every file',
    description:
      'load has no fixed number of instances. When list_new_files returns 3 paths, the scheduler creates load 0, 1 and 2. When load 1 fails, only that instance runs again. When the list is empty, load is skipped.',
  },
  'airflow-past-dependency': {
    title: 'Late and right, or on time and wrong',
    description:
      'A task computes an account balance each day from the day before. 2 December fails. With depends_on_past the later days wait, and after the repair all balances are right. Without it, 3 December runs, reads an older balance and writes 150 instead of 120, and it stays wrong after 2 December is repaired.',
  },
  'airflow-xcom-size': {
    title: 'A return value travels to the next task',
    description:
      'extract runs on worker 1 and returns a path, 300 ids, or a DataFrame with 4 or 40 million rows. The value is turned into JSON and the API server stores it in a row of the table xcom in the metadata database; load on worker 2 reads that row. With 4 million rows an hour the table grows by 4.8 GB a day. A 2 GB value is refused by Postgres and extract fails. With the object storage backend, values above a threshold become a file and the row holds only its path. If worker 1 is killed before the value is stored, extract must run again; if worker 2 is killed, load reads the stored value again.',
  },
  'airflow-taskflow-call': {
    title: 'What a task call returns',
    description:
      'The line n = count_rows() is run when the file is parsed. It gives a placeholder, not a number, and check(n) makes the dependency from count_rows to check. In a run, count_rows returns 1250, and check receives the real number.',
  },
  'airflow-pass-reference': {
    title: 'The data, or the path to it',
    description:
      'A task handles 1,000 to 1 million payments. If it returns the rows, the XCom row in the database grows with the data, up to 60 MB. If it writes them to object storage and returns the path, the row stays at 32 bytes.',
  },
  'airflow-connection-lookup': {
    title: 'Where Airflow finds a connection',
    description:
      'The connection postgres_orders can be defined in Vault, in an environment variable and in the metadata database. Airflow asks them in that order, uses the first one that knows the id and does not ask the rest. If none knows it, the task fails.',
  },
  'airflow-sensor-slots': {
    title: 'Who holds a slot while a sensor waits',
    description:
      'Three sensors and 12 jobs share 4 worker slots for one night, hour by hour; the files come at 02:00, 04:00 and 06:00. In poke mode the sensors sleep in three slots, so only one job runs in the first hour and the jobs end at 06:00. In reschedule mode each sensor gives its slot back after every check, and in deferrable mode the triggerer watches the waits, so four jobs run at once and end at 03:00. A table shows who held each slot in each hour. If a file never comes, its sensor waits until the timeout and fails. If the triggerer is stopped, the files arrive but the tasks stay deferred until a triggerer runs again or they time out.',
  },
  'airflow-poke-slot': {
    title: 'Asleep in a worker slot',
    description:
      'A sensor in poke mode uses one of two worker slots. Every 60 seconds it checks for the file and then sleeps again in the same slot. When the file lands, the next check finds it, and only then is the slot free.',
  },
  'airflow-slot-release': {
    title: 'Giving the slot back while waiting',
    description:
      'In reschedule mode the sensor leaves the worker as up_for_reschedule, the database keeps the time of the next check, and every check starts the task again. In deferrable mode the wait moves to the triggerer, the row says deferred, and the task starts again only once, after the file landed.',
  },
  'airflow-asset-events': {
    title: 'Asset events start a run',
    description:
      'conversion_report is scheduled on clicks and refunds. Each successful producing task records an event that waits. A failed task records none. When both assets have at least one event, one run starts and uses all waiting events.',
  },
  'airflow-pool-slots': {
    title: 'Which limit is full now',
    description:
      'Four runs with 17 tasks compete for slots, ten minutes at a time: two runs of orders_load, one of clicks_load and one of finance_close. All but clicks_load use the pool postgres_orders. The scheduler goes through the waiting tasks by priority and starts a task only if parallelism, the pool, max_active_tasks and max_active_runs all have room. For every run you see how many tasks wait and which limits hold them, and a table shows the running tasks over time. With 3 pool slots, finance_close waits behind orders_load, although worker slots are free. A priority_weight of 10 puts it first. With max_active_runs at 1, the second run of orders_load is not created before the first one ends. A task that hangs keeps its worker slot and its pool slot until its timeout ends it.',
  },
  'airflow-executor-place': {
    title: 'Where one task runs',
    description:
      'The task load_prices runs for 10 seconds under three executors. With LocalExecutor it is a process on the machine of the scheduler, with CeleryExecutor a process on a worker that is already running; both start in about a second. With KubernetesExecutor it gets its own pod, which takes 15 seconds to start in this example.',
  },
  'airflow-lowest-limit': {
    title: 'The lowest limit decides',
    description:
      'One run has 24 tasks ready. The pool has 6 slots, max_active_tasks is 10 and parallelism is 32, so 6 tasks run. Raising parallelism changes nothing. Raising the pool to 20 lets 10 run, because max_active_tasks is full next.',
  },
  'airflow-pool-turns': {
    title: 'Tasks share three pool slots',
    description:
      'Four tasks use the pool partner_api with 3 slots. Three need one slot and full_export needs two. When only one slot is free, full_export waits and a lighter task goes first. It starts once two slots are free.',
  },
  'airflow-priority-weights': {
    title: 'How the priority of a task adds up',
    description:
      'A table with the own and the total weight of extract, clean, load and report, which run in a chain, and of clean_logs, which stands alone. With the rule downstream, extract has 4 and report has 1. With upstream it is the other way round. With absolute only the own weight counts. A weight of 10 on report lifts all tasks before it under downstream.',
  },
  'iceberg-commit': {
    title: 'An Iceberg commit, a race and a crash',
    description:
      'Writers, a query, the catalog with its one pointer, and object storage with metadata.json files, manifest lists, manifests and data files. A writer writes 40 data files, a manifest, a manifest list and a new metadata.json; no query reads any of them until the catalog swaps its pointer in one atomic update. A query that is already running keeps the snapshot it started with. When two writers race, the second swap is refused because the pointer has moved: that writer keeps its data files and manifest, writes a new manifest list and metadata.json on the new version, and swaps again, so both appends are in the table. You can kill a writer at any step before its swap: queries notice nothing, and its files stay in storage as orphans.',
  },
  'iceberg-folder-listing': {
    title: 'A query that lists a folder',
    description:
      'A job replaces one day of orders in a plain folder: it deletes two old files, then writes two new ones. A count that lists the folder between those steps finds 200, 0, 100 and again 200 rows, because a listing shows whatever files exist at that moment.',
  },
  'iceberg-tree-walk': {
    title: 'From the table name to the data files',
    description:
      'A query for one day follows names down the Iceberg tree: the catalog names the metadata.json file, that names the current manifest list, and the list names three manifests with the days each one holds. Two manifests are skipped, and the third names the 40 data files to open out of 2,465.',
  },
  'iceberg-pointer-swap': {
    title: 'The moment of the swap',
    description:
      'All files of an append are written, and the catalog still points at 00003.json while a query runs. The swap moves the pointer to 00004-a.json. The running query keeps reading its 2,400 files; a query started afterwards reads 2,440.',
  },
  'iceberg-metadata-tables': {
    title: 'Metadata tables are the tree as rows',
    description:
      'Three queries with their output. orders.snapshots comes from metadata.json and shows what each commit added. orders.manifests comes from the current manifest list. orders.files comes from the manifests, here counted per day. None of them opens a data file.',
  },
  'iceberg-pruning': {
    title: 'Why each file is read or skipped',
    description:
      'Manifests of the clickstream table, each with its data files, their partition and their min and max of event_time and user_id. A query is planned in three steps: the manifest list skips manifests by partition range, the manifests skip files by partition and by min and max, and the files that may match are opened. For one day and user 42, the unsorted files of that day all span user 42, so all three are opened and two hold no match. A sort order changes nothing for files that exist; once the day is rewritten, one file is opened. A new hourly partitioning applies only to new and rewritten files. A filter on a CAST of event_time can be compared with nothing, so every file is opened.',
  },
  'iceberg-partition-transforms': {
    title: 'From a column value to a partition',
    description:
      'Four transforms applied to four rows each. days and hours cut a timestamp, bucket(16, customer_id) hashes the customer into one of 16 buckets, and truncate(4, zip_code) keeps the first four characters. The loader writes only the column; the partition is computed.',
  },
  'iceberg-hidden-filter': {
    title: 'A filter on event_time becomes one on days',
    description:
      'A slider sets the start time of the filter. Iceberg turns it into a filter on the day partitions: earlier days are skipped, later days are read. When the filter starts in the middle of a day, that whole day is read and its early rows are dropped.',
  },
  'iceberg-spec-evolution': {
    title: 'Two partition specs in one table',
    description:
      'A table with daily partitions of 80 GB. Replacing days with hours adds a second spec to the metadata and rewrites nothing. Days written afterwards have 24 hourly partitions, so one hour costs about 3.3 GB to read instead of 80 GB. The old days stay daily.',
  },
  'iceberg-sorted-ranges': {
    title: 'The same rows, sorted or not',
    description:
      'Twelve rows of one day in three files with the min and max of user_id. In arrival order each file spans almost every user, so a lookup opens nearly all of them. Written in order of user_id, each file has a narrow range and a lookup opens one at most.',
  },
  'iceberg-snapshot-expiry': {
    title: 'Which snapshot keeps which file',
    description:
      'The inventory table night by night: its snapshots, the data files each one lists, and the files in object storage with the snapshots that use them. An append adds one file and shares the rest. An overwrite of the east warehouse replaces one file, and the old one stays for older snapshots. A load that crashes leaves an orphan that no snapshot lists. Expiry removes snapshots older than two nights and deletes only the files that no kept snapshot lists: shared files stay, and so does the orphan, which needs remove_orphan_files. A rollback makes the parent snapshot current again and deletes nothing. A tag protects its snapshot from expiry. Reading snapshot 1 works until it has expired.',
  },
  'iceberg-rollback': {
    title: 'A rollback moves one pointer',
    description:
      'Snapshot 2 replaced a file of snapshot 1 with wrong data. Rolling back makes snapshot 1 current again, which lists the old file. Snapshot 2 and its file stay in storage until they expire, and the next load builds on snapshot 1.',
  },
  'iceberg-storage-growth': {
    title: 'One full copy per snapshot kept',
    description:
      'A 200 GB table is overwritten every night. Without expiry the storage grows by 200 GB a night, 6 TB after 30 nights, while a query still reads 200 GB. Daily expiry of snapshots older than 5 days holds it at 1 TB, and time travel reaches back only that far.',
  },
  'iceberg-orphan-cleanup': {
    title: 'Orphan cleanup during a slow backfill',
    description:
      'A backfill has been writing files for 5 days that no metadata lists yet, and an old orphan is 10 days old. Cleaning up files older than 7 days deletes only the orphan. Cleaning up files older than 3 days deletes two files of the backfill as well; its commit still succeeds, and queries then fail because the files are missing.',
  },
  'iceberg-branch-publish': {
    title: 'Write to a branch, then move main',
    description:
      'Branches main and audit start at the same snapshot. A load commits to audit, where checks read it while readers of main see nothing new. A fast-forward moves main to the head of audit without copying data. If another job has committed to main in the meantime, the fast-forward is refused, because it would drop that commit.',
  },
  'iceberg-cow-mor': {
    title: 'What an update does to the files',
    description:
      'Twelve orders in three data files, with every row, every delete file and what a reader makes of them. An update of orders 2 and 7 under copy-on-write writes two whole files again, 8 rows for 2 changes, and a read still opens 3 files. Under merge-on-read Spark writes the positions of the two old rows into delete files and the new versions into a small file, so a read opens 6 files and drops the deleted rows. Flink writes only the keys, and a reader must check them in every older file that may hold them. Compaction writes the rows that are left into new files. Position delete files whose data file is gone stay listed until they are cleaned up as well. All replaced files stay in storage for older snapshots.',
  },
  'iceberg-rewrite-or-record': {
    title: 'One deleted row, two ways to write it',
    description:
      'A 512 MB file holds one order that is deleted. Copy-on-write writes a new 512 MB file without the row, and queries open only that file. Merge-on-read writes a delete file of about 2 KB, and every query opens both files and drops the row.',
  },
  'iceberg-delete-kinds': {
    title: 'Inside a delete file',
    description:
      'The content of three kinds of delete. A position delete file lists a data file and row positions. A deletion vector is one bitmap of positions for one data file. An equality delete file holds only a key, such as order_id 42, which readers must compare with the rows of every older file that may hold it.',
  },
  'iceberg-merge-upsert': {
    title: 'MERGE needs one source row per target row',
    description:
      'A stock count holds one row per warehouse and product, but the MERGE compares only the product. It fails, because one target row matches the counts of both warehouses, and nothing is committed. Once the ON clause compares the warehouse too, the MERGE updates two rows and inserts one in one commit.',
  },
  'iceberg-compaction': {
    title: 'Compaction is one more commit',
    description:
      'Flink has committed 60 files of 2 MB. Compaction copies them into one file of 120 MB and commits. A query that was already running keeps reading its 60 files, a new query opens one, and the small files stay in storage for older snapshots.',
  },
  'iceberg-concurrent-commit': {
    title: 'Which commits fit together',
    description:
      'Two jobs change the orders table through one REST catalog. You choose what each does: append late rows to 5 December, compact 5 December, or delete a customer in 5 or 1 December. Each job reads a snapshot, writes files, checks for conflicts and asks the catalog to commit if main is still at the snapshot it expects. If main has moved, the catalog answers 409. The job then looks at what was committed since it read the table. If the files it replaces are still there and no matching rows were added, it builds new metadata and asks again. A compaction fails when a delete has replaced one of its files, but not after an append. A delete fails after an append to the same day, because the new rows could match its filter. A failed check is a ValidationException, and the job must run again.',
  },
  'iceberg-two-catalogs': {
    title: 'Two catalogs, two pointers',
    description:
      'The payments table is registered in Hive Metastore and in a REST catalog. Flink commits through the first, Spark through the second, and every commit succeeds. Each catalog moves only its own pointer, so each shows the rows of one engine, and neither shows all rows written. When Flink moves to REST, the rows it committed through Hive Metastore stay behind.',
  },
  'iceberg-two-appends': {
    title: 'Two jobs on different files',
    description:
      'A compaction of 5 December and a delete in 1 December have written their files, and both expect main at snapshot 10. The first request moves main to 11. The second is refused with 409. Its job finds that the files it replaces are still there, builds its commit on 11 and gets snapshot 12.',
  },
  'iceberg-format-versions': {
    title: 'Which format version fits every reader',
    description:
      'Four example readers of the shipments table: Spark and Trino read up to format v3, Flink up to v2, and an export script only v1. With all four in use, the table must stay at v1. Without the script v2 with delete files is possible, and without Flink as well v3 with deletion vectors.',
  },
  'iceberg-column-ids': {
    title: 'Old files, read by column id',
    description:
      'One old data file in which the loader filled first_name and last_name the wrong way round. After the two names are swapped in the schema, reading by id gives the right names, and reading by name gives the wrong ones again. After segment is dropped and added again it has id 5: by id it is null, and by name the dropped value would wrongly come back.',
  },
  'lakehouse-maintenance': {
    title: 'Which files each maintenance job touches',
    description:
      'A streaming clickstream table day by day: its snapshots, the manifests of the current snapshot, and every data file sorted by who lists it: the current snapshot, only older snapshots, or none. Each day adds three small files, manifests and snapshots. Compaction writes one bigger file per day, so queries open fewer files, but storage grows, because older snapshots still list the small ones. Expiry frees them only once those snapshots are older than the time kept. Orphan cleanup deletes the leftover of a failed write, which expiry never sees. Rewriting manifests makes planning cheaper and touches no data file. Expiring all but the latest snapshot while a long query runs on an older one deletes its files, and the query fails.',
  },
  'lakehouse-layers': {
    title: 'One query through four layers',
    description:
      'A query goes from the engine to the REST catalog, which names a metadata file, to the Iceberg metadata, which names 40 data files, to MinIO, which holds them. Swapping Trino for DuckDB changes only the top layer: the catalog, the metadata and the files stay where they are.',
  },
  'lakehouse-medallion-rebuild': {
    title: 'Which layers to build again',
    description:
      'Bronze holds three raw events of two payments, and silver one row per payment, one of them refunded. The gold job counts the refunded payment as well, so revenue is 70 instead of 20. Fixing the code changes no table. Rebuilding silver changes nothing, because it was right. Rebuilding gold from silver corrects the revenue.',
  },
  'lakehouse-table-health': {
    title: 'From a number to a job',
    description:
      'Four checks with their SQL and example output. A tiny average file size asks for rewrite_data_files, a long list of old snapshots for expire_snapshots, thousands of tiny manifests for rewrite_manifests, and a dry run that lists unreferenced files for remove_orphan_files.',
  },
  'lakehouse-commit-budget': {
    title: 'How much one commit should hold',
    description:
      'A shop takes 300 orders a second and a commit takes about 2 seconds. With one order per commit, 600 seconds of commit work arrive every second, which can never keep up. With one minute of orders per commit, 18,000 rows go into one commit and there are 1,440 commits a day.',
  },
  'k8s-reconcile': {
    title: 'Who notices, who writes, who acts',
    description:
      'A simulation of the reconcile loop. A Deployment is stored in etcd through the API server; the Deployment controller writes a ReplicaSet, the ReplicaSet controller creates pod objects, the scheduler binds them to nodes, and the kubelets start containers and report back. You can change the replicas, delete a pod or cut off node-2. A deleted pod is replaced at once. A lost node is marked Unknown after about 50 seconds, and its pod is replaced only after another 5 minutes, while the old container may still run.',
  },
  'k8s-create-pods': {
    title: 'Three parts, one job each',
    description:
      'A Deployment with 3 replicas is stored in etcd and no pod exists yet. The ReplicaSet controller creates three pod objects, the scheduler writes a node into each, and the kubelets start the containers and then report them as Running. No part can act before the one ahead of it has written its result.',
  },
  'k8s-pod-owners': {
    title: 'Who replaces a deleted pod',
    description:
      'Three pods are owned by a ReplicaSet and one, psql-client, was created by hand. When an owned pod is deleted, the ReplicaSet controller counts one too few and creates a new pod with a new name and IP. When the bare pod is deleted, no controller counts it and nothing replaces it.',
  },
  'k8s-label-selector': {
    title: 'One label, two selectors',
    description:
      'A ReplicaSet and a Service both select app=orders-api. When the label of one pod changes, the pod keeps running but leaves the Service endpoints, and the ReplicaSet releases it and creates another. When the label is changed back, the ReplicaSet adopts the pod and deletes a surplus one.',
  },
  'k8s-git-drift': {
    title: 'The file and the live object',
    description:
      'The manifest in Git and the Deployment in etcd both say 3 replicas. Scaling with kubectl changes only the live object, and the cluster adds pods. Applying the file writes 3 again, and the cluster deletes the extra pods.',
  },
  'k8s-requests-limits': {
    title: 'Placed by requests, killed by real use',
    description:
      'A simulation of five pods on two nodes with 32 GiB each. The scheduler adds up requests, not real use: trino-worker asks for 24Gi and stays Pending although both nodes are half idle, until its request is lowered. At run time, spark-exec-1 above its CPU limit is throttled, and above its memory limit it is OOMKilled with exit code 137 and restarted on the same node. When the notebook fills a node, the kubelet evicts the pod that is furthest above its memory request, which is the notebook; Guaranteed Postgres stays.',
  },
  'k8s-limit-effects': {
    title: 'Over the limit: pause or kill',
    description:
      'A container with a limit of 4 CPUs and 8Gi. With 8 busy threads it uses its CPU time in 50 ms and is paused for the other 50 ms of every 100 ms. With more than 8 GiB of memory the kernel kills it: OOMKilled, exit code 137.',
  },
  'k8s-paper-full': {
    title: 'Full on paper',
    description:
      'Eight pods that each use 5 GiB and one node with 32 GiB. With a request of 16Gi two pods fit and six are Pending, while the node uses 10 GiB. With 6Gi five fit. With 2Gi all eight are placed, but together they want 40 GiB, more than the node has.',
  },
  'k8s-eviction-order': {
    title: 'Who is evicted first',
    description:
      'Four pods on a node that is short of memory. The kubelet first evicts csv-import, a Burstable pod that uses 6 GiB more than it requested, then debug-shell, a BestEffort pod that is 3 GiB above its request of nothing. Kafka, which is Guaranteed, and dbt-run, which is Burstable but within its request, stay.',
  },
  'k8s-node-rules': {
    title: 'Which nodes may take the pod',
    description:
      'Three nodes: node-1 with label disk=hdd, node-2 with disk=ssd, and gpu-1 with disk=ssd and a GPU taint. A nodeSelector rules out nodes with another label. The taint repels every pod without a matching toleration. A toleration alone opens gpu-1 but does not pull the pod there.',
  },
  'k8s-statefulset-volumes': {
    title: 'What a replacement pod finds',
    description:
      'A simulation of two Kafka members on three nodes. You choose a StatefulSet or a Deployment, and a claimed disk or an emptyDir. Controllers create pods and claims, the scheduler places a pod, a disk is made and bound to the claim, and the node attaches it. When kafka-1 of a StatefulSet with claims is deleted, the new pod has the same name and finds its messages, also on another node. With an emptyDir the volume is empty. Two pods of a Deployment that share one ReadWriteOnce claim cannot run on two nodes: one stays in ContainerCreating with a Multi-Attach error. Scaling down keeps the claims.',
  },
  'k8s-config-update': {
    title: 'How a new value reaches a pod',
    description:
      'Two pods read BATCH_SIZE from one ConfigMap. After a change, the kubelet rewrites the mounted file within about a minute. The environment variable of the other pod keeps the old value until the pod is restarted.',
  },
  'k8s-secret-readers': {
    title: 'Two ways to read a Secret',
    description:
      'A stolen backup of etcd and a developer with kubectl. Without protection the backup shows the password as plain text, and the developer gets base64 text that anyone can decode. Encryption at rest makes the backup unreadable, but the API server still decrypts for the developer. RBAC stops the developer, but not the reader of an unencrypted backup.',
  },
  'k8s-claim-binding': {
    title: 'From claim to disk',
    description:
      'A claim for 100Gi of fast-ssd stays Pending until a pod uses it; then a disk is made and bound. When the pod is deleted, claim and disk stay. When the claim is deleted, the disk is deleted too, because the reclaim policy is Delete.',
  },
  'k8s-ordered-pods': {
    title: 'Up in order, down in reverse',
    description:
      'A StatefulSet pg with three replicas. The controller creates pg-1 only when pg-0 is ready, and pg-2 only when pg-1 is ready. Scaling down removes the highest number first. The claims data-pg-1 and data-pg-2 stay and are used again after scaling up.',
  },
  'k8s-cronjob-concurrency': {
    title: 'When one run is still going',
    description:
      'A simulation of an hourly CronJob on a time axis from 01:00 to 06:00. Runs take 20 minutes, but the 01:00 run takes 160. With Allow the 02:00 and 03:00 runs start beside it. With Forbid nothing starts while it is active; when it ends at 03:40, the 03:00 run starts late and the 02:00 run never does. With Replace it is stopped unfinished at 02:00. A starting deadline of 10 minutes prevents late starts. You can also stop the CronJob controller: when it is back, only the latest missed run is started.',
  },
  'k8s-job-retries': {
    title: 'Each retry is a new pod',
    description:
      'Job load-rates has backoffLimit 3. Each failure leaves a failed pod and leads to a new one after 10, 20 and 40 seconds. The fourth failure is over the limit, and the Job is Failed. One success makes it Complete.',
  },
  'k8s-indexed-job': {
    title: 'The index stays with its slice',
    description:
      'An Indexed Job with 6 completions and a parallelism of 2. When an index finishes, the next one starts, and never more than two run. When a pod crashes, a new pod gets the same index and starts that slice again. After 6 crashes, the default backoffLimit, one more would fail the Job.',
  },
  'k8s-starting-deadline': {
    title: 'Late, or not at all',
    description:
      'A daily CronJob is due at 02:00 in Ho Chi Minh City, which is 19:00 UTC, with startingDeadlineSeconds 1800. If its controller is back up to 30 minutes late, the run still starts. Later than that the run is skipped until the next day.',
  },
  'k8s-job-history': {
    title: 'What the history limits keep',
    description:
      'A nightly CronJob keeps its last 3 succeeded Jobs and its last failed Job. When one more of a kind finishes, the oldest of that kind is deleted together with its pod and log.',
  },
  'k8s-rolling-update': {
    title: 'A rolling update, pod by pod',
    description:
      'A simulation of a Deployment with 4 replicas that changes from v1 to v2. The controller adds new pods up to replicas plus maxSurge and removes old ones while replicas minus maxUnavailable stay ready. The Service lists only ready pods as endpoints, so a new pod gets traffic after its readiness probe succeeds. If v2 never becomes ready, the rollout stalls, old pods keep serving, and after 10 minutes the Deployment reports it without rolling back; kubectl rollout undo does that. With both settings at 0 the API server rejects the change.',
  },
  'k8s-service-address': {
    title: 'One address in front of changing pods',
    description:
      'The Service dq-api keeps the address 10.96.14.20. Each call is sent on to one of the ready pods. When a pod is replaced, the new one has another IP and gets traffic only when it is ready, while the Service address stays the same.',
  },
  'k8s-probe-effects': {
    title: 'What each probe changes',
    description:
      'While the startup probe has not succeeded, no other probe runs. When readiness fails, the pod leaves the Service endpoints and is not restarted. When liveness fails, the kubelet restarts the container and startup begins again.',
  },
  'k8s-surge-math': {
    title: 'What 25 % means for your replicas',
    description:
      'A slider sets the number of replicas. With both settings at 25 %, maxSurge is rounded up and maxUnavailable is rounded down. With 5 replicas there are at most 7 pods and at least 4 ready. With 1 replica no pod may be missing, so the new pod must be ready first.',
  },
  'k8s-drain-budget': {
    title: 'A drain asks, the budget answers',
    description:
      'Three kafka-connect pods on three nodes with a budget of minAvailable 2. Draining node-1 evicts one pod. Draining node-2 is refused with 429 while only two pods are available, and succeeds after the replacement is ready.',
  },
  'k8s-pod-debug': {
    title: 'Find out why the pod does not work',
    description:
      'A simulation of six reports from colleagues. You choose which kubectl command to run, read its shortened output, and then choose a fix. The commands show how far the pod got: created, scheduled, image pulled, app runs, ready. The causes are a missing setting that only logs with previous shows, a memory request larger than any node, a wrong image tag, a memory limit that leads to an OOM kill with exit code 137, a readiness probe on a wrong path, and a namespace quota that stops the pod from being created, which only get events shows. A wrong fix leaves the pod as it was.',
  },
  'k8s-command-sources': {
    title: 'What each command reads',
    description:
      'The status, the last ended container and the events are stored in etcd; the log files of the ended and of the newest container are on the disk of the node. get pods reads the status, describe reads all three from etcd, and logs reads only the file of the newest container.',
  },
  'k8s-backoff': {
    title: 'CrashLoopBackOff is a growing wait',
    description:
      'The first restart comes at once. After that the kubelet waits longer before each start: 10, 20, 40, 80 and 160 seconds, then never more than 300. After the container has run for 10 minutes without a problem, the next crash counts as the first again.',
  },
  'k8s-exit-codes': {
    title: 'Who ended the process',
    description:
      'Four endings and the exit code each leaves. Finished work gives 0 and an exception gives 1, both chosen by the app. The kernel kills a process over its memory limit with signal 9, which gives 137. The kubelet asks a process to stop with signal 15, which gives 143.',
  },
  'k8s-rbac': {
    title: 'A role must be bound',
    description:
      'Service account dq-checker wants to list ConfigMaps. Without rules the API server answers no. A Role that allows get and list changes nothing until a RoleBinding gives it to the account. After that list is allowed, while delete is still forbidden.',
  },
  'k8s-network-policy': {
    title: 'Which policy selects which pod',
    description:
      'A simulation of namespace data with airflow-worker, a notebook and postgres. You apply or delete five policies: deny all ingress, postgres from airflow, deny all egress, allow DNS, and airflow to postgres. For each pod the scene lists the policies that select it for ingress and for egress. A connection goes through three checks: the name lookup, leaving the source, and entering the target. The allow rule for postgres alone already keeps the notebook out. After deny all egress, airflow-worker needs both DNS and an egress rule, besides the ingress rule at postgres. With a network plugin that does not enforce policies everything connects.',
  },
  'k8s-policy-enforced': {
    title: 'Stored is not enforced',
    description:
      'A policy that lets only cart enter redis. With Calico the policy becomes filter rules on the node, and a test pod from another namespace times out. With Flannel alone the policy is stored in etcd, no filter rule exists, and the test pod still connects.',
  },
  'k8s-policy-from': {
    title: 'Who a from entry lets in',
    description:
      'Four pods: metabase and jupyter, each in namespaces data and bi. A pod label alone lets in metabase from data, the namespace of the policy. A namespace alone lets in both pods from bi. Both selectors in one entry let in only metabase from bi. Written as two entries they let in three pods.',
  },
  'k8s-default-deny': {
    title: 'The pod nobody thought of',
    description:
      'Only clickhouse has a policy. A newly deployed superset is open to every pod in the cluster. After a deny-all ingress policy, superset accepts nobody until a policy allows nginx, and clickhouse still accepts metabase.',
  },
  'k8s-policy-types': {
    title: 'What a missing policyTypes means',
    description:
      'A policy with egress rules only. Without policyTypes it also counts as an ingress policy with no rules, so nobody may enter the pods. With policyTypes set to Egress, incoming traffic stays open.',
  },
  'k8s-kubeadm-bootstrap': {
    title: 'Bring up a cluster',
    description:
      'A simulation of three prepared machines. kubeadm init starts the control plane on cp1 and prints a token, but cp1 stays NotReady and CoreDNS Pending until a network plugin is applied. Workers can join before or after that. After 25 hours the token is expired and a join is refused until a new token is created. A join before init finds no API server.',
  },
  'k8s-static-pods': {
    title: 'The file decides',
    description:
      'The kubelet reads etcd.yaml from the manifests folder and runs etcd. Deleting the pod with kubectl removes only a copy in the API, which is created again. Moving the file away stops the container, and moving it back starts it.',
  },
  'k8s-join-token': {
    title: 'Two checks in one join',
    description:
      'During a join the node compares the CA of the server with the hash, and the cluster checks the token. With an expired token the cluster refuses the node. When another server answers, the hash does not match and the node stops before it sends more.',
  },
  'k8s-cluster-upgrade': {
    title: 'Upgrade node by node',
    description:
      'A simulation of cp1 and two workers that go from 1.36 to 1.37 while two orders-api pods keep serving. The control plane is upgraded first. Each node is then drained, gets the new kubelet, and is uncordoned. A kubelet newer than the API server is stopped, a kubelet upgrade without a drain is stopped, and draining the second worker while the first is still cordoned is blocked by the disruption budget.',
  },
  'k8s-version-skew': {
    title: 'How old may a kubelet be?',
    description:
      'The API server is 1.37. Kubelets 1.37, 1.36, 1.35 and 1.34 are supported. 1.33 is too old, and 1.38 is newer than the API server, which is never supported.',
  },
  'k8s-ha-control-plane': {
    title: 'Control plane nodes that fail',
    description:
      'A simulation with one to five control plane nodes, each with an API server and an etcd member. You stop and start nodes and try to add a pod. While more than half of the members run, the change is saved, and the scheduler lease moves when its holder stops. Without a majority nothing can be saved, but the pods that already run keep serving customers.',
  },
  'k8s-leader-lease': {
    title: 'One works, one waits',
    description:
      'Two controller managers and one lease. When cp1 stops, its name stays in the lease until the lease runs out. Then cp2 takes it and works. When cp1 returns, it waits.',
  },
  'k8s-quorum-size': {
    title: 'Members and failures',
    description:
      'For one to seven etcd members, the number needed for a write and the number that may fail. Three and four members both survive one failure, five and six both survive two.',
  },
  'k8s-rbac-check': {
    title: 'May the analyst do this?',
    description:
      'You choose a request of service account analyst, a kind of role, the resources in its rules, and a binding. The visual checks the binding, its reach and the rules in order, and names the first one that fails. It also lists every request the same rules allow. A RoleBinding reaches only namespace bi, pods/log must be listed separately, and nodes need a ClusterRoleBinding.',
  },
  'k8s-api-gates': {
    title: 'Which gate said no?',
    description:
      'Four attempts to create a pod. An expired certificate stops at authentication, a missing role at authorization, and a used-up quota at admission. The last two both print Forbidden, with different reasons. When all is in order the pod is saved in etcd.',
  },
  'k8s-role-reach': {
    title: 'The binding sets the reach',
    description:
      'A role that reads pods, given in three ways. With a RoleBinding in shop it works only in shop, whether it is a Role or a ClusterRole. With a ClusterRoleBinding it works in every namespace.',
  },
  'k8s-gateway-routing': {
    title: 'From the Gateway to a pod',
    description:
      'You send a request with a host and a path to Gateway public in infra. Four checks run in order: is the route from sales attached, does the host match, does the path match the prefix /orders, and is a pod ready. The first that fails decides the answer: 404 for the first three, 503 without a ready pod. By default the Gateway accepts only routes from its own namespace.',
  },
  'k8s-service-ports': {
    title: 'Who can use which type?',
    description:
      'A pod can call every Service type by name. A machine near the nodes needs a NodePort or LoadBalancer Service and port 30080. A customer outside needs a LoadBalancer Service with an address of its own.',
  },
  'k8s-path-match': {
    title: 'Exact and Prefix',
    description:
      'The rule is for path /orders. Exact matches only /orders. Prefix also matches /orders/ and /orders/17, but not /ordersheet.',
  },
  'k8s-network-debug': {
    title: 'Which layer is broken?',
    description:
      'Five tickets with the same complaint and different causes: CoreDNS, the selector, the targetPort, kube-proxy, or a network policy. You look up the name, list the endpoints, call the ClusterIP and call a pod directly. After each test the causes that no longer fit are ruled out. The cause can be named when only one is left.',
  },
  'k8s-service-rewrite': {
    title: 'The address that nobody has',
    description:
      'A client connects to the Service address 10.96.7.7. Rules in the kernel of its own node replace it with the address of a ready pod before the packet leaves. When one pod is not ready, its rule disappears and all requests go to the other one.',
  },
  'k8s-dns-search': {
    title: 'What the resolver tries',
    description:
      'A pod in namespace shop looks up four names. cart is found with the first suffix. mail.office needs the second. example.org is tried with all three suffixes before the plain name is found. With a dot at the end it is found at once.',
  },
  'k8s-volume-lifecycle': {
    title: 'From claim to disk and back',
    description:
      'A simulation of a claim, a pod and the volumes behind them. With WaitForFirstConsumer the claim is Pending until a pod uses it. A claim in use is Terminating until the pod is gone. With Delete the volume and its data disappear with the claim. With Retain the volume stays Released, and after its claimRef is cleared a new claim can bind it and find the old data.',
  },
  'k8s-claim-match': {
    title: 'Which volume fits the claim?',
    description:
      'Three free volumes with different size, access mode and class. The smallest volume that fits all three wishes is bound. If none fits, the claim stays Pending.',
  },
  'k8s-access-modes': {
    title: 'One node, all nodes, one pod',
    description:
      'Three pods want one volume, two on node-1 and one on node-2. With RWO both pods on node-1 get it. With RWX all three do. With RWOP only the first pod does.',
  },
  'k8s-autoscaler': {
    title: 'The autoscaler at work',
    description:
      'A simulation of an autoscaler with a target of 60% CPU, 3 to 10 pods. You set the load and run rounds of 15 seconds. When the load rises, the number is computed in one step, with at most 4 more pods or double the number in one round. When the load falls, the pods stay until no round in the last 5 minutes asked for more.',
  },
  'k8s-hpa-formula': {
    title: 'How many pods does it ask for?',
    description:
      'You set the number of pods and their average CPU use. The result is the number of pods times use divided by the target of 60%, rounded up. Between 54% and 66% nothing changes.',
  },
  'k8s-quota-admission': {
    title: 'Defaults first, then the quota',
    description:
      'A new pod in a namespace with a quota on CPU requests. Without a request it is refused. A LimitRange fills in 100m before the quota is checked, and the pod is accepted. A request in the pod itself is used as it is.',
  },
  'k8s-crd-operator': {
    title: 'A new kind, and who acts on it',
    description:
      'A simulation with three files: a CRD, an operator and a Backup object. Without the CRD the object is refused. With the CRD but no operator it is only stored. With both, the operator creates a CronJob, and creates it again when you delete it. Deleting the operator leaves the CronJob in place. Deleting the CRD removes the object and its CronJob.',
  },
  'k8s-config-hash': {
    title: 'New content, new name',
    description:
      'A ConfigMap made by Kustomize has a hash of its content in its name. When LOG_LEVEL changes, the name changes, the pod template refers to the new name, and new pods start with the new value.',
  },
  'k8s-operator-loop': {
    title: 'Compare and correct',
    description:
      'An object asks for a number of database instances. You ask for a third one or lose a pod. In both cases nothing happens until the operator compares wanted and real and creates what is missing.',
  },
  'k8s-cluster-repair': {
    title: 'Find the cause, then repair',
    description:
      'Four clusters with a report each: a kubelet that stops because swap is on, an API server with a wrong flag, a scheduler with a wrong file name, and a node with a full disk. You look at nodes, system pods, the kubelet log, crictl and disk space. The right repair works only after you have seen the output that proves the cause.',
  },
  'k8s-node-conditions': {
    title: 'True, False, Unknown',
    description:
      'Conditions of a node in three situations. Healthy: Ready is True, DiskPressure is False, no taint. Disk almost full: Ready stays True, DiskPressure is True, and no new pods come. Kubelet down: both are Unknown, and the node gets the taint unreachable.',
  },
  'k8s-control-plane-down': {
    title: 'What crictl tells you',
    description:
      'kubectl is refused. If crictl shows no API server container, read the kubelet log. If the container exited, read its own log. If it runs, check the address in your kubeconfig, the load balancer and the firewall.',
  },
  'k8s-usage-requests': {
    title: 'Used and requested',
    description:
      'Three nodes with 4000m CPU each are about 90% requested but mostly idle. A new pod that requests 1000m stays Pending. When you lower the request of an app that never uses it, such as wiki or search, a node has room and the pod starts.',
  },
  'k8s-log-files': {
    title: 'Which lines does kubectl logs show?',
    description:
      'A container writes logs, and the node starts a new file every 10 MiB. kubectl logs reads only the newest file. The node keeps 5 files, and the oldest lines are deleted after that.',
  },
  'spark-read-modes': {
    title: 'A bad value in the file',
    description:
      'A CSV file with three rows, one with the amount n/a. PERMISSIVE keeps the row with NULL, DROPMALFORMED removes the row, and FAILFAST stops the job.',
  },
  'spark-null-logic': {
    title: 'True, false or NULL',
    description:
      'Four conditions for one row whose status is NULL, open or paid. For NULL, both the equal and the not-equal test answer NULL, so the row is dropped. isNull and eqNullSafe always answer true or false.',
  },
  'spark-when-order': {
    title: 'The first true branch wins',
    description:
      'Two chains of when with the same tests in another order. An amount of 150 is big if the test for 100 comes first, but medium if the test for 20 comes first. A NULL amount ends in otherwise.',
  },
  'spark-day-zone': {
    title: 'One moment, two days',
    description:
      'An order at 23:30 UTC on 1 March 2026. With the session time zone UTC or New York it belongs to 1 March, with Hanoi to 2 March.',
  },
  'spark-rank-ties': {
    title: 'Three ways to number equal rows',
    description:
      'Amounts 30, 30 and 10. row_number gives 1, 2, 3; rank gives 1, 1, 3; dense_rank gives 1, 1, 2.',
  },
  'spark-explode-rows': {
    title: 'What happens to an empty array?',
    description:
      'Order 1 has the items a and b, order 2 has none. explode gives two rows and loses order 2. explode_outer keeps order 2 with NULL. posexplode adds the position.',
  },
  'spark-python-batches': {
    title: 'How often is your function called?',
    description:
      'One partition with 25,000 rows. A udf is called 25,000 times, a pandas_udf 3 times with up to 10,000 rows each, and a built-in function needs no Python at all.',
  },
  'spark-job-layers': {
    title: 'Same logic, other ends',
    description:
      'In production the job reads 40 million rows and writes a table. In a test, five rows come in and the result is compared. The functions in the middle are the same.',
  },
  'spark-dataframe-steps': {
    title: 'Nothing runs until you ask',
    description:
      'A query on three orders. You add a filter, a tax column or drop the amount, in any order. The rows it would give change, but Spark runs no job until show is called. Adding the tax after dropping the amount gives an error at once.',
  },
  'spark-null-filter': {
    title: 'Which rows survive the filter?',
    description:
      'Four orders with the status paid, open, NULL and paid pass a filter one by one. Not equal to paid keeps one row, equal to paid two, isNull one, the negated eqNullSafe two, and NOT IN with a NULL in the list none.',
  },
  'spark-window-frame': {
    title: 'Move through the window',
    description:
      'Four sales of 10, 30, 30 and 5, two of them on the same day. The default frame gives the totals 10, 70, 70, 75. A rows frame gives 10, 40, 70, 75. The last two rows give 10, 40, 60, 35, and the whole group always 75.',
  },
  'spark-json-flatten': {
    title: 'From one text to clean rows',
    description:
      'Three orders as JSON with totals 50, 20 and 10. After explode, the sum is 120 and one order is lost. After explode_outer, the sum is 130 and all orders are there. Adding up inside the array keeps one row per order, and the sum is right: 80.',
  },
  'spark-python-tool': {
    title: 'The cheapest tool that works',
    description:
      'Four jobs and five tools. A domain in lower case needs only built-in functions. A phone library fits a udf. A model that loads slowly fits mapInPandas. A curve for each shop needs applyInPandas.',
  },
  'spark-dataframe-test': {
    title: 'Will this test pass?',
    description:
      'A result is compared with expected rows. Another row order, a tiny difference in a double and a NOT NULL column pass. A repeated row, 1.01 for 1.0, BIGINT for INT, an empty text for NULL, and another order with checkRowOrder fail.',
  },
  'py-shared-list': {
    title: 'One list, two names',
    description:
      'With b = orders there is one list with two names, so b.append(103) also changes orders. With orders.copy() there are two lists, and orders keeps two items.',
  },
  'py-main-guard': {
    title: 'What runs at import?',
    description:
      'Running the file starts the load. Importing it with a main guard only defines the function. Importing it without the guard starts the load as well.',
  },
  'py-class-attribute': {
    title: 'Where is the list made?',
    description:
      'A list in the class body is shared: an error added to object a also shows in b. A list made in __init__ belongs to one object.',
  },
  'py-method-lookup': {
    title: 'Which method runs?',
    description:
      'Python looks in ListSource, then in Source, then in object. read is found in ListSource, describe in Source, and close nowhere, which gives an AttributeError.',
  },
  'py-encoding-pairs': {
    title: 'Same bytes, other letters',
    description:
      'The word Köln. Read with the same encoding it is right. UTF-8 bytes read as Latin-1 give wrong letters without an error. Latin-1 bytes read as UTF-8 stop with an error. A file from Excel starts with a hidden mark.',
  },
  'py-csv-quotes': {
    title: 'A comma inside a value',
    description:
      'The line 7, "Hue, VN", 0012 and an empty field. split cuts it into five fields and breaks the city. The csv module gives four correct fields, all of them texts.',
  },
  'py-used-generator': {
    title: 'Read it twice',
    description:
      'The sum of 10, 20 and 30, two times. A list gives 60 and 60. A generator gives 60 and then 0, without an error.',
  },
  'py-try-order': {
    title: 'Which parts run?',
    description:
      'With the text 20.5, try, else and finally run. With n/a, try stops, except raises a clearer error, and finally still runs.',
  },
  'py-status-action': {
    title: 'What does the answer mean?',
    description:
      '200: use the data. 404: do not repeat. 429: repeat after the time in Retry-After. 503: try again with longer waits.',
  },
  'py-sql-values': {
    title: 'Text or parameter?',
    description:
      "Three values in a query. The name ana works both ways. O'Brien breaks the query built from text. An attack returns all orders with the text query and none with a parameter.",
  },
  'py-missing-keys': {
    title: 'Do two missing keys match?',
    description:
      'An order without a customer is joined to a table that also has a row without a customer. pandas matches the two, Polars and SQL do not.',
  },
  'py-blocking-call': {
    title: 'A call that blocks',
    description:
      'Three async tasks of one second. With asyncio.sleep all end after 1 second. With time.sleep they run one after the other and end after 1, 2 and 3 seconds.',
  },
  'py-run-again': {
    title: 'The same job, again',
    description:
      'A day with 100 orders. A job that appends has 100, 200 and 300 rows after one, two and three starts. A job that replaces the day always has 100.',
  },
  'py-join-lookup': {
    title: 'Find the customer of each order',
    description:
      'Three orders look for their customer among four. In a list every search starts at the top: 10 looks. A dict needs 4 looks to be built and then 1 per order: 7. For 1 million orders and 100,000 customers it is about 50 billion against 1.1 million.',
  },
  'py-default-argument': {
    title: 'Who remembers what?',
    description:
      'A function that adds a row to a list. With batch=[] the default list is made once and keeps the rows of earlier calls. With batch=None each call without a list starts empty. With batch=() the function returns a new list and never changes yours.',
  },
  'py-batch-objects': {
    title: 'Two objects of one class',
    description:
      'Two batches with their own rows. A row added to orders does not appear in clicks. After close, orders refuses more rows. Setting count and creating a batch of size 0 give errors.',
  },
  'py-pipeline-parts': {
    title: 'How many classes?',
    description:
      'Two sources and two targets. With inheritance each pair is a class, so a third source adds two classes and a third target three more, nine in all. With composition each part is one class: seven in all, with the pipeline.',
  },
  'py-format-roundtrip': {
    title: 'What comes back?',
    description:
      'A row with a text, a missing amount, a date and a flag is written and read. CSV returns only texts, so one of four values is unchanged. JSON loses the date type, three are unchanged. Parquet keeps all four.',
  },
  'py-generator-pipe': {
    title: 'Pull a row through the pipe',
    description:
      'Four amounts, and the sum of those of 10 or more. With lists all rows are read first and up to six values are in memory. With generators each row runs through all steps before the next is read, so one is in memory. The total is 50 both times.',
  },
  'py-retry-waits': {
    title: 'Try again, or give up?',
    description:
      'Attempts start after 0, 1, 3 and 7 seconds. A short network fault is over at the third attempt, so four attempts succeed and two do not. If the server stays down, the job fails after the last attempt. A wrong password fails at once.',
  },
  'py-page-drift': {
    title: 'Pages that move',
    description:
      'Seven orders are read in pages of three, newest first. With an offset, a new order in between makes one order appear twice, and a deleted order makes one go missing. With a cursor neither happens.',
  },
  'py-load-crash': {
    title: 'Crash in the middle',
    description:
      'Three orders are loaded, and the job crashes after two and starts again. Plain inserts with a commit each leave five orders. One transaction shows nothing after the crash and three after the second run. An upsert shows two and then three.',
  },
  'py-lazy-reading': {
    title: 'Read less',
    description:
      'A Parquet file with 4 groups of rows and 6 columns, 24 blocks. Loading first reads all 24, whatever you filter later. Planning first reads 6 with the filter, 8 with two columns, and 2 with both.',
  },
  'py-parallel-lanes': {
    title: 'Four jobs, four lanes',
    description:
      'Four jobs of one second. If they wait, one by one takes 4 seconds, and threads, processes and async take 1. If they compute in Python, only processes take 1 second, and all others take 4.',
  },
  'py-safe-rerun': {
    title: 'Run it again',
    description:
      'Three orders are written to a file, and the job crashes after two and starts again. Append leaves five orders. Overwrite shows two after the crash and three later. A new file with a rename never shows a half day.',
  },
  'dbt-model-compile': {
    title: 'From your SELECT to the database',
    description:
      'You write a SELECT. For a view, dbt sends create view, and the database stores the query. For a table, dbt fills a new table and then swaps the names.',
  },
  'dbt-custom-schema': {
    title: 'In which schema is it built?',
    description:
      'Without a schema of its own the model is built in dev. With +schema: marts it is built in dev_marts, and with the target prod in prod_marts.',
  },
  'dbt-select-nodes': {
    title: 'What does a selection build?',
    description:
      'Five models. stg_orders selects one. stg_orders+ adds fct_orders and customer_revenue. +customer_revenue selects it and the three that it reads. path:models/marts selects the two marts.',
  },
  'dbt-materializations': {
    title: 'What does each kind cost?',
    description:
      'A view stores the query, and each reader runs it. A table stores all rows and is built again each time. An incremental model adds only new rows. An ephemeral model stores nothing.',
  },
  'dbt-test-query': {
    title: 'A test looks for bad rows',
    description:
      'Five orders. The unique test finds order 2 twice, the not_null test finds a row without a key, and accepted_values finds the status refunded.',
  },
  'dbt-snapshot-delete': {
    title: 'A customer is deleted',
    description:
      'With ignore the last version stays open, and the customer looks active. With invalidate it gets an end date. With new_record a further version says that the row was deleted.',
  },
  'dbt-jinja-loop': {
    title: 'One loop, many lines',
    description:
      'The loop in the file has three lines. With one, two or three statuses in the list it writes two, four or six lines of SQL.',
  },
  'dbt-layer-rules': {
    title: 'Who may read what?',
    description:
      'A staging model reads the raw table, and a mart reads a staging model: both are fine. A mart that reads the raw table, or a staging model that reads a mart, should be changed.',
  },
  'dbt-cosmos-tasks': {
    title: 'Which tasks does Cosmos make?',
    description:
      'AFTER_EACH makes a run and a test task for a model with data tests, and no task for a unit test. BUILD makes one task per model with all its tests. AFTER_ALL adds one test task at the end. NONE makes no test tasks.',
  },
  'dbt-run-steps': {
    title: 'From a file to a table',
    description:
      'dbt reads the files, sends create view, sends create table and ends. The database computes. When a new order is loaded later, the view shows 4 orders and the table still 3, until dbt runs again.',
  },
  'dbt-schema-per-target': {
    title: 'Who builds where?',
    description:
      'Ana changes a model. Her build goes to dev_ana, the pull request to ci_pr_482. After the merge, prod still has version 1 until the nightly job has run.',
  },
  'dbt-failed-node': {
    title: 'One model fails',
    description:
      'Five models. If stg_orders fails, two models are skipped, if stg_customers fails, one, and if customer_revenue fails, none. After the repair, dbt retry builds only the failed and the skipped ones.',
  },
  'dbt-incremental-run': {
    title: 'New, changed and late rows',
    description:
      'An incremental model loads new orders and updates changed ones. An order with an old load time is never loaded with a filter of one hour, and dbt reports success. A filter of three days finds it, and so does a full refresh.',
  },
  'dbt-build-or-run': {
    title: 'A bad row at 5 a.m.',
    description:
      'An order was loaded twice. With run and then test, the report shows the wrong 110 before the test fails. With build, the test fails first, the mart is skipped, and the report keeps the 50 of yesterday. After the repair both show 80.',
  },
  'dbt-snapshot-history': {
    title: 'A customer moves twice',
    description:
      'Each snapshot ends the last version and adds the state of that day. If a customer moves twice between two snapshots, the first move is never seen. A deleted customer gets a version marked as deleted.',
  },
  'dbt-jinja-render': {
    title: 'Watch the template unfold',
    description:
      'A template of 7 lines. With two statuses it writes 6 lines of SQL, with three statuses 8. Statements write nothing, and each turn of the loop writes two lines.',
  },
  'dbt-rename-column': {
    title: 'The source renames a column',
    description:
      'Four marts that read the raw table all fail, and four files must be changed. If they read a staging model, one line in one file repairs all of them.',
  },
  'dbt-cosmos-retry': {
    title: 'One box or many tasks?',
    description:
      'fct_orders fails once. As one task, dbt works on all five models twice, 10 in all with 2 starts. With Cosmos, only the failed model is repeated: 6 in all, but with 6 starts of dbt.',
  },
  'ds-request-path': {
    title: 'One request, many services',
    description:
      'A request moves through the layers of the platform: entry, apps, query engine, catalog, storage. Each service calls the next one and waits, so loading a dashboard holds up to five services at once. Stop a service and the requests that call it fail, while others still work. With Silo stopped, dashboards and dbt fail, but the Airflow UI loads, because it only needs Traefik, the API server and Postgres. With Postgres stopped, all three fail. dbt runs even without Traefik. A service that stops while it holds a request breaks it at once.',
  },
  'ds-where-it-lives': {
    title: 'Which service knows the answer',
    description:
      'Four questions and the service to ask. DAG runs are in the Airflow database in Postgres. The current metadata file of a table is known by Polaris. The list of dashboards is in the Metabase database in Postgres. The compute nodes are known by the StarRocks FE.',
  },
  'ds-partial-failure': {
    title: 'One process stops, nobody is told',
    description:
      'Polaris, Postgres and StarRocks run as separate processes. When Polaris stops, the other two keep running and do not know it. StarRocks finds out only when it calls Polaris and cannot connect. After Polaris starts again, StarRocks learns that only from its next call.',
  },
  'ds-shared-or-own': {
    title: 'One object store or three',
    description:
      'Three buckets: warehouse, starrocks-data and backups. On one shared Silo there is one server to look after, but when it stops all three buckets are lost at once. With a server for each bucket, one failure takes one bucket, and there are three servers to look after.',
  },
  'ds-entry-routes': {
    title: 'Who needs the entry point',
    description:
      'Traefik sends /metabase to metabase:3000 and /airflow to airflow-api-server:8080. When Traefik stops, no browser reaches either app, although both still run. dbt calls starrocks-fe directly, so its queries still work.',
  },
  'ds-no-timeout': {
    title: 'A call that never comes back',
    description:
      'A dbt task waits for an answer that the network has lost. Without a read timeout the task still shows as running after 60 minutes. With a read timeout of 10 minutes it fails after 10 minutes, so somebody sees it and a retry can start.',
  },
  'ds-name-resolution': {
    title: 'One name, three callers',
    description:
      'A laptop, a pod in namespace airflow on the Kubernetes platform and a container of the Compose edition each look up three names: silo, silo.storage and the public host. Each lookup is shown step by step with the resolver setting it comes from. From the pod, silo fails because Silo lives in namespace storage, silo.storage finds the Service, and the public host is rewritten by CoreDNS to Traefik inside the cluster. In Compose, silo works, silo.storage does not exist, and for curl data.localhost points back at the calling container. From the laptop only the public host resolves.',
  },
  'ds-service-endpoints': {
    title: 'The Service stays, the pod does not',
    description:
      'The Service silo has a fixed name and the virtual IP 10.43.18.7. When its pod is replaced, the new pod has another IP and the Service points at it. A call by name still arrives. A call to the old pod address fails.',
  },
  'ds-search-list': {
    title: 'How many lookups one name costs',
    description:
      'A pod in namespace airflow looks up a name. silo.storage is found at the second lookup. The full name without a dot at the end takes four lookups, because the search list is tried first. With a dot at the end it takes one. An outside name such as api.example.com takes four.',
  },
  'ds-compose-names': {
    title: 'Who knows a Compose name',
    description:
      'The command getent hosts silo in three places. In a container of the same Compose project it returns an address. In a container started outside the project, and on the host itself, it finds nothing.',
  },
  'ds-strip-prefix': {
    title: 'What the app receives',
    description:
      'For Metabase the route removes /metabase, so the app receives /api/health and answers. For Airflow the route keeps /airflow, because the app expects it. If the strip is forgotten for Metabase, the app receives /metabase/api/health, a path it does not know.',
  },
  'ds-hairpin': {
    title: 'One name, two answers',
    description:
      'A laptop and a pod call data.example.org. The laptop gets the public address and reaches Traefik. The pod gets the public address too, and its request times out at the router. With a DNS rewrite the pod gets the address of Traefik inside the cluster, and the same URL works.',
  },
  'ds-cache-warmup': {
    title: 'Four files, a small cache and more nodes',
    description:
      'A StarRocks query reads four files of 3 GB from object storage, again and again. Compute nodes keep the files they read in a local cache and evict the one used longest ago. With one node and a 6 GB cache, two files fit: the scan evicts each file just before it is needed again, so every run is cold. With 24 GB the second run is warm. Adding a compute node copies no data: the node only takes over some of the files, each share fits a cache, and later runs are warm. A restart keeps the cache, because it is on a volume. Replaced nodes start with an empty cache, but no data is lost.',
  },
  'ds-shared-nothing': {
    title: 'A third node joins',
    description:
      'Twelve tablets of 50 GB. In a shared-nothing engine a new node needs its share on its own disk: 200 GB are copied to the third node before it helps much. In a shared-data engine the tablets stay in object storage, and the new node reads its share at once.',
  },
  'ds-object-requests': {
    title: 'The same bytes in more requests',
    description:
      'A 4 GB table in files of 128 KB, 1 MB, 16 MB or 128 MB. The transfer always takes 4 seconds. The waiting depends on the number of requests: 32,768 small files wait 41 seconds in total, 32 large ones almost nothing.',
  },
  'ds-catalog-pointer': {
    title: 'The pointer in the catalog',
    description:
      'Spark writes new data files to Silo. Polaris still points to the old metadata file, which does not list them, so StarRocks keeps reading the old version. When Spark commits, Polaris writes a new metadata file and moves the pointer in one step and the next query reads the new version.',
  },
  'ds-hit-rate': {
    title: 'What a few cold files cost',
    description:
      'A 20 GB scan with a share of it in the local cache. All warm, it takes 10 seconds. With 90% warm it takes 13 seconds, and the missing tenth is 31% of the time. All cold, it takes 40 seconds.',
  },
  'ds-scale-compute': {
    title: 'More nodes, about the same bill',
    description:
      'A report reads 12 files of 30 seconds each. With more compute nodes it is ready sooner, while the node time you pay for grows only a little when the files divide evenly. With more than 12 nodes some have nothing to read.',
  },
  'ds-replication-lag': {
    title: 'WAL on its way to a replica',
    description:
      "An app updates order 1042 on a Postgres primary, and one replica follows by streaming WAL. Both servers show the status their queries see, and both logs show how far each record has come: received, on disk, replayed. Choose the commit mode. An asynchronous COMMIT returns at once, so a read from the replica gives the old status, and an update whose WAL never left is lost when the primary dies. A synchronous COMMIT with on returns when the WAL is on the replica's disk: nothing is lost, but the replica can still answer with the old status. With remote_apply it returns after the replay, so the replica shows the write. You can stop the replica: then a synchronous COMMIT waits, and a read from the replica returns an error, not an old value. The positions sent, flushed and replayed are shown as in pg_stat_replication.",
  },
  'ds-one-or-three': {
    title: 'Losing the node of the primary',
    description:
      'A Postgres cluster with one instance or with three. With one instance, losing its node stops Airflow, Polaris, Keycloak and Metabase until the node returns. With three, the operator promotes a replica, the services reconnect through platform-pg-rw, and the old node later joins as a replica.',
  },
  'ds-wal-order': {
    title: 'Replay, one WAL record at a time',
    description:
      'Two sales each insert an order and take one item from stock. A replica replays their WAL records in order. Its queries change only when a commit record is replayed, so orders and stock always fit together: the report can be old, but never half a sale.',
  },
  'ds-commit-levels': {
    title: 'How far a COMMIT waits',
    description:
      "The way of one commit in four stages: WAL on the primary's disk, received by the replica, on the replica's disk, and applied there. The synchronous_commit level sets which stages COMMIT waits for: local one, remote_write two, on three, and remote_apply all four.",
  },
  'ds-monotonic-reads': {
    title: 'Two replicas, one user',
    description:
      'A page shows the number of open incidents, which falls from 12 to 8 to 5. One replica is up to date and one is behind. When reloads alternate between them, the user sees 5 and then 12 again: time goes backwards. Staying on one replica prevents it.',
  },
  'ds-git-sync-lag': {
    title: 'A copy that is at most 30 seconds old',
    description:
      'git-sync copies a branch every 30 seconds and Airflow reads the copy. After a merge the copy is behind until the next pull. When the Git server is down the pull fails, and Airflow goes on with the last copy.',
  },
  'ds-startup-order': {
    title: 'make up, one container at a time',
    description:
      'The Compose edition starts Postgres, Polaris, polaris-init, starrocks-init and the Airflow scheduler. Each container waits for the condition in its depends_on, and each event is one step: started, healthy, running, exited. Polaris needs 30 seconds before it answers. If polaris-init waits only for service_started, it runs too early, gets connection refused and exits 1, so nothing after it starts. With service_healthy it waits for the health check and creates the catalog. A second make up runs the init jobs again: a job that does not check first fails because the catalog already exists. Polaris can crash at any moment; after make up, depends_on does nothing, and clients have to retry.',
  },
  'ds-ready-probe': {
    title: 'Running, but not ready',
    description:
      'The starrocks-fe process runs from second 0, and Docker probes it every 10 seconds. With a normal start the third probe succeeds and the container is healthy. With a slow start six probes fail in a row, the container is unhealthy and Compose gives up on the services that wait for it, although the process would be ready a little later.',
  },
  'ds-wave-backoff': {
    title: 'Ten retries with growing waits',
    description:
      'Argo CD tries to sync a wave and waits 30 seconds, 1, 2, 4 and then 5 minutes between tries, up to ten retries. Choose when Vault can be used. The first try after that moment works. If Vault needs more than 37 and a half minutes, the sync gives up.',
  },
  'ds-idempotent-job': {
    title: 'The second run of a set-up job',
    description:
      'starrocks-init adds a compute node and then sets the password from .env. If it adds the node without checking, the second run fails at that step and a changed password never reaches StarRocks. If it checks first, every run ends with the node present and the current password set.',
  },
  'ds-retry-herd': {
    title: 'Forty clients try again',
    description:
      'Forty notebooks lost Polaris at the same moment. Retrying every 4 seconds brings all of them back in the same second each time. Exponential backoff makes fewer calls, but they still arrive together. With jitter each client waits a random part of the delay, so the calls spread out and Polaris can serve them.',
  },
  'ds-leader-lease': {
    title: 'Leadership that runs out',
    description:
      'Two copies of a controller share a lease of 15 seconds. The leader A renews it. When A freezes, nobody works until the lease runs out, and then B takes over with a higher term. When A wakes up it still thinks it is the leader until it reads the lease, so stores should refuse writes with the old term.',
  },
  'ds-rpo-timeline': {
    title: 'Two days of backups, one failure, one restore',
    description:
      "The platform's Postgres on a timeline from Monday to Tuesday, with its nightly backups, its archive of WAL files and, if you choose it, a synchronous replica. Time passes in steps, and you let the disk die, a migration drop a table or the whole VM get lost at any moment. The restore then shows how far back the data goes, which is the loss (RPO), and which steps fill the downtime (RTO). A nightly dump brings back 02:00 and nothing later. A base backup plus archived WAL brings back almost everything, or stops just before a dropped table. If the archive refuses WAL, the possible loss grows by the hour, and nobody sees it without an alert. If the newest backup is cut short, an older one has to do: with WAL that costs time, with dumps a whole day. A synchronous replica loses nothing when a disk dies, but it repeats a dropped table. Backups on the lost VM are lost with it.",
  },
  'ds-timeout-unknown': {
    title: 'Four causes, one timeout',
    description:
      'A client asks Polaris to create a namespace and gets no answer in 10 seconds. The request was lost, the server crashed halfway, the reply was lost, or the server was too slow. In the first two cases nothing was created, in the last two the namespace exists or will soon. The client sees the same timeout every time.',
  },
  'ds-retry-by-key': {
    title: 'Delete by key, then insert, again and again',
    description:
      'Three orders are already in marts.fct_orders and the same batch runs again. The delete by key removes them and commits, so readers miss three orders until the insert commits. After each complete run there is one copy of each order. A crash between the two statements leaves the orders missing until the retry finishes.',
  },
  'ds-rpo-rto': {
    title: 'RPO looks back, RTO looks forward',
    description:
      'A database is dumped every 6 hours. Move the moment the disk dies and the size of the database. The writes between the last dump and the failure are lost. The time to react and to load the dump is the downtime, and it grows with the size.',
  },
  'ds-dump-checks': {
    title: 'Three checks of one bad dump',
    description:
      'A dump was killed before every table was written. Listing the file shows a normal size, and gzip -t reports no error, because the compressed file is whole. Only a restore into a scratch database, compared table by table, shows that one table came back without its rows.',
  },
  'ds-copies-survive': {
    title: 'Which copy survives what',
    description:
      'A primary, a replica on a second disk, a backup in Silo on the same VM and a bucket on another machine. When the database disk dies, the other three can help. When the VM is lost, only the off-site bucket is left. After an UPDATE without WHERE, the replica has the same wrong prices, and only the backups still have the old ones.',
  },
  'ds-access-path': {
    title: 'Three checks for one statement',
    description:
      'A SQL statement passes a network policy, a login and the Ranger policies before it reaches a table. An analyst who reads marts passes the first two and is denied by Ranger, because no policy matches. A grant in the Ranger UI makes it work until the Git sync deletes it; a policy merged in Git stays. A person removed from LDAP is stopped at the login. A correct login from an unknown pod is stopped by the network. dbt may write to marts, data engineers may only read it.',
  },
  'ds-group-rights': {
    title: 'Change a team, not a policy',
    description:
      'Ana is in the group analysts and may read rpt and cube. After joining data-engineers, Ana has the rights of both groups. Only after leaving analysts are the old rights gone. With no group left, every query is denied.',
  },
  'ds-token-checks': {
    title: 'Four checks for a token',
    description:
      'Three tokens and the checks of Airflow. The token as issued passes signature, issuer, audience and expiry. A token from this morning fails the expiry check. A token with edited groups fails the signature check, because only Keycloak can sign the new text.',
  },
  'ds-policy-match': {
    title: 'Every part must match',
    description:
      'The policy allows select on marts.dim_customers for analysts. Another table, an insert or another group does not match, so this policy does not allow it, and the statement is denied unless another policy does.',
  },
  'ds-secret-roles': {
    title: 'One Vault, one role per namespace',
    description:
      'Vault holds metabase/database and starrocks/root. Asked from namespace metabase, only the first is copied into a Kubernetes Secret, and the other is refused with permission denied. Asked from namespace starrocks it is the other way round.',
  },
  'ds-pg-hba': {
    title: 'The first matching line decides',
    description:
      'Postgres reads pg_hba.conf from the top. The role polaris gets into the database polaris by rule 1, and raw_reader into sample_olist by rule 2. raw_reader into polaris reaches the last line and is rejected. Without TLS every login is rejected, because the first two lines match only TLS connections.',
  },
  'docker-layer-cache': {
    title: 'Which layers a rebuild reuses',
    description:
      'Pick a Dockerfile order and what changed since the last build. The build walks the instructions: unchanged steps are CACHED until the first one whose input changed, and every step after it runs again. The Dockerfile beside it marks the current instruction.',
  },
  'docker-shared-layers': {
    title: 'Two images, one base on disk',
    description:
      'learn-api and learn-worker are built on the same Python base. The first pull downloads the base and the packages. The second downloads only its own packages, because the base is already there. When one image is removed, the base stays for the other.',
  },
  'docker-tag-moves': {
    title: 'The same line, another image',
    description:
      'Two servers are configured with billing:1.4. Between the two deploys somebody pushes the tag again, so the servers run different images under one name. With a digest both run the same image, whatever happens to the tag.',
  },
  'docker-cache-key': {
    title: 'What the cache compares',
    description:
      'Three changes before a rebuild. Saving a file unchanged gives the same checksum, so COPY and RUN are cached. Changing a line gives another checksum, so COPY runs and RUN after it too. Changing the text of RUN keeps COPY cached and runs RUN.',
  },
  'docker-build-output': {
    title: 'Find the first line that is not CACHED',
    description:
      'The output of a Go build with modules copied and downloaded before the code. After a code change the download is cached and the build takes 9.5 seconds. After a new module everything runs and it takes 47.6 seconds.',
  },
  'docker-build-context': {
    title: 'What COPY . . takes along',
    description:
      'A project folder with .git, node_modules, test data, a PDF and 2 MB of source. Each pattern in .dockerignore keeps one of them out. Without any pattern 1537 MB are sent, with all four 2 MB.',
  },
  'docker-deleted-file': {
    title: 'Gone in the container, still in the image',
    description:
      'A key was copied in one step and deleted in the next. Listing the folder in a container shows no key. Unpacking the layers one by one shows it in the layer of the COPY.',
  },
  'docker-multistage': {
    title: 'Layer by layer, and what ships',
    description:
      'A simulation of a Docker build. You choose one stage or a build and a runtime stage, the full or slim base, and how the build gets a login for a private package index: copied in and removed later, or as a secret mount. Each instruction adds a layer to its stage. COPY --from takes only /app/.venv into the runtime stage. In the finished image, listing /root in a container shows no login. Opening every layer finds it when there is one stage and the file was copied, because the later rm only hides it. With two stages it stayed in the build stage, and with a secret mount it was never in a layer.',
  },
  'docker-stage-copy': {
    title: 'The path decides what ships',
    description:
      'A website is built with node and served by Caddy. When COPY --from takes /app/dist, the last stage has 53 MB. When it takes /app, the packages and the source code come along and it has 537 MB.',
  },
  'docker-base-contents': {
    title: 'What comes with the base image',
    description:
      'Four Python images. Full has glibc, a shell, apt and build tools in about 1 GB. Slim has no build tools. Alpine uses musl and apk. Distroless has no shell and no package manager, so docker exec with sh fails.',
  },
  'docker-uid-mount': {
    title: 'The host sees a number',
    description:
      'A folder of the host is mounted into a container, and its files belong to user 0. A process without a USER line is number 0 as well and can read and write both files. As user 10001 it can only read the file that everybody may read.',
  },
  'docker-cache-mount': {
    title: 'A cache that is not in the image',
    description:
      'Two builds of an app with 60 packages, where one package changes between them. With a cache mount the second build downloads one package and the layer holds only the installed packages. With a plain RUN it downloads all 60 again, and the downloads stay in the layer.',
  },
  'docker-stop-signals': {
    title: 'What docker stop does to PID 1',
    description:
      'Choose how CMD is written, whether the app handles SIGTERM and whether tini runs as init. Step through docker stop: which process is PID 1, whether SIGTERM reaches the app, and whether it exits cleanly or is killed after the 10 second grace period, with the matching line marked in the Dockerfile, compose file or app.',
  },
  'docker-two-views': {
    title: 'The same question on both sides',
    description:
      'The host and the container answer four questions. The host sees many processes and the api as number 48211; the container sees only its own process, as number 1. They also have different host names, different files and different ports in use.',
  },
  'docker-entrypoint-exec': {
    title: 'Who is PID 1 after a start script',
    description:
      'A start script ends by running the app. Without exec the shell stays PID 1 and the app is its child, so the shell gets SIGTERM. With exec the app replaces the shell and is PID 1 itself.',
  },
  'docker-grace-period': {
    title: 'Is there enough time to finish?',
    description:
      'An app handles SIGTERM and needs 20 seconds to finish its open requests. A slider sets the grace period. Below 20 seconds Docker sends SIGKILL and the exit code is 137. From 20 seconds on the app exits by itself with 0.',
  },
  'docker-exit-decode': {
    title: 'Read an exit code',
    description:
      'Four exit codes. 139 minus 128 is 11, SIGSEGV: the program touched memory that is not its own. 143 is SIGTERM. 127 and 1 are not above 128, so no signal was involved: the command was not found, or the app reported an error.',
  },
  'docker-restart-policy': {
    title: 'Does it come back?',
    description:
      'Four restart policies and three endings: exit with 1, exit with 0, and docker stop followed by a reboot. no never starts the container again, on-failure only after an error, always in all three cases, and unless-stopped in all but the last.',
  },
  'docker-network-reach': {
    title: 'The path of a packet to Postgres',
    description:
      "A simulation of five connections: the api container, a laptop, the VM itself and a container on another network connect to Postgres, and Postgres calls pypi.org. You choose the network, the published port and whether ufw is on, and predict what happens to the laptop. The scene shows where the packet is and which addresses it carries. By name, api needs Docker's DNS, which only networks you create have. For a port published on every address, a rule of Docker changes the target to the container before ufw is asked, so ufw never sees the packet. With 127.0.0.1 the rule does not match the laptop, and ufw drops the packet. An internal network publishes nothing and has no route out. On the way out, the source address is changed to that of the VM.",
  },
  'docker-dns-recreate': {
    title: 'The address moves, the name stays',
    description:
      "A worker connects to redis by name and by an address saved in its settings. After redis is recreated it has another address, because another container took the old one. Docker's DNS gives the new one, so the name still works, while the saved address leads to the wrong container.",
  },
  'docker-ports-line': {
    title: 'What each part of a ports line opens',
    description:
      'Four ways to write a port for Grafana. expose opens nothing on the VM. One number opens a random host port on every address. Two numbers open the first one on every address. With 127.0.0.1 in front the port is open only for programs on the VM itself.',
  },
  'docker-network-membership': {
    title: 'What a service sees from its networks',
    description:
      'postgres is on one internal network: it can connect to api, keycloak and caddy, and has no route to the internet. caddy is on two networks and reaches the services on both. cloudflared is on edge only and reaches just caddy and the internet.',
  },
  'docker-probe-order': {
    title: 'Name, port, answer',
    description:
      'Two reports that a worker cannot use redis. In one, the name resolves, the port is open, and redis itself answers that a password is missing. In the other the name does not resolve, so the containers do not share a network and testing the port makes no sense yet.',
  },
  'docker-storage-lifecycle': {
    title: 'Where the files are, and what takes them away',
    description:
      'A simulation of one app in a container. You choose what is at its upload folder: nothing, a named volume, a bind mount, a tmpfs, or only a VOLUME line in the image. Photos go into the writable layer, the volume, the host folder or memory. A change to app.conf first copies the file from the image into the writable layer. A restart keeps the container; a new image makes a new container with an empty writable layer, and the learner predicts what the app sees then. After down, a volume without a name is left behind and the next up gets a new, empty one. down -v deletes the named volume, but never the host folder.',
  },
  'docker-copy-up': {
    title: 'One changed row copies the whole file',
    description:
      'A database file of 800 MB came with the image. Reading it uses the layer of the image. The first change copies the whole file into the writable layer, later changes use the copy, and deleting it only adds a mark that hides it.',
  },
  'docker-mount-kinds': {
    title: 'What is before the colon',
    description:
      'Three forms of one volumes entry for Postgres. A plain name makes a named volume under /var/lib/docker/volumes. A path that starts with a dot makes a bind mount of a host folder, and nothing is copied from the image. With nothing before the colon Docker makes a volume with a random name.',
  },
  'docker-volume-pile': {
    title: 'Volumes nobody knows about',
    description:
      'A Redis container without a volume option gets a volume without a name. Each time the container is removed and started again it gets a new one, and the old ones stay on the disk until docker volume prune deletes them.',
  },
  'docker-tmpfs-memory': {
    title: 'A file in memory counts as memory',
    description:
      'An app uses 200 MB and has a limit of 512 MB. A slider sets the size of a file in its tmpfs at /tmp. Above 312 MB the total is over the limit and the kernel kills the app.',
  },
  'docker-volume-owner': {
    title: 'The owner is copied only once',
    description:
      'Version 1 of an app runs as root, version 2 as user 10001. On a new volume version 2 can write, because Docker copies the owner from the image into an empty volume. On the volume that version 1 has filled, the owner stays 0 and version 2 is denied until somebody changes the owner.',
  },
  'docker-hardening': {
    title: 'An attacker inside the container',
    description:
      'An attacker has code execution in the API container. Turn on a non-root user, a read-only root file system, dropped capabilities and no-new-privileges, and choose whether the Docker socket is mounted. Step through five moves, from becoming root to taking over the host, and see which work and which setting blocks each, with that line of the compose file marked.',
  },
  'docker-start-order': {
    title: 'Who waits for what',
    description:
      'postgres must be healthy before api-migrate runs, and api-migrate must exit with 0 before api starts. If the migration exits with 1, api is not started until the migration is fixed and up runs again.',
  },
  'docker-setuid': {
    title: 'A program that runs as its owner',
    description:
      'An app with user 10001 starts su, a file with the setuid mark that belongs to root. Without no-new-privileges the program runs as user 0. With it the kernel ignores the mark, and the program stays user 10001.',
  },
  'docker-socket-proxy': {
    title: 'What a filter lets through',
    description:
      'Traefik, a web router, asks Docker for the containers and for the settings of one. An intruder in it asks for a new container with the disk of the host. With the socket all three requests work, and the last one gives away the host. A filtered proxy answers the two that read and refuses the last with 403.',
  },
  'docker-secret-file': {
    title: 'Where the environment travels',
    description:
      'An app gets its password as an environment value or as a secret file. As a value it is in a crash report that prints the environment and in every program the app starts. As a file both have only the path of the file.',
  },
  'docker-scan-gate': {
    title: 'An exception with an end',
    description:
      'A scan finds a critical CVE. With an exception that expires on 1 March 2026 the build goes on until the last day of February. From 1 March the same image fails the scan. Without an exception it always fails.',
  },
  'dbx-platform-planes': {
    title: 'One query through the planes',
    description:
      'A query that counts December orders goes from the browser to the control plane and on to the compute, which is in your cloud account when it is classic and in the Databricks account when it is serverless. The compute asks Unity Catalog for the grant, reads 60 GB of a 2 TB table from cloud storage and counts; only 40 rows come back. The learner predicts what the compute does first. A lost worker loses its memory, so its files are read again. Without the control plane no new query starts, and the files are not touched. Without SELECT the query is refused on any compute before a file is read.',
  },
  'planes-who-works': {
    title: 'Which plane has work',
    description:
      'Three actions. Editing a cell and scheduling a job are work for the control plane only. Writing the table daily_sales gives the compute plane work: it reads, adds up and writes files.',
  },
  'planes-whose-machines': {
    title: 'Whose account runs the machines',
    description:
      'The machines of an all-purpose cluster and of a pro SQL warehouse are in your cloud account and in its list of machines. Those of a serverless SQL warehouse are in the Databricks account, next to the control plane.',
  },
  'planes-stop-compute': {
    title: 'Stop the compute, keep the files',
    description:
      'Counts per country are in the memory of a cluster and can be written as a table. When the cluster stops, everything in memory is gone and the tables in cloud storage are still there.',
  },
  'planes-three-grants': {
    title: 'One grant for each level',
    description:
      'Reading main.sales.orders needs USE CATALOG on main, USE SCHEMA on main.sales and SELECT on the table. The learner gives and takes each grant, and the view names the ones that are missing.',
  },
  'delta-log-versions': {
    title: 'A Delta table, version by version',
    description:
      'The _delta_log folder and the data files of an orders table without deletion vectors. Four commits follow: a create with three files, an insert, an update that writes one file again, and a mistaken DELETE that takes half the orders out. The live files of a version are every add minus every remove up to it, listed for each version. A checkpoint sums up the log so far; a reader starts there and replays only later commits, but it cannot use a checkpoint newer than the version it wants. The learner predicts what VERSION AS OF 1 returns. RESTORE to version 1 adds version 4 with the old files. VACUUM 8 days later deletes the files that are not in the latest version, and then version 1 cannot be read or restored. A writer that dies before its commit leaves a file on storage that no version lists.',
  },
  'delta-commit-files': {
    title: 'Open a commit',
    description:
      'Choose one of three commits of orders and read its JSON: add and remove lines with file names. Version 1 has three live files. Version 2 joins two small files into one, so two files are removed and two are live.',
  },
  'delta-update-files': {
    title: 'One changed row, two ways to write it',
    description:
      'An UPDATE of one order in a file of 1,000 rows. Without deletion vectors the whole file is written again. With deletion vectors the old row is marked as deleted in a small side file and only the changed row is written.',
  },
  'delta-timestamp-version': {
    title: 'A timestamp picks a version',
    description:
      'Four commits between 08:10 and 12:05. A slider sets the timestamp of a TIMESTAMP AS OF query, and the newest version committed at or before that time is read.',
  },
  'delta-vacuum-window': {
    title: 'What VACUUM may delete',
    description:
      'Three files left the table 3, 12 and 25 days ago. A slider sets the retention from 7 to 30 days: VACUUM deletes the files that left longer ago than that and keeps the others.',
  },
  'uc-three-levels': {
    title: 'From catalog to files',
    description:
      'Choose a managed table, an external table or a managed volume and follow its name from catalog to schema to object. A table shows where its files are and what happens to them after a drop: managed files are deleted after the recovery period, external files stay.',
  },
  'dbx-compute-chooser': {
    title: 'Which compute for which workload',
    description:
      'Choose a workload (a nightly PySpark job, 30 analysts running ad hoc SQL, or a nightly job that uses the RDD API) and a compute type (serverless SQL warehouse, serverless notebooks and jobs, classic all-purpose or classic jobs compute). Step through four checks: does it run the code, does it start fast enough, does it serve the users, does it stop when not needed. A SQL warehouse runs SQL only, serverless fails on the RDD API, jobs compute ends with its run, and all-purpose compute waits for its idle timeout. The verdict is good fit, works but not ideal, or does not fit.',
  },
  'serverless-what-runs': {
    title: 'The same line on classic and serverless',
    description:
      'Four pieces of code. A group and count works on a classic cluster and on serverless. CACHE TABLE, a stream that triggers every minute and a Scala cell work on classic and give an error in a serverless notebook, with what to do instead.',
  },
  'compute-idle-timeout': {
    title: 'Idle minutes against starts',
    description:
      'A cluster gets four commands in a day. A slider sets its idle timeout from 10 to 120 minutes. A short timeout leaves few idle minutes and needs four starts; a long one needs two starts and leaves the cluster on for hours.',
  },
  'job-cluster-shared': {
    title: 'A cluster each, or one shared',
    description:
      'A job loads, refreshes a dashboard on a SQL warehouse and exports. With a cluster for each Spark task there are two starts and the run takes 36 minutes. With a shared job cluster there is one start and it takes 31 minutes, but the cluster is idle during the refresh.',
  },
  'warehouse-clusters': {
    title: 'Queries, clusters and the queue',
    description:
      'A slider sets how many queries arrive at the same moment and a choice sets the most clusters. A pro warehouse uses one cluster for every 10 queries, and the queries that do not fit wait in a queue.',
  },
  'compute-two-bills': {
    title: 'One job, one or two bills',
    description:
      'A job on classic jobs compute is on the bill of Databricks, as DBUs, and on the bill of the cloud provider, as machine hours. The same job on serverless has DBUs only.',
  },
  'compute-narrow-down': {
    title: 'Let the needs decide',
    description:
      'The learner ticks what the work needs: PySpark code, the RDD API, machines in your network, ready in seconds, ends with the run. Each need rules out some of five compute types, with the reason, until one is left or none fits.',
  },
  'job-billed-time': {
    title: 'Minutes on for a 15-minute job',
    description:
      'Bars show how long machines are on for one run: 15 minutes on serverless, 20 on jobs compute with its start, and 20 plus the idle timeout on an all-purpose cluster. A slider changes the timeout.',
  },
  'warehouse-auto-stop': {
    title: 'Auto stop on one morning',
    description:
      'Five dashboard queries arrive between 08:00 and 11:00. A slider sets the auto stop. A short one keeps the warehouse on for less time, but more queries wait for a start: about 4 minutes on pro, a few seconds on serverless.',
  },
  'access-mode-who': {
    title: 'Who can use the cluster',
    description:
      'Three people and one cluster. In Standard mode all three can use it, isolated from each other. Dedicated to Lan lets in only Lan, and dedicated to the group etl lets in its two members.',
  },
  'dbx-ingestion-patterns': {
    title: 'What each load remembers between runs',
    description:
      'A folder gets 3 files on day 1, 2 on day 2 and 1 on day 3. The learner chooses a full batch reload, an incremental batch or a stream, and sees the folder, what is kept between runs, and the bronze orders table. The full reload keeps nothing, so each run reads every file again and overwrites the table: 14 reads in three days. The incremental batch and the stream keep a checkpoint that lists the files they loaded, so each file is read once: 6 reads. The learner predicts how many files the third day reads. When the checkpoint is deleted, all files look new and are added to the table a second time.',
  },
  'ingest-work-growth': {
    title: 'The work of one night',
    description:
      '40 files land each day. A slider sets the day. The full reload reads every file since day 1, so its work grows each night; the incremental load always reads the 40 new files.',
  },
  'ingest-two-memories': {
    title: 'Where the record of files lives',
    description:
      'COPY INTO keeps its record of loaded files with the table; Auto Loader keeps a checkpoint in another folder. Both have loaded 5 files. When the tables are dropped and created again, COPY INTO loads all 5 files, but Auto Loader loads none, because its checkpoint still lists them.',
  },
  'ingest-trigger-cost': {
    title: 'What a trigger costs a day',
    description:
      'Choose the trigger of a load whose run takes 5 minutes. Once a day uses 5 minutes of compute and a file waits up to a day; every hour uses 2 hours; a stream with a one-minute trigger runs 24 hours and a file waits about a minute.',
  },
  'volume-path': {
    title: 'Read a volume path',
    description:
      'The path of a file in a volume, part by part: catalog, schema, volume, then folder and file. An upload needs USE CATALOG, USE SCHEMA and WRITE VOLUME, each on its own level; if one is missing, the upload is refused.',
  },
  'copy-into-ledger': {
    title: 'COPY INTO and its record of loaded files',
    description:
      'A folder with a.csv and b.csv, the record of loaded file names that belongs to the table, and the payments table. A first run loads both files and records their names; a second run finds both names and loads nothing. c.csv is new and loads. When the partner uploads a corrected a.csv under the same name, the learner predicts what a normal run does: it skips the file, because only the name counts. Uploaded as a-fixed.csv it loads, but the wrong rows stay. force loads every file again and doubles the rows. The repair is to delete the rows of a.csv and load only that file with force. A run that dies before its commit loads and records nothing.',
  },
  'copy-into-run-twice': {
    title: 'The same load, night after night',
    description:
      'Two jobs have loaded the same 3 files, 300 rows. Each night one more file lands and both run again. COPY INTO has a record of the files and loads only the new one: 400 rows after the second night. INSERT INTO has no record and reads every file again: 700 rows.',
  },
  'copy-into-format-options': {
    title: 'What the reader makes of a file',
    description:
      'A small CSV file with a header line and semicolons. Switch the format options header and delimiter on or off and see the columns and rows the reader finds. Only with both on are there two named columns and two rows.',
  },
  'copy-into-empty-table': {
    title: 'An empty table gets its columns',
    description:
      'Create a payments table without columns, then run COPY INTO with mergeSchema: the columns come from the header of the file. When a file with a currency column lands, the next run adds that column, and older rows get NULL.',
  },
  'copy-into-repair': {
    title: 'Repair one file, in the right order',
    description:
      'The table holds 100 wrong rows from a.csv. DELETE them and load the file with FILES and force, and the fixed rows are there once. With force first, old and fixed rows stand side by side, and the DELETE removes both.',
  },
  'auto-loader-schema': {
    title: 'Auto Loader meets a new column',
    description:
      'A source folder, the stream, its checkpoint with the loaded files, the saved schema versions and the bronze orders table. File 1 has order_id and amount; file 2 brings a new column, coupon. The learner chooses the schema evolution mode and predicts what the stream does. addNewColumns saves a new schema version, stops with UnknownFieldException, and loads the file after a restart; older rows show NULL. rescue keeps the schema and puts coupon with the file path in _rescued_data. failOnNewColumns stops and fails again on each restart until a person adds the column or removes the file. none, with a schema in the code, drops coupon without a trace. Without mergeSchema on the write, the Delta table refuses the new column even after the restart.',
  },
  'auto-loader-once': {
    title: 'Each file counts once',
    description:
      'Three new files wait in a folder. A run loads them and marks them in the checkpoint; the next run loads nothing. A run that dies halfway marks nothing and leaves no rows, so the next run loads the same files, once.',
  },
  'auto-loader-detection': {
    title: 'Finding 20 new files',
    description:
      'A slider sets how many old files are in the folder. Directory listing looks at every name, old and new. File events hold only the 20 new files, however many old files there are.',
  },
  'auto-loader-types': {
    title: 'Which type does a column get?',
    description:
      'One JSON record with order_id, qty and a time. Without options every column is a string. With inferColumnTypes numbers become BIGINT; with a schema hint only qty becomes INT. When qty arrives as a word, a string column takes it, and a number column shows NULL while _rescued_data keeps the value.',
  },
  'auto-loader-retries': {
    title: 'The stop is part of the plan',
    description:
      'A nightly stream stops at 02:00 because a file brings the new column gift_note. Without retries the data is ready at 09:10, because nobody looks at the job before 09:00. With 2 retries the job restarts it by itself and the data is ready at 02:05.',
  },
  'dbx-connector-chooser': {
    title: 'Which ingestion method for which source',
    description:
      'Choose a source (Salesforce, a SQL Server database, or millions of JSON files in cloud storage) and a method (a Lakeflow Connect managed connector, Auto Loader, COPY INTO or a Spark JDBC read). Step through three checks: does it read this source, does it pick up only changes, does it fit the volume and upkeep. Managed connectors fit Salesforce and SQL Server, Auto Loader fits millions of files, COPY INTO works but suits thousands of files, and a JDBC read works on the database but rereads the table and leaves the upkeep to you. The verdict is good fit, works but not ideal, or does not fit.',
  },
  'connector-who-does': {
    title: 'Which chores stay with you',
    description:
      'Five chores of loading data. With a managed connector you only choose the source and the target. With Auto Loader, access to the files and retries are yours too. With Python that calls an API, all five are yours.',
  },
  'connector-cdc-path': {
    title: 'A change on its way to the table',
    description:
      'Order 7 changes in SQL Server. The gateway, which is always on, reads the change log and puts the change in a staging volume. The streaming table is behind until the pipeline runs. When the gateway is stopped, changes stay in the log of the database and the pipeline finds nothing.',
  },
  'connector-scd-history': {
    title: 'One row, or every version',
    description:
      'Customer 42 moves from Hanoi to Hue and Da Nang. Without history tracking the row is overwritten, and a delete removes it. With it, each move closes the old version and adds a new one with no end date, and a delete closes the last version.',
  },
  'federation-pushdown': {
    title: 'What the source database does',
    description:
      'Three queries on a foreign catalog over a PostgreSQL table of 2,000,000 rows. A filter is pushed down and 4,000 rows travel. A count per country is pushed down and 40 rows travel. A rank with a window function is not, so every row travels.',
  },
  'jdbc-parallel-read': {
    title: 'A JDBC read, its connections and the source',
    description:
      'sales.orders has order_id 1 to 1,000,000, and the cluster has 16 free cores. The learner chooses numPartitions and upperBound, sees the WHERE clauses Spark writes, and follows the tasks until the last one is done. In the example, one query needs 100 seconds and 4 need 25. With 8 or 16 connections the database is overloaded: the read takes 16 and 14 seconds, but the app on the same database slows down to 80 and 44 percent. With upperBound 100,000 the last query takes 93 percent of the rows and runs alone for most of the time; no row is left out. The learner predicts which queries finish first. When the database closes a connection, Spark starts that task again from the beginning of its range.',
  },
  'jdbc-one-connection': {
    title: 'One query, one busy core',
    description:
      'A cluster of 4, 8 or 16 cores reads sales.orders over JDBC without a partition column. One core reads the whole table over one connection and the others are idle, so the time stays the same.',
  },
  'jdbc-stride': {
    title: 'The WHERE clauses Spark writes',
    description:
      'A slider sets numPartitions from 2 to 8 for the bounds 0 and 1000. Spark writes one WHERE clause for each task, with equal steps. The first has no lower end and takes NULLs, the last has no upper end.',
  },
  'rest-page-loop': {
    title: 'Follow the next link',
    description:
      'A loop asks a ticket API for one page after another. Each raw answer lands as a file in a volume, and its next link gives the following URL; the third answer has none, so the loop ends. When the API answers too many requests, the task stops and the landed pages stay.',
  },
  'jdbc-driver-direction': {
    title: 'Who connects to whom',
    description:
      'Three tasks. When a notebook reads Oracle, Databricks is the client and needs a driver for Oracle. When a Java service or a script connects to a SQL warehouse, it needs the Databricks driver.',
  },
  'dbx-nested-json': {
    title: 'One JSON order, opened three ways',
    description:
      'Bronze keeps orders as JSON strings. Open one as the raw string, as a struct with from_json, or as a VARIANT with parse_json, and read paths inside it. A path on the string returns a STRING, ignores case and may use [*]. A struct gives every value a fixed type but drops fields its schema does not name. A VARIANT keeps every field, and its names must match case exactly. The learner predicts how many rows explode gives: one per item, and none for an order with an empty array, which explode_outer keeps as one row with NULL. Then an order with a new field, coupon, arrives: the struct cannot reach it, the string and the VARIANT can.',
  },
  'json-path-walk': {
    title: 'Follow a path into the text',
    description:
      'One JSON order on eleven lines. Choose a path and see the lines it passes and the value it returns. Dots go down one level, positions start at 0, plain names ignore case and names in brackets do not.',
  },
  'json-schema-fit': {
    title: 'When the record does not fit the schema',
    description:
      'The same customer record through from_json and through parse_json. A new field is lost by from_json and a value of the wrong type becomes NULL, both without an error. A VARIANT keeps both.',
  },
  'explode-repeats': {
    title: 'Order columns repeat after an explode',
    description:
      'A slider sets the number of items in one order worth 40. After the explode the order has one row per item and each row repeats the total, so the sum of total is too high for more than one item.',
  },
  'ingest-picker': {
    title: 'From source to method',
    description:
      'Choose one of four sources and see the method that fits, how it starts and why: Auto Loader for millions of files, Lakeflow Connect for a database copied hourly, Lakehouse Federation for a few lookups, and a REST pull into a volume for a tool with only an API.',
  },
  'medallion-cleaning': {
    title: 'Bronze to silver, one fix at a time',
    description:
      'Five bronze orders arrive as strings: one amount is n/a, one is empty and one country is missing. Step through the SQL: try_cast turns the bad amounts into NULL where a plain CAST would fail with ANSI mode on, coalesce fills the missing country with unknown, and to_date turns the day strings into dates. Choose whether rows with no valid amount are dropped, leaving 3 rows in silver, or kept with a NULL amount, leaving 5. The SQL line for each step is marked.',
  },
  'rebuild-silver': {
    title: 'Bronze stays, silver is rebuilt',
    description:
      'Two bronze rows and the silver table written from them. Adding a rule rewrites silver; bronze does not change.',
  },
  'try-cast': {
    title: 'CAST against try_cast',
    description:
      'Four bronze strings. A number casts either way; a broken string makes CAST fail and try_cast return NULL.',
  },
  'null-rules': {
    title: 'A rule for NULL changes the numbers',
    description:
      'Four amounts, one NULL. Keeping it, replacing it with 0 or dropping the row changes counts and the average.',
  },
  'silver-versions': {
    title: 'Versions of a rewritten table',
    description: 'Each CREATE OR REPLACE TABLE adds a version to DESCRIBE HISTORY.',
  },
  'join-result-explorer': {
    title: 'A join, one order at a time',
    description:
      'Orders look for their customers. Each order adds one result row per match; with no match an inner join drops it and a left join keeps it with NULL. A second customer row with the same id doubles the rows of those orders, unless country is also a key. A NULL key matches nothing, not even another NULL. A cross join pairs every row with every row, and a broadcast never changes the rows.',
  },
  'match-or-null': {
    title: 'A row with no match',
    description:
      'Three orders joined to two coupons. The order whose code is missing is dropped by an inner join and kept with NULL by a left join.',
  },
  'cross-count': {
    title: 'The size of a cross join',
    description:
      'Sliders for the number of stores and days; a cross join returns their product, one row per pair.',
  },
  'what-moves': {
    title: 'What travels in a join',
    description:
      'Two executors hold orders. A shuffle join moves rows of both tables so equal countries meet; a broadcast join copies the small countries table to both and moves no orders.',
  },
  'union-columns': {
    title: 'Union by position or by name',
    description:
      'Two DataFrames with the same columns in another order. union puts values in the wrong columns without an error; unionByName lines them up by name.',
  },
  'explode-arrays': {
    title: 'Split, explode, filter',
    description:
      'Three orders keep tags as one string: o1 has vip,eu, o2 has eu and o3 has none. Step through split, which makes arrays, then explode or explode_outer, then a filter that removes vip. explode drops o3 because its array is NULL, so 2 of 3 orders remain; explode_outer keeps o3 as a row with a NULL tag, so all 3 remain. The PySpark line for each step is marked.',
  },
  'new-frame': {
    title: 'A new DataFrame each time',
    description:
      'withColumn and drop build a new DataFrame; the columns of the old one stay as they were.',
  },
  'split-item': {
    title: 'One part of a split string',
    description: 'A full name split on spaces into an array; getItem takes one place, from 0.',
  },
  'two-conditions': {
    title: 'Two conditions in a filter',
    description: 'Four orders filtered by region and amount, joined with and or with or.',
  },
  'group-tags': {
    title: 'Group after explode',
    description: 'Three orders become one row per tag, which can then be counted per tag.',
  },
  'dedupe-window': {
    title: 'Deduplication, row by row',
    description:
      'Four order events, one an exact copy. The window method partitions by order_id, sorts each partition newest first, numbers the rows and keeps rn = 1. distinct() drops only the exact copy. dropDuplicates keeps one row per order with no promise which. A refund with the same updated_at as the payment makes the winner change between runs, until seq is added to the order.',
  },
  'copies-or-keys': {
    title: 'Exact copies or duplicate keys',
    description:
      'Four payment rows. distinct() removes only the row equal in every column; dropDuplicates on order_id keeps one row per order, with no promise which.',
  },
  'number-rows': {
    title: 'Which row gets number 1',
    description:
      'Logins of two users. row_number partitions by user_id and numbers by login_at; ascending keeps the first login, descending the last.',
  },
  'count-kinds': {
    title: 'Which counts move with more orders',
    description:
      'Three orders from two customers. Each extra order raises count and can change the mean, while the number of distinct customers stays 2.',
  },
  'profile-check': {
    title: 'A quick profile finds a bad value',
    description:
      'summary() of five amounts shows count, min, the 25th percentile and max. A minimum of -40 points at bad data; filtering to positive amounts removes it.',
  },
  'spark-tuning-knobs': {
    title: 'Change one setting, run, compare',
    description:
      'A join of 40 GB of orders with 60 MB of customers, then a group by. Running it records data shuffled, the largest task and a verdict. A broadcast threshold above 60 MB removes the join shuffle. AQE merges small shuffle partitions toward 64 MB. When one customer has 8 GB of orders, AQE splits that partition in the shuffle join if it is large enough against the median; without it one task spills.',
  },
  'read-the-stage': {
    title: 'Median and max of the tasks',
    description:
      'Task metrics of two slow stages. One has a single task far above the median; the other has large tasks that all spill.',
  },
  'task-size': {
    title: 'Data per task',
    description: '30 GB of shuffle divided by the number of shuffle partitions.',
  },
  'driver-pull': {
    title: 'Where the rows go',
    description:
      'collect() brings every part to the driver memory; writing a table keeps the rows with the executors and storage.',
  },
  'under-threshold': {
    title: 'Under or over the broadcast threshold',
    description:
      'Three join sides of 8, 30 and 4000 MB. Each threshold value shows which are broadcast and which are shuffled at planning time.',
  },
  'gold-object-chooser': {
    title: 'Which gold object for which need',
    description:
      'Choose a need (a busy dashboard of daily totals, a live renamed slice for analysts, or an hourly feed of partner event files) and a gold object (a view, a materialized view, a streaming table, or a table a job writes). A materialized view fits the dashboard, a view fits the live slice, and a streaming table fits the feed; each other pairing works with a cost or does not fit, with the reason given. The SQL to create each object is shown.',
  },
  'view-reads': {
    title: 'A view is computed at each read',
    description:
      'silver.orders and the EU view on it. A new EU order appears in the next read of the view.',
  },
  'mv-refresh': {
    title: 'Stored results and refresh',
    description:
      'A materialized view keeps the last computed sum. New sales change silver, and the stored value only after REFRESH.',
  },
  'stream-append': {
    title: 'A refresh reads new files only',
    description:
      'Files land in a folder. REFRESH reads only the new ones and appends; REFRESH FULL reads all again.',
  },
  'job-rerun': {
    title: 'A rerun of a job that writes a table',
    description:
      'Running the same input again with INSERT INTO adds the rows again; CREATE OR REPLACE does not.',
  },
  'expectations-flow': {
    title: 'One update, row by row, with expectations',
    description:
      'Six payments are checked against has_id and positive_amt. A warn rule keeps the row and counts it, a drop rule removes and counts it, and a fail rule stops the update, which is rolled back so the table keeps only its old rows. A committed update adds rows to silver_payments and records the counts in the event log.',
  },
  'rule-per-row': {
    title: 'A rule is tested on each row',
    description: 'Four orders and one condition; each row holds or breaks it.',
  },
  'expect-all': {
    title: 'Several rules from one dict',
    description:
      'expect_all_or_drop with one or two rules. Each rule has its own failure count, and a row that breaks any of them is dropped.',
  },
  'constraint-check': {
    title: 'Adding a CHECK constraint',
    description:
      'ALTER TABLE ADD CONSTRAINT first checks the rows already in the table. One old row with total 0 makes the command fail.',
  },
  'warn-trend': {
    title: 'Watching a warn count',
    description:
      'Failures of a warn rule per day. A few each day is steady; a jump to hundreds points at a change in the source.',
  },
  'lakeflow-job-dag': {
    title: 'A job run through its task graph',
    description:
      'Five tasks drawn as a graph: ingest (pipeline), clean (notebook), checks (Python script), daily_kpis (SQL) and refresh_dash (dashboard). Step through the run: a task starts only when every task it depends on has succeeded, and daily_kpis and checks run side by side because no path joins them. Make daily_kpis depend on checks and the run gets longer. Choose serverless, one shared job cluster or a cluster per task, and the start-up time changes. Make a running task fail and only the tasks that need it become Upstream failed.',
  },
  'job-repair-run': {
    title: 'Trace a failed run and repair it',
    description:
      'Five tasks drawn as a graph: load_orders and load_fx feed convert, load_fx also feeds fx_audit, and report follows convert. Choose which task has a problem and run the job. The tasks that need it are Upstream failed and never start. Open tasks, or step forward, to follow the arrows back to the failed one. Fix the cause and repair the run: only the unsuccessful tasks and those that depend on them start again. Run now starts everything again.',
  },
  'run-result': {
    title: 'The run result comes from the tasks',
    description:
      'fetch_fx feeds publish, which has Run if All done. If only fetch_fx fails, the run is Succeeded with failures; if publish fails, it is Failed.',
  },
  'task-wait-time': {
    title: 'Why a task started late',
    description:
      'One task that works from minute 6 to 8, on a time axis, after waiting for compute, for a retry, or for a long upstream task.',
  },
  'job-health-matrix': {
    title: 'Patterns in the run matrix',
    description:
      'Three tasks over six runs. A red row is one task failing again and again, a red column is one bad run, and every other run skipped means runs overlap.',
  },
  'job-control-flow': {
    title: 'Retries, a condition, a loop and a last task',
    description:
      'Four tasks, one cause at a time. load makes attempts until one succeeds or its retries are used up. has_rows compares the task value n with 0; on false, per_region is Excluded. per_region runs four regions, as many at once as its concurrency allows. wrap_up looks at load and per_region through its Run if condition and runs, is Upstream failed or is Excluded. If load fails for good, has_rows and per_region are Upstream failed. You can make the running attempt fail.',
  },
  'retry-attempts': {
    title: 'Attempts under max_retries',
    description:
      'A partner server is down for two calls. A slider sets max_retries from 0 to 4: under 2 the task ends failed, from 2 on the third attempt succeeds and no more are made.',
  },
  'run-if-evaluator': {
    title: 'One Run if over two upstream tasks',
    description:
      'load_a succeeds and load_b succeeds or fails. Choose the Run if of publish and see whether it runs, is Upstream failed or is Excluded.',
  },
  'if-else-branch': {
    title: 'The value picks the branch',
    description:
      'A slider sets the number of bad rows. The If/else task compares it with 5: true runs quarantine and excludes publish, false the other way round.',
  },
  'for-each-inputs': {
    title: 'What each iteration receives',
    description:
      'A For each over three objects. Pick an iteration to see the values that replace {{input.table}} and {{input.key}} in the one nested task.',
  },
  'repair-rerun-set': {
    title: 'What a repair runs again',
    description:
      'A chain of extract, load, model and report. Pick the failed task: the repair runs it and everything that depends on it, and keeps the earlier results.',
  },
  'job-task-types': {
    title: 'The work picks the task type',
    description:
      'Choose what a step has to run (a notebook, a .py file, another job or a dashboard) and read the task type and its YAML.',
  },
  'job-depends-on': {
    title: 'One edge changes what runs together',
    description:
      'Tasks extract, validate and publish. When publish depends on validate it waits for it; when it depends on extract it starts at the same time as validate.',
  },
  'sql-task-run': {
    title: 'A SQL file on a warehouse',
    description:
      'A SQL task runs a file of three statements on a SQL warehouse, one after another in file order.',
  },
  'job-params-timeouts': {
    title: 'Parameters, a timeout and the on-call inbox',
    description:
      'One run of a job with the tasks load and report. The job parameter run_date defaults to {{job.start_time.iso_date}}, or is set with Run now. It is filled in when the run starts and pushed down to load, where it wins over a task parameter with the same name. Then time passes: a duration warning at 1 hour sends an email and lets load go on, a timeout at 3 hours ends it as Timed Out, sends a failure email and leaves report upstream failed. With no limits, a query that hangs is still running 14 hours later and nobody was told.',
  },
  'params-push-down': {
    title: 'A job parameter reaches every task',
    description:
      'The job parameter currency is pushed down to the tasks convert and export. Run now can set USD for one run. When export also has currency=GBP, the job parameter still wins.',
  },
  'dynamic-refs': {
    title: 'References filled in for each run',
    description:
      'Task parameters written with dynamic value references, and the text the task receives. A new run gets a new run id and the same job id and name. A repair keeps the run id and raises the execution count.',
  },
  'task-values-flow': {
    title: 'A task value from one task to the next',
    description:
      'The task load_files sets the task value max_id, which is kept with the job run. The later task merge_new gets it by task name and key.',
  },
  'timeout-or-warning': {
    title: 'A warning notifies, a timeout stops',
    description:
      'A slider sets how long a task needs, with a duration warning at 20 minutes and a timeout at 30. Under 20 there is no email, between 20 and 30 one email and success, above 30 the task is Timed Out and a second email follows.',
  },
  'job-trigger-timeline': {
    title: 'One day of runs under each trigger',
    description:
      'A daily batch lands at 05:20 UTC, or 07:40 when late, either as files in a volume or as a commit to a table. A daily 06:00 schedule runs once: on time it processes the batch 40 minutes after arrival; when late it runs on missing data and the batch waits 22 h 20 min for tomorrow. An hourly schedule runs 24 times, 23 of them finding nothing, and the batch waits under an hour. File arrival and table update start one run minutes after the data lands, but only when they watch the right kind of source; otherwise the job never runs. A continuous job keeps one run active all day and pays while idle. The trigger setting is shown as YAML.',
  },
  'arrival-spread': {
    title: 'When does the data arrive',
    description:
      'A week of arrival times for two sources: a billing export that lands at 01:00 every night, and a partner drop that lands anywhere from 03:00 to 14:00.',
  },
  'schedule-guess': {
    title: 'What a guessed time costs',
    description:
      'A slider sets a daily schedule against a week of partner arrivals from 03:00 to 14:00. An early time runs without the data on late days; a late one makes the data wait on the others.',
  },
  'no-data-guard': {
    title: 'A silent day',
    description:
      'A file arrival job does not run on a day without a file, so nothing fails and nobody hears. A separate check for a run by 10:00 raises an alert.',
  },
  'job-trigger-runs': {
    title: 'Triggers and runs over one hour',
    description:
      'One hour of a job that allows one active run. Choose a schedule every 15 minutes, file arrival, table update or a continuous job, whether data lands as files or table commits, how long a run takes, queueing and a quiet wait of 5 minutes. A time axis shows data landing and runs: a start that comes while a run is active is queued or skipped, a file arrival trigger never sees table commits, and a schedule starts runs that find nothing. You can pause the trigger, which lets the active run finish, or send more data.',
  },
  'quartz-fields': {
    title: 'The six fields of a Quartz expression',
    description:
      'Three schedules, each split into seconds, minutes, hours, day of month, month and day of week, with the meaning of every field and when it runs.',
  },
  'min-time-between': {
    title: 'Minimum time between triggers',
    description:
      'Files land at minutes 0, 2, 3, 8, 9 and 17. A slider sets the minimum time between triggers, and the runs that start are marked. A file that lands too soon waits.',
  },
  'table-trigger-grants': {
    title: 'What the trigger must be allowed to read',
    description:
      'A table gets a commit. The trigger evaluates and starts a run only when the run-as identity has USE CATALOG, USE SCHEMA and SELECT.',
  },
  'continuous-restarts': {
    title: 'One run, always',
    description:
      'A continuous job: when the active run ends the next one starts. A failed run is replaced by a new one, with a longer wait after each failure in a row.',
  },
  'git-folder-flow': {
    title: 'A change through a Git folder',
    description:
      'Seven steps of one change. The Git folder starts on main, in step with the remote. You create feature/clean-dates from main in the Git dialog, edit clean_orders.py so it shows as changed, then Commit & Push with a message, which puts the branch on the remote. The pull request is opened in the Git provider, where CI and review run, and a reviewer merges it there. Back in the Git folder you switch to main and Pull. The same steps are shown as git commands.',
  },
  'git-notebook-parts': {
    title: 'What of a notebook is committed',
    description: "The code of a source-format notebook is committed; a cell's output rows are not.",
  },
  'git-switch-files': {
    title: 'Switching changes the files',
    description:
      'A file that exists only on the feature branch leaves the folder when you switch to main and returns when you switch back.',
  },
  'git-merge-pull': {
    title: 'Merge, then pull',
    description:
      'After a pull request is merged on the provider, the Git folder keeps the old file until you press Pull.',
  },
  'bundle-targets': {
    title: 'Which value a variable gets',
    description:
      "A deploy searches five places for the variable catalog, from the top: --var, the environment variable BUNDLE_VAR_catalog, the overrides file of this target, the target's variables and the default. The first place with a value wins. Choose the target and set or remove values. The deployed job shows the value, and only prod adds an email on failure to the shared definition.",
  },
  'bundle-substitutions': {
    title: 'A built-in substitution',
    description:
      'report_${bundle.target} in the YAML becomes report_dev or report_prod in the workspace.',
  },
  'bundle-task-merge': {
    title: 'Tasks merge by task_key',
    description:
      'A job with tasks extract and load: the prod target changes only the cluster size of load.',
  },
  'bundle-lookup': {
    title: 'A lookup variable',
    description:
      'The warehouse name Shared SQL is turned into the ID that this workspace gives it.',
  },
  'bundle-deploy-state': {
    title: 'A bundle deploy: YAML, state and workspace',
    description:
      'A simulation with three places: the jobs in databricks.yml, the state of this deployment (resource key to job ID) and the jobs in the workspace. A deploy creates what is new, updates changed jobs in place and deletes jobs removed from the YAML. Renaming a key deletes and creates the job. Another bundle name or target has its own state, so old jobs are left. bundle destroy deletes only what is in the state. In dev the job names get a [dev ana] prefix.',
  },
  'bundle-resource-kinds': {
    title: 'What a definition becomes',
    description:
      'A resource entry in the YAML, job, pipeline or schema, and the object that exists after bundle deploy.',
  },
  'bundle-root-path': {
    title: 'Where the files go',
    description:
      "The default bundle folder is in the deployer's home folder, one per bundle name and target.",
  },
  'bundle-prod-checks': {
    title: 'Checks of production mode',
    description:
      'Three deploys to a production target: a wrong Git branch and a development pipeline are refused, a correct setup is deployed.',
  },
  'bundle-ci-pipeline': {
    title: 'A CI run, step by step, with sign-in',
    description:
      'A GitHub Actions job runs checkout, setup-cli, the sign-in, bundle validate, bundle deploy and, for a pull request, bundle run. With federation the job asks GitHub for a short-lived OIDC token, which Databricks checks against the federation policy and exchanges for an OAuth token. A missing id-token permission, a fork, a mistake in databricks.yml or a personal token whose owner left stops the run at that step, and later steps are skipped.',
  },
  'ci-command-effects': {
    title: 'Which commands change the workspace',
    description:
      'bundle init and validate change nothing in the workspace; bundle destroy removes what was deployed.',
  },
  'ci-target-variable': {
    title: 'The target from an environment variable',
    description:
      'DATABRICKS_BUNDLE_TARGET is dev for a pull request and prod for a merge, so the same command goes to another target.',
  },
  'ci-federation-policy': {
    title: 'The federation policy',
    description:
      'The token names the repository and environment. Only the one the policy trusts gets a Databricks token.',
  },
  'job-run-history': {
    title: 'From a slow run to its cause',
    description:
      'Bars show the last 12 run times of one job, oldest first: one slow run, a slow climb, or a sudden jump. The latest run is compared with the median of the eleven before it. Then step through it: open the latest run and compare each task with its usual time, open the slow task and read its attempts, input rows and whether its code was deployed, and see which cause that evidence points to. The SQL that reads run times from system.lakeflow.job_run_timeline is shown.',
  },
  'run-hour-slices': {
    title: 'One row per hour of a run',
    description:
      'A run starts at 02:20 and a slider sets how long it takes. The system table cuts it at each full hour, one row per part, so the duration is the last end minus the first start.',
  },
  'median-or-average': {
    title: 'Median and average with one odd run',
    description:
      'Six runs of about 30 minutes and one odd run set by a slider. The median stays at 30 while the average follows the odd run.',
  },
  'task-against-normal': {
    title: 'Task by task against a normal run',
    description:
      'Two slow runs: in one a task waited 11 minutes for compute, in the other a task worked 11 minutes longer than usual.',
  },
  'liquid-clustering': {
    title: 'What a query reads, and how OPTIMIZE changes it',
    description:
      'main.sales.orders as files of four example rows, each with the smallest and largest day and customer. A query skips a file whose range cannot hold the value it asks for. The table has the key customer_id, but each day was a small, unclustered write, so a customer filter reads all four. OPTIMIZE regroups unclustered rows by the key, so the same query reads one file. ALTER TABLE ... CLUSTER BY changes the keys and rewrites nothing. After a change of keys a plain OPTIMIZE leaves the already clustered files as they are; OPTIMIZE FULL regroups them. New small writes stay unclustered until the next OPTIMIZE; rows written while the table has no keys need OPTIMIZE FULL. With two keys each query skips about half the files.',
  },
  'skipping-minmax': {
    title: 'Skipping files by min and max',
    description:
      'Three files of orders. With rows in arrival order every file spans most days, so a filter on one day reads all three. With rows grouped by date, only one file has a range that holds the day, so the other two are skipped.',
  },
  'recluster-keys': {
    title: 'Changing keys on a clustered table',
    description:
      'A table clustered by customer_id, queried by date: every file is read. ALTER TABLE ... CLUSTER BY (order_date) rewrites nothing, a plain OPTIMIZE leaves the old files, and OPTIMIZE FULL regroups them so the date query reads one file.',
  },
  'predictive-upkeep': {
    title: 'Which level turns predictive optimization on',
    description:
      'A managed table in schema main.sales. The table setting wins over the schema setting, which wins over the account default, which is on. When on, OPTIMIZE, VACUUM and ANALYZE run when Databricks judges them worth it.',
  },
  'dbx-failure-triage': {
    title: 'Where to look for common failures',
    description:
      'Five symptoms, each with where to look, the likely cause, a first fix and code. Cluster never starts: compute event log; network, quota or an init script; read the termination reason. ImportError after %pip: notebook output; a version conflict; pin a compatible version and restart Python. Driver restarts: driver logs; collect() of a big result; keep the data distributed. One task out of memory: Spark UI stage page; one huge partition from a hot key; salt the key and aggregate in two steps. Large disk spill: Spark UI stage page; partitions too big; set shuffle partitions to auto.',
  },
  'termination-reason': {
    title: 'Read why a cluster stopped',
    description:
      'Three clusters that did not start, each with the termination reason code from its event log: a failed init script, no capacity left at the cloud provider, and a tunnel to the control plane that could not be set up.',
  },
  'library-precedence': {
    title: 'Which version an import gets',
    description:
      'The library requests is built into the runtime and may also be installed on the compute or with %pip in the notebook. The notebook version wins over the compute one, which wins over the runtime one.',
  },
  'executor-oom-tasks': {
    title: 'One partition too big',
    description:
      'Four tasks with 4 GB of memory each. A slider grows the rows of one customer: its task first spills and then runs out of memory, while the other tasks and the driver are fine. A simplified example.',
  },
  'uc-hierarchy': {
    title: 'The Unity Catalog tree and how a name is resolved',
    description:
      "A tree you can open: a metastore with catalogs main and dev, their schemas and their tables and volumes. A query names a table with one, two or three parts; missing parts come from the session's current catalog and schema, which you set with USE CATALOG and USE SCHEMA. Each step builds the full name and looks up the catalog, the schema and the table; if one does not exist the query fails with TABLE_OR_VIEW_NOT_FOUND.",
  },
  'uc-volume-path': {
    title: 'The parts of a volume path',
    description:
      '/Volumes/main/sales/landing/a.csv: pick a part to see whether it is the catalog, the schema, the volume or a file.',
  },
  'uc-group-members': {
    title: 'A grant follows group members',
    description:
      'One grant to the group finance: adding a member gives access and removing one takes it away, with no change to grants.',
  },
  'uc-catalog-binding': {
    title: 'Binding a catalog to a workspace',
    description:
      'Catalog prod open to all workspaces, or bound to ws-prod only, in which case ws-dev cannot reach it.',
  },
  'managed-vs-external': {
    title: 'Managed and external tables: the catalog entry and the files',
    description:
      "A simulation that keeps the catalog entry of main.sales.orders apart from its data files. DROP TABLE removes the entry and deletes nothing at once. Within the 7-day recovery period UNDROP TABLE puts it back. After the period a managed table's files are deleted; an external table's files stay in your bucket. SET MANAGED copies an external table's data to managed storage under the same name and keeps the old files 14 days, in which UNSET MANAGED rolls back. You can delete the bucket files yourself, and then queries fail.",
  },
  'tables-upkeep': {
    title: 'Who changes the files',
    description:
      'A managed table and an external table with 300 small files each. Predictive optimization compacts the managed one only. Another tool can add a file to your bucket.',
  },
  'tables-dropped-list': {
    title: 'A dropped external table',
    description:
      'Drop the external table web_logs: the catalog entry goes, the 12 files stay, and SHOW TABLES DROPPED lists it.',
  },
  'tables-convert-days': {
    title: 'The days after SET MANAGED',
    description:
      'Move a slider of days since the conversion. Before day 14 the old files are kept and the table can be rolled back; from day 14 the old data is deleted.',
  },
  'uc-grant-inheritance': {
    title: 'Grants and the walk down a three-part name',
    description:
      "Place single grants of USE CATALOG, USE SCHEMA and SELECT on catalog main, schema main.sales or table orders for the group analysts. A query by the user Mai is checked in order: Mai's groups, USE CATALOG, USE SCHEMA, then SELECT, each found on the object or above it. The first missing one refuses the query. REVOKE removes a grant only where it was given; a new table is covered by catalog and schema grants only; a user outside the group gets nothing from it.",
  },
  'grants-task-needs': {
    title: 'What each task needs',
    description:
      'Reading needs USE CATALOG, USE SCHEMA and SELECT; adding rows needs MODIFY as well; finding the table in search needs only BROWSE.',
  },
  'grants-flow-down': {
    title: 'A catalog grant covers later objects',
    description:
      'Grant SELECT on catalog main, then create a new schema with a table: it is covered. A REVOKE on one table does not change the catalog grant.',
  },
  'grants-two-groups': {
    title: 'Two grants, one revoked',
    description:
      'A user in two groups that both hold SELECT can still read after one grant is revoked, and cannot after both are.',
  },
  'row-filter-mask': {
    title: 'A row filter and a column mask, row by row',
    description:
      'SELECT * on a customers table with a row filter on region and a mask on email, run by a member of admins, eu_analysts, us_analysts or sales_team. Each step checks one stored row: the filter function returns true or false for this reader, and for a kept row the mask function returns the real email or three stars. Rows with false never reach the result. You can drop or set the filter and the mask.',
  },
  'abac-tag-policies': {
    title: 'ABAC policies: tags, inheritance and conflicts',
    description:
      'A catalog main with schemas crm and hr, each table with an email column. A column mask policy on the catalog or on schema crm matches columns tagged pii, so it covers every tagged column below it, also in tables created later once their column is tagged. Admins are excluded. When two policies with different functions match the same column for the same reader, the query is blocked with an error. The policy SQL is shown.',
  },
  'abac-policy-readers': {
    title: 'Who a policy applies to',
    description:
      'TO account users EXCEPT admins: an analyst and a job service principal get the masked value, an admin gets the real one.',
  },
  'abac-policy-rights': {
    title: 'Who may create a policy',
    description:
      'CREATE POLICY on schema main.crm works only with MANAGE (or ownership) of the schema and EXECUTE on the mask function.',
  },
  'abac-hand-and-policy': {
    title: 'A hand-set mask and a policy',
    description:
      'Set a mask by hand on a column and add a policy with another function that matches it: the query is blocked.',
  },
  'filters-own-rows': {
    title: 'A filter on current_user()',
    description:
      'A table of three tickets with the filter owner = current_user(): each of two users gets their own rows from the same query.',
  },
  'filters-card-mask': {
    title: 'A partial mask',
    description:
      'A card number mask: the payments group sees the stored numbers, the support group only the last four digits. All three rows stay.',
  },
  'filters-per-table': {
    title: 'A mask is bound to one table',
    description:
      'Set a mask on the email column of customers, then create a table leads with an email column: it is not masked.',
  },
  'cicd-pipeline-gates': {
    title: 'A change through CI gates to production',
    description:
      'Choose which check fails (none, lint, test or scan), whether main requires the checks, and whether each environment deploys the image CI built or rebuilds it. Step through lint, test, build, scan, the merge, staging and production: jobs after a failure are skipped, a failure blocks the merge only when checks are required, a rebuilt image is not the one that was tested, and with build once a skipped build leaves no image to deploy. The matching workflow line is marked.',
  },
  'ci-job-order': {
    title: 'Jobs in a row or side by side',
    description:
      'The jobs lint, test, build and scan take between 20 seconds and 3 minutes. In a row, a failed lint stops the rest after 20 seconds. Side by side, lint, test and build start at once and scan waits for the image of build: a green result comes earlier, but the other jobs use runner time even when lint fails.',
  },
  'ci-up-to-date': {
    title: 'A green check on an old main',
    description:
      'PR 7 renamed a function and is merged. PR 8 still calls the old name, and its tests passed on the old main. Without the up-to-date rule it can be merged, and main turns red. With the rule the merge is blocked until the branch is updated. Then the test fails in the pull request, and the call can be fixed first.',
  },
  'ci-rebuild-digest': {
    title: 'The same commit, another image',
    description:
      'The base image can be updated between two builds of the same commit. A build without the cache gets another digest, and a later one can hold another libssl version than the build that was tested.',
  },
  'ci-action-pin': {
    title: 'What a pin points at',
    description:
      'A workflow uses an action by the tag v2 or by a full commit SHA. When someone moves the tag to another commit, the next run by tag executes code nobody reviewed. A run by SHA still executes the reviewed commit.',
  },
  'ci-push-pull': {
    title: 'Where the cluster credential sits',
    description:
      'With push delivery, CI runs helm upgrade and holds the credential for the cluster. With pull delivery, CI opens a pull request, Argo CD in the cluster reads Git and applies it, and the credential never leaves the cluster.',
  },
  'gitops-reconcile-loop': {
    title: 'Git, Argo CD and the cluster',
    description:
      'A simulation of the orders-api Application with two resources: a Deployment and the ConfigMap orders-flags. Argo CD compares the last commit it fetched with the live objects, resource by resource. The learner commits a replica count, deletes the ConfigMap from Git, scales or deletes the Deployment by hand, and predicts the result. Manual sync only reports the differences. Automated sync applies each new commit whole. A live change is undone at once only with selfHeal, otherwise by the next new commit. An object removed from Git is deleted only with prune, otherwise it is reported as needing pruning.',
  },
  'gitops-agent-loop': {
    title: 'An agent that keeps looking',
    description:
      'Git keeps every commit with the wanted log level of dq-api. An agent in the cluster pulls the newest commit and corrects the live level when it differs, both after a merge and after an edit by hand.',
  },
  'gitops-app-render': {
    title: 'From a folder to live objects',
    description:
      'A choice sets what the folder of the Application geo-api holds. Plain YAML files are used as they are, a kustomization.yaml is built with Kustomize, and a Chart.yaml is rendered with helm template. Each time Argo CD applies plain objects, marked with a tracking-id annotation that names the Application.',
  },
  'gitops-two-statuses': {
    title: 'What each status looks at',
    description:
      'Sync compares the replicas in Git with the live Deployment. Health looks at the pods. Scaled by hand to 5: OutOfSync and Healthy. Pods that lose their database: Synced and Progressing. Deployment deleted: OutOfSync and Missing.',
  },
  'gitops-sync-switches': {
    title: 'What selfHeal and prune undo',
    description:
      'Automated sync always applies a new commit. selfHeal also undoes a live edit within seconds. prune deletes a Service that was removed from Git. A volume claim with the option Prune=false stays in every case.',
  },
  'gitops-poll-clock': {
    title: 'How long a commit waits',
    description:
      'Argo CD looked at Git at 09:00:00 and looks again after 120 to 180 seconds. A slider sets when a commit is merged, and the view shows how long it waits. With a webhook, Argo CD sees the commit at once.',
  },
  'helm-values-layers': {
    title: 'Which values file wins',
    description:
      'The orders-api chart gets values from its own values.yaml, then values/base, then values/dev, as listed in the Argo CD Application. Choose what the dev file sets: the image tag, a misspelled image.tags key, or an env list; and whether the dev file is listed first. Step through the layers and see the image tag, memory request and env variables after each one: later files win, maps merge key by key, lists are replaced whole, and a key the templates never read changes nothing.',
  },
  'helm-render-holes': {
    title: 'Values fill the holes',
    description:
      'A template has two holes, for replicas and for the image tag of geo-api. A slider and a choice set the values, and the rendered manifest shows them in place of the holes. The template never changes.',
  },
  'helm-merge-rules': {
    title: 'Map, list and null',
    description:
      'A staging values file goes on top of the chart defaults. A new key in the map labels joins the old ones. A new list args replaces the old list whole. A null deletes the default key tier.',
  },
  'helm-gate-catches': {
    title: 'Three gates, three kinds of mistake',
    description:
      'A missing brace is stopped by helm lint. The text three for replicas passes lint and is stopped by kubeconform. A memory value of 5Mi in place of 512Mi passes both, and only a person who reads the rendered diff can see it.',
  },
  'helm-renamed-key': {
    title: 'An upgrade renames a key',
    description:
      'Version 2.8.0 of a chart reads the key logLevel, version 3.0.0 reads log.level. With the old key in your values file, the new chart ignores your value warn and renders its default info, without an error. After you use the new key, warn is rendered again.',
  },
  'helm-values-ref': {
    title: 'Where a values path starts',
    description:
      'An entry that starts with $values is looked up from the root of the repository and finds values/dev/airflow.yaml. The same path without $values starts in the chart folder, where no such file exists, so the render fails. The entry values.yaml finds the defaults of the chart.',
  },
  'kustomize-overlays': {
    title: 'Building an overlay from a base',
    description:
      'Build the dev or prod overlay of orders-api from a shared base, with the config as a configMapGenerator or a plain ConfigMap. Step through the base, the replicas patch, the image tag override and the config, then change LOG_LEVEL: a generated ConfigMap gets a new hashed name, so the Deployment changes and its pods roll; a plain ConfigMap changes in place and running pods keep the old value. The overlay line for each step is marked.',
  },
  'kustomize-shared-base': {
    title: 'One edit of the base, two results',
    description:
      'A switch adds a memory limit to the base of geo-api, and the builds for staging and prod both get it. A slider changes the replicas in the staging overlay, and only the staging build changes.',
  },
  'kustomize-patch-target': {
    title: 'Which objects a target selects',
    description:
      'The base holds two Deployments, geo-api and geo-worker, and a Service geo-api. A target with only a kind selects both Deployments, a target with kind and name selects one, and a target with only the name geo-api selects a Deployment and the Service.',
  },
  'kustomize-image-swap': {
    title: 'One line, every place',
    description:
      'A Deployment uses the image geo-api in an init container and in a container, and log-shipper in another container. An entry for geo-api with a new tag or a digest changes both places. An entry for log-shipper changes only its own container.',
  },
  'kustomize-config-hash': {
    title: 'A name made from the data',
    description:
      'A generated ConfigMap has a hash of its data in its name. Each value of CACHE_MIN gives another suffix, the Deployment points at the new name, and the pods are replaced. The same value always gives the same name.',
  },
  'kustomize-promotion': {
    title: 'A tag moves from folder to folder',
    description:
      'The overlays dev, staging and prod each hold one image tag. CI puts a new build in dev. A pull request copies the tag from dev to staging, and another one from staging to prod. Each time one line changes.',
  },
  'argocd-sync-waves': {
    title: 'A root app syncs a platform, wave by wave',
    description:
      'A simulation of a root Application with six child apps in waves from -10 to 60: namespaces, traefik, vault, external-secrets, platform-pg and airflow. With a health check for Applications, the root creates one wave, waits until it is Healthy and goes on. While Vault is sealed, wave 5 stays Progressing and nothing after it is created, until a person unseals it. Without the check, the root creates all waves at once, the migration of Airflow fails because its database is not ready, and a retry repairs it later. The learner predicts how far the root gets.',
  },
  'argocd-root-app': {
    title: 'The root makes apps, the apps make pods',
    description:
      'The folder apps/dev holds traefik.yaml and redis.yaml. When redis.yaml is deleted, the root app deletes the Application redis, and its finalizer first removes the pods and the Service. When the file is added again, the root creates the Application, and the child app creates its objects.',
  },
  'argocd-wave-order': {
    title: 'How one sync is ordered',
    description:
      'A slider sets the sync-wave of the Deployment trino-worker. The PreSync hook always runs first. In the same wave the order is ConfigMap, Service, Deployment, then by name. With a lower wave the workers go before all of them, with a higher wave after all of them.',
  },
  'argocd-child-health': {
    title: 'What the root sees of a child app',
    description:
      'Without a health check in argocd-cm, the root sees no health of the child app loki and starts the next wave at once. With the check it copies the status of the child: Healthy starts the next wave, Progressing makes it wait, and Degraded fails the sync.',
  },
  'argocd-hook-phases': {
    title: 'Which syncs run hooks',
    description:
      'The app dq-api has a PreSync migration Job and a PostSync test Job. A new commit runs both. A self-heal applies only the resource that differs and skips both. When the PreSync Job fails, the Deployment is not touched and the PostSync Job does not start.',
  },
  'argocd-retry-backoff': {
    title: 'Retries that wait longer each time',
    description:
      'A sync that depends on a database is tried again after 1 minute, then after 2, 4 and 5 more minutes, at most 10 times. A slider sets when the database is ready, and the view shows which try works. After 42 minutes the retries are used up.',
  },
  'gitops-rollback': {
    title: 'Three ways to undo a release',
    description:
      'A simulation of a release whose image cannot be pulled, so the app is Synced and Degraded. kubectl rollout undo changes only the live Deployment, and self-heal puts the bad tag back. argocd app rollback is refused while auto-sync is on; with auto-sync off it deploys an earlier entry of the sync history and the app stays OutOfSync. git revert adds a commit, and Argo CD applies it, or with auto-sync off waits for a manual sync. The learner predicts the tag after a kubectl undo and can turn auto-sync off, merge an unrelated commit and sync by hand.',
  },
  'gitops-sealed-secret': {
    title: 'Locked in Git, opened in the cluster',
    description:
      'A token on a laptop is encrypted with the public key of the cluster and committed as a SealedSecret. Argo CD applies it still encrypted. The controller in the cluster holds the private key, decrypts it and creates a normal Secret. A reader of the repository sees only the encrypted text.',
  },
  'gitops-external-secret': {
    title: 'Three copies of one value',
    description:
      'A token lives in Vault, in a Kubernetes Secret and in a file mounted in the pod geo-api. After a rotation in Vault, the Secret follows when refreshInterval is over, and the kubelet updates the mounted file about a minute later, without a restart.',
  },
  'gitops-tag-digest': {
    title: 'A tag can move, a digest cannot',
    description:
      'Git names the image geo-api by tag or by digest. When someone pushes another build with the same tag, a pod that moves to a new node pulls that new build if Git holds the tag. If Git holds the digest, it still gets the build that was tested.',
  },
  'gitops-undo-scope': {
    title: 'Undo one commit, or go back in time',
    description:
      'A commit that lowers the memory of dq-api is followed by a good commit that sets 4 replicas. git revert adds a commit that undoes only the memory change. argocd app rollback deploys the state before both, so the replicas are lost too and the app is OutOfSync.',
  },
  'gitops-sync-window': {
    title: 'What a deny window blocks',
    description:
      'A deny window starts on Friday at 18:00 and lasts 64 hours, until Monday 10:00. A slider sets the time. Inside the window automated sync and self-heal are blocked, and a sync by hand is allowed only with manualSync: true.',
  },
  'model-normalize': {
    title: 'Anomalies in a wide table',
    description:
      "A wide orders table repeats the customer's city on every order. Updating one order leaves two different cities for one customer. After you repair it and split the table, one row in customers holds the city. Deleting an order then keeps the customer, and a customer can exist without an order.",
  },
  'model-fd-check': {
    title: 'Test a functional dependency',
    description:
      'Four order rows and a query that looks for one left value with several right values. Choosing another dependency changes the query and the rows it returns.',
  },
  'model-nf-steps': {
    title: 'Three normal forms on real tables',
    description:
      'For each of first, second and third normal form: a table that breaks the rule, the change, and the table that holds the moved column.',
  },
  'model-constraint-guard': {
    title: 'Constraints refuse bad rows',
    description:
      'A customers and an orders table. An order for a missing customer, a negative total and an order with no customer each fail with the Postgres error.',
  },
  'model-grain-fanout': {
    title: 'Fan-out when two grains meet',
    description:
      'A query sums item amounts. Joining payments pairs every line of an order with every payment, and the sum grows. DISTINCT hides it until two real lines cost the same. Summing each side per order before the join gives the true total.',
  },
  'model-grain-declare': {
    title: 'What one row stands for',
    description:
      'The same three order lines stored at three grains: per line, per order and per product and day. Each choice loses something.',
  },
  'model-additivity': {
    title: 'Which sums mean something',
    description:
      'Stock added across warehouses is right, stock added across days is wrong, and the average of two margin rates differs from the rate of the totals.',
  },
  'model-star-query': {
    title: 'A star schema load and report',
    description:
      'Order lines with source ids are loaded into a fact table by looking up surrogate keys. A customer that is not in the dimension gets a NULL key, and the report by city silently misses that money. Adding an unknown member row brings it back. A dimension row that facts use cannot be deleted.',
  },
  'model-surrogate-key': {
    title: 'A source id used twice',
    description:
      'The source gave the id of a retired lamp to a new rug. Joining on the source id counts the lamp sale twice; joining on a warehouse key does not.',
  },
  'model-date-dim': {
    title: 'Group by calendar words',
    description:
      'Sales joined to a date dimension and grouped by weekend, month or fiscal quarter.',
  },
  'model-star-shapes': {
    title: 'Star and snowflake',
    description:
      'The same report on a wide merchant dimension with one join, and on a normalized one with three.',
  },
  'model-scd2': {
    title: 'A customer moves: type 1 and type 2',
    description:
      'A sale, a move from Lyon to Paris, a second sale and a report by city. With type 1 the old sale moves to Paris. With type 2 it stays in Lyon. An overlapping version makes the report show more than was sold, and an exclusion constraint refuses such a row.',
  },
  'model-scd-types': {
    title: 'Three ways to record a change',
    description:
      'One merchant moves. Type 1 overwrites the row, type 2 adds a row, type 3 adds a previous value column.',
  },
  'model-asof-boundary': {
    title: 'The day of the change',
    description:
      'Two versions meet on one day. A half-open condition matches one version; BETWEEN matches both.',
  },
  'model-scd-merge': {
    title: 'Close and insert inside a transaction',
    description:
      'A load closes the old row and inserts the new one after BEGIN. Two tables compare what the load sees with what readers see. Readers keep the old row until COMMIT and never see work that is rolled back.',
  },
  'model-fact-types': {
    title: 'What each fact table stores',
    description:
      'One lamp order is placed, paid and shipped over some days. The event table gains a row each time, the order pipeline updates one row, the daily stock snapshot gains a row each evening and the promotion table holds keys only. Retrying the daily job without a key adds a copy.',
  },
  'model-snapshot-gap': {
    title: 'Stock on one day, two ways',
    description:
      'From movements, the stock of May 3 is a sum over every earlier row. From the daily snapshot it is one row.',
  },
  'model-milestone-lag': {
    title: 'Lags on the order pipeline',
    description:
      'Three orders with placed, paid and shipped dates on one row each. Subtracting two dates gives the average time from placed to paid, or from paid to shipped.',
  },
  'model-factless': {
    title: 'Count rows that hold no number',
    description:
      'A table of courier shifts holds a day and a courier, and no measure. Counting its rows gives the shifts per day or per courier.',
  },
  'model-late-arrivals': {
    title: 'Records that arrive out of order',
    description:
      'A sale arrives before its customer and gets an inferred row that is filled in later. A sale from before a move arrives after it and still counts for the old city, unless the load takes the current row. Rerunning the load doubles sales without a unique sale id and changes nothing with one.',
  },
  'model-upsert-load': {
    title: 'A file is sent again',
    description:
      'A corrected payments file is loaded over the first one: DO NOTHING loses the correction, DO UPDATE applies it once.',
  },
  'model-conformed': {
    title: 'Compare two facts on one dimension',
    description:
      'Sales and returns joined by category. With separate category lists the rows do not match; with a shared dimension they do.',
  },
  'model-add-column': {
    title: 'Three ways to add a column',
    description:
      'A new column with a constant default, one with a volatile default that rewrites the table, and a NOT NULL column without a default, which Postgres refuses.',
  },
  'linux-inode-links': {
    title: 'Links, names and a file held open',
    description:
      'A loader writes etl.log, a 30 GB file (example) with inode 531. You add a hard link and a symbolic link, open the file from the loader, remove names, close it or truncate it through /proc. The link count, df and du change with each step: du stops counting the file when the last name is gone, df only when the loader also closes it. A symbolic link dangles once in/etl.log is removed.',
  },
  'linux-name-lookup': {
    title: 'A path is read one directory at a time',
    description:
      'Choose a path to the same data: the file, a hard link in another directory, or a symbolic link. The directory tables read on the way are listed; all three end at inode 531.',
  },
  'linux-link-count': {
    title: 'The link count goes down with each rm',
    description:
      'Two names point to inode 531. Removing one leaves the data readable through the other. Removing both, with no open file, frees the blocks.',
  },
  'linux-inode-full': {
    title: 'Which runs out first, blocks or inodes?',
    description:
      'A 100 GB ext4 filesystem with default settings is filled with files of 1 KB, 4 KB, 16 KB or 1 MB. With small files all inodes are used while much space is free; with large files the blocks run out first.',
  },
  'linux-permission-check': {
    title: 'The permission check, directory by directory',
    description:
      'Choose a user, an action and the modes of the folder in/ and of orders.csv under /srv/etl. Step along the path: for each directory the kernel picks one class, owner, group or others, and needs search permission. Reading also needs read on the file; creating and deleting need write and search on in/. The first failed check ends with Permission denied. root passes.',
  },
  'linux-dir-bits': {
    title: 'What r, w and x allow on a directory',
    description:
      'Choose your bits on the folder in/ and see whether ls, cat, touch and rm work. r lists names, x passes through, and w together with x creates and removes.',
  },
  'linux-umask': {
    title: 'umask removes permission bits',
    description:
      'Choose a umask and see the mode of a new file, from 666, and of a new directory, from 777.',
  },
  'linux-setgid-folder': {
    title: 'A shared folder with and without setgid',
    description:
      "Two users create files in a folder of group etl. Without setgid each file gets the user's own group; with setgid both get group etl.",
  },
  'linux-pipeline-fds': {
    title: 'Streams, exit codes and set -e in a nightly load',
    description:
      'The script runs extract | transform into orders.csv and then moves it to ready/. You choose the redirection, which stage fails, set -e and pipefail. Step through: the pipe, the redirections applied left to right, the exit codes, and whether the script runs mv. A failed stage can publish half a file, and 2>&1 after the redirect puts warnings into the file.',
  },
  'linux-redirect-order': {
    title: 'The order of two redirections',
    description:
      'The same two redirections in both orders. The shell applies them left to right, so fd 2 ends up in the file in one order and stays on the terminal in the other.',
  },
  'linux-exit-pipe': {
    title: 'Which exit code a pipeline reports',
    description:
      'A pipeline of zcat, grep and wc with matching rows, no matching row or a missing file. Without pipefail the status is that of wc; with pipefail it is the last failed stage.',
  },
  'linux-quoting': {
    title: 'What the command receives',
    description:
      'A variable holds a name with a space or a pattern. Written bare, in double quotes or in single quotes, the command gets different arguments.',
  },
  'linux-process-signals': {
    title: 'Signals, states and a lock file',
    description:
      'run.sh started load.py, which made a lock file. You stall the disk, send TERM or KILL, let run.sh wait, or end run.sh. A signal to a process in state D stays pending until the disk answers. Only a TERM handler removes the lock. An ended child is a zombie until its parent waits, and PID 1 adopts a child whose parent ends.',
  },
  'linux-fork-exec': {
    title: 'What the shell does to run one command',
    description:
      'The shell forks a copy, the copy execs ls with the same PID, ls exits and stays as a zombie until the shell waits.',
  },
  'linux-proc-states': {
    title: 'What each process state waits for',
    description: 'The states R, S, D, T and Z in ps output, with what moves a process out of each.',
  },
  'linux-orphan': {
    title: 'A child that outlives its parent',
    description: 'A sleeping child of run.sh. When run.sh exits, PID 1 adopts the child.',
  },
  'linux-memory-pressure': {
    title: 'Page cache, swap and the OOM killer',
    description:
      'A 16 GB server (example values) runs Postgres, an API and a loader. You read a big file into the page cache and let the loader grow by 4 GB at a time. The kernel uses free memory, then drops cache, then swaps, then kills the process with the highest score. You can turn swap off or protect Postgres with oom_score_adj, and both can change which process is killed. The order and the score are simplified.',
  },
  'linux-load-average': {
    title: 'Load average and CPU use',
    description:
      'On 4 cores, sliders set how many tasks want a CPU and how many wait in state D. Both count in the load; only the first use CPU.',
  },
  'linux-free-output': {
    title: 'free against available',
    description:
      'The output of free on a 32 GB server, before and after an application takes 8 GB more. The page cache gives up most of it.',
  },
  'linux-service-restart': {
    title: 'Restart policies and the start limit',
    description:
      'etl.service runs a loader that ends after 1 second (example). You choose Restart, how the loader ends and RestartSec. on-failure restarts after exit 1 or SIGKILL, not after exit 0 or SIGTERM; always restarts after every ending. Each start is counted in a 10 second window. With a short RestartSec the sixth start is refused and the unit stays failed. A start by hand works again after reset-failed, or once the window has passed.',
  },
  'linux-unit-order': {
    title: 'Requirement and order in a unit',
    description:
      'etl.service with neither line, with After= only, or with Requires= and After=. Only Requires= starts postgresql, and only After= makes etl wait for it.',
  },
  'linux-cron-env': {
    title: 'The same line in your shell and in cron',
    description:
      'Three lines that work in a bash shell and fail from cron: an unescaped percent sign, the bash word source, and a relative path.',
  },
  'linux-flock': {
    title: 'A lock after the job is killed',
    description:
      'A lock made by touching a file stays after kill -9 and blocks every later run. A flock lock ends with the process.',
  },
} satisfies Record<string, VisualEntry>

export type VisualId = keyof typeof registry

export const visualIds = Object.keys(registry) as VisualId[]

export function visualEntry(id: string): VisualEntry | undefined {
  return (registry as Record<string, VisualEntry>)[id]
}
