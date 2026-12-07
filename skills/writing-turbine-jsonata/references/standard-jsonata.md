# Standard (portable) JSONata

A short summary, in our own words, of the standard JSONata language and function library.
JSONata is an open-source project (MIT License); the full documentation is at https://docs.jsonata.org.
Read the docs page for any feature you rely on beyond what is here.

Contents: Engines, Function library, Semantics worth knowing, Regex, Pitfalls.

## Engines

- jsonata-js (the npm `jsonata` package) and try.jsonata.org run standard JSONata only.
- Turbine runs jsonata 2.x with the Turbine functions added ([turbine-reference.md](turbine-reference.md)).
- The pitfalls below apply to jsonata-js and Turbine alike.

## Function library

If a name is not in this list or in turbine-reference.md, it is not a builtin on either engine.

| Category | Functions |
|----------|-----------|
| String | `$string`, `$length`, `$substring`, `$substringBefore`, `$substringAfter`, `$uppercase`, `$lowercase`, `$trim`, `$pad`, `$contains`, `$split`, `$join`, `$match`, `$replace`, `$eval`, `$base64encode`, `$base64decode`, `$encodeUrlComponent`, `$encodeUrl`, `$decodeUrlComponent`, `$decodeUrl` |
| Numeric | `$number`, `$abs`, `$floor`, `$ceil`, `$round`, `$power`, `$sqrt`, `$random`, `$formatNumber`, `$formatBase`, `$formatInteger`, `$parseInteger` |
| Aggregation | `$sum`, `$max`, `$min`, `$average` |
| Boolean | `$boolean`, `$not`, `$exists` |
| Array | `$count`, `$append`, `$sort`, `$reverse`, `$shuffle`, `$distinct`, `$zip` |
| Object | `$keys`, `$lookup`, `$spread`, `$merge`, `$sift`, `$each`, `$error`, `$assert`, `$type` |
| Date/time | `$now`, `$millis`, `$fromMillis`, `$toMillis` |
| Higher-order | `$map`, `$filter`, `$single`, `$reduce` |

Prefer the builtin when a Turbine helper does the same job and takes the same input,
for example `$sum(numbers)` rather than `$arraySum(numbers)`.

## Semantics worth knowing

- Results are sequences: no match is `undefined`, one match is the bare value, several are an array.
  Force an array when a consumer needs one ([jsonata/shared-discipline.md](jsonata/shared-discipline.md)).
- A missing path is `undefined`, not `null`, and an object constructor drops keys whose value is `undefined`.
- On the right of `.`, `$` is the current item; `$$` is the root input.
- `obj[expr]` is a filter, not a key lookup. Use `$lookup(obj, $key)` for a dynamic key.
- Filters bind tighter than path steps: `a.b[0]` takes the first `b` of each `a`; `(a.b)[0]` takes the first overall.
- `not` is the function `$not(x)`, not an operator.
- `#$i` binds the position and `@$v` binds the context inside a path.
- `$name := value` works inside a `( … )` block. A lambda body with more than one statement needs its own parentheses:
  `function($x) {( $a := $x * 2; $a + 1 )}`.

## Regex

- Write regex literals as `/pattern/flags`. The only flags are `i` and `m`.
- A `g` flag is a parse error (`Expected ")", got "g"`). You do not need it: `$match` returns every match.
- Inline modifiers such as `(?i)` are rejected (`Invalid group`). Use `/pattern/i`.
- Escape a `/` inside the pattern as `\/`. For a fixed substring, `$contains($s, "multipart/")` is simpler.
- A `)` inside a character class breaks the literal scanner (`No terminating / in regular expression`).
  Use alternation instead: `/^(\d+\.|\d+\)|-)\s/` rather than `/^(\d+[.)]|-)\s/`.

## Pitfalls

| What goes wrong | What to do |
|-----------------|------------|
| `$match` with no hits returns `undefined`, and `$reduce(undefined, fn, init)` returns `undefined`, not `init`. | Wrap the match, `[$match(…)]`, which gives `[]` on a miss; or skip the reduce when `$count` is 0. |
| Assigning to a builtin name (`$type := …`) shadows the function; a later `$type(x)` throws `T1006 Attempted to invoke a non-function`. | Never name a variable after a builtin (`$type`, `$exists`, `$string`, `$lookup`, `$count`). |
| An open-ended slice `$arr[[1..]]` is a syntax error (`S0211`). | Give both ends, `$arr[[1..$count($arr)-1]]`, or use the position: `$arr#$i[$i > 0]`. |
| `$trim` also collapses inner whitespace, so multi-line text becomes one line. | Strip only the ends: `$replace($s, /^\s+|\s+$/, "")`. Keep `$trim` for single-line values. |
| `{"dev": a, "prod": b}[$env]` returns the whole object (the string is a truthy filter). | `$lookup({"dev": a, "prod": b}, $env)`. |
