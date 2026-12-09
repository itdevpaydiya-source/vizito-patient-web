// Local test DB helper: node db.cjs "<sql>" '<json params>'  -> prints JSON rows. Reads booking .env, never prints it.
const fs = require('fs');
// DB_SERVICE=catalogue uses the catalogue service's own DB login (rental_orders, orders).
const svc = process.env.DB_SERVICE === 'catalogue' ? 'vizito-catalogue' : 'vizito-booking';
const path = `D:/Vizito-latest6/vizito-replica-backend/${svc}`;
const env = Object.fromEntries(fs.readFileSync(`${path}/.env`, 'utf8').split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l))
  .map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).trim().replace(/^["']|["']$/g, '')]; }));
const mysql = require('D:/Vizito-latest6/vizito-replica-backend/vizito-booking/node_modules/mysql2/promise');
(async () => {
  const c = await mysql.createConnection({ host: env.DATABASE_HOST, port: Number(env.DATABASE_PORT || 3306), user: env.DATABASE_USER, password: env.DATABASE_PASSWORD, database: env.DATABASE_NAME });
  const [rows] = await c.query(process.argv[2], JSON.parse(process.argv[3] || '[]'));
  console.log(JSON.stringify(rows));
  await c.end();
})().catch((e) => { console.error('DB ERROR', e.message); process.exit(1); });
