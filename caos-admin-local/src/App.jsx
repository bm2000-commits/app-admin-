import React, { useEffect, useMemo, useState } from "react";

/**
 * Caos Admin (single-file React app)
 * Local-only build with Vite. Data persists in localStorage; backups via JSON.
 */

// ------------------------ Utilities ------------------------
const STORAGE_KEY = "cafe-payroll-tips-v3";

const fmtMoney = (n) => (isNaN(n) ? "—" : n.toLocaleString(undefined, { style: "currency", currency: "MXN" }));
const toNumber = (v, def = 0) => (v === "" || v === null || v === undefined ? def : Number(v));

function parseTimeToDate(dateStr, timeStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const [hh, mm] = timeStr.split(":").map(Number);
  return new Date(y, m - 1, d, hh, mm, 0, 0);
}

function diffHours(start, end) {
  const ms = end - start;
  return Math.max(0, ms / 1000 / 3600);
}

function sameDayISO(d) {
  const dt = new Date(d);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const da = String(dt.getDate()).padStart(2, "0");
  return `${y}-${m}-${da}`;
}

function within(dateStr, startISO, endISO) {
  return (!startISO || dateStr >= startISO) && (!endISO || dateStr <= endISO);
}

function download(filename, text) {
  const blob = new Blob([text], { type: "text/plain;charset=utf-8;" });
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.setAttribute("href", url);
  link.setAttribute("download", filename);
  link.style.visibility = "hidden";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

async function saveFilePicker(suggestedName, contents, mime = "application/json") {
  try {
    if ("showSaveFilePicker" in window) {
      const opts = {
        suggestedName,
        types: [{ description: "Archivo", accept: { [mime]: [".json", ".txt", ".html", ".csv"] } }],
      };
      const handle = await window.showSaveFilePicker(opts);
      const writable = await handle.createWritable();
      await writable.write(new Blob([contents], { type: mime }));
      await writable.close();
      return true;
    }
  } catch (e) {
    console.warn("saveFilePicker falló, usando descarga", e);
  }
  download(suggestedName, contents);
  return false;
}

function openPrintWindow(html) {
  const blob = new Blob([html], { type: "text/html" });
  const url = URL.createObjectURL(blob);
  const win = window.open(url, "_blank");
  setTimeout(() => win && win.print && win.print(), 400);
}

// Calendario helpers
function startOfMonth(date) { return new Date(date.getFullYear(), date.getMonth(), 1); }
function endOfMonth(date) { return new Date(date.getFullYear(), date.getMonth() + 1, 0); }
function addDays(date, days) { const d = new Date(date); d.setDate(d.getDate() + days); return d; }
function startOfWeek(date, weekStart = 1) {
  const d = new Date(date);
  const day = d.getDay();
  const diff = (day - weekStart + 7) % 7;
  d.setDate(d.getDate() - diff);
  d.setHours(0,0,0,0);
  return d;
}
function getWeeksForMonth(date, weekStart = 1) {
  const first = startOfWeek(startOfMonth(date), weekStart);
  const last = endOfMonth(date);
  const weeks = [];
  let curr = new Date(first);
  while (curr <= last || weeks.length < 6) {
    const week = [];
    for (let i=0;i<7;i++) { week.push(new Date(curr)); curr = addDays(curr, 1); }
    weeks.push(week);
    if (curr.getMonth() > date.getMonth() && curr.getDate() >= 7) break;
  }
  return weeks;
}

// ------------------------ Data Models ------------------------
const defaultState = {
  version: 3,
  employees: [],
  shifts: [],
  tips: [],
  calendar_meta: [],
  receipts_log: [],
  settings: {
    workweekStart: 1,
    otDailyThreshold: 8,
    otWeeklyThreshold: 40,
    otMultiplier: 2,
    tipMethod: "hours",
    tipPoolPct: 100,
    cardFeePct: 0,
    includeInactiveInTips: false,
    folio: {
      pattern: "REC-{YYYY}{MM}-####",
      reset: "annual",
      last_counter: 0,
      last_year: new Date().getFullYear(),
    },
    tags: [
      { id: "tag_event", name: "Evento", color: "#3b82f6" },
      { id: "tag_busy", name: "Día fuerte", color: "#f59e0b" },
      { id: "tag_stock", name: "Inventario", color: "#8b5cf6" },
      { id: "tag_maint", name: "Mantenimiento", color: "#6b7280" },
      { id: "tag_short", name: "Personal corto", color: "#ef4444" },
      { id: "tag_train", name: "Capacitación", color: "#22c55e" },
    ],
  },
};

const uid = () => Math.random().toString(36).slice(2, 10);

export default function App() {
  const [data, setData] = useState(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      try { return migrate(JSON.parse(saved)); } catch {}
    }
    return defaultState;
  });

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  }, [data]);

  const [tab, setTab] = useState("calendar");
  const [range, setRange] = useState(() => ({
    start: new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10),
    end: new Date().toISOString().slice(0, 10),
  }));
  const calc = useMemo(() => buildCalculations(data, range), [data, range]);

  function addEmployee() {
    const e = { id: uid(), name: "", role: "Barista", hourlyRate: 60, active: true };
    setData((d) => ({ ...d, employees: [...d.employees, e] }));
  }
  function addShift() {
    if (data.employees.length === 0) return alert("Primero agrega empleados.");
    const s = { id: uid(), employeeId: data.employees[0].id, date: new Date().toISOString().slice(0, 10), start: "08:00", end: "16:00", breakMin: 0 };
    setData((d) => ({ ...d, shifts: [s, ...d.shifts] }));
  }
  function addTip() {
    const t = { id: uid(), date: new Date().toISOString().slice(0, 10), cash: 0, card: 0, note: "" };
    setData((d) => ({ ...d, tips: [t, ...d.tips] }));
  }

  async function backupAll() {
    const fileName = `cafe-backup_${new Date().toISOString().replace(/[:T]/g, "-").slice(0,16)}.json`;
    const contents = JSON.stringify(data, null, 2);
    await saveFilePicker(fileName, contents, "application/json");
  }
  function exportCSV() {
    const rows = [
      ["Empleado", "Rol", "Horas reg", "Horas extra", "Sueldo base", "Pago horas extra", "Total sueldo", "Propinas", "Pago total"],
      ...calc.payroll.map((p) => [
        p.name, p.role, p.regularHours.toFixed(2), p.overtimeHours.toFixed(2),
        p.basePay.toFixed(2), p.otPay.toFixed(2), p.grossPay.toFixed(2),
        p.tipsAllocated.toFixed(2), p.totalPay.toFixed(2),
      ]),
      [],
      ["Periodo", `${range.start} a ${range.end}`],
      ["Tips (efectivo)", calc.tipsInRange.cash.toFixed(2)],
      ["Tips (tarjeta)", calc.tipsInRange.card.toFixed(2)],
      ["Fee tarjeta %", data.settings.cardFeePct],
      ["Tips netos al pool", calc.tipsPoolNet.toFixed(2)],
      ["Método propinas", methodLabel(data.settings.tipMethod)],
    ];
    const csv = rows.map(r => r.map(c => `"${String(c).replaceAll('"','""')}"`).join(",")).join("\\n");
    download(`nomina_propinas_${range.start}_a_${range.end}.csv`, csv);
  }
  async function restoreAll(file) {
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      const migrated = migrate(json);
      setData(migrated);
      alert("Datos restaurados correctamente.");
    } catch (e) {
      alert("No se pudo restaurar el archivo.");
    }
  }

  function nextFolio(dateISO) {
    const s = {...data.settings};
    const year = new Date(dateISO).getFullYear();
    if (s.folio.reset === "annual" && s.folio.last_year !== year) {
      s.folio.last_counter = 0;
      s.folio.last_year = year;
    }
    s.folio.last_counter = Number(s.folio.last_counter || 0) + 1;
    const folio = formatFolio(s.folio.pattern, s.folio.last_counter, dateISO);
    setData((d) => ({ ...d, settings: { ...d.settings, folio: s.folio } }));
    return folio;
  }
  function formatFolio(pattern, counter, dateISO) {
    const d = new Date(dateISO);
    const YYYY = String(d.getFullYear());
    const MM = String(d.getMonth() + 1).padStart(2, '0');
    const DD = String(d.getDate()).padStart(2, '0');
    const match = pattern.match(/#+/);
    const width = match ? match[0].length : 4;
    const padded = String(counter).padStart(width, '0');
    return pattern.replace("{YYYY}", YYYY).replace("{MM}", MM).replace("{DD}", DD).replace(/#+/, padded);
  }
  function buildReceiptHTML(calc, range, branding, folioMap) {
    const styles = `
      <style>*{box-sizing:border-box}body{font-family:ui-sans-serif,system-ui,Segoe UI,Roboto,Arial;margin:24px}
      h1{font-size:18px;margin:0 0 8px} .meta{color:#555;font-size:12px;margin-bottom:16px}
      .card{border:1px solid #ddd;border-radius:12px;padding:16px;margin:0 0 16px}
      .row{display:flex;justify-content:space-between;margin:4px 0}
      .tot{font-weight:700}.small{font-size:12px;color:#555}
      .sign{margin-top:16px;display:flex;gap:16px}.line{border-top:1px solid #aaa;height:0;margin-top:32px}
      .hdr{display:flex;align-items:center;gap:12px;margin:0 0 8px}
      .logo{height:36px}
      @media print{.page-break{page-break-after:always}}
      </style>`;
    const logo = branding?.logo_dataurl ? `<img class="logo" src="${branding.logo_dataurl}" alt="logo"/>` : "";
    const header = `<div class="hdr">${logo}<h1>Recibos de pago</h1></div><div class="meta">Periodo ${range.start} a ${range.end}</div>`;
    const blocks = calc.payroll.map((p, i) => {
      const folio = folioMap[p.employeeId];
      return `
      <div class="card${i < calc.payroll.length - 1 ? ' page-break' : ''}">
        <div class="row"><div><strong>Folio:</strong> ${folio}</div><div><strong>Periodo:</strong> ${range.start} a ${range.end}</div></div>
        <div class="row"><div><strong>Empleado:</strong> ${p.name}</div><div><strong>Rol:</strong> ${p.role || ''}</div></div>
        <div class="row"><div>Horas reg:</div><div>${p.regularHours.toFixed(2)}</div></div>
        <div class="row"><div>Horas extra:</div><div>${p.overtimeHours.toFixed(2)}</div></div>
        <div class="row"><div>Sueldo base:</div><div>${fmtMoney(p.basePay)}</div></div>
        <div class="row"><div>Pago horas extra:</div><div>${fmtMoney(p.otPay)}</div></div>
        <div class="row tot"><div>Total sueldo:</div><div>${fmtMoney(p.grossPay)}</div></div>
        <div class="row"><div>Propinas asignadas:</div><div>${fmtMoney(p.tipsAllocated)}</div></div>
        <div class="row tot"><div>Total a pagar:</div><div>${fmtMoney(p.totalPay)}</div></div>
        <div class="small">Notas: Método de propinas: ${methodLabel(data.settings.tipMethod)} — Fee tarjeta: ${toNumber(data.settings.cardFeePct,0)}%</div>
        <div class="sign">
          <div style="flex:1"><div class="line"></div><div class="small">Firma del empleado</div></div>
          <div style="flex:1"><div class="line"></div><div class="small">Firma del representante</div></div>
        </div>
      </div>`;
    }).join("");
    return `<!DOCTYPE html><html><head><meta charset='utf-8'/>${styles}</head><body>${header}${blocks}</body></html>`;
  }
  function handleGenerateReceipts() {
    const folioMap = {};
    const todayISO = new Date().toISOString().slice(0,10);
    calc.payroll.forEach((p) => { folioMap[p.employeeId] = nextFolio(todayISO); });
    const htmlFinal = buildReceiptHTML(calc, range, data.branding, folioMap);
    const newLogs = calc.payroll.map((p) => ({
      folio: folioMap[p.employeeId],
      html: htmlFinal,
      payload: { employeeId: p.employeeId, period: { start: range.start, end: range.end } },
      created_at: new Date().toISOString(),
    }));
    setData((d) => ({ ...d, receipts_log: [...newLogs, ...d.receipts_log] }));
    openPrintWindow(htmlFinal);
  }
  function handleOpenReceipt(log) { openPrintWindow(log.html); }
  function handleDeleteReceipt(folio) {
    if (!confirm(`Eliminar recibo ${folio}?`)) return;
    setData((d) => ({ ...d, receipts_log: d.receipts_log.filter((r) => r.folio !== folio) }));
  }

  return (
    <div className="min-h-screen bg-neutral-50 text-neutral-900">
      <header className="sticky top-0 z-10 bg-white/80 backdrop-blur border-b border-neutral-200">
        <div className="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between">
          <h1 className="text-xl md:text-2xl font-bold tracking-tight">Caos Admin</h1>
          <div className="flex items-center gap-2">
            <button onClick={backupAll} className="px-3 py-2 rounded-2xl border border-neutral-300 hover:bg-neutral-100 text-sm" title="Elegir dónde guardar">Respaldar (elegir ubicación)</button>
          </div>
        </div>
        <nav className="max-w-6xl mx-auto px-4 pb-2 grid grid-cols-2 sm:flex gap-2">
          {[
            ["calendar", "Calendario"],
            ["employees", "Empleados"],
            ["shifts", "Turnos"],
            ["tips", "Propinas"],
            ["reports", "Reportes"],
            ["docs", "Documentos"],
            ["settings", "Ajustes"],
          ].map(([key, label]) => (
            <button key={key} onClick={() => setTab(key)} className={`px-4 py-2 rounded-2xl text-sm border ${tab === key ? "bg-neutral-900 text-white border-neutral-900" : "border-neutral-300 hover:bg-neutral-100"}`}>{label}</button>
          ))}
        </nav>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6 space-y-8">
        {tab === "calendar" && (<CalendarTab data={data} setData={setData} />)}
        {tab === "employees" && (<EmployeesTab data={data} setData={setData} addEmployee={addEmployee} />)}
        {tab === "shifts" && (<ShiftsTab data={data} setData={setData} addShift={addShift} />)}
        {tab === "tips" && (<TipsTab data={data} setData={setData} addTip={addTip} />)}
        {tab === "reports" && (<ReportsTab data={data} range={range} setRange={setRange} calc={calc} exportCSV={exportCSV} generateReceipts={handleGenerateReceipts} />)}
        {tab === "docs" && (<DocsTab data={data} openReceipt={handleOpenReceipt} deleteReceipt={handleDeleteReceipt} />)}
        {tab === "settings" && (<SettingsTab data={data} setData={setData} restoreAll={restoreAll} />)}
      </main>

      <footer className="max-w-6xl mx-auto px-4 pb-10 text-xs text-neutral-500">
        <p>Datos locales (sin BD). Haz respaldos periódicos. Preparado para crecer a Google Sheets/Supabase cuando lo decidas.</p>
      </footer>
    </div>
  );
}

// ------------------------ Tabs ------------------------
function EmployeesTab({ data, setData, addEmployee }) {
  function update(empId, key, value) {
    setData((d) => ({ ...d, employees: d.employees.map((e) => (e.id === empId ? { ...e, [key]: value } : e)) }));
  }
  function remove(empId) {
    if (!confirm("¿Eliminar empleado?")) return;
    setData((d) => ({ ...d, employees: d.employees.filter((e) => e.id !== empId) }));
  }
  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Empleados</h2>
        <button onClick={addEmployee} className="px-3 py-2 rounded-2xl border border-neutral-300 hover:bg-neutral-100 text-sm">Agregar empleado</button>
      </div>
      <div className="grid gap-3">
        {data.employees.length === 0 && (<div className="p-4 rounded-2xl border border-dashed text-neutral-600">No hay empleados aún.</div>)}
        {data.employees.map((e) => (
          <div key={e.id} className="grid md:grid-cols-8 items-center gap-2 p-3 rounded-2xl border bg-white">
            <input className="px-3 py-2 rounded-xl border" placeholder="Nombre" value={e.name} onChange={(ev) => update(e.id, "name", ev.target.value)} />
            <input className="px-3 py-2 rounded-xl border" placeholder="Rol" value={e.role} onChange={(ev) => update(e.id, "role", ev.target.value)} />
            <label className="md:col-span-3 flex items-center gap-2"><span className="text-sm w-32">Sueldo hr (MXN)</span>
              <input type="number" className="px-3 py-2 rounded-xl border w-full" value={e.hourlyRate} onChange={(ev) => update(e.id, "hourlyRate", toNumber(ev.target.value, 0))} />
            </label>
            <label className="flex items-center gap-2"><span className="text-sm">Activo</span>
              <input type="checkbox" checked={e.active !== false} onChange={(ev) => update(e.id, "active", ev.target.checked)} />
            </label>
            <div className="flex items-center justify-end gap-2">
              <button onClick={() => remove(e.id)} className="px-3 py-2 rounded-xl border border-rose-300 text-rose-700 hover:bg-rose-50 text-sm">Eliminar</button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function ShiftsTab({ data, setData, addShift }) {
  const emps = data.employees;
  function update(id, key, value) { setData((d) => ({ ...d, shifts: d.shifts.map((s) => (s.id === id ? { ...s, [key]: value } : s)) })); }
  function remove(id) { if (!confirm("¿Eliminar turno?")) return; setData((d) => ({ ...d, shifts: d.shifts.filter((s) => s.id !== id) })); }
  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Turnos</h2>
        <button onClick={addShift} className="px-3 py-2 rounded-2xl border border-neutral-300 hover:bg-neutral-100 text-sm">Agregar turno</button>
      </div>
      <div className="grid gap-3">
        {data.shifts.length === 0 && (<div className="p-4 rounded-2xl border border-dashed text-neutral-600">No hay turnos aún.</div>)}
        {data.shifts.map((s) => {
          const emp = emps.find((e) => e.id === s.employeeId);
          return (
            <div key={s.id} className="grid md:grid-cols-11 items-center gap-2 p-3 rounded-2xl border bg-white">
              <select className="px-3 py-2 rounded-xl border min-w-[140px]" value={s.employeeId} onChange={(ev) => update(s.id, "employeeId", ev.target.value)}>
                {emps.map((e) => (<option key={e.id} value={e.id}>{e.name || "(Sin nombre)"}}</option>))}
              </select>
              <input type="date" className="px-3 py-2 rounded-xl border min-w-[160px]" value={s.date} onChange={(ev) => update(s.id, "date", ev.target.value)} />
              <label className="flex items-center gap-2 min-w-[150px]"><span className="text-sm">Entrada</span>
                <input type="time" className="px-3 py-2 rounded-xl border w-28" value={s.start} onChange={(ev) => update(s.id, "start", ev.target.value)} />
              </label>
              <label className="flex items-center gap-2 min-w-[150px]"><span className="text-sm">Salida</span>
                <input type="time" className="px-3 py-2 rounded-xl border w-28" value={s.end} onChange={(ev) => update(s.id, "end", ev.target.value)} />
              </label>
              <label className="flex items-center gap-2 min-w-[180px]"><span className="text-sm">Descanso (min)</span>
                <input type="number" className="px-3 py-2 rounded-xl border w-28" value={s.breakMin} onChange={(ev) => update(s.id, "breakMin", toNumber(ev.target.value, 0))} />
              </label>
              <div className="md:col-span-3 text-sm text-neutral-500 truncate">
                {emp ? (<span>{emp.name || "(Sin nombre)"} — {s.date} {s.start}–{s.end}</span>) : (<span>Empleado no encontrado</span>)}
              </div>
              <div className="flex items-center justify-end gap-2">
                <button onClick={() => remove(s.id)} className="px-3 py-2 rounded-xl border border-rose-300 text-rose-700 hover:bg-rose-50 text-sm">Eliminar</button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function TipsTab({ data, setData, addTip }) {
  function update(id, key, value) { setData((d) => ({ ...d, tips: d.tips.map((t) => (t.id === id ? { ...t, [key]: value } : t)) })); }
  function remove(id) { if (!confirm("¿Eliminar registro de propinas?")) return; setData((d) => ({ ...d, tips: d.tips.filter((t) => t.id !== id) })); }
  const total = data.tips.reduce((acc, t) => { acc.cash += toNumber(t.cash, 0); acc.card += toNumber(t.card, 0); return acc; }, { cash: 0, card: 0 });
  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between"><h2 className="text-lg font-semibold">Propinas</h2><button onClick={addTip} className="px-3 py-2 rounded-2xl border border-neutral-300 hover:bg-neutral-100 text-sm">Agregar día de propinas</button></div>
      <div className="grid gap-3">
        {data.tips.length === 0 && (<div className="p-4 rounded-2xl border border-dashed text-neutral-600">No hay registros aún.</div>)}
        {data.tips.map((t) => (
          <div key={t.id} className="grid md:grid-cols-8 items-center gap-2 p-3 rounded-2xl border bg-white">
            <input type="date" className="px-3 py-2 rounded-xl border min-w-[160px]" value={t.date} onChange={(ev) => update(t.id, "date", ev.target.value)} />
            <label className="flex items-center gap-2"><span className="text-sm w-24">Efectivo</span>
              <input type="number" className="px-3 py-2 rounded-xl border w-full" value={t.cash} onChange={(ev) => update(t.id, "cash", toNumber(ev.target.value, 0))} />
            </label>
            <label className="flex items-center gap-2"><span className="text-sm w-24">Tarjeta</span>
              <input type="number" className="px-3 py-2 rounded-xl border w-full" value={t.card} onChange={(ev) => update(t.id, "card", toNumber(ev.target.value, 0))} />
            </label>
            <input className="px-3 py-2 rounded-xl border md:col-span-3" placeholder="Notas (opcional)" value={t.note || ""} onChange={(ev) => update(t.id, "note", ev.target.value)} />
            <div className="flex items-center justify-end gap-2"><button onClick={() => remove(t.id)} className="px-3 py-2 rounded-xl border border-rose-300 text-rose-700 hover:bg-rose-50 text-sm">Eliminar</button></div>
          </div>
        ))}
      </div>
      <div className="p-4 rounded-2xl border bg-white flex flex-wrap gap-6 text-sm">
        <div><span className="text-neutral-500">Total efectivo:</span> <strong>{fmtMoney(total.cash)}</strong></div>
        <div><span className="text-neutral-500">Total tarjeta:</span> <strong>{fmtMoney(total.card)}</strong></div>
      </div>
    </section>
  );
}

function ReportsTab({ data, range, setRange, calc, exportCSV, generateReceipts }) {
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 justify-between">
        <h2 className="text-lg font-semibold">Reportes</h2>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm flex flex-col"><span className="text-neutral-500">Inicio</span>
            <input type="date" className="px-3 py-2 rounded-xl border" value={range.start} onChange={(ev) => setRange((r) => ({ ...r, start: ev.target.value }))} />
          </label>
          <label className="text-sm flex flex-col"><span className="text-neutral-500">Fin</span>
            <input type="date" className="px-3 py-2 rounded-xl border" value={range.end} onChange={(ev) => setRange((r) => ({ ...r, end: ev.target.value }))} />
          </label>
          <button onClick={exportCSV} className="px-3 py-2 rounded-2xl border border-neutral-300 hover:bg-neutral-100 text-sm">Exportar CSV</button>
          <button onClick={generateReceipts} className="px-3 py-2 rounded-2xl border border-neutral-300 hover:bg-neutral-100 text-sm">Generar recibos (PDF)</button>
        </div>
      </div>

      <div className="grid gap-4">
        <div className="p-4 rounded-2xl border bg-white text-sm flex flex-wrap gap-6">
          <div><span className="text-neutral-500">Horas totales:</span> <strong>{calc.totalHours.toFixed(2)}</strong></div>
          <div><span className="text-neutral-500">Horas reg:</span> <strong>{calc.totalReg.toFixed(2)}</strong></div>
          <div><span className="text-neutral-500">Horas extra:</span> <strong>{calc.totalOT.toFixed(2)}</strong></div>
          <div><span className="text-neutral-500">Tips en periodo:</span> <strong>{fmtMoney(calc.tipsInRange.cash + calc.tipsInRange.card)}</strong></div>
          <div><span className="text-neutral-500">Tips netos al pool:</span> <strong>{fmtMoney(calc.tipsPoolNet)}</strong></div>
          <div><span className="text-neutral-500">Método propinas:</span> <strong>{methodLabel(data.settings.tipMethod)}</strong></div>
        </div>

        <div className="overflow-auto rounded-2xl border bg-white">
          <table className="min-w-full text-sm">
            <thead className="bg-neutral-50">
              <tr>
                {["Empleado","Rol","Horas reg","Horas extra","Sueldo base","Pago horas extra","Total sueldo","Propinas asignadas","Pago total"].map((h) => (<th key={h} className="text-left px-4 py-3 border-b text-neutral-600">{h}</th>))}
              </tr>
            </thead>
            <tbody>
              {calc.payroll.map((p) => (
                <tr key={p.employeeId} className="odd:bg-white even:bg-neutral-50/30">
                  <td className="px-4 py-2 border-b">{p.name}</td>
                  <td className="px-4 py-2 border-b">{p.role}</td>
                  <td className="px-4 py-2 border-b">{p.regularHours.toFixed(2)}</td>
                  <td className="px-4 py-2 border-b">{p.overtimeHours.toFixed(2)}</td>
                  <td className="px-4 py-2 border-b">{fmtMoney(p.basePay)}</td>
                  <td className="px-4 py-2 border-b">{fmtMoney(p.otPay)}</td>
                  <td className="px-4 py-2 border-b font-medium">{fmtMoney(p.grossPay)}</td>
                  <td className="px-4 py-2 border-b">{fmtMoney(p.tipsAllocated)}</td>
                  <td className="px-4 py-2 border-b font-semibold">{fmtMoney(p.totalPay)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

function DocsTab({ data, openReceipt, deleteReceipt }) {
  const [q, setQ] = useState("");
  const filtered = data.receipts_log.filter((r) => r.folio.toLowerCase().includes(q.toLowerCase()));
  return (
    <section className="space-y-4">
      <div className="flex items-end gap-3 justify-between">
        <h2 className="text-lg font-semibold">Documentos (recibos guardados)</h2>
        <div className="flex items-center gap-2">
          <input className="px-3 py-2 rounded-xl border" placeholder="Buscar por folio" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      <div className="grid gap-2">
        {filtered.length === 0 && (<div className="p-4 rounded-2xl border bg-white text-sm text-neutral-600">No hay recibos guardados que coincidan.</div>)}
        {filtered.map((r) => (
          <div key={r.folio} className="p-3 rounded-2xl border bg-white flex items-center justify-between text-sm">
            <div className="flex flex-col">
              <div className="font-medium">{r.folio}</div>
              <div className="text-neutral-500">{r.payload?.period?.start} a {r.payload?.period?.end} · {new Date(r.created_at).toLocaleString()}</div>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={() => openReceipt(r)} className="px-3 py-2 rounded-xl border border-neutral-300 hover:bg-neutral-100">Abrir</button>
              <button onClick={() => deleteReceipt(r.folio)} className="px-3 py-2 rounded-xl border border-rose-300 text-rose-700 hover:bg-rose-50">Eliminar</button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function SettingsTab({ data, setData, restoreAll }) {
  const s = data.settings;
  function set(key, value) { setData((d) => ({ ...d, settings: { ...d.settings, [key]: value } })); }
  function setFolio(key, value) { setData((d) => ({ ...d, settings: { ...d.settings, folio: { ...d.settings.folio, [key]: value } } })); }
  function setTags(tags) { setData((d) => ({ ...d, settings: { ...d.settings, tags } })); }

  function onLogoChange(file) {
    const reader = new FileReader();
    reader.onload = () => setData((d) => ({ ...d, branding: { ...(d.branding||{}), logo_dataurl: reader.result } }));
    reader.readAsDataURL(file);
  }

  return (
    <section className="space-y-6">
      <h2 className="text-lg font-semibold">Ajustes</h2>
      <div className="grid md:grid-cols-2 gap-4">
        <div className="p-4 rounded-2xl border bg-white space-y-3">
          <h3 className="font-medium">Horas extra</h3>
          <label className="flex items-center gap-3"><span className="w-40 text-sm">Inicio de semana</span>
            <select className="px-3 py-2 rounded-xl border" value={s.workweekStart} onChange={(e) => set("workweekStart", Number(e.target.value))}>
              <option value={0}>Domingo</option><option value={1}>Lunes</option>
            </select>
          </label>
          <label className="flex items-center gap-3"><span className="w-40 text-sm">Umbral diario (h)</span>
            <input type="number" className="px-3 py-2 rounded-xl border" value={s.otDailyThreshold} onChange={(e) => set("otDailyThreshold", toNumber(e.target.value, 8))} />
          </label>
          <label className="flex items-center gap-3"><span className="w-40 text-sm">Umbral semanal (h)</span>
            <input type="number" className="px-3 py-2 rounded-xl border" value={s.otWeeklyThreshold} onChange={(e) => set("otWeeklyThreshold", toNumber(e.target.value, 40))} />
          </label>
          <label className="flex items-center gap-3"><span className="w-40 text-sm">Multiplicador horas extra</span>
            <input type="number" step="0.1" className="px-3 py-2 rounded-xl border" value={s.otMultiplier} onChange={(e) => set("otMultiplier", toNumber(e.target.value, 2))} />
          </label>
        </div>

        <div className="p-4 rounded-2xl border bg-white space-y-3">
          <h3 className="font-medium">Propinas</h3>
          <label className="flex items-center gap-3"><span className="w-40 text-sm">Método</span>
            <select className="px-3 py-2 rounded-xl border" value={s.tipMethod} onChange={(e) => set("tipMethod", e.target.value)}>
              <option value="equal">Igual</option><option value="hours">Por horas</option>
            </select>
          </label>
          <label className="flex items-center gap-3"><span className="w-40 text-sm">% al pool</span>
            <input type="number" className="px-3 py-2 rounded-xl border" value={s.tipPoolPct} onChange={(e) => set("tipPoolPct", toNumber(e.target.value, 100))} />
          </label>
          <label className="flex items-center gap-3"><span className="w-40 text-sm">Fee tarjeta %</span>
            <input type="number" className="px-3 py-2 rounded-xl border" value={s.cardFeePct} onChange={(e) => set("cardFeePct", toNumber(e.target.value, 0))} />
          </label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={s.includeInactiveInTips} onChange={(e) => set("includeInactiveInTips", e.target.checked)} />
            <span className="text-sm">Incluir inactivos en reparto</span>
          </label>
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <div className="p-4 rounded-2xl border bg-white space-y-3">
          <h3 className="font-medium">Folio de recibos</h3>
          <label className="flex items-center gap-3"><span className="w-40 text-sm">Patrón</span>
            <input className="px-3 py-2 rounded-xl border w-full" value={s.folio.pattern} onChange={(e) => setFolio("pattern", e.target.value)} placeholder="REC-{YYYY}{MM}-####" />
          </label>
          <label className="flex items-center gap-3"><span className="w-40 text-sm">Reinicio</span>
            <select className="px-3 py-2 rounded-xl border" value={s.folio.reset} onChange={(e) => setFolio("reset", e.target.value)}>
              <option value="annual">Anual</option>
              <option value="monthly">Mensual</option>
              <option value="never">Nunca</option>
            </select>
          </label>
          <div className="text-sm text-neutral-500">Usa {"{YYYY}"}, {"{MM}"}, {"{DD}"} y # para contador (#### = 4 dígitos).</div>
        </div>
        <div className="p-4 rounded-2xl border bg-white space-y-3">
          <h3 className="font-medium">Marca</h3>
          <label className="flex items-center gap-3"><span className="w-40 text-sm">Logo (PNG/JPG/SVG)</span>
            <input type="file" accept="image/*" onChange={(e) => e.target.files && e.target.files[0] && onLogoChange(e.target.files[0])} />
          </label>
          {data.branding?.logo_dataurl && (<img src={data.branding.logo_dataurl} alt="logo" className="h-10" />)}
        </div>
      </div>

      <div className="p-4 rounded-2xl border bg-white space-y-3">
        <h3 className="font-medium">Etiquetas del calendario</h3>
        <TagsManager tags={s.tags} onChange={setTags} />
      </div>

      <div className="p-4 rounded-2xl border bg-white space-y-3">
        <h3 className="font-medium">Restaurar respaldo</h3>
        <input type="file" accept="application/json" onChange={(e) => e.target.files && e.target.files[0] && restoreAll(e.target.files[0])} />
        <div className="text-xs text-neutral-500">Selecciona un archivo `.json` generado por la app para recuperar todos tus datos.</div>
      </div>
    </section>
  );
}

function TagsManager({ tags, onChange }) {
  const [list, setList] = useState(tags || []);
  useEffect(() => setList(tags || []), [tags]);
  function update(id, key, value) { setList((arr) => arr.map((t) => (t.id === id ? { ...t, [key]: value } : t))); }
  function add() { const t = { id: `tag_${uid()}`, name: "Nueva etiqueta", color: "#64748b" }; setList((arr) => [...arr, t]); }
  function remove(id) { if (!confirm("¿Eliminar etiqueta?")) return; setList((arr) => arr.filter((t) => t.id !== id)); }
  function save() { onChange(list); }
  return (
    <div className="space-y-2">
      <div className="grid gap-2">
        {list.map((t) => (
          <div key={t.id} className="grid md:grid-cols-6 items-center gap-2 p-2 rounded-xl border">
            <input className="px-3 py-2 rounded-xl border md:col-span-4" value={t.name} onChange={(e) => update(t.id, 'name', e.target.value)} />
            <input type="color" className="h-10 w-16 rounded-xl border" value={t.color} onChange={(e) => update(t.id, 'color', e.target.value)} />
            <div className="flex justify-end"><button onClick={() => remove(t.id)} className="px-3 py-2 rounded-xl border border-rose-300 text-rose-700 hover:bg-rose-50 text-sm">Eliminar</button></div>
          </div>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <button onClick={add} className="px-3 py-2 rounded-xl border border-neutral-300 hover:bg-neutral-100 text-sm">Agregar etiqueta</button>
        <button onClick={save} className="px-3 py-2 rounded-xl border border-neutral-300 hover:bg-neutral-100 text-sm">Guardar cambios</button>
      </div>
    </div>
  );
}

function CalendarTab({ data, setData }) {
  const [mode, setMode] = useState("month");
  const [cursor, setCursor] = useState(new Date());
  const [selectedISO, setSelectedISO] = useState(sameDayISO(new Date()));
  const weekStart = data.settings.workweekStart || 1;

  const weeks = useMemo(() => getWeeksForMonth(cursor, weekStart), [cursor, weekStart]);
  const weekDays = ["Do","Lu","Ma","Mi","Ju","Vi","Sa"];

  const empsById = useMemo(() => Object.fromEntries(data.employees.map(e => [e.id, e])), [data.employees]);

  function dayMeta(iso) { return data.calendar_meta.find((d) => d.date === iso); }
  function setDayMeta(iso, updater) {
    setData((d) => {
      const arr = [...(d.calendar_meta||[])];
      const idx = arr.findIndex((x) => x.date === iso);
      const prev = idx >= 0 ? arr[idx] : { date: iso, tags: [], note: "" };
      const next = updater(prev);
      if (idx >= 0) arr[idx] = next; else arr.push(next);
      return { ...d, calendar_meta: arr };
    });
  }

  const shiftsByDay = useMemo(() => {
    const map = {};
    for (const s of data.shifts) { (map[s.date] ||= []).push(s); }
    return map;
  }, [data.shifts]);

  function changeMonth(delta) { setCursor((c) => new Date(c.getFullYear(), c.getMonth() + delta, 1)); }
  function changeWeek(delta) { setCursor((c) => addDays(c, delta * 7)); }

  function DayCell({ date }) {
    const iso = sameDayISO(date);
    const inMonth = date.getMonth() === cursor.getMonth();
    const meta = dayMeta(iso);
    const shifts = shiftsByDay[iso] || [];
    return (
      <button onClick={() => setSelectedISO(iso)} className={`text-left p-2 min-h-[100px] rounded-xl border ${inMonth ? 'bg-white' : 'bg-neutral-50'} hover:shadow-sm`}> 
        <div className="flex items-center justify-between">
          <div className={`text-xs ${inMonth ? 'text-neutral-900' : 'text-neutral-400'}`}>{date.getDate()}</div>
          <div className="flex gap-1">
            {(meta?.tags||[]).slice(0,3).map((tid) => {
              const t = data.settings.tags.find((x) => x.id === tid);
              return <span key={tid} className="h-2 w-2 rounded-full" style={{ backgroundColor: t?.color || '#999' }} />
            })}
          </div>
        </div>
        <div className="mt-1 space-y-1">
          {shifts.slice(0,3).map((s) => (
            <div key={s.id} className="text-[11px] px-2 py-1 rounded bg-neutral-100 truncate">{empsById[s.employeeId]?.name || '—'} {s.start}–{s.end}</div>
          ))}
          {shifts.length > 3 && <div className="text-[10px] text-neutral-500">+{shifts.length-3} más</div>}
        </div>
      </button>
    );
  }

  function DayEditor() {
    const iso = selectedISO;
    const meta = dayMeta(iso) || { date: iso, tags: [], note: "" };
    const toggleTag = (tid) => setDayMeta(iso, (prev) => ({ ...prev, tags: prev.tags.includes(tid) ? prev.tags.filter((x) => x !== tid) : [...prev.tags, tid] }));
    return (
      <div className="p-4 rounded-2xl border bg-white">
        <div className="flex items-center justify-between">
          <h3 className="font-medium">{iso}</h3>
        </div>
        <div className="mt-3">
          <div className="text-sm text-neutral-600 mb-2">Etiquetas</div>
          <div className="flex flex-wrap gap-2">
            {data.settings.tags.map((t) => (
              <button key={t.id} onClick={() => toggleTag(t.id)} className={`px-2 py-1 rounded-xl text-xs border ${meta.tags.includes(t.id) ? '' : 'opacity-70'}`} style={{ borderColor: t.color, color: t.color }}>
                {t.name}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-3">
          <div className="text-sm text-neutral-600 mb-1">Nota del día</div>
          <textarea className="w-full px-3 py-2 rounded-xl border" rows={4} value={meta.note} onChange={(e) => setDayMeta(iso, (prev) => ({ ...prev, note: e.target.value }))} />
        </div>
      </div>
    );
  }

  const monthLabel = `${cursor.toLocaleString(undefined,{ month:'long' })} ${cursor.getFullYear()}`;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button onClick={() => setMode("month")} className={`px-3 py-2 rounded-2xl text-sm border ${mode==='month'?'bg-neutral-900 text-white border-neutral-900':'border-neutral-300 hover:bg-neutral-100'}`}>Mensual</button>
          <button onClick={() => setMode("week")} className={`px-3 py-2 rounded-2xl text-sm border ${mode==='week'?'bg-neutral-900 text-white border-neutral-900':'border-neutral-300 hover:bg-neutral-100'}`}>Semanal</button>
        </div>
        <div className="flex items-center gap-2">
          {mode==='month' ? (
            <>
              <button onClick={() => changeMonth(-1)} className="px-3 py-2 rounded-xl border">◀</button>
              <div className="min-w-[180px] text-center font-medium capitalize">{monthLabel}</div>
              <button onClick={() => changeMonth(1)} className="px-3 py-2 rounded-xl border">▶</button>
            </>
          ) : (
            <>
              <button onClick={() => changeWeek(-1)} className="px-3 py-2 rounded-xl border">◀</button>
              <div className="min-w-[180px] text-center font-medium">Semana de {sameDayISO(startOfWeek(cursor, weekStart))}</div>
              <button onClick={() => changeWeek(1)} className="px-3 py-2 rounded-xl border">▶</button>
            </>
          )}
        </div>
      </div>

      {mode==='month' ? (
        <div className="grid grid-cols-7 gap-2">
          {weekDays.map((d) => <div key={d} className="text-xs text-neutral-500 px-2">{d}</div>)}
          {weeks.flat().map((date, idx) => <DayCell key={idx} date={date} />)}
        </div>
      ) : (
        <div className="grid grid-cols-7 gap-2">
          {Array.from({length:7}).map((_,i)=>{
            const d = addDays(startOfWeek(cursor, weekStart), i);
            return <DayCell key={i} date={d} />;
          })}
        </div>
      )}

      <DayEditor />
    </section>
  );
}

function methodLabel(m) { return m === "equal" ? "Igual" : "Por horas"; }

function buildCalculations(data, range) {
  const { employees, shifts, tips, settings } = data;
  const { otDailyThreshold, otWeeklyThreshold, otMultiplier, workweekStart, tipMethod, tipPoolPct, cardFeePct, includeInactiveInTips } = settings;

  const shiftsInRange = shifts.filter((s) => within(s.date, range.start, range.end));
  const tipsInRangeList = tips.filter((t) => within(t.date, range.start, range.end));

  const dayHoursByEmp = {};
  for (const s of shiftsInRange) {
    const start = parseTimeToDate(s.date, s.start);
    const end = parseTimeToDate(s.date, s.end);
    let hours = diffHours(start, end) - (toNumber(s.breakMin, 0) / 60);
    hours = Math.max(0, hours);
    if (!dayHoursByEmp[s.employeeId]) dayHoursByEmp[s.employeeId] = {};
    dayHoursByEmp[s.employeeId][s.date] = (dayHoursByEmp[s.employeeId][s.date] || 0) + hours;
  }

  function weekKey(isoDate) {
    const d = new Date(isoDate);
    const day = d.getDay();
    const diff = (day - workweekStart + 7) % 7;
    const wkStartDate = new Date(d);
    wkStartDate.setDate(d.getDate() - diff);
    return sameDayISO(wkStartDate);
  }

  const weeklyHours = {};
  for (const empId of Object.keys(dayHoursByEmp)) {
    for (const dateISO of Object.keys(dayHoursByEmp[empId])) {
      const wk = weekKey(dateISO);
      if (!weeklyHours[empId]) weeklyHours[empId] = {};
      weeklyHours[empId][wk] = (weeklyHours[empId][wk] || 0) + dayHoursByEmp[empId][dateISO];
    }
  }

  const hoursSummary = {};
  for (const empId of Object.keys(dayHoursByEmp)) {
    let reg = 0, ot = 0;
    for (const dateISO of Object.keys(dayHoursByEmp[empId])) {
      const h = dayHoursByEmp[empId][dateISO];
      const dailyReg = Math.min(h, otDailyThreshold);
      const dailyOT = Math.max(0, h - otDailyThreshold);
      reg += dailyReg; ot += dailyOT;
    }
    for (const wk of Object.keys(weeklyHours[empId] || {})) {
      const totalWeek = weeklyHours[empId][wk];
      const weekOTExtra = Math.max(0, totalWeek - otWeeklyThreshold);
      ot += weekOTExtra; reg = Math.max(0, reg - weekOTExtra);
    }
    hoursSummary[empId] = { reg, ot };
  }

  const tipsInRange = tipsInRangeList.reduce((acc, t) => { acc.cash += toNumber(t.cash, 0); acc.card += toNumber(t.card, 0); return acc; }, { cash: 0, card: 0 });
  const cardNet = tipsInRange.card * (1 - (cardFeePct || 0) / 100);
  const grossPool = tipsInRange.cash + cardNet;
  const tipsPoolNet = grossPool * (toNumber(tipPoolPct, 100) / 100);

  const participants = employees.filter((e) => (includeInactiveInTips ? true : e.active !== false));
  const denom = {
    equal: participants.length || 1,
    hours: participants.reduce((sum, e) => sum + (hoursSummary[e.id]?.reg || 0) + (hoursSummary[e.id]?.ot || 0), 0) || 1,
  };

  const payroll = employees.map((e) => {
    const h = hoursSummary[e.id] || { reg: 0, ot: 0 };
    const basePay = h.reg * (e.hourlyRate || 0);
    const otPay = h.ot * (e.hourlyRate || 0) * (otMultiplier || 1);
    const grossPay = basePay + otPay;
    let share = 0;
    if (participants.find((p) => p.id === e.id)) {
      if (tipMethod === "equal") share = tipsPoolNet / denom.equal;
      if (tipMethod === "hours") {
        const hours = h.reg + h.ot;
        share = denom.hours > 0 ? (hours / denom.hours) * tipsPoolNet : 0;
      }
    }
    return { employeeId: e.id, name: e.name || "(Sin nombre)", role: e.role || "", regularHours: h.reg, overtimeHours: h.ot, basePay, otPay, grossPay, tipsAllocated: share, totalPay: grossPay + share };
  });

  const totals = payroll.reduce((acc, p) => { acc.reg += p.regularHours; acc.ot += p.overtimeHours; return acc; }, { reg: 0, ot: 0 });

  return { payroll, totalHours: totals.reg + totals.ot, totalReg: totals.reg, totalOT: totals.ot, tipsInRange, tipsPoolNet };
}

function migrate(obj) {
  const d = { ...defaultState, ...obj };
  d.version = 3;
  d.settings = { ...defaultState.settings, ...(obj.settings||{}) };
  if (!d.settings.folio) d.settings.folio = { ...defaultState.settings.folio };
  if (!Array.isArray(d.settings.tags)) d.settings.tags = [...defaultState.settings.tags];
  if (!Array.isArray(d.calendar_meta)) d.calendar_meta = [];
  if (!Array.isArray(d.receipts_log)) d.receipts_log = [];
  return d;
}
