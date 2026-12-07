# Turbine custom JSONata functions

Generated from the public npm package `@swimlane/turbine-transformations` (MIT).
Turbine may ship a newer build of these functions,
so if a call fails, re-check its signature in the Swimlane JSONata Playground or with an in-tenant run.

Contents: How the names work, Array, Date/time, Numeric, Object, RegEx, String, Value, Dynamic, Allowed option values.

## How the names work

The package exposes each function to JSONata as `$<namespace><Name>` (for example `date.adjust` becomes `$dateAdjust`).
A `?` marks an optional argument.
Anything not in these tables is not a Turbine function; standard builtins are in [standard-jsonata.md](standard-jsonata.md).

## Array

| Usage | Description |
|-------|-------------|
| `$arrayAvg(arr)` | Average the values of an array of numbers. |
| `$arrayAvgBy(arr, path)` | Average a plucked property of the objects in an array. |
| `$arrayCountIf(arr, value)` | Count the items equal to a value. |
| `$arrayCountIfBy(arr, path, value)` | Count the objects whose plucked property equals a value. |
| `$arrayDiffBasic(first, second, diffType)` | Difference between two arrays; `diffType` is listed below. |
| `$arrayFilter(arr, filterValue?)` | Keep values that match a regex, a specific value, or are non-null. |
| `$arrayFilterBy(arr, path, filterValue?)` | Keep objects whose plucked property matches a regex, a value, or is non-null. |
| `$arrayFlatten(arr)` | Flatten nested arrays into one array. |
| `$arrayForce(value)` | Wrap a value in an array if it is not one already. |
| `$arrayGetAt(arr, index)` | Item at an index. |
| `$arrayMax(arr)` | Maximum of an array of numbers. |
| `$arrayMaxBy(arr, path)` | Maximum of a plucked property. |
| `$arrayMean(arr)` | Mean of an array of numbers. |
| `$arrayMeanBy(arr, path)` | Mean of a plucked property. |
| `$arrayMin(arr)` | Minimum of an array of numbers. |
| `$arrayMinBy(arr, path)` | Minimum of a plucked property. |
| `$arrayPluckBy(arr, path)` | Values of a (nested) property from each object; returns an array even for one item. |
| `$arrayPrepend(value, prependValue)` | Array of `prependValue` item(s) followed by `value` item(s). |
| `$arrayReduce(arr, operation)` | Reduce a numeric array; `operation` is listed below. |
| `$arrayReduceBy(arr, operation, path)` | Reduce a plucked property. |
| `$arrayRemoveDuplicates(arr)` | Remove duplicate items. |
| `$arrayRemoveItem(arr, item)` | Remove every instance of an item. |
| `$arraySlice(arr, start, end)` | Items from `start` up to, not including, `end`. |
| `$arraySort(arr, direction?, localeLanguage?)` | Sort strings or numbers. |
| `$arraySortBy(arr, path, direction?, localeLanguage?)` | Sort objects by a plucked property. |
| `$arraySum(arr)` | Sum an array of numbers. |
| `$arraySumBy(arr, path)` | Sum a plucked property. |

`path` is a JSONata path relative to each object (for example `"p.v"`).

## Date/time

| Usage | Description |
|-------|-------------|
| `$dateAdjust(timestamp, amount, amountUnit)` | Add (or, with a negative amount, subtract) time from an ISO-8601 date/time or Unix epoch. |
| `$dateAdjustBasic(timestamp, operation, amount, amountUnit)` | Same, with `operation` `"Adding"` or `"Subtracting"`. |
| `$dateAppendTimeZone(timestamp, timeZoneOrOffset?)` | Set or overwrite the zone or offset without shifting the clock time. |
| `$dateConvert(timestamp, outputFormat, outputFormatString?)` | Convert to ISO-8601, a custom format, or a Unix epoch. |
| `$dateFromEpoch(epoch, unit)` | Unix epoch in the given unit to ISO-8601. |
| `$dateParse(timestamp, inputFormat?, inputFormatString?, inputTimeZoneOrOffset?)` | Parse a date/time to ISO-8601. |
| `$dateParseBasic(dateSource, timestamp?, inputFormat?, inputFormatString?, inputTimeZoneOrOffset?)` | Same, with `dateSource` `"Playbook Data"` or `"Current Time"`. |
| `$dateSetTimeZone(timestamp, timeZoneOrOffset)` | Move an ISO-8601 date/time into another zone, shifting the clock time. |
| `$dateToISODate(timestamp)` | ISO-8601 date part only. |
| `$dateToISOTime(timestamp)` | ISO-8601 time part only. |

Custom format strings use Luxon tokens (for example `"yyyy-LL-dd"`).
Pass the time zone explicitly rather than relying on the engine default.

## Numeric

| Usage | Description |
|-------|-------------|
| `$numericAbs(num)` | Absolute value. |
| `$numericAdjustBasic(firstOperand, operation, secondOperand)` | Add, subtract, multiply, divide or modulo; `operation` is listed below. |
| `$numericCeil(num, precision?)` | Round up, optionally to a precision. |
| `$numericFloor(num, precision?)` | Round down, optionally to a precision. |
| `$numericGreaterThan(firstNumber, secondNumber)` | `first > second`. |
| `$numericGreaterThanOrEqual(firstNumber, secondNumber)` | `first >= second`. |
| `$numericInRange(number, start, end)` | `start <= number < end`. |
| `$numericLessThan(firstNumber, secondNumber)` | `first < second`. |
| `$numericLessThanOrEqual(firstNumber, secondNumber)` | `first <= second`. |
| `$numericRandom(lower, upper, floating?)` | Random number between inclusive bounds. |
| `$numericRandomBasic(lower, upper, floating?)` | Same, with `floating` as `"Yes"` or `"No"`. |
| `$numericRound(num, precision?)` | Round, optionally to a precision. |

Numeric helpers accept numbers or numeric strings and throw on anything else.

## Object

| Usage | Description |
|-------|-------------|
| `$objectDeepFlatten(source)` | Flatten nested keys into dotted keys. |
| `$objectDeepMerge(source, target)` | Deep-merge two objects. |
| `$objectHasBy(value, path)` | Whether a (nested) property exists. |
| `$objectIsEqual(value, compareValue)` | Deep equality. |
| `$objectKeys(source)` | Keys of an object. |
| `$objectPick(value, properties)` | Object with only the named properties (string or array). |
| `$objectPluckBy(value, path)` | Value of a (nested) property. |
| `$objectRemove(source, property)` | Object without a property. |
| `$objectStringify(source)` | Object as a JSON string. |
| `$objectValues(source)` | Values of an object. |

## RegEx

| Usage | Description |
|-------|-------------|
| `$regexContains(text, pattern, flags?)` | Whether the pattern occurs at least once. |
| `$regexMatches(text, pattern, flags?, type?, limit?)` | Array of matches (or capture groups when `type` is `"Group"`). |
| `$regexMatchOne(text, pattern, flags?, type?)` | First match (or its groups). |
| `$regexReplace(text, pattern, flags?, replacement?, limit?)` | Replace matches. Note the argument order: flags come before the replacement. |
| `$regexSplit(text, pattern, flags?, limit?)` | Split on matches. |

`pattern` is a string without slashes, and `flags` accepts `i` and `m` only.
The helper places the pattern inside a JSONata regex literal, so escape a `/` in the pattern as `\\/` in the JSONata string,
and a `g` flag fails to parse.

## String

| Usage | Description |
|-------|-------------|
| `$stringBase64Decode(text, outputEncoding?)` | Decode from base64. |
| `$stringBase64Encode(text, textEncoding?)` | Encode to base64. |
| `$stringCamelCase(source)` | Convert to camelCase. |
| `$stringCapitalize(source)` | First character upper case, the rest lower case. |
| `$stringContainsBasic(text, search, caseSensitivity?)` | Whether a search term occurs. |
| `$stringDefang(text)` | Make indicators unclickable (`http://a.com` becomes `hxxp://a[.]com`). |
| `$stringEndsWith(source, target)` | Whether a string ends with another. |
| `$stringEvalExpression(expr, data?)` | Evaluate a string of JSON or JSONata against `data`. Turbine functions are not available inside it. |
| `$stringHash(source, algorithm)` | Hash a string; `algorithm` is listed below. |
| `$stringJsonParse(text)` | Parse a JSON string. |
| `$stringLevenshteinDistance(source, target)` | Edit distance between two strings. |
| `$stringMatchBasic(text, search, caseSensitivity?)` | Array of indices where a search term occurs. |
| `$stringPad(source, length, chars?)` | Pad both sides to a length. |
| `$stringPadEnd(source, length, chars?)` | Pad the right side to a length. |
| `$stringPadStart(source, length, chars?)` | Pad the left side to a length. |
| `$stringRefang(text)` | Undo defanging. |
| `$stringRepeat(source, repeatNumber)` | Repeat a string N times. |
| `$stringReplaceBasic(text, search, caseSensitivity?, replacement?)` | Replace every occurrence of a search term. |
| `$stringSplit(text, delimiter)` | Split on a literal delimiter. |
| `$stringStartsWith(source, target)` | Whether a string starts with another. |
| `$stringStrip(source)` | Trim whitespace from both ends only (unlike `$trim`, inner spacing is kept). |
| `$stringUrlDecode(text)` | URL-decode. |
| `$stringUrlEncode(text)` | URL-encode. |
| `$stringUuidv4()` | New v4 UUID. |

## Value

| Usage | Description |
|-------|-------------|
| `$valueFromCsv(csv, headersIncluded?)` | Parse CSV. |
| `$valueFromCsvBasic(csv, headersIncluded?)` | Same, with `headersIncluded` as `"Yes"` or `"No"`. |
| `$valueFromXml(xml)` | Parse XML. |
| `$valueFromYaml(yaml)` | Parse YAML. |
| `$valueIsArray(value)` | Whether a value is an array. |
| `$valueIsBlank(value)` | True for an empty or whitespace-only string, empty array or object, or any falsy value (`null`, `0`, `false`). |
| `$valueIsEmpty(value)` | Same as `$valueIsBlank`, except booleans are never empty. |
| `$valueIsNullOrUndefined(value)` | Whether a value is null or undefined. |
| `$valueIsObject(value)` | Whether a value is an object. |
| `$valueIsString(value)` | Whether a value is a string. |
| `$valueToCsv(value)` | Serialize an array of objects to CSV. |
| `$valueToXml(value)` | Serialize to XML. |
| `$valueToYaml(value)` | Serialize to YAML. |

## Dynamic

| Usage | Description |
|-------|-------------|
| `$dynamicIsBlank(value)` | Same as `$valueIsBlank` (older name). |
| `$dynamicIsEmpty(value)` | Same as `$valueIsEmpty` (older name). |

## Allowed option values

| Argument | Values |
|----------|--------|
| `direction` | `"asc"`, `"desc"`, `"Ascending"`, `"Descending"` |
| `operation` (array reduce) | `"sum"`, `"avg"`, `"min"`, `"max"`, or `"Summing"`, `"Averaging"`, `"Finding the Minimum"`, `"Finding the Maximum"` |
| `diffType` | `"Unique Items From First Array"`, `"Unique Items From Second Array"`, `"Unique Items From Both Arrays"` |
| `amountUnit`, epoch `unit` | `ms`, `s`, `min`, `hr`, `d`, `wk`, `mo`, `yr` and their long forms (`day`, `days`, …); epoch units also take `"Unix (milliseconds)"`, `"Unix (seconds)"` |
| `inputFormat`, `outputFormat` | `"ISO-8601"`, `"Unix (milliseconds)"`, `"Unix (seconds)"`, `"SQL"`, `"Custom"` (then pass a format string) |
| `operation` (numeric) | `"Adding"`, `"Subtracting"`, `"Multiplying By"`, `"Dividing By"`, `"Computing the Modulo With"` |
| `type` (regex) | `"Match"` (default) or `"Group"` |
| `caseSensitivity` | `"Case Sensitivity"`, `"No Case Sensitivity"` |
| encodings | `ascii`, `base64`, `base64url`, `binary`, `hex`, `latin1`, `utf16le`, `utf8` (or `"UTF-8"`, `"Base64 URL"`, …) |
| `algorithm` (hash) | `md5`, `sha1`, `sha224`, `sha256`, `sha384`, `sha512`, `sha3-224`, `sha3-256`, `sha3-384`, `sha3-512` (or `"SHA-2 256"`, …) |
