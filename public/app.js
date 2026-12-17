"use strict";
/* Naiara Maison — frontend (sem framework). Dados via /api (Netlify Functions). */

let state = null;
let view = "dashboard";
let searchTerm = "";
let listFilter = "";
let reportMonth = "";

const MENU = [
  ["dashboard", "🏛", "Painel de Controle"],
  ["owners", "👤", "Proprietários"],
  ["properties", "🏢", "Imóveis"],
  ["tenants", "🔑", "Inquilinos"],
  ["contracts", "📄", "Contratos"],
  ["installments", "💰", "Aluguéis & Pagos"],
  ["receipts", "🧾", "Recibos"],
  ["iptu", "🏛", "Controle IPTU"],
  ["expenses", "💸", "Despesas"],
  ["template", "📝", "Modelo de Contrato"],
  ["reports", "📊", "Relatórios"],
  ["settings", "⚙️", "Configurações"],
];

const $ = (s, el = document) => el.querySelector(s);
const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (cents) =>
  (Number(cents || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const fmtDate = (iso) => {
  if (!iso) return "—";
  const [y, m, d] = String(iso).slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
};
const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const daysBetween = (a, b) =>
  Math.round((new Date(`${b}T12:00:00`) - new Date(`${a}T12:00:00`)) / 86400000);

function toast(msg, isErr = false) {
  const t = $("#toast");
  t.textContent = msg;
  t.className = `toast${isErr ? " err" : ""}`;
  t.hidden = false;
  setTimeout(() => (t.hidden = true), 4200);
}

async function api(path, opts = {}) {
  const res = await fetch(`/api${path}`, {
    headers: { "Content-Type": "application/json" },
    ...opts,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Erro ${res.status}`);
  return data;
}

async function loadState() {
  state = await api("/state");
  if (!reportMonth) {
    const paid = state.installments.filter((i) => i.status === "Pago");
    reportMonth = paid.length
      ? paid.map((i) => i.refMonth).sort().at(-1)
      : todayISO().slice(0, 7);
  }
}

/* ---------- consultas auxiliares ---------- */
const byId = (entity, id) => state[entity].find((r) => r.id === Number(id));
const ownerName = (id) => byId("owners", id)?.name || "—";
const propertyTitle = (id) => byId("properties", id)?.title || "—";
const tenantName = (id) => byId("tenants", id)?.name || "—";
const contractOf = (inst) => byId("contracts", inst.contractId);

function lateCalc(inst, onDate = todayISO()) {
  const days = Math.max(0, daysBetween(inst.dueDate, onDate));
  if (!days || inst.status === "Pago") return { days: 0, fee: 0, interest: 0, total: inst.amountCents };
  const feePct = Number(state.settings.lateFeePct || 2);
  const intPct = Number(state.settings.monthlyInterestPct || 1);
  const fee = Math.round((inst.amountCents * feePct) / 100);
  const interest = Math.round(((inst.amountCents * intPct) / 100) * (days / 30));
  return { days, fee, interest, total: inst.amountCents + fee + interest };
}

function statusPill(status) {
  const map = {
    Pago: "green", Alugado: "gold", Ativo: "green", Disponível: "green",
    Pendente: "orange", Parcial: "orange", Encerrado: "", Inativo: "red",
  };
  return `<span class="pill ${map[status] || ""}">${esc(status || "—")}</span>`;
}

/* ---------- navegação ---------- */
function renderMenu() {
  $("#menu").innerHTML = MENU.map(
    ([key, icon, label]) =>
      `<button data-view="${key}" class="${view === key ? "active" : ""}"><span>${icon}</span>${label}</button>`
  ).join("");
  $("#menu").querySelectorAll("button").forEach((b) =>
    b.addEventListener("click", () => navigate(b.dataset.view))
  );
}

function navigate(next) {
  view = next;
  searchTerm = "";
  listFilter = "";
  $("#sidebar").classList.remove("open");
  $("#scrim").hidden = true;
  renderMenu();
  $("#page-title").textContent = MENU.find(([k]) => k === view)?.[2] || "";
  render();
}

function render() {
  const views = {
    dashboard: viewDashboard,
    owners: () => viewEntity("owners"),
    properties: () => viewEntity("properties"),
    tenants: () => viewEntity("tenants"),
    contracts: () => viewEntity("contracts"),
    installments: viewInstallments,
    receipts: viewReceipts,
    iptu: () => viewEntity("iptu"),
    expenses: () => viewEntity("expenses"),
    template: viewTemplate,
    reports: viewReports,
    settings: viewSettings,
  };
  (views[view] || viewDashboard)();
}

/* ---------- painel principal ---------- */
function viewDashboard() {
  const today = todayISO();
  const month = today.slice(0, 7);
  const props = state.properties;
  const rented = props.filter((p) => p.status === "Alugado").length;
  const available = props.filter((p) => p.status === "Disponível").length;
  const receivedMonth = state.installments
    .filter((i) => i.status === "Pago" && i.refMonth === month)
    .reduce((s, i) => s + (i.paidCents || i.amountCents), 0);
  const overdue = state.installments
    .filter((i) => i.status !== "Pago" && i.dueDate < today)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const overdueTotal = overdue.reduce((s, i) => s + i.amountCents, 0);
  const expensesMonth = state.expenses
    .filter((e) => e.status === "Pago" && String(e.paidAt || e.dueDate).startsWith(month))
    .reduce((s, e) => s + Number(e.amountCents || 0), 0);
  const expiring = state.contracts
    .filter((c) => c.status === "Ativo" && c.endDate >= today && daysBetween(today, c.endDate) <= 90)
    .sort((a, b) => a.endDate.localeCompare(b.endDate));

  // gráfico: receita recebida nos últimos 6 meses (por mês de referência)
  const months = [];
  const base = new Date(`${month}-15T12:00:00`);
  for (let k = 5; k >= 0; k--) {
    const d = new Date(base.getFullYear(), base.getMonth() - k, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const total = state.installments
      .filter((i) => i.status === "Pago" && i.refMonth === key)
      .reduce((s, i) => s + (i.paidCents || i.amountCents), 0);
    months.push({ key, label: d.toLocaleDateString("pt-BR", { month: "short" }).replace(".", ""), total });
  }
  const maxBar = Math.max(...months.map((m) => m.total), 1);

  $("#content").innerHTML = `
    <div class="alert ${overdue.length || expiring.length ? "" : "ok"}">
      <strong>${overdue.length || expiring.length ? "⚠️ Atenção Executiva Necessária" : "✅ Tudo em ordem"}</strong>
      Existem ${overdue.length} aluguel(is) em atraso e ${expiring.length} contrato(s) próximo(s) ao vencimento exigindo providências.
    </div>
    <div class="kpis">
      <div class="kpi"><div class="label">🏢 Total de Imóveis</div><div class="value">${props.length}</div>
        <div class="sub green">${rented} Alugados / ${available} Disponíveis</div></div>
      <div class="kpi"><div class="label">✅ Aluguéis Recebidos (mês)</div><div class="value green">${money(receivedMonth)}</div>
        <div class="sub">Competência atual</div></div>
      <div class="kpi"><div class="label">🕐 Aluguéis Pendentes / Atrasados</div><div class="value orange">${money(overdueTotal)}</div>
        <div class="sub red">${overdue.length} em atraso</div></div>
      <div class="kpi"><div class="label">🧾 Despesas Operacionais</div><div class="value red">${money(expensesMonth)}</div>
        <div class="sub">Acumulado do mês</div></div>
    </div>
    <div class="card" style="margin-bottom:20px">
      <h3>📈 Receita recebida — últimos 6 meses</h3>
      <div class="chart">${months.map((m) => `
        <div class="bar-col"><span class="bar-val">${m.total ? money(m.total) : ""}</span>
        <div class="bar" style="height:${Math.max(3, (m.total / maxBar) * 72)}%"></div>
        <small>${esc(m.label)}</small></div>`).join("")}
      </div>
    </div>
    <div class="grid2">
      <div class="card">
        <h3>⚠️ Aluguéis Atrasados <span class="count-badge">${overdue.length}</span></h3>
        ${overdue.length ? `<div class="table-wrap" style="border:0"><table>
          <thead><tr><th>Inquilino / Imóvel</th><th>Vencimento</th><th>Atraso</th><th>Valor</th></tr></thead>
          <tbody>${overdue.map((i) => { const c = contractOf(i); return `<tr>
            <td><strong>${esc(tenantName(c?.tenantId))}</strong><span class="sub">${esc(byId("properties", c?.propertyId)?.address || propertyTitle(c?.propertyId))}</span></td>
            <td>${fmtDate(i.dueDate)}</td>
            <td><span class="pill red">${daysBetween(i.dueDate, today)} dias</span></td>
            <td class="red"><strong>${money(i.amountCents)}</strong></td></tr>`; }).join("")}
          </tbody></table></div>` : `<div class="empty">Nenhum aluguel em atraso. 🎉</div>`}
      </div>
      <div class="card">
        <h3>⏳ Contratos Próximos do Vencimento (90/60/30 dias) <span class="count-badge neutral">${expiring.length}</span></h3>
        ${expiring.length ? `<div class="table-wrap" style="border:0"><table>
          <thead><tr><th>Imóvel / Inquilino</th><th>Término</th><th>Alerta</th></tr></thead>
          <tbody>${expiring.map((c) => `<tr>
            <td><strong>${esc(propertyTitle(c.propertyId))}</strong><span class="sub">${esc(tenantName(c.tenantId))}</span></td>
            <td>${fmtDate(c.endDate)}</td>
            <td><span class="pill orange">${daysBetween(today, c.endDate)} dias</span></td></tr>`).join("")}
          </tbody></table></div>` : `<div class="empty">Nenhum contrato próximo do vencimento em 90 dias.</div>`}
      </div>
    </div>`;
}

/* ---------- cadastros genéricos (CRUD) ---------- */
const moneyInput = (cents) => (Number(cents || 0) / 100).toFixed(2).replace(".", ",");
function parseMoney(v) {
  const n = Number(String(v || "0").replace(/\./g, "").replace(",", "."));
  return Math.round((Number.isFinite(n) ? n : 0) * 100);
}

const ENTITIES = {
  owners: {
    singular: "Proprietário", plural: "Proprietários",
    fields: [
      ["name", "Nome completo *", "text", "full"],
      ["document", "CPF/CNPJ", "text"], ["phone", "Telefone / WhatsApp", "text"],
      ["email", "E-mail", "text"], ["address", "Endereço", "text"],
      ["bankInfo", "Dados bancários p/ repasse", "text", "full"],
      ["notes", "Observações", "textarea", "full"],
    ],
    columns: (r) => [
      `<strong>${esc(r.name)}</strong><span class="sub">${esc(r.document || "")}</span>`,
      `${esc(r.phone || "—")}<span class="sub">${esc(r.email || "")}</span>`,
      esc(r.address || "—"),
    ],
    headers: ["Proprietário", "Contato", "Endereço"],
  },
  properties: {
    singular: "Imóvel", plural: "Imóveis",
    fields: [
      ["title", "Título do imóvel *", "text", "full"],
      ["code", "Código", "text"],
      ["type", "Tipo", "select:Casa,Apartamento,Sala comercial,Kitnet,Loja,Terreno,Galpão"],
      ["status", "Situação", "select:Disponível,Alugado,Manutenção,Vendido"],
      ["purpose", "Finalidade", "select:Locação,Venda,Locação e venda"],
      ["ownerId", "Proprietário", "entity:owners"],
      ["address", "Endereço", "text", "full"],
      ["neighborhood", "Bairro", "text"], ["city", "Cidade/UF", "text"],
      ["rentCents", "Aluguel mensal (R$)", "money"], ["condoCents", "Condomínio (R$)", "money"],
      ["bedrooms", "Quartos", "number"], ["bathrooms", "Banheiros", "number"],
      ["parking", "Vagas", "number"], ["areaM2", "Área (m²)", "number"],
      ["notes", "Observações", "textarea", "full"],
    ],
    columns: (r) => [
      `<strong>${esc(r.title)}</strong><span class="sub">${esc(r.code || "")} · ${esc(r.address || "")}, ${esc(r.neighborhood || "")} — ${esc(r.city || "")}</span>`,
      `${esc(r.type || "—")}<span class="sub">${r.bedrooms || 0} quartos · ${r.areaM2 || 0} m²</span>`,
      esc(ownerName(r.ownerId)),
      `<strong>${money(r.rentCents)}</strong>`,
      statusPill(r.status),
    ],
    headers: ["Imóvel", "Tipo", "Proprietário", "Aluguel", "Situação"],
    filterField: "status",
  },
  tenants: {
    singular: "Inquilino", plural: "Inquilinos",
    fields: [
      ["name", "Nome completo *", "text", "full"],
      ["document", "CPF/CNPJ", "text"], ["phone", "Telefone / WhatsApp", "text"],
      ["email", "E-mail", "text"], ["guarantor", "Garantia / fiador", "text"],
      ["address", "Endereço", "text", "full"],
      ["notes", "Observações", "textarea", "full"],
    ],
    columns: (r) => [
      `<strong>${esc(r.name)}</strong><span class="sub">${esc(r.document || "")}</span>`,
      `${esc(r.phone || "—")}<span class="sub">${esc(r.email || "")}</span>`,
      esc(r.guarantor || "—"),
    ],
    headers: ["Inquilino", "Contato", "Garantia"],
  },
  contracts: {
    singular: "Contrato", plural: "Contratos",
    fields: [
      ["propertyId", "Imóvel *", "entity:properties"],
      ["tenantId", "Inquilino *", "entity:tenants"],
      ["startDate", "Início *", "date"], ["endDate", "Término *", "date"],
      ["dueDay", "Dia do vencimento", "number"],
      ["rentCents", "Aluguel mensal (R$)", "money"],
      ["status", "Situação", "select:Ativo,Encerrado,Inativo"],
      ["guarantee", "Garantia", "select:Fiador,Seguro fiança,Caução,Título de capitalização,Sem garantia"],
      ["adjustment", "Reajuste", "select:IGP-M anual,IPCA anual,INPC anual,Sem reajuste"],
      ["adminFeePct", "Taxa de administração (%)", "number"],
      ["notes", "Observações", "textarea", "full"],
    ],
    columns: (r) => [
      `<strong>${esc(propertyTitle(r.propertyId))}</strong><span class="sub">${esc(tenantName(r.tenantId))}</span>`,
      `${fmtDate(r.startDate)} → ${fmtDate(r.endDate)}<span class="sub">Vence dia ${r.dueDay || 10}</span>`,
      `<strong>${money(r.rentCents)}</strong><span class="sub">${esc(r.guarantee || "")} · ${esc(r.adjustment || "")}</span>`,
      statusPill(r.status),
    ],
    headers: ["Imóvel / Inquilino", "Vigência", "Aluguel", "Situação"],
    filterField: "status",
    hint: "Ao salvar um contrato novo, as parcelas mensais de aluguel são geradas automaticamente.",
  },
  expenses: {
    singular: "Despesa", plural: "Despesas",
    fields: [
      ["description", "Descrição *", "text", "full"],
      ["category", "Categoria", "select:Manutenção,Condomínio,Operacional,Limpeza,Impostos,Marketing,Outros"],
      ["propertyId", "Imóvel (opcional)", "entity:properties:optional"],
      ["amountCents", "Valor (R$)", "money"],
      ["dueDate", "Vencimento", "date"], ["paidAt", "Data do pagamento", "date"],
      ["status", "Situação", "select:Pendente,Pago"],
      ["notes", "Observações", "textarea", "full"],
    ],
    columns: (r) => [
      `<strong>${esc(r.description)}</strong><span class="sub">${esc(r.category || "")}${r.propertyId ? ` · ${esc(propertyTitle(r.propertyId))}` : ""}</span>`,
      fmtDate(r.dueDate),
      `<strong>${money(r.amountCents)}</strong>`,
      statusPill(r.status),
    ],
    headers: ["Despesa", "Vencimento", "Valor", "Situação"],
    filterField: "status",
  },
  iptu: {
    singular: "IPTU", plural: "Controle IPTU",
    fields: [
      ["propertyId", "Imóvel *", "entity:properties"],
      ["year", "Ano *", "number"],
      ["totalCents", "Valor total (R$)", "money"],
      ["installmentsCount", "Nº de parcelas", "number"],
      ["paidCount", "Parcelas pagas", "number"],
      ["dueDate", "Vencimento", "date"],
      ["status", "Situação", "select:Pendente,Parcial,Pago"],
      ["notes", "Observações", "textarea", "full"],
    ],
    columns: (r) => [
      `<strong>${esc(propertyTitle(r.propertyId))}</strong><span class="sub">IPTU ${esc(r.year)}</span>`,
      `<strong>${money(r.totalCents)}</strong><span class="sub">${r.paidCount || 0}/${r.installmentsCount || 1} parcelas pagas</span>`,
      fmtDate(r.dueDate),
      statusPill(r.status),
    ],
    headers: ["Imóvel", "Valor", "Vencimento", "Situação"],
    filterField: "status",
  },
};

function fieldInput([name, label, type, span], record) {
  const v = record?.[name];
  let input = "";
  if (type === "textarea") {
    input = `<textarea name="${name}" rows="3">${esc(v || "")}</textarea>`;
  } else if (type.startsWith("select:")) {
    const opts = type.slice(7).split(",");
    input = `<select name="${name}">${opts.map((o) => `<option ${o === v ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>`;
  } else if (type.startsWith("entity:")) {
    const [, entity, optional] = type.split(":");
    const labelOf = (r) => r.title || r.name || `#${r.id}`;
    input = `<select name="${name}">${optional ? `<option value="">— nenhum —</option>` : ""}${state[entity]
      .map((r) => `<option value="${r.id}" ${Number(v) === r.id ? "selected" : ""}>${esc(labelOf(r))}</option>`)
      .join("")}</select>`;
  } else if (type === "money") {
    input = `<input name="${name}" inputmode="decimal" value="${moneyInput(v)}">`;
  } else if (type === "date") {
    input = `<input name="${name}" type="date" value="${esc(String(v || "").slice(0, 10))}">`;
  } else if (type === "number") {
    input = `<input name="${name}" type="number" step="any" value="${esc(v ?? "")}">`;
  } else {
    input = `<input name="${name}" value="${esc(v || "")}">`;
  }
  return `<label class="${span === "full" ? "full" : ""}">${esc(label)}${input}</label>`;
}

function openModal(html) {
  $("#modal-root").innerHTML = `<div class="modal-back"><div class="modal" role="dialog" aria-modal="true">${html}</div></div>`;
  $(".modal-back").addEventListener("click", (e) => {
    if (e.target.classList.contains("modal-back")) closeModal();
  });
}
const closeModal = () => ($("#modal-root").innerHTML = "");

function openEntityForm(entity, record = null) {
  const cfg = ENTITIES[entity];
  openModal(`
    <h3>${record ? "Editar" : "Novo"} ${cfg.singular}</h3>
    ${cfg.hint && !record ? `<p class="muted small">${esc(cfg.hint)}</p>` : ""}
    <form id="entity-form"><div class="form-grid">
      ${cfg.fields.map((f) => fieldInput(f, record)).join("")}
    </div>
    <p class="error" id="form-error"></p>
    <div class="modal-actions">
      <button type="button" class="btn light" id="cancel-btn">Cancelar</button>
      <button type="submit" class="btn">Salvar</button>
    </div></form>`);
  $("#cancel-btn").addEventListener("click", closeModal);
  $("#entity-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const out = record ? { id: record.id } : {};
    for (const [name, , type] of cfg.fields) {
      const raw = fd.get(name);
      if (type === "money") out[name] = parseMoney(raw);
      else if (type === "number") out[name] = raw === "" ? 0 : Number(raw);
      else if (type.startsWith("entity:")) out[name] = raw ? Number(raw) : null;
      else out[name] = String(raw || "").trim();
    }
    if (entity === "contracts" && (!out.propertyId || !out.tenantId || !out.startDate || !out.endDate)) {
      $("#form-error").textContent = "Preencha imóvel, inquilino, início e término.";
      return;
    }
    try {
      await api("/save", { method: "POST", body: JSON.stringify({ entity, record: out }) });
      await loadState();
      closeModal();
      toast(`${cfg.singular} salvo com sucesso.`);
      render();
    } catch (err) {
      $("#form-error").textContent = err.message;
    }
  });
}

async function deleteEntity(entity, id) {
  const cfg = ENTITIES[entity];
  if (!confirm(`Excluir este ${cfg.singular.toLowerCase()}? Essa ação não pode ser desfeita.`)) return;
  try {
    await api("/delete", { method: "POST", body: JSON.stringify({ entity, id }) });
    await loadState();
    toast(`${cfg.singular} excluído.`);
    render();
  } catch (err) {
    toast(err.message, true);
  }
}

function toolbarHTML(entity) {
  const cfg = ENTITIES[entity];
  let filter = "";
  if (cfg.filterField) {
    const values = [...new Set(state[entity].map((r) => r[cfg.filterField]).filter(Boolean))];
    filter = `<select id="list-filter"><option value="">Todas as situações</option>${values
      .map((v) => `<option ${v === listFilter ? "selected" : ""}>${esc(v)}</option>`)
      .join("")}</select>`;
  }
  return `<div class="toolbar">
    <input class="search" id="list-search" placeholder="🔎 Buscar em ${cfg.plural.toLowerCase()}..." value="${esc(searchTerm)}">
    ${filter}
    <button class="btn" id="new-btn">+ Novo ${cfg.singular}</button>
  </div>`;
}

function bindToolbar(entity) {
  $("#new-btn").addEventListener("click", () => openEntityForm(entity));
  $("#list-search").addEventListener("input", (e) => {
    searchTerm = e.target.value;
    render();
    const input = $("#list-search");
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  });
  const f = $("#list-filter");
  if (f) f.addEventListener("change", (e) => { listFilter = e.target.value; render(); });
}

function viewEntity(entity) {
  const cfg = ENTITIES[entity];
  let rows = state[entity];
  if (listFilter && cfg.filterField) rows = rows.filter((r) => r[cfg.filterField] === listFilter);
  if (searchTerm) {
    const term = searchTerm.toLowerCase();
    rows = rows.filter((r) => JSON.stringify(r).toLowerCase().includes(term));
  }
  $("#content").innerHTML = `
    ${toolbarHTML(entity)}
    <div class="table-wrap">${rows.length ? `<table>
      <thead><tr>${cfg.headers.map((h) => `<th>${h}</th>`).join("")}<th style="text-align:right">Ações</th></tr></thead>
      <tbody>${rows.map((r) => `<tr>${cfg.columns(r).map((c) => `<td>${c}</td>`).join("")}
        <td><div class="row-actions">
          <button class="btn light sm" data-edit="${r.id}">Editar</button>
          <button class="btn danger sm" data-del="${r.id}">Excluir</button>
        </div></td></tr>`).join("")}
      </tbody></table>` : `<div class="empty">Nenhum registro encontrado.<br><span class="small">Use o botão “+ Novo ${cfg.singular}” para cadastrar.</span></div>`}
    </div>
    <p class="muted small">${rows.length} registro(s)</p>`;
  bindToolbar(entity);
  $("#content").querySelectorAll("[data-edit]").forEach((b) =>
    b.addEventListener("click", () => openEntityForm(entity, byId(entity, b.dataset.edit)))
  );
  $("#content").querySelectorAll("[data-del]").forEach((b) =>
    b.addEventListener("click", () => deleteEntity(entity, Number(b.dataset.del)))
  );
}

/* ---------- aluguéis ---------- */
function whatsappLink(inst) {
  const c = contractOf(inst);
  const tenant = byId("tenants", c?.tenantId);
  const phone = String(tenant?.phone || "").replace(/\D/g, "");
  if (!phone) return "";
  const calc = lateCalc(inst);
  const msg =
    `Olá, ${tenant.name}! Aqui é da Naiara Maison. ` +
    `O aluguel de ${propertyTitle(c.propertyId)} com vencimento em ${fmtDate(inst.dueDate)} ` +
    `está em aberto no valor de ${money(calc.total)}` +
    (calc.days ? ` (inclui multa e juros de ${calc.days} dias de atraso)` : "") +
    `. Pode nos enviar o comprovante após o pagamento? Obrigado!`;
  const full = phone.startsWith("55") ? phone : `55${phone}`;
  return `https://wa.me/${full}?text=${encodeURIComponent(msg)}`;
}

function viewInstallments() {
  const today = todayISO();
  let rows = [...state.installments].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  if (listFilter === "Pago") rows = rows.filter((i) => i.status === "Pago");
  else if (listFilter === "Atrasado") rows = rows.filter((i) => i.status !== "Pago" && i.dueDate < today);
  else if (listFilter === "Pendente") rows = rows.filter((i) => i.status !== "Pago" && i.dueDate >= today);
  if (searchTerm) {
    const term = searchTerm.toLowerCase();
    rows = rows.filter((i) => {
      const c = contractOf(i);
      return `${tenantName(c?.tenantId)} ${propertyTitle(c?.propertyId)} ${i.refMonth}`.toLowerCase().includes(term);
    });
  }
  $("#content").innerHTML = `
    <div class="toolbar">
      <input class="search" id="list-search" placeholder="🔎 Buscar por inquilino, imóvel ou mês (2026-12)..." value="${esc(searchTerm)}">
      <select id="list-filter">
        ${["", "Pendente", "Atrasado", "Pago"].map((v) =>
          `<option value="${v}" ${v === listFilter ? "selected" : ""}>${v || "Todas as situações"}</option>`).join("")}
      </select>
    </div>
    <div class="table-wrap">${rows.length ? `<table>
      <thead><tr><th>Inquilino / Imóvel</th><th>Vencimento</th><th>Valor</th><th>Situação</th><th style="text-align:right">Ações</th></tr></thead>
      <tbody>${rows.map((i) => {
        const c = contractOf(i);
        const calc = lateCalc(i);
        const overdue = i.status !== "Pago" && i.dueDate < today;
        const wa = whatsappLink(i);
        return `<tr>
          <td><strong>${esc(tenantName(c?.tenantId))}</strong><span class="sub">${esc(propertyTitle(c?.propertyId))} · ref. ${esc(i.refMonth)}</span></td>
          <td>${fmtDate(i.dueDate)}${overdue ? `<span class="sub red">${calc.days} dias de atraso</span>` : ""}</td>
          <td><strong>${money(i.status === "Pago" ? i.paidCents || i.amountCents : calc.total)}</strong>
            ${overdue && calc.total !== i.amountCents ? `<span class="sub">base ${money(i.amountCents)} + multa ${money(calc.fee)} + juros ${money(calc.interest)}</span>` : ""}
            ${i.status === "Pago" ? `<span class="sub">pago em ${fmtDate(i.paidAt)} · ${esc(i.payMethod || "")}</span>` : ""}</td>
          <td>${i.status === "Pago" ? statusPill("Pago") : overdue ? `<span class="pill red">Atrasado</span>` : statusPill("Pendente")}</td>
          <td><div class="row-actions">
            ${i.status !== "Pago" ? `<button class="btn sm" data-pay="${i.id}">Receber</button>` : ""}
            ${i.status !== "Pago" && wa ? `<a class="btn light sm" style="text-decoration:none" target="_blank" rel="noopener" href="${wa}">WhatsApp</a>` : ""}
            ${i.status === "Pago" ? `<button class="btn light sm" data-receipt="${i.id}">Recibo</button>
              <button class="btn danger sm" data-undo="${i.id}">Desfazer</button>` : ""}
          </div></td></tr>`;
      }).join("")}</tbody></table>` : `<div class="empty">Nenhuma parcela encontrada.</div>`}
    </div>
    <p class="muted small">${rows.length} parcela(s) · multa de ${esc(state.settings.lateFeePct || 2)}% + juros de ${esc(state.settings.monthlyInterestPct || 1)}% ao mês (configurável)</p>`;

  $("#list-search").addEventListener("input", (e) => {
    searchTerm = e.target.value; render();
    const input = $("#list-search"); input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  });
  $("#list-filter").addEventListener("change", (e) => { listFilter = e.target.value; render(); });
  $("#content").querySelectorAll("[data-pay]").forEach((b) =>
    b.addEventListener("click", () => openPayForm(byId("installments", b.dataset.pay))));
  $("#content").querySelectorAll("[data-receipt]").forEach((b) =>
    b.addEventListener("click", () => openReceipt(byId("installments", b.dataset.receipt))));
  $("#content").querySelectorAll("[data-undo]").forEach((b) =>
    b.addEventListener("click", async () => {
      if (!confirm("Desfazer o recebimento desta parcela?")) return;
      await api("/pay-installment", { method: "POST", body: JSON.stringify({ id: Number(b.dataset.undo), status: "Pendente" }) });
      await loadState(); toast("Recebimento desfeito."); render();
    }));
}

function openPayForm(inst) {
  const c = contractOf(inst);
  const calc = lateCalc(inst);
  openModal(`
    <h3>Receber aluguel</h3>
    <p class="muted">${esc(tenantName(c?.tenantId))} · ${esc(propertyTitle(c?.propertyId))}<br>
    Vencimento ${fmtDate(inst.dueDate)} · valor base ${money(inst.amountCents)}
    ${calc.days ? `<br>Multa ${money(calc.fee)} + juros ${money(calc.interest)} (${calc.days} dias de atraso)` : ""}</p>
    <form id="pay-form"><div class="form-grid">
      <label>Valor recebido (R$)<input name="amount" inputmode="decimal" value="${moneyInput(calc.total)}"></label>
      <label>Data do pagamento<input name="paidAt" type="date" value="${todayISO()}"></label>
      <label>Forma de pagamento<select name="method">
        ${["Pix", "Transferência", "Boleto", "Dinheiro", "Cartão"].map((m) => `<option>${m}</option>`).join("")}
      </select></label>
    </div>
    <div class="modal-actions">
      <button type="button" class="btn light" id="cancel-btn">Cancelar</button>
      <button type="submit" class="btn">Confirmar recebimento</button>
    </div></form>`);
  $("#cancel-btn").addEventListener("click", closeModal);
  $("#pay-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await api("/pay-installment", {
        method: "POST",
        body: JSON.stringify({
          id: inst.id, status: "Pago", paidAt: fd.get("paidAt"),
          paidCents: parseMoney(fd.get("amount")), payMethod: fd.get("method"),
        }),
      });
      await loadState(); closeModal(); toast("Aluguel recebido. Recibo disponível em Recibos."); render();
    } catch (err) { toast(err.message, true); }
  });
}

/* ---------- recibos ---------- */
function receiptHTML(inst) {
  const c = contractOf(inst);
  const prop = byId("properties", c?.propertyId);
  const company = state.settings.companyName || "Naiara Maison";
  return `<div class="receipt print-area">
    <h3>${esc(company.toUpperCase())}</h3>
    <p style="text-align:center" class="muted">${esc(state.settings.companyTagline || "Gestão Imobiliária")}</p>
    <h3>RECIBO DE ALUGUEL</h3>
    <p>Recebemos de <strong>${esc(tenantName(c?.tenantId))}</strong> a importância de
    <strong>${money(inst.paidCents || inst.amountCents)}</strong>, referente ao aluguel do imóvel
    <strong>${esc(prop?.title || "")}</strong> (${esc(prop?.address || "")}, ${esc(prop?.neighborhood || "")} — ${esc(prop?.city || "")}),
    competência <strong>${esc(inst.refMonth)}</strong>, com vencimento em ${fmtDate(inst.dueDate)}.</p>
    <p>Pagamento realizado em <strong>${fmtDate(inst.paidAt)}</strong> via <strong>${esc(inst.payMethod || "Pix")}</strong>.</p>
    <p style="margin-top:44px">________________________________________<br>${esc(company)} — Administração</p>
    <p class="muted small">Recibo nº ${inst.id} · emitido pelo sistema ${esc(company)} (ambiente de teste)</p>
  </div>`;
}

function openReceipt(inst) {
  openModal(`${receiptHTML(inst)}
    <div class="modal-actions" style="margin-top:16px">
      <button class="btn light" id="close-btn">Fechar</button>
      <button class="btn" id="print-btn">🖨 Imprimir / salvar PDF</button>
    </div>`);
  $("#close-btn").addEventListener("click", closeModal);
  $("#print-btn").addEventListener("click", () => window.print());
}

function viewReceipts() {
  let rows = state.installments
    .filter((i) => i.status === "Pago")
    .sort((a, b) => String(b.paidAt).localeCompare(String(a.paidAt)));
  if (searchTerm) {
    const term = searchTerm.toLowerCase();
    rows = rows.filter((i) => {
      const c = contractOf(i);
      return `${tenantName(c?.tenantId)} ${propertyTitle(c?.propertyId)} ${i.refMonth}`.toLowerCase().includes(term);
    });
  }
  $("#content").innerHTML = `
    <div class="toolbar"><input class="search" id="list-search" placeholder="🔎 Buscar recibo por inquilino, imóvel ou mês..." value="${esc(searchTerm)}"></div>
    <div class="table-wrap">${rows.length ? `<table>
      <thead><tr><th>Recibo</th><th>Inquilino / Imóvel</th><th>Competência</th><th>Valor</th><th style="text-align:right">Ações</th></tr></thead>
      <tbody>${rows.map((i) => { const c = contractOf(i); return `<tr>
        <td>#${i.id}<span class="sub">${fmtDate(i.paidAt)}</span></td>
        <td><strong>${esc(tenantName(c?.tenantId))}</strong><span class="sub">${esc(propertyTitle(c?.propertyId))}</span></td>
        <td>${esc(i.refMonth)}</td><td><strong>${money(i.paidCents || i.amountCents)}</strong></td>
        <td><div class="row-actions"><button class="btn light sm" data-receipt="${i.id}">Ver / imprimir</button></div></td>
      </tr>`; }).join("")}</tbody></table>` : `<div class="empty">Nenhum recibo ainda. Recibos são gerados ao receber um aluguel.</div>`}
    </div>`;
  $("#list-search").addEventListener("input", (e) => {
    searchTerm = e.target.value; render();
    const input = $("#list-search"); input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  });
  $("#content").querySelectorAll("[data-receipt]").forEach((b) =>
    b.addEventListener("click", () => openReceipt(byId("installments", b.dataset.receipt))));
}

/* ---------- modelo de contrato ---------- */
function contractText(c) {
  const prop = byId("properties", c.propertyId);
  const tenant = byId("tenants", c.tenantId);
  const owner = byId("owners", prop?.ownerId);
  const company = state.settings.companyName || "Naiara Maison";
  return `CONTRATO DE LOCAÇÃO RESIDENCIAL/COMERCIAL

LOCADOR(A): ${owner?.name || "________________"}, documento ${owner?.document || "________________"},
representado(a) pela administradora ${company}.

LOCATÁRIO(A): ${tenant?.name || "________________"}, documento ${tenant?.document || "________________"},
telefone ${tenant?.phone || "________________"}.

IMÓVEL: ${prop?.title || "________________"}, situado em ${prop?.address || "________________"},
${prop?.neighborhood || ""} — ${prop?.city || ""}.

CLÁUSULA 1ª — DO PRAZO
A locação terá início em ${fmtDate(c.startDate)} e término em ${fmtDate(c.endDate)},
podendo ser renovada mediante acordo entre as partes.

CLÁUSULA 2ª — DO ALUGUEL
O aluguel mensal é de ${money(c.rentCents)}, com vencimento no dia ${c.dueDay || 10} de cada mês,
reajustável anualmente pelo índice ${c.adjustment || "IGP-M"}.

CLÁUSULA 3ª — DA GARANTIA
Garantia prestada: ${c.guarantee || "________________"}.

CLÁUSULA 4ª — DO ATRASO
Em caso de atraso, incidirão multa de ${state.settings.lateFeePct || 2}% e juros de
${state.settings.monthlyInterestPct || 1}% ao mês, proporcionais aos dias de atraso.

CLÁUSULA 5ª — DAS DESPESAS
IPTU, condomínio e demais encargos seguirão o acordado entre as partes e a Lei do Inquilinato (Lei nº 8.245/91).

E, por estarem de acordo, assinam as partes o presente instrumento.

Local e data: ____________________, ______ de __________________ de __________.


________________________________________
LOCADOR(A) / ${company}


________________________________________
LOCATÁRIO(A)`;
}

function viewTemplate() {
  const contracts = state.contracts;
  $("#content").innerHTML = `
    <div class="toolbar">
      <select id="template-contract" style="flex:1;min-width:240px">
        ${contracts.map((c) => `<option value="${c.id}">${esc(propertyTitle(c.propertyId))} — ${esc(tenantName(c.tenantId))}</option>`).join("")}
      </select>
      <button class="btn light" id="template-download">⬇ Baixar (.txt)</button>
      <button class="btn" id="template-print">🖨 Imprimir</button>
    </div>
    ${contracts.length
      ? `<div class="contract-doc print-area" id="template-doc"></div>`
      : `<div class="empty">Cadastre um contrato para gerar o modelo preenchido.</div>`}
    <p class="muted small">Modelo básico de demonstração. Antes de usar com clientes reais, revise com um advogado.</p>`;
  if (!contracts.length) return;
  const renderDoc = () => {
    const c = byId("contracts", $("#template-contract").value);
    $("#template-doc").textContent = contractText(c);
  };
  $("#template-contract").addEventListener("change", renderDoc);
  renderDoc();
  $("#template-print").addEventListener("click", () => window.print());
  $("#template-download").addEventListener("click", () => {
    const blob = new Blob([$("#template-doc").textContent], { type: "text/plain;charset=utf-8" });
    downloadBlob(blob, "modelo-de-contrato.txt");
  });
}

function downloadBlob(blob, filename) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function downloadCSV(filename, rows) {
  const csv = rows
    .map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(";"))
    .join("\r\n");
  downloadBlob(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }), filename);
}

/* ---------- relatórios ---------- */
function viewReports() {
  const month = reportMonth || todayISO().slice(0, 7);
  const paid = state.installments.filter((i) => i.status === "Pago" && i.refMonth === month);
  const received = paid.reduce((s, i) => s + (i.paidCents || i.amountCents), 0);
  const expenses = state.expenses
    .filter((e) => e.status === "Pago" && String(e.paidAt || e.dueDate).startsWith(month))
    .reduce((s, e) => s + Number(e.amountCents || 0), 0);
  const overdue = state.installments.filter((i) => i.status !== "Pago" && i.dueDate < todayISO());

  const byOwner = state.owners.map((owner) => {
    const mine = paid.filter((i) => {
      const c = contractOf(i);
      return byId("properties", c?.propertyId)?.ownerId === owner.id;
    });
    const gross = mine.reduce((s, i) => s + (i.paidCents || i.amountCents), 0);
    const fee = mine.reduce((s, i) => {
      const c = contractOf(i);
      return s + Math.round(((i.paidCents || i.amountCents) * Number(c?.adminFeePct ?? state.settings.adminFeePct ?? 10)) / 100);
    }, 0);
    return { owner, count: mine.length, gross, fee, net: gross - fee };
  });

  $("#content").innerHTML = `
    <div class="toolbar">
      <label style="margin:0">Competência <input type="month" id="report-month" value="${month}" style="width:auto"></label>
      <span style="flex:1"></span>
      <button class="btn light" id="csv-rents">⬇ Aluguéis (CSV)</button>
      <button class="btn light" id="csv-props">⬇ Imóveis (CSV)</button>
      <button class="btn light" id="csv-owners">⬇ Repasses (CSV)</button>
    </div>
    <div class="kpis">
      <div class="kpi"><div class="label">Recebido no mês</div><div class="value green">${money(received)}</div><div class="sub">${paid.length} aluguel(is)</div></div>
      <div class="kpi"><div class="label">Despesas pagas no mês</div><div class="value red">${money(expenses)}</div><div class="sub">Operacional</div></div>
      <div class="kpi"><div class="label">Saldo do mês</div><div class="value">${money(received - expenses)}</div><div class="sub">Recebido − despesas</div></div>
      <div class="kpi"><div class="label">Inadimplência atual</div><div class="value orange">${money(overdue.reduce((s, i) => s + i.amountCents, 0))}</div><div class="sub">${overdue.length} parcela(s) vencida(s)</div></div>
    </div>
    <div class="card">
      <h3>💼 Repasse por proprietário — ${esc(month)}</h3>
      <div class="table-wrap" style="border:0"><table>
        <thead><tr><th>Proprietário</th><th>Aluguéis</th><th>Bruto</th><th>Taxa adm.</th><th>Repasse líquido</th></tr></thead>
        <tbody>${byOwner.map((r) => `<tr>
          <td><strong>${esc(r.owner.name)}</strong><span class="sub">${esc(r.owner.bankInfo || "")}</span></td>
          <td>${r.count}</td><td>${money(r.gross)}</td><td>${money(r.fee)}</td>
          <td><strong>${money(r.net)}</strong></td></tr>`).join("")}
        </tbody></table></div>
    </div>`;

  $("#report-month").addEventListener("change", (e) => { reportMonth = e.target.value; render(); });
  $("#csv-rents").addEventListener("click", () =>
    downloadCSV(`alugueis-${month}.csv`, [
      ["Inquilino", "Imóvel", "Referência", "Vencimento", "Valor", "Situação", "Pago em", "Valor pago", "Forma"],
      ...state.installments.map((i) => { const c = contractOf(i); return [
        tenantName(c?.tenantId), propertyTitle(c?.propertyId), i.refMonth, fmtDate(i.dueDate),
        (i.amountCents / 100).toFixed(2).replace(".", ","), i.status, fmtDate(i.paidAt),
        ((i.paidCents || 0) / 100).toFixed(2).replace(".", ","), i.payMethod || "",
      ]; }),
    ]));
  $("#csv-props").addEventListener("click", () =>
    downloadCSV("imoveis.csv", [
      ["Código", "Imóvel", "Tipo", "Endereço", "Bairro", "Cidade", "Proprietário", "Aluguel", "Situação"],
      ...state.properties.map((p) => [p.code, p.title, p.type, p.address, p.neighborhood, p.city,
        ownerName(p.ownerId), (p.rentCents / 100).toFixed(2).replace(".", ","), p.status]),
    ]));
  $("#csv-owners").addEventListener("click", () =>
    downloadCSV(`repasses-${month}.csv`, [
      ["Proprietário", "Aluguéis", "Bruto", "Taxa adm.", "Repasse líquido"],
      ...byOwner.map((r) => [r.owner.name, r.count,
        (r.gross / 100).toFixed(2).replace(".", ","),
        (r.fee / 100).toFixed(2).replace(".", ","),
        (r.net / 100).toFixed(2).replace(".", ",")]),
    ]));
}

/* ---------- configurações ---------- */
function viewSettings() {
  const s = state.settings;
  $("#content").innerHTML = `
    <div class="grid2">
      <div class="card">
        <h3>🏢 Empresa e parâmetros</h3>
        <form id="settings-form">
          <label>Nome da empresa<input name="companyName" value="${esc(s.companyName || "Naiara Maison")}"></label>
          <label>Slogan<input name="companyTagline" value="${esc(s.companyTagline || "")}"></label>
          <div class="form-grid">
            <label>Taxa de administração padrão (%)<input name="adminFeePct" type="number" step="any" value="${esc(s.adminFeePct || 10)}"></label>
            <label>Multa por atraso (%)<input name="lateFeePct" type="number" step="any" value="${esc(s.lateFeePct || 2)}"></label>
            <label>Juros ao mês (%)<input name="monthlyInterestPct" type="number" step="any" value="${esc(s.monthlyInterestPct || 1)}"></label>
          </div>
          <button class="btn" type="submit">Salvar configurações</button>
        </form>
      </div>
      <div class="card">
        <h3>🔐 Acesso e dados</h3>
        <p class="muted">Usuário administrador: <strong>naiara.admin</strong><br>
        A senha é definida pela variável de ambiente <code>ADMIN_PASSWORD</code> no Netlify
        (Site settings → Environment variables). Para trocar a senha, altere a variável e faça um novo deploy.</p>
        <p class="muted">Este ambiente começa com <strong>dados fictícios de demonstração</strong>.
        Antes de cadastrar a carteira real, limpe os dados abaixo.</p>
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <button class="btn danger" id="clear-btn">🗑 Limpar todos os dados</button>
          <button class="btn light" id="seed-btn">↩ Restaurar dados fictícios</button>
        </div>
      </div>
    </div>`;
  $("#settings-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const values = Object.fromEntries(new FormData(e.target).entries());
    try {
      await api("/settings", { method: "POST", body: JSON.stringify({ values }) });
      await loadState();
      $("#brand-name").textContent = (state.settings.companyName || "NAIARA MAISON").toUpperCase();
      toast("Configurações salvas.");
    } catch (err) { toast(err.message, true); }
  });
  $("#clear-btn").addEventListener("click", async () => {
    if (!confirm("Apagar TODOS os dados (proprietários, imóveis, contratos, aluguéis...)?")) return;
    if (!confirm("Tem certeza? Essa ação não pode ser desfeita.")) return;
    try {
      await api("/clear-data", { method: "POST", body: "{}" });
      await loadState(); toast("Dados apagados. Sistema pronto para a carteira real."); navigate("dashboard");
    } catch (err) { toast(err.message, true); }
  });
  $("#seed-btn").addEventListener("click", async () => {
    try {
      await api("/seed-demo", { method: "POST", body: "{}" });
      await loadState(); toast("Dados fictícios restaurados."); navigate("dashboard");
    } catch (err) { toast(err.message, true); }
  });
}

/* ---------- início / login ---------- */
async function enterApp() {
  await loadState();
  $("#login-view").hidden = true;
  $("#app-view").hidden = false;
  $("#brand-name").textContent = (state.settings.companyName || "NAIARA MAISON").toUpperCase();
  navigate("dashboard");
}

async function init() {
  $("#toggle-pass").addEventListener("click", () => {
    const input = $("#login-pass");
    input.type = input.type === "password" ? "text" : "password";
  });
  $("#menu-btn").addEventListener("click", () => {
    $("#sidebar").classList.add("open");
    $("#scrim").hidden = false;
  });
  $("#scrim").addEventListener("click", () => {
    $("#sidebar").classList.remove("open");
    $("#scrim").hidden = true;
  });
  $("#logout-btn").addEventListener("click", async () => {
    await api("/logout", { method: "POST", body: "{}" }).catch(() => {});
    location.reload();
  });
  $("#login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("#login-error").textContent = "";
    try {
      await api("/login", {
        method: "POST",
        body: JSON.stringify({ username: $("#login-user").value, password: $("#login-pass").value }),
      });
      await enterApp();
    } catch (err) {
      $("#login-error").textContent = err.message;
    }
  });

  try {
    await enterApp();
  } catch {
    $("#app-view").hidden = true;
    $("#login-view").hidden = false;
  }
}

init();
