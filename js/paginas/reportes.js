// ============================================================================
// QUENDA — Reportes por ocupación (solo administración)
// Lista filtrable de viviendas: ocupadas por el propietario, ocupadas por
// inquilino (en renta), vacantes e inactivas. Se puede combinar con la
// ubicación y con una búsqueda; el resultado se descarga en Excel (.xlsx)
// con las mismas columnas del directorio.
// ============================================================================

import { listEstructura, listViviendas, viviendaNormalizada } from '../db.js?v=20261213d';
import { esc, toast } from '../ui.js?v=20261213d';
import { descargarExcel } from '../exportar.js?v=20261213d';

export const CATEGORIAS = [
  { clave: 'propia', texto: 'Ocupada por el propietario', badge: 'badge-ok', etiqueta: 'Propia' },
  { clave: 'renta', texto: 'Ocupada por inquilino (en renta)', badge: 'badge-renta', etiqueta: 'En renta' },
  { clave: 'vacante', texto: 'Vacía (vacante)', badge: 'badge-gris', etiqueta: 'Vacante' },
  { clave: 'inactiva', texto: 'Inactiva', badge: 'badge-error', etiqueta: 'Inactiva' },
];

export function categoriaDe(v) {
  if (!v.activo) return 'inactiva';
  if (v.tipo === 'renta') return 'renta';
  if (v.tipo === 'vacante') return 'vacante';
  return 'propia';
}

export async function render(cont, ctx) {
  const com = ctx.comunidad;
  const esTorre = com.tipoEstructura === 'torres';

  const [estructura, viviendasRaw] = await Promise.all([
    listEstructura(com.id),
    listViviendas(com.id),
  ]);
  const todas = viviendasRaw.map(viviendaNormalizada);

  const nombreDe = (id) => (estructura.find((e) => e.id === id) || {}).nombre || '—';
  const dirCorta = (v) => (esTorre ? `Apto ${v.numero || '—'}` : `Casa ${v.numero || '—'}`);
  const dirLarga = (v) => `${nombreDe(v.ubicaId)} · ${dirCorta(v)}`;

  const ordenadas = todas.slice().sort((a, b) =>
    dirLarga(a).localeCompare(dirLarga(b), 'es', { numeric: true }));

  cont.innerHTML = `
    <div class="cabecera-pagina">
      <div>
        <h1 class="titulo-pagina">Reportes · ${esc(com.nombre)}</h1>
        <p class="subtitulo">Viviendas por ocupación: marca los tipos que necesites, filtra por calle ${esTorre ? 'o torre' : 'o sector'} y descarga el reporte en Excel.</p>
      </div>
      <div class="cabecera-acciones">
        <button class="boton boton-primario" id="btn-reporte-xlsx" title="Descarga el reporte filtrado como Excel (.xlsx)">⬇️ Exportar reporte</button>
      </div>
    </div>

    <div class="rep-tipos" role="group" aria-label="Tipos de ocupación">
      <span class="rep-tipos-titulo">Mostrar:</span>
      ${CATEGORIAS.map((c) => `
        <label>
          <input type="checkbox" class="rep-tipo" value="${c.clave}" ${c.clave === 'inactiva' ? '' : 'checked'}>
          ${esc(c.texto)}
        </label>`).join('')}
    </div>

    <div class="barra-filtros">
      <input class="campo-busq" id="rep-busq" type="search" placeholder="Buscar por nombre, casa/apto, teléfono o correo…">
      <select class="campo-select" id="rep-ubica">
        <option value="">Todas las ${esTorre ? 'torres' : 'calles'}</option>
        ${estructura.map((e) => `<option value="${esc(e.id)}">${esc(e.nombre)}</option>`).join('')}
      </select>
    </div>

    <div class="resumen" id="rep-resumen"></div>
    <div id="rep-resultado"></div>`;

  const inputBusq = cont.querySelector('#rep-busq');
  const selUbica = cont.querySelector('#rep-ubica');
  const checks = [...cont.querySelectorAll('.rep-tipo')];
  const resumen = cont.querySelector('#rep-resumen');
  const zona = cont.querySelector('#rep-resultado');
  const btnExportar = cont.querySelector('#btn-reporte-xlsx');

  let visibles = [];

  function personaPrincipal(v) {
    if (v.tipo === 'renta' && v.inquilino) return { rol: 'Inquilino', p: v.inquilino };
    return { rol: v.tipo === 'vacante' && v.activo ? 'Propietario (aún sin ocupante)' : 'Propietario', p: v.propietario };
  }

  function concuerda(v, tiposMarcados) {
    if (!tiposMarcados.has(categoriaDe(v))) return false;
    if (selUbica.value && v.ubicaId !== selUbica.value) return false;
    const q = inputBusq.value.trim().toLowerCase();
    if (!q) return true;
    const cat = CATEGORIAS.find((c) => c.clave === categoriaDe(v));
    const partes = [
      v.numero, nombreDe(v.ubicaId), cat ? cat.texto : '', categoriaDe(v),
      v.propietario.nombre, v.propietario.telefono, v.propietario.correo,
      v.inquilino ? [v.inquilino.nombre, v.inquilino.telefono, v.inquilino.correo] : [],
      v.oficio,
    ].flat();
    return partes.some((p) => String(p || '').toLowerCase().includes(q));
  }

  function aplicar() {
    const tiposMarcados = new Set(checks.filter((c) => c.checked).map((c) => c.value));
    visibles = ordenadas.filter((v) => concuerda(v, tiposMarcados));

    const conteo = { propia: 0, renta: 0, vacante: 0, inactiva: 0 };
    visibles.forEach((v) => { conteo[categoriaDe(v)] += 1; });
    const totalTodas = todas.length;
    const pct = (n) => (totalTodas ? Math.round((n / totalTodas) * 100) : 0);

    resumen.innerHTML = `
      <span class="stat"><strong>${visibles.length}</strong> en el reporte (de ${totalTodas} viviendas)</span>
      <span class="stat"><strong>${conteo.propia}</strong> con propietario (${pct(conteo.propia)}%)</span>
      <span class="stat"><strong>${conteo.renta}</strong> con inquilino (${pct(conteo.renta)}%)</span>
      <span class="stat"><strong>${conteo.vacante}</strong> vacías (${pct(conteo.vacante)}%)</span>
      ${conteo.inactiva ? `<span class="stat"><strong>${conteo.inactiva}</strong> inactivas</span>` : ''}`;

    btnExportar.disabled = !visibles.length;

    if (!visibles.length) {
      zona.innerHTML = '<div class="vacio">No hay viviendas con esos filtros. Activa otro tipo de ocupación o ajusta la búsqueda.</div>';
      return;
    }

    const filas = visibles.map((v) => {
      const cat = CATEGORIAS.find((c) => c.clave === categoriaDe(v));
      const { rol, p } = personaPrincipal(v);
      const tel = p.telefono || (p.telefonos && p.telefonos.movil) || '';
      const correo = p.correo || p.correo2 || p.correo3 || '';
      return `
        <tr>
          <td><strong>${esc(dirLarga(v))}</strong></td>
          <td><span class="badge ${cat.badge}">${esc(cat.etiqueta)}</span></td>
          <td><strong>${esc(p.nombre || '—')}</strong><span class="rep-rol">${esc(rol)}</span></td>
          <td>${esc(tel || '—')}</td>
          <td>${esc(correo || '—')}</td>
          <td>${esc(v.propietario.nombre || '—')}</td>
          <td>${esc(v.inquilino ? v.inquilino.nombre || '—' : '—')}</td>
        </tr>`;
    }).join('');

    zona.innerHTML = `
      <div class="tabla-reporte">
        <table>
          <thead>
            <tr>
              <th>Vivienda</th>
              <th>Ocupación</th>
              <th>Ocupante</th>
              <th>Teléfono</th>
              <th>Correo</th>
              <th>Propietario</th>
              <th>Inquilino</th>
            </tr>
          </thead>
          <tbody>${filas}</tbody>
        </table>
      </div>`;
  }

  checks.forEach((c) => c.addEventListener('change', aplicar));
  inputBusq.addEventListener('input', aplicar);
  selUbica.addEventListener('change', aplicar);
  aplicar();

  btnExportar.addEventListener('click', async () => {
    if (!visibles.length) return;
    btnExportar.disabled = true;
    try {
      await descargarExcel({ comunidad: com.nombre, estructura, viviendas: visibles });
      toast(`Reporte descargado (${visibles.length} viviendas)`, 'ok');
    } catch (err) {
      toast(err.message || 'No se pudo generar el reporte.', 'error');
    } finally {
      btnExportar.disabled = !visibles.length;
    }
  });
}
