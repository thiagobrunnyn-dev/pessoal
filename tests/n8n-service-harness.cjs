// Shared offline harness. Excluded from automatic executable test discovery.
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const {DatabaseSync} = require('node:sqlite');
const root = path.resolve(__dirname, '..');
const cache = {};
function load(file) {
  file = path.resolve(root, file);
  if (cache[file]) return cache[file].exports;
  const module = {exports: {}};
  cache[file] = module;
  const source = ts.transpileModule(fs.readFileSync(file, 'utf8'), {compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
  }}).outputText;
  const req = id => id.startsWith('.') ? load(path.resolve(path.dirname(file), id) + (path.extname(id) ? '' : '.ts')) : require(id);
  new Function('require', 'module', 'exports', source)(req, module, module.exports);
  return module.exports;
}
function database() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys=ON');
  for (const name of fs.readdirSync(path.join(root, 'drizzle')).filter(name => /^\d{4}.*\.sql$/.test(name)).sort()) {
    sqlite.exec(fs.readFileSync(path.join(root, 'drizzle', name), 'utf8'));
  }
  class Statement {
    constructor(sql, args = []) {this.sql = sql; this.args = args;}
    bind(...args) {return new Statement(this.sql, args);}
    async first() {return sqlite.prepare(this.sql).get(...this.args) || null;}
    async all() {return {results: sqlite.prepare(this.sql).all(...this.args)};}
    async run() {return {meta: sqlite.prepare(this.sql).run(...this.args)};}
  }
  const d1 = {
    prepare: sql => new Statement(sql),
    batch: async statements => {
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        const results = statements.map(s => ({meta: sqlite.prepare(s.sql).run(...s.args)}));
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {sqlite.exec('ROLLBACK'); throw error;}
    },
  };
  return {sqlite, d1};
}
module.exports = {load, database};
