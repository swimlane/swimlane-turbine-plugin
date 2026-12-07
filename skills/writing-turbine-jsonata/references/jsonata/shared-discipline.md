# JSONata discipline

The rules every skill that writes JSONata follows: validate and assert, force arrays, guard nulls, comments, formatting.
Other skills point here by skill name (writing-turbine-jsonata).

## Validate and assert the value before you deploy

A clean parse is not proof of the right answer. Never ship or PUT an expression you have not run and asserted.

- Standard JSONata: install `jsonata`, then evaluate and print the value.
  You can also use https://try.jsonata.org.

```bash
mkdir -p /tmp/jsonata-check && cd /tmp/jsonata-check && npm install jsonata
node -e "require('/tmp/jsonata-check/node_modules/jsonata')('<EXPR>').evaluate(<INPUT>).then(v => console.log(JSON.stringify(v)))"
```

- Turbine functions (`$array*`, `$date*`, `$numeric*`, `$object*`, `$regex*`, `$string*`, `$value*`, `$dynamic*`):
  plain jsonata does not have them. For a quick offline check, use the public `@swimlane/turbine-transformations` package.
  It bundles an older jsonata than Turbine, so treat a pass as a first check, and confirm in the Swimlane JSONata Playground
  or with an in-tenant run (read the job result). Say which path you used.

```bash
cd /tmp/jsonata-check && npm install @swimlane/turbine-transformations fanger
node -e "const {JSONataEvaluator} = require('/tmp/jsonata-check/node_modules/@swimlane/turbine-transformations'); new JSONataEvaluator().evaluate({input: {expression: '<EXPR>', data: <INPUT>}}).then(v => console.log(JSON.stringify(v)))"
```

- `evaluate` returns a Promise. Await it, or every assertion reads a pending Promise instead of the value.
- Pass the transform's `data` object as the input (the first argument), not as bindings.
- Test with representative data from your tenant, not toy input.
  Cover one item and several items, and null, absent, real, whitespace-only and empty values where they apply.

## Force an array when the consumer needs one

`$map` and `path.{ … }` return a bare value, not a one-item array, when only one item matches.
A consumer that expects an array (a playbook loop's `each`, for example) then fails on the one-item case only.

- Wrap the final mapping in `[ … ]`: `[ payloads.{ "url": u, "body": b } ]`.
  This wraps a single value and leaves a multi-item result flat (no double nesting).
- Check `Array.isArray(out)` for both the one-item and the several-item case.
- Do not choose between two arrays with `[a, b]`: the constructor flattens both into one list, so `[a, b][0]` is the first item of `a`.
  Use `$exists(a) and a != null ? a : b`.

## `null` is a value: guard it explicitly

`$exists(null)` is true (only a missing value is false), and `$string(null)` is the text `"null"`.
So `$exists(x) ? $string(x) : ""` turns a JSON `null` into `"null"`.
Optional form fields often arrive present with the value `null`, so test that case explicitly.

Use either guard:

```jsonata
( $raw := path.to.field; $exists($raw) ? ($raw = null ? "" : $trim($string($raw))) : "" )
```

```jsonata
( $raw := path.to.field; $type($raw) = "string" ? $trim($raw) : "" )
```

The first keeps numbers (as text); the second keeps strings only. `$type` is a standard builtin on Turbine's engine.

## Comments

JSONata comments are only `/* … */`; there is no `//` comment.
A stray `//` fails as a regex error (`Empty regular expressions are not allowed` or `No terminating / in regular expression`).

- In Turbine, keep each comment on one line. A comment that spans lines breaks the expression in Turbine, even though jsonata-js accepts it.
  Single-line comments run in a transform's `inputs.expression` and are house style.
  If a particular field rejects even a single-line comment, strip comments there.
- Portable targets (no Turbine) accept multi-line comments.
- A `*/` inside a comment ends it early (a cron `*/30` in the text, for example), and the rest parses as code.
- Comments complement clear `$variable` and block names; they do not replace them.

## Formatting (house style)

- Give transform blocks friendly names, never `block_N`. The block name is also the `result` key downstream.
- If you open `( … )`, lay the expression out on several lines with single-line comments.
  Do not wrap a one-liner in parentheses.
