// Usage: node tooling/cofund-snapshot-sql.mjs observation.json [--commit]
// Prints SQL only; execution requires the explicitly selected Supabase project.
import {readFileSync} from 'node:fs';
import {guardedSnapshotSql} from './cofund-observations.mjs';
const [filename,mode,...rest]=process.argv.slice(2);
if (!filename || rest.length || (mode && mode !== '--commit')) throw new Error('Usage: cofund-snapshot-sql.mjs observation.json [--commit]');
const input=JSON.parse(readFileSync(filename,'utf8'));
process.stdout.write(guardedSnapshotSql(input,mode==='--commit'));
