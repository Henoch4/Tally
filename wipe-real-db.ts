import { wipe } from "./server/db.ts";
wipe();
console.log("Real DB wiped clean — all tables empty");
