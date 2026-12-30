// The small views of the Python topic. Every result was produced with Python 3.14.11,
// pandas 3.1.2, Polars 2.2.0 and Postgres 17.12 on 2026-12-30.
import { row, table, type Case } from './model-parts'

export type Copying = 'name' | 'copy'
export function sharedList(how: Copying): Case {
  const shared = how === 'name'
  return {
    code: ['orders = [101, 102]', shared ? 'b = orders' : 'b = orders.copy()', 'b.append(103)'],
    tables: [
      table(
        'Lists in memory',
        ['Names', 'Content'],
        shared
          ? [row(['orders, b', '[101, 102, 103]'], 'new', 'changed')]
          : [row(['orders', '[101, 102]']), row(['b', '[101, 102, 103]'], 'new', 'changed')],
      ),
    ],
    note: shared
      ? 'There is one list with two names. A change through b is seen through orders.'
      : 'copy() makes a second list. orders stays as it was.',
  }
}

export type Start = 'run' | 'import' | 'unguarded'
export function mainGuard(start: Start): Case {
  const guarded = start !== 'unguarded'
  const loads = start !== 'import'
  return {
    code: [
      start === 'run' ? '$ python load_orders.py' : '>>> from load_orders import load',
      '# load_orders.py',
      'def load(day): ...',
      ...(guarded ? ['if __name__ == "__main__":', '    main()'] : ['main()']),
    ],
    tables: [
      table(
        'What happens',
        ['Step', 'Runs?'],
        [
          row(['load is defined', 'yes'], 'active', 'as wanted'),
          loads
            ? start === 'run'
              ? row(['the load starts', 'yes'], 'active', 'as wanted')
              : row(['the load starts', 'yes'], 'failed', 'not wanted')
            : row(['the load starts', 'no'], 'active', 'as wanted'),
        ],
      ),
    ],
    note: {
      run: 'You start the file itself, so __name__ is "__main__", and main() runs.',
      import: 'In an import, __name__ is "load_orders". Only the function is defined.',
      unguarded: 'Without the guard, the import runs main() as well. A test would start the load.',
    }[start],
  }
}

export type Place = 'class' | 'init'
export function classAttribute(place: Place): Case {
  const shared = place === 'class'
  return {
    code: [
      'class Loader:',
      ...(shared ? ['    errors = []'] : ['    def __init__(self):', '        self.errors = []']),
      'a, b = Loader(), Loader()',
      'a.errors.append("timeout")',
    ],
    tables: [
      table(
        'What each object sees',
        ['Object', 'errors'],
        [
          row(['a', "['timeout']"], 'active', 'its own error'),
          shared ? row(['b', "['timeout']"], 'failed', 'not its error') : row(['b', '[]']),
        ],
      ),
    ],
    note: shared
      ? 'The class body runs once and makes one list. Both objects use it.'
      : '__init__ runs for each object and makes a list each time.',
  }
}

export type Method = 'read' | 'describe' | 'close'
export function methodLookup(method: Method): Case {
  const own = method === 'read'
  const found = method !== 'close'
  return {
    code: [
      'class Source:',
      '    def read(self): ...',
      '    def describe(self): ...',
      'class ListSource(Source):',
      '    def read(self): ...',
      `ListSource().${method}()`,
    ],
    tables: [
      table(
        'Where Python looks',
        ['Class', `Has ${method}?`],
        [
          own ? row(['1. ListSource', 'yes'], 'active', 'used') : row(['1. ListSource', 'no']),
          own
            ? row(['2. Source', 'yes'], 'stale', 'not reached')
            : found
              ? row(['2. Source', 'yes'], 'active', 'used')
              : row(['2. Source', 'no']),
          found ? row(['3. object', '–'], 'stale', 'not reached') : row(['3. object', 'no']),
        ],
      ),
    ],
    note: {
      read: 'The class of the object comes first. Its own read replaces the one of Source.',
      describe:
        'ListSource has none, so the inherited one is used. It then calls the read of ListSource.',
      close: "No class has it: AttributeError: 'ListSource' object has no attribute 'close'.",
    }[method],
  }
}

export type Pair = 'right' | 'mojibake' | 'error' | 'bom'
export function encodingPairs(pair: Pair): Case {
  const [written, read] = {
    right: ['utf-8', 'utf-8'],
    mojibake: ['utf-8', 'latin-1'],
    error: ['latin-1', 'utf-8'],
    bom: ['utf-8-sig', 'utf-8'],
  }[pair] as [string, string]
  const bytes = {
    right: '4b c3 b6 6c 6e',
    mojibake: '4b c3 b6 6c 6e',
    error: '4b f6 6c 6e',
    bom: 'ef bb bf 4b c3 b6 6c 6e',
  }[pair]
  return {
    code: [`# written as ${written}: Köln`, 'open(path,', `     encoding="${read}").read()`],
    tables: [
      table(
        'From the file to the text',
        ['What', 'Value'],
        [
          row(['Bytes in the file', bytes]),
          {
            right: row(['Text you get', 'Köln'], 'active', 'right'),
            mojibake: row(['Text you get', 'KÃ¶ln'], 'failed', 'wrong, no error'),
            error: row(['Text you get', 'none'], 'failed', 'UnicodeDecodeError'),
            bom: row(['Text you get', '\\ufeffKöln'], 'failed', 'hidden mark, no error'),
          }[pair],
        ],
      ),
    ],
    note: {
      right: 'Two bytes, c3 b6, stand for ö. Writer and reader agree.',
      mojibake: 'Latin-1 takes each byte as a letter: c3 is Ã and b6 is ¶.',
      error: 'The byte f6 alone is not valid UTF-8. Python stops, and that is the better case.',
      bom: 'ef bb bf is the mark that Excel writes. Read the file with utf-8-sig to remove it.',
    }[pair],
  }
}

export type Splitter = 'split' | 'csv'
export function csvQuotes(how: Splitter): Case {
  const csv = how === 'csv'
  const values = csv ? ['7', 'Hue, VN', '0012', "''"] : ['7', '"Hue', ' VN"', '0012', "''"]
  return {
    code: ['line = \'7,"Hue, VN",0012,\'', csv ? 'next(csv.reader([line]))' : 'line.split(",")'],
    tables: [
      table(
        'Fields',
        ['Position', 'Value'],
        values.map((v, i) =>
          !csv && (i === 1 || i === 2) ? row([i + 1, v], 'failed', 'cut apart') : row([i + 1, v]),
        ),
      ),
    ],
    note: csv
      ? 'Four fields. The comma inside the quotes belongs to the value. All values are texts.'
      : 'Five fields. The city is cut in two, and all later columns move by one.',
  }
}

export type Holder = 'list' | 'generator'
export function usedGenerator(how: Holder): Case {
  const list = how === 'list'
  return {
    code: [
      list ? 'rows = [a for a in amounts]' : 'rows = (a for a in amounts)',
      'first = sum(rows)',
      'second = sum(rows)',
    ],
    tables: [
      table(
        'amounts are 10, 20 and 30',
        ['Call', 'Result'],
        [
          row(['first', 60], 'active', 'right'),
          list ? row(['second', 60], 'active', 'right') : row(['second', 0], 'failed', 'no error'),
        ],
      ),
    ],
    note: list
      ? 'A list keeps its items. You can read it as often as you like, and it needs the memory.'
      : 'The first sum takes all items out. The second one finds an empty generator.',
  }
}

export type Text = 'good' | 'bad'
export function tryOrder(text: Text): Case {
  const good = text === 'good'
  const step = (name: string, runs: boolean, what: string) =>
    runs ? row([name, what], 'active', 'runs') : row([name, '–'], 'stale', 'skipped')
  return {
    code: [
      'try:',
      `    value = float("${good ? '20.5' : 'n/a'}")`,
      'except ValueError as error:',
      '    raise ValueError() from error',
      'else:',
      '    return round(value, 2)',
      'finally:',
      '    print("checked")',
    ],
    tables: [
      table(
        'Parts, in this order',
        ['Part', 'Result'],
        [
          good
            ? row(['try', '20.5'], 'active', 'runs')
            : row(['try', 'ValueError'], 'failed', 'stops here'),
          step('except', !good, 'a clearer error'),
          step('else', good, 'returns 20.5'),
          step('finally', true, 'prints checked'),
        ],
      ),
    ],
    note: good
      ? 'No error: else runs and except does not. finally runs before the function returns.'
      : 'The error goes to except, which raises a clearer one. finally still runs.',
  }
}

export type Status = '200' | '404' | '429' | '503'
export function statusAction(status: Status): Case {
  const again = status === '429' || status === '503'
  return {
    code: [
      'r = session.get(url, timeout=30)',
      `# r.status_code is ${status}`,
      status === '200' ? 'data = r.json()' : 'r.raise_for_status()',
    ],
    tables: [
      table(
        'What to do',
        ['Question', 'Answer'],
        [
          row(['Is there data?', status === '200' ? 'yes' : 'no']),
          row(['Send it again?', again ? 'yes, later' : 'no']),
          row([
            'How long to wait?',
            { '200': '–', '404': '–', '429': 'see Retry-After', '503': '1, 2, 4 seconds' }[status],
          ]),
        ],
      ),
    ],
    note: {
      '200': 'It worked. Only now is the content what you expect.',
      '404': 'The address or the id is wrong, or the item was deleted. Repeating changes nothing.',
      '429': 'You ask too often. The server says when it is ready again.',
      '503': 'The server has a problem that often passes. Try a few times, with longer waits.',
    }[status],
  }
}

export type Value = 'ana' | 'obrien' | 'attack'
export function sqlValues(value: Value): Case {
  const text = { ana: 'ana', obrien: "O'Brien", attack: "x' OR '1'='1" }[value]
  return {
    code: [
      '# f-string:',
      '… WHERE customer =',
      `  '${text}'`,
      '# parameter:',
      '… WHERE customer = %s',
    ],
    tables: [
      table(
        "orders of ana, ben and O'Brien",
        ['Way', 'Rows'],
        [
          {
            ana: row(['f-string', '1'], 'active', 'right'),
            obrien: row(['f-string', '–'], 'failed', 'syntax error'),
            attack: row(['f-string', '3'], 'failed', 'all orders'),
          }[value],
          row(['parameter', value === 'attack' ? '0' : '1'], 'active', 'right'),
        ],
      ),
    ],
    note: {
      ana: 'With a harmless name both ways give the same. That is why the error stays unseen.',
      obrien: "The quote in O'Brien ends the text too early. The rest is no valid SQL.",
      attack: "The value changed the command: '1'='1' is true for every row.",
    }[value],
  }
}

export type Engine = 'pandas' | 'polars' | 'sql'
export function missingKeys(engine: Engine): Case {
  const pandas = engine === 'pandas'
  return {
    code: {
      pandas: ['orders.merge(customers,', '    on="customer", how="left")'],
      polars: ['orders.join(customers,', '    on="customer", how="left")'],
      sql: ['FROM orders LEFT JOIN customers', '  USING (customer)'],
    }[engine],
    tables: [
      table(
        'customers',
        ['customer', 'segment'],
        [row(['ana', 'VIP']), row(['(missing)', 'Unknown'])],
      ),
      table(
        'Result',
        ['order', 'customer', 'segment'],
        [
          row([1, 'ana', 'VIP']),
          pandas
            ? row([2, '(missing)', 'Unknown'], 'new', 'matched')
            : row([2, '(missing)', 'NULL'], 'stale', 'no match'),
        ],
      ),
    ],
    note: pandas
      ? 'pandas treats two missing keys as equal, so order 2 finds a partner.'
      : 'A missing key is equal to nothing, also not to another missing key.',
  }
}

export type Call = 'async' | 'blocking'
export function blockingCall(call: Call): Case {
  const waits = call === 'async'
  return {
    code: [
      'async def fetch(n):',
      waits ? '    await asyncio.sleep(1)' : '    time.sleep(1)',
      '    return n',
      'await asyncio.gather(',
      '    fetch(1), fetch(2), fetch(3))',
    ],
    tables: [
      table(
        'Three tasks of 1 second',
        ['Task', 'Starts', 'Ends'],
        [1, 2, 3].map((n) => row(waits ? [n, '0 s', '1 s'] : [n, `${n - 1} s`, `${n} s`])),
      ),
    ],
    note: waits
      ? 'At await each task hands over. All three wait at the same time: 1 second in all.'
      : 'time.sleep never hands over. The other tasks cannot start: 3 seconds in all.',
  }
}

export type Runs = '1' | '2' | '3'
export function runAgain(runs: Runs): Case {
  const n = Number(runs)
  return {
    code: [
      '# append',
      'open("orders.csv", "a")',
      '# replace',
      'os.replace(tmp, target_of_the_day)',
    ],
    tables: [
      table(
        `100 orders, job started ${n === 1 ? 'once' : `${n} times`}`,
        ['Way', 'Rows'],
        [
          n === 1
            ? row(['append', 100], 'active', 'right')
            : row(['append', 100 * n], 'failed', 'counted again'),
          row(['replace the day', 100], 'active', 'right'),
        ],
      ),
    ],
    note:
      n === 1
        ? 'After one run you cannot see the difference. Start the job again.'
        : 'Append adds the same orders each time. Replace gives the same day each time.',
  }
}
