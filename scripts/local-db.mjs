import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';
export const sqlite=new DatabaseSync(':memory:');
for(const f of fs.readdirSync('drizzle').filter(v=>v.endsWith('.sql')).sort())sqlite.exec(fs.readFileSync('drizzle/'+f,'utf8'));
export const DB={prepare(sql){let args=[];return {bind(...v){args=v;return this},async first(){return sqlite.prepare(sql).get(...args)||null},async all(){return {results:sqlite.prepare(sql).all(...args)}},async run(){return {meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}}}}}};
