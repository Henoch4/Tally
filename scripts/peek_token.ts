const { Database } = require("bun:sqlite");
const db = new Database("./data/tally.db");
try {
  db.prepare('INSERT INTO tokens (id, mint, symbol, decimals, is_active, reserve_balance, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run('tok_test', 'So11111111111111111111111111111111111111112', 'SOL', 9, 1, 0, Date.now());
  console.log("SUCCESS - no error");
} catch (err) {
  console.log("ERROR type:", typeof err);
  console.log("ERROR message:", err.message);
  console.log("ERROR code:", err.code);
  console.log("ERROR full:", JSON.stringify(err));
}
