/**
 * Empirical content-quality checks only. This module does not validate document
 * structure; the tenant does that on write.
 */
const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
export const KINDS = ['playbook', 'schema', 'asset', 'sensor'];
const DECLARATIONS = ['type', '$ref', 'anyOf', 'oneOf', 'allOf', 'enum', 'const'];
const DESCRIPTION_MAX_BYTES = 255;
const TITLE_MAX_CHARS = 50;

export function isMaskedValue(value) {
  return typeof value === 'string' && ['<redacted>', '<masked>'].includes(value.trim().toLowerCase());
}

export function variantForKind(kind, doc) {
  return kind === 'asset' && isObject(doc) && has(doc, 'completionStatus') && has(doc, 'paramCompletion')
    ? 'asset-with-completion' : kind;
}

export function classifyJsonSchema(jsonSchema) {
  let body = jsonSchema;
  if (body == null) return { ok: false, kind: 'null-body', brokenProps: [] };
  if (typeof body === 'string') {
    try { body = JSON.parse(body); }
    catch { return { ok: false, kind: 'unparseable-body', brokenProps: [] }; }
  }
  if (!isObject(body)) return { ok: false, kind: 'non-object-body', brokenProps: [] };
  if (body.type === 'object') {
    if (!has(body, 'properties')) return { ok: false, kind: 'empty-object-schema', brokenProps: [] };
    if (!isObject(body.properties)) return { ok: false, kind: 'null-properties', brokenProps: [] };
    const brokenProps = Object.entries(body.properties)
      .filter(([, def]) => !isMaskedValue(def) && (!isObject(def) || !DECLARATIONS.some((key) => def[key] !== undefined)))
      .map(([name]) => name);
    if (brokenProps.length) return { ok: false, kind: 'broken-schema-prop', brokenProps };
  }
  return { ok: true, kind: 'ok', brokenProps: [] };
}

function anySensitive(node) {
  if (!isObject(node)) return false;
  if (node.isSensitive === true) return true;
  for (const key of ['properties', 'patternProperties']) {
    if (isObject(node[key]) && Object.values(node[key]).some(anySensitive)) return true;
  }
  return Array.isArray(node.items)
    ? node.items.some(anySensitive)
    : anySensitive(node.items) || anySensitive(node.additionalProperties);
}

function maskedFindings(value, path, out) {
  if (isMaskedValue(value)) {
    out.push({ level: 'warn', code: 'masked-schema-unproven', path,
      message: `${path} is masked; its schema structure is unproven`, layer: 'masked-values' });
    return;
  }
  if (Array.isArray(value)) value.forEach((item, index) => maskedFindings(item, `${path}/${index}`, out));
  else if (isObject(value)) {
    for (const key of ['properties', 'patternProperties', 'definitions']) {
      if (isObject(value[key])) {
        for (const [name, node] of Object.entries(value[key])) maskedFindings(node, `${path}/${key}/${name}`, out);
      }
    }
    for (const key of ['items', 'additionalProperties', 'additionalItems', 'propertyNames', 'not', 'contains', 'if', 'then', 'else', 'anyOf', 'oneOf', 'allOf']) {
      if (has(value, key)) maskedFindings(value[key], `${path}/${key}`, out);
    }
  }
}

function schemaBodyFindings(jsonSchema, path, out) {
  maskedFindings(jsonSchema, path, out);
  if (isMaskedValue(jsonSchema)) return;
  const result = classifyJsonSchema(jsonSchema);
  if (!result.ok) out.push({ level: 'error', code: result.kind, path,
    message: `jsonSchema ${result.kind}${result.brokenProps.length ? `: ${result.brokenProps.join(', ')}` : ''}`,
    brokenProps: result.brokenProps, layer: 'schema-body' });
  let body = jsonSchema;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { return; } }
  const headers = body?.properties?.headers;
  if (isObject(headers) && headers.type !== 'array' && anySensitive(headers)) {
    out.push({ level: headers.type === undefined ? 'error' : 'warn',
      code: 'schema-sensitive-header-ignored', path: `${path}/properties/headers`,
      message: 'Set the sensitive HTTP headers schema to type "array".', layer: 'sensitive-headers' });
  }
}

/** The playbook/2 body inside a GET envelope, a PUT body (`playbookSrc` as JSON) or a bare document. */
function playbookBody(doc) {
  if (isObject(doc.playbook)) return { body: doc.playbook, path: '/playbook' };
  if (isObject(doc.playbookSrc)) return { body: doc.playbookSrc, path: '/playbookSrc' };
  if (typeof doc.playbookSrc === 'string') {
    try {
      const parsed = JSON.parse(doc.playbookSrc);
      if (isObject(parsed)) return { body: parsed, path: '/playbookSrc' };
    } catch { return { body: null, path: '/playbookSrc', yaml: true }; }
  }
  if (doc.schema === 'playbook/2' || isObject(doc.actions)) return { body: doc, path: '' };
  return { body: null, path: '' };
}

function nodeFindings(node, path, out, isRoot) {
  const bytes = typeof node.description === 'string' ? new TextEncoder().encode(node.description).length : 0;
  if (bytes > DESCRIPTION_MAX_BYTES) out.push({ level: 'error', code: 'description-too-long',
    path: `${path}/description`, message: `description is ${bytes} UTF-8 bytes; the cap is ${DESCRIPTION_MAX_BYTES}`,
    layer: 'playbook-limits' });
  if (isRoot && typeof node.title === 'string' && [...node.title].length > TITLE_MAX_CHARS) out.push({ level: 'error',
    code: 'title-too-long', path: `${path}/title`,
    message: `title is ${[...node.title].length} characters; the cap is ${TITLE_MAX_CHARS}`, layer: 'playbook-limits' });
  if (has(node, 'pool') && typeof node.pool !== 'string') out.push({ level: 'error', code: 'pool-not-string',
    path: `${path}/pool`, message: 'pool must be a string ("" or a pool name), never null', layer: 'playbook-limits' });
  if (isObject(node.actions)) {
    for (const [name, action] of Object.entries(node.actions)) {
      if (isObject(action)) nodeFindings(action, `${path}/actions/${name}`, out, false);
    }
  }
}

function playbookFindings(doc, findings, layers) {
  const { body, path, yaml } = playbookBody(doc);
  if (body) {
    layers.push('playbook-limits');
    nodeFindings(body, path, findings, true);
  } else if (yaml) {
    findings.push({ level: 'warn', code: 'playbook-src-not-json', path: '/playbookSrc',
      message: 'playbookSrc is not JSON, so description, title and pool limits were not checked', layer: 'playbook-limits' });
  }
  const schemas = doc.dependencies?.schemas;
  if (Array.isArray(schemas) && schemas.length) {
    layers.push('schema-body', 'sensitive-headers', 'masked-values');
    schemas.forEach((entry, index) => {
      const at = `/dependencies/schemas/${index}/jsonSchema`;
      if (isObject(entry?.jsonSchema)) findings.push({ level: 'error', code: 'json-schema-not-string', path: at,
        message: 'dependencies.schemas[].jsonSchema must be a JSON string on the PUT, not an object', layer: 'schema-body' });
      schemaBodyFindings(entry?.jsonSchema, at, findings);
    });
  }
}

function sensorFindings(doc, findings, layers) {
  layers.push('sensor-identity');
  if (!(typeof doc.sensor?.name === 'string' && doc.sensor.name)) findings.push({ level: 'error', code: 'sensor-type-missing',
    path: '/sensor/name', message: 'sensor.name (the type, such as custom_webhook or flow_event) is missing', layer: 'sensor-identity' });
  if (!(typeof doc.meta?.name === 'string' && doc.meta.name)) findings.push({ level: 'error', code: 'sensor-name-missing',
    path: '/meta/name', message: 'meta.name is missing; flows bind the sensor by this string', layer: 'sensor-identity' });
  if (doc.meta?.sharingUid !== undefined) findings.push({ level: 'info', code: 'sensor-sharing-uid-present',
    path: '/meta/sharingUid', message: 'Remove meta.sharingUid before a POST create; the server mints it. Expected on a read-back.',
    layer: 'sensor-identity' });
  if (doc.sensor?.name === 'custom_webhook') {
    layers.push('webhook-auth');
    const inputs = doc.meta?.inputs;
    if (!isObject(inputs) || !Object.keys(inputs).length) findings.push({ level: 'warn', code: 'webhook-no-auth',
      path: '/meta/inputs', message: 'No webhook authentication: anyone with the URL can post. Configure basic or sharedSecret.',
      layer: 'webhook-auth' });
  }
}

export function checkContent(kind, doc) {
  if (!KINDS.includes(kind)) throw new Error(`kind must be one of ${KINDS.join(', ')}`);
  const findings = [];
  const layers = [];
  if (kind === 'schema' && isObject(doc)) {
    layers.push('schema-body', 'sensitive-headers', 'masked-values');
    schemaBodyFindings(doc.jsonSchema, '/jsonSchema', findings);
  }
  if (kind === 'playbook' && isObject(doc)) playbookFindings(doc, findings, layers);
  if (kind === 'sensor' && isObject(doc)) sensorFindings(doc, findings, layers);
  if (kind === 'asset' && isObject(doc)) {
    layers.push('masked-values');
    for (const key of ['paramSchema', 'testParamSchema']) {
      if (has(doc, key)) maskedFindings(doc[key], `/${key}`, findings);
    }
    if (isObject(doc.paramCompletion)) {
      for (const [key, value] of Object.entries(doc.paramCompletion)) {
        if (isMaskedValue(value)) findings.push({ level: 'warn', code: 'masked-completion-unproven',
          path: `/paramCompletion/${key}`, message: 'Masked completion state is unproven.', layer: 'masked-values' });
      }
    }
  }
  return { ok: !findings.some((finding) => finding.level === 'error'), kind,
    variant: variantForKind(kind, doc), layers: [...new Set(layers)], findings };
}
