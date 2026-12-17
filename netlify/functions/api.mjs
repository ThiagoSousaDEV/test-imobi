// API do sistema Naiara Maison (Netlify Functions + Postgres).
// Segredos vêm SOMENTE de variáveis de ambiente:
//   DATABASE_URL, ADMIN_PASSWORD, SESSION_SECRET
import crypto from "node:crypto";
import pg from "pg";

const { Pool } = pg;
const TABLES = {
  owners: "owners",
  properties: "properties",
  tenants: "tenants",
  contracts: "contracts",
  installments: "installments",
  expenses: "expenses",
  iptu: "iptu",
};

let pool = null;
let readyPromise = null;

function getPool() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL não configurada no Netlify.");
  }
  if (!pool) {
    const url = process.env.DATABASE_URL;
    const local = /localhost|127\.0\.0\.1/.test(url);
    pool = new Pool({
      connectionString: url,
      max: 3,
      ssl: local ? false : { rejectUnauthorized: false },
    });
  }
  return pool;
}

const q = (text, params) => getPool().query(text, params);

/* ---------------- sessão ---------------- */
function sign(payload) {
  const secret = process.env.SESSION_SECRET || "";
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const mac = crypto.createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${mac}`;
}

function verify(token) {
  if (!token || !process.env.SESSION_SECRET) return false;
  const [body, mac] = String(token).split(".");
  if (!body || !mac) return false;
  const expected = crypto
    .createHmac("sha256", process.env.SESSION_SECRET)
    .update(body)
    .digest("base64url");
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    return payload.u === "naiara.admin" && payload.exp > Date.now();
  } catch {
    return false;
  }
}

function cookieValue(event, name) {
  const raw = event.headers?.cookie || event.headers?.Cookie || "";
  for (const part of raw.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return decodeURIComponent(rest.join("="));
  }
  return "";
}

const isAuthed = (event) => verify(cookieValue(event, "nm_session"));

function json(statusCode, data, extraHeaders = {}) {
  return {
    statusCode,
    headers: { "Content-Type": "application/json; charset=utf-8", ...extraHeaders },
    body: JSON.stringify(data),
  };
}

/* ---------------- banco: schema + seed ---------------- */
async function ensureReady() {
  if (!readyPromise) {
    readyPromise = (async () => {
      for (const table of Object.values(TABLES)) {
        await q(
          `CREATE TABLE IF NOT EXISTS ${table} (
             id SERIAL PRIMARY KEY,
             data JSONB NOT NULL DEFAULT '{}'::jsonb,
             created_at TIMESTAMPTZ NOT NULL DEFAULT now()
           )`
        );
      }
      await q(
        `CREATE TABLE IF NOT EXISTS settings (
           key TEXT PRIMARY KEY,
           value TEXT NOT NULL DEFAULT ''
         )`
      );
      await q(
        `CREATE TABLE IF NOT EXISTS meta (
           key TEXT PRIMARY KEY,
           value TEXT NOT NULL DEFAULT ''
         )`
      );
      const seeded = await q(`SELECT value FROM meta WHERE key = 'seeded'`);
      if (!seeded.rows.length) {
        await seedDemo();
        await q(
          `INSERT INTO meta(key, value) VALUES('seeded', '1')
           ON CONFLICT (key) DO UPDATE SET value = '1'`
        );
      }
    })().catch((err) => {
      readyPromise = null;
      throw err;
    });
  }
  return readyPromise;
}

async function insert(table, data) {
  const r = await q(`INSERT INTO ${table}(data) VALUES($1) RETURNING id`, [
    JSON.stringify(data),
  ]);
  return r.rows[0].id;
}

function installmentsFor(contractId, c) {
  const out = [];
  const start = new Date(`${c.startDate}T12:00:00`);
  const end = new Date(`${c.endDate}T12:00:00`);
  const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
  while (cursor <= end && out.length < 120) {
    const y = cursor.getFullYear();
    const m = cursor.getMonth();
    const lastDay = new Date(y, m + 1, 0).getDate();
    const day = Math.min(Number(c.dueDay) || 10, lastDay);
    const due = new Date(y, m, day);
    if (due >= new Date(start.getFullYear(), start.getMonth(), 1) && due <= end) {
      const iso = (d) =>
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
          d.getDate()
        ).padStart(2, "0")}`;
      out.push({
        contractId,
        refMonth: iso(due).slice(0, 7),
        dueDate: iso(due),
        amountCents: Number(c.rentCents) || 0,
        status: "Pendente",
        paidAt: null,
        paidCents: 0,
        payMethod: "",
      });
    }
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return out;
}

async function seedDemo() {
  const note = "Dado fictício de demonstração.";
  const owners = [
    { name: "Carlos Eduardo Almeida", document: "000.000.000-01 (fictício)", phone: "(88) 99999-0001", email: "carlos.almeida@exemplo.com.br", address: "Rua Exemplo, 100 - Centro, Sobral/CE", bankInfo: "Banco Exemplo - Ag. 0001 - Conta 10001-1 (fictício)", notes: note },
    { name: "Mariana Costa Ribeiro", document: "000.000.000-02 (fictício)", phone: "(85) 99999-0002", email: "mariana.ribeiro@exemplo.com.br", address: "Av. Exemplo, 200 - Aldeota, Fortaleza/CE", bankInfo: "Banco Exemplo - Ag. 0002 - Conta 10002-2 (fictício)", notes: note },
    { name: "Roberto Ferreira Lima", document: "000.000.000-03 (fictício)", phone: "(88) 99999-0003", email: "roberto.lima@exemplo.com.br", address: "Rua Exemplo, 300 - Campo dos Velhos, Sobral/CE", bankInfo: "Banco Exemplo - Ag. 0003 - Conta 10003-3 (fictício)", notes: note },
    { name: "Ana Paula Santos Oliveira", document: "000.000.000-04 (fictício)", phone: "(85) 99999-0004", email: "ana.oliveira@exemplo.com.br", address: "Rua Exemplo, 400 - Meireles, Fortaleza/CE", bankInfo: "Banco Exemplo - Ag. 0004 - Conta 10004-4 (fictício)", notes: note },
  ];
  const ownerIds = [];
  for (const o of owners) ownerIds.push(await insert("owners", o));

  const properties = [
    { code: "NM-001", title: "Casa Jardim das Palmeiras", type: "Casa", purpose: "Locação", status: "Alugado", address: "Rua das Acácias, 245", neighborhood: "Centro", city: "Sobral/CE", ownerId: ownerIds[0], rentCents: 180000, condoCents: 0, bedrooms: 3, bathrooms: 2, parking: 2, areaM2: 145, notes: note },
    { code: "NM-002", title: "Apartamento Ed. Vista Mar - 802", type: "Apartamento", purpose: "Locação", status: "Alugado", address: "Av. Beira Mar, 1200, apto 802", neighborhood: "Meireles", city: "Fortaleza/CE", ownerId: ownerIds[1], rentCents: 350000, condoCents: 65000, bedrooms: 3, bathrooms: 3, parking: 2, areaM2: 118, notes: note },
    { code: "NM-003", title: "Casa Campo dos Velhos", type: "Casa", purpose: "Locação", status: "Alugado", address: "Rua Projetada, 78", neighborhood: "Campo dos Velhos", city: "Sobral/CE", ownerId: ownerIds[2], rentCents: 80000, condoCents: 0, bedrooms: 2, bathrooms: 1, parking: 1, areaM2: 82, notes: note },
    { code: "NM-004", title: "Sala Comercial - Centro Empresarial", type: "Sala comercial", purpose: "Locação", status: "Alugado", address: "Rua Coronel Diogo Gomes, 500, sala 304", neighborhood: "Centro", city: "Sobral/CE", ownerId: ownerIds[3], rentCents: 220000, condoCents: 38000, bedrooms: 0, bathrooms: 1, parking: 1, areaM2: 46, notes: note },
    { code: "NM-005", title: "Apartamento Aldeota - 1501", type: "Apartamento", purpose: "Locação", status: "Alugado", address: "Rua Barbosa de Freitas, 900, apto 1501", neighborhood: "Aldeota", city: "Fortaleza/CE", ownerId: ownerIds[1], rentCents: 280000, condoCents: 72000, bedrooms: 3, bathrooms: 2, parking: 2, areaM2: 104, notes: note },
    { code: "NM-006", title: "Casa Renato Parente", type: "Casa", purpose: "Locação", status: "Alugado", address: "Rua das Flores, 132", neighborhood: "Renato Parente", city: "Sobral/CE", ownerId: ownerIds[0], rentCents: 150000, condoCents: 0, bedrooms: 3, bathrooms: 2, parking: 2, areaM2: 126, notes: note },
    { code: "NM-007", title: "Kitnet Universitária", type: "Kitnet", purpose: "Locação", status: "Alugado", address: "Rua da Universidade, 45, kitnet 12", neighborhood: "Betânia", city: "Sobral/CE", ownerId: ownerIds[2], rentCents: 95000, condoCents: 0, bedrooms: 1, bathrooms: 1, parking: 0, areaM2: 34, notes: note },
    { code: "NM-008", title: "Casa Alto Padrão - Condomínio Fechado", type: "Casa", purpose: "Locação", status: "Disponível", address: "Rua do Lago, 18", neighborhood: "Condomínio Fechado", city: "Sobral/CE", ownerId: ownerIds[3], rentCents: 420000, condoCents: 0, bedrooms: 4, bathrooms: 4, parking: 4, areaM2: 286, notes: `${note} Disponível para locação.` },
  ];
  const propertyIds = [];
  for (const p of properties) propertyIds.push(await insert("properties", p));

  const tenants = [
    { name: "Juliana Martins Souza", document: "000.000.000-11 (fictício)", phone: "(88) 98888-0011", email: "juliana.souza@exemplo.com.br", guarantor: "Fiador fictício - Exemplo", notes: note },
    { name: "Fernando Oliveira Costa", document: "000.000.000-12 (fictício)", phone: "(85) 98888-0012", email: "fernando.costa@exemplo.com.br", guarantor: "Seguro fiança fictício", notes: note },
    { name: "Patrícia Gomes Ferreira", document: "000.000.000-13 (fictício)", phone: "(88) 98888-0013", email: "patricia.ferreira@exemplo.com.br", guarantor: "Fiador fictício - Exemplo", notes: note },
    { name: "Lucas Almeida Prado", document: "000.000.000-14 (fictício)", phone: "(88) 98888-0014", email: "lucas.prado@exemplo.com.br", guarantor: "Caução fictícia", notes: note },
    { name: "Camila Rodrigues Mendes", document: "000.000.000-15 (fictício)", phone: "(85) 98888-0015", email: "camila.mendes@exemplo.com.br", guarantor: "Seguro fiança fictício", notes: note },
    { name: "Rafael Teixeira Barros", document: "000.000.000-16 (fictício)", phone: "(88) 98888-0016", email: "rafael.barros@exemplo.com.br", guarantor: "Fiador fictício - Exemplo", notes: note },
    { name: "Beatriz Lima Carvalho", document: "000.000.000-17 (fictício)", phone: "(88) 98888-0017", email: "beatriz.carvalho@exemplo.com.br", guarantor: "Caução fictícia", notes: note },
  ];
  const tenantIds = [];
  for (const t of tenants) tenantIds.push(await insert("tenants", t));

  // [índice imóvel, índice inquilino, início, fim, dia venc., aluguel, garantia, reajuste]
  const contractDefs = [
    [0, 0, "2026-02-01", "2027-01-31", 5, 180000, "Fiador", "IGP-M anual"],
    [1, 1, "2026-06-01", "2027-05-31", 10, 350000, "Seguro fiança", "IPCA anual"],
    [2, 2, "2026-03-01", "2027-02-28", 10, 80000, "Fiador", "IGP-M anual"],
    [3, 3, "2026-09-01", "2028-08-31", 15, 220000, "Caução", "IPCA anual"],
    [4, 4, "2026-04-01", "2027-03-31", 5, 280000, "Seguro fiança", "IPCA anual"],
    [5, 5, "2026-07-01", "2027-06-30", 20, 150000, "Fiador", "IGP-M anual"],
    [6, 6, "2026-08-01", "2027-07-31", 10, 95000, "Caução", "IGP-M anual"],
  ];
  for (const [pi, ti, startDate, endDate, dueDay, rentCents, guarantee, adjustment] of contractDefs) {
    const contract = {
      propertyId: propertyIds[pi], tenantId: tenantIds[ti], startDate, endDate,
      dueDay, rentCents, status: "Ativo", guarantee, adjustment,
      adminFeePct: 10, notes: "Contrato fictício de demonstração.",
    };
    const contractId = await insert("contracts", contract);
    for (const inst of installmentsFor(contractId, contract)) {
      // Cenário de demonstração em 17/12/2026: vencidas até essa data estão
      // pagas, exceto o aluguel de R$ 800 de dezembro (em atraso).
      const overdueDemo = rentCents === 80000 && inst.dueDate === "2026-12-10";
      if (inst.dueDate <= "2026-12-17" && !overdueDemo) {
        inst.status = "Pago";
        inst.paidAt = inst.dueDate;
        inst.paidCents = inst.amountCents;
        inst.payMethod = "Pix";
      }
      await insert("installments", inst);
    }
  }

  const expenses = [
    { description: "Manutenção hidráulica - Casa Jardim das Palmeiras (fictício)", category: "Manutenção", propertyId: propertyIds[0], amountCents: 45000, dueDate: "2026-12-08", paidAt: "2026-12-08", status: "Pago", notes: note },
    { description: "Pintura interna - Kitnet Universitária (fictício)", category: "Manutenção", propertyId: propertyIds[6], amountCents: 38000, dueDate: "2026-12-12", paidAt: "2026-12-12", status: "Pago", notes: note },
    { description: "Condomínio - Casa Alto Padrão disponível (fictício)", category: "Condomínio", propertyId: propertyIds[7], amountCents: 89000, dueDate: "2026-12-20", paidAt: null, status: "Pendente", notes: note },
    { description: "Anúncios e marketing de imóveis (fictício)", category: "Operacional", propertyId: null, amountCents: 53000, dueDate: "2026-12-05", paidAt: "2026-12-05", status: "Pago", notes: note },
    { description: "Limpeza - Sala Comercial (fictício)", category: "Limpeza", propertyId: propertyIds[3], amountCents: 26000, dueDate: "2026-11-28", paidAt: "2026-11-28", status: "Pago", notes: note },
    { description: "Energia do escritório (fictício)", category: "Operacional", propertyId: null, amountCents: 21437, dueDate: "2026-12-14", paidAt: "2026-12-14", status: "Pago", notes: note },
  ];
  for (const e of expenses) await insert("expenses", e);

  const iptuDefs = [
    [0, 124000, 10, "Pago"], [1, 268000, 10, "Pago"], [2, 48600, 8, "Parcial"],
    [3, 152000, 10, "Pago"], [4, 214000, 10, "Pago"], [5, 98000, 9, "Parcial"],
    [6, 32400, 10, "Pago"], [7, 386000, 6, "Parcial"],
  ];
  for (const [pi, totalCents, paidCount, status] of iptuDefs) {
    await insert("iptu", {
      propertyId: propertyIds[pi], year: 2026, totalCents, installmentsCount: 10,
      paidCount, dueDate: "2026-12-10", status, notes: "IPTU fictício de demonstração.",
    });
  }

  const defaults = {
    companyName: "Naiara Maison",
    companyTagline: "Gestão Imobiliária de Alto Padrão",
    adminFeePct: "10",
    lateFeePct: "2",
    monthlyInterestPct: "1",
  };
  for (const [k, v] of Object.entries(defaults)) {
    await q(
      `INSERT INTO settings(key, value) VALUES($1, $2)
       ON CONFLICT (key) DO NOTHING`,
      [k, v]
    );
  }
}

/* ---------------- estado ---------------- */
async function getState() {
  await ensureReady();
  const state = {};
  for (const [entity, table] of Object.entries(TABLES)) {
    const r = await q(`SELECT id, data FROM ${table} ORDER BY id`);
    state[entity] = r.rows.map((row) => ({ id: row.id, ...row.data }));
  }
  const s = await q(`SELECT key, value FROM settings`);
  state.settings = Object.fromEntries(s.rows.map((r) => [r.key, r.value]));
  return state;
}

/* ---------------- handler ---------------- */
export async function handler(event) {
  const path = (event.path || "").replace(/^.*\/api/, "") || "/";
  const method = event.httpMethod || "GET";
  let body = {};
  if (event.body) {
    try { body = JSON.parse(event.body); } catch { return json(400, { error: "JSON inválido." }); }
  }

  try {
    if (path === "/login" && method === "POST") {
      if (!process.env.ADMIN_PASSWORD || !process.env.SESSION_SECRET) {
        return json(500, { error: "ADMIN_PASSWORD e SESSION_SECRET precisam ser configuradas no Netlify." });
      }
      const userOk = String(body.username || "").trim() === "naiara.admin";
      const given = Buffer.from(String(body.password || ""));
      const real = Buffer.from(process.env.ADMIN_PASSWORD);
      const passOk = given.length === real.length && crypto.timingSafeEqual(given, real);
      if (!userOk || !passOk) return json(401, { error: "Usuário ou senha incorretos." });
      const token = sign({ u: "naiara.admin", exp: Date.now() + 7 * 24 * 3600 * 1000 });
      return json(200, { ok: true }, {
        "Set-Cookie": `nm_session=${encodeURIComponent(token)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${7 * 24 * 3600}`,
      });
    }

    if (path === "/logout" && method === "POST") {
      return json(200, { ok: true }, {
        "Set-Cookie": "nm_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0",
      });
    }

    if (!isAuthed(event)) return json(401, { error: "Sessão expirada. Entre novamente." });

    if (path === "/state" && method === "GET") {
      return json(200, await getState());
    }

    if (path === "/save" && method === "POST") {
      await ensureReady();
      const table = TABLES[body.entity];
      if (!table || body.entity === "installments") return json(400, { error: "Entidade inválida." });
      const record = { ...(body.record || {}) };
      const id = record.id ? Number(record.id) : null;
      delete record.id;
      if (id) {
        await q(`UPDATE ${table} SET data = $1 WHERE id = $2`, [JSON.stringify(record), id]);
        return json(200, { ok: true, id });
      }
      const newId = await insert(table, record);
      if (body.entity === "contracts") {
        for (const inst of installmentsFor(newId, record)) await insert("installments", inst);
      }
      return json(200, { ok: true, id: newId });
    }

    if (path === "/delete" && method === "POST") {
      await ensureReady();
      const table = TABLES[body.entity];
      const id = Number(body.id);
      if (!table || !id) return json(400, { error: "Pedido inválido." });
      const state = await getState();
      if (body.entity === "properties" && state.contracts.some((c) => c.propertyId === id))
        return json(409, { error: "Imóvel com contratos vinculados. Exclua os contratos antes." });
      if (body.entity === "tenants" && state.contracts.some((c) => c.tenantId === id))
        return json(409, { error: "Inquilino com contratos vinculados. Exclua os contratos antes." });
      if (body.entity === "owners" && state.properties.some((p) => p.ownerId === id))
        return json(409, { error: "Proprietário com imóveis vinculados." });
      if (body.entity === "contracts") {
        await q(`DELETE FROM installments WHERE (data->>'contractId')::int = $1`, [id]);
      }
      await q(`DELETE FROM ${table} WHERE id = $1`, [id]);
      return json(200, { ok: true });
    }

    if (path === "/pay-installment" && method === "POST") {
      await ensureReady();
      const id = Number(body.id);
      const r = await q(`SELECT data FROM installments WHERE id = $1`, [id]);
      if (!r.rows.length) return json(404, { error: "Parcela não encontrada." });
      const data = { ...r.rows[0].data };
      if (body.status === "Pago") {
        data.status = "Pago";
        data.paidAt = body.paidAt || new Date().toISOString().slice(0, 10);
        data.paidCents = Number(body.paidCents) || data.amountCents;
        data.payMethod = body.payMethod || "Pix";
      } else {
        data.status = "Pendente";
        data.paidAt = null;
        data.paidCents = 0;
        data.payMethod = "";
      }
      await q(`UPDATE installments SET data = $1 WHERE id = $2`, [JSON.stringify(data), id]);
      return json(200, { ok: true });
    }

    if (path === "/settings" && method === "POST") {
      await ensureReady();
      for (const [k, v] of Object.entries(body.values || {})) {
        await q(
          `INSERT INTO settings(key, value) VALUES($1, $2)
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
          [String(k).slice(0, 60), String(v).slice(0, 500)]
        );
      }
      return json(200, { ok: true });
    }

    if (path === "/clear-data" && method === "POST") {
      await ensureReady();
      for (const table of Object.values(TABLES)) await q(`DELETE FROM ${table}`);
      return json(200, { ok: true });
    }

    if (path === "/seed-demo" && method === "POST") {
      await ensureReady();
      const count = await q(`SELECT count(*)::int AS n FROM owners`);
      if (count.rows[0].n > 0) return json(409, { error: "Já existem dados. Limpe antes de restaurar a demonstração." });
      await seedDemo();
      return json(200, { ok: true });
    }

    return json(404, { error: "Rota não encontrada." });
  } catch (err) {
    console.error(err);
    return json(500, { error: err.message || "Erro interno." });
  }
}
