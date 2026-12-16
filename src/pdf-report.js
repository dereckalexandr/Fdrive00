/**
 * INFORMES PDF DE INSPECCIÓN Y TASACIÓN
 * ----------------------------------------------------------------
 * Generador de PDF propio, multipágina, sin librerías externas (igual que
 * la pre liquidación del ejecutivo, pero con saltos de página y ajuste de
 * texto). Solo usa las fuentes estándar Helvetica / Helvetica-Bold, que
 * todo visor de PDF trae incorporadas.
 *
 * Es código puro (no toca el DOM): se puede probar en Node. Los datos del
 * checklist se reciben por parámetro para no depender de App.jsx.
 * ----------------------------------------------------------------
 */

import { computeTasacionTotals, computeValorFinal } from "./tasacion-totals.js";
import { calcularCotizacion } from "../supabase/functions/api/ventas-core.js";
import { getMarca } from "./marca.js";
import { contratoConsignacion } from "../supabase/functions/api/contrato-consignacion-core.js";
import { contratoCompraventa } from "../supabase/functions/api/contrato-compraventa-core.js";

const PAGE_W = 595;
const PAGE_H = 842;
const MARGIN = 44;
const BOTTOM = 56; // deja espacio al pie de página
const CONTENT_W = PAGE_W - MARGIN * 2;

/* ---------- texto: codificación y medición ---------- */
const PDF_CHAR_MAP = { "—": 0x97, "–": 0x96, "−": 0x2d, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95 };
function sanitize(str) {
  return Array.from(String(str == null ? "" : str))
    .map((ch) => {
      const code = ch.codePointAt(0);
      if (code === 10 || code === 13 || code === 9) return " ";
      if (code <= 255) return String.fromCharCode(code);
      if (PDF_CHAR_MAP[ch] !== undefined) return String.fromCharCode(PDF_CHAR_MAP[ch]);
      return "?";
    })
    .join("");
}
const escapePdf = (s) => sanitize(s).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

// Anchos de Helvetica (unidades de 1/1000 em) para ASCII 32..126.
const HELV = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
  556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
function charWidth(ch) {
  let c = ch.normalize("NFD")[0]; // las letras con tilde miden como la letra base
  const code = c.charCodeAt(0);
  if (code >= 32 && code <= 126) return HELV[code - 32];
  return 556;
}
export function textWidth(str, size, bold = false) {
  let w = 0;
  for (const ch of String(str)) w += charWidth(ch);
  return (w / 1000) * size * (bold ? 1.07 : 1);
}

/** Parte `text` en líneas que quepan en `maxW` (rompe palabras muy largas). */
export function wrapText(text, maxW, size, bold = false) {
  const words = sanitize(text).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];
  const lines = [];
  let cur = "";
  const push = () => { if (cur) lines.push(cur); cur = ""; };
  for (let word of words) {
    while (textWidth(word, size, bold) > maxW) {
      // palabra más larga que la línea: córtala por caracteres
      let cut = word.length;
      while (cut > 1 && textWidth(word.slice(0, cut), size, bold) > maxW) cut--;
      push();
      lines.push(word.slice(0, cut));
      word = word.slice(cut);
    }
    const candidate = cur ? `${cur} ${word}` : word;
    if (textWidth(candidate, size, bold) <= maxW) cur = candidate;
    else { push(); cur = word; }
  }
  push();
  return lines;
}

/* ---------- documento ---------- */
class PdfDoc {
  constructor(footerLabel) {
    this.footerLabel = footerLabel;
    this.pages = [];
    this.pageImages = []; // por página: índices de las imágenes que usa
    this.images = []; // imágenes JPEG ya leídas (ver leerJpeg)
    this.ops = null;
    this.y = 0;
    this.newPage();
  }
  newPage() {
    this.ops = [];
    this.pages.push(this.ops);
    this.pageImages.push(new Set());
    this.y = PAGE_H - MARGIN;
  }
  ensure(h) {
    if (this.y - h < BOTTOM) { this.newPage(); return true; }
    return false;
  }
  text(x, y, str, { size = 10, bold = false, gray = 0.1 } = {}) {
    this.ops.push(`${gray} g BT /${bold ? "F2" : "F1"} ${size} Tf 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${escapePdf(str)}) Tj ET`);
  }
  rect(x, y, w, h, gray) { this.ops.push(`${gray} g ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`); }
  line(x1, y1, x2, y2, gray = 0.8) { this.ops.push(`${gray} G 0.5 w ${x1} ${y1} m ${x2} ${y2} l S`); }

  gap(h) { this.y -= h; }

  /** Dibuja una imagen (de leerJpeg) dentro de la caja x,y,w,h (y = borde de abajo), sin deformarla. */
  image(img, x, y, w, h) {
    const k = Math.min(w / img.width, h / img.height);
    const dw = img.width * k, dh = img.height * k;
    let idx = this.images.indexOf(img);
    if (idx < 0) idx = this.images.push(img) - 1;
    this.pageImages[this.pageImages.length - 1].add(idx);
    this.ops.push(`q ${dw.toFixed(2)} 0 0 ${dh.toFixed(2)} ${(x + (w - dw) / 2).toFixed(2)} ${(y + (h - dh) / 2).toFixed(2)} cm /Im${idx + 1} Do Q`);
  }

  // Sin `marca`: documentos de la automotora (su logo, o su nombre). Con texto: el emisor que indique cada documento.
  title(main, sub, marca) {
    const propia = getMarca();
    const logo = marca === undefined && propia.logo ? leerJpeg(propia.logo) : null;
    const texto = marca === undefined ? propia.nombre.toUpperCase() : marca;
    if (logo) {
      const k = Math.min(140 / logo.width, 36 / logo.height);
      this.image(logo, MARGIN, this.y - logo.height * k, logo.width * k, logo.height * k);
      this.y -= logo.height * k + 4;
    } else if (texto) this.text(MARGIN, this.y - 8, texto, { size: 8, bold: true, gray: 0.45 });
    this.y -= 26;
    this.text(MARGIN, this.y, main, { size: 18, bold: true });
    this.y -= 18;
    if (sub) { this.text(MARGIN, this.y, sub, { size: 9, gray: 0.4 }); this.y -= 8; }
    this.line(MARGIN, this.y, PAGE_W - MARGIN, this.y, 0.6);
    this.y -= 16;
  }

  sectionBar(title) {
    this.ensure(40); // evita un título huérfano al pie de la página
    this.y -= 4;
    this.rect(MARGIN, this.y - 14, CONTENT_W, 18, 0.93);
    this.text(MARGIN + 6, this.y - 8, title, { size: 10.5, bold: true });
    this.y -= 26;
  }

  /** Pares etiqueta/valor en `cols` columnas. */
  fields(pairs, cols = 2) {
    const colW = CONTENT_W / cols;
    for (let i = 0; i < pairs.length; i += cols) {
      const row = pairs.slice(i, i + cols);
      const wrapped = row.map(([, v]) => wrapText(v || "—", colW - 10, 10));
      const h = 12 + Math.max(...wrapped.map((w) => w.length)) * 12 + 4;
      this.ensure(h);
      row.forEach(([label], c) => {
        const x = MARGIN + c * colW;
        this.text(x, this.y, label, { size: 7.5, gray: 0.5 });
        wrapped[c].forEach((ln, k) => this.text(x, this.y - 12 - k * 12, ln, { size: 10 }));
      });
      this.y -= h;
    }
  }

  paragraph(label, value) {
    const lines = wrapText(value || "—", CONTENT_W, 10);
    this.ensure(14 + 12);
    this.text(MARGIN, this.y, label, { size: 7.5, gray: 0.5 });
    this.y -= 12;
    for (const ln of lines) {
      this.ensure(12);
      this.text(MARGIN, this.y, ln, { size: 10 });
      this.y -= 12;
    }
    this.y -= 4;
  }

  /**
   * Tabla. cols: [{ title, w, align? }] (w en puntos; la suma debe ser CONTENT_W).
   * rows: arreglos de textos. Repite el encabezado al saltar de página.
   */
  table(cols, rows) {
    const drawHeader = () => {
      this.ensure(22);
      let x = MARGIN;
      for (const c of cols) {
        const tx = c.align === "right" ? x + c.w - 6 - textWidth(c.title, 7.5, true) : x + 6;
        this.text(tx, this.y - 8, c.title.toUpperCase(), { size: 7.5, bold: true, gray: 0.45 });
        x += c.w;
      }
      this.y -= 14;
      this.line(MARGIN, this.y, PAGE_W - MARGIN, this.y, 0.7);
      this.y -= 2;
    };
    drawHeader();
    for (const row of rows) {
      const wrapped = row.map((cell, i) => wrapText(cell === "" || cell == null ? "—" : cell, cols[i].w - 12, 9.5));
      const lines = Math.max(...wrapped.map((w) => w.length));
      const h = lines * 11.5 + 8;
      if (this.ensure(h)) drawHeader();
      let x = MARGIN;
      wrapped.forEach((ls, i) => {
        ls.forEach((ln, k) => {
          const c = cols[i];
          const tx = c.align === "right" ? x + c.w - 6 - textWidth(ln, 9.5) : x + 6;
          this.text(tx, this.y - 10 - k * 11.5, ln, { size: 9.5, gray: i === 0 ? 0.1 : 0.2 });
        });
        x += cols[i].w;
      });
      this.y -= h;
      this.line(MARGIN, this.y + 1, PAGE_W - MARGIN, this.y + 1, 0.9);
    }
    this.y -= 6;
  }

  /** Una línea de detalle compacta: concepto a la izquierda, detalle al centro y monto a la derecha. */
  item(concepto, detalle, monto) {
    this.ensure(14);
    const base = this.y - 10;
    this.text(MARGIN + 6, base, concepto, { size: 9.5 });
    if (detalle) this.text(MARGIN + 300, base, detalle, { size: 8.5, gray: 0.45 });
    this.text(PAGE_W - MARGIN - 6 - textWidth(monto, 9.5), base, monto, { size: 9.5 });
    this.y -= 13;
  }

  /** Línea de subtotal/total con el monto alineado a la derecha. */
  totalLine(label, value, { big = false, bold = true } = {}) {
    const size = big ? 12 : 10;
    this.ensure(big ? 44 : 22);
    if (big) { this.y -= 4; this.line(MARGIN, this.y, PAGE_W - MARGIN, this.y, 0.4); this.y -= 6; }
    const base = this.y - (big ? 12 : 10);
    this.text(MARGIN + 6, base, label, { size, bold });
    this.text(PAGE_W - MARGIN - 6 - textWidth(value, size, bold), base, value, { size, bold });
    this.y -= big ? 24 : 18;
  }

  /** Devuelve el PDF como Uint8Array (bytes Latin-1). */
  build() {
    const total = this.pages.length;
    const pageContents = this.pages.map((ops, i) => {
      const footer = [
        `0.8 G 0.5 w ${MARGIN} 40 m ${PAGE_W - MARGIN} 40 l S`,
        `0.5 g BT /F1 8 Tf 1 0 0 1 ${MARGIN} 28 Tm (${escapePdf(this.footerLabel)}) Tj ET`,
        `0.5 g BT /F1 8 Tf 1 0 0 1 ${PAGE_W - MARGIN - 70} 28 Tm (${escapePdf(`Página ${i + 1} de ${total}`)}) Tj ET`,
      ];
      return [...ops, ...footer].join("\n");
    });

    // Objetos: 1 catálogo, 2 páginas, 3 Helvetica, 4 Helvetica-Bold, luego (página, contenido) por página.
    const objs = [];
    const pageObjNums = pageContents.map((_, i) => 5 + i * 2);
    objs[1] = "<< /Type /Catalog /Pages 2 0 R >>";
    objs[2] = `<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(" ")}] /Count ${total} >>`;
    objs[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
    objs[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
    const imageBase = 5 + total * 2;
    pageContents.forEach((content, i) => {
      const pn = 5 + i * 2;
      const usadas = Array.from(this.pageImages[i]);
      const xobj = usadas.length ? ` /XObject << ${usadas.map((n) => `/Im${n + 1} ${imageBase + n} 0 R`).join(" ")} >>` : "";
      objs[pn] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${xobj} >> /Contents ${pn + 1} 0 R >>`;
      objs[pn + 1] = `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
    });
    this.images.forEach((img, n) => {
      const cs = img.comps === 1 ? "/DeviceGray" : "/DeviceRGB";
      objs[imageBase + n] = `<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace ${cs} /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.data.length} >>\nstream\n${img.data}\nendstream`;
    });

    let out = "%PDF-1.4\n";
    const offsets = [];
    for (let n = 1; n < objs.length; n++) {
      offsets[n] = out.length;
      out += `${n} 0 obj\n${objs[n]}\nendobj\n`;
    }
    const xref = out.length;
    out += `xref\n0 ${objs.length}\n0000000000 65535 f \n`;
    for (let n = 1; n < objs.length; n++) out += `${String(offsets[n]).padStart(10, "0")} 00000 n \n`;
    out += `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;

    const bytes = new Uint8Array(out.length);
    for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
    return bytes;
  }
}

/* ---------- informes ---------- */
const fechaLarga = (iso) => {
  if (!iso) return "";
  const d = new Date(`${String(iso).slice(0, 10)}T00:00:00`);
  return isNaN(d) ? String(iso) : d.toLocaleDateString("es-CL", { day: "2-digit", month: "long", year: "numeric" });
};

/**
 * Informe de inspección.
 * @param record  datos guardados de la inspección
 * @param opts    { sections: CHECKLIST_SECTIONS, inspectorNombre }
 */
export function buildInspeccionPdf(record, { sections, inspectorNombre = "", sinPropietario = false }) {
  const pdf = new PdfDoc(`Informe de inspección · ${[record.marca, record.modelo].filter(Boolean).join(" ")} ${record.inscripcion || ""}`.trim());
  pdf.title("Informe de inspección", `${fechaLarga(record.fecha)}${inspectorNombre ? ` · Inspector: ${inspectorNombre}` : ""}`);

  pdf.sectionBar("Datos del vehículo");
  pdf.fields([
    ["INSCRIPCIÓN", record.inscripcion], ["AÑO", record.anio],
    ["MARCA", record.marca], ["MODELO", record.modelo],
    ["NRO MOTOR", record.nroMotor], ["NRO CHASIS", record.nroChasis],
    ["NRO SERIE", record.nroSerie], ["NRO VIN", record.nroVin],
    ["COLOR", record.color],
  ]);

  if (!sinPropietario) {
    pdf.sectionBar("Datos del propietario");
    pdf.fields([["NOMBRE", record.propietarioNombre], ["R.U.N.", record.propietarioRun]]);
  }

  const cols = [{ title: "Ítem", w: 215 }, { title: "Estado", w: 80 }, { title: "Observación", w: CONTENT_W - 295 }];
  for (const section of sections) {
    pdf.sectionBar(section.title);
    const rows = section.items.map((it) => {
      const st = (record.checklist || {})[it.id] || {};
      return [it.label, st.estado || "", st.observacion || ""];
    });
    pdf.table(cols, rows);
  }
  return pdf.build();
}

/**
 * Informe de tasación.
 * @param opts { sections: TASACION_SECTIONS, getItems(section), fmt(n) -> "$1.000", inspectorNombre }
 */
export function buildTasacionPdf(record, { sections, getItems, fmt, inspectorNombre = "", sinPropietario = false }) {
  const pdf = new PdfDoc(`Informe de tasación · ${record.vehiculo || ""} ${record.patente || ""}`.trim());
  pdf.title("Informe de tasación", `${fechaLarga(record.fecha)}${inspectorNombre ? ` · Inspector: ${inspectorNombre}` : ""}`);

  pdf.sectionBar("Datos de la tasación");
  pdf.fields([
    ...(sinPropietario ? [] : [["PROPIETARIO", record.propietario]]), ["VEHÍCULO", record.vehiculo],
    ["PATENTE", record.patente], ["AÑO", record.anio],
    ["KILOMETRAJE", record.kilometraje], ["ESTADO GENERAL", record.estadoGeneral],
  ]);
  if (record.observaciones) pdf.paragraph("OBSERVACIONES", record.observaciones);

  const checklist = record.checklist || {};
  const totals = computeTasacionTotals(checklist, sections, getItems);
  const final = computeValorFinal(record.valorComercial, totals.total);
  const cols = [{ title: "Pieza", w: 230 }, { title: "Estado", w: 120 }, { title: "Valorización", w: CONTENT_W - 350, align: "right" }];

  // Resumen: solo las piezas que tienen valorización.
  pdf.ensure(40);
  pdf.text(MARGIN, pdf.y - 6, "Resumen: se listan solo las piezas con valorización.", { size: 8.5, gray: 0.5 });
  pdf.gap(16);
  let listed = 0;
  for (const section of sections) {
    const rows = [];
    for (const it of getItems(section)) {
      const st = checklist[it.id] || {};
      const valor = Number(st.valor);
      if (!Number.isFinite(valor) || valor === 0) continue;
      const dynamic = section.type === "dynamic";
      let estado = st.estado || "";
      if (!dynamic && it.extra && st[it.extra.id]) estado = [estado, `${it.extra.label}: ${st[it.extra.id]}`].filter(Boolean).join(" · ");
      rows.push([dynamic ? (st.nombre || "(sin nombre)") : it.label, estado, fmt(valor)]);
    }
    if (rows.length === 0) continue;
    listed++;
    pdf.sectionBar(section.title);
    pdf.table(cols, rows);
    pdf.totalLine(`Subtotal ${section.title.replace(/^\d+\.\s*/, "")}`, fmt(totals.bySection[section.id]));
  }
  if (listed === 0) {
    pdf.ensure(20);
    pdf.text(MARGIN + 6, pdf.y - 4, "Sin piezas con valorización.", { size: 9.5, gray: 0.5 });
    pdf.gap(20);
  }

  // Cierre: valor comercial menos el total de valorizaciones.
  pdf.gap(8);
  pdf.ensure(120);
  pdf.sectionBar("Resumen de valorización");
  pdf.totalLine("Valor comercial estimado", fmt(final.valorComercial));
  pdf.totalLine("Menos: Total valorizaciones", fmt(final.total));
  pdf.totalLine("Valor final", fmt(final.final), { big: true });
  return pdf.build();
}

/**
 * Lee un JPEG en formato data URL ("data:image/jpeg;base64,...") y devuelve sus bytes (como texto Latin-1,
 * que es como este generador arma el PDF) y su tamaño. Devuelve null si no es un JPEG en gris o color.
 */
export function leerJpeg(dataUrl) {
  const m = /^data:image\/jpe?g;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ""));
  if (!m) return null;
  let bin;
  try { bin = atob(m[1]); } catch (e) { return null; }
  if (bin.charCodeAt(0) !== 0xff || bin.charCodeAt(1) !== 0xd8) return null;
  let i = 2;
  while (i + 9 < bin.length) {
    if (bin.charCodeAt(i) !== 0xff) { i++; continue; }
    const marker = bin.charCodeAt(i + 1);
    if (marker === 0xff) { i++; continue; }
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const height = (bin.charCodeAt(i + 5) << 8) | bin.charCodeAt(i + 6);
      const width = (bin.charCodeAt(i + 7) << 8) | bin.charCodeAt(i + 8);
      const comps = bin.charCodeAt(i + 9);
      if (!width || !height || (comps !== 1 && comps !== 3)) return null;
      return { data: bin, width, height, comps };
    }
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { i += 2; continue; }
    i += 2 + ((bin.charCodeAt(i + 2) << 8) | bin.charCodeAt(i + 3));
  }
  return null;
}

/**
 * Cotización para el cliente.
 * @param c  { numero, fecha, vigenciaHasta, cliente, vehiculo, precio_lista, descuento, parte_pago, financiamiento,
 *             notas, ejecutivo, local, condiciones, fotos: [dataUrl, ...] }
 * @param fmt  (n) -> "$1.000"
 */
export function buildCotizacionPdf(c, { fmt }) {
  const folio = `COT-${String(c.numero || 0).padStart(6, "0")}`;
  const v = c.vehiculo || {};
  const pdf = new PdfDoc(`Cotización ${folio} · ${[v.marca, v.modelo].filter(Boolean).join(" ")} · ${c.local || getMarca().nombre}`);
  pdf.title(`Cotización ${folio}`, `${fechaLarga(c.fecha)}${c.vigenciaHasta ? ` · Válida hasta el ${fechaLarga(c.vigenciaHasta)}` : ""}`);

  const cli = c.cliente || {};
  pdf.sectionBar("Cliente");
  pdf.fields([["NOMBRE", cli.nombre], ["RUT", cli.rut], ["TELÉFONO", cli.telefono], ["CORREO", cli.email]]);

  pdf.sectionBar("Vehículo");
  pdf.fields([
    ["MARCA", v.marca], ["MODELO", [v.modelo, v.version].filter(Boolean).join(" ")],
    ["AÑO", v.anio], ["KILOMETRAJE", v.km != null ? `${Number(v.km).toLocaleString("es-CL")} km` : ""],
    ["TRANSMISIÓN", v.transmision], ["COMBUSTIBLE", v.combustible],
    ["COLOR", v.color], ["PATENTE", v.patente],
  ]);

  // Una sola foto del vehículo, pequeña (la primera que se pueda leer).
  const foto = (c.fotos || []).map(leerJpeg).find(Boolean);
  if (foto) {
    const boxW = 170, boxH = 115;
    pdf.ensure(boxH + 12);
    pdf.image(foto, MARGIN, pdf.y - boxH, boxW, boxH);
    pdf.y -= boxH + 12;
  }

  const calc = calcularCotizacion({ precioLista: c.precio_lista, descuento: c.descuento, parteDePago: c.parte_pago, financiamiento: c.financiamiento });
  pdf.sectionBar("Precio");
  pdf.totalLine("Precio de lista", fmt(c.precio_lista));
  if (calc.bono > 0) pdf.totalLine("Bono financiamiento", `− ${fmt(calc.bono)}`);
  if (Number(c.descuento) > 0) pdf.totalLine(`Descuento (${calc.descuentoPct.toLocaleString("es-CL")}%)`, `− ${fmt(c.descuento)}`);
  pdf.totalLine("Precio final", fmt(calc.precioFinal), { big: true });

  const pp = c.parte_pago || {};
  if (pp.tiene) {
    pdf.sectionBar("Vehículo en parte de pago");
    pdf.fields([
      ["VEHÍCULO", [pp.marca, pp.modelo].filter(Boolean).join(" ")], ["AÑO", pp.anio],
      ["KILOMETRAJE", pp.km != null ? `${Number(pp.km).toLocaleString("es-CL")} km` : ""], ["PATENTE", pp.patente],
    ]);
  }

  const fin = c.financiamiento || {};
  pdf.ensure(fin.quiere ? 260 : 150); // el resumen de pago va completo en una misma página
  pdf.sectionBar("Resumen de pago");
  pdf.totalLine("Precio final", fmt(calc.precioFinal));
  if (pp.tiene) pdf.totalLine("Menos: vehículo en parte de pago", `− ${fmt(calc.parte)}`);
  pdf.totalLine("Saldo a pagar", fmt(calc.saldo), { big: !fin.quiere });
  if (fin.quiere) {
    pdf.totalLine("Menos: pie", `− ${fmt(calc.pie)}`);
    pdf.totalLine("Monto a financiar", fmt(calc.montoFinanciar), { big: true });
    pdf.fields([
      ["PLAZO", fin.plazo_meses ? `${fin.plazo_meses} meses` : ""], ["BANCO / FINANCIERA", fin.banco],
      ["CUOTA MENSUAL ESTIMADA", calc.cuota ? fmt(calc.cuota) : ""], ["TASA MENSUAL REFERENCIAL", fin.tasa_mensual_pct ? `${fin.tasa_mensual_pct}%` : ""],
    ]);
    pdf.paragraph("AVISO", "La cuota es una estimación referencial. El monto, la tasa y las condiciones finales dependen de la evaluación de la entidad financiera.");
  }

  if (c.notas) pdf.paragraph("OBSERVACIONES", c.notas);
  if (c.condiciones) pdf.paragraph("CONDICIONES", c.condiciones);
  pdf.sectionBar("Su ejecutivo");
  pdf.fields([["NOMBRE", c.ejecutivo], ["LOCAL", c.local]]);
  return pdf.build();
}

/**
 * Nota de compra de un vehículo (se genera al concretar la compra, con todos los datos y documentos completos).
 * @param n  { folio, fecha, local, ejecutivo, aprobado_por, monto_final, medio_pago, fecha_pago, vehiculo, vendedor, permiso, revision_tecnica, soap, documentos }
 */
export function buildNotaCompraPdf(n, { fmt }) {
  const v = n.vehiculo || {};
  const pdf = new PdfDoc(`Nota de compra ${n.folio} · ${[v.marca, v.modelo].filter(Boolean).join(" ")} · ${n.local || getMarca().nombre}`);
  pdf.title(`Nota de compra ${n.folio}`, fechaLarga(String(n.fecha || "").slice(0, 10)));
  const ven = n.vendedor || {};
  pdf.sectionBar("Vendedor");
  pdf.fields([["NOMBRE", ven.nombre], ["RUT", ven.rut], ["TELÉFONO", ven.telefono], ["CORREO", ven.email], ["DIRECCIÓN", ven.direccion], ["COMUNA", ven.comuna], ["BANCO", ven.banco], ["TIPO DE CUENTA", ven.tipo_cuenta], ["NÚMERO DE CUENTA", ven.numero_cuenta]]);
  pdf.sectionBar("Vehículo");
  pdf.fields([
    ["PATENTE", v.patente], ["MARCA", v.marca], ["MODELO", [v.modelo, v.version].filter(Boolean).join(" ")], ["AÑO", v.anio],
    ["KILOMETRAJE", v.km != null ? `${Number(v.km).toLocaleString("es-CL")} km` : ""], ["COLOR", v.color],
  ]);
  pdf.sectionBar("Pago");
  pdf.totalLine("Monto pagado al vendedor", fmt(n.monto_final), { big: true });
  pdf.fields([["MEDIO DE PAGO", n.medio_pago], ["FECHA DE PAGO", n.fecha_pago ? fechaLarga(String(n.fecha_pago).slice(0, 10)) : ""]]);
  // Cada pago al dueño: fecha, medio, cuenta de la empresa desde la que se pagó, referencia y cuántos respaldos tiene.
  if ((n.detalle_pagos || []).length) {
    pdf.sectionBar("Detalle de cada pago al vendedor");
    for (const p of n.detalle_pagos) {
      const partes = [p.fecha_pago ? fechaLarga(String(p.fecha_pago).slice(0, 10)) : "", p.medio_nombre, p.cuenta ? `desde ${p.cuenta}` : "", p.referencia ? `ref. ${p.referencia}` : "", p.respaldos ? `${p.respaldos} respaldo${p.respaldos === 1 ? "" : "s"}` : ""].filter(Boolean);
      const etiqueta = partes.join(" · ");
      pdf.totalLine(etiqueta.length > 88 ? `${etiqueta.slice(0, 85)}...` : etiqueta, fmt(p.monto), { bold: false });
    }
  }
  const f = (d) => (d ? fechaLarga(String(d).slice(0, 10)) : "");
  pdf.sectionBar("Documentos con vencimiento");
  pdf.fields([
    ["PERMISO DE CIRCULACIÓN VENCE", f(n.permiso && n.permiso.vence_en)], ["PRECIO PAGADO DEL PERMISO", n.permiso && n.permiso.precio != null ? fmt(n.permiso.precio) : ""],
    ["REVISIÓN TÉCNICA VENCE", f(n.revision_tecnica && n.revision_tecnica.vence_en)], ["SOAP VENCE", f(n.soap && n.soap.vence_en)],
  ]);
  if ((n.documentos || []).length) pdf.paragraph("DOCUMENTOS RECIBIDOS", n.documentos.join(" · "));
  pdf.sectionBar("Compra realizada por");
  pdf.fields([["EJECUTIVO", n.ejecutivo], ["APROBADA POR", n.aprobado_por], ["LOCAL", n.local]]);
  return pdf.build();
}

/**
 * Comprobante de consignación de un vehículo (se genera con el contrato registrado y los datos y documentos completos).
 * @param n  { folio, fecha, local, ejecutivo, vehiculo, precio_piso, precio_publicacion, plazo_dias, vence_en, notas, dueno, permiso, revision_tecnica, soap, documentos }
 */
export function buildComprobanteConsignacionPdf(n, { fmt }) {
  const v = n.vehiculo || {};
  const pdf = new PdfDoc(`Comprobante de consignación ${n.folio} · ${[v.marca, v.modelo].filter(Boolean).join(" ")} · ${n.local || getMarca().nombre}`);
  pdf.title(`Comprobante de consignación ${n.folio}`, fechaLarga(String(n.fecha || "").slice(0, 10)));
  const d = n.dueno || {};
  pdf.sectionBar("Dueño del vehículo");
  pdf.fields([["NOMBRE", d.nombre], ["RUT", d.rut], ["TELÉFONO", d.telefono], ["CORREO", d.email], ["DIRECCIÓN", d.direccion], ["COMUNA", d.comuna], ["BANCO", d.banco], ["TIPO DE CUENTA", d.tipo_cuenta], ["NÚMERO DE CUENTA", d.numero_cuenta]]);
  pdf.sectionBar("Vehículo");
  pdf.fields([
    ["PATENTE", v.patente], ["MARCA", v.marca], ["MODELO", [v.modelo, v.version].filter(Boolean).join(" ")], ["AÑO", v.anio],
    ["KILOMETRAJE", v.km != null ? `${Number(v.km).toLocaleString("es-CL")} km` : ""], ["COLOR", v.color],
  ]);
  pdf.sectionBar("Condiciones de la consignación");
  pdf.totalLine("Precio piso (lo mínimo que recibe el dueño)", fmt(n.precio_piso), { big: true });
  pdf.totalLine("Precio de publicación", fmt(n.precio_publicacion));
  const f = (x) => (x ? fechaLarga(String(x).slice(0, 10)) : "");
  pdf.fields([["PLAZO", n.plazo_dias ? `${n.plazo_dias} días` : ""], ["VENCE", f(n.vence_en)]]);
  if (n.notas) pdf.paragraph("OBSERVACIONES", n.notas);
  pdf.sectionBar("Documentos con vencimiento");
  pdf.fields([
    ["PERMISO DE CIRCULACIÓN VENCE", f(n.permiso && n.permiso.vence_en)], ["PRECIO PAGADO DEL PERMISO", n.permiso && n.permiso.precio != null ? fmt(n.permiso.precio) : ""],
    ["REVISIÓN TÉCNICA VENCE", f(n.revision_tecnica && n.revision_tecnica.vence_en)], ["SOAP VENCE", f(n.soap && n.soap.vence_en)],
  ]);
  if ((n.documentos || []).length) pdf.paragraph("DOCUMENTOS RECIBIDOS", n.documentos.join(" · "));
  pdf.sectionBar("Consignación registrada por");
  pdf.fields([["EJECUTIVO", n.ejecutivo], ["LOCAL", n.local]]);
  return pdf.build();
}

/**
 * Contrato de consignación para firmar (borrador): comparecencia, cláusulas y hoja de firmas con huella y testigos.
 * @param c  datos para contratoConsignacion (ver contrato-consignacion-core.js)
 */
export function buildContratoConsignacionPdf(c, { fmt }) {
  if (!c.empresa) c = { ...c, empresa: { nombre: getMarca().nombre } };
  const { partes, clausulas } = contratoConsignacion(c, fmt);
  const v = c.vehiculo || {};
  const pdf = new PdfDoc(`Contrato de consignación · ${[v.marca, v.modelo].filter(Boolean).join(" ")} ${v.patente || ""} · ${(c.local && c.local.nombre) || getMarca().nombre}`);
  pdf.title("Contrato de consignación de vehículo", fechaLarga(String(c.fecha || "").slice(0, 10)));
  pdf.paragraph("COMPARECENCIA", partes);
  pdf.sectionBar("Condiciones principales");
  pdf.fields([
    ["PATENTE", v.patente], ["VEHÍCULO", [v.marca, v.modelo, v.anio].filter(Boolean).join(" ")],
    ["PRECIO PISO", fmt(c.precio_piso)], ["PRECIO DE PUBLICACIÓN", fmt(c.precio_publicacion)],
    ["PLAZO", c.plazo_dias ? `${c.plazo_dias} días` : ""], ["VENCE", fechaLarga(contratoConsignacion(c, fmt).vence)],
  ]);
  pdf.sectionBar("Cláusulas");
  for (const cl of clausulas) pdf.paragraph(cl.titulo, cl.texto);

  // Hoja de firmas: el dueño (con huella), el representante del local y dos testigos.
  pdf.newPage();
  pdf.sectionBar("Firmas");
  const d = c.dueno || {};
  const caja = (x, w, titulo, nombre, rut, conHuella) => {
    const top = pdf.y;
    const h = 96;
    pdf.line(x, top, x + w, top, 0.6); pdf.line(x, top - h, x + w, top - h, 0.6); pdf.line(x, top, x, top - h, 0.6); pdf.line(x + w, top, x + w, top - h, 0.6);
    pdf.text(x + 6, top - 12, titulo, { size: 8, bold: true, gray: 0.4 });
    if (conHuella) { const hx = x + w - 62; pdf.line(hx, top - 20, hx + 52, top - 20, 0.7); pdf.line(hx, top - 82, hx + 52, top - 82, 0.7); pdf.line(hx, top - 20, hx, top - 82, 0.7); pdf.line(hx + 52, top - 20, hx + 52, top - 82, 0.7); pdf.text(hx + 14, top - 90, "HUELLA", { size: 6.5, gray: 0.5 }); }
    pdf.line(x + 8, top - 66, x + (conHuella ? w - 72 : w - 8), top - 66, 0.5);
    pdf.text(x + 8, top - 77, nombre || "Nombre", { size: 8.5 });
    pdf.text(x + 8, top - 88, rut ? `RUT ${rut}` : "RUT", { size: 8.5 });
  };
  const mitad = (CONTENT_W - 16) / 2;
  pdf.ensure(110);
  caja(MARGIN, mitad, "EL CONSIGNANTE (DUEÑO)", d.nombre, d.rut, true);
  caja(MARGIN + mitad + 16, mitad, `EL CONSIGNATARIO (${(c.empresa?.nombre || getMarca().nombre).toUpperCase()})`, c.ejecutivo, "", false);
  pdf.y -= 112;
  pdf.ensure(110);
  caja(MARGIN, mitad, "TESTIGO 1", "", "", false);
  caja(MARGIN + mitad + 16, mitad, "TESTIGO 2", "", "", false);
  pdf.y -= 112;
  pdf.paragraph("NOTA", "Este contrato debe ser firmado por ambas partes. Una vez firmado, el ejecutivo lo sube como documento obligatorio de la consignación.");
  return pdf.build();
}

/**
 * Nota de venta de un vehículo (venta aprobada): cliente, vehículo, precio, detalle de lo pagado y respaldos de pago.
 * @param n  { folio, fecha, fecha_entrega, local, ejecutivo, aprobado_por, cliente, vehiculo, precio_lista, precio_final, pagos: { reserva, parte_pago, financiado, financiera, saldo },
 *             vehiculo_parte_pago, validacion, respaldos: [{ nombre, archivos }] }
 */
export function buildNotaVentaPdf(n, { fmt }) {
  const v = n.vehiculo || {};
  const pdf = new PdfDoc(`Nota de venta ${n.folio} · ${[v.marca, v.modelo].filter(Boolean).join(" ")} · ${n.local || getMarca().nombre}`);
  pdf.title(`Nota de venta ${n.folio}`, fechaLarga(String(n.fecha || "").slice(0, 10)));
  const cli = n.cliente || {};
  pdf.sectionBar("Cliente");
  pdf.fields([["NOMBRE", cli.nombre], ["RUT", cli.rut], ["TELÉFONO", cli.telefono], ["CORREO", cli.email], ["DIRECCIÓN", cli.direccion], ["COMUNA", cli.comuna]]);
  pdf.sectionBar("Vehículo vendido");
  pdf.fields([
    ["PATENTE", v.patente], ["MARCA", v.marca], ["MODELO", [v.modelo, v.version].filter(Boolean).join(" ")], ["AÑO", v.anio],
    ["KILOMETRAJE", v.km != null ? `${Number(v.km).toLocaleString("es-CL")} km` : ""], ["FECHA DE ENTREGA", n.fecha_entrega ? fechaLarga(String(n.fecha_entrega).slice(0, 10)) : ""],
  ]);
  const p = n.pagos || {};
  pdf.sectionBar("Precio y detalle de los pagos");
  if (n.precio_lista != null && Number(n.precio_lista) !== Number(n.precio_final)) pdf.totalLine("Precio de lista", fmt(n.precio_lista));
  pdf.totalLine("Precio de venta", fmt(n.precio_final), { big: true });
  if (Number(p.reserva) > 0) pdf.totalLine("Pagado como reserva", fmt(p.reserva), { bold: false });
  if (Number(p.parte_pago) > 0) {
    const pp = n.vehiculo_parte_pago || {};
    const detalle = [pp.marca, pp.modelo, pp.anio, pp.patente].filter(Boolean).join(" ");
    pdf.totalLine(`Vehículo recibido en parte de pago${detalle ? ` (${detalle})` : ""}`, fmt(p.parte_pago), { bold: false });
  }
  if (Number(p.financiado) > 0) pdf.totalLine(`Crédito pagado por la financiera${p.financiera ? ` (${p.financiera})` : ""}`, fmt(p.financiado), { bold: false });
  pdf.totalLine("Saldo pagado (contado o transferencia)", fmt(p.saldo), { bold: false });
  pdf.totalLine("Total pagado", fmt(n.precio_final), { big: true });
  // Cada pago por separado: fecha, medio, cuenta de la empresa donde llegó, referencia y cuántos respaldos tiene.
  if ((n.detalle_pagos || []).length) {
    pdf.sectionBar("Detalle de cada pago");
    for (const p of n.detalle_pagos) {
      const partes = [p.fecha_pago ? fechaLarga(String(p.fecha_pago).slice(0, 10)) : "", p.medio_nombre, p.cuenta ? `cuenta ${p.cuenta}` : "", p.referencia ? `ref. ${p.referencia}` : "", p.respaldos ? `${p.respaldos} respaldo${p.respaldos === 1 ? "" : "s"}` : ""].filter(Boolean);
      const etiqueta = partes.join(" · ");
      pdf.totalLine(etiqueta.length > 88 ? `${etiqueta.slice(0, 85)}...` : etiqueta, fmt(p.monto), { bold: false });
    }
  }
  if ((n.respaldos || []).length) pdf.paragraph("RESPALDOS ADJUNTOS", n.respaldos.map((r) => `${r.nombre}${r.archivos ? ` (${r.archivos} archivo${r.archivos === 1 ? "" : "s"})` : ""}`).join(" · "));
  if (n.validacion) pdf.paragraph("VALIDACIÓN DE DOCUMENTOS", `${n.validacion.folio}: ${n.validacion.estado === "aprobada" ? "aprobada" : n.validacion.estado}`);
  pdf.sectionBar("Venta realizada por");
  pdf.fields([["EJECUTIVO", n.ejecutivo], ["APROBADA POR", n.aprobado_por], ["LOCAL", n.local]]);
  return pdf.build();
}

/**
 * Contrato de compraventa de vehículo (réplica del contrato de Autofact Pro): comparecencia, cláusulas y firmas de ambas partes.
 * @param c  datos para contratoCompraventa (ver contrato-compraventa-core.js)
 */
export function buildContratoCompraventaPdf(c, { fmt }) {
  const { comparecencia, clausulas, vendedor, comprador } = contratoCompraventa(c, fmt);
  const v = c.vehiculo || {};
  const pdf = new PdfDoc(`Contrato de compraventa · ${[v.marca, v.modelo].filter(Boolean).join(" ")} ${v.patente || ""}`);
  pdf.title("Contrato de compraventa de vehículo", fechaLarga(String(c.fecha || "").slice(0, 10)));
  pdf.paragraph("COMPARECENCIA", comparecencia);
  for (const cl of clausulas) pdf.paragraph(cl.titulo, cl.texto);
  pdf.ensure(130);
  pdf.sectionBar("Firmas");
  const caja = (x, w, titulo, nombre, rut) => {
    const top = pdf.y;
    const h = 96;
    pdf.line(x, top, x + w, top, 0.6); pdf.line(x, top - h, x + w, top - h, 0.6); pdf.line(x, top, x, top - h, 0.6); pdf.line(x + w, top, x + w, top - h, 0.6);
    pdf.text(x + 6, top - 12, titulo, { size: 8, bold: true, gray: 0.4 });
    pdf.line(x + 8, top - 66, x + w - 8, top - 66, 0.5);
    pdf.text(x + 8, top - 77, nombre || "Nombre", { size: 8.5 });
    pdf.text(x + 8, top - 88, rut ? `RUT ${rut}` : "RUT", { size: 8.5 });
  };
  const mitad = (CONTENT_W - 16) / 2;
  const ven = c.vendedor || {};
  const com = c.comprador || {};
  caja(MARGIN, mitad, "FIRMA DEL VENDEDOR", vendedor === "________" ? "" : vendedor, ven.representante ? ven.rut_representante : ven.rut);
  caja(MARGIN + mitad + 16, mitad, "FIRMA DEL COMPRADOR", comprador === "________" ? "" : comprador, com.rut);
  pdf.y -= 112;
  pdf.paragraph("NOTA", "Borrador generado por el sistema a partir del modelo de contrato de la plataforma de transferencias. Debe ser firmado por ambas partes (firma electrónica o ante notario) y revisado por un abogado antes de usarse.");
  return pdf.build();
}

/**
 * Liquidaciones de sueldo (una por página): empresa y trabajador, haberes imponibles y no imponibles, descuentos legales,
 * líquido a pagar (en número y en palabras), lo que paga el empleador y las firmas.
 * @param docs  lista de liquidaciones (ver armarLiquidacion en liquidacion-core.js)
 */
export function buildLiquidacionesPdf(docs, { fmt }) {
  const lista = Array.isArray(docs) ? docs : [docs];
  const pdf = new PdfDoc(`Liquidación de sueldo · ${(lista[0] && lista[0].periodo) || ""}`);
  const items = (xs) => { for (const x of xs) pdf.item(x.concepto, x.detalle || "", fmt(x.monto)); pdf.y -= 2; };
  lista.forEach((d, i) => {
    if (i > 0) pdf.newPage();
    pdf.title(`${d.titulo} · ${d.periodo}`, [d.empresa.rut ? `RUT ${d.empresa.rut}` : "", d.empresa.domicilio].filter(Boolean).join(" · "), (d.empresa.razonSocial || "").toUpperCase());
    pdf.sectionBar("Trabajador");
    const t = d.trabajador;
    pdf.fields([["NOMBRE", t.nombre], ["RUT", t.rut], ["CARGO", t.cargo], ["FECHA DE INGRESO", t.fechaIngreso ? fechaLarga(t.fechaIngreso) : ""],
      ["CONTRATO", t.contrato], ["DÍAS TRABAJADOS", String(t.diasTrabajados)], ["AFP", t.afp], ["SALUD", t.salud]], 4);
    pdf.sectionBar("Haberes");
    items(d.imponibles);
    pdf.totalLine("Total imponible", fmt(d.totalImponible));
    if (d.noImponibles.length) {
      items(d.noImponibles);
      pdf.totalLine("Total no imponible", fmt(d.totalNoImponible));
    }
    pdf.totalLine("Total haberes", fmt(d.totalHaberes), { big: true });
    pdf.sectionBar("Descuentos");
    if (d.descuentos.length) items(d.descuentos);
    pdf.totalLine("Total descuentos", fmt(d.totalDescuentos));
    pdf.totalLine("LÍQUIDO A PAGAR", fmt(d.liquido), { big: true });
    pdf.paragraph("SON", d.liquidoPalabras.charAt(0).toUpperCase() + d.liquidoPalabras.slice(1));
    if (d.empleador.length) {
      pdf.sectionBar("Cotizaciones de cargo del empleador (no se descuentan al trabajador)");
      items(d.empleador);
    }
    pdf.paragraph("", `Base tributable ${fmt(d.baseTributable)}${d.uf ? ` · UF ${Number(d.uf).toLocaleString("es-CL")}` : ""}${d.utm ? ` · UTM ${fmt(d.utm)}` : ""}.`);
    // Firmas
    pdf.ensure(110);
    pdf.paragraph("", "Certifico que he recibido de mi empleador, a mi entera satisfacción, el monto líquido indicado en esta liquidación, y que no tengo cargo ni cobro alguno que hacer por concepto de las remuneraciones de este período.");
    pdf.y -= 40;
    const mitad = (CONTENT_W - 40) / 2;
    const firma = (x, a, b) => { pdf.line(x, pdf.y, x + mitad, pdf.y, 0.4); pdf.text(x, pdf.y - 12, a, { size: 8.5 }); if (b) pdf.text(x, pdf.y - 23, b, { size: 8, gray: 0.45 }); };
    firma(MARGIN, "Firma del empleador", d.empresa.razonSocial);
    firma(MARGIN + mitad + 40, "Firma del trabajador", `${t.nombre}${t.rut ? ` · RUT ${t.rut}` : ""}`);
    pdf.y -= 30;
  });
  return pdf.build();
}

/**
 * Informe financiero del mes (o del año) para el dueño: cifras clave contra el período anterior, estado de resultados, gastos por grupo,
 * ventas con su margen, caja y bancos, por cobrar y por pagar, inventario y pendientes. Ver armarInforme (informe-core.js).
 */
export function buildInformeMensualPdf(d, { fmt: fmtBase }) {
  const fmt = (n) => (Number(n) < 0 ? `-${fmtBase(-Number(n))}` : fmtBase(n));
  const pdf = new PdfDoc(`${d.titulo}${d.empresa.razonSocial ? ` · ${d.empresa.razonSocial}` : ""}`);
  const pct = (v) => (v === null || v === undefined ? "" : `${v > 0 ? "+" : ""}${String(v).replace(".", ",")}% vs ${d.anterior}`);
  const ant = (v) => (v === null || v === undefined ? "" : `${d.anterior}: ${fmt(v)}`);
  pdf.title(d.titulo, [d.empresa.rut ? `RUT ${d.empresa.rut}` : "", d.empresa.local ? `Local ${d.empresa.local}` : "", `Generado el ${fechaLarga(d.generado)}`].filter(Boolean).join(" · "), (d.empresa.razonSocial || getMarca().nombre).toUpperCase());

  pdf.sectionBar("Cifras clave");
  for (const c of d.cifras) pdf.item(c.nombre, c.anterior === null ? "" : pct(c.variacion) || ant(c.anterior), fmt(c.monto));
  pdf.y -= 4;

  if (d.alertas.length) {
    pdf.sectionBar(`Pendientes y alertas (${d.alertas.length})`);
    for (const a of d.alertas) {
      const lineas = wrapText(`${a.nivel === "alta" ? "[!] " : "- "}${a.texto}`, CONTENT_W - 12, 9.5);
      pdf.ensure(lineas.length * 12 + 2);
      lineas.forEach((ln, k) => pdf.text(MARGIN + 6, pdf.y - 10 - k * 12, ln, { size: 9.5, gray: a.nivel === "alta" ? 0.05 : 0.25 }));
      pdf.y -= lineas.length * 12 + 2;
    }
    pdf.y -= 4;
  }

  const r = d.resultados;
  pdf.sectionBar("Estado de resultados");
  pdf.item("Ventas de vehículos", r.anterior ? ant(r.anterior.ingresosVentas) : "", fmt(r.ingresosVentas));
  pdf.item("Costo de los vehículos vendidos", r.anterior ? ant(r.anterior.costoVentas) : "", fmt(-r.costoVentas));
  pdf.totalLine("Margen bruto", fmt(r.margenBruto));
  for (const x of r.otrosIngresos) pdf.item(x.nombre, "", fmt(x.monto));
  for (const g of r.grupos) pdf.item(g.nombre, g.anterior ? ant(g.anterior) : "", fmt(-g.monto));
  pdf.totalLine("Resultado del período", fmt(r.resultado), { big: true });

  if (d.ventas.length) {
    pdf.sectionBar(`Ventas del período (${d.ventas.length})`);
    pdf.table([{ title: "Venta", w: 66 }, { title: "Vehículo", w: 166 }, { title: "Precio", w: 82, align: "right" }, { title: "Costo", w: 82, align: "right" }, { title: "Margen", w: 111, align: "right" }],
      d.ventas.map((v) => [v.folio, v.vehiculo, fmt(v.precio), fmt(v.costo), `${fmt(v.margen)}${v.margenPct !== null && v.margenPct !== undefined ? ` (${String(v.margenPct).replace(".", ",")}%)` : ""}`]));
  }

  pdf.sectionBar("Caja y bancos");
  for (const c of d.caja.cuentas) {
    const u = c.conciliacion;
    const det = c.tipo !== "banco" ? "" : !u ? "sin conciliar" : u.faltan || u.diferencia ? `conciliación con diferencias (${u.hasta})` : `cuadrada al ${u.hasta}`;
    pdf.item(c.nombre.length > 52 ? `${c.nombre.slice(0, 50)}...` : c.nombre, det, fmt(c.saldo));
  }
  pdf.totalLine("Saldo total", fmt(d.caja.saldoTotal));
  pdf.item("Entró en el período", "", fmt(d.caja.entradas));
  pdf.item("Salió en el período", "", fmt(-d.caja.salidas));
  pdf.totalLine("Flujo neto del período", fmt(d.caja.neto));

  pdf.sectionBar("Por cobrar y por pagar");
  pdf.totalLine("Por cobrar (ventas con saldo pendiente)", fmt(d.porCobrar.total), { bold: true });
  for (const x of d.porCobrar.items.slice(0, 8)) pdf.item(`${x.folio} · ${x.vehiculo}`.slice(0, 60), x.estado === "pendiente" ? "por aprobar" : "", fmt(x.falta));
  pdf.totalLine("Por pagar (compras, consignaciones y nómina)", fmt(d.porPagar.total), { bold: true });
  for (const x of d.porPagar.items.slice(0, 8)) pdf.item(`${x.folio} · ${x.vehiculo}`.slice(0, 60), x.tipo === "nomina" ? "nómina" : x.tipo === "consignacion" ? "consignación" : "compra", fmt(x.falta));

  pdf.sectionBar("Inventario");
  pdf.item(`Autos propios en stock: ${d.inventario.propios}${d.inventario.consignados ? ` (y ${d.inventario.consignados} consignados)` : ""}`, "invertido", fmt(d.inventario.invertido));
  pdf.item("Margen esperado si se venden a precio de lista", "", fmt(d.inventario.margenEsperado));
  if (d.inventario.masAntiguos.length) {
    pdf.y -= 4;
    pdf.text(MARGIN + 6, pdf.y - 8, "Más tiempo en stock", { size: 7.5, gray: 0.5 });
    pdf.y -= 12;
    for (const v of d.inventario.masAntiguos) pdf.item(v.vehiculo.slice(0, 60), `${v.dias} días`, fmt(v.invertido));
  }
  pdf.y -= 12;

  pdf.paragraph("", "Montos tal como se registraron en el CRM (con IVA si el documento lo incluye). Es un informe de gestión: la contabilidad oficial y las declaraciones de impuestos las lleva el contador.");
  return pdf.build();
}

/** Nombre de archivo seguro: Inspeccion_TTHY51_2026-10-06.pdf */
export function pdfFileName(prefix, record) {
  const id = String(record.inscripcion || record.patente || "").replace(/[^A-Za-z0-9]+/g, "") || "sin-patente";
  return `${prefix}_${id}_${String(record.fecha || "").slice(0, 10) || "sin-fecha"}.pdf`;
}
