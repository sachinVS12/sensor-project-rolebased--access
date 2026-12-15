// Shared pieces of the models: row <-> object conversion and the small INSERT / UPDATE builders.
const { query: defaultQuery } = require("../config/db");

const camel = (s) => s.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
const snake = (s) => s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const quote = (col) => `"${snake(col)}"`;

// A database row as the API has always shown it: camelCase fields, and the id as the string "_id".
function toDoc(row) {
  if (!row) return null;
  const doc = {};
  for (const [k, v] of Object.entries(row)) {
    if (k === "id") doc._id = String(v);
    else doc[camel(k)] = v;
  }
  return doc;
}
const toDocs = (result) => result.rows.map(toDoc);

// PostgreSQL error 23505 = a UNIQUE column already has that value (device name / DevEUI / gateway EUI ...)
const isUniqueViolation = (err) => !!err && err.code === "23505";

// Table helper. columns = the fields (camelCase) a caller may write; json = those stored as jsonb;
// timestamps = the table has updated_at, which is refreshed on every update.
// Column names always come from this fixed list, values always go through $n parameters.
function defineTable(name, { columns, json = [], timestamps = false, idType = "uuid" }) {
  const allowed = new Set(columns);
  const jsonSet = new Set(json);
  const value = (key, v) => (jsonSet.has(key) && v !== null && v !== undefined ? JSON.stringify(v) : v);
  const slot = (key, i) => (jsonSet.has(key) ? `$${i}::jsonb` : `$${i}`);
  const pick = (fields) => {
    const keys = Object.keys(fields).filter((k) => fields[k] !== undefined);
    const bad = keys.find((k) => !allowed.has(k));
    if (bad) throw new Error(`${name}: unknown field "${bad}"`);
    return keys;
  };

  // INSERT one row (undefined fields use the column default); returns the saved row
  async function insert(fields, q = defaultQuery) {
    const keys = pick(fields);
    const sql = keys.length
      ? `INSERT INTO ${name} (${keys.map(quote).join(", ")}) VALUES (${keys.map((k, i) => slot(k, i + 1)).join(", ")}) RETURNING *`
      : `INSERT INTO ${name} DEFAULT VALUES RETURNING *`;
    return toDoc((await q(sql, keys.map((k) => value(k, fields[k])))).rows[0]);
  }

  // INSERT many rows in one statement. Every row must have the same fields as the first one (fields the first row leaves out are not written).
  // returning = false: nothing is read back (faster for big imports); the result is then the number of rows inserted.
  async function insertMany(list, q = defaultQuery, returning = true) {
    if (!list.length) return returning ? [] : 0;
    const keys = pick(list[0]);
    const params = [];
    const tuples = list.map((row) => `(${keys.map((k) => { params.push(value(k, row[k])); return slot(k, params.length); }).join(", ")})`);
    const sql = `INSERT INTO ${name} (${keys.map(quote).join(", ")}) VALUES ${tuples.join(", ")}${returning ? " RETURNING *" : ""}`;
    const res = await q(sql, params);
    return returning ? toDocs(res) : res.rowCount;
  }

  // UPDATE the row with this id; returns the new row, or null when there is none
  async function update(id, fields, q = defaultQuery) {
    const keys = pick(fields);
    const sets = keys.map((k, i) => `${quote(k)} = ${slot(k, i + 1)}`);
    if (timestamps) sets.push("updated_at = now()");
    if (!sets.length) return findById(id, q);
    const sql = `UPDATE ${name} SET ${sets.join(", ")} WHERE id = $${keys.length + 1}::${idType} RETURNING *`;
    return toDoc((await q(sql, [...keys.map((k) => value(k, fields[k])), id])).rows[0]);
  }

  // INSERT, or UPDATE the row that already has this value in its unique column (conflictKey)
  async function upsert(conflictKey, fields, q = defaultQuery) {
    const keys = pick(fields);
    if (!keys.includes(conflictKey)) throw new Error(`${name}: upsert needs "${conflictKey}"`);
    const rest = keys.filter((k) => k !== conflictKey);
    const sets = rest.map((k) => `${quote(k)} = EXCLUDED.${quote(k)}`);
    if (timestamps) sets.push("updated_at = now()");
    const sql = `INSERT INTO ${name} (${keys.map(quote).join(", ")}) VALUES (${keys.map((k, i) => slot(k, i + 1)).join(", ")})
      ON CONFLICT (${quote(conflictKey)}) DO ${sets.length ? `UPDATE SET ${sets.join(", ")}` : "NOTHING"} RETURNING *`;
    const res = await q(sql, keys.map((k) => value(k, fields[k])));
    return res.rows[0] ? toDoc(res.rows[0]) : null;
  }

  async function findById(id, q = defaultQuery) {
    return toDoc((await q(`SELECT * FROM ${name} WHERE id = $1::${idType}`, [id])).rows[0]);
  }

  async function removeById(id, q = defaultQuery) {
    return toDoc((await q(`DELETE FROM ${name} WHERE id = $1::${idType} RETURNING *`, [id])).rows[0]);
  }

  // ── what Settings > Database Backup needs from a table ──
  // number of rows. A big table (the uplinks) answers from PostgreSQL's own statistics, which is instant; small ones are counted.
  async function estimatedCount(q = defaultQuery) {
    const est = Number((await q("SELECT reltuples::bigint AS n FROM pg_class WHERE oid = $1::regclass", [name])).rows[0]?.n);
    if (Number.isFinite(est) && est >= 100000) return est;
    return Number((await q(`SELECT count(*) AS n FROM ${name}`)).rows[0].n);
  }
  // size of the table with its indexes in bytes
  async function dataSize(q = defaultQuery) {
    return Number((await q("SELECT pg_total_relation_size($1::regclass) AS n", [name])).rows[0].n);
  }
  // the newest value of a column (a Date) or null
  async function newest(field, q = defaultQuery) {
    if (field !== "timestamp" && !allowed.has(field) && !["createdAt", "updatedAt"].includes(field)) throw new Error(`${name}: unknown field "${field}"`);
    const v = (await q(`SELECT max(${quote(field)}) AS v FROM ${name}`)).rows[0].v;
    return v || null;
  }
  // every row, oldest id first, read in pages of `size` (so a huge table never sits in memory)
  async function* iterate(size = 1000, q = defaultQuery) {
    let last = null;
    for (;;) {
      const res = last === null
        ? await q(`SELECT * FROM ${name} ORDER BY id LIMIT $1`, [size])
        : await q(`SELECT * FROM ${name} WHERE id > $1::${idType} ORDER BY id LIMIT $2`, [last, size]);
      for (const row of res.rows) yield toDoc(row);
      if (res.rows.length < size) return;
      last = res.rows[res.rows.length - 1].id;
    }
  }

  return { name, insert, insertMany, update, upsert, findById, removeById, estimatedCount, dataSize, newest, iterate };
}

module.exports = { toDoc, toDocs, camel, snake, quote, isUniqueViolation, defineTable };
