import { readFileSync } from 'node:fs';

const res = await fetch('http://127.0.0.1:3020/api/indexer/status');
const body = await res.json();
console.log('Indexer status:', JSON.stringify(body, null, 2));
