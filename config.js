// =====================================================================
//  CONFIGURACIÓN — Kardex de medicación
//  1) Pega aquí la URL de tu Web App de Google Apps Script (termina en /exec)
//     Si la dejas vacía, la página funciona en "modo demo" (guarda solo en este navegador).
// =====================================================================
const API_URL = "https://script.google.com/macros/s/AKfycbxMoDxemgfQjzt97DtRw8AujI8rfSS2Z58dImv9H4R_Cyvjnz3gsvOUm1vr5_OtJew/exec";

// Datos del paciente (se muestran en la cabecera)
const PACIENTE = {
  nombre: "Nelith Weninger",
  hc: "276206",
  lugar: "Clínica Providencia — Hab. 1209",
  medico: "Dr. Iván Márquez Vela (CMP 25516)",
  telefono: "998038355",
  cuidados: "Dieta blanda p/ diabetes (masticar) · Posición semisentada · Eval. Dermatología y Cardiología",
};

// Periodo del tratamiento (según el kardex)
const INICIO = "2026-12-13";
const FIN    = "2026-12-19";

// Horarios del día
const HORARIOS = [
  { h: "07:00", label: "7:00 am · Desayuno" },
  { h: "08:00", label: "8:00 am" },
  { h: "12:00", label: "12:00 pm · Almuerzo" },
  { h: "14:00", label: "2:00 pm" },
  { h: "17:00", label: "5:00 pm" },
  { h: "20:00", label: "8:00 pm · Cena" },
  { h: "22:00", label: "10:00 pm · Noche" },
];

// Medicamentos (copiados del kardex). "prn: true" = solo si hay dolor / según necesidad.
const MEDICAMENTOS = [
  { id: "clindamicina", nombre: "Clindamicina 300 mg",       via: "VO",        dosis: "1 cápsula",       receta: 15, horas: ["07:00", "14:00", "22:00"] },
  { id: "aciclovir",    nombre: "Aciclovir 800 mg",          via: "VO",        dosis: "1 tableta",       receta: 16, horas: ["07:00", "12:00", "17:00", "22:00"] },
  { id: "celecoxib",    nombre: "Celecoxib 200 mg",          via: "VO",        dosis: "1 cápsula",       receta: 8,  horas: ["07:00", "20:00"], prn: true, nota: "Solo si hay dolor" },
  { id: "losartan",     nombre: "Losartán 50 mg",            via: "VO",        dosis: "1 tableta",       receta: 30, horas: ["08:00", "20:00"] },
  { id: "gabapentina",  nombre: "Gabapentina 300 mg",        via: "VO",        dosis: "1 cápsula",       receta: 15, horas: ["22:00"] },
  { id: "metformina",   nombre: "Metformina 850 mg",         via: "VO",        dosis: "1 tableta",       receta: 15, horas: ["12:00"], nota: "Con el almuerzo" },
  { id: "cetirizina",   nombre: "Cetirizina 10 mg",          via: "VO",        dosis: "1 tableta",       receta: 7,  horas: ["22:00"] },
  { id: "ciprofloxacino", nombre: "Ciprofloxacino gotas oft.", via: "OFTÁLMICA", dosis: "1 gota ojo izq.", receta: null, horas: ["07:00", "12:00", "17:00", "22:00"] },
  { id: "magaldrato",   nombre: "Magaldrato / Simeticona",   via: "VO",        dosis: "10 ml",           receta: null, horas: ["07:00", "12:00", "20:00"], nota: "Después de comer" },
];

// Minutos de tolerancia antes de marcar una dosis como "atrasada"
const TOLERANCIA_MIN = 60;

// =====================================================================
//  API compartida (no hace falta tocar nada de aquí para abajo)
// =====================================================================
const TZ = "America/Lima";

function hoyISO() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
}
function horaAhora() {
  return new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
}
function aMin(hhmm) { const [h, m] = String(hhmm).split(":").map(Number); return h * 60 + (m || 0); }
function fechaBonita(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("es-PE", { weekday: "long", day: "numeric", month: "long" });
}
function diasTratamiento() {
  const out = []; let d = new Date(INICIO + "T12:00:00");
  const fin = new Date(FIN + "T12:00:00");
  while (d <= fin) { out.push(d.toISOString().slice(0, 10)); d.setDate(d.getDate() + 1); }
  return out;
}
function medsEnHorario(h) { return MEDICAMENTOS.filter(m => m.horas.includes(h)); }
function lsGet(k, def) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch (e) { return def; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

// Lee todos los registros -> { dosis: [...], bitacora: [...] }
async function apiLeer() {
  if (!API_URL) return lsGet("demo_db", { dosis: [], bitacora: [] });
  const r = await fetch(API_URL + "?t=" + Date.now());
  if (!r.ok) throw new Error("No se pudo leer la hoja (" + r.status + ")");
  return r.json();
}

// Envía registros. payload = { tipo: "dosis", items: [...] } o { tipo: "bitacora", item: {...} }
async function apiGuardar(payload) {
  if (!API_URL) {
    const db = lsGet("demo_db", { dosis: [], bitacora: [] });
    const ts = new Date().toISOString();
    if (payload.tipo === "dosis") payload.items.forEach(i => db.dosis.push({ ...i, timestamp: ts }));
    else db.bitacora.push({ ...payload.item, timestamp: ts });
    lsSet("demo_db", db);
    return { ok: true, demo: true };
  }
  // text/plain evita el "preflight" CORS que Apps Script no soporta
  const r = await fetch(API_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(payload) });
  const j = await r.json();
  if (!j.ok) throw new Error(j.error || "Error al guardar");
  return j;
}

// Último estado registrado por (fecha|hora|med)
function mapaEstados(dosis) {
  const map = {};
  dosis.forEach(d => { map[d.fecha + "|" + d.horario + "|" + d.medId] = d; }); // el último gana
  return map;
}
